# MediRoute: emergency hospital and ambulance response

MediRoute helps a person in an emergency find the nearest hospitals, see which ones can send an ambulance, request one, and watch it arrive live on a map. There is **no login for the public**. Hospitals manage requests from a dashboard, and ambulance drivers open a private link on their phone.

> **Demo mode.** No real ambulance provider is connected yet, so the app shows a "Demo mode" banner and tells people to call 999 or 112 for real help. Switch it off (`DEMO_MODE=0`) only once a real provider has agreed to accept requests. The app never claims an ambulance is coming until a hospital has accepted the request.

---

## 1. The three interfaces

| Interface | Who | Login | Address |
|---|---|---|---|
| **User** | Anyone with an emergency | None. The random request id in the tracking link is the key | `/` and `#/track/<request id>` |
| **Hospital** | Hospital dispatch staff | Username and password | `#/hospital` |
| **Ambulance** | Ambulance driver | None to type. The hospital sends a private link | `#/ambulance/<private token>` |

A fourth screen, the Django admin (`/admin/`), is for the system owner only: adding hospitals, ambulances and staff accounts.

---

## 2. System flow

### 2.1 Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + Vite)"]
        U["User screens<br/>search, request, track"]
        H["Hospital dashboard"]
        A["Ambulance screen"]
    end
    subgraph Server["Django + DRF"]
        API["REST API<br/>/api/..."]
        CAP["capacity.py<br/>free ambulances, overflow"]
        SMS["notifications.py<br/>tracking-link SMS"]
        DB[("SQLite / PostgreSQL")]
    end
    U -->|"poll every 3 s"| API
    H -->|"poll every 3 s"| API
    A -->|"poll jobs, send GPS"| API
    API --> CAP
    API --> DB
    API --> SMS
    SMS -.->|"optional"| AT["Africa's Talking SMS"]
    U -.-> OSRM["OSRM routing"]
    A -.-> OSRM
    U -.-> TILES["Esri / OpenStreetMap map tiles"]
    U -.-> NOM["Nominatim place search"]
```

The browser talks to Django only through JSON. Maps, routes and place search come straight from free public services, so Django never handles map traffic.

### 2.2 One emergency, start to finish

```mermaid
sequenceDiagram
    participant P as Person (user)
    participant API as Django API
    participant H as Hospital staff
    participant D as Ambulance driver
    P->>API: Find hospitals near my location
    API-->>P: Nearest hospitals, distance, free ambulances
    P->>API: Request ambulance (location, details, phone)
    API-->>P: Request id, status "pending"
    loop every 3 s
        P->>API: Status?
    end
    H->>API: Overview (waiting requests, sorted by priority)
    H->>API: Assign ambulance
    API-->>P: SMS with live tracking link (automatic)
    D->>API: Open private link, send GPS every 4 s
    API-->>P: Ambulance position, driver, plate
    D->>API: Patient picked up
    D->>API: Arrived at hospital
    API-->>P: "You have arrived". Live details switch off
    Note over P,API: A few minutes later the tracking link expires (HTTP 410)
```

Step by step:

1. **Locate.** The browser shares the person's position, or they search a place or drag the pin. The journey bar at the top shows `Location, Hospital, Request, Ambulance, Arrived`.
2. **Choose a hospital.** The list is sorted by distance and shows services, 24-hour status, whether details are checked, and **how many ambulances are free**. Opening a hospital draws the road route to it and offers Call, Directions and Request.
3. **Request.** A short form (what happened, how many hurt, awake or not, phone number), then a **Confirm emergency** screen. The page scrolls to each step automatically.
4. **Waiting.** The person sees "Finding an ambulance". If nobody accepts in 60 seconds, or the hospital declines, a black panel offers **Call 999** and **Call 112**.
5. **Dispatch.** The hospital assigns a free ambulance. The system **texts the caller their live tracking link automatically**.
6. **Live tracking.** The person sees the ambulance moving, the ETA ("Arriving in 4 min"), the driver, the plate and a call button. After pickup the route switches to the hospital.
7. **Arrival and expiry.** When the driver taps "Arrived at hospital" the ambulance's live position and the driver's phone number are removed from the response immediately. The link stops working a few minutes later (`TRACKING_LINK_GRACE_SECONDS`, default 10 minutes) and returns "expired".

### 2.3 Request status

```mermaid
stateDiagram-v2
    [*] --> pending: person confirms
    pending --> accepted: hospital assigns an ambulance
    pending --> declined: hospital cannot send
    pending --> cancelled: person cancels
    pending --> pending: passed to another hospital
    accepted --> picked_up: driver taps "Patient picked up"
    accepted --> cancelled: person cancels
    picked_up --> completed: driver taps "Arrived at hospital"
    completed --> [*]
    cancelled --> [*]
    declined --> [*]
```

A patient who has been picked up can no longer cancel the request from the tracking page.

### 2.4 What if a hospital runs out of ambulances?

```mermaid
flowchart TD
    A["New request arrives"] --> B{"Does the hospital have a free ambulance?"}
    B -->|Yes| C["Staff assign one; caller is texted the tracking link"]
    B -->|No| D["Hospital screen warns: all ambulances busy"]
    D --> E["Staff can forward it by hand to a nearby hospital that has a free ambulance"]
    D --> F{"Still waiting after 45 s?"}
    F -->|No| D
    F -->|Yes| I{"Passed on fewer than 2 times?"}
    I -->|Yes| G["System passes it to the nearest hospital with staff on duty and a free ambulance"]
    I -->|No| J["Stays where it is; the caller is told to call 999"]
    G --> H["Caller is told which hospital took over"]
    H --> B
```

Rules behind it:

- **Capacity** is counted live: a hospital's own active ambulances that are not on a call, plus any "shared" ambulances with no hospital set.
- **Priority** orders the waiting list: *Critical* (patient not responding, or cardiac, breathing or bleeding), *Urgent* (accident, or 3 or more hurt), then *Standard*. Ties go to the longest wait. This only orders the screen. It is **not a medical triage tool**, and the dispatcher always decides.
- **Automatic overflow** only targets hospitals that have staff accounts (so the request is seen by a person) and their *own* free ambulance, within 30 km of the **patient**, and at most twice per request.
- There is no background worker. The overflow check runs whenever the caller's page or the hospital dashboard polls (at most every 3 seconds).
- The public hospital list shows `N ambulances free`, `All ambulances busy` or `No ambulance listed`, so people can choose a hospital that can actually send one.

### 2.5 The tracking link

| Moment | What the link shows |
|---|---|
| Request sent, ambulance not yet assigned | Waiting status and the hospital |
| Ambulance assigned and on the road | Live position, ETA, driver name, plate, driver phone |
| Patient arrived | "You have arrived". **Live position and driver phone are gone** |
| A few minutes later | HTTP 410. The page says the link has expired and shows nothing about the trip |

The hospital screen also shows whether the link was texted, with **Copy tracking link** and **Text it** buttons as a manual backup (for example if SMS is not configured).

---

## 3. Technology stack

### Backend
| Part | Technology | Used for |
|---|---|---|
| Language | Python 3 | Everything server-side |
| Framework | **Django 6.1** | Models, admin, migrations, URL routing |
| API | **Django REST Framework 3.18** | JSON endpoints, token authentication, throttling |
| Cross-origin | **django-cors-headers 4.9** | Lets the React app (another port) call the API |
| Auth | DRF `authtoken` | Hospital staff login token |
| Database | **SQLite** (default) or **PostgreSQL** (set `POSTGRES_DB`) | Hospitals, requests, ambulances |
| Distance | Haversine formula in `hospitals/geo.py` | Nearest hospitals without GIS software |
| SMS | `urllib` + Africa's Talking REST API (optional) | Tracking link to the caller |

### Frontend
| Part | Technology | Used for |
|---|---|---|
| UI | **React 19** | All screens |
| Build tool | **Vite 8** | Dev server and production build |
| Maps | **Leaflet 1.9** + **react-leaflet 5** | Maps, pins, routes, labels |
| Font | **Inter** (`@fontsource/inter`) | Typography, bundled so it works offline |
| Routing | Small hash router (`router.js`) | `#/track/...`, `#/hospital`, `#/ambulance/...` |

### Free external services (no account or key needed)
| Service | Used for | Note |
|---|---|---|
| **OSRM** public demo server | Road routes, distance, ETA | No traffic data. Use your own OSRM or a paid provider in production |
| **Nominatim** (OpenStreetMap) | Place search | One request per button press (usage policy) |
| **Esri** and **OpenStreetMap** tiles | Map background | The app switches source automatically if one fails; there is also a "Map:" button |
| **OpenStreetMap Overpass** | `import_osm` command: real hospital data | Needs internet when you run the command |
| **Africa's Talking** (optional) | Real SMS | Needs `AT_USERNAME` and `AT_API_KEY` |

---

## 4. Modules

### 4.1 Backend (`mediroute-backend/`)

| Module | Responsibility |
|---|---|
| `config/settings.py` | Settings, read from environment variables (DB, CORS, throttle rates, SMS, overflow, demo mode) |
| `config/urls.py` | Mounts `/admin/` and `/api/` |
| **`hospitals/`** | Hospital data and the public search |
| `hospitals/models.py` | `Hospital` (location, phone, services, `verified`, `staff`) and `Service` |
| `hospitals/geo.py` | `haversine_km`, `bounding_box`, rough ETA |
| `hospitals/views.py` | `nearby` (sorted by distance, with live ambulance capacity), hospital detail, services, health |
| `hospitals/management/commands/seed_hospitals.py` | Nine sample hospitals (Nairobi and Nyeri), all unverified |
| `hospitals/management/commands/import_osm.py` | Imports real hospitals from OpenStreetMap |
| **`emergencies/`** | Requests, ambulances, dispatch, tracking |
| `emergencies/models.py` | `Ambulance`, `EmergencyRequest` (status, priority, forwarding fields, tracking fields) |
| `emergencies/serializers.py` | What each role may see (the caller never sees contact details or the driver code) |
| `emergencies/views.py` | Public endpoints, hospital endpoints, driver endpoints |
| `emergencies/permissions.py` | `IsHospitalStaff` and per-hospital scoping |
| `emergencies/capacity.py` | Free-ambulance counts, nearby alternatives, forwarding and automatic overflow |
| `emergencies/notifications.py` | SMS backends (`console`, `memory`, `africastalking`); a failure never blocks a dispatch |
| `emergencies/management/commands/seed_demo.py` | Demo hospital logins, two hospitals and three ambulances with private links |

### 4.2 Frontend (`mediroute-frontend/src/`)

| File | Responsibility |
|---|---|
| `App.jsx`, `router.js` | Chooses the screen from the URL hash |
| `api.js` | Every call to Django in one place, plus error messages |
| `routing.js`, `useLiveRoute.js` | OSRM routes, ETA, formatting; refreshes a route from a moving ambulance |
| `session.js` | Remembers the active request, staff token and driver link |
| `scroll.js` | Scrolls to the next step after the person acts |
| `mapStyle.js` | Map sources and pin icons (drawn in CSS, no image files) |
| `pages/HomePage.jsx` | Search, hospital list and profile |
| `pages/TrackPage.jsx` | The caller's live tracking |
| `pages/HospitalPage.jsx` | Staff dashboard: requests, priority, forwarding, ambulances, links |
| `pages/AmbulancePage.jsx` | Driver job, navigation, GPS sharing, demo driving simulation |
| `components/MapShell.jsx` | Map container with resize fix, source fallback and the "Map:" switch |
| `components/HospitalMap.jsx`, `LiveMap.jsx`, `DispatchMap.jsx` | The three maps (labels on hospitals, route and ambulance) |
| `components/EmergencyForm.jsx` | Request form and Confirm screen |
| `components/JourneySteps.jsx` | The five-step progress bar |
| `components/EmergencyBar.jsx` | Top bar with the 999 / 112 buttons and the demo banner |
| `components/PlaceSearch.jsx`, `Filters.jsx`, `HospitalCard.jsx`, `HospitalProfile.jsx`, `Icons.jsx` | Search, filters, list and profile pieces |
| `styles.css` | The black-and-white design system |

---

## 5. Data model

```
Hospital ──< Ambulance           (an ambulance may belong to one hospital, or to none = shared)
Hospital >──< User               (staff who may manage that hospital's requests)
Hospital >──< Service            (trauma, ICU, maternity ...)
Hospital ──< EmergencyRequest    (current hospital)
Hospital ──< EmergencyRequest    (original hospital, set when a request was passed on)
Ambulance ──< EmergencyRequest   (assigned ambulance)
```

Important `EmergencyRequest` fields: `public_id` (random UUID used in the tracking link), `status`, pickup coordinates, `contact_phone`, `emergency_type`, `casualties`, `conscious`, `forward_count`, `tracking_sent_at`, and the timestamps `created_at`, `accepted_at`, `picked_up_at`, `completed_at`, `closed_at`.

---

## 6. API reference

Base path: `/api/`. "Hospital" endpoints need `Authorization: Token <token>`. "Driver" endpoints need the header `X-Driver-Code: <token from the private link>`.

| Who | Method | Path | Purpose |
|---|---|---|---|
| Public | GET | `health/` | Health check and `demo_mode` flag |
| Public | GET | `services/` | Services for the filter chips |
| Public | GET | `hospitals/nearby/?lat=&lng=` | Nearest hospitals with `free_ambulances`. Options: `radius_km`, `limit`, `service`, `open_24h`, `emergency_only` |
| Public | GET | `hospitals/<id>/` | One hospital |
| Public | POST | `emergencies/` | Create a request (6 per hour per device) |
| Public | GET | `emergencies/<id>/` | Follow a request. Returns **410** after the link has expired |
| Public | POST | `emergencies/<id>/cancel/` | Cancel while waiting or accepted |
| Hospital | POST | `auth/login/` | Returns a token |
| Hospital | GET | `dispatch/overview/` | Requests (sorted by priority), ambulances, nearby alternatives, hospital pins |
| Hospital | POST | `dispatch/requests/<id>/assign/` | `{ambulance_id}`. Texts the caller the tracking link |
| Hospital | POST | `dispatch/requests/<id>/decline/` | This hospital cannot send |
| Hospital | POST | `dispatch/requests/<id>/forward/` | `{hospital_id}`. Pass to a hospital with a free ambulance |
| Hospital | POST | `dispatch/ambulances/<id>/reset-link/` | New private link; the old one stops working |
| Driver | GET | `driver/me/` | The ambulance and its current job |
| Driver | POST | `driver/location/` | `{lat, lng}` |
| Driver | POST | `driver/advance/` | `{action: "picked_up" \| "completed"}` |

---

## 7. Configuration

| Variable | Default | Meaning |
|---|---|---|
| `SECRET_KEY` | insecure dev key | **Set this on a real server** |
| `DEBUG` | `1` | Set `0` in production |
| `ALLOWED_HOSTS` | empty | Comma-separated host names |
| `CORS_ORIGINS` | empty | Extra allowed frontend addresses (comma-separated) |
| `FRONTEND_URL` | `http://localhost:5173` | Used inside SMS tracking links and admin links. **Must be the public address in production** |
| `DEMO_MODE` | `1` | Shows the demo banner. Turn off only with a real provider |
| `POSTGRES_DB` (+ `_USER`, `_PASSWORD`, `_HOST`, `_PORT`) | unset (SQLite) | Use PostgreSQL |
| `SMS_BACKEND` | `console` | `console`, `memory` or `africastalking` |
| `AT_USERNAME`, `AT_API_KEY`, `AT_SANDBOX` | unset, unset, `1` | Africa's Talking credentials |
| `TRACKING_LINK_GRACE_SECONDS` | `600` | How long the link works after the trip ends |
| `OVERFLOW_AFTER_SECONDS` | `45` | Wait before a request is passed to another hospital |
| `VITE_API_URL` (frontend) | `http://127.0.0.1:8000/api` | Where the API lives |

---

## 8. Run it

**Backend**
```bash
cd mediroute-backend
python -m venv venv && source venv/bin/activate      # Windows: venv\Scripts\activate
pip install -r requirements.txt
python manage.py migrate
python manage.py seed_hospitals          # sample hospitals
python manage.py seed_demo               # demo hospital logins, ambulances, driver links
python manage.py createsuperuser         # for /admin/
python manage.py runserver
```

**Frontend**
```bash
cd mediroute-frontend
npm install
npm run dev                              # http://localhost:5173
```

**Try the whole flow in three browser tabs**
1. Tab 1: `localhost:5173`. Pick a hospital, request an ambulance, confirm.
2. Tab 2: `localhost:5173/#/hospital`. Sign in as `hospital`, choose an ambulance, press **Send**. (The caller's SMS appears in the Django terminal in demo mode.)
3. Tab 3: open the ambulance's private link (**Ambulances** tab, "Copy driver link"). Turn on **Demo: simulate driving**. Tab 1 now shows the ambulance moving.

**See the overflow:** assign both of the Nairobi Hospital's ambulances, then make a third request to the same hospital. After about 45 seconds it moves to Kenyatta National Hospital (sign in as `hospital2` to dispatch it).

---

## 9. Security and privacy

- **No accounts for the public.** The request id is a random UUID. Whoever has the tracking link can follow that one request.
- **Tracking links expire.** After arrival the ambulance position and driver phone are removed, and the link later returns 410.
- **Contact details stay private.** The tracking endpoint never returns the caller's phone number or the driver's access token.
- **Hospital isolation.** Staff only see and act on requests for their own hospital, and may only use their own (or shared) ambulances. Another hospital's request returns "not found".
- **Driver link is a bearer secret.** Anyone holding it can act as that ambulance. Send it privately, and use **Reset link** if a phone is lost.
- **Abuse limits.** Requests are rate-limited per device (6/hour), logins 10/minute, and a second request from a phone with an open request returns the existing one.
- **Atomic dispatch.** Assigning, declining and forwarding use conditional updates, so two staff clicking at once cannot both win.
- **Demo data is unverified.** Seeded hospitals have approximate coordinates and no phone numbers. Verify each one in `/admin/` before relying on it.

## 10. Testing

- **Backend:** 53 automated tests (`python manage.py test`). They cover the API, permissions, hospital isolation, status flow, expiry, SMS, priority, capacity, overflow, forwarding and link reset.
- **Frontend:** there is no automated test suite yet. During development the screens were checked by mounting them in a simulated browser against a live backend.
- **Not covered by tests:** real GPS, real SMS delivery, and the look of the screens on real devices. Test those by hand.

## 11. Known limitations and next steps

- Updates use polling (every 3 to 4 seconds), not WebSockets. Fine for a prototype; use Django Channels for scale.
- The public OSRM server has no traffic data and no uptime promise.
- Africa's Talking sending is written but has not been tested against the live service. Try it in their sandbox first.
- Overflow only considers hospitals with staff accounts and their own free ambulance.
- A real deployment needs HTTPS (browsers only share location on secure pages), PostgreSQL, a proper web server, and a real ambulance provider before demo mode is switched off.
- Possible next features: ambulance and staff management screens in the dashboard, phone verification (OTP) for requests, an audit log, offline hospital list.
