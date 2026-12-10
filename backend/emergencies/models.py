import secrets
import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone

from hospitals.models import Hospital

# No look-alike characters (0/O, 1/I) because drivers type this on a phone.
CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def generate_access_code(length=16):
    """The token inside the driver's private link. Long enough to be unguessable."""
    return "".join(secrets.choice(CODE_ALPHABET) for _ in range(length))


class Ambulance(models.Model):
    name = models.CharField(max_length=80)
    registration = models.CharField(max_length=20, unique=True)
    provider = models.CharField(max_length=120, blank=True)
    driver_name = models.CharField(max_length=120, blank=True)
    driver_phone = models.CharField(max_length=40, blank=True)

    # The hospital that owns this ambulance. Empty means an independent ambulance
    # that any hospital can assign.
    hospital = models.ForeignKey(
        Hospital, on_delete=models.SET_NULL, null=True, blank=True, related_name="ambulances"
    )

    # The token in the driver's private link (#/ambulance/<token>). Treat it like a password.
    access_code = models.CharField(max_length=32, unique=True, default=generate_access_code)
    is_active = models.BooleanField(default=True)

    latitude = models.FloatField(null=True, blank=True)
    longitude = models.FloatField(null=True, blank=True)
    location_updated_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["name"]

    def __str__(self):
        return f"{self.name} ({self.registration})"


class EmergencyRequest(models.Model):
    class Status(models.TextChoices):
        PENDING = "pending", "Waiting for an ambulance"
        ACCEPTED = "accepted", "Ambulance on the way"
        PICKED_UP = "picked_up", "Patient picked up"
        COMPLETED = "completed", "Arrived at hospital"
        CANCELLED = "cancelled", "Cancelled"
        DECLINED = "declined", "No ambulance available"

    class EmergencyType(models.TextChoices):
        ACCIDENT = "accident", "Accident or injury"
        CARDIAC = "cardiac", "Chest pain or heart problem"
        BREATHING = "breathing", "Difficulty breathing"
        BLEEDING = "bleeding", "Heavy bleeding"
        OTHER = "other", "Other emergency"

    class Conscious(models.TextChoices):
        YES = "yes", "Awake"
        NO = "no", "Not responding"
        UNSURE = "unsure", "Not sure"

    ACTIVE_STATUSES = (Status.PENDING, Status.ACCEPTED, Status.PICKED_UP)

    # The random id doubles as the requester's key: whoever holds it can follow
    # the request, so there is no login for the public.
    public_id = models.UUIDField(default=uuid.uuid4, unique=True, editable=False)

    hospital = models.ForeignKey(Hospital, on_delete=models.PROTECT, related_name="emergency_requests")
    ambulance = models.ForeignKey(
        Ambulance, on_delete=models.PROTECT, null=True, blank=True, related_name="emergency_requests"
    )

    pickup_latitude = models.FloatField()
    pickup_longitude = models.FloatField()
    contact_phone = models.CharField(max_length=20)
    emergency_type = models.CharField(max_length=20, choices=EmergencyType.choices, default=EmergencyType.OTHER)
    casualties = models.PositiveSmallIntegerField(default=1)
    conscious = models.CharField(max_length=10, choices=Conscious.choices, default=Conscious.UNSURE)
    description = models.CharField(max_length=500, blank=True)

    # Set when a request is passed on to another hospital because the first had no free ambulance.
    original_hospital = models.ForeignKey(
        Hospital, on_delete=models.SET_NULL, null=True, blank=True, related_name="forwarded_away"
    )
    forward_count = models.PositiveSmallIntegerField(default=0)
    forwarded_at = models.DateTimeField(null=True, blank=True)

    # When the caller's live-tracking link was sent (SMS) after dispatch.
    tracking_sent_at = models.DateTimeField(null=True, blank=True)

    status = models.CharField(max_length=12, choices=Status.choices, default=Status.PENDING, db_index=True)
    is_demo = models.BooleanField(default=True, help_text="True while no real provider is connected.")

    created_at = models.DateTimeField(auto_now_add=True)
    accepted_at = models.DateTimeField(null=True, blank=True)
    picked_up_at = models.DateTimeField(null=True, blank=True)
    completed_at = models.DateTimeField(null=True, blank=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self):
        return f"Request {self.pk} ({self.status})"

    PRIORITY_LABELS = {1: "Critical", 2: "Urgent", 3: "Standard"}

    @property
    def priority(self):
        """1 = critical, 2 = urgent, 3 = standard. Only orders the waiting list for the dispatcher;
        it is not a medical diagnosis and the dispatcher always decides."""
        critical_types = (self.EmergencyType.CARDIAC, self.EmergencyType.BREATHING, self.EmergencyType.BLEEDING)
        if self.conscious == self.Conscious.NO or self.emergency_type in critical_types:
            return 1
        if self.casualties >= 3 or self.emergency_type == self.EmergencyType.ACCIDENT:
            return 2
        return 3

    @property
    def priority_label(self):
        return self.PRIORITY_LABELS[self.priority]

    @property
    def tracking_url(self):
        return f"{settings.FRONTEND_URL}/#/track/{self.public_id}"

    @property
    def seconds_waiting(self):
        return int((timezone.now() - self.created_at).total_seconds())
