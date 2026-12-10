from rest_framework import serializers

from .models import Hospital, Service


class ServiceSerializer(serializers.ModelSerializer):
    class Meta:
        model = Service
        fields = ["id", "name", "slug"]


class HospitalSerializer(serializers.ModelSerializer):
    services = ServiceSerializer(many=True, read_only=True)
    # Filled in by the view when the caller sends their coordinates.
    distance_km = serializers.FloatField(read_only=True, required=False)
    eta_minutes = serializers.IntegerField(read_only=True, required=False)
    # Live capacity, filled in by the view: ambulances this hospital can send right now.
    ambulance_fleet = serializers.IntegerField(read_only=True, required=False)
    free_ambulances = serializers.IntegerField(read_only=True, required=False)

    class Meta:
        model = Hospital
        fields = [
            "id", "name", "address", "area", "latitude", "longitude",
            "phone", "emergency_phone", "is_24_hours", "has_emergency_unit",
            "services", "ambulance_available", "ambulance_verified",
            "verified", "distance_km", "eta_minutes", "ambulance_fleet", "free_ambulances",
        ]
