from django.conf import settings
from django.contrib.auth import authenticate
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import status as http
from rest_framework.authtoken.models import Token
from rest_framework.exceptions import AuthenticationFailed, ValidationError
from rest_framework.response import Response
from rest_framework.throttling import AnonRateThrottle, ScopedRateThrottle
from rest_framework.views import APIView

from hospitals.models import Hospital

from .capacity import alternatives_near, capacity_for, forward_request, free_for, run_overflow
from .models import Ambulance, EmergencyRequest, generate_access_code
from .notifications import notify_dispatched
from .permissions import IsHospitalStaff, staff_hospital_ids
from .serializers import (
    AmbulanceStaffSerializer,
    EmergencyCreateSerializer,
    RequesterStatusSerializer,
    StaffRequestSerializer,
)

S = EmergencyRequest.Status
ACTIVE = EmergencyRequest.ACTIVE_STATUSES
ON_THE_ROAD = (S.ACCEPTED, S.PICKED_UP)


def conflict(message):
    return Response({"detail": message}, status=http.HTTP_409_CONFLICT)


# ---------------------------------------------------------------- public (no login)

class EmergencyCreateView(APIView):
    """POST /api/emergencies/ : a bystander asks for an ambulance."""

    throttle_classes = [AnonRateThrottle, ScopedRateThrottle]
    throttle_scope = "emergency_create"

    def post(self, request):
        serializer = EmergencyCreateSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        # A double tap or a page reload must not create a second request.
        existing = EmergencyRequest.objects.filter(
            contact_phone=serializer.validated_data["contact_phone"], status__in=ACTIVE
        ).first()
        if existing:
            return Response(RequesterStatusSerializer(existing).data, status=http.HTTP_200_OK)

        obj = serializer.save(is_demo=settings.DEMO_MODE)
        return Response(RequesterStatusSerializer(obj).data, status=http.HTTP_201_CREATED)


class EmergencyStatusView(APIView):
    """GET /api/emergencies/<public_id>/ : the requester follows their request."""

    def get(self, request, public_id):
        run_overflow()  # pass the request on if its hospital has run out of ambulances
        obj = get_object_or_404(
            EmergencyRequest.objects.select_related("hospital", "ambulance", "original_hospital"),
            public_id=public_id,
        )
        # The tracking link dies a little while after the trip ends, and shows nothing afterwards.
        if obj.status not in ACTIVE and obj.closed_at:
            age = (timezone.now() - obj.closed_at).total_seconds()
            if age > settings.TRACKING_LINK_GRACE_SECONDS:
                return Response(
                    {"detail": "This tracking link has expired.", "expired": True},
                    status=http.HTTP_410_GONE,
                )
        return Response(RequesterStatusSerializer(obj).data)


class EmergencyCancelView(APIView):
    def post(self, request, public_id):
        obj = get_object_or_404(EmergencyRequest, public_id=public_id)
        updated = EmergencyRequest.objects.filter(pk=obj.pk, status__in=(S.PENDING, S.ACCEPTED)).update(
            status=S.CANCELLED, closed_at=timezone.now()
        )
        obj.refresh_from_db()
        if not updated and obj.status != S.CANCELLED:
            return conflict("This request can no longer be cancelled. Call the ambulance driver or 999.")
        return Response(RequesterStatusSerializer(obj).data)


# ---------------------------------------------------------------- hospital staff (login)

def scope_requests(qs, user):
    """A hospital only ever sees requests addressed to itself."""
    ids = staff_hospital_ids(user)
    return qs if ids is None else qs.filter(hospital_id__in=ids)


def scope_ambulances(qs, user):
    """Its own ambulances, plus independent ones (no hospital set)."""
    ids = staff_hospital_ids(user)
    return qs if ids is None else qs.filter(Q(hospital_id__in=ids) | Q(hospital__isnull=True))


class HospitalLoginView(APIView):
    """POST /api/auth/login/ {username, password} -> {token}"""

    throttle_classes = [ScopedRateThrottle]
    throttle_scope = "login"

    def post(self, request):
        user = authenticate(username=request.data.get("username", ""), password=request.data.get("password", ""))
        if not user:
            raise AuthenticationFailed("Wrong username or password.")
        if not (user.is_superuser or user.hospitals.exists()):
            return Response({"detail": "This account is not linked to a hospital."}, status=http.HTTP_403_FORBIDDEN)
        token, _ = Token.objects.get_or_create(user=user)
        return Response({"token": token.key, "username": user.get_username()})


class HospitalOverviewView(APIView):
    """GET /api/dispatch/overview/ : everything the hospital screen needs in one call."""

    permission_classes = [IsHospitalStaff]

    def get(self, request):
        run_overflow()
        base = scope_requests(
            EmergencyRequest.objects.select_related("hospital", "ambulance", "original_hospital"), request.user
        )
        active = list(base.filter(status__in=ACTIVE))
        # Waiting requests first; among those the most serious first, then the longest wait.
        active.sort(key=lambda r: (r.status != S.PENDING, r.priority, r.created_at))
        recent = list(base.exclude(status__in=ACTIVE)[:10])

        # For waiting requests whose hospital has no free ambulance, list nearby hospitals that do.
        waiting = [r for r in active if r.status == S.PENDING]
        own, shared = capacity_for({r.hospital_id for r in waiting})
        alternatives = {
            r.id: alternatives_near(r.pickup_latitude, r.pickup_longitude, {r.hospital_id})
            for r in waiting
            if free_for(r.hospital_id, own, shared) == 0
        }

        busy_ids = set(
            EmergencyRequest.objects.filter(status__in=ON_THE_ROAD, ambulance__isnull=False)
            .values_list("ambulance_id", flat=True)
        )
        ambulances = scope_ambulances(Ambulance.objects.filter(is_active=True), request.user)

        ids = staff_hospital_ids(request.user)
        mine = Hospital.objects.all() if ids is None else Hospital.objects.filter(id__in=ids)
        names = ["All hospitals"] if ids is None else list(mine.values_list("name", flat=True))
        return Response({
            "demo_mode": settings.DEMO_MODE,
            "overflow_after_seconds": settings.OVERFLOW_AFTER_SECONDS,
            "hospital_names": names,
            # Shown as labelled pins on the hospital's map.
            "hospitals": [
                {"id": h.id, "name": h.name, "latitude": h.latitude, "longitude": h.longitude} for h in mine
            ],
            "active": StaffRequestSerializer(active, many=True, context={"alternatives": alternatives}).data,
            "recent": StaffRequestSerializer(recent, many=True).data,
            "ambulances": AmbulanceStaffSerializer(
                ambulances, many=True, context={"busy_ids": busy_ids, "show_code": True}
            ).data,
        })


class HospitalAssignView(APIView):
    """POST /api/dispatch/requests/<id>/assign/ {ambulance_id}"""

    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        ambulance_id = request.data.get("ambulance_id")
        if not ambulance_id:
            raise ValidationError({"ambulance_id": "Choose an ambulance."})
        mine = scope_requests(EmergencyRequest.objects, request.user)

        with transaction.atomic():
            ambulance = get_object_or_404(
                scope_ambulances(Ambulance.objects.filter(is_active=True), request.user), pk=ambulance_id
            )
            if EmergencyRequest.objects.filter(ambulance=ambulance, status__in=ON_THE_ROAD).exists():
                return conflict("That ambulance is already on another request.")
            # The status filter makes this safe if two staff click at once:
            # only the first update finds a request that is still pending.
            updated = mine.filter(pk=pk, status=S.PENDING).update(
                status=S.ACCEPTED, ambulance=ambulance, accepted_at=timezone.now()
            )
        if not updated:
            get_object_or_404(mine, pk=pk)
            return conflict("This request is no longer waiting.")
        obj = EmergencyRequest.objects.select_related("hospital", "ambulance").get(pk=pk)
        # Automatically text the caller their live-tracking link. A failed SMS never blocks the dispatch.
        notify_dispatched(obj)
        obj.refresh_from_db()
        return Response(StaffRequestSerializer(obj).data)


class HospitalDeclineView(APIView):
    """POST /api/dispatch/requests/<id>/decline/ : this hospital cannot send an ambulance."""

    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        mine = scope_requests(EmergencyRequest.objects, request.user)
        updated = mine.filter(pk=pk, status=S.PENDING).update(status=S.DECLINED, closed_at=timezone.now())
        if not updated:
            get_object_or_404(mine, pk=pk)
            return conflict("This request is no longer waiting.")
        obj = EmergencyRequest.objects.select_related("hospital", "ambulance").get(pk=pk)
        return Response(StaffRequestSerializer(obj).data)


class HospitalForwardView(APIView):
    """POST /api/dispatch/requests/<id>/forward/ {hospital_id}
    Hand a waiting request to a nearby hospital that still has a free ambulance."""

    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        target_id = request.data.get("hospital_id")
        if not target_id:
            raise ValidationError({"hospital_id": "Choose a hospital."})
        mine = scope_requests(EmergencyRequest.objects, request.user)
        emergency = get_object_or_404(mine, pk=pk)
        if emergency.status != S.PENDING:
            return conflict("This request is no longer waiting.")
        try:
            target_id = int(target_id)
        except (TypeError, ValueError):
            raise ValidationError({"hospital_id": "Choose a hospital."})
        target = get_object_or_404(Hospital, pk=target_id)
        if target.id == emergency.hospital_id:
            return conflict("The request is already at that hospital.")
        if not target.staff.exists():
            return conflict("Nobody is signed up to receive requests at that hospital.")
        own, _ = capacity_for([target.id])
        if own.get(target.id, (0, 0))[1] == 0:
            return conflict("That hospital has no free ambulance either.")
        if not forward_request(emergency, target.id):
            return conflict("This request is no longer waiting.")
        obj = EmergencyRequest.objects.select_related("hospital", "ambulance", "original_hospital").get(pk=pk)
        return Response(StaffRequestSerializer(obj).data)


class AmbulanceResetLinkView(APIView):
    """POST /api/dispatch/ambulances/<id>/reset-link/
    Makes the old private link stop working (lost phone, driver left) and returns the new code."""

    permission_classes = [IsHospitalStaff]

    def post(self, request, pk):
        ambulance = get_object_or_404(scope_ambulances(Ambulance.objects.all(), request.user), pk=pk)
        if EmergencyRequest.objects.filter(ambulance=ambulance, status__in=ON_THE_ROAD).exists():
            return conflict("This ambulance is on a call. Reset its link when the call has ended.")
        ambulance.access_code = generate_access_code()
        ambulance.save(update_fields=["access_code"])
        return Response({"id": ambulance.id, "access_code": ambulance.access_code})


# ---------------------------------------------------------------- driver (private link token)

def get_ambulance(request):
    code = request.headers.get("X-Driver-Code", "").strip().upper()
    ambulance = Ambulance.objects.filter(access_code=code, is_active=True).first() if code else None
    if not ambulance:
        raise AuthenticationFailed("This ambulance link is not valid. Ask your hospital for a new one.")
    return ambulance


def current_assignment(ambulance):
    return (
        EmergencyRequest.objects.select_related("hospital", "ambulance")
        .filter(ambulance=ambulance, status__in=ON_THE_ROAD)
        .first()
    )


class DriverMeView(APIView):
    """GET /api/driver/me/ with header X-Driver-Code"""

    def get(self, request):
        ambulance = get_ambulance(request)
        assignment = current_assignment(ambulance)
        return Response({
            "demo_mode": settings.DEMO_MODE,
            "ambulance": AmbulanceStaffSerializer(ambulance, context={"busy_ids": {ambulance.id} if assignment else set()}).data,
            "request": StaffRequestSerializer(assignment).data if assignment else None,
        })


class DriverLocationView(APIView):
    """POST /api/driver/location/ {lat, lng} : the ambulance reports where it is."""

    def post(self, request):
        ambulance = get_ambulance(request)
        try:
            lat = float(request.data.get("lat"))
            lng = float(request.data.get("lng"))
        except (TypeError, ValueError):
            raise ValidationError({"detail": "lat and lng must be numbers."})
        if not (-90 <= lat <= 90 and -180 <= lng <= 180):
            raise ValidationError({"detail": "Coordinates out of range."})
        Ambulance.objects.filter(pk=ambulance.pk).update(
            latitude=lat, longitude=lng, location_updated_at=timezone.now()
        )
        return Response({"ok": True})


class DriverAdvanceView(APIView):
    """POST /api/driver/advance/ {action: 'picked_up' | 'completed'}"""

    def post(self, request):
        ambulance = get_ambulance(request)
        action = request.data.get("action")
        now = timezone.now()
        mine = EmergencyRequest.objects.filter(ambulance=ambulance)
        if action == "picked_up":
            updated = mine.filter(status=S.ACCEPTED).update(status=S.PICKED_UP, picked_up_at=now)
        elif action == "completed":
            updated = mine.filter(status=S.PICKED_UP).update(status=S.COMPLETED, completed_at=now, closed_at=now)
        else:
            raise ValidationError({"action": "Must be 'picked_up' or 'completed'."})
        if not updated:
            return conflict("That step does not fit the request's current status.")
        recent = mine.select_related("hospital", "ambulance").order_by("-created_at").first()
        return Response(StaffRequestSerializer(recent).data)
