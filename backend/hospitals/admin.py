from django.contrib import admin

from .models import Hospital, Service


@admin.register(Service)
class ServiceAdmin(admin.ModelAdmin):
    list_display = ["name", "slug"]
    prepopulated_fields = {"slug": ("name",)}


@admin.register(Hospital)
class HospitalAdmin(admin.ModelAdmin):
    list_display = ["name", "area", "phone", "is_24_hours", "ambulance_verified", "verified", "source"]
    list_filter = ["verified", "ambulance_verified", "is_24_hours", "source", "area"]
    search_fields = ["name", "address", "area", "phone"]
    filter_horizontal = ["services", "staff"]
    actions = ["mark_verified"]

    @admin.action(description="Mark selected hospitals as verified")
    def mark_verified(self, request, queryset):
        queryset.update(verified=True)
