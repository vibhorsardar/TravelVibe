import { useCallback, useEffect, useRef, useState } from "react";
import {
  formatPlaceMeta,
  getCachedIndiaPlaces,
  loadAllIndiaPlaces,
  searchPlacesByPrefix,
} from "./data/indiaPlacesLoader";
import { VEHICLE_TYPES } from "./data/vehicleTypes";
import { CAR_CATALOG, loadIndiaCarCatalog } from "./data/carModels";
import { suggestIntermediateStops } from "./utils/routeHalts";

const API_BASE = "http://localhost:4000";

const LUGGAGE_TEXT = {
  LOW_SPACE: "Low space",
  ENOUGH_SPACE: "Enough space",
  LOTS_OF_SPACE: "Lots of space",
};

const THEME = {
  pageBg: "#fffbf7",
  surface: "#ffffff",
  surfaceWarm: "#fff1f2",
  surfaceTeal: "#f0fdfa",
  border: "#e5e7eb",
  borderCoral: "#fecdd3",
  borderTeal: "#99f6e4",
  textPrimary: "#1e293b",
  textMuted: "#64748b",
  coral: "#e11d48",
  coralHover: "#be123c",
  coralText: "#9f1239",
  teal: "#0f766e",
  tealHover: "#115e59",
  tealText: "#115e59",
};

const MODE_STYLES = {
  FUEL_TOLL_SPLIT: {
    label: "Fuel + Toll Split",
    badgeBg: THEME.surfaceWarm,
    badgeColor: THEME.coralText,
    badgeBorder: THEME.borderCoral,
  },
  PER_SEAT_TICKET: {
    label: "Per-Seat Ticket",
    badgeBg: THEME.surfaceTeal,
    badgeColor: THEME.tealText,
    badgeBorder: THEME.borderTeal,
  },
};

const POPULAR_CORRIDORS = [
  { from: "Mumbai", to: "Pune" },
  { from: "Delhi", to: "Jaipur" },
  { from: "Bengaluru", to: "Hyderabad" },
  { from: "Nagpur", to: "Pune" },
];

function isUpcomingRide(ride, currentMs = Date.now()) {
  if (!ride?.departureAt) return false;
  const depMs = new Date(ride.departureAt).getTime();
  if (Number.isNaN(depMs)) return false;
  return depMs > currentMs;
}

function getPastTripItems(trips = []) {
  return (trips || []).filter((trip) => {
    const status = String(trip.status || "").toUpperCase();
    const isCancelled =
      status === "CANCELLED" ||
      status === "CANCELED" ||
      Boolean(trip.cancelledAt);
    const isCompleted = status === "COMPLETED";
    const isNoShow =
      status === "DRIVER_NO_SHOW" ||
      status === "PASSENGER_NO_SHOW";

    // Show completed trips, cancelled rides, or no-show settlements in Past Trips
    return isCancelled || isCompleted || isNoShow;
  });
}

function getLocalDateInputValue(date = new Date()) {
  const offsetMs = date.getTimezoneOffset() * 60 * 1000;
  return new Date(date.getTime() - offsetMs).toISOString().slice(0, 10);
}

function getLocalTimeInputValue(date = new Date()) {
  const hh = String(date.getHours()).padStart(2, "0");
  const mm = String(date.getMinutes()).padStart(2, "0");
  return `${hh}:${mm}`;
}

function combineDateAndTime(dateStr, timeStr) {
  if (!dateStr) return null;
  const safeTime = timeStr && /^\d{2}:\d{2}$/.test(timeStr) ? timeStr : "08:00";
  const parsed = new Date(`${dateStr}T${safeTime}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getNormalizedStops(stops) {
  if (Array.isArray(stops)) {
    return stops.map((s) => String(s || "").trim()).filter(Boolean);
  }
  return String(stops || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function getRoutePoints(ride) {
  return [ride?.origin, ...getNormalizedStops(ride?.stops), ride?.destination].filter(Boolean);
}

const GENERIC_VEHICLE_TYPES = new Set([
  "hatchback",
  "sedan",
  "private sedan",
  "suv",
  "muv",
  "tempo traveller",
  "minibus",
  "bus",
  "commercial",
  "private",
]);

function resolveVehicleName(ride = {}) {
  if (!ride) return "Vehicle";
  const directName = String(
    ride.carName || ride.vehicleName || ride.vehicleModel || ""
  ).trim();
  if (directName) return directName;

  const company = String(ride.carCompany || ride.vehicleMake || ride.make || "").trim();
  const model = String(ride.carModel || ride.model || "").trim();

  if (company && model) {
    if (model.toLowerCase().startsWith(company.toLowerCase())) {
      return model;
    }
    return `${company} ${model}`;
  }

  if (model) return model;
  if (company) return company;

  const fallbackType = String(ride.vehicleType || ride.bodyType || "").trim();
  if (fallbackType && !GENERIC_VEHICLE_TYPES.has(fallbackType.toLowerCase())) {
    return fallbackType;
  }

  const labelFallback = String(ride.vehicleLabel || "").trim();
  return labelFallback || fallbackType || "Vehicle";
}

function rideMatchesSearch(ride, originQuery, destinationQuery) {
  const o = String(originQuery || "").trim().toLowerCase();
  const d = String(destinationQuery || "").trim().toLowerCase();

  const stopsLower = getNormalizedStops(ride.stops).map((s) => s.toLowerCase());
  const originLower = String(ride.origin || "").toLowerCase();
  const destLower = String(ride.destination || "").toLowerCase();

  const matchesOrigin =
    !o || originLower.includes(o) || stopsLower.some((stop) => stop.includes(o));
  const matchesDestination =
    !d || destLower.includes(d) || stopsLower.some((stop) => stop.includes(d));

  return matchesOrigin && matchesDestination;
}

function getDefaultDeparture() {
  const future = new Date(Date.now() + 2 * 60 * 60 * 1000);
  return {
    date: getLocalDateInputValue(future),
    time: getLocalTimeInputValue(future),
  };
}

function LocationAutocomplete({
  label,
  placeholder,
  value,
  onChange,
  autoFocus = false,
  required = false,
  inputStyle,
  allPlaces: externalPlaces,
  onEnsurePlaces,
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [internalPlaces, setInternalPlaces] = useState(() => getCachedIndiaPlaces());
  const containerRef = useRef(null);

  const allPlaces = externalPlaces || internalPlaces;
  const hasQuery = String(value || "").trim().length > 0;
  const suggestions = hasQuery ? searchPlacesByPrefix(allPlaces, value, 12) : [];

  useEffect(() => {
    if (!hasQuery) return;
    let active = true;
    loadAllIndiaPlaces().then((list) => {
      if (!active) return;
      if (onEnsurePlaces) {
        onEnsurePlaces(list);
      } else {
        setInternalPlaces(list);
      }
    });
    return () => {
      active = false;
    };
  }, [hasQuery, onEnsurePlaces]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function handleSelect(label) {
    onChange(label);
    setActiveIndex(0);
    setOpen(false);
  }

  function handleKeyDown(e) {
    if (!hasQuery || suggestions.length === 0) return;

    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + suggestions.length) % suggestions.length);
    } else if (e.key === "Enter" && suggestions[activeIndex]) {
      const chosenLabel =
        typeof suggestions[activeIndex] === "string"
          ? suggestions[activeIndex]
          : suggestions[activeIndex].name;
      if (chosenLabel.toLowerCase() !== String(value || "").trim().toLowerCase()) {
        e.preventDefault();
      }
      handleSelect(chosenLabel);
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} style={{ position: "relative", flex: 1, minWidth: 180 }}>
      {label && (
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>{label}</div>
      )}
      <input
        autoFocus={autoFocus}
        required={required}
        type="text"
        value={value}
        placeholder={placeholder}
        onFocus={() => {
          if (String(value || "").trim().length > 0) setOpen(true);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setActiveIndex(0);
          onChange(next);
          setOpen(next.trim().length > 0);
        }}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        style={{ ...inputStyle, width: "100%", boxSizing: "border-box", background: "#ffffff" }}
      />

      {open && hasQuery && suggestions.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 30,
            marginTop: 4,
            background: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: 8,
            boxShadow: "0 8px 20px rgba(15, 23, 42, 0.12)",
            maxHeight: 240,
            overflowY: "auto",
          }}
        >
          {suggestions.map((place, idx) => {
            const labelText = typeof place === "string" ? place : place.name;
            const stateName = typeof place === "object" ? place.state || place.s || "" : "";
            const metaText =
              typeof place === "object" ? formatPlaceMeta(place) : "";

            return (
              <button
                key={`${labelText}-${stateName}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  handleSelect(labelText);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  textAlign: "left",
                  padding: "8px 12px",
                  border: "none",
                  borderBottom: idx < suggestions.length - 1 ? "1px solid #f1f5f9" : "none",
                  background: idx === activeIndex ? "#eff6ff" : "#ffffff",
                  color: "#0f172a",
                  fontSize: 13,
                  cursor: "pointer",
                }}
              >
                <span style={{ fontWeight: 600 }}>{labelText}</span>
                {metaText && (
                  <span style={{ fontSize: 11, color: "#64748b", whiteSpace: "nowrap" }}>
                    {metaText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

function HaltStopsPicker({ allPlaces, onEnsurePlaces, value, onChange, inputStyle }) {
  const [haltQuery, setHaltQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const containerRef = useRef(null);

  const hasQuery = haltQuery.trim().length > 0;
  const matches = hasQuery ? searchPlacesByPrefix(allPlaces, haltQuery, 10) : [];

  const selectedStops = String(value || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

  useEffect(() => {
    if (!hasQuery) return;
    let active = true;
    loadAllIndiaPlaces().then((list) => {
      if (active && onEnsurePlaces) onEnsurePlaces(list);
    });
    return () => {
      active = false;
    };
  }, [hasQuery, onEnsurePlaces]);

  useEffect(() => {
    function handleOutsideClick(e) {
      if (containerRef.current && !containerRef.current.contains(e.target)) {
        setOpen(false);
      }
    }
    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, []);

  function addStop(placeName) {
    const cleanName = String(placeName || "").trim();
    if (!cleanName) return;

    const exists = selectedStops.some(
      (s) => s.toLowerCase() === cleanName.toLowerCase()
    );
    if (!exists) {
      onChange([...selectedStops, cleanName].join(", "));
    }
    setHaltQuery("");
    setActiveIndex(0);
    setOpen(false);
  }

  function removeStop(stopToRemove) {
    const next = selectedStops.filter(
      (s) => s.toLowerCase() !== stopToRemove.toLowerCase()
    );
    onChange(next.join(", "));
  }

  function handleKeyDown(e) {
    if (!hasQuery || matches.length === 0) {
      if (e.key === "Enter" && haltQuery.trim()) {
        e.preventDefault();
        addStop(haltQuery.trim());
      } else if (e.key === "Escape") {
        setOpen(false);
      }
      return;
    }

    if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      setOpen(true);
      return;
    }
    if (!open) return;

    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % matches.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + matches.length) % matches.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      const chosen = matches[activeIndex] || matches[0];
      addStop(chosen ? chosen.name : haltQuery.trim());
    } else if (e.key === "Escape") {
      setOpen(false);
    }
  }

  return (
    <div ref={containerRef} style={{ position: "relative", marginBottom: 4 }}>
      <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>
        Optional Halts / Stops
      </div>
      <input
        type="text"
        value={haltQuery}
        placeholder="Search any Indian city or sub-district for halts (e.g. Shirur, Panvel, Baramati)..."
        onFocus={() => {
          if (hasQuery) setOpen(true);
        }}
        onChange={(e) => {
          const next = e.target.value;
          setHaltQuery(next);
          setActiveIndex(0);
          setOpen(next.trim().length > 0);
        }}
        onKeyDown={handleKeyDown}
        autoComplete="off"
        style={{ ...inputStyle, width: "100%", boxSizing: "border-box", background: "#ffffff" }}
      />

      {open && hasQuery && matches.length > 0 && (
        <div
          style={{
            position: "absolute",
            top: "100%",
            left: 0,
            right: 0,
            zIndex: 35,
            marginTop: 4,
            background: "#ffffff",
            border: "1px solid #cbd5e1",
            borderRadius: 8,
            boxShadow: "0 10px 24px rgba(15, 23, 42, 0.14)",
            maxHeight: 260,
            overflowY: "auto",
          }}
        >
          {matches.map((place, idx) => {
            const name = place.name || place.n;
            const state = place.state || place.s || "";
            const metaText = formatPlaceMeta(place);

            return (
              <button
                key={`${name}-${state}-${idx}`}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  addStop(name);
                }}
                onMouseEnter={() => setActiveIndex(idx)}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  width: "100%",
                  textAlign: "left",
                  padding: "9px 12px",
                  border: "none",
                  borderBottom: idx < matches.length - 1 ? "1px solid #f1f5f9" : "none",
                  background: idx === activeIndex ? "#eff6ff" : "#ffffff",
                  color: "#0f172a",
                  cursor: "pointer",
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 600 }}>{name}</span>
                {metaText && (
                  <span style={{ fontSize: 11, color: "#64748b", whiteSpace: "nowrap" }}>
                    {metaText}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {selectedStops.length > 0 && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {selectedStops.map((stop) => (
            <span
              key={stop}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                padding: "4px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                background: "#0f172a",
                color: "#ffffff",
              }}
            >
              {stop}
              <button
                type="button"
                onClick={() => removeStop(stop)}
                aria-label={`Remove ${stop}`}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#ffffff",
                  cursor: "pointer",
                  fontWeight: 700,
                  padding: 0,
                  lineHeight: 1,
                }}
              >
                ×
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function readStoredJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function AnimatedVehiclePreview({ company, model, visual, seats, vehicleType }) {
  const palette = {
    hatchback: { body: "#2563eb", accent: "#93c5fd" },
    wagon: { body: "#0d9488", accent: "#99f6e4" },
    sedan: { body: "#4f46e5", accent: "#c7d2fe" },
    coupe: { body: "#be123c", accent: "#fecdd3" },
    suv: { body: "#ea580c", accent: "#fed7aa" },
    muv: { body: "#7c3aed", accent: "#ddd6fe" },
    traveller: { body: "#059669", accent: "#a7f3d0" },
  }[visual] || { body: "#2563eb", accent: "#bfdbfe" };

  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 14,
        background: "linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)",
        border: "1px solid #dbeafe",
        borderRadius: 12,
        padding: "10px 14px",
        marginBottom: 8,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: "#1d4ed8", textTransform: "uppercase" }}>
          Selected Vehicle
        </div>
        <div style={{ fontSize: 16, fontWeight: 700, color: "#0f172a", marginTop: 2 }}>
          {company} {model}
        </div>
        <div style={{ fontSize: 12, color: "#475569", marginTop: 2 }}>
          {vehicleType} · {Number(seats) || 0} open seat{Number(seats) === 1 ? "" : "s"}
        </div>
      </div>

      <svg width="136" height="62" viewBox="0 0 136 62" fill="none" style={{ flexShrink: 0 }}>
        <line
          x1="4"
          y1="54"
          x2="132"
          y2="54"
          stroke="#94a3b8"
          strokeWidth="2.5"
          strokeLinecap="round"
          className="tv-road-dashes"
        />

        <g className="tv-vehicle-glide">
          {visual === "traveller" ? (
            <>
              <rect x="14" y="14" width="104" height="30" rx="7" fill={palette.body} />
              <rect x="22" y="20" width="22" height="11" rx="2" fill={palette.accent} />
              <rect x="48" y="20" width="22" height="11" rx="2" fill={palette.accent} />
              <rect x="74" y="20" width="22" height="11" rx="2" fill={palette.accent} />
              <path d="M100 20H112L115 31H100V20Z" fill={palette.accent} />
            </>
          ) : visual === "suv" || visual === "muv" ? (
            <>
              <path
                d="M16 42H118V32C118 28 113 26 104 25L90 15H34L22 26C18 27 16 30 16 34V42Z"
                fill={palette.body}
              />
              <path d="M38 19H62V27H29L38 19Z" fill={palette.accent} />
              <path d="M66 19H87L96 27H66V19Z" fill={palette.accent} />
            </>
          ) : visual === "sedan" ? (
            <>
              <path
                d="M14 42H122V33C122 29 116 27 102 26L84 16H45L29 26C19 27 14 30 14 35V42Z"
                fill={palette.body}
              />
              <path d="M47 19H64V27H36L47 19Z" fill={palette.accent} />
              <path d="M68 19H82L92 27H68V19Z" fill={palette.accent} />
            </>
          ) : (
            <>
              <path
                d="M20 42H116V33C116 29 111 27 98 26L82 16H36L24 27C21 29 20 32 20 35V42Z"
                fill={palette.body}
              />
              <path d="M39 19H60V27H30L39 19Z" fill={palette.accent} />
              <path d="M64 19H80L89 27H64V19Z" fill={palette.accent} />
            </>
          )}

          <circle cx="38" cy="43" r="8" fill="#0f172a" />
          <circle cx="38" cy="43" r="3.5" fill="#e2e8f0" />
          <circle cx="96" cy="43" r="8" fill="#0f172a" />
          <circle cx="96" cy="43" r="3.5" fill="#e2e8f0" />
        </g>
      </svg>
    </div>
  );
}

/** Shared 2-step OTP sign-in card used by both Passenger and Driver entry flows. */
function OtpSignInCard({
  title,
  subtitle,
  name,
  onNameChange,
  phone,
  onPhoneChange,
  otpCode,
  onOtpCodeChange,
  otpSent,
  otpSending,
  otpVerifying,
  resendSeconds,
  devOtpHint,
  smsNotice,
  error,
  submitLabel,
  onSendOtp,
  onVerifyOtp,
  onChangeNumber,
  onBack,
  onSkip,
  inputStyle,
}) {
  return (
    <div
      style={{
        maxWidth: 460,
        margin: "40px auto",
        background: "#ffffff",
        color: "#0f172a",
        borderRadius: 16,
        padding: "22px 24px",
        boxShadow: "0 14px 34px rgba(15, 23, 42, 0.25)",
        textAlign: "left",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginBottom: 16,
        }}
      >
        <button
          type="button"
          onClick={onBack}
          style={{
            border: "none",
            background: "transparent",
            color: "#475569",
            fontSize: 13,
            fontWeight: 600,
            cursor: "pointer",
            padding: 0,
          }}
        >
          ← Back
        </button>

        {onSkip && (
          <button
            type="button"
            onClick={onSkip}
            style={{
              padding: "6px 14px",
              borderRadius: 999,
              border: "1px solid #cbd5e1",
              background: "#f8fafc",
              color: "#0f172a",
              fontSize: 13,
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            Skip for now →
          </button>
        )}
      </div>

      <h2 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "#0f172a" }}>
        {title}
      </h2>
      <p style={{ margin: "0 0 18px", fontSize: 13, color: "#475569" }}>{subtitle}</p>

      <form onSubmit={otpSent ? onVerifyOtp : onSendOtp}>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>Full Name</div>
          <input
            type="text"
            value={name}
            disabled={otpSent}
            onChange={(e) => onNameChange(e.target.value)}
            placeholder="Enter your name"
            required
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
          />
        </div>

        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>Mobile Number</div>
          <input
            type="tel"
            maxLength={10}
            value={phone}
            disabled={otpSent}
            onChange={(e) => onPhoneChange(e.target.value.replace(/\D/g, ""))}
            placeholder="Enter 10-digit mobile number"
            required
            style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
          />
        </div>

        {otpSent && (
          <div style={{ marginBottom: 14 }}>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                fontSize: 12,
                fontWeight: 600,
                marginBottom: 4,
                color: "#0f172a",
              }}
            >
              <span>6-Digit OTP</span>
              <button
                type="button"
                onClick={onChangeNumber}
                style={{
                  border: "none",
                  background: "transparent",
                  color: "#2563eb",
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                Change number
              </button>
            </div>

            <input
              type="text"
              inputMode="numeric"
              maxLength={6}
              value={otpCode}
              onChange={(e) => onOtpCodeChange(e.target.value.replace(/\D/g, ""))}
              placeholder="Enter 6-digit OTP"
              autoFocus
              required
              style={{
                ...inputStyle,
                width: "100%",
                boxSizing: "border-box",
                letterSpacing: "0.25em",
                fontWeight: 700,
              }}
            />

            {devOtpHint && (
              <div style={{ fontSize: 11, color: "#0f766e", marginTop: 5, fontWeight: 600 }}>
                {devOtpHint}
              </div>
            )}

            {!devOtpHint && smsNotice && (
              <div style={{ fontSize: 11, color: "#0369a1", marginTop: 5, fontWeight: 600 }}>
                {smsNotice}
              </div>
            )}

            <div style={{ marginTop: 8, fontSize: 12, color: "#64748b" }}>
              {resendSeconds > 0 ? (
                <span>Resend OTP in {resendSeconds}s</span>
              ) : (
                <button
                  type="button"
                  onClick={onSendOtp}
                  style={{
                    border: "none",
                    background: "transparent",
                    color: "#0f172a",
                    fontWeight: 600,
                    textDecoration: "underline",
                    cursor: "pointer",
                    padding: 0,
                  }}
                >
                  Resend OTP
                </button>
              )}
            </div>
          </div>
        )}

        {error && (
          <div
            style={{
              marginBottom: 12,
              padding: "8px 10px",
              borderRadius: 8,
              background: "#fef2f2",
              border: "1px solid #fecaca",
              color: "#b91c1c",
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          disabled={otpSending || otpVerifying}
          style={{
            width: "100%",
            padding: "11px 16px",
            borderRadius: 10,
            border: "none",
            background: "#0f172a",
            color: "#ffffff",
            fontSize: 14,
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          {otpSent
            ? otpVerifying
              ? "Verifying OTP..."
              : submitLabel
            : otpSending
              ? "Sending OTP..."
              : "Send OTP"}
        </button>
      </form>
    </div>
  );
}

function PublishedRideConfirmation({ ride, onPostAnother, onViewFeed }) {
  if (!ride) return null;

  const modeLabel =
    ride.rideMode === "PER_SEAT_TICKET" ? "Per-Seat Ticket" : "Fuel + Toll Split";
  const fare = ride.amountInr ?? ride.pricePerSeat ?? 0;
  const openSeats = ride.seatsLeft ?? ride.seatsAvailable ?? 0;
  const luggageLabel = LUGGAGE_TEXT[ride.luggageSpace] || ride.luggageSpace || "Enough space";

  return (
    <div
      style={{
        background: "#ffffff",
        color: "#0f172a",
        borderRadius: 16,
        padding: "28px 22px",
        textAlign: "center",
        boxShadow: "0 12px 30px rgba(15, 23, 42, 0.14)",
        border: "1px solid #dcfce7",
        maxWidth: 540,
        margin: "12px auto",
      }}
    >
      <div
        className="tv-check-circle"
        style={{
          width: 68,
          height: 68,
          borderRadius: "50%",
          background: "#dcfce7",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          margin: "0 auto 14px",
        }}
      >
        <svg width="36" height="36" viewBox="0 0 36 36" fill="none">
          <path
            className="tv-check-path"
            d="M8.5 18.5L15.2 25.2L27.5 11.5"
            stroke="#16a34a"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>

      <h2 style={{ margin: "0 0 6px", fontSize: 22, fontWeight: 700, color: "#0f172a" }}>
        Your ride is published
      </h2>
      <p style={{ margin: "0 0 16px", fontSize: 14, color: "#475569" }}>
        <strong>{ride.origin}</strong> → <strong>{ride.destination}</strong> is now live for passengers.
      </p>

      <div
        style={{
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
          borderRadius: 10,
          padding: "12px 14px",
          fontSize: 13,
          color: "#334155",
          marginBottom: 20,
          textAlign: "left",
        }}
      >
        <div><strong>Departure:</strong> {ride.departureTime}</div>
        {(ride.carCompany || ride.carModel || ride.carName || ride.vehicleLabel) && (
          <div>
            <strong>Vehicle:</strong> {resolveVehicleName(ride)}{" "}
            {ride.vehicleType ? `(${ride.vehicleType})` : ""}
          </div>
        )}
        <div><strong>Mode &amp; Share/Fare:</strong> {modeLabel} · ₹{fare}/seat</div>
        <div><strong>Open Seats:</strong> {openSeats} · <strong>Luggage:</strong> {luggageLabel}</div>
      </div>

      <VerificationStatusBadges ride={ride} />

      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 18 }}>
        <button
          type="button"
          onClick={onPostAnother}
          style={{
            padding: "10px 16px",
            borderRadius: 10,
            border: "none",
            background: "#0f172a",
            color: "#ffffff",
            fontWeight: 600,
            cursor: "pointer",
          }}
        >
          Post Another Ride
        </button>
        {onViewFeed && (
          <button
            type="button"
            onClick={onViewFeed}
            style={{
              padding: "10px 16px",
              borderRadius: 10,
              border: "1px solid #cbd5e1",
              background: "#ffffff",
              color: "#0f172a",
              fontWeight: 600,
              cursor: "pointer",
            }}
          >
            View Live Feed
          </button>
        )}
      </div>
    </div>
  );
}

function getDriverVerificationChecks(ride) {
  const v = ride?.verification || {};
  return [
    { label: "OTP Phone Verified", ok: v.phoneVerified !== false },
    { label: "RC & Vehicle Checked", ok: v.rcVerified !== false },
    { label: "DL Verified", ok: v.licenceVerified !== false },
    { label: "Insurance Active", ok: v.insuranceVerified !== false },
  ];
}

function VerificationStatusBadges({ ride }) {
  const checks = getDriverVerificationChecks(ride);

  return (
    <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
      {checks.map((item) => (
        <span
          key={item.label}
          style={{
            fontSize: 11,
            fontWeight: 600,
            padding: "2px 8px",
            borderRadius: 999,
            background: item.ok ? "#eff6ff" : "#f8fafc",
            color: item.ok ? "#1d4ed8" : "#64748b",
            border: `1px solid ${item.ok ? "#bfdbfe" : "#e2e8f0"}`,
          }}
        >
          {item.ok ? "✓" : "•"} {item.label}
        </span>
      ))}
    </div>
  );
}

function AboutDriverSection({ ride, defaultExpanded = false }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const checks = getDriverVerificationChecks(ride);
  const allVerified = checks.every((c) => c.ok);

  return (
    <div
      style={{
        marginTop: 10,
        padding: "10px 12px",
        borderRadius: 10,
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              color: "#64748b",
            }}
          >
            About Driver
          </span>
          <strong style={{ fontSize: 13, color: "#0f172a" }}>
            {ride.driverName || "Driver"}
          </strong>
          {allVerified && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                padding: "2px 9px",
                borderRadius: 999,
                background: "#dcfce7",
                color: "#15803d",
                border: "1px solid #bbf7d0",
              }}
            >
              ✓ Verified Driver
            </span>
          )}
        </div>

        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          style={{
            border: "none",
            background: "transparent",
            color: "#2563eb",
            fontSize: 12,
            fontWeight: 600,
            cursor: "pointer",
            padding: 0,
          }}
        >
          {expanded ? "Hide checks ▲" : "View checks ▼"}
        </button>
      </div>

      {expanded && (
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 8 }}>
          {checks.map((item) => (
            <span
              key={item.label}
              style={{
                fontSize: 11,
                fontWeight: 600,
                padding: "2px 8px",
                borderRadius: 999,
                background: item.ok ? "#eff6ff" : "#ffffff",
                color: item.ok ? "#1d4ed8" : "#64748b",
                border: `1px solid ${item.ok ? "#bfdbfe" : "#e2e8f0"}`,
              }}
            >
              {item.ok ? "✓" : "•"} {item.label}
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

function ApprovalAndCancellationNotice({ ride, showCancellation = true }) {
  const isAnyone = ["ANYONE", "ANYONE (DEFAULT)"].includes(
    String(ride?.genderPreference || "ANYONE").trim().toUpperCase()
  );
  const modeLabel =
    ride?.autoApprove && isAnyone
      ? "Auto-approves open seats when set to Anyone"
      : "Requires driver approval (Approve / Decline) before seat lock";

  return (
    <div
      style={{
        marginTop: 10,
        padding: "10px 12px",
        borderRadius: 10,
        background: "#f8fafc",
        border: "1px solid #e2e8f0",
        fontSize: 12,
        color: "#334155",
        lineHeight: 1.45,
        textAlign: "left",
      }}
    >
      <div>
        <strong>Seat Approval:</strong> {modeLabel}
      </div>
      {showCancellation && (
        <div style={{ marginTop: 4 }}>
          <strong>Cancellation &amp; No-Show:</strong> Full refund if the driver cancels or does not
          show up; no refund on passenger pickup no-show.
        </div>
      )}
    </div>
  );
}

function TripStatusPill({ status }) {
  const normalized = String(status || "PENDING").toUpperCase();
  const styles =
    normalized === "APPROVED" ||
    normalized === "CONFIRMED" ||
    normalized === "BOARDED" ||
    normalized === "COMPLETED"
      ? {
          bg: "#ecfdf5",
          color: "#047857",
          border: "#a7f3d0",
          label:
            normalized === "COMPLETED"
              ? "Completed"
              : normalized === "BOARDED"
                ? "Boarded"
                : "Confirmed",
        }
      : normalized === "DRIVER_NO_SHOW"
        ? {
            bg: "#eff6ff",
            color: "#1d4ed8",
            border: "#bfdbfe",
            label: "Driver No-Show",
          }
        : normalized === "PASSENGER_NO_SHOW"
          ? {
              bg: "#fef2f2",
              color: "#b91c1c",
              border: "#fecaca",
              label: "Passenger No-Show",
            }
          : normalized === "CANCELLED" || normalized === "CANCELED" || normalized === "DECLINED"
            ? {
                bg: "#fef2f2",
                color: "#b91c1c",
                border: "#fecaca",
                label: normalized === "DECLINED" ? "Declined" : "Cancelled",
              }
            : {
                bg: "#fffbeb",
                color: "#b45309",
                border: "#fde68a",
                label: "Pending Approval",
              };

  return (
    <span
      style={{
        fontSize: 11,
        fontWeight: 700,
        padding: "3px 9px",
        borderRadius: 999,
        background: styles.bg,
        color: styles.color,
        border: `1px solid ${styles.border}`,
      }}
    >
      {styles.label}
    </span>
  );
}

function getPastSettlementBadge(trip) {
  const status = String(trip?.status || "").toUpperCase();
  const payStatus = String(trip?.payment?.status || "").toUpperCase();
  const method = trip?.payment?.method || "UPI";
  const paid = Number(trip?.payment?.amountPaid ?? trip?.totalAmountInr ?? trip?.amountInr ?? 0);
  const refund = Number(trip?.payment?.refundAmount ?? 0);

  if (status === "DRIVER_NO_SHOW") {
    return {
      text: `Driver No-Show · Refunded ₹${refund || paid}`,
      bg: "#eff6ff",
      color: "#1d4ed8",
      border: "#bfdbfe",
    };
  }
  if (status === "PASSENGER_NO_SHOW" || payStatus === "FORFEITED_NO_REFUND") {
    return {
      text: "Passenger No-Show · No Refund",
      bg: "#fef2f2",
      color: "#b91c1c",
      border: "#fecaca",
    };
  }
  if (status === "CANCELLED" || status === "CANCELED" || Boolean(trip?.cancelledAt)) {
    return {
      text:
        payStatus === "REFUNDED_100"
          ? `Cancelled · Refunded ₹${refund || paid}`
          : `Status: ${trip?.status || "Cancelled"}`,
      bg: "#fef2f2",
      color: "#b91c1c",
      border: "#fecaca",
    };
  }
  if (payStatus === "RELEASED_TO_DRIVER" || status === "BOARDED" || status === "COMPLETED") {
    return {
      text: `Completed · Paid ₹${paid} (${method})`,
      bg: "#ecfdf5",
      color: "#047857",
      border: "#a7f3d0",
    };
  }
  return {
    text: `Status: ${trip?.status || "Cancelled"}`,
    bg: "#f8fafc",
    color: "#334155",
    border: "#cbd5e1",
  };
}

function isDriversOwnRide(ride, session) {
  if (!ride || !session || session.role !== "driver") return false;
  const sessionPhone = String(session.phone || "").replace(/\D/g, "");
  const ridePhoneRaw = String(ride.driverPhone || "").trim();
  if (ridePhoneRaw && sessionPhone) {
    if (ridePhoneRaw === sessionPhone) return true;
    if (/[X*]/.test(ridePhoneRaw) && sessionPhone.length === 10) {
      return (
        ridePhoneRaw.startsWith(sessionPhone.slice(0, 2)) &&
        ridePhoneRaw.endsWith(sessionPhone.slice(-2)) &&
        String(ride.driverName || "").trim().toLowerCase() ===
          String(session.name || "").trim().toLowerCase()
      );
    }
    return false;
  }
  return (
    String(ride.driverName || "").trim().toLowerCase() ===
    String(session.name || "").trim().toLowerCase()
  );
}

function TripShareBar({ ride, statusLabel = "Confirmed", emergencyContact = "", onEditEmergencyContact }) {
  const [statusMsg, setStatusMsg] = useState("");
  const cleanContact = String(emergencyContact || "").trim();
  const dialableDigits = cleanContact.replace(/[^+\d]/g, "");

  async function handleShareTrip() {
    const vehicleText = resolveVehicleName(ride) || "Shared Vehicle";
    const plateText = ride.vehicleNumber ? ` (${ride.vehicleNumber})` : "";
    const text = [
      `TravelVibe Trip [${statusLabel}]`,
      `Route: ${ride.origin} → ${ride.destination}`,
      `Vehicle: ${vehicleText}${plateText}`,
      `Departure: ${ride.departureDate || ""} ${ride.departureTime || ""}`.trim(),
      cleanContact ? `Emergency Contact: ${cleanContact}` : "",
    ]
      .filter(Boolean)
      .join(" | ");

    if (navigator.share) {
      try {
        await navigator.share({ title: "TravelVibe Trip Details", text });
        setStatusMsg("Trip details shared.");
        return;
      } catch {
        // Fall back to clipboard if share sheet is dismissed
      }
    }

    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      setStatusMsg("Trip details copied—paste to your emergency contact.");
    } else {
      setStatusMsg(text);
    }
  }

  return (
    <div
      style={{
        marginTop: 10,
        padding: 10,
        borderRadius: 10,
        background: "#fff1f2",
        border: "1px solid #fecdd3",
        display: "flex",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <div style={{ fontSize: 12, color: "#881337" }}>
        {cleanContact ? (
          <>
            <strong>Emergency Contact:</strong> {cleanContact} · Status: <strong>{statusLabel}</strong>
          </>
        ) : (
          <>
            <strong>Emergency Contact:</strong> Not set yet — add a trusted contact to share trip alerts.
          </>
        )}
        {statusMsg && <div style={{ marginTop: 4, fontWeight: 600 }}>{statusMsg}</div>}
      </div>

      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <button
          type="button"
          onClick={handleShareTrip}
          style={{
            padding: "6px 12px",
            borderRadius: 8,
            border: "1px solid #fda4af",
            background: "#ffffff",
            color: "#9f1239",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Share Trip
        </button>

        {dialableDigits ? (
          <a
            href={`tel:${dialableDigits}`}
            style={{
              padding: "6px 12px",
              borderRadius: 8,
              background: "#be123c",
              color: "#ffffff",
              fontSize: 12,
              fontWeight: 700,
              textDecoration: "none",
            }}
          >
            Call Contact
          </a>
        ) : (
          onEditEmergencyContact && (
            <button
              type="button"
              onClick={onEditEmergencyContact}
              style={{
                padding: "6px 12px",
                borderRadius: 8,
                background: "#be123c",
                color: "#ffffff",
                border: "none",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              Add Contact
            </button>
          )
        )}
      </div>
    </div>
  );
}

/** Shared Boarding & Dropping Point handoff selector along [origin, ...stops, destination]. */
function BoardingAndDroppingSelector({
  ride,
  boardingPoint,
  droppingPoint,
  onChangeBoarding,
  onChangeDropping,
  idPrefix = "handoff",
}) {
  const points = getRoutePoints(ride);
  if (points.length < 2) return null;

  const activeBoard = points.includes(boardingPoint) ? boardingPoint : points[0] || "";
  const boardIdx = Math.max(0, points.indexOf(activeBoard));
  const dropChoices = points.slice(boardIdx + 1);
  const activeDrop = dropChoices.includes(droppingPoint)
    ? droppingPoint
    : dropChoices[dropChoices.length - 1] || points[points.length - 1] || "";

  const selectStyle = {
    width: "100%",
    marginTop: 4,
    padding: "6px 8px",
    borderRadius: 8,
    border: "1px solid #cbd5e1",
    background: "#ffffff",
    color: "#0f172a",
    fontSize: 12,
    fontWeight: 600,
    boxSizing: "border-box",
  };

  return (
    <div
      style={{
        display: "flex",
        gap: 8,
        flexWrap: "wrap",
        marginTop: 10,
        padding: "8px 10px",
        borderRadius: 10,
        background: "#fffbf7",
        border: "1px solid #e2e8f0",
      }}
    >
      <label style={{ flex: 1, minWidth: 140, fontSize: 11, fontWeight: 600, color: "#475569" }}>
        Boarding Point
        <select
          value={activeBoard}
          onChange={(e) => {
            const nextBoard = e.target.value;
            onChangeBoarding(nextBoard);
            const nextIdx = points.indexOf(nextBoard);
            if (points.indexOf(activeDrop) <= nextIdx && nextIdx < points.length - 1) {
              onChangeDropping(points[nextIdx + 1]);
            }
          }}
          style={selectStyle}
        >
          {points.slice(0, -1).map((pt) => (
            <option key={`${idPrefix}-board-${pt}`} value={pt}>
              {pt}
            </option>
          ))}
        </select>
      </label>

      <label style={{ flex: 1, minWidth: 140, fontSize: 11, fontWeight: 600, color: "#475569" }}>
        Dropping Point
        <select
          value={activeDrop}
          onChange={(e) => onChangeDropping(e.target.value)}
          style={selectStyle}
        >
          {dropChoices.map((pt) => (
            <option key={`${idPrefix}-drop-${pt}`} value={pt}>
              {pt}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const LUGGAGE_LABELS = {
  LOW_SPACE: "Low space (backpack / small bag)",
  ENOUGH_SPACE: "Enough space (cabin / medium bag)",
  LOTS_OF_SPACE: "Lots of space (large bags / festival gear)",
};

/** Compact policy, luggage, and fare clarity notice displayed right above the seat booking action. */
function PreCheckoutMicroCopy({ ride, boardingPoint, droppingPoint }) {
  if (!ride) return null;
  const isTicket = ride.rideMode === "PER_SEAT_TICKET";
  const pricePerSeat = ride.amountInr ?? ride.pricePerSeat ?? 0;
  const vehicleTitle = resolveVehicleName(ride);

  return (
    <div
      style={{
        marginTop: 10,
        padding: "10px 12px",
        borderRadius: 10,
        background: isTicket ? "#f0fdfa" : "#fff1f2",
        border: `1px solid ${isTicket ? "#99f6e4" : "#fecdd3"}`,
        fontSize: 12,
        color: "#1e293b",
        lineHeight: 1.45,
        textAlign: "left",
      }}
    >
      <div>
        <strong>Selected Leg:</strong> {boardingPoint || ride.origin} → {droppingPoint || ride.destination} ·{" "}
        <strong>Vehicle:</strong> {vehicleTitle}
      </div>
      <div style={{ marginTop: 3 }}>
        <strong>Luggage:</strong> {LUGGAGE_LABELS[ride.luggageSpace] || ride.luggageSpace || "Enough space"} ·{" "}
        <strong>Fare Model:</strong>{" "}
        {isTicket
          ? `Per-Seat Ticket (₹${pricePerSeat}/seat)`
          : `Fuel + Toll Split (₹${pricePerSeat}/seat)`}
      </div>
      <div
        style={{
          marginTop: 6,
          paddingTop: 6,
          borderTop: `1px solid ${isTicket ? "#5eead4" : "#fda4af"}`,
          color: isTicket ? "#115e59" : "#881337",
        }}
      >
        <strong>Cancellation &amp; No-Show:</strong> Cancel free before the pre-departure cutoff. If
        the driver cancels or does not show up, a full refund is issued; no refund on passenger pickup
        no-show.
      </div>
    </div>
  );
}

function NoShowPolicyNote({ paymentMethod = "UPI" }) {
  return (
    <div
      style={{
        marginTop: 10,
        padding: "10px 12px",
        borderRadius: 10,
        background: "#fffbeb",
        border: "1px solid #fde68a",
        fontSize: 12,
        color: "#334155",
        lineHeight: 1.45,
      }}
    >
      <strong>No-Show Rule:</strong> If the driver does not show up, you get a full refund to your{" "}
      {paymentMethod} method. If you do not show up after pickup confirmation, no refund is issued.
    </div>
  );
}

/** Unified ride card displaying route chain, pricing mode, vehicle, seats, and About Driver box. */
function RideFeedCard({
  ride,
  activeSession,
  bookingRideId,
  onRequestSeat,
  onOpenEmergencyContactPrompt,
}) {
  const modeMeta =
    ride.rideMode === "PER_SEAT_TICKET"
      ? MODE_STYLES.PER_SEAT_TICKET
      : MODE_STYLES.FUEL_TOLL_SPLIT;
  const isTicket = ride.rideMode === "PER_SEAT_TICKET";
  const vehicleTitle = resolveVehicleName(ride);
  const routeChain = getRoutePoints(ride);
  const openSeats = ride.seatsLeft ?? ride.seatsAvailable ?? 0;
  const pricePerSeat = ride.amountInr ?? ride.pricePerSeat ?? 0;
  const defaultBoarding = routeChain[0] || "";
  const defaultDropping = routeChain[routeChain.length - 1] || "";
  const [boardingPoint, setBoardingPoint] = useState(defaultBoarding);
  const [droppingPoint, setDroppingPoint] = useState(defaultDropping);

  const effectiveBoarding = routeChain.includes(boardingPoint) ? boardingPoint : defaultBoarding;
  const boardingIdx = Math.max(0, routeChain.indexOf(effectiveBoarding));
  const validDroppingOptions = routeChain.slice(boardingIdx + 1);
  const effectiveDropping = validDroppingOptions.includes(droppingPoint)
    ? droppingPoint
    : validDroppingOptions[validDroppingOptions.length - 1] || defaultDropping;

  return (
    <article
      style={{
        background: "#fff",
        color: "#0f172a",
        border: "1px solid #e5e7eb",
        borderRadius: 12,
        padding: 16,
        marginBottom: 12,
        boxShadow: "0 1px 3px rgba(0,0,0,0.06)",
      }}
    >
      <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
        <div
          style={{
            minWidth: 96,
            maxWidth: 128,
            padding: "12px 10px",
            borderRadius: 12,
            background: isTicket ? THEME.surfaceTeal : THEME.surfaceWarm,
            border: `1px solid ${isTicket ? THEME.borderTeal : THEME.borderCoral}`,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            textAlign: "center",
            fontSize: 12,
            fontWeight: 700,
            color: isTicket ? THEME.tealText : THEME.coralText,
            flexShrink: 0,
          }}
        >
          {vehicleTitle}
        </div>

        <div style={{ flex: 1 }}>
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
              flexWrap: "wrap",
            }}
          >
            <strong style={{ fontSize: 16, color: "#0f172a" }}>
              {routeChain.join(" → ")}
            </strong>
            <span
              style={{
                background: modeMeta.badgeBg,
                color: modeMeta.badgeColor,
                border: `1px solid ${modeMeta.badgeBorder}`,
                padding: "3px 10px",
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
              }}
            >
              {modeMeta.label}
            </span>
          </div>

          {routeChain.length > 2 && (
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: 5,
                marginTop: 6,
              }}
            >
              {routeChain.map((stopName, stopIndex) => (
                <span
                  key={`${ride.id}-stop-${stopIndex}-${stopName}`}
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background:
                      stopIndex === 0 || stopIndex === routeChain.length - 1
                        ? "#e0f2fe"
                        : "#f1f5f9",
                    color:
                      stopIndex === 0 || stopIndex === routeChain.length - 1
                        ? "#0369a1"
                        : "#334155",
                  }}
                >
                  {stopIndex + 1}. {stopName}
                </span>
              ))}
            </div>
          )}

          {/* 1. Trip & Vehicle Summary */}
          <div style={{ fontSize: 13, color: "#334155", marginTop: 6 }}>
            <strong>{vehicleTitle}</strong> · {ride.departureTime} ·{" "}
            <strong>{openSeats} seats left</strong> · Luggage:{" "}
            {LUGGAGE_TEXT[ride.luggageSpace] || "Enough space"}
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                padding: "3px 10px",
                borderRadius: 999,
                background: "#f1f5f9",
                color: "#334155",
                border: "1px solid #cbd5e1",
              }}
            >
              Gender:{" "}
              {ride.genderPreference === "ANYONE"
                ? "Anyone (Default)"
                : ride.genderPreference || "Anyone (Default)"}
            </span>

            {!activeSession?.emergencyContact && (
              <button
                type="button"
                onClick={onOpenEmergencyContactPrompt}
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  padding: "3px 10px",
                  borderRadius: 999,
                  background: "#fff7ed",
                  color: "#c2410c",
                  border: "1px solid #fed7aa",
                  cursor: "pointer",
                }}
              >
                Safety: add emergency contact
              </button>
            )}
          </div>

          {/* 2. Dedicated About Driver Section */}
          <AboutDriverSection ride={ride} />

          {/* 3. Seat Approval Clarity */}
          <ApprovalAndCancellationNotice ride={ride} showCancellation={false} />

          {/* 4. Boarding & Dropping Point Handoff Selector */}
          <BoardingAndDroppingSelector
            ride={ride}
            boardingPoint={effectiveBoarding}
            droppingPoint={effectiveDropping}
            onChangeBoarding={setBoardingPoint}
            onChangeDropping={setDroppingPoint}
            idPrefix={`card-${ride.id}`}
          />
        </div>
      </div>

      {/* 5. Pre-Checkout Leg, Fare & Cancellation Micro-Copy */}
      <PreCheckoutMicroCopy
        ride={ride}
        boardingPoint={effectiveBoarding}
        droppingPoint={effectiveDropping}
      />

      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          marginTop: 10,
          paddingTop: 10,
          borderTop: "1px solid #f3f4f6",
        }}
      >
        <div>
          <strong style={{ fontSize: 17 }}>Rs {pricePerSeat}</strong>
          <span style={{ fontSize: 13, color: "#6b7280" }}> / seat</span>
        </div>
        <button
          type="button"
          style={{
            background: Number(openSeats) > 0 ? THEME.coral : "#94a3b8",
            color: "#ffffff",
            border: "none",
            borderRadius: 10,
            padding: "9px 15px",
            fontWeight: 600,
            cursor: Number(openSeats) > 0 ? "pointer" : "not-allowed",
          }}
          disabled={Number(openSeats) < 1 || bookingRideId === ride.id}
          onClick={() =>
            onRequestSeat(ride, {
              boardingPoint: effectiveBoarding,
              droppingPoint: effectiveDropping,
            })
          }
        >
          {Number(openSeats) < 1
            ? "Seat Full"
            : bookingRideId === ride.id
              ? "Booking..."
              : "Book Seat"}
        </button>
      </div>
    </article>
  );
}

export default function App() {
  // Explicit Active Session & Role Lock (persisted across page refresh until Logout)
  const [activeSession, setActiveSession] = useState(() =>
    readStoredJson("travelvibe_session", null)
  ); // { sessionId, role: 'passenger' | 'driver', name, phone, emergencyContact, vehicleLabel }
  // Entry step states: "LANDING" | "PASSENGER_AUTH" | "PASSENGER_APP" | "DRIVER_AUTH" | "DRIVER_APP"
  const [entryStep, setEntryStep] = useState(() => {
    const stored = readStoredJson("travelvibe_session", null);
    if (stored?.role === "driver") return "DRIVER_APP";
    if (stored?.role === "passenger") return "PASSENGER_APP";
    return "LANDING";
  });
  const [isGuestPassenger, setIsGuestPassenger] = useState(false);
  const [passengerName, setPassengerName] = useState("");
  const [passengerPhone, setPassengerPhone] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpSending, setOtpSending] = useState(false);
  const [otpVerifying, setOtpVerifying] = useState(false);
  const [resendSeconds, setResendSeconds] = useState(0);
  const [devOtpHint, setDevOtpHint] = useState("");
  const [smsNotice, setSmsNotice] = useState("");
  const [driverName, setDriverName] = useState("");
  const [driverPhone, setDriverPhone] = useState("");
  const [driverOtpCode, setDriverOtpCode] = useState("");
  const [driverOtpSent, setDriverOtpSent] = useState(false);
  const [driverOtpSending, setDriverOtpSending] = useState(false);
  const [driverOtpVerifying, setDriverOtpVerifying] = useState(false);
  const [driverResendSeconds, setDriverResendSeconds] = useState(0);
  const [driverAuthError, setDriverAuthError] = useState("");
  const [driverDevOtpHint, setDriverDevOtpHint] = useState("");
  const [driverSmsNotice, setDriverSmsNotice] = useState("");
  const [loginModalRole, setLoginModalRole] = useState(null); // 'passenger' | 'driver' | null
  const [pendingRideForBooking, setPendingRideForBooking] = useState(null);

  // Login & Emergency Contact Form State
  const [loginForm, setLoginForm] = useState({
    name: "",
    phone: "",
    emergencyContactName: "",
    emergencyContactPhone: "",
    vehicleLabel: "Private Sedan",
  });
  const [authError, setAuthError] = useState("");

  // Navigation & Trips state
  const [activeTab, setActiveTab] = useState(() => {
    const storedSession = readStoredJson("travelvibe_session", null);
    if (!storedSession) return "feed";
    return localStorage.getItem("travelvibe_active_tab") || "feed";
  });
  const [upcomingRides, setUpcomingRides] = useState([]);
  const [pastTrips, setPastTrips] = useState([]);
  const [completingTrip, setCompletingTrip] = useState(null);
  const [ratingInput, setRatingInput] = useState("5");
  const [noteInput, setNoteInput] = useState("");
  const [seatPickerRide, setSeatPickerRide] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);
  const [seatPickerBoarding, setSeatPickerBoarding] = useState("");
  const [seatPickerDropping, setSeatPickerDropping] = useState("");
  const [bookingSeatsCount, setBookingSeatsCount] = useState(1);
  const [bookingEmergencyContact, setBookingEmergencyContact] = useState("");
  const [paymentMethod, setPaymentMethod] = useState("UPI");
  const [driverPinInputs, setDriverPinInputs] = useState({});

  // Search & feed state
  const [passengerRouteConfirmed, setPassengerRouteConfirmed] = useState(() => {
    const storedSession = readStoredJson("travelvibe_session", null);
    if (!storedSession) return false;
    return localStorage.getItem("travelvibe_passenger_route_confirmed") === "true";
  });
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [rides, setRides] = useState([]);
  const [backendHiddenExpiredCount, setBackendHiddenExpiredCount] = useState(0);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [loading, setLoading] = useState(false);
  const [bookingRideId, setBookingRideId] = useState(null);
  const [banner, setBanner] = useState({ type: "info", text: "" });

  // Driver Post-a-Ride form state
  const [carCatalog, setCarCatalog] = useState(CAR_CATALOG);
  const companyNames = Object.keys(carCatalog);
  const defaultCompany = companyNames[0];
  const defaultModelMeta = carCatalog[defaultCompany][0];
  const [newOrigin, setNewOrigin] = useState("");
  const [newDestination, setNewDestination] = useState("");
  const [stopsText, setStopsText] = useState("");
  const [departureDate, setDepartureDate] = useState(() => getDefaultDeparture().date);
  const [departureTime, setDepartureTime] = useState(() => getDefaultDeparture().time);
  const [carCompany, setCarCompany] = useState(defaultCompany);
  const [carModel, setCarModel] = useState(defaultModelMeta.model);
  const [vehicleType, setVehicleType] = useState(defaultModelMeta.vehicleType);
  const [rideMode, setRideMode] = useState("FUEL_TOLL_SPLIT");
  const [amountInr, setAmountInr] = useState("450");
  const [seatsAvailable, setSeatsAvailable] = useState(defaultModelMeta.defaultSeats);
  const [seatWarning, setSeatWarning] = useState("");
  const [genderPreference, setGenderPreference] = useState("ANYONE");
  const [autoApprove, setAutoApprove] = useState(true);
  const [luggageSpace, setLuggageSpace] = useState("ENOUGH_SPACE");
  const [publishing, setPublishing] = useState(false);
  const [postRideError, setPostRideError] = useState("");
  const [publishedRide, setPublishedRide] = useState(null);
  const [suggestedStops, setSuggestedStops] = useState([]);
  const [stopsSource, setStopsSource] = useState("none");
  const [loadingStops, setLoadingStops] = useState(false);
  const [allPlaces, setAllPlaces] = useState(() => getCachedIndiaPlaces());

  const handlePlacesLoaded = useCallback((list) => {
    if (Array.isArray(list) && list.length > 0) {
      setAllPlaces((prev) => (prev === list ? prev : list));
    }
  }, []);

  useEffect(() => {
    let active = true;
    loadIndiaCarCatalog().then((loaded) => {
      if (active && loaded && typeof loaded === "object") {
        setCarCatalog(loaded);
      }
    });
    return () => {
      active = false;
    };
  }, []);

  async function fetchRides(currentOrigin = origin, currentDestination = destination) {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (currentOrigin.trim()) params.set("origin", currentOrigin.trim());
      if (currentDestination.trim()) params.set("destination", currentDestination.trim());

      const res = await fetch(`${API_BASE}/api/rides?${params.toString()}`);
      const data = await res.json();
      if (res.ok && Array.isArray(data.rides)) {
        setRides(data.rides);
        setBackendHiddenExpiredCount(Number(data.hiddenExpiredCount || 0));
        setNowMs(Date.now());
      }
    } catch {
      setBanner({
        type: "error",
        text: "Cannot connect to TravelVibe API on http://localhost:4000. Make sure server/index.js is running.",
      });
    } finally {
      setLoading(false);
    }
  }

  async function loadMyTrips() {
    try {
      const params = new URLSearchParams();
      if (activeSession?.role === "passenger" && activeSession.phone) {
        params.set("phone", activeSession.phone.trim());
      }
      const res = await fetch(`${API_BASE}/api/me/trips?${params.toString()}`);
      if (!res.ok) return;
      const data = await res.json();
      const rawUpcoming = data.upcomingRides || [];
      const rawPast = data.pastTrips || [];
      setUpcomingRides(rawUpcoming);
      setPastTrips(getPastTripItems(rawPast));
    } catch {
      // Keep current list if backend is unreachable
    }
  }

  useEffect(() => {
    fetchRides(origin, destination);
  }, [origin, destination]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    try {
      if (activeSession) {
        localStorage.setItem("travelvibe_session", JSON.stringify(activeSession));
      } else {
        localStorage.removeItem("travelvibe_session");
      }
    } catch {
      // Ignore storage failures
    }
  }, [activeSession]);

  useEffect(() => {
    try {
      localStorage.setItem("travelvibe_active_tab", activeTab);
    } catch {
      // Ignore storage failures
    }
  }, [activeTab]);

  useEffect(() => {
    try {
      localStorage.setItem(
        "travelvibe_passenger_route_confirmed",
        String(passengerRouteConfirmed)
      );
    } catch {
      // Ignore storage failures
    }
  }, [passengerRouteConfirmed]);

  useEffect(() => {
    if (
      activeSession?.role === "passenger" ||
      activeTab === "upcoming" ||
      activeTab === "past" ||
      activeTab === "etc"
    ) {
      loadMyTrips();
    }
  }, [activeTab, activeSession?.role, activeSession?.phone]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(async () => {
      if (!newOrigin.trim() || !newDestination.trim()) {
        setSuggestedStops([]);
        setStopsSource("none");
        setLoadingStops(false);
        return;
      }
      setLoadingStops(true);
      const result = await suggestIntermediateStops(newOrigin, newDestination);
      if (!cancelled) {
        setSuggestedStops(result.stops);
        setStopsSource(result.source);
        setLoadingStops(false);
      }
    }, 350);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [newOrigin, newDestination]);

  function toggleSuggestedStop(stopName) {
    const currentList = String(stopsText || "")
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);

    const exists = currentList.some((s) => s.toLowerCase() === stopName.toLowerCase());
    const nextList = exists
      ? currentList.filter((s) => s.toLowerCase() !== stopName.toLowerCase())
      : [...currentList, stopName];

    setStopsText(nextList.join(", "));
  }

  useEffect(() => {
    if (resendSeconds <= 0) return;
    const t = setInterval(() => {
      setResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [resendSeconds]);

  useEffect(() => {
    if (driverResendSeconds <= 0) return;
    const t = setInterval(() => {
      setDriverResendSeconds((s) => Math.max(0, s - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [driverResendSeconds]);

  function resetPassengerOtpState() {
    setOtpSent(false);
    setOtpCode("");
    setOtpSending(false);
    setOtpVerifying(false);
    setResendSeconds(0);
    setDevOtpHint("");
    setSmsNotice("");
  }

  function resetDriverOtpState() {
    setDriverOtpSent(false);
    setDriverOtpCode("");
    setDriverOtpSending(false);
    setDriverOtpVerifying(false);
    setDriverResendSeconds(0);
    setDriverDevOtpHint("");
    setDriverSmsNotice("");
  }

  function handleContinueAsPassenger() {
    setAuthError("");
    resetPassengerOtpState();
    if (activeSession?.role === "passenger") {
      setIsGuestPassenger(false);
      setActiveTab("feed");
      setPassengerRouteConfirmed(false);
      setEntryStep("PASSENGER_APP");
    } else {
      setEntryStep("PASSENGER_AUTH");
    }
  }

  function handleContinueAsDriver() {
    setDriverAuthError("");
    resetDriverOtpState();
    if (activeSession?.role === "driver") {
      setIsGuestPassenger(false);
      setActiveTab("feed");
      setEntryStep("DRIVER_APP");
    } else {
      setEntryStep("DRIVER_AUTH");
    }
  }

  function handleSkipPassengerSignIn() {
    setIsGuestPassenger(true);
    setPendingRideForBooking(null);
    setAuthError("");
    resetPassengerOtpState();
    setActiveTab("feed");
    setEntryStep("PASSENGER_APP");
  }

  async function requestRoleOtp({ name, phone, role }) {
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").replace(/\D/g, "");
    if (!cleanName) {
      return { ok: false, error: "Please enter your full name." };
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return { ok: false, error: "Enter a valid 10-digit Indian mobile number." };
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/send-otp`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: cleanName, phone: cleanPhone, role }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || "Could not send OTP." };
      }
      return {
        ok: true,
        hint: data.devOtp ? `Local test OTP: ${data.devOtp}` : "",
        smsNotice: data.devOtp
          ? ""
          : data.message || `6-digit OTP sent to +91 ${cleanPhone}`,
      };
    } catch {
      return {
        ok: false,
        error: "Unable to reach the OTP server. Please check your connection and try again.",
      };
    }
  }

  async function verifyRoleOtp({ name, phone, otp, role }) {
    const cleanName = String(name || "").trim();
    const cleanPhone = String(phone || "").replace(/\D/g, "");
    const cleanOtp = String(otp || "").trim();

    if (!/^\d{6}$/.test(cleanOtp)) {
      return { ok: false, error: "Enter the 6-digit OTP sent to your mobile number." };
    }

    const sessionRole = role === "DRIVER" ? "driver" : "passenger";
    try {
      const res = await fetch(`${API_BASE}/api/auth/verify-otp`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          phone: cleanPhone,
          otp: cleanOtp,
          role,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        return { ok: false, error: data.error || "OTP verification failed." };
      }
      const session = data.session || {
        sessionId: data.user?.id || `sess-${Date.now()}`,
        role: sessionRole,
        name: data.user?.name || cleanName,
        phone: data.user?.phone || cleanPhone,
        emergencyContact: sessionRole === "passenger" ? data.user?.emergencyContact || "" : "",
        vehicleLabel: sessionRole === "driver" ? data.user?.vehicleLabel || "Private Vehicle" : "",
        verifiedPhone: true,
      };
      return { ok: true, session };
    } catch {
      return {
        ok: false,
        error: "Unable to verify OTP right now. Please check your connection and try again.",
      };
    }
  }

  async function handleSendPassengerOtp(e) {
    if (e && e.preventDefault) e.preventDefault();
    setAuthError("");
    setOtpSending(true);
    try {
      const result = await requestRoleOtp({
        name: passengerName,
        phone: passengerPhone,
        role: "PASSENGER",
      });
      if (!result.ok) {
        setDevOtpHint("");
        setSmsNotice("");
        setAuthError(result.error);
        return;
      }
      setOtpSent(true);
      setOtpCode("");
      setResendSeconds(30);
      setDevOtpHint(result.hint);
      setSmsNotice(result.smsNotice);
    } finally {
      setOtpSending(false);
    }
  }

  function hasPersonalEmergencyContact(session) {
    const phoneDigits = String(
      session?.emergencyContactPhone || session?.emergencyContact || ""
    ).replace(/[^+\d]/g, "");
    return phoneDigits.length >= 6;
  }

  function openEmergencyContactModal(rideToResume = null, sessionOverride = null) {
    const source = sessionOverride || activeSession;
    let parsedName = String(source?.emergencyContactName || "").trim();
    let parsedPhone = String(source?.emergencyContactPhone || "").trim();
    if (!parsedName && !parsedPhone && source?.emergencyContact) {
      const match = String(source.emergencyContact).match(/^(.*?)\s*\(([^)]+)\)\s*$/);
      if (match) {
        parsedName = match[1].trim();
        parsedPhone = match[2].trim();
      } else {
        parsedPhone = String(source.emergencyContact).trim();
      }
    }
    setAuthError("");
    setLoginForm({
      name: source?.name || "",
      phone: source?.phone || "",
      emergencyContactName: parsedName,
      emergencyContactPhone: parsedPhone,
      vehicleLabel: "Private Sedan",
    });
    setPendingRideForBooking(rideToResume);
    setLoginModalRole("passenger");
  }

  function mergeEmergencyContact(session, rawEmergency) {
    const clean = String(rawEmergency || "").trim();
    if (!clean || !session) return session;
    const digits = clean.replace(/[^+\d]/g, "");
    return {
      ...session,
      emergencyContact: clean,
      emergencyContactPhone: digits || session.emergencyContactPhone || "",
    };
  }

  async function completePassengerOtpLogin(verifiedSession) {
    const rideToBook = pendingRideForBooking;
    const mergedSession = mergeEmergencyContact(
      verifiedSession,
      rideToBook?.draftEmergencyContact
    );
    setActiveSession(mergedSession);
    setIsGuestPassenger(false);
    setPendingRideForBooking(null);
    resetPassengerOtpState();
    setActiveTab("feed");
    setEntryStep("PASSENGER_APP");

    if (rideToBook) {
      setPassengerRouteConfirmed(true);
      if (!hasPersonalEmergencyContact(mergedSession)) {
        openEmergencyContactModal(rideToBook, mergedSession);
        setBanner({
          type: "info",
          text: "Mobile verified! Add a trusted emergency contact (family member or friend) to confirm your seat.",
        });
        return;
      }
      await submitSeatRequest(rideToBook, mergedSession, rideToBook.chosenSeats || []);
    } else {
      setBanner({
        type: "success",
        text: `Mobile verified! Signed in as Passenger: ${mergedSession.name}.`,
      });
    }
  }

  async function handleVerifyPassengerOtp(e) {
    e.preventDefault();
    setAuthError("");
    setOtpVerifying(true);
    try {
      const result = await verifyRoleOtp({
        name: passengerName,
        phone: passengerPhone,
        otp: otpCode,
        role: "PASSENGER",
      });
      if (!result.ok) {
        setAuthError(result.error);
        return;
      }

      await completePassengerOtpLogin(result.session);
    } finally {
      setOtpVerifying(false);
    }
  }

  async function handleSendDriverOtp(e) {
    if (e && e.preventDefault) e.preventDefault();
    setDriverAuthError("");
    setDriverOtpSending(true);
    try {
      const result = await requestRoleOtp({
        name: driverName,
        phone: driverPhone,
        role: "DRIVER",
      });
      if (!result.ok) {
        setDriverDevOtpHint("");
        setDriverSmsNotice("");
        setDriverAuthError(result.error);
        return;
      }
      setDriverOtpSent(true);
      setDriverOtpCode("");
      setDriverResendSeconds(30);
      setDriverDevOtpHint(result.hint);
      setDriverSmsNotice(result.smsNotice);
    } finally {
      setDriverOtpSending(false);
    }
  }

  async function handleVerifyDriverOtp(e) {
    e.preventDefault();
    setDriverAuthError("");
    setDriverOtpVerifying(true);
    try {
      const result = await verifyRoleOtp({
        name: driverName,
        phone: driverPhone,
        otp: driverOtpCode,
        role: "DRIVER",
      });
      if (!result.ok) {
        setDriverDevOtpHint("");
        setDriverSmsNotice("");
        setDriverAuthError(result.error);
        return;
      }

      setActiveSession(result.session);
      setIsGuestPassenger(false);
      setPendingRideForBooking(null);
      resetDriverOtpState();
      setActiveTab("feed");
      setEntryStep("DRIVER_APP");
      setBanner({
        type: "success",
        text: `Mobile verified! Welcome Driver ${result.session.name}. You are in Driver mode.`,
      });
    } finally {
      setDriverOtpVerifying(false);
    }
  }

  function handleOpenRoutePrompt() {
    setActiveTab("feed");
    setPassengerRouteConfirmed(false);
  }

  async function handleLogout() {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: "POST", credentials: "include" });
    } catch {
      // Proceed with local session clear even if offline
    }
    setActiveSession(null);
    setIsGuestPassenger(false);
    setEntryStep("LANDING");
    setPassengerName("");
    setPassengerPhone("");
    resetPassengerOtpState();
    setDriverName("");
    setDriverPhone("");
    setDriverAuthError("");
    resetDriverOtpState();
    setPendingRideForBooking(null);
    setPassengerRouteConfirmed(false);
    setPublishedRide(null);
    setActiveTab("feed");
    setUpcomingRides([]);
    setPastTrips([]);
    try {
      localStorage.removeItem("travelvibe_session");
      localStorage.removeItem("travelvibe_active_tab");
      localStorage.removeItem("travelvibe_passenger_route_confirmed");
    } catch {
      // Ignore storage failures
    }
    setBanner({
      type: "info",
      text: "You have logged out. Choose Passenger or Driver to sign in.",
    });
  }

  async function handleDecideRequest(rideId, requestId, decision) {
    setBanner({ type: "info", text: "" });
    try {
      const res = await fetch(`${API_BASE}/api/rides/${rideId}/requests/${requestId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not update seat request decision." });
        return;
      }

      setRides((prev) => prev.map((r) => (r.id === rideId && data.ride ? data.ride : r)));
      loadMyTrips();
      setBanner({
        type: "success",
        text: `Request ${decision === "APPROVED" ? "approved" : "declined"} cleanly.`,
      });
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while updating request decision." });
    }
  }

  async function handleVerifyBoardingPin(requestId) {
    const pin = String(driverPinInputs[requestId] || "").trim();
    if (!/^\d{4}$/.test(pin)) {
      setBanner({ type: "error", text: "Enter the passenger's 4-digit Pickup PIN." });
      return;
    }

    setBanner({ type: "info", text: "" });
    try {
      const res = await fetch(`${API_BASE}/api/requests/${requestId}/verify-boarding`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Invalid 4-digit Pickup PIN." });
        return;
      }

      setDriverPinInputs((prev) => ({ ...prev, [requestId]: "" }));
      await fetchRides(origin, destination);
      await loadMyTrips();
      setBanner({
        type: "success",
        text: "Pickup PIN verified! Passenger marked BOARDED and payment released for driver payout (RELEASED_TO_DRIVER).",
      });
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while verifying Pickup PIN." });
    }
  }

  async function handleResolveNoShow(requestId, party) {
    setBanner({ type: "info", text: "" });
    try {
      const res = await fetch(`${API_BASE}/api/requests/${requestId}/no-show`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ party }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not record no-show settlement." });
        return;
      }

      await fetchRides(origin, destination);
      await loadMyTrips();
      if (party === "DRIVER") {
        const refundAmt = data.request?.payment?.refundAmount ?? data.request?.totalAmountInr ?? 0;
        setBanner({
          type: "success",
          text: `Driver No-Show recorded. Automatic 100% refund (₹${refundAmt}) issued to your ${data.request?.payment?.method || "UPI"} source.`,
        });
      } else {
        setBanner({
          type: "info",
          text: "Passenger No-Show recorded (No Refund). Held seat share compensates the driver.",
        });
      }
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while updating no-show status." });
    }
  }

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");

    const name = loginForm.name.trim();
    const phone = loginForm.phone.trim();
    const emergencyContactName = String(loginForm.emergencyContactName || "").trim();
    const emergencyContactPhone = String(loginForm.emergencyContactPhone || "").trim();
    const formattedEmergencyContact =
      emergencyContactName && emergencyContactPhone
        ? `${emergencyContactName} (${emergencyContactPhone})`
        : emergencyContactPhone;
    const vehicle = loginForm.vehicleLabel.trim();

    if (!name || !phone) {
      setAuthError("Name and phone number are required.");
      return;
    }

    if (
      loginModalRole === "passenger" &&
      (!emergencyContactName || emergencyContactPhone.replace(/\D/g, "").length < 6)
    ) {
      setAuthError("Please enter a trusted contact name and valid phone number.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: loginModalRole,
          name,
          phone,
          emergencyContactName: loginModalRole === "passenger" ? emergencyContactName : "",
          emergencyContactPhone: loginModalRole === "passenger" ? emergencyContactPhone : "",
          emergencyContact: loginModalRole === "passenger" ? formattedEmergencyContact : "",
          vehicleLabel: loginModalRole === "driver" ? vehicle : "",
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setAuthError(data.error || "Login failed.");
        return;
      }

      const newSession = data.session;
      setActiveSession(newSession);
      const prevRole = loginModalRole;
      const rideToBook = pendingRideForBooking;

      setLoginModalRole(null);
      setPendingRideForBooking(null);
      setIsGuestPassenger(false);
      setEntryStep(prevRole === "driver" ? "DRIVER_APP" : "PASSENGER_APP");

      if (prevRole === "driver") {
        setActiveTab("feed");
        setBanner({
          type: "success",
          text: `Welcome Driver ${newSession.name}! You are in Driver mode.`,
        });
      } else if (prevRole === "passenger") {
        loadMyTrips();
        if (rideToBook) {
          await submitSeatRequest(rideToBook, newSession, rideToBook.chosenSeats || []);
        } else {
          setBanner({
            type: "success",
            text: `Personal emergency contact saved: ${newSession.emergencyContact}.`,
          });
        }
      }
    } catch {
      setAuthError("Network error contacting auth service. Ensure server is running.");
    }
  }

  async function submitSeatRequest(ride, sessionToUse, chosenSeats = ride.chosenSeats || []) {
    setBookingRideId(ride.id);
    setBanner({ type: "info", text: "" });
    const idempotencyKey =
      typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
        ? `req-${ride.id}-${crypto.randomUUID()}`
        : `req-${ride.id}-${Date.now()}`;

    const seatsRequested = chosenSeats.length || Number(ride.seatsRequested) || 1;
    const chosenPaymentMethod = ride.paymentMethod || paymentMethod || "UPI";

    try {
      const orderRes = await fetch(`${API_BASE}/api/payments/create-order`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rideId: ride.id,
          seatsRequested,
          seatNumbers: chosenSeats,
          paymentMethod: chosenPaymentMethod,
        }),
      });
      const orderData = await orderRes.json();
      if (!orderRes.ok) {
        setBanner({ type: "error", text: orderData.error || "Payment initialization failed." });
        return;
      }
      const paymentOrderId = orderData?.order?.orderId || `pay_100_${Date.now()}`;

      const res = await fetch(`${API_BASE}/api/rides/${ride.id}/requests`, {
        method: "POST",
        credentials: "include",
        headers: {
          "Content-Type": "application/json",
          "Idempotency-Key": idempotencyKey,
        },
        body: JSON.stringify({
          idempotencyKey,
          seatsRequested,
          seatNumbers: chosenSeats,
          paymentMethod: chosenPaymentMethod,
          paymentOrderId,
          boardingPoint:
            ride.boardingPoint || getRoutePoints(ride)[0] || ride.origin,
          droppingPoint:
            ride.droppingPoint ||
            getRoutePoints(ride)[getRoutePoints(ride).length - 1] ||
            ride.destination,
          passengerName: String(sessionToUse.name || "Verified Passenger").trim(),
          passengerPhone: String(sessionToUse.phone || "").trim(),
          emergencyContactName: String(sessionToUse.emergencyContactName || "").trim(),
          emergencyContactPhone: String(sessionToUse.emergencyContactPhone || "").trim(),
          emergencyContact: String(sessionToUse.emergencyContact || "").trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not book seat." });
        return;
      }

      setRides((prev) =>
        prev.map((item) =>
          item.id === ride.id
            ? {
                ...item,
                seatsLeft: data.seatsLeft,
                seatsAvailable: data.seatsLeft,
                seatMap: data.seatMap || item.seatMap,
              }
            : item
        )
      );

      await loadMyTrips();
      setActiveTab("upcoming");

      const seatInfo = chosenSeats.length > 0 ? ` (Seats: ${chosenSeats.join(", ")})` : "";
      const routeHandoff = `${data.booking.boardingPoint || ride.origin} -> ${data.booking.droppingPoint || ride.destination}`;
      const pinNote = data.booking.pickupPin ? ` · Boarding PIN: ${data.booking.pickupPin}` : "";
      const payNote = ` · Paid ₹${data.booking.totalAmountInr || ride.amountInr} via ${data.booking.payment?.method || chosenPaymentMethod}`;
      setBanner({
        type: "success",
        text:
          data.booking.status === "APPROVED"
            ? `Seat booked! Locked for ${routeHandoff}${seatInfo}${payNote}${pinNote}.${sessionToUse.emergencyContact ? ` Emergency contact saved: ${sessionToUse.emergencyContact}.` : ""}`
            : `Booking submitted (Pending Driver Approval) for ${routeHandoff}${seatInfo}${payNote}${pinNote}.`,
      });
    } catch {
      setBanner({
        type: "error",
        text: "Network error while requesting seat. Check backend terminal.",
      });
    } finally {
      setBookingRideId(null);
    }
  }

  function handleRequestSeatClick(ride, handoff = {}) {
    if (activeSession?.role === "driver") {
      setBanner({
        type: "error",
        text: "You are currently logged in as a Driver. Drivers cannot book passenger seats. Log out first to switch to a Passenger account.",
      });
      return;
    }

    const points = getRoutePoints(ride);
    const chosenBoarding = handoff.boardingPoint || points[0] || ride.origin;
    const chosenDropping = handoff.droppingPoint || points[points.length - 1] || ride.destination;
    const rideWithPoints = {
      ...ride,
      boardingPoint: chosenBoarding,
      droppingPoint: chosenDropping,
    };

    setSelectedSeats([]);
    setBookingSeatsCount(1);
    setSeatPickerBoarding(chosenBoarding);
    setSeatPickerDropping(chosenDropping);
    setBookingEmergencyContact(activeSession?.emergencyContact || "");
    setSeatPickerRide(rideWithPoints);
  }

  function handleConfirmSeatSelection() {
    if (!seatPickerRide) return;
    const hasVisualSeatMap =
      seatPickerRide.rideMode === "PER_SEAT_TICKET" &&
      Array.isArray(seatPickerRide.seatMap) &&
      seatPickerRide.seatMap.length > 0;

    if (hasVisualSeatMap && selectedSeats.length === 0) return;

    const maxSelectableSeats = Math.max(
      1,
      Number(seatPickerRide.seatsLeft ?? seatPickerRide.seatsAvailable ?? 1)
    );
    const finalSeatsRequested = hasVisualSeatMap
      ? selectedSeats.length
      : Math.min(maxSelectableSeats, Math.max(1, Number(bookingSeatsCount) || 1));

    const points = getRoutePoints(seatPickerRide);
    const boardingPoint = seatPickerBoarding || points[0] || seatPickerRide.origin;
    const droppingPoint =
      seatPickerDropping || points[points.length - 1] || seatPickerRide.destination;
    const chosenSeats = hasVisualSeatMap ? selectedSeats : [];
    const cleanEmergency = String(bookingEmergencyContact || "").trim();

    const rideWithSeats = {
      ...seatPickerRide,
      chosenSeats,
      seatsRequested: finalSeatsRequested,
      boardingPoint,
      droppingPoint,
      paymentMethod,
      draftEmergencyContact: cleanEmergency,
    };
    setSeatPickerRide(null);

    if (activeSession?.role === "passenger") {
      const sessionWithEmergency = cleanEmergency
        ? mergeEmergencyContact(activeSession, cleanEmergency)
        : activeSession;
      if (cleanEmergency && cleanEmergency !== activeSession.emergencyContact) {
        setActiveSession(sessionWithEmergency);
      }
      if (!hasPersonalEmergencyContact(sessionWithEmergency)) {
        openEmergencyContactModal(rideWithSeats, sessionWithEmergency);
        return;
      }
      submitSeatRequest(rideWithSeats, sessionWithEmergency, chosenSeats);
    } else {
      setPendingRideForBooking(rideWithSeats);
      setAuthError("");
      resetPassengerOtpState();
      setEntryStep("PASSENGER_AUTH");
    }
  }

  function openCompletePrompt(trip) {
    setCompletingTrip(trip);
    setRatingInput("5");
    setNoteInput("");
  }

  async function submitCompleteTrip(e) {
    e.preventDefault();
    if (!completingTrip) return;

    setBanner({ type: "info", text: "" });
    try {
      const res = await fetch(`${API_BASE}/api/requests/${completingTrip.id}/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          rating: Number(ratingInput),
          note: noteInput.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not complete trip." });
        return;
      }

      const finishedRoute = completingTrip.route;
      setCompletingTrip(null);
      await loadMyTrips();
      setBanner({
        type: "success",
        text: `Completed ${finishedRoute} and saved it to Past Trips.`,
      });
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while completing trip." });
    }
  }

  async function handleCancelBooking(trip) {
    setBanner({ type: "info", text: "" });
    try {
      const res = await fetch(`${API_BASE}/api/requests/${trip.id}/cancel`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not cancel booking." });
        return;
      }

      await loadMyTrips();
      await fetchRides(origin, destination);
      setBanner({
        type: "success",
        text: `Cancelled booking for ${trip.route}. ${trip.seatsRequested} seat(s) released back to the ride.`,
      });
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while cancelling booking." });
    }
  }

  const modelsForCompany = carCatalog[carCompany] || [];

  const selectedModelMeta =
    modelsForCompany.find((m) => m.model === carModel) ||
    modelsForCompany[0] || {
      model: carModel,
      vehicleType: "Private Sedan",
      totalSeats: 5,
      defaultSeats: 3,
      visual: "sedan",
    };

  function getTotalVehicleSeats(modelMeta, currentVehicleType) {
    if (modelMeta?.totalSeats && modelMeta.vehicleType === currentVehicleType) {
      return modelMeta.totalSeats;
    }
    const typeEntry = VEHICLE_TYPES.find((v) => v.label === currentVehicleType);
    if (typeEntry?.maxSeats) {
      return typeEntry.maxSeats + 1;
    }
    return 5;
  }

  const totalVehicleSeats = getTotalVehicleSeats(selectedModelMeta, vehicleType);
  const maxPassengerSeats = Math.max(1, totalVehicleSeats - 1);

  function handleCompanyChange(nextCompany) {
    setCarCompany(nextCompany);
    const firstModel = (carCatalog[nextCompany] || [])[0];
    if (firstModel) {
      const nextTotal = getTotalVehicleSeats(firstModel, firstModel.vehicleType);
      const nextMax = Math.max(1, nextTotal - 1);
      setCarModel(firstModel.model);
      setVehicleType(firstModel.vehicleType);
      setSeatsAvailable(Math.min(firstModel.defaultSeats, nextMax));
      setSeatWarning("");
    }
  }

  function handleModelChange(nextModel) {
    setCarModel(nextModel);
    const meta = (carCatalog[carCompany] || []).find((m) => m.model === nextModel);
    if (meta) {
      const nextTotal = getTotalVehicleSeats(meta, meta.vehicleType);
      const nextMax = Math.max(1, nextTotal - 1);
      setVehicleType(meta.vehicleType);
      setSeatsAvailable(Math.min(meta.defaultSeats, nextMax));
      setSeatWarning("");
    }
  }

  function handleVehicleTypeChange(nextType) {
    setVehicleType(nextType);
    const found = VEHICLE_TYPES.find((v) => v.label === nextType);
    const nextTotal = getTotalVehicleSeats(selectedModelMeta, nextType);
    const nextMax = Math.max(1, nextTotal - 1);
    if (Number(seatsAvailable) > nextMax) {
      setSeatsAvailable(nextMax);
      setSeatWarning(
        `Your car capacity is max ${nextTotal} (1 seat reserved for driver, so max ${nextMax} available seats).`
      );
      return;
    }
    setSeatWarning("");
    if (found) {
      setSeatsAvailable(Math.min(found.defaultSeats, nextMax));
    }
  }

  function handleAvailableSeatsChange(rawValue) {
    if (rawValue === "") {
      setSeatsAvailable("");
      setSeatWarning("At least 1 available passenger seat is required.");
      return;
    }
    const numeric = Number(rawValue);
    if (Number.isNaN(numeric)) return;

    if (numeric > maxPassengerSeats) {
      setSeatWarning(
        `Your car capacity is max ${totalVehicleSeats} (1 seat reserved for driver, so max ${maxPassengerSeats} available seats).`
      );
      setSeatsAvailable(maxPassengerSeats);
      return;
    }

    if (numeric < 1) {
      setSeatWarning("At least 1 available passenger seat is required.");
      setSeatsAvailable(1);
      return;
    }

    setSeatWarning("");
    setSeatsAvailable(numeric);
  }

  async function handlePublishRide(e) {
    e.preventDefault();
    if (activeSession?.role !== "driver") {
      setBanner({ type: "error", text: "Only authenticated drivers can post rides." });
      return;
    }

    const selectedDeparture = combineDateAndTime(departureDate, departureTime);
    if (!selectedDeparture || selectedDeparture.getTime() <= Date.now()) {
      setPostRideError("Please choose a future departure date and time.");
      return;
    }

    const numericSeats = Number(seatsAvailable);
    if (!seatsAvailable || Number.isNaN(numericSeats) || numericSeats < 1) {
      const msg = "At least 1 available passenger seat is required.";
      setSeatWarning(msg);
      setPostRideError(msg);
      return;
    }
    if (numericSeats > maxPassengerSeats) {
      const msg = `Your car capacity is max ${totalVehicleSeats} (1 seat reserved for driver, so max ${maxPassengerSeats} available seats).`;
      setSeatWarning(msg);
      setPostRideError(msg);
      setSeatsAvailable(maxPassengerSeats);
      return;
    }
    setPostRideError("");

    setPublishing(true);
    setBanner({ type: "info", text: "" });

    try {
      const res = await fetch(`${API_BASE}/api/rides`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          origin: newOrigin.trim(),
          destination: newDestination.trim(),
          stops: stopsText
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
          departureDate,
          departureTime,
          departureAt: selectedDeparture.toISOString(),
          carCompany,
          carModel: selectedModelMeta.model,
          carName: resolveVehicleName({
            carCompany,
            carModel: selectedModelMeta.model,
            vehicleType: vehicleType.trim(),
          }),
          vehicleType: vehicleType.trim(),
          vehicleLabel: resolveVehicleName({
            carCompany,
            carModel: selectedModelMeta.model,
            vehicleType: vehicleType.trim(),
          }),
          rideMode,
          amountInr: Number(amountInr),
          seatsAvailable: Number(seatsAvailable),
          seatsLeft: Number(seatsAvailable),
          totalSeats: Number(seatsAvailable),
          genderPreference,
          autoApprove: genderPreference === "ANYONE" ? autoApprove : false,
          luggageSpace,
          driverName: activeSession.name.trim() || "Verified Driver",
          driverPhone: activeSession.phone.trim() || "",
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not publish ride." });
        return;
      }

      const nextDefault = getDefaultDeparture();
      setNewOrigin("");
      setNewDestination("");
      setStopsText("");
      setDepartureDate(nextDefault.date);
      setDepartureTime(nextDefault.time);
      setPublishedRide(data.ride || null);
      await fetchRides(origin, destination);
      setBanner({
        type: "success",
        text: `Published ${data.ride.origin} -> ${data.ride.destination} (${data.ride.vehicleLabel}). Visible in ride feed.`,
      });
    } catch {
      setBanner({ type: "error", text: "Could not reach backend while publishing ride." });
    } finally {
      setPublishing(false);
    }
  }

  const pageWrapStyle = {
    minHeight: "100vh",
    width: "100%",
    background: THEME.pageBg,
    color: THEME.textPrimary,
    padding: "24px 0",
  };

  const pageStyle = {
    maxWidth: 720,
    margin: "0 auto",
    padding: "0 16px",
    fontFamily: "system-ui, -apple-system, sans-serif",
    color: THEME.textPrimary,
  };

  const cardStyle = {
    border: `1px solid ${THEME.border}`,
    borderRadius: 14,
    padding: 16,
    background: THEME.surface,
    boxShadow: "0 4px 14px rgba(30, 41, 59, 0.05)",
  };

  const primaryBtn = {
    background: THEME.coral,
    color: "#ffffff",
    border: "none",
    borderRadius: 10,
    padding: "9px 15px",
    cursor: "pointer",
    fontWeight: 600,
  };

  const tealBtn = {
    background: THEME.teal,
    color: "#ffffff",
    border: "none",
    borderRadius: 10,
    padding: "9px 15px",
    cursor: "pointer",
    fontWeight: 600,
  };

  const secondaryBtn = {
    background: THEME.surface,
    color: THEME.textPrimary,
    border: `1px solid ${THEME.border}`,
    borderRadius: 10,
    padding: "8px 13px",
    cursor: "pointer",
    fontWeight: 500,
  };

  const inputStyle = {
    padding: "9px 12px",
    borderRadius: 10,
    border: "1px solid #cbd5e1",
    fontSize: 14,
    color: THEME.textPrimary,
    background: THEME.surface,
  };

  function SeatIcon({ status, selected, occupantGender }) {
    const stroke =
      status === "SOLD"
        ? occupantGender === "F"
          ? "#f9a8d4"
          : "#cbd5e1"
        : selected
          ? "#2563eb"
          : status === "FEMALE_ONLY"
            ? "#ec4899"
            : "#16a34a";

    const fill =
      status === "SOLD"
        ? occupantGender === "F"
          ? "#fdf2f8"
          : "#f1f5f9"
        : selected
          ? "#eff6ff"
          : "#ffffff";

    return (
      <svg width="34" height="34" viewBox="0 0 36 36" fill="none">
        <rect x="7" y="4" width="22" height="22" rx="5" fill={fill} stroke={stroke} strokeWidth="2.2" />
        <path d="M5 14v11a4 4 0 0 0 4 4h18a4 4 0 0 0 4-4V14" stroke={stroke} strokeWidth="2.2" strokeLinecap="round" />
        {(status === "SOLD" || selected) && (
          <g fill={stroke}>
            <circle cx="18" cy="12" r="2.2" />
            <path d="M14.5 21v-4.5a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2V21" />
          </g>
        )}
      </svg>
    );
  }

  function renderLoginModal() {
    if (!loginModalRole) return null;
    const isDriver = loginModalRole === "driver";

    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(17, 24, 39, 0.55)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
          zIndex: 50,
        }}
      >
        <div
          style={{
            background: "#fff",
            borderRadius: 14,
            padding: 22,
            maxWidth: 420,
            width: "100%",
            boxShadow: "0 12px 30px rgba(0,0,0,0.18)",
          }}
        >
          <h3 style={{ marginTop: 0, color: "#0f172a" }}>
            {isDriver ? "Driver Sign-In" : "Trusted Emergency Contact"}
          </h3>
          <p style={{ fontSize: 14, color: "#4b5563", marginTop: 4 }}>
            {isDriver
              ? "Sign in with your driver details to post and manage rides."
              : pendingRideForBooking
                ? `Add a trusted contact (such as a family member or friend) before confirming your booking on ${pendingRideForBooking.origin} -> ${pendingRideForBooking.destination}.`
                : "Save a personal trusted contact (family member or friend) tied to your account for trip alerts and direct calls."}
          </p>

          {authError && (
            <div style={{ background: "#fef2f2", color: "#b91c1c", padding: 9, borderRadius: 8, marginBottom: 12, fontSize: 13 }}>
              {authError}
            </div>
          )}

          <form onSubmit={handleAuthSubmit} style={{ display: "flex", flexDirection: "column", gap: 11 }}>
            <input
              required
              placeholder="Your full name"
              value={loginForm.name}
              onChange={(e) => setLoginForm({ ...loginForm, name: e.target.value })}
              style={inputStyle}
            />
            <input
              required
              placeholder="Your phone number (e.g. +91 98XXXXXXXX)"
              value={loginForm.phone}
              onChange={(e) => setLoginForm({ ...loginForm, phone: e.target.value })}
              style={inputStyle}
            />

            {!isDriver && (
              <>
                <input
                  required
                  placeholder="Trusted contact name (e.g. Mom, Sister, Friend)"
                  value={loginForm.emergencyContactName}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, emergencyContactName: e.target.value })
                  }
                  style={inputStyle}
                />
                <input
                  required
                  type="tel"
                  placeholder="Trusted contact mobile number (e.g. 98XXXXXXXX)"
                  value={loginForm.emergencyContactPhone}
                  onChange={(e) =>
                    setLoginForm({ ...loginForm, emergencyContactPhone: e.target.value })
                  }
                  style={inputStyle}
                />
              </>
            )}

            {isDriver && (
              <input
                placeholder="Vehicle type / model (e.g. Private Sedan)"
                value={loginForm.vehicleLabel}
                onChange={(e) => setLoginForm({ ...loginForm, vehicleLabel: e.target.value })}
                style={inputStyle}
              />
            )}

            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 6 }}>
              <button
                type="button"
                style={secondaryBtn}
                onClick={() => {
                  setLoginModalRole(null);
                  setPendingRideForBooking(null);
                  setAuthError("");
                }}
              >
                Cancel
              </button>
              <button type="submit" style={primaryBtn}>
                {isDriver
                  ? "Sign In as Driver"
                  : pendingRideForBooking
                    ? "Save Contact & Book Seat"
                    : "Save Emergency Contact"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderSeatPickerModal() {
    if (!seatPickerRide) return null;

    const isCommercialTicket = seatPickerRide.rideMode === "PER_SEAT_TICKET";
    const hasVisualSeatMap =
      isCommercialTicket &&
      Array.isArray(seatPickerRide.seatMap) &&
      seatPickerRide.seatMap.length > 0;
    const maxSelectableSeats = Math.max(
      1,
      Number(seatPickerRide.seatsLeft ?? seatPickerRide.seatsAvailable ?? 1)
    );
    const unitPrice = Number(seatPickerRide.amountInr ?? seatPickerRide.pricePerSeat ?? 0);

    const allSeats = hasVisualSeatMap
      ? seatPickerRide.seatMap.flatMap((row) => row.seats)
      : [];
    const totalSelectedPrice = hasVisualSeatMap
      ? selectedSeats.reduce((sum, code) => {
          const seat = allSeats.find((s) => s.code === code);
          return sum + Number(seat?.price || unitPrice);
        }, 0)
      : Math.min(maxSelectableSeats, Math.max(1, Number(bookingSeatsCount) || 1)) * unitPrice;

    const modalPoints = getRoutePoints(seatPickerRide);
    const activeBoard = modalPoints.includes(seatPickerBoarding)
      ? seatPickerBoarding
      : modalPoints[0] || "";
    const boardIdx = Math.max(0, modalPoints.indexOf(activeBoard));
    const dropChoices = modalPoints.slice(boardIdx + 1);
    const activeDrop = dropChoices.includes(seatPickerDropping)
      ? seatPickerDropping
      : dropChoices[dropChoices.length - 1] || modalPoints[modalPoints.length - 1] || "";

    function toggleSeat(seat) {
      if (seat.status === "SOLD") return;
      setSelectedSeats((prev) => {
        if (prev.includes(seat.code)) return prev.filter((c) => c !== seat.code);
        if (prev.length >= maxSelectableSeats) return prev;
        return [...prev, seat.code];
      });
    }

    return (
      <div
        style={{
          position: "fixed",
          inset: 0,
          background: "rgba(17, 24, 39, 0.55)",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 16,
          zIndex: 45,
        }}
      >
        <div
          style={{
            background: "#ffffff",
            color: "#1e293b",
            borderRadius: 16,
            padding: 20,
            maxWidth: 540,
            width: "100%",
            maxHeight: "92vh",
            overflowY: "auto",
            boxShadow: "0 20px 45px rgba(15, 23, 42, 0.25)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 10 }}>
            <div>
              <div
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: isCommercialTicket ? THEME.teal : THEME.coral,
                  textTransform: "uppercase",
                  letterSpacing: "0.03em",
                }}
              >
                {isCommercialTicket ? "Per-Seat Ticket Booking" : "Fuel + Toll Cost-Share Request"}
              </div>
              <strong style={{ fontSize: 17, display: "block", marginTop: 2 }}>
                {modalPoints.join(" → ")}
              </strong>
              <div style={{ fontSize: 12, color: "#64748b", marginTop: 2 }}>
                {resolveVehicleName(seatPickerRide)} · {maxSelectableSeats} open seat(s)
              </div>
            </div>
            <button style={secondaryBtn} onClick={() => setSeatPickerRide(null)}>
              ✕ Close
            </button>
          </div>

          {/* Boarding & Dropping Point Selector */}
          <BoardingAndDroppingSelector
            ride={seatPickerRide}
            boardingPoint={activeBoard}
            droppingPoint={activeDrop}
            onChangeBoarding={setSeatPickerBoarding}
            onChangeDropping={setSeatPickerDropping}
            idPrefix={`modal-${seatPickerRide.id}`}
          />

          {/* Commercial Cabin Visual Seat Grid OR Seat Count Selector */}
          {hasVisualSeatMap ? (
            <div style={{ marginTop: 12 }}>
              <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#4b5563", marginBottom: 8, flexWrap: "wrap" }}>
                <span><strong style={{ color: "#16a34a" }}>■</strong> Available</span>
                <span><strong style={{ color: "#ec4899" }}>■</strong> Female</span>
                <span><strong style={{ color: "#2563eb" }}>■</strong> Selected</span>
                <span><strong style={{ color: "#94a3b8" }}>■</strong> Sold</span>
              </div>

              <div
                style={{
                  border: "1.5px solid #d1d5db",
                  borderRadius: 20,
                  padding: "14px 12px 18px",
                  background: "#fafafa",
                  display: "flex",
                  flexDirection: "column",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    padding: "8px 12px",
                    borderRadius: 12,
                    background: "#f3f4f6",
                    border: "1px dashed #9ca3af",
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#374151",
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <span
                      style={{
                        display: "inline-block",
                        padding: "3px 8px",
                        borderRadius: 6,
                        background: "#fef3c7",
                        border: "1px solid #f59e0b",
                        color: "#92400e",
                      }}
                    >
                      ◀ DOOR OPENING
                    </span>
                  </div>

                  <div style={{ display: "flex", alignItems: "center", gap: 6, color: "#4b5563" }}>
                    <span>DRIVER</span>
                    <svg width="24" height="24" viewBox="0 0 28 28" fill="none">
                      <circle cx="14" cy="14" r="10.5" stroke="#6b7280" strokeWidth="2.2" />
                      <circle cx="14" cy="14" r="2.5" fill="#6b7280" />
                      <path d="M14 16.5V24M11.5 12.5L5.5 10.5M16.5 12.5L22.5 10.5" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" />
                    </svg>
                  </div>
                </div>

                {seatPickerRide.seatMap.map((row) => {
                  const leftSeats = row.seats.slice(0, 2);
                  const rightSeats = row.seats.slice(2, 4);

                  return (
                    <div
                      key={row.rowNumber}
                      style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr 68px 1fr 1fr",
                        alignItems: "center",
                        justifyItems: "center",
                        gap: 4,
                      }}
                    >
                      {leftSeats.map((seat) => {
                        const isSelected = selectedSeats.includes(seat.code);
                        return (
                          <button
                            key={seat.code}
                            type="button"
                            disabled={seat.status === "SOLD"}
                            onClick={() => toggleSeat(seat)}
                            style={{
                              background: "transparent",
                              border: "none",
                              cursor: seat.status === "SOLD" ? "not-allowed" : "pointer",
                              padding: 2,
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                            }}
                          >
                            <SeatIcon status={seat.status} selected={isSelected} occupantGender={seat.occupantGender} />
                            <span style={{ fontSize: 11, color: seat.status === "SOLD" ? "#9ca3af" : "#374151", fontWeight: isSelected ? 700 : 500 }}>
                              {seat.status === "SOLD" ? "Sold" : `₹${seat.price}`}
                            </span>
                          </button>
                        );
                      })}

                      <div style={{ textAlign: "center", fontSize: 10, color: "#6b7280" }}>
                        {row.doorLabel ? (
                          <div
                            style={{
                              border: "1px solid #d1d5db",
                              borderRadius: 6,
                              padding: "3px 4px",
                              background: "#ffffff",
                              lineHeight: 1.15,
                              fontWeight: 600,
                            }}
                          >
                            ▲<br />{row.doorLabel}<br />▼
                          </div>
                        ) : (
                          <span style={{ color: "#d1d5db", fontSize: 9 }}>AISLE</span>
                        )}
                      </div>

                      {rightSeats.map((seat) => {
                        const isSelected = selectedSeats.includes(seat.code);
                        return (
                          <button
                            key={seat.code}
                            type="button"
                            disabled={seat.status === "SOLD"}
                            onClick={() => toggleSeat(seat)}
                            style={{
                              background: "transparent",
                              border: "none",
                              cursor: seat.status === "SOLD" ? "not-allowed" : "pointer",
                              padding: 2,
                              display: "flex",
                              flexDirection: "column",
                              alignItems: "center",
                            }}
                          >
                            <SeatIcon status={seat.status} selected={isSelected} occupantGender={seat.occupantGender} />
                            <span style={{ fontSize: 11, color: seat.status === "SOLD" ? "#9ca3af" : "#374151", fontWeight: isSelected ? 700 : 500 }}>
                              {seat.status === "SOLD" ? "Sold" : `₹${seat.price}`}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div style={{ marginTop: 12 }}>
              <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#0f172a", marginBottom: 4 }}>
                Number of Seats ({maxSelectableSeats} available)
              </label>
              <input
                type="number"
                min={1}
                max={maxSelectableSeats}
                value={bookingSeatsCount}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(maxSelectableSeats, Number(e.target.value) || 1));
                  setBookingSeatsCount(val);
                }}
                style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
              />
            </div>
          )}

          {/* Personal Emergency Contact */}
          <div style={{ marginTop: 12 }}>
            <label style={{ display: "block", fontSize: 12, fontWeight: 600, color: "#0f172a", marginBottom: 4 }}>
              Personal Emergency Contact (Name &amp; Phone)
            </label>
            <input
              type="text"
              value={bookingEmergencyContact}
              onChange={(e) => setBookingEmergencyContact(e.target.value)}
              placeholder="e.g. Rohan Deshmukh - 9876543210"
              style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
            />
          </div>

          {/* Pre-Checkout Policy & Vehicle Micro-Copy */}
          <PreCheckoutMicroCopy
            ride={seatPickerRide}
            boardingPoint={activeBoard}
            droppingPoint={activeDrop}
          />

          {/* Payment Method & Concise No-Show Note */}
          <div
            style={{
              marginTop: 12,
              padding: 12,
              borderRadius: 12,
              background: "#f0fdfa",
              border: "1px solid #99f6e4",
              textAlign: "left",
            }}
          >
            <label style={{ display: "block", fontSize: 11, fontWeight: 700, color: "#115e59", marginBottom: 6 }}>
              SELECT PAYMENT METHOD
            </label>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {[
                { id: "UPI", label: "UPI (GPay / PhonePe / Paytm)" },
                { id: "CARD", label: "Credit / Debit Card" },
                { id: "NETBANKING", label: "NetBanking" },
              ].map((opt) => {
                const active = paymentMethod === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setPaymentMethod(opt.id)}
                    style={{
                      padding: "7px 12px",
                      borderRadius: 9,
                      border: active ? "1.5px solid #0f766e" : "1px solid #cbd5e1",
                      background: active ? "#0f766e" : "#ffffff",
                      color: active ? "#ffffff" : "#1e293b",
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: "pointer",
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>

            <NoShowPolicyNote paymentMethod={paymentMethod} />
          </div>

          {/* Footer Confirm Bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 8, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13 }}>
              {hasVisualSeatMap ? (
                selectedSeats.length > 0 ? (
                  <>
                    <strong>Seats: {selectedSeats.join(", ")}</strong>
                    <div style={{ color: "#15803d", fontWeight: 700 }}>
                      Total: ₹{totalSelectedPrice}
                    </div>
                  </>
                ) : (
                  <span style={{ color: "#6b7280" }}>Tap available seats to select</span>
                )
              ) : (
                <>
                  <strong>{bookingSeatsCount} seat(s)</strong>
                  <div style={{ color: "#15803d", fontWeight: 700 }}>
                    Total: ₹{totalSelectedPrice}
                  </div>
                </>
              )}
            </div>

            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                style={secondaryBtn}
                onClick={() => setSeatPickerRide(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                style={{
                  ...(isCommercialTicket ? tealBtn : primaryBtn),
                  opacity:
                    (hasVisualSeatMap && selectedSeats.length === 0) ||
                    bookingRideId === seatPickerRide.id
                      ? 0.6
                      : 1,
                  cursor:
                    (hasVisualSeatMap && selectedSeats.length === 0) ||
                    bookingRideId === seatPickerRide.id
                      ? "not-allowed"
                      : "pointer",
                }}
                disabled={
                  (hasVisualSeatMap && selectedSeats.length === 0) ||
                  bookingRideId === seatPickerRide.id
                }
                onClick={handleConfirmSeatSelection}
              >
                {bookingRideId === seatPickerRide.id
                  ? "Confirming booking..."
                  : `Book Seat · Pay ₹${totalSelectedPrice}`}
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // ENTRY SCREEN, PASSENGER OTP SIGN-IN, AND DRIVER OTP SIGN-IN
  if (!activeSession && entryStep === "PASSENGER_AUTH") {
    return (
      <div style={pageWrapStyle}>
        <main style={pageStyle}>
          <OtpSignInCard
          title="Passenger Sign In"
          subtitle={
            pendingRideForBooking ? (
              `Verify your mobile number with a 6-digit OTP to book your seat on ${pendingRideForBooking.origin} -> ${pendingRideForBooking.destination}—or tap Skip for now above to keep browsing.`
            ) : (
              <>
                Verify your mobile number with a 6-digit OTP to book seats and track trips—or tap{" "}
                <strong>Skip for now</strong> above to browse first.
              </>
            )
          }
          name={passengerName}
          onNameChange={setPassengerName}
          phone={passengerPhone}
          onPhoneChange={setPassengerPhone}
          otpCode={otpCode}
          onOtpCodeChange={setOtpCode}
          otpSent={otpSent}
          otpSending={otpSending}
          otpVerifying={otpVerifying}
          resendSeconds={resendSeconds}
          devOtpHint={devOtpHint}
          smsNotice={smsNotice}
          error={authError}
          submitLabel={pendingRideForBooking ? "Verify OTP & Book Seat" : "Verify OTP & Continue"}
          onSendOtp={handleSendPassengerOtp}
          onVerifyOtp={handleVerifyPassengerOtp}
          onChangeNumber={() => {
            setOtpSent(false);
            setOtpCode("");
            setDevOtpHint("");
            setSmsNotice("");
            setAuthError("");
          }}
          onBack={() => {
            setAuthError("");
            resetPassengerOtpState();
            setPendingRideForBooking(null);
            setEntryStep(isGuestPassenger ? "PASSENGER_APP" : "LANDING");
          }}
          onSkip={handleSkipPassengerSignIn}
          inputStyle={inputStyle}
        />
        {renderLoginModal()}
        </main>
      </div>
    );
  }

  if (!activeSession && entryStep === "DRIVER_AUTH") {
    return (
      <div style={pageWrapStyle}>
        <main style={pageStyle}>
          <OtpSignInCard
          title="Driver Sign In"
          subtitle="Verify your 10-digit mobile number with a 6-digit OTP before publishing rides."
          name={driverName}
          onNameChange={setDriverName}
          phone={driverPhone}
          onPhoneChange={setDriverPhone}
          otpCode={driverOtpCode}
          onOtpCodeChange={setDriverOtpCode}
          otpSent={driverOtpSent}
          otpSending={driverOtpSending}
          otpVerifying={driverOtpVerifying}
          resendSeconds={driverResendSeconds}
          devOtpHint={driverDevOtpHint}
          smsNotice={driverSmsNotice}
          error={driverAuthError}
          submitLabel="Verify OTP & Continue"
          onSendOtp={handleSendDriverOtp}
          onVerifyOtp={handleVerifyDriverOtp}
          onChangeNumber={() => {
            setDriverOtpSent(false);
            setDriverOtpCode("");
            setDriverDevOtpHint("");
            setDriverSmsNotice("");
            setDriverAuthError("");
          }}
          onBack={() => {
            setDriverAuthError("");
            resetDriverOtpState();
            setEntryStep("LANDING");
          }}
          inputStyle={inputStyle}
        />
        {renderLoginModal()}
        </main>
      </div>
    );
  }

  if (!activeSession && !isGuestPassenger) {
    return (
      <div style={pageWrapStyle}>
        <main style={pageStyle}>
          <div style={{ ...cardStyle, padding: 28, textAlign: "center" }}>
            <h1 style={{ marginTop: 0, fontSize: 32, color: THEME.textPrimary }}>TravelVibe</h1>
            <p style={{ color: THEME.textMuted, lineHeight: 1.6, maxWidth: 500, margin: "0 auto 24px" }}>
              Intercity &amp; festival shared travel across India. Compare transparent fuel &amp; toll
              splits with licensed per-seat tickets under strict role security.
            </p>
            <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
              <button
                style={{ ...primaryBtn, padding: "12px 22px", fontSize: 15 }}
                onClick={handleContinueAsPassenger}
              >
                Continue as Passenger
              </button>
              <button
                style={{ ...tealBtn, padding: "12px 22px", fontSize: 15 }}
                onClick={handleContinueAsDriver}
              >
                Continue as Driver
              </button>
            </div>
          </div>
          {renderLoginModal()}
        </main>
      </div>
    );
  }

  // Active view: either Driver (activeSession.role === 'driver') OR Passenger (activeSession.role === 'passenger' or isGuestPassenger)
  const isDriverSession = activeSession?.role === "driver";
  const upcomingFeedRides = (rides || []).filter((ride) => isUpcomingRide(ride, nowMs));
  const filteredRides = upcomingFeedRides.filter((ride) =>
    rideMatchesSearch(ride, origin, destination)
  );
  const totalHiddenExpiredCount =
    backendHiddenExpiredCount + (rides.length - upcomingFeedRides.length);

  return (
    <div style={pageWrapStyle}>
      <main style={pageStyle}>
        <header
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 14,
          }}
        >
          <div>
            <h2 style={{ margin: 0, color: THEME.textPrimary }}>
              TravelVibe · {isDriverSession ? "Driver Mode" : "Find a Ride"}
            </h2>
            <small style={{ color: THEME.textMuted }}>
            {isDriverSession
              ? `Logged in as Driver: ${activeSession.name} (${activeSession.phone})`
              : activeSession?.role === "passenger"
                ? `Logged in as Passenger: ${activeSession.name}${activeSession.emergencyContact ? " · Emergency contact set" : ""}`
                : "Browsing as guest (Skip for now)"}
          </small>
        </div>

        <div style={{ display: "flex", gap: 8 }}>
          {/* DRIVER MODE: Only Logout allowed; NO switch to passenger */}
          {isDriverSession ? (
            <button style={secondaryBtn} onClick={handleLogout}>
              Logout
            </button>
          ) : activeSession?.role === "passenger" ? (
            <button style={secondaryBtn} onClick={handleLogout}>
              Logout
            </button>
          ) : (
            <>
              <button
                style={primaryBtn}
                onClick={() => {
                  setPendingRideForBooking(null);
                  setAuthError("");
                  resetPassengerOtpState();
                  setEntryStep("PASSENGER_AUTH");
                }}
              >
                Sign In
              </button>
              <button style={secondaryBtn} onClick={handleLogout}>
                Exit to Start
              </button>
            </>
          )}
        </div>
      </header>

      {!isDriverSession && !passengerRouteConfirmed ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            setPassengerRouteConfirmed(true);
          }}
          style={{ ...cardStyle, maxWidth: 520, margin: "24px auto", padding: 20 }}
        >
          <h2 style={{ marginTop: 0, marginBottom: 6, color: "#0f172a" }}>Where are you travelling?</h2>
          <p style={{ marginTop: 0, fontSize: 13, color: "#475569" }}>
            Enter your source and destination to check upcoming rides along your route.
          </p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 14 }}>
            <LocationAutocomplete
              label="Source (From)"
              placeholder="Type starting location (e.g. Mumbai)"
              value={origin}
              onChange={setOrigin}
              autoFocus
              inputStyle={inputStyle}
              allPlaces={allPlaces}
              onEnsurePlaces={handlePlacesLoaded}
            />

            <LocationAutocomplete
              label="Destination (To)"
              placeholder="Type destination (e.g. Pune)"
              value={destination}
              onChange={setDestination}
              inputStyle={inputStyle}
              allPlaces={allPlaces}
              onEnsurePlaces={handlePlacesLoaded}
            />
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button type="submit" style={primaryBtn}>
              See Matching Rides
            </button>
            <button
              type="button"
              onClick={() => {
                setOrigin("");
                setDestination("");
                setPassengerRouteConfirmed(true);
              }}
              style={secondaryBtn}
            >
              Browse All Upcoming Rides
            </button>
          </div>
        </form>
      ) : (
        <>
          {/* Top Navigation Tabs */}
          <nav style={{ display: "flex", gap: 8, marginBottom: 14, flexWrap: "wrap" }}>
            <button
              style={
                activeTab === "feed"
                  ? isDriverSession
                    ? tealBtn
                    : primaryBtn
                  : secondaryBtn
              }
              onClick={() => {
                setActiveTab("feed");
                setPublishedRide(null);
              }}
            >
              {isDriverSession ? "Post a Ride" : "Find Rides"}
            </button>

            {!isDriverSession && (
              <>
                <button
                  style={activeTab === "upcoming" ? primaryBtn : secondaryBtn}
                  onClick={() => setActiveTab("upcoming")}
                >
                  Upcoming Rides ({upcomingRides.length})
                </button>
                <button
                  style={activeTab === "past" ? primaryBtn : secondaryBtn}
                  onClick={() => setActiveTab("past")}
                >
                  Past Trips ({pastTrips.length})
                </button>
              </>
            )}

            <button
              style={
                activeTab === "account"
                  ? isDriverSession
                    ? tealBtn
                    : primaryBtn
                  : secondaryBtn
              }
              onClick={() => {
                setActiveTab("account");
                setPublishedRide(null);
              }}
            >
              Account
            </button>
            <button
              style={
                activeTab === "etc"
                  ? isDriverSession
                    ? tealBtn
                    : primaryBtn
                  : secondaryBtn
              }
              onClick={() => {
                setActiveTab("etc");
                setPublishedRide(null);
              }}
            >
              Etc.
            </button>
          </nav>

          {banner.text && (
            <div
              style={{
                padding: "10px 14px",
                borderRadius: 8,
                marginBottom: 14,
                fontSize: 14,
                background:
                  banner.type === "error"
                    ? "#fef2f2"
                    : banner.type === "success"
                      ? "#f0fdf4"
                      : "#f3f4f6",
                color:
                  banner.type === "error"
                    ? "#b91c1c"
                    : banner.type === "success"
                      ? "#166534"
                      : "#1f2937",
                border: "1px solid #e5e7eb",
              }}
            >
              {banner.text}
            </div>
          )}

          {/* DRIVER MODE: Post-a-Ride form or Confirmation */}
          {isDriverSession && activeTab === "feed" && (
            publishedRide ? (
              <PublishedRideConfirmation
                ride={publishedRide}
                onPostAnother={() => {
                  setPublishedRide(null);
                  setBanner({ type: "info", text: "" });
                }}
              />
            ) : (
              <form onSubmit={handlePublishRide} style={{ ...cardStyle, display: "flex", flexDirection: "column", gap: 10 }}>
                <h3 style={{ margin: 0, color: "#0f172a" }}>Post a New Ride</h3>
                <p style={{ margin: 0, fontSize: 13, color: "#6b7280" }}>
                  Publishing as driver: <strong>{activeSession.name}</strong> ({activeSession.phone})
                </p>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                  <LocationAutocomplete
                    label="Source (From)"
                    placeholder="Type source (e.g. Mumbai)"
                    value={newOrigin}
                    onChange={setNewOrigin}
                    required
                    inputStyle={inputStyle}
                    allPlaces={allPlaces}
                    onEnsurePlaces={handlePlacesLoaded}
                  />
                  <LocationAutocomplete
                    label="Destination (To)"
                    placeholder="Type destination (e.g. Pune)"
                    value={newDestination}
                    onChange={setNewDestination}
                    required
                    inputStyle={inputStyle}
                    allPlaces={allPlaces}
                    onEnsurePlaces={handlePlacesLoaded}
                  />
                </div>

                <HaltStopsPicker
                  allPlaces={allPlaces}
                  onEnsurePlaces={handlePlacesLoaded}
                  value={stopsText}
                  onChange={setStopsText}
                  inputStyle={inputStyle}
                />

                {newOrigin.trim() && newDestination.trim() && (loadingStops || suggestedStops.length > 0) && (
                  <div style={{ marginTop: -2, marginBottom: 4 }}>
                    <div style={{ fontSize: 11, color: "#475569", marginBottom: 5 }}>
                      {loadingStops
                        ? "Analyzing route for intermediate stops..."
                        : stopsSource === "google_maps"
                          ? "Google Maps route halts (tap to add/remove):"
                          : "Suggested highway halts along this route (tap to add/remove):"}
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {suggestedStops.map((stop) => {
                        const selected = String(stopsText || "")
                          .split(",")
                          .map((s) => s.trim().toLowerCase())
                          .includes(stop.toLowerCase());

                        return (
                          <button
                            key={stop}
                            type="button"
                            onClick={() => toggleSuggestedStop(stop)}
                            style={{
                              padding: "4px 10px",
                              borderRadius: 999,
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: "pointer",
                              border: selected ? "1px solid #0f172a" : "1px solid #cbd5e1",
                              background: selected ? "#0f172a" : "#f8fafc",
                              color: selected ? "#ffffff" : "#0f172a",
                            }}
                          >
                            {selected ? `✓ ${stop}` : `+ ${stop}`}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <label style={{ flex: 1, minWidth: 160, fontSize: 12, color: "#374151", fontWeight: 500 }}>
                    Departure Date
                    <input
                      type="date"
                      min={getLocalDateInputValue()}
                      value={departureDate}
                      onChange={(e) => {
                        setDepartureDate(e.target.value);
                        setPostRideError("");
                      }}
                      required
                      style={{ ...inputStyle, width: "100%", marginTop: 4, boxSizing: "border-box" }}
                    />
                  </label>
                  <label style={{ flex: 1, minWidth: 140, fontSize: 12, color: "#374151", fontWeight: 500 }}>
                    Departure Time
                    <input
                      type="time"
                      min={departureDate === getLocalDateInputValue() ? getLocalTimeInputValue() : undefined}
                      value={departureTime}
                      onChange={(e) => {
                        setDepartureTime(e.target.value);
                        setPostRideError("");
                      }}
                      required
                      style={{ ...inputStyle, width: "100%", marginTop: 4, boxSizing: "border-box" }}
                    />
                  </label>
                </div>
                {postRideError && (
                  <div style={{ color: "#b91c1c", background: "#fef2f2", padding: "8px 10px", borderRadius: 8, fontSize: 13 }}>
                    {postRideError}
                  </div>
                )}
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <div style={{ flex: 1, minWidth: 160 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>
                      Select Company
                    </div>
                    <select
                      value={carCompany}
                      onChange={(e) => handleCompanyChange(e.target.value)}
                      style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                    >
                      {companyNames.map((company) => (
                        <option key={company} value={company}>
                          {company}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ flex: 1, minWidth: 160 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>
                      Select Car Model
                    </div>
                    <select
                      value={selectedModelMeta.model}
                      onChange={(e) => handleModelChange(e.target.value)}
                      style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                    >
                      {modelsForCompany.map((item) => (
                        <option key={item.model} value={item.model}>
                          {item.model}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <AnimatedVehiclePreview
                  company={carCompany}
                  model={selectedModelMeta.model}
                  visual={selectedModelMeta.visual}
                  seats={seatsAvailable}
                  vehicleType={vehicleType}
                />

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                  <div style={{ flex: 2, minWidth: 200 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>
                      Vehicle Type
                    </div>
                    <select
                      value={vehicleType}
                      onChange={(e) => handleVehicleTypeChange(e.target.value)}
                      style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                    >
                      {VEHICLE_TYPES.map((v) => (
                        <option key={v.label} value={v.label}>
                          {v.label} ({v.category})
                        </option>
                      ))}
                    </select>
                  </div>

                  <div style={{ flex: 1, minWidth: 130 }}>
                    <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4, color: "#0f172a" }}>
                      Available Seats
                    </div>
                    <input
                      type="number"
                      min={1}
                      max={maxPassengerSeats}
                      required
                      value={seatsAvailable}
                      onChange={(e) => handleAvailableSeatsChange(e.target.value)}
                      style={{ ...inputStyle, width: "100%", boxSizing: "border-box" }}
                    />
                    <div style={{ fontSize: 11, color: "#64748b", marginTop: 3 }}>
                      Max {totalVehicleSeats} total seats · 1 driver seat reserved · Up to {maxPassengerSeats} passenger seats
                    </div>
                    {seatWarning && (
                      <div
                        style={{
                          marginTop: 6,
                          padding: "6px 10px",
                          borderRadius: 8,
                          background: "#fef2f2",
                          border: "1px solid #fecaca",
                          color: "#b91c1c",
                          fontSize: 12,
                          fontWeight: 600,
                        }}
                      >
                        {seatWarning}
                      </div>
                    )}
                  </div>
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <select
                    value={rideMode}
                    onChange={(e) => setRideMode(e.target.value)}
                    style={{ ...inputStyle, flex: 1, minWidth: 160 }}
                  >
                    <option value="FUEL_TOLL_SPLIT">Fuel + Toll Split</option>
                    <option value="PER_SEAT_TICKET">Per-Seat Ticket</option>
                  </select>

                  <input
                    type="number"
                    min="1"
                    required
                    placeholder="Amount (Rs)"
                    value={amountInr}
                    onChange={(e) => setAmountInr(e.target.value)}
                    style={{ ...inputStyle, width: 130 }}
                  />
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <select
                    value={genderPreference}
                    onChange={(e) => {
                      const nextPref = e.target.value;
                      setGenderPreference(nextPref);
                      setAutoApprove(nextPref === "ANYONE");
                    }}
                    style={{ ...inputStyle, flex: 1, minWidth: 160 }}
                  >
                    <option value="ANYONE">Anyone (Default)</option>
                    <option value="FEMALE_ONLY">Female-only seats</option>
                    <option value="CUSTOM_MIX">Custom seat mix</option>
                  </select>

                  <select
                    value={luggageSpace}
                    onChange={(e) => setLuggageSpace(e.target.value)}
                    style={{ ...inputStyle, flex: 1, minWidth: 160 }}
                  >
                    <option value="LOW_SPACE">Low space</option>
                    <option value="ENOUGH_SPACE">Enough space</option>
                    <option value="LOTS_OF_SPACE">Lots of space</option>
                  </select>
                </div>

                <label
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 13,
                    color: "#0f172a",
                    fontWeight: 600,
                    cursor: genderPreference === "ANYONE" ? "pointer" : "not-allowed",
                  }}
                >
                  <input
                    type="checkbox"
                    checked={genderPreference === "ANYONE" ? autoApprove : false}
                    disabled={genderPreference !== "ANYONE"}
                    onChange={(e) => setAutoApprove(e.target.checked)}
                  />
                  Auto-approve open seats immediately (recommended when set to Anyone)
                </label>

                <ApprovalAndCancellationNotice ride={{ autoApprove: genderPreference === "ANYONE" ? autoApprove : false, genderPreference }} />

                <button type="submit" disabled={publishing} style={{ ...tealBtn, marginTop: 4 }}>
                  {publishing ? "Publishing..." : "Publish Ride"}
                </button>
              </form>
            )
          )}

          {/* DRIVER MODE: Manage Incoming Requests on Posted Rides */}
          {isDriverSession && activeTab === "feed" && (() => {
            const driverOwnRides = upcomingFeedRides.filter((r) =>
              isDriversOwnRide(r, activeSession)
            );
            return (
            <section style={{ marginTop: 18 }}>
              <h3 style={{ margin: "0 0 10px", color: THEME.textPrimary }}>Your Active Rides &amp; Seat Requests</h3>
              {driverOwnRides.length === 0 ? (
                <div style={{ ...cardStyle, fontSize: 13, color: "#475569" }}>
                  No posted rides matching your driver profile yet. Publish a ride above to view passenger requests.
                </div>
              ) : (
                driverOwnRides.map((ride) => (
                    <div key={`drv-ride-${ride.id}`} style={{ ...cardStyle, marginBottom: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
                        <strong style={{ fontSize: 15, color: "#0f172a" }}>
                          {ride.origin} → {ride.destination}
                        </strong>
                        <span style={{ fontSize: 12, fontWeight: 700, color: "#0f766e" }}>
                          {ride.seatsLeft ?? ride.seatsAvailable} seats left
                        </span>
                      </div>
                      <div style={{ fontSize: 12, color: "#475569", marginTop: 4 }}>
                        {resolveVehicleName(ride)} · {ride.departureTime}
                      </div>
                      <VerificationStatusBadges ride={ride} />
                      <ApprovalAndCancellationNotice ride={ride} />

                      <div style={{ marginTop: 10 }}>
                        <strong style={{ fontSize: 12, color: "#0f172a" }}>
                          Seat Requests ({(ride.requests || []).length})
                        </strong>
                        {(ride.requests || []).length === 0 ? (
                          <div style={{ fontSize: 12, color: "#64748b", marginTop: 4 }}>
                            No passenger requests yet.
                          </div>
                        ) : (
                          (ride.requests || []).map((reqItem) => {
                            const reqStatus = String(reqItem.status || "").toUpperCase();
                            const isSettled = [
                              "BOARDED",
                              "COMPLETED",
                              "CANCELLED",
                              "CANCELED",
                              "DECLINED",
                              "DRIVER_NO_SHOW",
                              "PASSENGER_NO_SHOW",
                            ].includes(reqStatus);
                            const canVerifyPin = reqStatus === "APPROVED" || reqStatus === "CONFIRMED";

                            return (
                              <div
                                key={reqItem.id}
                                style={{
                                  display: "flex",
                                  flexDirection: "column",
                                  gap: 8,
                                  padding: "10px 12px",
                                  borderRadius: 8,
                                  background: "#f8fafc",
                                  border: "1px solid #e2e8f0",
                                  marginTop: 6,
                                  fontSize: 12,
                                }}
                              >
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                                  <div>
                                    <strong>{reqItem.passengerName}</strong> · {reqItem.seatsRequested} seat(s) ·{" "}
                                    {reqItem.boardingPoint || ride.origin} → {reqItem.droppingPoint || ride.destination} · Bag:{" "}
                                    {LUGGAGE_TEXT[reqItem.luggageSize] || reqItem.luggageSize || "Enough space"} ·{" "}
                                    <span>Status: <strong>{reqItem.status}</strong></span>
                                    {reqItem.payment && (
                                      <span style={{ color: "#0f766e", marginLeft: 6, fontWeight: 600 }}>
                                        · {reqItem.payment.method || "UPI"} ₹{reqItem.payment.amountPaid ?? reqItem.totalAmountInr} ({reqItem.payment.status})
                                      </span>
                                    )}
                                  </div>

                                  {reqStatus === "PENDING" && (
                                    <div style={{ display: "flex", gap: 6 }}>
                                      <button
                                        type="button"
                                        onClick={() => handleDecideRequest(ride.id, reqItem.id, "APPROVED")}
                                        style={{
                                          padding: "5px 10px",
                                          borderRadius: 7,
                                          border: "none",
                                          background: "#15803d",
                                          color: "#ffffff",
                                          fontWeight: 600,
                                          cursor: "pointer",
                                        }}
                                      >
                                        Approve
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleDecideRequest(ride.id, reqItem.id, "DECLINED")}
                                        style={{
                                          padding: "5px 10px",
                                          borderRadius: 7,
                                          border: "1px solid #cbd5e1",
                                          background: "#ffffff",
                                          color: "#0f172a",
                                          fontWeight: 600,
                                          cursor: "pointer",
                                        }}
                                      >
                                        Decline
                                      </button>
                                    </div>
                                  )}
                                </div>

                                {canVerifyPin && !isSettled && (
                                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", paddingTop: 6, borderTop: "1px dashed #cbd5e1" }}>
                                    <input
                                      type="text"
                                      inputMode="numeric"
                                      maxLength={4}
                                      placeholder="4-digit PIN"
                                      value={driverPinInputs[reqItem.id] || ""}
                                      onChange={(e) =>
                                        setDriverPinInputs((prev) => ({
                                          ...prev,
                                          [reqItem.id]: e.target.value.replace(/\D/g, ""),
                                        }))
                                      }
                                      style={{
                                        width: 112,
                                        padding: "5px 9px",
                                        borderRadius: 7,
                                        border: "1px solid #cbd5e1",
                                        background: "#ffffff",
                                        color: "#0f172a",
                                        fontSize: 12,
                                        fontWeight: 700,
                                        letterSpacing: "0.14em",
                                      }}
                                    />
                                    <button
                                      type="button"
                                      onClick={() => handleVerifyBoardingPin(reqItem.id)}
                                      style={{
                                        padding: "5px 11px",
                                        borderRadius: 7,
                                        border: "none",
                                        background: "#0f766e",
                                        color: "#ffffff",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      Confirm Boarding
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => handleResolveNoShow(reqItem.id, "PASSENGER")}
                                      style={{
                                        padding: "5px 11px",
                                        borderRadius: 7,
                                        border: "1px solid #fecaca",
                                        background: "#fff1f2",
                                        color: "#9f1239",
                                        fontWeight: 600,
                                        cursor: "pointer",
                                      }}
                                    >
                                      Passenger No-Show (No Refund)
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })
                        )}
                      </div>
                    </div>
                  ))
              )}
            </section>
            );
          })()}

          {/* PASSENGER MODE: Ride search & feed */}
          {!isDriverSession && activeTab === "feed" && (
            <>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 10,
                  flexWrap: "wrap",
                  marginBottom: 12,
                }}
              >
                <div style={{ fontSize: 13, color: "#334155" }}>
                  <strong>Route:</strong> {origin.trim() || "Any Source"} →{" "}
                  {destination.trim() || "Any Destination"}
                </div>
                <button
                  type="button"
                  onClick={handleOpenRoutePrompt}
                  style={{
                    ...secondaryBtn,
                    padding: "6px 12px",
                    fontSize: 12,
                    fontWeight: 600,
                  }}
                >
                  Change Route
                </button>
              </div>

              <div
                style={{
                  ...cardStyle,
                  marginBottom: 14,
                  padding: 16,
                  background: "#f8fafc",
                  border: "1px solid #cbd5e1",
                }}
              >
                <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
                  Where are you travelling?
                </div>
                <div style={{ fontSize: 12, color: "#475569", marginBottom: 12 }}>
                  Enter your source and destination to check upcoming Fuel + Toll Split and Per-Seat Ticket rides.
                </div>

                <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <LocationAutocomplete
                    placeholder="From (Source, e.g. Mumbai)"
                    value={origin}
                    onChange={setOrigin}
                    autoFocus
                    inputStyle={inputStyle}
                    allPlaces={allPlaces}
                    onEnsurePlaces={handlePlacesLoaded}
                  />
                  <button
                    type="button"
                    title="Swap source and destination"
                    onClick={() => {
                      setOrigin(destination);
                      setDestination(origin);
                    }}
                    style={{
                      padding: "8px 12px",
                      borderRadius: 8,
                      border: "1px solid #cbd5e1",
                      background: "#ffffff",
                      cursor: "pointer",
                      fontWeight: 600,
                    }}
                  >
                    ⇄
                  </button>
                  <LocationAutocomplete
                    placeholder="To (Destination, e.g. Pune)"
                    value={destination}
                    onChange={setDestination}
                    inputStyle={inputStyle}
                    allPlaces={allPlaces}
                    onEnsurePlaces={handlePlacesLoaded}
                  />
                  {(origin || destination) && (
                    <button
                      type="button"
                      onClick={() => {
                        setOrigin("");
                        setDestination("");
                      }}
                      style={{
                        padding: "8px 12px",
                        borderRadius: 8,
                        border: "1px solid #cbd5e1",
                        background: "#ffffff",
                        cursor: "pointer",
                        fontSize: 12,
                      }}
                    >
                      Clear
                    </button>
                  )}
                </div>
              </div>

              {totalHiddenExpiredCount > 0 && (
                <p style={{ margin: "0 0 10px", fontSize: 12, color: "#6b7280" }}>
                  {totalHiddenExpiredCount} departed ride{totalHiddenExpiredCount > 1 ? "s" : ""} automatically hidden.
                </p>
              )}

              {loading && rides.length === 0 ? (
                <p style={{ color: "#6b7280" }}>Loading rides...</p>
              ) : filteredRides.length === 0 ? (
                <div style={{ ...cardStyle, borderStyle: "dashed", textAlign: "center", padding: 24 }}>
                  <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6, color: THEME.textPrimary }}>
                    Currently unavailable there
                  </div>
                  <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
                    No upcoming drivers or rides match {origin || "your source"} to{" "}
                    {destination || "your destination"} right now. Try a popular corridor or clear your search:
                  </div>
                  <div
                    style={{
                      display: "flex",
                      gap: 8,
                      flexWrap: "wrap",
                      justifyContent: "center",
                      marginBottom: 14,
                    }}
                  >
                    {POPULAR_CORRIDORS.map((pair) => (
                      <button
                        key={`${pair.from}-${pair.to}`}
                        type="button"
                        onClick={() => {
                          setOrigin(pair.from);
                          setDestination(pair.to);
                        }}
                        style={{
                          padding: "6px 12px",
                          borderRadius: 999,
                          border: "1px solid #cbd5e1",
                          background: "#ffffff",
                          color: "#0f172a",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        {pair.from} → {pair.to}
                      </button>
                    ))}
                  </div>
                  {(origin || destination) && (
                    <button
                      type="button"
                      onClick={() => {
                        setOrigin("");
                        setDestination("");
                      }}
                      style={secondaryBtn}
                    >
                      Clear Search
                    </button>
                  )}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 0 }}>
                  {filteredRides.map((ride) => (
                    <RideFeedCard
                      key={ride.id}
                      ride={ride}
                      activeSession={activeSession}
                      bookingRideId={bookingRideId}
                      onRequestSeat={handleRequestSeatClick}
                      onOpenEmergencyContactPrompt={() => {
                        if (activeSession?.role === "passenger") {
                          openEmergencyContactModal();
                        } else {
                          setAuthError("");
                          resetPassengerOtpState();
                          setEntryStep("PASSENGER_AUTH");
                        }
                      }}
                    />
                  ))}
                </div>
              )}
            </>
          )}

          {/* UPCOMING RIDES (Passenger only) */}
          {!isDriverSession && activeTab === "upcoming" && (
            <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
                <h3 style={{ margin: 0, color: THEME.textPrimary }}>Upcoming Rides</h3>
                <button style={secondaryBtn} onClick={loadMyTrips}>
                  Refresh Trips
                </button>
              </div>

              {/* Trip Status Summary */}
              <div
                style={{
                  ...cardStyle,
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))",
                  gap: 10,
                  background: "#f9fafb",
                }}
              >
                <div>
                  <small style={{ color: "#6b7280" }}>Total Bookings</small>
                  <div style={{ fontSize: 18, fontWeight: 700 }}>{upcomingRides.length}</div>
                </div>
                <div>
                  <small style={{ color: "#6b7280" }}>Confirmed</small>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#15803d" }}>
                    {upcomingRides.filter((t) => t.status === "APPROVED").length}
                  </div>
                </div>
                <div>
                  <small style={{ color: "#6b7280" }}>Pending</small>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#b45309" }}>
                    {upcomingRides.filter((t) => t.status === "PENDING").length}
                  </div>
                </div>
                <div>
                  <small style={{ color: "#6b7280" }}>Cancelled</small>
                  <div style={{ fontSize: 18, fontWeight: 700, color: "#6b7280" }}>
                    {upcomingRides.filter((t) => t.status === "CANCELLED").length}
                  </div>
                </div>
              </div>

              {/* Emergency Contact Shortcut */}
              <div
                style={{
                  ...cardStyle,
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  flexWrap: "wrap",
                  gap: 10,
                  background: "#fffbeb",
                  borderColor: "#fde68a",
                }}
              >
                <div>
                  <strong style={{ fontSize: 14 }}>Emergency Contact Shortcut</strong>
                  <div style={{ fontSize: 14, color: "#374151", marginTop: 2 }}>
                    {activeSession?.emergencyContact
                      ? activeSession.emergencyContact
                      : "No emergency contact saved yet."}
                  </div>
                </div>
                <button
                  style={secondaryBtn}
                  onClick={() => openEmergencyContactModal()}
                >
                  {activeSession?.emergencyContact ? "Update Contact" : "Add Emergency Contact"}
                </button>
              </div>

              {upcomingRides.length === 0 ? (
                <div style={cardStyle}>
                  <p style={{ margin: 0, color: "#4b5563" }}>
                    No upcoming rides yet. Tap Book Seat on Find Rides to see it here.
                  </p>
                </div>
              ) : (
                upcomingRides.map((trip) => {
                  const vehicleName = resolveVehicleName(trip);
                  const isCancelled = trip.status === "CANCELLED" || trip.status === "DECLINED";
                  const isBoarded = String(trip.status || "").toUpperCase() === "BOARDED";
                  const paidAmount = Number(
                    trip.payment?.amountPaid ?? trip.totalAmount ?? trip.totalAmountInr ?? trip.amountInr ?? 0
                  );
                  const modeMeta =
                    trip.rideMode === "PER_SEAT_TICKET"
                      ? MODE_STYLES.PER_SEAT_TICKET
                      : MODE_STYLES.FUEL_TOLL_SPLIT;
                  const seatSummary =
                    Array.isArray(trip.seatNumbers) && trip.seatNumbers.length > 0
                      ? `Seats ${trip.seatNumbers.join(", ")}`
                      : `${trip.seatsRequested || 1} seat(s)`;

                  return (
                    <article key={trip.id} style={{ ...cardStyle, opacity: isCancelled ? 0.72 : 1 }}>
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 8,
                          flexWrap: "wrap",
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong>{trip.origin} → {trip.destination}</strong>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "3px 9px",
                              borderRadius: 999,
                              background: "#ecfdf5",
                              color: "#047857",
                              border: "1px solid #a7f3d0",
                            }}
                          >
                            {isBoarded
                              ? "Boarded"
                              : `Confirmed · Paid ₹${paidAmount} (${trip.payment?.method || "UPI"})`}
                          </span>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: 999,
                              background: modeMeta.badgeBg,
                              color: modeMeta.badgeColor,
                              border: `1px solid ${modeMeta.badgeBorder}`,
                            }}
                          >
                            {modeMeta.label}
                          </span>
                        </div>

                        {!isCancelled && !isBoarded && (
                          <button style={secondaryBtn} onClick={() => handleCancelBooking(trip)}>
                            Cancel Seat
                          </button>
                        )}
                      </div>

                      {!isCancelled && (
                        <div
                          style={{
                            marginTop: 8,
                            padding: "8px 11px",
                            borderRadius: 10,
                            background: "#f0fdfa",
                            border: "1px solid #99f6e4",
                            display: "flex",
                            justifyContent: "space-between",
                            alignItems: "center",
                            gap: 10,
                            flexWrap: "wrap",
                            fontSize: 12,
                            color: "#115e59",
                          }}
                        >
                          <div>
                            <strong>4-Digit Pickup PIN:</strong>{" "}
                            <span style={{ fontSize: 15, fontWeight: 800, letterSpacing: 2 }}>
                              {trip.pickupPin || "----"}
                            </span>{" "}
                            · Paid via <strong>{trip.payment?.method || "UPI"}</strong>
                          </div>

                          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                            {isBoarded ? (
                              <button
                                type="button"
                                style={{
                                  padding: "6px 12px",
                                  borderRadius: 8,
                                  border: "none",
                                  background: "#0f766e",
                                  color: "#ffffff",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                                onClick={() => openCompletePrompt(trip)}
                              >
                                Mark Completed
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() => handleResolveNoShow(trip.id, "DRIVER")}
                                style={{
                                  padding: "6px 11px",
                                  borderRadius: 8,
                                  border: "1px solid #fecdd3",
                                  background: "#fff1f2",
                                  color: "#9f1239",
                                  fontSize: 12,
                                  fontWeight: 700,
                                  cursor: "pointer",
                                }}
                              >
                                Driver No-Show (100% Refund)
                              </button>
                            )}
                          </div>
                        </div>
                      )}

                      <div style={{ fontSize: 13, fontWeight: 600, color: "#0f766e", marginTop: 6 }}>
                        Boarding: {trip.boardingPoint || trip.origin} → Dropping: {trip.droppingPoint || trip.destination}
                        {Array.isArray(trip.seatNumbers) && trip.seatNumbers.length > 0 && (
                          <span style={{ color: "#1e293b", marginLeft: 8 }}>
                            · Seats: {trip.seatNumbers.join(", ")}
                          </span>
                        )}
                      </div>

                      <div style={{ fontSize: 12, color: THEME.textMuted, marginTop: 4 }}>
                        <strong>{vehicleName}</strong>
                        {trip.departureDate ? ` · ${trip.departureDate}` : ""} · {trip.departureTime} ·{" "}
                        {trip.seatsRequested || 1} seat(s)
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          flexWrap: "wrap",
                          marginTop: 6,
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "#f8fafc",
                          border: "1px solid #e2e8f0",
                          fontSize: 12,
                          color: "#334155",
                        }}
                      >
                        <span><strong>Seats:</strong> {seatSummary}</span>
                        <span>· <strong>{modeMeta.label}:</strong> Rs {trip.totalAmountInr || trip.amountInr}</span>
                        <span>· <strong>Departure:</strong> {trip.departureTime}</span>
                      </div>

                      {!isCancelled && (
                        <>
                          <VerificationStatusBadges ride={trip} />
                          <TripShareBar
                            ride={{ ...trip, carName: vehicleName }}
                            statusLabel={isBoarded ? "Boarded" : "Confirmed"}
                            emergencyContact={
                              trip.emergencyContact ||
                              (trip.emergencyContactName && trip.emergencyContactPhone
                                ? `${trip.emergencyContactName} (${trip.emergencyContactPhone})`
                                : trip.emergencyContactPhone ||
                                  activeSession?.emergencyContact ||
                                  "")
                            }
                            onEditEmergencyContact={() => openEmergencyContactModal()}
                          />
                        </>
                      )}

                      <p style={{ margin: "8px 0 0", fontSize: 14, color: "#374151" }}>
                        {vehicleName} · {trip.departureTime} · {trip.seatsRequested} seat(s) · Rs{" "}
                        {trip.amountInr} · Luggage: {LUGGAGE_TEXT[trip.luggageSpace] || "Enough space"}
                      </p>
                    </article>
                  );
                })
              )}
            </section>
          )}

          {/* PAST TRIPS (Passenger only) */}
          {!isDriverSession && activeTab === "past" && (
            <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <h3 style={{ margin: 0, color: "#0f172a" }}>Past Trips</h3>
              {pastTrips.length === 0 ? (
                <div style={{ ...cardStyle, textAlign: "center", padding: 24 }}>
                  <div style={{ fontWeight: 700, fontSize: 15, marginBottom: 4 }}>
                    No past trips yet
                  </div>
                  <div style={{ fontSize: 13, color: "#475569" }}>
                    Trips you board—or rides you cancel—will appear here.
                  </div>
                </div>
              ) : (
                pastTrips.map((trip) => {
                  const status = String(trip.status || "").toUpperCase();
                  const isCancelled =
                    status === "CANCELLED" ||
                    status === "CANCELED" ||
                    Boolean(trip.cancelledAt);
                  const modeMeta =
                    trip.rideMode === "PER_SEAT_TICKET"
                      ? MODE_STYLES.PER_SEAT_TICKET
                      : MODE_STYLES.FUEL_TOLL_SPLIT;
                  const routeLabel =
                    trip.boardingPoint && trip.droppingPoint
                      ? `${trip.boardingPoint} → ${trip.droppingPoint}`
                      : trip.origin && trip.destination
                        ? `${trip.origin} → ${trip.destination}`
                        : trip.route;
                  const seatSummary =
                    Array.isArray(trip.seatNumbers) && trip.seatNumbers.length > 0
                      ? `Seats ${trip.seatNumbers.join(", ")}`
                      : `${trip.seatsRequested || 1} seat(s)`;

                  const settlementBadge = getPastSettlementBadge(trip);

                  return (
                    <article key={trip.id} style={cardStyle}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                          <strong>{routeLabel}</strong>
                          <TripStatusPill status={trip.status} />
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              padding: "2px 8px",
                              borderRadius: 999,
                              background: modeMeta.badgeBg,
                              color: modeMeta.badgeColor,
                              border: `1px solid ${modeMeta.badgeBorder}`,
                            }}
                          >
                            {modeMeta.label}
                          </span>
                        </div>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            padding: "3px 10px",
                            borderRadius: 999,
                            background: settlementBadge.bg,
                            color: settlementBadge.color,
                            border: `1px solid ${settlementBadge.border}`,
                          }}
                        >
                          {settlementBadge.text}
                        </span>
                      </div>

                      <div
                        style={{
                          display: "flex",
                          gap: 10,
                          flexWrap: "wrap",
                          marginTop: 8,
                          padding: "8px 10px",
                          borderRadius: 8,
                          background: "#f8fafc",
                          border: "1px solid #e2e8f0",
                          fontSize: 12,
                          color: "#334155",
                        }}
                      >
                        <span><strong>Boarding → Dropping:</strong> {routeLabel}</span>
                        <span>· <strong>Seat(s):</strong> {seatSummary}</span>
                        <span>· <strong>{modeMeta.label}:</strong> Rs {trip.totalAmountInr || trip.amountInr}</span>
                        <span>· <strong>Departure:</strong> {trip.departureTime || "Completed"}</span>
                      </div>

                      <div style={{ fontSize: 13, color: "#475569", marginTop: 6 }}>
                        {status === "DRIVER_NO_SHOW"
                          ? `Driver did not arrive within the pickup grace window. Automatic 100% refund (₹${trip.payment?.refundAmount ?? trip.totalAmountInr ?? trip.amountInr ?? 0}) issued via ${trip.payment?.method || "UPI"}.`
                          : status === "PASSENGER_NO_SHOW"
                            ? "Passenger missed pickup past the 15-min grace window. Payment forfeited (No Refund) to compensate the driver."
                            : isCancelled
                              ? "You cancelled this ride before boarding."
                              : `${resolveVehicleName(trip)} · Luggage: ${LUGGAGE_TEXT[trip.luggageSpace] || "Enough space"}`}
                      </div>

                      {!isCancelled && trip.rating && (
                        <p style={{ margin: "6px 0 0", fontSize: 13, color: "#15803d" }}>
                          Rating: <strong>{"★".repeat(Number(trip.rating))}</strong>
                          {trip.completionNote ? ` — "${trip.completionNote}"` : ""}
                        </p>
                      )}
                      {!isCancelled && !trip.rating && trip.completionNote && (
                        <p style={{ margin: "4px 0 0", fontSize: 13, color: "#4b5563" }}>
                          Note: {trip.completionNote}
                        </p>
                      )}
                    </article>
                  );
                })
              )}
            </section>
          )}

          {/* ACCOUNT TAB: Role-locked details & warnings */}
          {activeTab === "account" && (
            <section style={cardStyle}>
              <h3 style={{ marginTop: 0, color: THEME.textPrimary }}>Account</h3>

              {isDriverSession ? (
                <>
                  <div
                    style={{
                      padding: "10px 14px",
                      borderRadius: 8,
                      background: "#fffbeb",
                      border: "1px solid #fde68a",
                      color: "#92400e",
                      fontSize: 14,
                      marginBottom: 14,
                      fontWeight: 500,
                    }}
                  >
                    You are currently logged in as a Driver. Log out first if you want to log in as a Passenger.
                  </div>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Role:</strong> Driver Mode (Verified Account)
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Name:</strong> {activeSession.name}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Phone:</strong> {activeSession.phone}
                  </p>
                  <p style={{ margin: "6px 0 16px" }}>
                    <strong>Vehicle:</strong> {activeSession.vehicleLabel || "Private Vehicle"}
                  </p>
                  <button style={secondaryBtn} onClick={handleLogout}>
                    Log Out of Driver Session
                  </button>
                </>
              ) : (
                <>
                  <div
                    style={{
                      padding: "10px 14px",
                      borderRadius: 8,
                      background: "#f3f4f6",
                      border: "1px solid #e5e7eb",
                      color: "#4b5563",
                      fontSize: 14,
                      marginBottom: 14,
                    }}
                  >
                    You are currently in Passenger mode. Log out first if you want to log in as a Driver.
                  </div>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Status:</strong>{" "}
                    {activeSession?.role === "passenger" ? "Signed in as Passenger" : "Guest (Skip for now)"}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Name:</strong> {activeSession?.name || "Not added yet"}
                  </p>
                  <p style={{ margin: "6px 0" }}>
                    <strong>Phone:</strong> {activeSession?.phone || "Not added yet"}
                  </p>
                  <p style={{ margin: "6px 0 16px" }}>
                    <strong>Emergency Contact:</strong>{" "}
                    {activeSession?.emergencyContact || "Not added yet"}
                  </p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    {activeSession?.role === "passenger" ? (
                      <>
                        <button
                          style={primaryBtn}
                          onClick={() => openEmergencyContactModal()}
                        >
                          Edit Profile &amp; Emergency Contact
                        </button>
                        <button style={secondaryBtn} onClick={handleLogout}>
                          Log Out
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          style={primaryBtn}
                          onClick={() => {
                            setPendingRideForBooking(null);
                            setAuthError("");
                            resetPassengerOtpState();
                            setEntryStep("PASSENGER_AUTH");
                          }}
                        >
                          Sign In
                        </button>
                        <button style={secondaryBtn} onClick={handleLogout}>
                          Back to Start
                        </button>
                      </>
                    )}
                  </div>
                </>
              )}
            </section>
          )}

          {/* ETC. TAB */}
          {activeTab === "etc" && (
            <section style={cardStyle}>
              <h3 style={{ marginTop: 0, color: THEME.textPrimary }}>Etc. — Safety, Policy &amp; Information</h3>
              <p style={{ margin: "6px 0", fontSize: 14, color: "#374151" }}>
                <strong>Emergency Contact on File:</strong>{" "}
                {activeSession?.emergencyContact || "Add one in Account or when booking a seat"}
              </p>
              <p style={{ margin: "6px 0", fontSize: 14, color: "#374151" }}>
                <strong>Advance Payment Policy:</strong> No 25% advance hold in v1—settle fuel/toll splits or
                per-seat tickets transparently per trip.
              </p>
              <p style={{ margin: "6px 0", fontSize: 14, color: "#374151" }}>
                <strong>Role Isolation Policy:</strong> Driver and Passenger sessions are kept strictly
                segregated. Log out before switching roles.
              </p>
            </section>
          )}
        </>
      )}

      {/* Completion Modal */}
      {completingTrip && (
        <div
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(17, 24, 39, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
            zIndex: 50,
          }}
        >
          <div style={{ ...cardStyle, maxWidth: 400, width: "100%" }}>
            <h3 style={{ marginTop: 0, color: THEME.textPrimary }}>Complete Trip · {completingTrip.route}</h3>
            <form onSubmit={submitCompleteTrip} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <label style={{ fontSize: 13, fontWeight: 600 }}>
                Rating (1–5)
                <select
                  value={ratingInput}
                  onChange={(e) => setRatingInput(e.target.value)}
                  style={{ ...inputStyle, width: "100%", marginTop: 4 }}
                >
                  <option value="5">5 — Smooth trip</option>
                  <option value="4">4 — Good trip</option>
                  <option value="3">3 — Okay</option>
                  <option value="2">2 — Below expectations</option>
                  <option value="1">1 — Poor</option>
                </select>
              </label>

              <input
                placeholder="Optional note (e.g. smooth highway drive, plenty of boot room)"
                value={noteInput}
                onChange={(e) => setNoteInput(e.target.value)}
                style={inputStyle}
              />

              <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, marginTop: 4 }}>
                <button type="button" style={secondaryBtn} onClick={() => setCompletingTrip(null)}>
                  Cancel
                </button>
                <button type="submit" style={primaryBtn}>
                  Save to Past Trips
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {renderSeatPickerModal()}
      {renderLoginModal()}
      </main>
    </div>
  );
}
