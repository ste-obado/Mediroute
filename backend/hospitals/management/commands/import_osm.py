"""
Import hospitals from OpenStreetMap (Overpass API).

    python manage.py import_osm --area nairobi
    python manage.py import_osm --area nyeri
    python manage.py import_osm --bbox -1.45 36.65 -1.15 37.05

Safe to re-run: records are matched on their OSM id. Imported hospitals are
always created unverified, and OSM phone numbers can be wrong or missing.
"""
import json
import urllib.parse
import urllib.request

from django.core.management.base import BaseCommand, CommandError

from hospitals.models import Hospital

OVERPASS_URLS = [
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]

AREAS = {  # south, west, north, east
    "nairobi": (-1.45, 36.65, -1.15, 37.05),
    "nyeri": (-0.55, 36.85, -0.30, 37.10),
}


def fetch(bbox):
    s, w, n, e = bbox
    query = (
        "[out:json][timeout:60];("
        f'node["amenity"="hospital"]({s},{w},{n},{e});'
        f'way["amenity"="hospital"]({s},{w},{n},{e});'
        ");out center tags;"
    )
    body = urllib.parse.urlencode({"data": query}).encode()
    last_error = None
    for url in OVERPASS_URLS:
        try:
            with urllib.request.urlopen(urllib.request.Request(url, data=body), timeout=90) as r:
                return json.load(r)["elements"]
        except Exception as exc:  # try the next mirror
            last_error = exc
    raise CommandError(f"Overpass request failed: {last_error}")


def address_from(tags):
    parts = [tags.get("addr:street"), tags.get("addr:suburb"), tags.get("addr:city")]
    return ", ".join(p for p in parts if p)


class Command(BaseCommand):
    help = "Import hospitals from OpenStreetMap for an area or bounding box."

    def add_arguments(self, parser):
        parser.add_argument("--area", choices=sorted(AREAS))
        parser.add_argument("--bbox", nargs=4, type=float, metavar=("S", "W", "N", "E"))

    def handle(self, *args, **opts):
        bbox = tuple(opts["bbox"]) if opts["bbox"] else AREAS.get(opts["area"])
        if not bbox:
            raise CommandError("Give --area nairobi|nyeri or --bbox S W N E")

        created = updated = skipped = 0
        for el in fetch(bbox):
            tags = el.get("tags", {})
            name = tags.get("name")
            lat = el.get("lat") or el.get("center", {}).get("lat")
            lng = el.get("lon") or el.get("center", {}).get("lon")
            if not name or lat is None or lng is None:
                skipped += 1
                continue

            osm_id = f"{el['type']}/{el['id']}"
            defaults = {
                "name": name,
                "address": address_from(tags),
                "area": tags.get("addr:city", ""),
                "latitude": lat,
                "longitude": lng,
                "phone": tags.get("phone") or tags.get("contact:phone", ""),
                "is_24_hours": tags.get("opening_hours") == "24/7",
                "has_emergency_unit": tags.get("emergency") == "yes",
                "source": "osm",
            }
            obj, was_created = Hospital.objects.get_or_create(osm_id=osm_id, defaults=defaults)
            if was_created:
                created += 1
            else:
                # Never overwrite a hand-verified record.
                if not obj.verified:
                    for k, v in defaults.items():
                        setattr(obj, k, v)
                    obj.save()
                updated += 1

        self.stdout.write(self.style.SUCCESS(
            f"OSM import: {created} new, {updated} existing, {skipped} skipped (no name or location)."
        ))
