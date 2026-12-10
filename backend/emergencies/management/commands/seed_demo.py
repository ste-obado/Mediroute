import secrets

from django.conf import settings
from django.contrib.auth.models import User
from django.core.management.base import BaseCommand, CommandError

from emergencies.models import Ambulance
from hospitals.models import Hospital

DEMO_HOSPITAL = "The Nairobi Hospital"
SECOND_DEMO_HOSPITAL = "Kenyatta National Hospital"  # receives overflow when the first runs out


class Command(BaseCommand):
    help = (
        "Create a demo hospital-staff login and two demo ambulances for the demo hospital "
        "(safe to re-run). Run seed_hospitals first."
    )

    def add_arguments(self, parser):
        parser.add_argument("--password", help="Hospital login password (random if omitted)")
        parser.add_argument("--hospital", default=DEMO_HOSPITAL, help="Hospital name to attach the demo to")

    def handle(self, *args, **opts):
        hospital = Hospital.objects.filter(name=opts["hospital"]).first() or Hospital.objects.first()
        if not hospital:
            raise CommandError("No hospitals yet. Run: python manage.py seed_hospitals")

        user, created = User.objects.get_or_create(username="hospital")
        password = opts["password"]
        if created or password:
            password = password or secrets.token_urlsafe(9)
            user.set_password(password)
            user.save()
            self.stdout.write(self.style.SUCCESS(
                f"Hospital login  ->  username: hospital   password: {password}   ({hospital.name})"
            ))
        else:
            self.stdout.write("User 'hospital' already exists (password unchanged; use --password to reset).")
        hospital.staff.add(user)

        demo = [
            ("Demo Ambulance 1", "DEMO-001", "Amos Demo", "0700000001"),
            ("Demo Ambulance 2", "DEMO-002", "Grace Demo", "0700000002"),
        ]
        for name, reg, driver, phone in demo:
            amb, _ = Ambulance.objects.get_or_create(
                registration=reg,
                defaults={"name": name, "provider": "Demo provider", "driver_name": driver, "driver_phone": phone},
            )
            if amb.hospital_id != hospital.id:
                amb.hospital = hospital
                amb.save(update_fields=["hospital"])
            self.stdout.write(f"{amb.name}  ->  {settings.FRONTEND_URL}/#/ambulance/{amb.access_code}")

        # A second hospital with one ambulance, so you can watch a request overflow to it.
        second = Hospital.objects.filter(name=SECOND_DEMO_HOSPITAL).first()
        if second and second.id != hospital.id:
            user2, created2 = User.objects.get_or_create(username="hospital2")
            if created2 or opts["password"]:
                pw2 = opts["password"] or secrets.token_urlsafe(9)
                user2.set_password(pw2)
                user2.save()
                self.stdout.write(self.style.SUCCESS(
                    f"Second hospital login  ->  username: hospital2   password: {pw2}   ({second.name})"
                ))
            second.staff.add(user2)
            amb3, _ = Ambulance.objects.get_or_create(
                registration="DEMO-003",
                defaults={"name": "Demo Ambulance 3", "provider": "Demo provider", "driver_name": "Joy Demo", "driver_phone": "0700000003"},
            )
            if amb3.hospital_id != second.id:
                amb3.hospital = second
                amb3.save(update_fields=["hospital"])
            self.stdout.write(f"{amb3.name}  ->  {settings.FRONTEND_URL}/#/ambulance/{amb3.access_code}")
        self.stdout.write("DEMO accounts. Never leave demo passwords or links on a live server.")
