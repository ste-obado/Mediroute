import json
from pathlib import Path

from django.core.management.base import BaseCommand

from hospitals.models import Hospital, Service


class Command(BaseCommand):
    help = (
        "Load a small SAMPLE set of hospitals (Nairobi and Nyeri) so the app can be "
        "demoed. Coordinates are approximate, there are no phone numbers, and every "
        "record is left unverified. Check each one in the Django admin."
    )

    def handle(self, *args, **options):
        path = Path(__file__).resolve().parents[2] / "fixtures" / "sample_hospitals.json"
        data = json.loads(path.read_text())

        services = {}
        for name, slug in data["services"]:
            services[slug], _ = Service.objects.get_or_create(slug=slug, defaults={"name": name})

        created = 0
        for h in data["hospitals"]:
            obj, was_created = Hospital.objects.update_or_create(
                name=h["name"],
                source="seed",
                defaults={
                    "area": h["area"],
                    "address": h["address"],
                    "latitude": h["lat"],
                    "longitude": h["lng"],
                    "is_24_hours": h["is_24_hours"],
                    "has_emergency_unit": True,
                },
            )
            obj.services.set([services[s] for s in h["services"]])
            created += was_created

        self.stdout.write(self.style.SUCCESS(
            f"Seeded {len(data['hospitals'])} hospitals ({created} new). All unverified."
        ))
