> Full system documentation (flow, stack, modules, API) is in the top-level `README.md`.

# MediRoute backend (Django + DRF)

## Setup
```bash
python -m venv venv
source venv/bin/activate        # Windows: venv\Scripts\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_hospitals          # sample Nairobi + Nyeri hospitals
python manage.py seed_demo               # demo hospital login + 2 demo ambulances (prints their private links)
python manage.py createsuperuser         # for /admin/
python manage.py runserver
```

Uses SQLite by default. To use PostgreSQL, set `POSTGRES_DB` (plus optional
`POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_HOST`, `POSTGRES_PORT`) before running.

## Endpoints
| Method | URL | Purpose |
|---|---|---|
| GET | `/api/health/` | Health check + `demo_mode` flag |
| GET | `/api/services/` | List of emergency services (for filter chips) |
| GET | `/api/hospitals/nearby/?lat=&lng=` | Nearest hospitals, sorted by distance |
| GET | `/api/hospitals/<id>/?lat=&lng=` | Hospital profile (+ distance if coords given) |

Nearby options: `radius_km` (default 25), `limit` (default 15, max 50),
`service=<slug>` (repeatable), `emergency_only=true`, `open_24h=true`, `ambulance=true`.

Example:
```
/api/hospitals/nearby/?lat=-1.2864&lng=36.8172&service=icu&open_24h=true
```

## Three roles
- **User**: no login. The random request id in the tracking link is their key.
- **Hospital staff**: log in. Linked to a hospital (admin -> Hospitals -> Staff). They only see requests for their own hospital and can only use its ambulances (or ambulances with no hospital set). Superusers see everything.
- **Ambulance**: no code to type. The hospital copies the ambulance's private link from its screen (or from admin -> Ambulances) and sends it to the driver. Treat the link like a password.

## Emergency endpoints
| Who | Method | URL | Purpose |
|---|---|---|---|
| Public | POST | `/api/emergencies/` | Create a request (rate limited: 6 per hour) |
| Public | GET | `/api/emergencies/<id>/` | Follow a request (the id is the key) |
| Public | POST | `/api/emergencies/<id>/cancel/` | Cancel while waiting or accepted |
| Hospital | POST | `/api/auth/login/` | Returns a token. Send as `Authorization: Token <token>` |
| Hospital | GET | `/api/dispatch/overview/` | Waiting, active, recent requests + ambulances |
| Hospital | POST | `/api/dispatch/requests/<id>/assign/` | `{ambulance_id}` |
| Hospital | POST | `/api/dispatch/requests/<id>/decline/` | No ambulance can go |
| Ambulance | GET | `/api/driver/me/` | Header `X-Driver-Code` (the link token). Returns the current job |
| Ambulance | POST | `/api/driver/location/` | `{lat, lng}` |
| Ambulance | POST | `/api/driver/advance/` | `{action: "picked_up" \| "completed"}` |

Status flow: `pending -> accepted -> picked_up -> completed` (or `cancelled` / `declined`).
Add ambulances and hospital staff in `/admin/`. Set `FRONTEND_URL` if your frontend is not on http://localhost:5173.

## Data
- `seed_hospitals`: 9 sample hospitals. Coordinates are approximate and there are no phone numbers.
- `import_osm --area nairobi|nyeri` pulls real hospital data from OpenStreetMap (needs internet).
- Everything starts **unverified**. Review each hospital in `/admin/`, add the phone number, and tick **verified**.
  Never show an unchecked phone number as reliable in an emergency app.
