// Place search through OpenStreetMap's free Nominatim service (Kenya only).
// Keep it to one request per button press: its usage policy forbids search-as-you-type.
export async function searchPlaces(query) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("format", "jsonv2");
  url.searchParams.set("q", query);
  url.searchParams.set("countrycodes", "ke");
  url.searchParams.set("limit", "5");
  const res = await fetch(url);
  if (!res.ok) throw new Error("Search failed");
  const rows = await res.json();
  return rows.map((r) => ({
    label: r.display_name,
    lat: parseFloat(r.lat),
    lng: parseFloat(r.lon),
  }));
}
