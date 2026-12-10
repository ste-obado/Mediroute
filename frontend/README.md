> Full system documentation (flow, stack, modules, API) is in the top-level `README.md`.

# MediRoute frontend (React + Vite)

## Run (two terminals)
Terminal 1, backend (from `mediroute-backend`):
```bash
python manage.py runserver
```
Terminal 2, frontend (from this folder):
```bash
npm install
npm run dev
```
Open http://localhost:5173 and allow location when the browser asks.

The API address defaults to `http://127.0.0.1:8000/api`. To change it, copy `.env.example` to `.env`.

## Screens (hash routes)
- `/` hospital search, map, profile, request form
- `#/track/<request id>` live tracking for the person (no login)
- `#/hospital` hospital staff sign-in and requests
- `#/ambulance/<private token>` the driver's page, opened from the link the hospital sends

On the ambulance page, turn on **Demo: simulate driving** to test tracking on one computer.

## Notes
- Browsers only share location on `localhost` or `https://` pages. Deploy over HTTPS.
- Map backgrounds need no account or key: Esri light grey (default), Esri streets, OpenStreetMap. Use the **Map:** button on the map to switch; your choice is remembered. (CARTO's free tiles now require an API key, so they are not used.)
- Routes: the free OSRM demo server (no traffic data; fine for a prototype, not for production).
- Place search uses OpenStreetMap Nominatim, one request per button press (their usage rules).

## Structure
- `src/api.js` all calls to the Django API
- `src/App.jsx` state: location, hospitals, filters, selected hospital
- `src/components/` map, search, filters, hospital card, hospital profile
