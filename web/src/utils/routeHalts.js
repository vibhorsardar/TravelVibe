// web/src/utils/routeHalts.js

// Approximate coordinates for major Indian cities to match along a Google Maps polyline
const CITY_COORDS = {
  "Mumbai": [19.076, 72.8777],
  "Pune": [18.5204, 73.8567],
  "Lonavala": [18.7546, 73.4062],
  "Nashik": [19.9975, 73.7898],
  "Dhule": [20.9042, 74.7749],
  "Surat": [21.1702, 72.8311],
  "Vadodara": [22.3072, 73.1812],
  "Ahmedabad": [23.0225, 72.5714],
  "Udaipur": [24.5854, 73.7125],
  "Ajmer": [26.4499, 74.6399],
  "Jaipur": [26.9124, 75.7873],
  "Gurugram": [28.4595, 77.0266],
  "New Delhi": [28.6139, 77.209],
  "Delhi": [28.7041, 77.1025],
  "Indore": [22.7196, 75.8577],
  "Ujjain": [23.1765, 75.7885],
  "Kota": [25.2138, 75.8648],
  "Bhopal": [23.2599, 77.4126],
  "Nagpur": [21.1458, 79.0882],
  "Wardha": [20.7453, 78.6022],
  "Amravati": [20.932, 77.7523],
  "Aurangabad (Chhatrapati Sambhajinagar)": [19.8762, 75.3433],
  "Kolhapur": [16.705, 74.2433],
  "Belagavi": [15.8497, 74.4977],
  "Hubballi": [15.3647, 75.124],
  "Bengaluru": [12.9716, 77.5946],
  "Hyderabad": [17.385, 78.4867],
  "Kurnool": [15.8281, 78.0373],
  "Anantapur": [14.6819, 77.6006],
  "Chennai": [13.0827, 80.2707],
  "Vellore": [12.9165, 79.1325],
  "Agra": [27.1767, 78.0081],
  "Mathura": [27.4924, 77.6737],
  "Lucknow": [26.8467, 80.9462],
  "Kanpur": [26.4499, 80.3319],
  "Varanasi": [25.3176, 82.9739],
  "Prayagraj": [25.4358, 81.8463],
  "Satara": [17.6805, 74.0183],
  "Navi Mumbai": [19.033, 73.0297],
};

// Real highway corridors for instant suggestions
const HIGHWAY_CORRIDORS = [
  ["Mumbai", "Lonavala", "Pune", "Satara", "Kolhapur", "Belagavi", "Hubballi", "Bengaluru"],
  ["Pune", "Nashik", "Dhule", "Indore", "Ujjain", "Kota", "Jaipur", "Gurugram", "Delhi"],
  ["Mumbai", "Surat", "Vadodara", "Ahmedabad", "Udaipur", "Ajmer", "Jaipur", "Gurugram", "Delhi"],
  ["Pune", "Aurangabad (Chhatrapati Sambhajinagar)", "Amravati", "Wardha", "Nagpur"],
  ["Delhi", "Mathura", "Agra", "Kanpur", "Lucknow", "Prayagraj", "Varanasi"],
  ["Bengaluru", "Anantapur", "Kurnool", "Hyderabad", "Nagpur"],
  ["Chennai", "Vellore", "Bengaluru"],
];

function decodePolyline(encoded) {
  let index = 0;
  let lat = 0;
  let lng = 0;
  const coordinates = [];
  while (index < encoded.length) {
    let b;
    let shift = 0;
    let result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lat += result & 1 ? ~(result >> 1) : result >> 1;

    shift = 0;
    result = 0;
    do {
      b = encoded.charCodeAt(index++) - 63;
      result |= (b & 0x1f) << shift;
      shift += 5;
    } while (b >= 0x20);
    lng += result & 1 ? ~(result >> 1) : result >> 1;

    coordinates.push([lat / 1e5, lng / 1e5]);
  }
  return coordinates;
}

function haversineKm([lat1, lon1], [lat2, lon2]) {
  const toRad = (v) => (v * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function normalizeCityQuery(value) {
  const q = String(value || "").trim().toLowerCase();
  if (q === "new delhi") return "delhi";
  return q;
}

function findCorridorIndex(corridor, query) {
  const q = normalizeCityQuery(query);
  if (!q) return -1;

  const exactIdx = corridor.findIndex((c) => {
    const lc = c.toLowerCase();
    return lc === q || lc.split(" (")[0] === q;
  });
  if (exactIdx !== -1) return exactIdx;

  return corridor.findIndex((c) => c.toLowerCase().includes(q));
}

function getFallbackCorridorStops(origin, destination) {
  const o = normalizeCityQuery(origin);
  const d = normalizeCityQuery(destination);
  if (!o || !d || o === d) return [];

  for (const corridor of HIGHWAY_CORRIDORS) {
    const startIdx = findCorridorIndex(corridor, o);
    const endIdx = findCorridorIndex(corridor, d);
    if (startIdx !== -1 && endIdx !== -1 && Math.abs(endIdx - startIdx) > 1) {
      return startIdx < endIdx
        ? corridor.slice(startIdx + 1, endIdx)
        : corridor.slice(endIdx + 1, startIdx).reverse();
    }
  }
  return [];
}

export async function suggestIntermediateStops(origin, destination) {
  const cleanOrigin = String(origin || "").trim();
  const cleanDest = String(destination || "").trim();
  if (!cleanOrigin || !cleanDest || cleanOrigin.toLowerCase() === cleanDest.toLowerCase()) {
    return { stops: [], source: "none" };
  }

  const apiKey = import.meta.env?.VITE_GOOGLE_MAPS_API_KEY;
  if (apiKey) {
    try {
      const response = await fetch("https://routes.googleapis.com/directions/v2:computeRoutes", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Goog-Api-Key": apiKey,
          "X-Goog-FieldMask": "routes.polyline.encodedPolyline,routes.distanceMeters,routes.duration",
        },
        body: JSON.stringify({
          origin: { address: `${cleanOrigin}, India` },
          destination: { address: `${cleanDest}, India` },
          travelMode: "DRIVE",
          routingPreference: "TRAFFIC_AWARE",
        }),
      });

      const data = await response.json();
      const encoded = data?.routes?.[0]?.polyline?.encodedPolyline;
      if (encoded) {
        const path = decodePolyline(encoded);
        const sampled = path.filter((_, i) => i % 15 === 0);

        const matchedCities = Object.entries(CITY_COORDS)
          .filter(([city]) => {
            const lc = city.toLowerCase();
            return (
              !lc.includes(normalizeCityQuery(cleanOrigin)) &&
              !lc.includes(normalizeCityQuery(cleanDest))
            );
          })
          .map(([city, coords]) => {
            let minDist = Infinity;
            let bestIdx = -1;
            sampled.forEach((pt, idx) => {
              const dist = haversineKm(pt, coords);
              if (dist < minDist) {
                minDist = dist;
                bestIdx = idx;
              }
            });
            return { city, minDist, bestIdx };
          })
          .filter((item) => item.minDist <= 35)
          .sort((a, b) => a.bestIdx - b.bestIdx)
          .map((item) => item.city);

        if (matchedCities.length > 0) {
          return { stops: matchedCities, source: "google_maps" };
        }
      }
    } catch {
      // Fall back to local highway corridors if network/key fails
    }
  }

  return {
    stops: getFallbackCorridorStops(cleanOrigin, cleanDest),
    source: "corridor_fallback",
  };
}
