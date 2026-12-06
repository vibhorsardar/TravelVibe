const express = require("express");
const cors = require("cors");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(cors());
app.use(express.json());

const DB_PATH = path.join(__dirname, "data", "db.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "travelvibe-admin-2026";

function buildFutureSeedRides(now = Date.now()) {
  const plusHours = (hours) => new Date(now + hours * 60 * 60 * 1000).toISOString();
  const formatLabel = (iso) =>
    new Date(iso).toLocaleString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });

  const dep1 = plusHours(3);
  const dep2 = plusHours(8);
  const dep3 = plusHours(26);
  const seatMap2 = buildDefaultSeatMap(850, 12);

  return [
    {
      id: "seed-ride-1",
      origin: "Mumbai",
      destination: "Pune",
      stops: ["Navi Mumbai", "Lonavala"],
      departureTime: formatLabel(dep1),
      departureAt: dep1,
      vehicleLabel: "Private Hatchback",
      rideMode: "FUEL_TOLL_SPLIT",
      amountInr: 420,
      seatsLeft: 2,
      genderPreference: "ANYONE",
      luggageSpace: "ENOUGH_SPACE",
      autoApprove: true,
      driverName: "Rohan K.",
      verified: true,
      status: "ACTIVE",
    },
    {
      id: "seed-ride-2",
      origin: "Bengaluru",
      destination: "Hyderabad",
      stops: ["Anantapur", "Kurnool"],
      departureTime: formatLabel(dep2),
      departureAt: dep2,
      vehicleLabel: "Commercial Traveller",
      rideMode: "PER_SEAT_TICKET",
      amountInr: 850,
      seatsLeft: seatMap2.flatMap((row) => row.seats).filter((s) => s.status !== "SOLD").length,
      seatMap: seatMap2,
      genderPreference: "ANYONE",
      luggageSpace: "LOTS_OF_SPACE",
      autoApprove: true,
      driverName: "Suresh V.",
      verified: true,
      status: "ACTIVE",
    },
    {
      id: "seed-ride-3",
      origin: "New Delhi",
      destination: "Jaipur",
      stops: ["Gurugram", "Neemrana"],
      departureTime: formatLabel(dep3),
      departureAt: dep3,
      vehicleLabel: "Private Sedan",
      rideMode: "FUEL_TOLL_SPLIT",
      amountInr: 500,
      seatsLeft: 1,
      genderPreference: "ANYONE",
      luggageSpace: "LOW_SPACE",
      autoApprove: true,
      driverName: "Amit S.",
      verified: true,
      status: "ACTIVE",
    },
  ];
}

function isRideUpcoming(ride, now = Date.now()) {
  if (!ride?.departureAt) return false;
  const depMs = new Date(ride.departureAt).getTime();
  if (Number.isNaN(depMs)) return false;
  return depMs > now;
}

function buildDefaultSeatMap(basePrice = 650, totalSeats = 12, layoutPreset = "TEMPO_12", includeSampleSold = true) {
  const rows = [];
  const cols = ["A", "B", "C", "D"];
  const effectiveSeats =
    layoutPreset === "MINIBUS_20"
      ? 20
      : layoutPreset === "TEMPO_12"
      ? 12
      : Math.max(1, Number(totalSeats || 12));
  const rowCount = Math.max(1, Math.ceil(effectiveSeats / 4));

  for (let r = 1; r <= rowCount; r++) {
    const seats = cols
      .map((col, idx) => {
        const seatIndex = (r - 1) * 4 + idx;
        if (seatIndex >= effectiveSeats) return null;

        const code = `${r}${col}`;
        const price =
          r === 1
            ? Number(basePrice) + 100
            : r === rowCount && rowCount > 1
            ? Math.max(250, Number(basePrice) - 100)
            : Number(basePrice);

        let status = "AVAILABLE";
        let occupantGender = null;

        if (includeSampleSold) {
          if (r === 2 && idx === 0) {
            status = "SOLD";
            occupantGender = "M";
          } else if (r === 2 && idx === 1) {
            status = "SOLD";
            occupantGender = "F";
          } else if (r === 3 && idx === 2) {
            status = "FEMALE_ONLY";
          }
        }

        return { code, price, status, occupantGender };
      })
      .filter(Boolean);

    rows.push({
      rowNumber: r,
      hasFrontDoor: r === 1,
      doorLabel: r === 1 ? "Door" : r === 2 ? "Roof Exit" : "",
      seats,
    });
  }
  return rows;
}

function readDb() {
  if (!fs.existsSync(path.dirname(DB_PATH))) {
    fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  }
  if (!fs.existsSync(DB_PATH)) {
    const initialDb = {
      rides: buildFutureSeedRides(),
      requests: [],
      users: [],
      sessions: [],
    };
    fs.writeFileSync(DB_PATH, JSON.stringify(initialDb, null, 2));
    return initialDb;
  }
  const parsed = JSON.parse(fs.readFileSync(DB_PATH, "utf8"));
  let changed = false;
  parsed.rides.forEach((ride) => {
    if (ride.rideMode === "PER_SEAT_TICKET" && (!Array.isArray(ride.seatMap) || !ride.seatMap[0]?.doorLabel)) {
      ride.seatMap = buildDefaultSeatMap(ride.amountInr, Math.max(8, Number(ride.seatsLeft || 8) + 2));
      ride.seatsLeft = ride.seatMap
        .flatMap((row) => row.seats)
        .filter((s) => s.status !== "SOLD").length;
      changed = true;
    }
  });
  if (changed) writeDb(parsed);
  return parsed;
}

function writeDb(data) {
  fs.writeFileSync(DB_PATH, JSON.stringify(data, null, 2));
}

function requireAdmin(req, res, next) {
  if (req.header("x-admin-key") !== ADMIN_KEY) {
    return res.status(401).json({ error: "Unauthorized admin access" });
  }
  next();
}

app.get("/", (req, res) => {
  res.send("TravelVibe API is running.");
});

app.get("/api/health", (req, res) => {
  res.json({ ok: true, app: "TravelVibe" });
});

app.post("/api/auth/login", (req, res) => {
  const { role, name, phone, emergencyContact, vehicleLabel } = req.body || {};
  if (role !== "passenger" && role !== "driver") {
    return res.status(400).json({ error: "Role must be 'passenger' or 'driver'." });
  }
  if (!String(name || "").trim() || !String(phone || "").trim()) {
    return res.status(400).json({ error: "Name and phone number are required." });
  }
  if (role === "passenger" && !String(emergencyContact || "").trim()) {
    return res.status(400).json({ error: "Emergency contact is required for passenger login." });
  }

  const db = readDb();
  const session = {
    sessionId: `sess-${Date.now()}`,
    role,
    name: String(name).trim(),
    phone: String(phone).trim(),
    emergencyContact: role === "passenger" ? String(emergencyContact).trim() : "",
    vehicleLabel: role === "driver" ? String(vehicleLabel || "Private Vehicle").trim() : "",
    loggedInAt: new Date().toISOString(),
  };

  db.sessions = db.sessions || [];
  db.sessions.unshift(session);
  writeDb(db);

  res.status(201).json({ session });
});

app.post("/api/auth/logout", (req, res) => {
  res.json({ ok: true, message: "Logged out. Choose Passenger or Driver to log in again." });
});

// Pan-India route search with "Currently unavailable there" status
app.get("/api/rides", (req, res) => {
  const db = readDb();
  const now = Date.now();
  const origin = String(req.query.origin || "").trim().toLowerCase();
  const destination = String(req.query.destination || "").trim().toLowerCase();

  const activeRides = (db.rides || []).filter((ride) => isRideUpcoming(ride, now));

  const matchingRides = activeRides.filter((ride) => {
    const originOk =
      !origin ||
      ride.origin.toLowerCase().includes(origin) ||
      (ride.stops || []).some((s) => s.toLowerCase().includes(origin));
    const destOk =
      !destination ||
      ride.destination.toLowerCase().includes(destination) ||
      (ride.stops || []).some((s) => s.toLowerCase().includes(destination));
    return originOk && destOk;
  });

  res.json({
    rides: matchingRides,
    status: matchingRides.length === 0 ? "CURRENTLY_UNAVAILABLE" : "AVAILABLE",
    hiddenExpiredCount: (db.rides || []).length - activeRides.length,
  });
});

function parseFutureDeparture(body = {}) {
  let candidate = null;

  if (body.departureAt) {
    const d = new Date(body.departureAt);
    if (!Number.isNaN(d.getTime())) candidate = d;
  } else if (body.departureDate) {
    const timePart = body.departureTime || "08:00";
    const d = new Date(`${body.departureDate}T${timePart}`);
    if (!Number.isNaN(d.getTime())) candidate = d;
  }

  if (!candidate) {
    return { ok: false, error: "A valid departure date and time are required." };
  }

  if (candidate.getTime() <= Date.now()) {
    return { ok: false, error: "Departure date and time must be in the future." };
  }

  return { ok: true, iso: candidate.toISOString(), dateObj: candidate };
}

// Publish a new ride
app.post("/api/rides", (req, res) => {
  const db = readDb();
  const {
    origin,
    destination,
    stops = [],
    departureDate,
    departureTime,
    carCompany,
    carModel,
    vehicleLabel,
    vehicleType,
    rideMode = "FUEL_TOLL_SPLIT",
    amountInr,
    pricePerSeat,
    seatsLeft,
    seatsAvailable,
    genderPreference = "ANYONE",
    luggageSpace = "ENOUGH_SPACE",
    driverName = "Verified Driver",
  } = req.body || {};

  const resolvedVehicle = String(vehicleLabel || vehicleType || "").trim();
  const resolvedAmount = Number(amountInr ?? pricePerSeat);
  const resolvedSeats = Number(seatsLeft ?? seatsAvailable);

  if (!origin || !destination || !resolvedVehicle || !resolvedAmount || !resolvedSeats) {
    return res.status(400).json({ error: "All required ride fields must be filled." });
  }

  const departureCheck = parseFutureDeparture(req.body);
  if (!departureCheck.ok) {
    return res.status(400).json({ error: departureCheck.error });
  }
  const departureAt = departureCheck.iso;

  const formattedLabel =
    departureDate && departureTime
      ? `${departureDate} · ${departureTime}`
      : departureTime ||
        new Date(departureAt).toLocaleString("en-IN", {
          day: "2-digit",
          month: "short",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        });

  const newRide = {
    id: `ride-${Date.now()}`,
    origin: String(origin).trim(),
    destination: String(destination).trim(),
    stops: Array.isArray(stops) ? stops : [],
    departureDate: String(departureDate || departureAt.slice(0, 10)),
    departureTime: formattedLabel,
    departureAt,
    carCompany: carCompany ? String(carCompany).trim() : "",
    carModel: carModel ? String(carModel).trim() : "",
    vehicleType: resolvedVehicle,
    vehicleLabel: resolvedVehicle,
    rideMode: rideMode === "PER_SEAT_TICKET" ? "PER_SEAT_TICKET" : "FUEL_TOLL_SPLIT",
    amountInr: resolvedAmount,
    seatsAvailable: resolvedSeats,
    seatsLeft: resolvedSeats,
    totalSeats: Number(req.body.totalSeats || resolvedSeats),
    genderPreference: genderPreference || "ANYONE",
    luggageSpace: luggageSpace || "ENOUGH_SPACE",
    autoApprove: (genderPreference || "ANYONE") === "ANYONE",
    driverName: String(driverName).trim(),
    verified: false,
    status: "ACTIVE",
  };

  if (newRide.rideMode === "PER_SEAT_TICKET") {
    newRide.seatMap = buildDefaultSeatMap(newRide.amountInr, resolvedSeats, "CUSTOM", false);
    newRide.seatsLeft = newRide.seatMap
      .flatMap((row) => row.seats)
      .filter((s) => s.status !== "SOLD").length;
    newRide.seatsAvailable = newRide.seatsLeft;
  }

  db.rides.unshift(newRide);
  writeDb(db);
  res.status(201).json({ ride: newRide });
});

// Request / instant-confirm a seat
app.post("/api/rides/:id/requests", (req, res) => {
  const db = readDb();
  const ride = db.rides.find((r) => r.id === req.params.id);
  if (!ride) return res.status(404).json({ error: "Ride not found" });
  if (!isRideUpcoming(ride)) {
    return res.status(400).json({ error: "This ride has already departed." });
  }

  const seatNumbers = Array.isArray(req.body.seatNumbers) ? req.body.seatNumbers : [];
  const seatsRequested = seatNumbers.length > 0 ? seatNumbers.length : Number(req.body.seatsRequested || 1);

  if (seatsRequested < 1 || seatsRequested > ride.seatsLeft) {
    return res.status(400).json({ error: "Not enough seats available" });
  }

  let totalAmountInr = ride.amountInr * seatsRequested;

  // Lock specific seats if this commercial ride has a seatMap
  if (ride.rideMode === "PER_SEAT_TICKET" && Array.isArray(ride.seatMap)) {
    if (seatNumbers.length === 0) {
      return res.status(400).json({ error: "Please select at least one seat from the seat map." });
    }
    const allSeats = ride.seatMap.flatMap((row) => row.seats);
    for (const code of seatNumbers) {
      const seat = allSeats.find((s) => s.code === code);
      if (!seat || seat.status === "SOLD") {
        return res.status(400).json({ error: `Seat ${code} is no longer available.` });
      }
    }
    totalAmountInr = 0;
    for (const code of seatNumbers) {
      const seat = allSeats.find((s) => s.code === code);
      seat.status = "SOLD";
      seat.occupantGender = req.body.passengerGender || "M";
      totalAmountInr += Number(seat.price || ride.amountInr);
    }
    ride.seatsLeft = allSeats.filter((s) => s.status !== "SOLD").length;
  } else {
    ride.seatsLeft -= seatsRequested;
  }

  const booking = {
    id: `req-${Date.now()}`,
    rideId: ride.id,
    origin: ride.origin,
    destination: ride.destination,
    route: `${ride.origin} -> ${ride.destination}`,
    passengerName: req.body.passengerName || "Guest Rider",
    passengerPhone: req.body.passengerPhone || "",
    emergencyContact: req.body.emergencyContact || "",
    seatNumbers,
    seatsRequested,
    totalAmountInr,
    boarded: false,
    status: "APPROVED",
    createdAt: new Date().toISOString(),
  };

  db.requests.unshift(booking);
  writeDb(db);
  res.status(201).json({ booking, seatsLeft: ride.seatsLeft, seatMap: ride.seatMap || null });
});

app.post("/api/requests/:requestId/cancel", (req, res) => {
  const db = readDb();
  const booking = db.requests.find((r) => r.id === req.params.requestId);
  if (!booking) {
    return res.status(404).json({ error: "Booking not found" });
  }
  if (booking.status === "CANCELLED") {
    return res.status(400).json({ error: "Booking is already cancelled" });
  }

  const wasApproved = booking.status === "APPROVED";
  booking.status = "CANCELLED";
  booking.boarded = false;
  booking.cancelledAt = new Date().toISOString();

  const ride = db.rides.find((item) => item.id === booking.rideId);
  if (ride && wasApproved) {
    if (Array.isArray(ride.seatMap) && Array.isArray(booking.seatNumbers) && booking.seatNumbers.length > 0) {
      const allSeats = ride.seatMap.flatMap((row) => row.seats);
      for (const code of booking.seatNumbers) {
        const seat = allSeats.find((s) => s.code === code);
        if (seat) {
          seat.status = "AVAILABLE";
          seat.occupantGender = null;
        }
      }
      ride.seatsLeft = allSeats.filter((s) => s.status !== "SOLD").length;
    } else {
      ride.seatsLeft = Number(ride.seatsLeft || 0) + Number(booking.seatsRequested || 1);
    }
  }

  writeDb(db);
  res.json({
    booking,
    seatsLeft: ride ? ride.seatsLeft : null,
  });
});

app.post("/api/requests/:requestId/complete", (req, res) => {
  const db = readDb();
  const booking = db.requests.find((r) => r.id === req.params.requestId);
  if (!booking) {
    return res.status(404).json({ error: "Booking not found" });
  }
  if (booking.status === "CANCELLED") {
    return res.status(400).json({ error: "Cancelled bookings cannot be marked completed" });
  }

  const parsedRating = Number(req.body?.rating);
  booking.status = "COMPLETED";
  booking.boarded = true;
  booking.completedAt = new Date().toISOString();
  booking.rating =
    Number.isFinite(parsedRating) && parsedRating >= 1 && parsedRating <= 5
      ? parsedRating
      : null;
  booking.completionNote =
    typeof req.body?.note === "string" ? req.body.note.trim() : "";

  writeDb(db);
  res.json({ booking });
});

// Admin overview endpoint
app.get("/api/admin/overview", requireAdmin, (req, res) => {
  const db = readDb();
  res.json({
    stats: {
      totalRides: db.rides.length,
      openSeats: db.rides.reduce((sum, r) => sum + Number(r.seatsLeft || 0), 0),
      totalRequests: db.requests.length,
    },
    rides: db.rides,
    requests: db.requests,
  });
});

app.patch("/api/admin/rides/:id/verify", requireAdmin, (req, res) => {
  const db = readDb();
  const ride = db.rides.find((r) => r.id === req.params.id);
  if (!ride) return res.status(404).json({ error: "Ride not found" });
  ride.verified = Boolean(req.body.verified);
  writeDb(db);
  res.json({ ride });
});

app.get("/api/me/trips", (req, res) => {
  const db = readDb();
  const phone = String(req.query.phone || "").trim();

  const myBookings = phone
    ? db.requests.filter((r) => r.passengerPhone === phone)
    : db.requests;

  const enrichedTrips = myBookings.map((booking) => {
    const ride = db.rides.find((item) => item.id === booking.rideId);
    const routeParts = String(booking.route || "").split("->");
    return {
      ...booking,
      origin: booking.origin || ride?.origin || (routeParts[0] || "").trim(),
      destination: booking.destination || ride?.destination || (routeParts[1] || "").trim(),
      departureTime: ride?.departureTime || "Scheduled",
      vehicleLabel: ride?.vehicleLabel || "Shared Vehicle",
      rideMode: ride?.rideMode || "FUEL_TOLL_SPLIT",
      amountInr: ride?.amountInr || 0,
      luggageSpace: ride?.luggageSpace || "ENOUGH_SPACE",
    };
  });

  const upcomingRides = enrichedTrips.filter((t) => {
    const status = String(t.status || "").toUpperCase();
    return status !== "COMPLETED" && status !== "BOARDED";
  });
  const pastTrips = enrichedTrips.filter((t) => {
    const status = String(t.status || "").toUpperCase();
    const isCancelled =
      status === "CANCELLED" || status === "CANCELED" || Boolean(t.cancelledAt);
    const didBoard =
      Boolean(t.boarded) || status === "BOARDED" || status === "COMPLETED";
    return isCancelled || didBoard;
  });

  res.json({
    upcomingRides,
    driverRides: db.rides,
    pastTrips,
  });
});

const PORT = 4000;
app.listen(PORT, () => {
  console.log(`TravelVibe persistent API running on http://localhost:${PORT}`);
});
