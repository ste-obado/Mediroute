from rest_framework.permissions import BasePermission


def staff_hospital_ids(user):
    """None means 'all hospitals' (superuser). Otherwise the ids this user manages."""
    if user.is_superuser:
        return None
    return list(user.hospitals.values_list("id", flat=True))


class IsHospitalStaff(BasePermission):
    """Superusers, or users linked to at least one hospital."""

    message = "Hospital staff login required."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return user.is_superuser or user.hospitals.exists()
