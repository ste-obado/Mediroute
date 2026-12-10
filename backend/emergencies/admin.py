from django.conf import settings
from django.contrib import admin

from .models import Ambulance, EmergencyRequest


@admin.register(Ambulance)
class AmbulanceAdmin(admin.ModelAdmin):
    list_display = ["name", "registration", "hospital", "driver_name", "is_active", "location_updated_at"]
    list_filter = ["is_active", "hospital"]
    search_fields = ["name", "registration", "driver_name"]
    readonly_fields = ["driver_link", "latitude", "longitude", "location_updated_at"]

    @admin.display(description="Driver's private link (send this to the driver)")
    def driver_link(self, obj):
        if not obj.pk:
            return "Save the ambulance first."
        return f"{settings.FRONTEND_URL}/#/ambulance/{obj.access_code}"


@admin.register(EmergencyRequest)
class EmergencyRequestAdmin(admin.ModelAdmin):
    list_display = ["id", "status", "emergency_type", "hospital", "ambulance", "forward_count", "contact_phone", "created_at"]
    list_filter = ["status", "emergency_type", "is_demo"]
    search_fields = ["contact_phone", "public_id"]
    readonly_fields = ["public_id", "created_at", "accepted_at", "picked_up_at", "completed_at", "closed_at", "forwarded_at", "tracking_sent_at"]
