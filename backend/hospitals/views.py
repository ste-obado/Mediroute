from django.conf import settings
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError
from rest_framework.generics import ListAPIView, RetrieveAPIView
from rest_framework.response import Response

from emergencies.capacity import capacity_for

from .geo import bounding_box, haversine_km, rough_eta_minutes
from .models import Hospital, Service
from .serializers import HospitalSerializer, ServiceSerializer


def _float_param(params, name, required=True, default=None):
    raw = params.get(name)
    if raw in (None, ""):
        if required:
            raise ValidationError({name: "This query parameter is required."})
        return default
    try:
        return float(raw)
    except ValueError:
        raise ValidationError({name: "Must be a number."})


def _parse_coords(params, required=True):
    lat = _float_param(params, "lat", required)
    lng = _float_param(params, "lng", required)
    if lat is None or lng is None:
        return None, None
    if not -90 <= lat <= 90:
        raise ValidationError({"lat": "Must be between -90 and 90."})
    if not -180 <= lng <= 180:
        raise ValidationError({"lng": "Must be between -180 and 180."})
    return lat, lng


def _attach_capacity(hospitals):
    """Adds ambulance_fleet and free_ambulances (own plus shared ambulances) to each hospital."""
    own, (shared_fleet, shared_free) = capacity_for([h.id for h in hospitals])
    for h in hospitals:
        fleet, free = own.get(h.id, (0, 0))
        h.ambulance_fleet = fleet + shared_fleet
        h.free_ambulances = free + shared_free


def _annotate(hospital, lat, lng):
    hospital.distance_km = round(haversine_km(lat, lng, hospital.latitude, hospital.longitude), 2)
    hospital.eta_minutes = rough_eta_minutes(hospital.distance_km)
    return hospital


class NearbyHospitalsView(ListAPIView):
    """
    GET /api/hospitals/nearby/?lat=-1.28&lng=36.82
        optional: radius_km (default 25), limit (default 15),
                  service=<slug> (repeatable), emergency_only=true,
                  open_24h=true, ambulance=true
    """

    serializer_class = HospitalSerializer
    pagination_class = None

    def list(self, request, *args, **kwargs):
        p = request.query_params
        lat, lng = _parse_coords(p)
        radius = _float_param(p, "radius_km", required=False, default=25.0)
        if not 0 < radius <= 200:
            raise ValidationError({"radius_km": "Must be between 0 and 200."})
        try:
            limit = int(p.get("limit", 15))
        except ValueError:
            raise ValidationError({"limit": "Must be a whole number."})
        limit = max(1, min(limit, 50))

        south, north, west, east = bounding_box(lat, lng, radius)
        qs = Hospital.objects.filter(
            latitude__gte=south, latitude__lte=north,
            longitude__gte=west, longitude__lte=east,
        ).prefetch_related("services")

        for slug in p.getlist("service"):
            qs = qs.filter(services__slug=slug)
        if p.get("emergency_only") == "true":
            qs = qs.filter(has_emergency_unit=True)
        if p.get("open_24h") == "true":
            qs = qs.filter(is_24_hours=True)
        if p.get("ambulance") == "true":
            qs = qs.filter(ambulance_available=True)

        hospitals = [_annotate(h, lat, lng) for h in qs.distinct()]
        hospitals = [h for h in hospitals if h.distance_km <= radius]
        hospitals.sort(key=lambda h: h.distance_km)
        hospitals = hospitals[:limit]
        _attach_capacity(hospitals)
        data = self.get_serializer(hospitals, many=True).data
        return Response({
            "count": len(data),
            "origin": {"lat": lat, "lng": lng},
            "demo_mode": settings.DEMO_MODE,
            "results": data,
        })


class HospitalDetailView(RetrieveAPIView):
    """GET /api/hospitals/<id>/  (add ?lat=&lng= to get distance and ETA)"""

    queryset = Hospital.objects.prefetch_related("services")
    serializer_class = HospitalSerializer

    def retrieve(self, request, *args, **kwargs):
        hospital = self.get_object()
        lat, lng = _parse_coords(request.query_params, required=False)
        if lat is not None:
            _annotate(hospital, lat, lng)
        _attach_capacity([hospital])
        return Response(self.get_serializer(hospital).data)


class ServiceListView(ListAPIView):
    queryset = Service.objects.all()
    serializer_class = ServiceSerializer
    pagination_class = None


@api_view(["GET"])
def health(request):
    return Response({"status": "ok", "demo_mode": settings.DEMO_MODE})
