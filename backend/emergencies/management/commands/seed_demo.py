import secrets

from django.contrib.auth.models import Group, User
from django.core.management.base import BaseCommand

from emergencies.models import Ambulance


class Command(BaseCommand):
    help = "Create a demo dispatcher login and two demo ambulances (safe to re-run)."

    def add_arguments(self, parser):
        parser.add_argument("--password", help="Dispatcher password (random if omitted)")

    def handle(self, *args, **opts):
        group, _ = Group.objects.get_or_create(name="Dispatchers")
        user, created = User.objects.get_or_create(username="dispatcher")
        password = opts["password"]
        if created or password:
            password = password or secrets.token_urlsafe(9)
            user.set_password(password)
            user.save()
            self.stdout.write(self.style.SUCCESS(f"Dispatcher login  ->  username: dispatcher   password: {password}"))
        else:
            self.stdout.write("Dispatcher 'dispatcher' already exists (password unchanged; use --password to reset).")
        user.groups.add(group)

        demo = [
            ("Demo Ambulance 1", "DEMO-001", "Amos Demo", "0700000001"),
            ("Demo Ambulance 2", "DEMO-002", "Grace Demo", "0700000002"),
        ]
        for name, reg, driver, phone in demo:
            amb, _ = Ambulance.objects.get_or_create(
                registration=reg,
                defaults={"name": name, "provider": "Demo provider", "driver_name": driver, "driver_phone": phone},
            )
            self.stdout.write(f"{amb.name}  ->  driver code: {amb.access_code}")
        self.stdout.write("These are DEMO accounts. Never leave demo passwords or codes on a live server.")
