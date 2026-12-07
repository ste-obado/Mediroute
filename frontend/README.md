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
- `#/track/<request id>` the person's request status
- `#/dispatch` dispatcher login and dashboard
- `#/driver` driver page (enter the ambulance code)

## Notes
- Browsers only share location on `localhost` or `https://` pages. Deploy over HTTPS.
- Place search uses OpenStreetMap Nominatim, one request per button press (their usage rules).

## Structure
- `src/api.js` all calls to the Django API
- `src/App.jsx` state: location, hospitals, filters, selected hospital
- `src/components/` map, search, filters, hospital card, hospital profile
