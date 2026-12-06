// web/src/data/indiaPlacesLoader.js
const FALLBACK_PLACES = [
  { n: "Mumbai", k: "City", d: "Mumbai Suburban", s: "Maharashtra" },
  { n: "Navi Mumbai", k: "City", d: "Thane", s: "Maharashtra" },
  { n: "Pune", k: "City", d: "Pune", s: "Maharashtra" },
  { n: "Haveli", k: "Sub-District", d: "Pune", s: "Maharashtra" },
  { n: "Baramati", k: "Sub-District", d: "Pune", s: "Maharashtra" },
  { n: "Shirur", k: "Sub-District", d: "Pune", s: "Maharashtra" },
  { n: "New Delhi", k: "City", d: "New Delhi", s: "Delhi" },
  { n: "Delhi", k: "City", d: "Central Delhi", s: "Delhi" },
  { n: "Agra", k: "City", d: "Agra", s: "Uttar Pradesh" },
  { n: "Ahmedabad", k: "City", d: "Ahmedabad", s: "Gujarat" },
  { n: "Ajmer", k: "City", d: "Ajmer", s: "Rajasthan" },
  { n: "Bengaluru", k: "City", d: "Bengaluru Urban", s: "Karnataka" },
  { n: "Hyderabad", k: "City", d: "Hyderabad", s: "Telangana" },
  { n: "Jaipur", k: "City", d: "Jaipur", s: "Rajasthan" },
  { n: "Indore", k: "City", d: "Indore", s: "Madhya Pradesh" },
  { n: "Lucknow", k: "City", d: "Lucknow", s: "Uttar Pradesh" },
  { n: "Chennai", k: "City", d: "Chennai", s: "Tamil Nadu" },
  { n: "Kolkata", k: "City", d: "Kolkata", s: "West Bengal" },
];

let cachedPlaces = null;
let loadingPromise = null;

export function formatPlaceMeta(place) {
  if (!place || typeof place !== "object") return "";
  const state = place.state || place.s || "";
  const kind = place.kind || place.k || "";
  const district = place.district || place.d || "";

  if (state && kind) return `${kind} · ${state}`;
  if (state && district) return `${district}, ${state}`;
  return state || "India";
}

export async function loadAllIndiaPlaces() {
  if (cachedPlaces) return cachedPlaces;
  if (loadingPromise) return loadingPromise;

  loadingPromise = fetch("/data/india-places.json")
    .then((res) => (res.ok ? res.json() : FALLBACK_PLACES))
    .then((data) => {
      cachedPlaces = Array.isArray(data) && data.length > 0 ? data : FALLBACK_PLACES;
      return cachedPlaces;
    })
    .catch(() => {
      cachedPlaces = FALLBACK_PLACES;
      return cachedPlaces;
    })
    .finally(() => {
      loadingPromise = null;
    });

  return loadingPromise;
}

export function getCachedIndiaPlaces() {
  return cachedPlaces || FALLBACK_PLACES;
}

export function searchPlacesByPrefix(places, query, limit = 12) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return [];

  const results = [];
  for (let i = 0; i < places.length; i++) {
    const p = places[i];
    const nameLower = String(p.n || "").toLowerCase();
    const stateLower = String(p.s || "").toLowerCase();

    const startsWhole = nameLower.startsWith(q);
    const startsWord =
      !startsWhole &&
      nameLower.split(/[\s(/-]+/).some((part) => part.startsWith(q));
    const stateMatches = !startsWhole && !startsWord && stateLower.startsWith(q);

    if (startsWhole || startsWord || stateMatches) {
      results.push({
        name: p.n,
        kind: p.k || "Place",
        district: p.d || "",
        state: p.s || "",
        _rank: startsWhole ? 0 : startsWord ? 1 : 2,
      });
    }
  }

  results.sort((a, b) => a._rank - b._rank || a.name.localeCompare(b.name));
  return results.slice(0, limit);
}
