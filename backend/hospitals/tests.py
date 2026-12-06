from django.core.management import call_command
from rest_framework.test import APITestCase

from .geo import haversine_km
from .models import Hospital, Service


class GeoTests(APITestCase):
    def test_haversine_known_distance(self):
        # Nairobi CBD to JKIA is roughly 12-14 km in a straight line.
        d = haversine_km(-1.2864, 36.8172, -1.3192, 36.9278)
        self.assertTrue(11 < d < 13.5, d)

    def test_zero_distance(self):
        self.assertAlmostEqual(haversine_km(-1.3, 36.8, -1.3, 36.8), 0, places=6)


class NearbyApiTests(APITestCase):
    @classmethod
    def setUpTestData(cls):
        trauma = Service.objects.create(name="Trauma", slug="trauma")
        icu = Service.objects.create(name="ICU", slug="icu")
        cls.near = Hospital.objects.create(name="Near", latitude=-1.2900, longitude=36.8200, is_24_hours=True)
        cls.mid = Hospital.objects.create(name="Mid", latitude=-1.3100, longitude=36.8300)
        cls.far = Hospital.objects.create(name="Far", latitude=-0.4210, longitude=36.9515)  # Nyeri
        cls.near.services.add(trauma, icu)
        cls.mid.services.add(trauma)

    def get(self, **params):
        return self.client.get("/api/hospitals/nearby/", params)

    def test_sorted_by_distance_and_far_one_excluded(self):
        r = self.get(lat=-1.2864, lng=36.8172)
        self.assertEqual(r.status_code, 200)
        names = [h["name"] for h in r.json()["results"]]
        self.assertEqual(names, ["Near", "Mid"])
        self.assertLess(r.json()["results"][0]["distance_km"], r.json()["results"][1]["distance_km"])

    def test_radius_expands_results(self):
        r = self.get(lat=-1.2864, lng=36.8172, radius_km=200)
        self.assertEqual(len(r.json()["results"]), 3)

    def test_service_filter(self):
        r = self.get(lat=-1.2864, lng=36.8172, service="icu")
        self.assertEqual([h["name"] for h in r.json()["results"]], ["Near"])

    def test_open_24h_filter(self):
        r = self.get(lat=-1.2864, lng=36.8172, open_24h="true")
        self.assertEqual([h["name"] for h in r.json()["results"]], ["Near"])

    def test_missing_coordinates(self):
        self.assertEqual(self.get().status_code, 400)

    def test_bad_coordinates(self):
        self.assertEqual(self.get(lat="abc", lng=36.8).status_code, 400)
        self.assertEqual(self.get(lat=95, lng=36.8).status_code, 400)
        self.assertEqual(self.get(lat=-1.2, lng=200).status_code, 400)

    def test_reports_demo_mode(self):
        self.assertTrue(self.get(lat=-1.2864, lng=36.8172).json()["demo_mode"])

    def test_detail_with_and_without_coords(self):
        r = self.client.get(f"/api/hospitals/{self.near.id}/", {"lat": -1.2864, "lng": 36.8172})
        self.assertEqual(r.status_code, 200)
        self.assertIn("distance_km", r.json())
        r = self.client.get(f"/api/hospitals/{self.near.id}/")
        self.assertNotIn("distance_km", r.json())
        self.assertEqual(self.client.get("/api/hospitals/99999/").status_code, 404)


class SeedTests(APITestCase):
    def test_seed_is_idempotent_and_unverified(self):
        call_command("seed_hospitals")
        first = Hospital.objects.count()
        call_command("seed_hospitals")
        self.assertEqual(Hospital.objects.count(), first)
        self.assertFalse(Hospital.objects.filter(verified=True).exists())
