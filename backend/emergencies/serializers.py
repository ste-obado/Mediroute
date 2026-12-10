import re

from django.conf import settings
from django.utils import timezone
from rest_framework import serializers

from hospitals.models import Hospital

from .models import Ambulance, EmergencyRequest

PHONE_RE = re.compile(r"^\+?\d{9,15}$")


class EmergencyCreateSerializer(serializers.ModelSerializer):
    hospital = serializers.PrimaryKeyRelatedField(queryset=Hospital.objects.all())

    class Meta:
        model = EmergencyRequest
        fields = [
            "hospital", "pickup_latitude", "pickup_longitude", "contact_phone",
            "emergency_type", "casualties", "conscious", "description",
        ]

    def validate_contact_phone(self, value):
        cleaned = re.sub(r"[\s\-()]", "", value)
        if not PHONE_RE.match(cleaned):
            raise serializers.ValidationError("Enter a valid phone number, for example 0712345678.")
        return cleaned

    def validate_pickup_latitude(self, value):
        if not -90 <= value <= 90:
            raise serializers.ValidationError("Must be between -90 and 90.")
        return value

    def validate_pickup_longitude(self, value):
        if not -180 <= value <= 180:
            raise serializers.ValidationError("Must be between -180 and 180.")
        return value

    def validate_casualties(self, value):
        if not 1 <= value <= 50:
            raise serializers.ValidationError("Must be between 1 and 50.")
        return value


class HospitalBriefSerializer(serializers.ModelSerializer):
    class Meta:
        model = Hospital
        fields = ["id", "name", "address", "latitude", "longitude", "phone"]


class AmbulancePublicSerializer(serializers.ModelSerializer):
    """What the person waiting is allowed to see about the ambulance."""

    location_age_seconds = serializers.SerializerMethodField()

    class Meta:
        model = Ambulance
        fields = [
            "name", "registration", "driver_name", "driver_phone",
            "latitude", "longitude", "location_updated_at", "location_age_seconds",
        ]

    def get_location_age_seconds(self, obj):
        if not obj.location_updated_at:
            return None
        return max(0, int((timezone.now() - obj.location_updated_at).total_seconds()))


class RequesterStatusSerializer(serializers.ModelSerializer):
    hospital = HospitalBriefSerializer(read_only=True)
    ambulance = serializers.SerializerMethodField()
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    seconds_waiting = serializers.IntegerField(read_only=True)
    is_active = serializers.SerializerMethodField()
    original_hospital_name = serializers.CharField(source="original_hospital.name", read_only=True, default=None)
    link_expires_in_seconds = serializers.SerializerMethodField()

    class Meta:
        model = EmergencyRequest
        fields = [
            "public_id", "status", "status_label", "is_active", "is_demo",
            "hospital", "original_hospital_name", "forward_count",
            "pickup_latitude", "pickup_longitude", "ambulance",
            "seconds_waiting", "created_at", "accepted_at", "picked_up_at", "completed_at",
            "link_expires_in_seconds",
        ]

    def get_is_active(self, obj):
        return obj.status in EmergencyRequest.ACTIVE_STATUSES

    def get_ambulance(self, obj):
        # The ambulance's live position and the driver's phone are shared only while it is on a call.
        # Once the patient has arrived, live tracking ends.
        if obj.ambulance and obj.status in (EmergencyRequest.Status.ACCEPTED, EmergencyRequest.Status.PICKED_UP):
            return AmbulancePublicSerializer(obj.ambulance).data
        return None

    def get_link_expires_in_seconds(self, obj):
        """None while the trip is running (the link lasts until it ends); a countdown afterwards."""
        if obj.status in EmergencyRequest.ACTIVE_STATUSES or not obj.closed_at:
            return None
        left = settings.TRACKING_LINK_GRACE_SECONDS - (timezone.now() - obj.closed_at).total_seconds()
        return max(0, int(left))


class StaffRequestSerializer(serializers.ModelSerializer):
    """Full detail for dispatchers and the assigned driver."""

    hospital = HospitalBriefSerializer(read_only=True)
    ambulance_name = serializers.CharField(source="ambulance.name", read_only=True, default=None)
    ambulance_id = serializers.IntegerField(read_only=True)
    status_label = serializers.CharField(source="get_status_display", read_only=True)
    emergency_type_label = serializers.CharField(source="get_emergency_type_display", read_only=True)
    conscious_label = serializers.CharField(source="get_conscious_display", read_only=True)
    seconds_waiting = serializers.IntegerField(read_only=True)
    priority = serializers.IntegerField(read_only=True)
    priority_label = serializers.CharField(read_only=True)
    tracking_url = serializers.CharField(read_only=True)
    original_hospital_name = serializers.CharField(source="original_hospital.name", read_only=True, default=None)
    alternatives = serializers.SerializerMethodField()

    class Meta:
        model = EmergencyRequest
        fields = [
            "id", "public_id", "status", "status_label", "is_demo", "hospital",
            "pickup_latitude", "pickup_longitude", "contact_phone",
            "emergency_type", "emergency_type_label", "casualties",
            "conscious", "conscious_label", "description",
            "priority", "priority_label", "tracking_url", "tracking_sent_at",
            "forward_count", "original_hospital_name", "alternatives",
            "ambulance_id", "ambulance_name", "seconds_waiting",
            "created_at", "accepted_at", "picked_up_at", "completed_at",
        ]

    def get_alternatives(self, obj):
        # Nearby hospitals that still have a free ambulance (only filled in when this hospital has none).
        return self.context.get("alternatives", {}).get(obj.id, [])


class AmbulanceStaffSerializer(serializers.ModelSerializer):
    busy = serializers.SerializerMethodField()

    class Meta:
        model = Ambulance
        fields = [
            "id", "name", "registration", "provider", "driver_name", "driver_phone",
            "is_active", "busy", "latitude", "longitude", "location_updated_at",
            "access_code",
        ]

    def to_representation(self, instance):
        data = super().to_representation(instance)
        # Only hospital staff get the code (to share the driver's private link).
        if not self.context.get("show_code"):
            data.pop("access_code", None)
        return data

    def get_busy(self, obj):
        return obj.id in self.context.get("busy_ids", set())
