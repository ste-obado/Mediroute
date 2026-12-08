from django.contrib.auth.models import User
from django.core.cache import cache
from rest_framework.test import APITestCase

from hospitals.models import Hospital

from .models import Ambulance, EmergencyRequest

S = EmergencyRequest.Status


class BaseCase(APITestCase):
    def setUp(self):
        cache.clear()  # reset rate limits between tests
        self.hospital = Hospital.objects.create(name="Test Hospital", latitude=-1.30, longitude=36.80)
        self.amb1 = Ambulance.objects.create(name="A1", registration="T-1", driver_name="Amos")
        self.amb2 = Ambulance.objects.create(name="A2", registration="T-2")
        # Hospital staff: linked to self.hospital, so they only manage its requests.
        self.dispatcher = User.objects.create_user("disp", password="s3cret-pass")
        self.hospital.staff.add(self.dispatcher)
        self.amb1.hospital = self.hospital
        self.amb1.save()
        # amb2 has no hospital: an independent ambulance any hospital may use.
        self.outsider = User.objects.create_user("nobody", password="s3cret-pass")
        self.other_hospital = Hospital.objects.create(name="Other Hospital", latitude=-1.31, longitude=36.81)

    payload = {
        "pickup_latitude": -1.2864, "pickup_longitude": 36.8172,
        "contact_phone": "0712 345 678", "emergency_type": "accident",
        "casualties": 2, "conscious": "no", "description": "Matatu crash",
    }

    def make_request(self, **over):
        data = {**self.payload, "hospital": self.hospital.id, **over}
        return self.client.post("/api/emergencies/", data, format="json")

    def login(self):
        r = self.client.post("/api/auth/login/", {"username": "disp", "password": "s3cret-pass"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        return {"HTTP_AUTHORIZATION": f"Token {r.json()['token']}"}


class PublicRequestTests(BaseCase):
    def test_create_request_returns_id_and_pending(self):
        r = self.make_request()
        self.assertEqual(r.status_code, 201, r.content)
        body = r.json()
        self.assertEqual(body["status"], "pending")
        self.assertTrue(body["is_demo"])
        self.assertIsNone(body["ambulance"])
        # phone is stored cleaned
        self.assertEqual(EmergencyRequest.objects.get().contact_phone, "0712345678")

    def test_duplicate_active_request_returns_existing(self):
        first = self.make_request().json()
        second = self.make_request()
        self.assertEqual(second.status_code, 200)
        self.assertEqual(first["public_id"], second.json()["public_id"])
        self.assertEqual(EmergencyRequest.objects.count(), 1)

    def test_validation(self):
        self.assertEqual(self.make_request(contact_phone="abc").status_code, 400)
        self.assertEqual(self.make_request(pickup_latitude=99).status_code, 400)
        self.assertEqual(self.make_request(casualties=0).status_code, 400)
        self.assertEqual(self.make_request(hospital=9999).status_code, 400)
        self.assertEqual(EmergencyRequest.objects.count(), 0)

    def test_rate_limit_on_create(self):
        codes = []
        for i in range(8):
            codes.append(self.make_request(contact_phone=f"07000000{i:02d}").status_code)
        self.assertIn(429, codes)

    def test_status_by_public_id_only(self):
        pid = self.make_request().json()["public_id"]
        r = self.client.get(f"/api/emergencies/{pid}/")
        self.assertEqual(r.status_code, 200)
        self.assertNotIn("contact_phone", r.json())  # private details are not echoed
        self.assertEqual(self.client.get("/api/emergencies/00000000-0000-0000-0000-000000000000/").status_code, 404)

    def test_cancel_pending(self):
        pid = self.make_request().json()["public_id"]
        r = self.client.post(f"/api/emergencies/{pid}/cancel/")
        self.assertEqual(r.json()["status"], "cancelled")
        # cancelling twice is harmless
        self.assertEqual(self.client.post(f"/api/emergencies/{pid}/cancel/").status_code, 200)


class HospitalStaffTests(BaseCase):
    def test_login_rules(self):
        bad = self.client.post("/api/auth/login/", {"username": "disp", "password": "wrong"}, format="json")
        self.assertEqual(bad.status_code, 401)
        out = self.client.post("/api/auth/login/", {"username": "nobody", "password": "s3cret-pass"}, format="json")
        self.assertEqual(out.status_code, 403)

    def test_overview_requires_login(self):
        self.assertEqual(self.client.get("/api/dispatch/overview/").status_code, 401)
        # a user not linked to any hospital is refused even with a valid token
        from rest_framework.authtoken.models import Token
        t = Token.objects.create(user=self.outsider)
        r = self.client.get("/api/dispatch/overview/", HTTP_AUTHORIZATION=f"Token {t.key}")
        self.assertEqual(r.status_code, 403)

    def test_overview_lists_and_orders(self):
        self.make_request(contact_phone="0711111111")
        self.make_request(contact_phone="0722222222")
        h = self.login()
        data = self.client.get("/api/dispatch/overview/", **h).json()
        self.assertEqual(len(data["active"]), 2)
        self.assertEqual(len(data["ambulances"]), 2)
        self.assertEqual(data["active"][0]["contact_phone"], "0711111111")  # oldest first
        self.assertIn("emergency_type_label", data["active"][0])
        self.assertEqual(data["hospital_names"], ["Test Hospital"])
        # staff get each ambulance's private link token; nobody else does
        self.assertTrue(all(a["access_code"] for a in data["ambulances"]))

    def test_assign_and_conflicts(self):
        self.make_request(contact_phone="0711111111")
        self.make_request(contact_phone="0722222222")
        a, b = EmergencyRequest.objects.order_by("id")
        h = self.login()
        ok = self.client.post(f"/api/dispatch/requests/{a.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **h)
        self.assertEqual(ok.status_code, 200, ok.content)
        self.assertEqual(ok.json()["status"], "accepted")
        # same request again -> conflict
        again = self.client.post(f"/api/dispatch/requests/{a.id}/assign/", {"ambulance_id": self.amb2.id}, format="json", **h)
        self.assertEqual(again.status_code, 409)
        # busy ambulance on another request -> conflict
        busy = self.client.post(f"/api/dispatch/requests/{b.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **h)
        self.assertEqual(busy.status_code, 409)
        # missing ambulance
        self.assertEqual(self.client.post(f"/api/dispatch/requests/{b.id}/assign/", {}, format="json", **h).status_code, 400)
        # overview marks it busy
        amb = {x["id"]: x for x in self.client.get("/api/dispatch/overview/", **h).json()["ambulances"]}
        self.assertTrue(amb[self.amb1.id]["busy"])
        self.assertFalse(amb[self.amb2.id]["busy"])

    def test_decline(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        h = self.login()
        r = self.client.post(f"/api/dispatch/requests/{req.id}/decline/", **h)
        self.assertEqual(r.json()["status"], "declined")
        self.assertEqual(self.client.get(f"/api/emergencies/{pid}/").json()["status"], "declined")
        self.assertEqual(self.client.post(f"/api/dispatch/requests/{req.id}/decline/", **h).status_code, 409)

    def test_requester_sees_ambulance_after_assign(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        body = self.client.get(f"/api/emergencies/{pid}/").json()
        self.assertEqual(body["status"], "accepted")
        self.assertEqual(body["ambulance"]["driver_name"], "Amos")
        self.assertNotIn("access_code", body["ambulance"])


class DriverTests(BaseCase):
    def driver(self, amb=None):
        return {"HTTP_X_DRIVER_CODE": (amb or self.amb1).access_code}

    def test_code_required(self):
        self.assertEqual(self.client.get("/api/driver/me/").status_code, 401)
        self.assertEqual(self.client.get("/api/driver/me/", HTTP_X_DRIVER_CODE="WRONGCODE").status_code, 401)
        self.assertEqual(self.client.get("/api/driver/me/", **self.driver()).status_code, 200)
        self.amb1.is_active = False
        self.amb1.save()
        self.assertEqual(self.client.get("/api/driver/me/", **self.driver()).status_code, 401)

    def test_location_updates_and_validates(self):
        r = self.client.post("/api/driver/location/", {"lat": -1.29, "lng": 36.82}, format="json", **self.driver())
        self.assertEqual(r.status_code, 200)
        self.amb1.refresh_from_db()
        self.assertEqual(self.amb1.latitude, -1.29)
        self.assertIsNotNone(self.amb1.location_updated_at)
        bad = self.client.post("/api/driver/location/", {"lat": "x", "lng": 1}, format="json", **self.driver())
        self.assertEqual(bad.status_code, 400)
        far = self.client.post("/api/driver/location/", {"lat": 120, "lng": 1}, format="json", **self.driver())
        self.assertEqual(far.status_code, 400)

    def test_full_journey(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        d = self.driver()
        # nothing assigned yet
        self.assertIsNone(self.client.get("/api/driver/me/", **d).json()["request"])
        # cannot skip steps
        self.assertEqual(self.client.post("/api/driver/advance/", {"action": "picked_up"}, format="json", **d).status_code, 409)
        self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        me = self.client.get("/api/driver/me/", **d).json()
        self.assertEqual(me["request"]["contact_phone"], "0712345678")
        self.assertEqual(me["request"]["status"], "accepted")
        # another ambulance sees nothing
        self.assertIsNone(self.client.get("/api/driver/me/", **self.driver(self.amb2)).json()["request"])

        r = self.client.post("/api/driver/advance/", {"action": "picked_up"}, format="json", **d)
        self.assertEqual(r.json()["status"], "picked_up")
        self.assertEqual(self.client.get(f"/api/emergencies/{pid}/").json()["status"], "picked_up")
        # a picked-up patient can no longer be cancelled by the requester
        self.assertEqual(self.client.post(f"/api/emergencies/{pid}/cancel/").status_code, 409)

        r = self.client.post("/api/driver/advance/", {"action": "completed"}, format="json", **d)
        self.assertEqual(r.json()["status"], "completed")
        self.assertIsNone(self.client.get("/api/driver/me/", **d).json()["request"])  # ambulance is free again
        body = self.client.get(f"/api/emergencies/{pid}/").json()
        self.assertFalse(body["is_active"])
        self.assertEqual(self.client.post("/api/driver/advance/", {"action": "nonsense"}, format="json", **d).status_code, 400)

    def test_cancelling_frees_the_ambulance(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        h = self.login()
        self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **h)
        self.client.post(f"/api/emergencies/{pid}/cancel/")
        self.assertIsNone(self.client.get("/api/driver/me/", **self.driver()).json()["request"])
        amb = {x["id"]: x for x in self.client.get("/api/dispatch/overview/", **h).json()["ambulances"]}
        self.assertFalse(amb[self.amb1.id]["busy"])


class HospitalIsolationTests(BaseCase):
    def test_staff_only_see_their_own_hospitals_requests(self):
        self.make_request(contact_phone="0711111111")  # for self.hospital
        self.make_request(contact_phone="0722222222", hospital=self.other_hospital.id)
        h = self.login()
        data = self.client.get("/api/dispatch/overview/", **h).json()
        self.assertEqual([r["contact_phone"] for r in data["active"]], ["0711111111"])

    def test_staff_cannot_assign_or_decline_another_hospitals_request(self):
        self.make_request(contact_phone="0722222222", hospital=self.other_hospital.id)
        foreign = EmergencyRequest.objects.get()
        h = self.login()
        r = self.client.post(f"/api/dispatch/requests/{foreign.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **h)
        self.assertEqual(r.status_code, 404)
        self.assertEqual(self.client.post(f"/api/dispatch/requests/{foreign.id}/decline/", **h).status_code, 404)
        foreign.refresh_from_db()
        self.assertEqual(foreign.status, "pending")

    def test_ambulance_of_another_hospital_cannot_be_used(self):
        theirs = Ambulance.objects.create(name="Theirs", registration="X-9", hospital=self.other_hospital)
        self.make_request()
        req = EmergencyRequest.objects.get()
        h = self.login()
        r = self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": theirs.id}, format="json", **h)
        self.assertEqual(r.status_code, 404)
        ids = [a["id"] for a in self.client.get("/api/dispatch/overview/", **h).json()["ambulances"]]
        self.assertNotIn(theirs.id, ids)
        self.assertIn(self.amb1.id, ids)   # own ambulance
        self.assertIn(self.amb2.id, ids)   # independent ambulance

    def test_superuser_sees_everything(self):
        User.objects.create_superuser("root", password="s3cret-pass")
        self.make_request(contact_phone="0711111111")
        self.make_request(contact_phone="0722222222", hospital=self.other_hospital.id)
        r = self.client.post("/api/auth/login/", {"username": "root", "password": "s3cret-pass"}, format="json")
        data = self.client.get("/api/dispatch/overview/", HTTP_AUTHORIZATION=f"Token {r.json()['token']}").json()
        self.assertEqual(len(data["active"]), 2)

    def test_requester_view_includes_live_position_age(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        d = {"HTTP_X_DRIVER_CODE": self.amb1.access_code}
        self.client.post("/api/driver/location/", {"lat": -1.29, "lng": 36.82}, format="json", **d)
        amb = self.client.get(f"/api/emergencies/{pid}/").json()["ambulance"]
        self.assertEqual(amb["latitude"], -1.29)
        self.assertLess(amb["location_age_seconds"], 5)
