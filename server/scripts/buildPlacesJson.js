// server/scripts/buildPlacesJson.js
const fs = require("node:fs");
const path = require("node:path");

// Pass a raw array of { name, kind, district, state } from an LGD/census export
const rawPath = path.resolve(__dirname, "..", "data", "raw-india-places.json");
const outPath = path.resolve(__dirname, "..", "..", "web", "public", "data", "india-places.json");

if (!fs.existsSync(rawPath)) {
  console.error(`Raw input file not found at ${rawPath}`);
  console.error("Place your LGD/city JSON array [{ name, kind, district, state }] there and re-run.");
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(rawPath, "utf8"));
const seen = new Set();
const compact = [];

for (const item of raw) {
  const n = String(item.name || item.n || "").trim();
  const k = String(item.kind || item.k || "Sub-District").trim();
  const d = String(item.district || item.d || "").trim();
  const s = String(item.state || item.s || "").trim();
  if (!n || !s) continue;

  const key = `${n.toLowerCase()}|${d.toLowerCase()}|${s.toLowerCase()}|${k.toLowerCase()}`;
  if (seen.has(key)) continue;
  seen.add(key);

  compact.push({ n, k, d, s });
}

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, JSON.stringify(compact));
console.log(`Wrote ${compact.length} unique places to ${outPath}`);
