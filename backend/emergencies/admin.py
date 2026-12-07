from django.contrib import admin

from .models import Ambulance, EmergencyRequest


@admin.register(Ambulance)
class AmbulanceAdmin(admin.ModelAdmin):
    list_display = ["name", "registration", "provider", "driver_name", "is_active", "location_updated_at"]
    list_filter = ["is_active", "provider"]
    search_fields = ["name", "registration", "driver_name"]
    readonly_fields = ["latitude", "longitude", "location_updated_at"]


@admin.register(EmergencyRequest)
class EmergencyRequestAdmin(admin.ModelAdmin):
    list_display = ["id", "status", "emergency_type", "hospital", "ambulance", "contact_phone", "created_at"]
    list_filter = ["status", "emergency_type", "is_demo"]
    search_fields = ["contact_phone", "public_id"]
    readonly_fields = ["public_id", "created_at", "accepted_at", "picked_up_at", "completed_at", "closed_at"]
