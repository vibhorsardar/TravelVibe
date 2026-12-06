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

const VEHICLE_VISUAL = {
  "Fuel + Toll Split": {
    bg: "#eef6ff",
    border: "#bfdbfe",
    badgeBg: "#dbeafe",
    badgeText: "#1d4ed8",
    label: "Fuel + Toll Split",
  },
  "Per-Seat Ticket": {
    bg: "#f0fdf4",
    border: "#bbf7d0",
    badgeBg: "#dcfce7",
    badgeText: "#15803d",
    label: "Per-Seat Ticket",
  },
};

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
    const didBoard =
      Boolean(trip.boarded) ||
      status === "BOARDED" ||
      status === "COMPLETED";

    // Show cancelled rides (marked as cancelled) or rides that were actually boarded/completed
    return isCancelled || didBoard;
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
        {(ride.carCompany || ride.carModel) && (
          <div>
            <strong>Vehicle:</strong> {[ride.carCompany, ride.carModel].filter(Boolean).join(" ")} ({ride.vehicleLabel || ride.vehicleType})
          </div>
        )}
        <div><strong>Mode &amp; Share/Fare:</strong> {modeLabel} · ₹{fare}/seat</div>
        <div><strong>Open Seats:</strong> {openSeats} · <strong>Luggage:</strong> {luggageLabel}</div>
      </div>

      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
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

export default function App() {
  // Explicit Active Session & Role Lock (persisted across page refresh until Logout)
  const [activeSession, setActiveSession] = useState(() =>
    readStoredJson("travelvibe_session", null)
  ); // { sessionId, role: 'passenger' | 'driver', name, phone, emergencyContact, vehicleLabel }
  const [guestPassengerBrowsing, setGuestPassengerBrowsing] = useState(false);
  const [loginModalRole, setLoginModalRole] = useState(null); // 'passenger' | 'driver' | null
  const [pendingRideForBooking, setPendingRideForBooking] = useState(null);

  // Login Form State
  const [loginForm, setLoginForm] = useState({
    name: "",
    phone: "",
    emergencyContact: "",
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
  const [shareStatus, setShareStatus] = useState("");
  const [seatPickerRide, setSeatPickerRide] = useState(null);
  const [selectedSeats, setSelectedSeats] = useState([]);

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

  function enterPassengerMode(asGuest = true) {
    setGuestPassengerBrowsing(asGuest);
    setActiveTab("feed");
    setPassengerRouteConfirmed(false);
  }

  function handleOpenRoutePrompt() {
    setActiveTab("feed");
    setPassengerRouteConfirmed(false);
  }

  async function handleLogout() {
    try {
      await fetch(`${API_BASE}/api/auth/logout`, { method: "POST" });
    } catch {
      // Proceed with local session clear even if offline
    }
    setActiveSession(null);
    setGuestPassengerBrowsing(false);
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

  async function handleAuthSubmit(e) {
    e.preventDefault();
    setAuthError("");

    const name = loginForm.name.trim();
    const phone = loginForm.phone.trim();
    const emergencyContact = loginForm.emergencyContact.trim();
    const vehicle = loginForm.vehicleLabel.trim();

    if (!name || !phone) {
      setAuthError("Name and phone number are required.");
      return;
    }

    if (loginModalRole === "passenger" && !emergencyContact) {
      setAuthError("Emergency contact is required for passenger login.");
      return;
    }

    try {
      const res = await fetch(`${API_BASE}/api/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          role: loginModalRole,
          name,
          phone,
          emergencyContact: loginModalRole === "passenger" ? emergencyContact : "",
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
      setGuestPassengerBrowsing(false);

      if (prevRole === "driver") {
        setActiveTab("feed");
        setBanner({
          type: "success",
          text: `Welcome Driver ${newSession.name}! You are in Driver mode.`,
        });
      } else if (prevRole === "passenger") {
        if (rideToBook) {
          await submitSeatRequest(rideToBook, newSession, rideToBook.chosenSeats || []);
        } else {
          setBanner({
            type: "success",
            text: `Signed in as Passenger: ${newSession.name}. Emergency contact set: ${newSession.emergencyContact}.`,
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

    try {
      const res = await fetch(`${API_BASE}/api/rides/${ride.id}/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          seatsRequested: chosenSeats.length || 1,
          seatNumbers: chosenSeats,
          passengerName: sessionToUse.name.trim(),
          passengerPhone: sessionToUse.phone.trim(),
          emergencyContact: sessionToUse.emergencyContact.trim(),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setBanner({ type: "error", text: data.error || "Could not complete seat request." });
        return;
      }

      setRides((prev) =>
        prev.map((item) =>
          item.id === ride.id
            ? { ...item, seatsLeft: data.seatsLeft, seatMap: data.seatMap || item.seatMap }
            : item
        )
      );

      loadMyTrips();

      const seatInfo = chosenSeats.length > 0 ? ` (Seats: ${chosenSeats.join(", ")})` : "";
      setBanner({
        type: "success",
        text:
          data.booking.status === "APPROVED"
            ? `Confirmed! Seat locked on ${ride.origin} -> ${ride.destination}${seatInfo} (Rs ${data.booking.totalAmountInr || ride.amountInr}). Emergency contact saved: ${sessionToUse.emergencyContact}.`
            : `Seat request submitted (${data.booking.status}) for ${ride.origin} -> ${ride.destination}.`,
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

  function handleRequestSeatClick(ride) {
    if (activeSession?.role === "driver") {
      setBanner({
        type: "error",
        text: "You are currently logged in as a Driver. Drivers cannot book passenger seats. Log out first to switch to a Passenger account.",
      });
      return;
    }

    if (ride.rideMode === "PER_SEAT_TICKET" && Array.isArray(ride.seatMap)) {
      setSelectedSeats([]);
      setSeatPickerRide(ride);
      return;
    }

    if (activeSession?.role === "passenger") {
      submitSeatRequest(ride, activeSession, []);
    } else {
      setPendingRideForBooking({ ...ride, chosenSeats: [] });
      setAuthError("");
      setLoginModalRole("passenger");
    }
  }

  function handleConfirmSeatSelection() {
    if (!seatPickerRide || selectedSeats.length === 0) return;
    const rideWithSeats = { ...seatPickerRide, chosenSeats: selectedSeats };
    setSeatPickerRide(null);

    if (activeSession?.role === "passenger") {
      submitSeatRequest(rideWithSeats, activeSession, selectedSeats);
    } else {
      setPendingRideForBooking(rideWithSeats);
      setAuthError("");
      setLoginModalRole("passenger");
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

  async function handleShareTrip(trip) {
    const summaryText = [
      `TravelVibe Trip: ${trip.route} (${trip.status})`,
      `Vehicle: ${trip.vehicleLabel} · Departure: ${trip.departureTime} · Seats: ${trip.seatsRequested}`,
      `Rider: ${activeSession?.name || "Traveler"} (${activeSession?.phone || "No phone"})`,
      `Emergency Contact: ${activeSession?.emergencyContact || "Not set"}`,
    ].join("\n");

    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(summaryText);
        setShareStatus(`Copied trip & emergency contact details for ${trip.route}.`);
      } else {
        setShareStatus(summaryText);
      }
    } catch {
      setShareStatus(summaryText);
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
          vehicleType: vehicleType.trim(),
          vehicleLabel: vehicleType.trim(),
          rideMode,
          amountInr: Number(amountInr),
          seatsAvailable: Number(seatsAvailable),
          seatsLeft: Number(seatsAvailable),
          totalSeats: Number(seatsAvailable),
          genderPreference,
          luggageSpace,
          driverName: activeSession.name.trim() || "Verified Driver",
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

  const pageStyle = {
    maxWidth: 720,
    margin: "2rem auto",
    padding: "0 16px",
    fontFamily: "system-ui, -apple-system, sans-serif",
    color: "#111827",
  };

  const cardStyle = {
    border: "1px solid #e5e7eb",
    borderRadius: 12,
    padding: 16,
    background: "#ffffff",
    boxShadow: "0 1px 3px rgba(0,0,0,0.05)",
  };

  const primaryBtn = {
    background: "#111827",
    color: "#ffffff",
    border: "none",
    borderRadius: 8,
    padding: "9px 14px",
    cursor: "pointer",
    fontWeight: 600,
  };

  const secondaryBtn = {
    background: "#f3f4f6",
    color: "#111827",
    border: "1px solid #d1d5db",
    borderRadius: 8,
    padding: "8px 12px",
    cursor: "pointer",
    fontWeight: 500,
  };

  const inputStyle = {
    padding: "9px 11px",
    borderRadius: 8,
    border: "1px solid #d1d5db",
    fontSize: 14,
    color: "#0f172a",
    background: "#ffffff",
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
          <h3 style={{ marginTop: 0 }}>
            {isDriver ? "Driver Sign-In" : "Passenger Sign-In & Emergency Contact"}
          </h3>
          <p style={{ fontSize: 14, color: "#4b5563", marginTop: 4 }}>
            {isDriver
              ? "Sign in with your driver details to post and manage rides."
              : pendingRideForBooking
              ? `Enter your details and emergency contact to complete your booking on ${pendingRideForBooking.origin} -> ${pendingRideForBooking.destination}.`
              : "Sign in with your details and emergency contact to request and book rides."}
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
              <input
                required
                placeholder="Emergency contact (Name & Phone)"
                value={loginForm.emergencyContact}
                onChange={(e) => setLoginForm({ ...loginForm, emergencyContact: e.target.value })}
                style={inputStyle}
              />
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
                {isDriver ? "Sign In as Driver" : pendingRideForBooking ? "Save & Book Seat" : "Sign In"}
              </button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  function renderSeatPickerModal() {
    if (!seatPickerRide || !Array.isArray(seatPickerRide.seatMap)) return null;

    const allSeats = seatPickerRide.seatMap.flatMap((row) => row.seats);
    const totalSelectedPrice = selectedSeats.reduce((sum, code) => {
      const seat = allSeats.find((s) => s.code === code);
      return sum + Number(seat?.price || seatPickerRide.amountInr);
    }, 0);

    function toggleSeat(seat) {
      if (seat.status === "SOLD") return;
      setSelectedSeats((prev) =>
        prev.includes(seat.code) ? prev.filter((c) => c !== seat.code) : [...prev, seat.code]
      );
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
            background: "#fff",
            borderRadius: 16,
            padding: 18,
            maxWidth: 460,
            width: "100%",
            maxHeight: "92vh",
            overflowY: "auto",
            boxShadow: "0 12px 30px rgba(0,0,0,0.18)",
          }}
        >
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <div>
              <strong style={{ fontSize: 16 }}>
                {seatPickerRide.origin} -&gt; {seatPickerRide.destination}
              </strong>
              <div style={{ fontSize: 12, color: "#6b7280" }}>
                {seatPickerRide.vehicleLabel} · All seats shown
              </div>
            </div>
            <button style={secondaryBtn} onClick={() => setSeatPickerRide(null)}>
              Close
            </button>
          </div>

          {/* Legend */}
          <div style={{ display: "flex", gap: 12, fontSize: 11, color: "#4b5563", marginBottom: 12, flexWrap: "wrap" }}>
            <span><strong style={{ color: "#16a34a" }}>■</strong> Available</span>
            <span><strong style={{ color: "#ec4899" }}>■</strong> Female</span>
            <span><strong style={{ color: "#2563eb" }}>■</strong> Selected</span>
            <span><strong style={{ color: "#94a3b8" }}>■</strong> Sold</span>
          </div>

          {/* Full Vehicle Cabin */}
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
            {/* Front Cabin: Door Opening on Left + Driver Steering on Right */}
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

            {/* All Passenger Seat Rows */}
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

                  {/* Center Aisle + Door / Roof Exit Marker */}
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

          {/* Footer Confirm Bar */}
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 14, gap: 8 }}>
            <div style={{ fontSize: 13 }}>
              {selectedSeats.length > 0 ? (
                <>
                  <strong>Seats: {selectedSeats.join(", ")}</strong>
                  <div style={{ color: "#15803d", fontWeight: 700 }}>Total: ₹{totalSelectedPrice}</div>
                </>
              ) : (
                <span style={{ color: "#6b7280" }}>Tap available seats to select</span>
              )}
            </div>
            <button
              style={primaryBtn}
              disabled={selectedSeats.length === 0}
              onClick={handleConfirmSeatSelection}
            >
              Book Seat{selectedSeats.length > 1 ? "s" : ""}
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ENTRY SCREEN: Split choice between Passenger and Driver
  if (!activeSession && !guestPassengerBrowsing) {
    return (
      <main style={pageStyle}>
        <div style={{ ...cardStyle, padding: 28, textAlign: "center" }}>
          <h1 style={{ marginTop: 0, fontSize: 32 }}>TravelVibe</h1>
          <p style={{ color: "#4b5563", lineHeight: 1.6, maxWidth: 500, margin: "0 auto 24px" }}>
            Intercity &amp; festival shared travel across India. Compare transparent fuel &amp; toll
            splits with licensed per-seat tickets under strict role security.
          </p>
          <div style={{ display: "flex", gap: 14, justifyContent: "center", flexWrap: "wrap" }}>
            <button
              style={{ ...primaryBtn, padding: "12px 22px", fontSize: 15 }}
              onClick={() => enterPassengerMode(true)}
            >
              Continue as Passenger
            </button>
            <button
              style={{ ...secondaryBtn, padding: "12px 22px", fontSize: 15 }}
              onClick={() => {
                setAuthError("");
                setLoginModalRole("driver");
              }}
            >
              Continue as Driver
            </button>
          </div>
        </div>
        {renderLoginModal()}
      </main>
    );
  }

  // Active view: either Driver (activeSession.role === 'driver') OR Passenger (activeSession.role === 'passenger' or guestPassengerBrowsing)
  const isDriverSession = activeSession?.role === "driver";
  const upcomingFeedRides = (rides || []).filter((ride) => isUpcomingRide(ride, nowMs));
  const filteredRides = upcomingFeedRides.filter((ride) => {
    const fromQuery = origin.trim().toLowerCase();
    const toQuery = destination.trim().toLowerCase();
    const rideOrigin = String(ride.origin || "").toLowerCase();
    const rideDestination = String(ride.destination || "").toLowerCase();
    const stops = Array.isArray(ride.stops) ? ride.stops : [];

    const matchesOrigin =
      !fromQuery ||
      rideOrigin.includes(fromQuery) ||
      stops.some((s) => String(s).toLowerCase().includes(fromQuery));
    const matchesDestination =
      !toQuery ||
      rideDestination.includes(toQuery) ||
      stops.some((s) => String(s).toLowerCase().includes(toQuery));

    return matchesOrigin && matchesDestination;
  });
  const totalHiddenExpiredCount =
    backendHiddenExpiredCount + (rides.length - upcomingFeedRides.length);

  return (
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
          <h2 style={{ margin: 0 }}>
            TravelVibe · {isDriverSession ? "Driver Mode" : "Find a Ride"}
          </h2>
          <small style={{ color: "#6b7280" }}>
            {isDriverSession
              ? `Logged in as Driver: ${activeSession.name} (${activeSession.phone})`
              : activeSession?.role === "passenger"
              ? `Logged in as Passenger: ${activeSession.name} · Emergency contact set`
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
                  setAuthError("");
                  setLoginModalRole("passenger");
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
          style={activeTab === "feed" ? primaryBtn : secondaryBtn}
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
          style={activeTab === "account" ? primaryBtn : secondaryBtn}
          onClick={() => {
            setActiveTab("account");
            setPublishedRide(null);
          }}
        >
          Account
        </button>
        <button
          style={activeTab === "etc" ? primaryBtn : secondaryBtn}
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
              onChange={(e) => setGenderPreference(e.target.value)}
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

          <button type="submit" disabled={publishing} style={{ ...primaryBtn, marginTop: 4 }}>
            {publishing ? "Publishing..." : "Publish Ride"}
          </button>
        </form>
        )
      )}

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
              <div style={{ fontWeight: 700, fontSize: 16, marginBottom: 6 }}>
                Currently unavailable there
              </div>
              <div style={{ fontSize: 13, color: "#475569", marginBottom: 12 }}>
                No upcoming drivers or rides match {origin || "your source"} to{" "}
                {destination || "your destination"} right now.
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
                  Reset Route Search
                </button>
              )}
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
              {filteredRides.map((ride) => {
                const modeKey =
                  ride.rideMode === "PER_SEAT_TICKET"
                    ? "Per-Seat Ticket"
                    : "Fuel + Toll Split";
                const visual = VEHICLE_VISUAL[modeKey];

                return (
                  <article key={ride.id} style={cardStyle}>
                    <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                      <div
                        style={{
                          width: 96,
                          height: 72,
                          borderRadius: 8,
                          background: visual.bg,
                          border: `1px solid ${visual.border}`,
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "center",
                          textAlign: "center",
                          padding: 6,
                          fontSize: 11,
                          fontWeight: 600,
                          color: "#374151",
                          flexShrink: 0,
                        }}
                      >
                        {ride.vehicleLabel}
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
                          <strong style={{ fontSize: 16 }}>
                            {ride.origin} -&gt; {ride.destination}
                          </strong>
                          <span
                            style={{
                              background: visual.badgeBg,
                              color: visual.badgeText,
                              padding: "3px 9px",
                              borderRadius: 999,
                              fontSize: 12,
                              fontWeight: 600,
                            }}
                          >
                            {visual.label}
                          </span>
                        </div>

                        <p style={{ margin: "6px 0 4px", fontSize: 14, color: "#374151" }}>
                          {(ride.carCompany || ride.carModel) && (
                            <>
                              <strong>{[ride.carCompany, ride.carModel].filter(Boolean).join(" ")}</strong> ·{" "}
                            </>
                          )}
                          {ride.departureTime} · <strong>{ride.seatsLeft} seats left</strong> ·
                          Luggage: {LUGGAGE_TEXT[ride.luggageSpace] || "Enough space"}
                        </p>

                        <p style={{ margin: 0, fontSize: 13, color: "#6b7280" }}>
                          Driver: {ride.driverName || "Verified Driver"} · Gender preference:{" "}
                          {ride.genderPreference === "ANYONE" ? "Anyone" : ride.genderPreference}
                          {ride.stops && ride.stops.length > 0
                            ? ` · Stops: ${ride.stops.join(", ")}`
                            : ""}
                        </p>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginTop: 12,
                        paddingTop: 10,
                        borderTop: "1px solid #f3f4f6",
                      }}
                    >
                      <div>
                        <strong style={{ fontSize: 17 }}>Rs {ride.amountInr}</strong>
                        <span style={{ fontSize: 13, color: "#6b7280" }}> / seat · No advance hold</span>
                      </div>
                      <button
                        style={primaryBtn}
                        disabled={ride.seatsLeft < 1 || bookingRideId === ride.id}
                        onClick={() => handleRequestSeatClick(ride)}
                      >
                        {ride.seatsLeft < 1
                          ? "Full"
                          : bookingRideId === ride.id
                          ? "Confirming..."
                          : "Book Seat"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {/* UPCOMING RIDES (Passenger only) */}
      {!isDriverSession && activeTab === "upcoming" && (
        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", flexWrap: "wrap", gap: 8 }}>
            <h3 style={{ margin: 0 }}>Upcoming Rides</h3>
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
              onClick={() => {
                setAuthError("");
                setLoginModalRole("passenger");
              }}
            >
              {activeSession?.emergencyContact ? "Update Contact" : "Add Emergency Contact"}
            </button>
          </div>

          {shareStatus && (
            <div
              style={{
                padding: "10px 12px",
                borderRadius: 8,
                background: "#eef6ff",
                border: "1px solid #bfdbfe",
                fontSize: 13,
                color: "#1e3a8a",
                whiteSpace: "pre-line",
              }}
            >
              {shareStatus}
            </div>
          )}

          {upcomingRides.length === 0 ? (
            <div style={cardStyle}>
              <p style={{ margin: 0, color: "#4b5563" }}>
                No upcoming rides yet. Tap Book Seat on Find Rides to see it here.
              </p>
            </div>
          ) : (
            upcomingRides.map((trip) => {
              const isCancelled = trip.status === "CANCELLED";
              const isApproved = trip.status === "APPROVED";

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
                    <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <strong>{trip.route}</strong>
                      <span
                        style={{
                          padding: "2px 8px",
                          borderRadius: 999,
                          fontSize: 12,
                          fontWeight: 600,
                          background: isCancelled ? "#f3f4f6" : isApproved ? "#dcfce7" : "#fef3c7",
                          color: isCancelled ? "#4b5563" : isApproved ? "#15803d" : "#92400e",
                        }}
                      >
                        {isApproved ? "CONFIRMED" : trip.status}
                      </span>
                    </div>

                    <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      <button style={secondaryBtn} onClick={() => handleShareTrip(trip)}>
                        Copy Trip &amp; SOS Info
                      </button>
                      {!isCancelled && (
                        <>
                          <button style={primaryBtn} onClick={() => openCompletePrompt(trip)}>
                            Mark Completed
                          </button>
                          <button style={secondaryBtn} onClick={() => handleCancelBooking(trip)}>
                            Cancel Seat
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <p style={{ margin: "8px 0 0", fontSize: 14, color: "#374151" }}>
                    {trip.vehicleLabel} · {trip.departureTime} · {trip.seatsRequested} seat(s) · Rs{" "}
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
              const routeLabel =
                trip.origin && trip.destination
                  ? `${trip.origin} → ${trip.destination}`
                  : trip.route;

              return (
                <article key={trip.id} style={cardStyle}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <strong>{routeLabel}</strong>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        padding: "3px 8px",
                        borderRadius: 999,
                        background: isCancelled ? "#fef2f2" : "#f0fdf4",
                        color: isCancelled ? "#b91c1c" : "#15803d",
                      }}
                    >
                      {isCancelled ? "You cancelled this ride" : "Completed"}
                    </span>
                  </div>

                  <div style={{ fontSize: 13, color: "#475569", marginTop: 6 }}>
                    {isCancelled
                      ? `You cancelled this ride before boarding. · ${trip.vehicleLabel || "Shared Vehicle"} · ${trip.seatsRequested} seat(s)`
                      : `Departure: ${trip.departureTime || "Completed"} · ${trip.vehicleLabel} · ${trip.seatsRequested} seat(s) · Rs ${trip.totalAmountInr || trip.amountInr} · Luggage: ${LUGGAGE_TEXT[trip.luggageSpace] || "Enough space"}`}
                  </div>

                  {!isCancelled && trip.rating && (
                    <p style={{ margin: "6px 0 0", fontSize: 13, fontWeight: 600, color: "#15803d" }}>
                      Rating: {trip.rating} / 5
                    </p>
                  )}
                  {!isCancelled && trip.completionNote && (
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
          <h3 style={{ marginTop: 0 }}>Account</h3>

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
                      onClick={() => {
                        setAuthError("");
                        setLoginModalRole("passenger");
                      }}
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
                        setAuthError("");
                        setLoginModalRole("passenger");
                      }}
                    >
                      Sign In &amp; Add Emergency Contact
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
          <h3 style={{ marginTop: 0 }}>Etc. — Safety, Policy &amp; Information</h3>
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
            <h3 style={{ marginTop: 0 }}>Complete Trip · {completingTrip.route}</h3>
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
  );
}
