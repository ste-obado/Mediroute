from rest_framework.permissions import BasePermission


class IsDispatcher(BasePermission):
    """Staff users, or anyone in the 'Dispatchers' group."""

    message = "Dispatcher login required."

    def has_permission(self, request, view):
        user = request.user
        if not (user and user.is_authenticated):
            return False
        return user.is_staff or user.groups.filter(name="Dispatchers").exists()
