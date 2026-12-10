"""Sending the caller their live-tracking link.

Sending must never break a dispatch: every backend catches its own errors and returns False.
"""
import json
import logging
import urllib.parse
import urllib.request

from django.conf import settings
from django.utils import timezone

logger = logging.getLogger("mediroute.sms")

OUTBOX = []  # filled by the "memory" backend, which the tests read


def to_international(phone):
    """0712345678 -> +254712345678 (Kenya). Numbers already in +format are kept."""
    phone = phone.strip()
    if phone.startswith("+"):
        return phone
    if phone.startswith("0"):
        return "+254" + phone[1:]
    if phone.startswith("254"):
        return "+" + phone
    return "+" + phone


def _africastalking(to, text):
    host = "api.sandbox.africastalking.com" if settings.AT_SANDBOX else "api.africastalking.com"
    data = urllib.parse.urlencode({"username": settings.AT_USERNAME, "to": to, "message": text}).encode()
    req = urllib.request.Request(
        f"https://{host}/version1/messaging",
        data=data,
        headers={
            "apiKey": settings.AT_API_KEY,
            "Accept": "application/json",
            "Content-Type": "application/x-www-form-urlencoded",
        },
    )
    with urllib.request.urlopen(req, timeout=8) as resp:
        body = json.load(resp)
    recipients = body.get("SMSMessageData", {}).get("Recipients", [])
    return bool(recipients) and all(r.get("statusCode") in (100, 101, 102) for r in recipients)


def send_sms(phone, text):
    """Returns True if the message was handed to the backend."""
    to = to_international(phone)
    backend = settings.SMS_BACKEND
    try:
        if backend == "memory":
            OUTBOX.append({"to": to, "text": text})
            return True
        if backend == "africastalking":
            if not (settings.AT_USERNAME and settings.AT_API_KEY):
                logger.warning("SMS not sent: AT_USERNAME / AT_API_KEY are not set.")
                return False
            return _africastalking(to, text)
        # "console": print it so the demo shows what the caller would receive
        logger.info("SMS to %s: %s", to, text)
        print(f"[SMS demo] to {to}: {text}")
        return True
    except Exception:  # never let a failed SMS break a dispatch
        logger.exception("SMS failed")
        return False


def notify_dispatched(emergency):
    """Tell the caller an ambulance is coming and give them the live-tracking link."""
    from .models import EmergencyRequest

    amb = emergency.ambulance
    who = f"{amb.name} ({amb.registration})" if amb else "An ambulance"
    text = (
        f"MediRoute: {who} is on the way to you. Track it live: {emergency.tracking_url} "
        "The link stops working once the patient reaches the hospital."
    )
    sent = send_sms(emergency.contact_phone, text)
    if sent:
        EmergencyRequest.objects.filter(pk=emergency.pk).update(tracking_sent_at=timezone.now())
    return sent
