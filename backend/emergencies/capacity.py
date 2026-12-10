"""How many ambulances a hospital has free, and what to do when it has none."""
import time
from datetime import timedelta

from django.conf import settings
from django.db.models import F
from django.utils import timezone

from hospitals.geo import bounding_box, haversine_km
from hospitals.models import Hospital

from .models import Ambulance, EmergencyRequest

S = EmergencyRequest.Status
ON_THE_ROAD = (S.ACCEPTED, S.PICKED_UP)


def busy_ambulance_ids():
    return set(
        EmergencyRequest.objects.filter(status__in=ON_THE_ROAD, ambulance__isnull=False)
        .values_list("ambulance_id", flat=True)
    )


def capacity_for(hospital_ids):
    """Returns ({hospital_id: (fleet, free)}, (shared_fleet, shared_free)).
    'Shared' ambulances have no hospital set, so any hospital may use them."""
    busy = busy_ambulance_ids()
    active = Ambulance.objects.filter(is_active=True)
    shared_ids = list(active.filter(hospital__isnull=True).values_list("id", flat=True))
    shared = (len(shared_ids), sum(1 for i in shared_ids if i not in busy))
    own = {}
    for hid, aid in active.filter(hospital_id__in=list(hospital_ids)).values_list("hospital_id", "id"):
        fleet, free = own.get(hid, (0, 0))
        own[hid] = (fleet + 1, free + (0 if aid in busy else 1))
    return own, shared


def free_for(hospital_id, own=None, shared=None):
    if own is None:
        own, shared = capacity_for([hospital_id])
    return own.get(hospital_id, (0, 0))[1] + shared[1]


def alternatives_near(lat, lng, exclude_ids, radius_km=None, limit=3):
    """Nearest hospitals (to the patient) that have their OWN free ambulance and staff who can
    see requests. Hospitals nobody logs in for are skipped: a request sent there would sit unseen."""
    radius_km = radius_km or settings.OVERFLOW_RADIUS_KM
    south, north, west, east = bounding_box(lat, lng, radius_km)
    candidates = list(
        Hospital.objects.filter(
            staff__isnull=False,
            latitude__gte=south, latitude__lte=north, longitude__gte=west, longitude__lte=east,
        ).exclude(id__in=list(exclude_ids)).distinct()
    )
    own, _ = capacity_for([h.id for h in candidates])
    found = []
    for h in candidates:
        free = own.get(h.id, (0, 0))[1]
        distance = haversine_km(lat, lng, h.latitude, h.longitude)
        if free > 0 and distance <= radius_km:
            found.append({"id": h.id, "name": h.name, "distance_km": round(distance, 1), "free_ambulances": free})
    found.sort(key=lambda x: x["distance_km"])
    return found[:limit]


def forward_request(emergency, target_id):
    """Move a waiting request to another hospital. Safe if two things try at once: only a request
    that is still waiting at the same hospital is moved."""
    now = timezone.now()
    return EmergencyRequest.objects.filter(
        pk=emergency.pk, status=S.PENDING, hospital_id=emergency.hospital_id
    ).update(
        hospital_id=target_id,
        original_hospital_id=emergency.original_hospital_id or emergency.hospital_id,
        forward_count=F("forward_count") + 1,
        forwarded_at=now,
    )


_last_run = 0.0


def run_overflow(force=False):
    """Pass waiting requests on when their hospital has no free ambulance. There is no background
    worker: this runs whenever someone polls (the caller's tracking page or the hospital screen)."""
    global _last_run
    now_mono = time.monotonic()
    if not force and now_mono - _last_run < settings.OVERFLOW_MIN_INTERVAL:
        return 0
    _last_run = now_mono

    cutoff = timezone.now() - timedelta(seconds=settings.OVERFLOW_AFTER_SECONDS)
    moved = 0
    waiting = EmergencyRequest.objects.filter(
        status=S.PENDING, forward_count__lt=settings.OVERFLOW_MAX_FORWARDS
    )
    for req in waiting:
        if (req.forwarded_at or req.created_at) > cutoff:
            continue  # give the current hospital its turn first
        if free_for(req.hospital_id) > 0:
            continue  # it has an ambulance; the dispatcher just has not clicked yet
        exclude = {req.hospital_id}
        if req.original_hospital_id:
            exclude.add(req.original_hospital_id)
        options = alternatives_near(req.pickup_latitude, req.pickup_longitude, exclude, limit=1)
        if options:
            moved += forward_request(req, options[0]["id"])
    return moved
