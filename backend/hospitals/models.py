from django.conf import settings
from django.db import models


class Service(models.Model):
    """An emergency service a hospital may offer (trauma, ICU, maternity...)."""

    name = models.CharField(max_length=80, unique=True)
    slug = models.SlugField(max_length=80, unique=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return self.name


class Hospital(models.Model):
    name = models.CharField(max_length=200)
    address = models.CharField(max_length=300, blank=True)
    area = models.CharField(max_length=100, blank=True, help_text="Town or estate")

    latitude = models.FloatField()
    longitude = models.FloatField()

    phone = models.CharField(max_length=40, blank=True)
    emergency_phone = models.CharField(max_length=40, blank=True)

    is_24_hours = models.BooleanField(default=False)
    has_emergency_unit = models.BooleanField(default=True)
    services = models.ManyToManyField(Service, blank=True, related_name="hospitals")

    ambulance_available = models.BooleanField(default=False)
    ambulance_verified = models.BooleanField(
        default=False,
        help_text="True only after a real provider has been confirmed by hand.",
    )

    # Hospital staff who manage this hospital's emergency requests (they log in).
    staff = models.ManyToManyField(
        settings.AUTH_USER_MODEL, blank=True, related_name="hospitals",
        help_text="Users who can see and assign this hospital's emergency requests.",
    )

    # A hospital's details are shown to people in an emergency, so every record
    # starts unverified and is only flagged after a person checks it by hand.
    verified = models.BooleanField(default=False)
    source = models.CharField(max_length=20, default="manual")
    osm_id = models.CharField(max_length=30, blank=True, null=True, unique=True)

    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["name"]
        indexes = [models.Index(fields=["latitude", "longitude"])]

    def __str__(self):
        return self.name
