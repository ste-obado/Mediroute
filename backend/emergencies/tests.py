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
        self.assertEqual([h["name"] for h in data["hospitals"]], ["Test Hospital"])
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


# ====================================================================== new in the final build
from datetime import timedelta  # noqa: E402

from django.test import override_settings  # noqa: E402
from django.utils import timezone  # noqa: E402

from . import notifications  # noqa: E402
from .capacity import run_overflow  # noqa: E402


class ExtraBase(BaseCase):
    """A second hospital (B) with its own staff and one ambulance, close to the first."""

    def setUp(self):
        super().setUp()
        self.amb2.hospital = self.hospital  # hospital A now owns both, none are shared
        self.amb2.save()
        self.staff_b = User.objects.create_user("staffb", password="s3cret-pass")
        self.other_hospital.staff.add(self.staff_b)
        self.amb_b = Ambulance.objects.create(name="B1", registration="B-1", hospital=self.other_hospital)

    def login_as(self, username):
        r = self.client.post("/api/auth/login/", {"username": username, "password": "s3cret-pass"}, format="json")
        self.assertEqual(r.status_code, 200, r.content)
        return {"HTTP_AUTHORIZATION": f"Token {r.json()['token']}"}

    def new_request(self, hospital=None, phone="0711111111", age_seconds=0, **over):
        req = EmergencyRequest.objects.create(
            hospital=hospital or self.hospital, pickup_latitude=-1.2864, pickup_longitude=36.8172,
            contact_phone=phone, emergency_type=over.pop("emergency_type", "accident"),
            casualties=over.pop("casualties", 1), conscious=over.pop("conscious", "yes"), **over,
        )
        if age_seconds:
            EmergencyRequest.objects.filter(pk=req.pk).update(created_at=timezone.now() - timedelta(seconds=age_seconds))
        req.refresh_from_db()
        return req

    def put_on_road(self, req, ambulance):
        EmergencyRequest.objects.filter(pk=req.pk).update(
            status=S.ACCEPTED, ambulance=ambulance, accepted_at=timezone.now()
        )


class TrackingLinkExpiryTests(ExtraBase):
    def test_live_details_stop_when_the_patient_arrives(self):
        pid = self.make_request().json()["public_id"]
        req = EmergencyRequest.objects.get()
        self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        d = {"HTTP_X_DRIVER_CODE": self.amb1.access_code}
        self.client.post("/api/driver/location/", {"lat": -1.29, "lng": 36.82}, format="json", **d)
        live = self.client.get(f"/api/emergencies/{pid}/").json()
        self.assertEqual(live["ambulance"]["latitude"], -1.29)
        self.assertIsNone(live["link_expires_in_seconds"])  # runs until the trip ends
        self.client.post("/api/driver/advance/", {"action": "picked_up"}, format="json", **d)
        self.client.post("/api/driver/advance/", {"action": "completed"}, format="json", **d)
        done = self.client.get(f"/api/emergencies/{pid}/").json()
        self.assertEqual(done["status"], "completed")
        self.assertIsNone(done["ambulance"])  # no more live position or driver phone
        self.assertGreater(done["link_expires_in_seconds"], 0)

    @override_settings(TRACKING_LINK_GRACE_SECONDS=60)
    def test_link_expires_after_the_grace_period(self):
        pid = self.make_request().json()["public_id"]
        EmergencyRequest.objects.update(status=S.COMPLETED, closed_at=timezone.now() - timedelta(seconds=30))
        self.assertEqual(self.client.get(f"/api/emergencies/{pid}/").status_code, 200)
        EmergencyRequest.objects.update(closed_at=timezone.now() - timedelta(seconds=120))
        r = self.client.get(f"/api/emergencies/{pid}/")
        self.assertEqual(r.status_code, 410)
        self.assertTrue(r.json()["expired"])
        self.assertNotIn("hospital", r.json())  # reveals nothing about the trip

    @override_settings(TRACKING_LINK_GRACE_SECONDS=60)
    def test_cancelled_links_expire_too_but_active_ones_never_do(self):
        pid = self.make_request().json()["public_id"]
        EmergencyRequest.objects.update(created_at=timezone.now() - timedelta(days=2))  # very old but still active
        self.assertEqual(self.client.get(f"/api/emergencies/{pid}/").status_code, 200)
        self.client.post(f"/api/emergencies/{pid}/cancel/")
        EmergencyRequest.objects.update(closed_at=timezone.now() - timedelta(seconds=500))
        self.assertEqual(self.client.get(f"/api/emergencies/{pid}/").status_code, 410)


@override_settings(SMS_BACKEND="memory")
class TrackingLinkSmsTests(ExtraBase):
    def setUp(self):
        super().setUp()
        notifications.OUTBOX.clear()

    def test_to_international(self):
        self.assertEqual(notifications.to_international("0712345678"), "+254712345678")
        self.assertEqual(notifications.to_international("254712345678"), "+254712345678")
        self.assertEqual(notifications.to_international("+254712345678"), "+254712345678")

    def test_caller_is_texted_the_tracking_link_on_dispatch(self):
        pid = self.make_request().json()["public_id"]
        self.assertEqual(notifications.OUTBOX, [])  # nothing is sent until an ambulance is assigned
        req = EmergencyRequest.objects.get()
        r = self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        self.assertEqual(len(notifications.OUTBOX), 1)
        sms = notifications.OUTBOX[0]
        self.assertEqual(sms["to"], "+254712345678")
        self.assertIn(f"/#/track/{pid}", sms["text"])
        self.assertIn("T-1", sms["text"])  # the plate
        self.assertIsNotNone(r.json()["tracking_sent_at"])
        self.assertIn(pid, r.json()["tracking_url"])

    @override_settings(SMS_BACKEND="africastalking", AT_USERNAME="", AT_API_KEY="")
    def test_a_failed_sms_never_blocks_the_dispatch(self):
        self.make_request()
        req = EmergencyRequest.objects.get()
        r = self.client.post(f"/api/dispatch/requests/{req.id}/assign/", {"ambulance_id": self.amb1.id}, format="json", **self.login())
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["status"], "accepted")
        self.assertIsNone(r.json()["tracking_sent_at"])  # staff can see it was not sent and share it by hand


class PriorityTests(ExtraBase):
    def test_priority_rules(self):
        self.assertEqual(self.new_request(emergency_type="cardiac").priority, 1)
        self.assertEqual(self.new_request(phone="0722", conscious="no").priority, 1)
        self.assertEqual(self.new_request(phone="0733", emergency_type="accident").priority, 2)
        self.assertEqual(self.new_request(phone="0744", emergency_type="other", casualties=3).priority, 2)
        self.assertEqual(self.new_request(phone="0755", emergency_type="other").priority, 3)

    def test_waiting_list_puts_the_most_serious_first_then_the_longest_wait(self):
        self.new_request(phone="0701", emergency_type="other", age_seconds=300)       # standard, waited longest
        self.new_request(phone="0702", emergency_type="cardiac", age_seconds=10)      # critical, just arrived
        self.new_request(phone="0703", emergency_type="cardiac", age_seconds=100)     # critical, waited longer
        data = self.client.get("/api/dispatch/overview/", **self.login()).json()
        self.assertEqual([r["contact_phone"] for r in data["active"]], ["0703", "0702", "0701"])
        self.assertEqual(data["active"][0]["priority_label"], "Critical")


class CapacityTests(ExtraBase):
    def test_nearby_api_reports_free_ambulances(self):
        def free():
            rows = self.client.get("/api/hospitals/nearby/", {"lat": -1.30, "lng": 36.80, "radius_km": 5}).json()["results"]
            return {h["name"]: (h["ambulance_fleet"], h["free_ambulances"]) for h in rows}
        self.assertEqual(free()["Test Hospital"], (2, 2))
        self.put_on_road(self.new_request(), self.amb1)
        self.assertEqual(free()["Test Hospital"], (2, 1))
        self.put_on_road(self.new_request(phone="0722"), self.amb2)
        self.assertEqual(free()["Test Hospital"], (2, 0))

    def test_shared_ambulances_count_for_every_hospital(self):
        shared = Ambulance.objects.create(name="Shared", registration="S-1")  # no hospital
        rows = self.client.get("/api/hospitals/nearby/", {"lat": -1.30, "lng": 36.80, "radius_km": 5}).json()["results"]
        by_name = {h["name"]: h for h in rows}
        self.assertEqual(by_name["Test Hospital"]["free_ambulances"], 3)
        self.assertEqual(by_name["Other Hospital"]["free_ambulances"], 2)  # its own one plus the shared one

    def test_overview_lists_alternatives_only_when_the_hospital_is_out(self):
        waiting = self.new_request(phone="0733")
        h = self.login()
        self.assertEqual(self.client.get("/api/dispatch/overview/", **h).json()["active"][0]["alternatives"], [])
        self.put_on_road(self.new_request(phone="0701"), self.amb1)
        self.put_on_road(self.new_request(phone="0702"), self.amb2)
        row = [r for r in self.client.get("/api/dispatch/overview/", **h).json()["active"] if r["id"] == waiting.id][0]
        self.assertEqual([a["name"] for a in row["alternatives"]], ["Other Hospital"])
        self.assertEqual(row["alternatives"][0]["free_ambulances"], 1)


@override_settings(OVERFLOW_AFTER_SECONDS=45, OVERFLOW_MIN_INTERVAL=0)
class OverflowTests(ExtraBase):
    def exhaust_hospital_a(self):
        self.put_on_road(self.new_request(phone="0701"), self.amb1)
        self.put_on_road(self.new_request(phone="0702"), self.amb2)

    def test_waiting_request_moves_to_a_hospital_with_a_free_ambulance(self):
        self.exhaust_hospital_a()
        stuck = self.new_request(phone="0733", age_seconds=60)
        self.assertEqual(run_overflow(force=True), 1)
        stuck.refresh_from_db()
        self.assertEqual(stuck.hospital_id, self.other_hospital.id)
        self.assertEqual(stuck.original_hospital_id, self.hospital.id)
        self.assertEqual(stuck.forward_count, 1)
        # the caller is told, and hospital B (not A) now sees it
        body = self.client.get(f"/api/emergencies/{stuck.public_id}/").json()
        self.assertEqual(body["hospital"]["name"], "Other Hospital")
        self.assertEqual(body["original_hospital_name"], "Test Hospital")
        self.assertEqual(body["forward_count"], 1)
        b_ids = [r["id"] for r in self.client.get("/api/dispatch/overview/", **self.login_as("staffb")).json()["active"]]
        a_ids = [r["id"] for r in self.client.get("/api/dispatch/overview/", **self.login()).json()["active"]]
        self.assertIn(stuck.id, b_ids)
        self.assertNotIn(stuck.id, a_ids)
        # and B can dispatch it with its own ambulance
        r = self.client.post(f"/api/dispatch/requests/{stuck.id}/assign/", {"ambulance_id": self.amb_b.id}, format="json", **self.login_as("staffb"))
        self.assertEqual(r.status_code, 200, r.content)

    def test_polling_the_tracking_page_triggers_the_overflow(self):
        self.exhaust_hospital_a()
        stuck = self.new_request(phone="0733", age_seconds=60)
        body = self.client.get(f"/api/emergencies/{stuck.public_id}/").json()
        self.assertEqual(body["hospital"]["name"], "Other Hospital")

    def test_not_moved_when_the_hospital_still_has_a_free_ambulance(self):
        self.put_on_road(self.new_request(phone="0701"), self.amb1)  # amb2 is still free
        stuck = self.new_request(phone="0733", age_seconds=600)
        self.assertEqual(run_overflow(force=True), 0)
        stuck.refresh_from_db()
        self.assertEqual(stuck.hospital_id, self.hospital.id)

    def test_not_moved_before_the_timeout(self):
        self.exhaust_hospital_a()
        stuck = self.new_request(phone="0733", age_seconds=10)
        self.assertEqual(run_overflow(force=True), 0)

    def test_never_moved_to_a_hospital_nobody_staffs_or_without_a_free_ambulance(self):
        self.exhaust_hospital_a()
        stuck = self.new_request(phone="0733", age_seconds=60)
        self.other_hospital.staff.clear()  # no one would see the request there
        self.assertEqual(run_overflow(force=True), 0)
        self.other_hospital.staff.add(self.staff_b)
        self.put_on_road(self.new_request(hospital=self.other_hospital, phone="0744"), self.amb_b)  # B is out too
        self.assertEqual(run_overflow(force=True), 0)
        stuck.refresh_from_db()
        self.assertEqual(stuck.hospital_id, self.hospital.id)

    def test_forwarding_is_limited(self):
        self.exhaust_hospital_a()
        stuck = self.new_request(phone="0733", age_seconds=60, forward_count=2)
        self.assertEqual(run_overflow(force=True), 0)

    def test_manual_forward_by_staff(self):
        self.exhaust_hospital_a()
        waiting = self.new_request(phone="0733")
        h = self.login()
        r = self.client.post(f"/api/dispatch/requests/{waiting.id}/forward/", {"hospital_id": self.other_hospital.id}, format="json", **h)
        self.assertEqual(r.status_code, 200, r.content)
        self.assertEqual(r.json()["hospital"]["id"], self.other_hospital.id)
        self.assertEqual(r.json()["forward_count"], 1)
        # gone from A's list afterwards
        self.assertEqual(self.client.post(f"/api/dispatch/requests/{waiting.id}/forward/", {"hospital_id": self.hospital.id}, format="json", **h).status_code, 404)

    def test_manual_forward_rules(self):
        waiting = self.new_request(phone="0733")
        h = self.login()
        post = lambda body: self.client.post(f"/api/dispatch/requests/{waiting.id}/forward/", body, format="json", **h)
        self.assertEqual(post({}).status_code, 400)
        self.assertEqual(post({"hospital_id": self.hospital.id}).status_code, 409)       # same hospital
        no_staff = Hospital.objects.create(name="Empty", latitude=-1.3, longitude=36.8)
        Ambulance.objects.create(name="E1", registration="E-1", hospital=no_staff)
        self.assertEqual(post({"hospital_id": no_staff.id}).status_code, 409)           # nobody staffs it
        self.put_on_road(self.new_request(hospital=self.other_hospital, phone="0744"), self.amb_b)
        self.assertEqual(post({"hospital_id": self.other_hospital.id}).status_code, 409) # no free ambulance
        self.assertEqual(post({"hospital_id": 99999}).status_code, 404)
        foreign = self.new_request(hospital=self.other_hospital, phone="0755")
        self.assertEqual(self.client.post(f"/api/dispatch/requests/{foreign.id}/forward/", {"hospital_id": self.hospital.id}, format="json", **h).status_code, 404)


class ResetLinkTests(ExtraBase):
    def test_reset_replaces_the_private_link(self):
        h = self.login()
        old = self.amb1.access_code
        r = self.client.post(f"/api/dispatch/ambulances/{self.amb1.id}/reset-link/", **h)
        self.assertEqual(r.status_code, 200)
        new = r.json()["access_code"]
        self.assertNotEqual(old, new)
        self.assertEqual(self.client.get("/api/driver/me/", HTTP_X_DRIVER_CODE=old).status_code, 401)
        self.assertEqual(self.client.get("/api/driver/me/", HTTP_X_DRIVER_CODE=new).status_code, 200)

    def test_cannot_reset_during_a_call_or_for_another_hospital(self):
        h = self.login()
        self.put_on_road(self.new_request(), self.amb1)
        self.assertEqual(self.client.post(f"/api/dispatch/ambulances/{self.amb1.id}/reset-link/", **h).status_code, 409)
        self.assertEqual(self.client.post(f"/api/dispatch/ambulances/{self.amb_b.id}/reset-link/", **h).status_code, 404)
