import { useCallback, useEffect, useRef, useState } from "react";
import { fetchNearby, fetchServices } from "../api";
import { fetchRoute } from "../routing";
import EmergencyBar from "../components/EmergencyBar";
import PlaceSearch from "../components/PlaceSearch";
import Filters from "../components/Filters";
import HospitalMap from "../components/HospitalMap";
import HospitalCard from "../components/HospitalCard";
import HospitalProfile from "../components/HospitalProfile";
import { activeRequest } from "../session";
import JourneySteps from "../components/JourneySteps";
import { scrollIntoViewOnPhone } from "../scroll";

export default function HomePage() {
  const activeId = activeRequest.get();
  const listRef = useRef(null);
  const scrollNext = useRef(false); // set when the person asks for a new location
  const [origin, setOrigin] = useState(null); // { lat, lng, label }
  const [geoState, setGeoState] = useState("idle"); // idle | asking | ok | denied | unavailable | unsupported
  const [hospitals, setHospitals] = useState([]);
  const [services, setServices] = useState([]);
  const [filters, setFilters] = useState({ services: [], open24h: false });
  const [selectedId, setSelectedId] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [widened, setWidened] = useState(false);
  const [demoMode, setDemoMode] = useState(true); // assume demo until the API says otherwise
  const [retryKey, setRetryKey] = useState(0);
  const [route, setRoute] = useState(null);
  const [routeState, setRouteState] = useState("idle"); // idle | loading | ok | error

  // Ask the browser for the person's position.
  const locate = useCallback(() => {
    if (!("geolocation" in navigator)) {
      setGeoState("unsupported");
      return;
    }
    setGeoState("asking");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoState("ok");
        setSelectedId(null);
        setOrigin({ lat: pos.coords.latitude, lng: pos.coords.longitude, label: "Your current location" });
      },
      (err) => setGeoState(err.code === 1 ? "denied" : "unavailable"),
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 }
    );
  }, []);

  // Try to find the person as soon as the app opens.
  useEffect(() => {
    locate();
  }, [locate]);

  useEffect(() => {
    fetchServices().then(setServices).catch(() => {});
  }, []);

  // Reload hospitals whenever the location or filters change.
  useEffect(() => {
    if (!origin) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    fetchNearby({ lat: origin.lat, lng: origin.lng, ...filters, signal: controller.signal })
      .then((data) => {
        setHospitals(data.results);
        setWidened(data.widened);
        setDemoMode(data.demo_mode);
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError("Cannot reach the MediRoute server. Check your connection.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [origin, filters, retryKey]);

  const selected = hospitals.find((h) => h.id === selectedId) || null;
  const selectedKey = selected?.id ?? null;

  // Road route from the patient to the chosen hospital, drawn inside the app.
  useEffect(() => {
    if (!origin || !selected) {
      setRoute(null);
      setRouteState("idle");
      return;
    }
    const controller = new AbortController();
    setRoute(null);
    setRouteState("loading");
    fetchRoute(origin, { lat: selected.latitude, lng: selected.longitude }, controller.signal)
      .then((r) => {
        setRoute(r);
        setRouteState("ok");
      })
      .catch((e) => {
        if (e.name !== "AbortError") setRouteState("error");
      });
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [origin, selectedKey]);

  const pickPlace = (place) => {
    scrollNext.current = true;
    setGeoState("idle");
    setSelectedId(null);
    setOrigin({ lat: place.lat, lng: place.lng, label: place.label });
  };

  const moveOrigin = (lat, lng) => {
    setSelectedId(null);
    setOrigin({ lat, lng, label: "The pin you placed" });
  };

  const userLocate = () => {
    scrollNext.current = true;
    locate();
  };

  // After the person picks a place (or taps locate), bring the hospital list into view on phones.
  useEffect(() => {
    if (scrollNext.current && !loading && hospitals.length > 0) {
      scrollNext.current = false;
      scrollIntoViewOnPhone(listRef.current);
    }
  }, [loading, hospitals]);

  const select = (id) => {
    setSelectedId(id);
    window.scrollTo({ top: 0 }); // on phones, bring the map back into view
  };

  return (
    <div className="app">
      <EmergencyBar demoMode={demoMode} />
      <JourneySteps current={!origin ? 1 : !selected ? 2 : 3} />

      {activeId && (
        <a className="active-banner" href={`#/track/${activeId}`}>
          You have an emergency request in progress. Tap to view it.
        </a>
      )}

      <main className="main">
        <section className="map-wrap" aria-label="Map">
          <HospitalMap
            origin={origin}
            hospitals={hospitals}
            selected={selected}
            route={route}
            onSelect={select}
            onMoveOrigin={moveOrigin}
          />
        </section>

        <section className="panel">
          <PlaceSearch
            geoState={geoState}
            originLabel={origin?.label}
            onLocate={userLocate}
            onPick={pickPlace}
          />

          {selected ? (
            <HospitalProfile
              hospital={selected}
              origin={origin}
              route={route}
              routeState={routeState}
              onBack={() => setSelectedId(null)}
            />
          ) : (
            <div ref={listRef} className="scroll-target list-block">
              <Filters services={services} filters={filters} onChange={setFilters} />

              <div aria-live="polite">
                {!origin && geoState !== "asking" && (
                  <p className="empty">Share your location or search a place to see the nearest hospitals.</p>
                )}
                {loading && <p className="empty">Finding hospitals...</p>}
                {error && (
                  <div className="note note-warn">
                    <p>{error}</p>
                    <button className="btn btn-dark" onClick={() => setRetryKey((k) => k + 1)}>Try again</button>
                  </div>
                )}
                {origin && !loading && !error && hospitals.length === 0 && (
                  <p className="empty">
                    No hospitals found within 100 km{filters.services.length || filters.open24h ? " with these filters" : ""}.
                    Call 999 or 112.
                  </p>
                )}
                {widened && !loading && hospitals.length > 0 && (
                  <p className="note">No hospital within 25 km. Showing the nearest within 100 km.</p>
                )}
              </div>

              {hospitals.length > 0 && (
                <ul className="cards">
                  {hospitals.map((h) => (
                    <HospitalCard key={h.id} hospital={h} onSelect={select} />
                  ))}
                </ul>
              )}
            </div>
          )}

          <p className="footer-links">
            Hospital staff: <a href="#/hospital">sign in</a>. Ambulance drivers: open the private link your hospital sent you.
          </p>
        </section>
      </main>
    </div>
  );
}
