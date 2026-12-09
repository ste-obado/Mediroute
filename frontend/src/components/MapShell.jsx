import { useEffect, useRef, useState } from "react";
import { MapContainer, TileLayer, useMap } from "react-leaflet";
import { PROVIDERS } from "../mapStyle";

const STORAGE_KEY = "mediroute.mapProvider";

function savedIndex() {
  try {
    const n = Number(window.localStorage.getItem(STORAGE_KEY));
    return Number.isInteger(n) && n >= 0 && n < PROVIDERS.length ? n : 0;
  } catch {
    return 0;
  }
}

// A map inside a flexible layout can start with no size, which leaves the background grey and
// shows only the pins and the route. Re-measuring whenever the box changes fixes that.
function Resizer() {
  const map = useMap();
  useEffect(() => {
    const el = map.getContainer();
    const fix = () => map.invalidateSize();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(fix) : null;
    observer?.observe(el);
    const early = setTimeout(fix, 100);
    const late = setTimeout(fix, 700);
    return () => {
      observer?.disconnect();
      clearTimeout(early);
      clearTimeout(late);
    };
  }, [map]);
  return null;
}

// Shows the current map background. After several tiles in a row fail, it moves to the next source.
function Tiles({ provider, onGiveUp, onLoaded }) {
  const errors = useRef(0);
  const handlers = {
    tileerror() {
      errors.current += 1;
      if (errors.current === 4) onGiveUp();
    },
    tileload() {
      errors.current = 0;
      onLoaded();
    },
  };
  return provider.layers.map((layer, i) => (
    <TileLayer
      key={`${provider.name}:${i}`}
      attribution={i === 0 ? provider.attribution : undefined}
      url={layer.url}
      eventHandlers={i === 0 ? handlers : undefined}
      {...layer.options}
    />
  ));
}

export default function MapShell({ className = "map", children, ...mapProps }) {
  const [index, setIndex] = useState(savedIndex);
  const [failedAll, setFailedAll] = useState(false);

  const choose = (i) => {
    setIndex(i);
    setFailedAll(false);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(i));
    } catch {
      /* storage blocked: the choice just is not remembered */
    }
  };
  const nextIndex = (index + 1) % PROVIDERS.length;

  // Called when the current source keeps failing.
  const giveUp = () => {
    if (index < PROVIDERS.length - 1) setIndex(index + 1);
    else setFailedAll(true);
  };

  return (
    <div className="map-shell">
      <MapContainer className={className} scrollWheelZoom {...mapProps}>
        <Resizer />
        <Tiles key={index} provider={PROVIDERS[index]} onGiveUp={giveUp} onLoaded={() => setFailedAll(false)} />
        {children}
      </MapContainer>

      {/* A source can load but still look wrong (for example a watermark), so people can always switch. */}
      <button type="button" className="map-switch" onClick={() => choose(nextIndex)} aria-label={`Change map style. Now showing ${PROVIDERS[index].name}`}>
        Map: {PROVIDERS[index].name}
      </button>

      {failedAll && (
        <div className="map-note" role="status">
          <p>The map background could not load. Your network may be blocking the map servers. Pins and routes still work.</p>
          <button className="btn btn-outline btn-sm" onClick={() => choose(nextIndex)}>
            Try another map source ({PROVIDERS[nextIndex].name})
          </button>
        </div>
      )}
    </div>
  );
}
