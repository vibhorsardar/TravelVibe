const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");

/** Load key=value pairs from server/.env without overriding process environment variables. */
function loadServerEnv(envPath) {
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const eqIndex = line.indexOf("=");
    if (eqIndex <= 0) continue;
    const key = line.slice(0, eqIndex).trim();
    let value = line.slice(eqIndex + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = value;
    }
  }
}

loadServerEnv(path.join(__dirname, ".env"));

const app = express();
app.use(cors({ origin: true, credentials: true }));
app.use(express.json());

const DB_PATH = path.join(__dirname, "data", "db.json");
const ADMIN_KEY = process.env.ADMIN_KEY || "travelvibe-admin-2026";
const SESSION_SECRET =
  String(process.env.SESSION_SECRET || "").trim() ||
  crypto.randomBytes(32).toString("hex");
const SESSION_COOKIE_NAME = "tv_session";

function logEvent(level, event, details = {}) {
  const entry = {
    ts: new Date().toISOString(),
    level,
    event,
    ...details,
  };
  if (level === "error") {
    console.error(JSON.stringify(entry));
  } else {
    console.log(JSON.stringify(entry));
  }
}

function maskPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length < 4) return digits ? "****" : "";
  if (digits.length === 10) {
    return `${digits.slice(0, 2)}XXXXXX${digits.slice(-2)}`;
  }
  return `${"*".repeat(Math.max(2, digits.length - 4))}${digits.slice(-4)}`;
}

function parseCookies(req) {
  const header = String(req.headers?.cookie || "");
  const out = {};
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    out[key] = decodeURIComponent(val);
  }
  return out;
}

function signSessionToken(session) {
  const payload = Buffer.from(
    JSON.stringify({
      sessionId: session.sessionId,
      role: session.role,
      phone: session.phone,
      name: session.name,
      exp: Date.now() + 7 * 24 * 60 * 60 * 1000,
    })
  ).toString("base64url");
  const sig = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const expected = crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(payload)
    .digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const decoded = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!decoded || Date.now() > Number(decoded.exp || 0)) return null;
    return decoded;
  } catch {
    return null;
  }
}

function setSignedSessionCookie(res, session) {
  const token = signSessionToken(session);
  const isProd = process.env.NODE_ENV === "production";
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: isProd,
    path: "/",
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });
}

function clearSignedSessionCookie(res) {
  res.clearCookie(SESSION_COOKIE_NAME, { path: "/" });
}

app.use((req, _res, next) => {
  const cookies = parseCookies(req);
  req.authSession = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
  next();
});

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
  const tmpPath = `${DB_PATH}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, DB_PATH);
}

let dbTransactionQueue = Promise.resolve();

/** Serialize state-mutating operations to prevent concurrent read-modify-write seat races. */
function withDbTransaction(fn) {
  const run = dbTransactionQueue.then(() => fn());
  dbTransactionQueue = run.catch(() => { });
  return run;
}

function requireAdmin(req, res, next) {
  if (req.header("x-admin-key") !== ADMIN_KEY) {
    return res.status(401).json({ error: "Unauthorized admin access" });
  }
  next();
}

app.get("/", (_req, res) => {
  res.send("TravelVibe API is running.");
});

function buildHealthPayload() {
  try {
    const db = readDb();
    return {
      ok: true,
      app: "TravelVibe",
      status: "healthy",
      uptimeSeconds: Math.floor(process.uptime()),
      dbReady: true,
      rideCount: Array.isArray(db.rides) ? db.rides.length : 0,
      timestamp: new Date().toISOString(),
    };
  } catch (err) {
    logEvent("error", "health_check_failed", { error: err.message });
    return {
      ok: false,
      app: "TravelVibe",
      status: "degraded",
      uptimeSeconds: Math.floor(process.uptime()),
      dbReady: false,
      timestamp: new Date().toISOString(),
    };
  }
}

app.get("/health", (_req, res) => {
  const payload = buildHealthPayload();
  res.status(payload.ok ? 200 : 503).json(payload);
});

app.get("/api/health", (_req, res) => {
  const payload = buildHealthPayload();
  res.status(payload.ok ? 200 : 503).json(payload);
});

const otpStore = new Map(); // key: `${role}:${phone}` -> { codeHash, name, role, expiresAt, attempts }
const otpCooldowns = new Map(); // key: `${role}:${phone}` -> timestamp
const otpHourlyPhoneHits = new Map(); // key: `${role}:${phone}` -> timestamp[]
const otpHourlyIpHits = new Map(); // key: ip -> timestamp[]

function hashOtp(code, phone, role) {
  return crypto
    .createHmac("sha256", SESSION_SECRET)
    .update(`${role}:${phone}:${code}`)
    .digest("hex");
}

function verifyOtpHash(code, phone, role, storedHash) {
  const candidate = hashOtp(code, phone, role);
  const a = Buffer.from(candidate);
  const b = Buffer.from(String(storedHash || ""));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function enforceHourlyRateCap(storeMap, key, maxRequests, windowMs = 60 * 60 * 1000) {
  const now = Date.now();
  const recent = (storeMap.get(key) || []).filter((ts) => now - ts < windowMs);
  if (recent.length >= maxRequests) {
    storeMap.set(key, recent);
    return false;
  }
  recent.push(now);
  storeMap.set(key, recent);
  return true;
}

function enforceOtpCooldown(key, windowMs = 25000) {
  const prev = otpCooldowns.get(key) || 0;
  const now = Date.now();
  if (now - prev < windowMs) {
    return Math.ceil((windowMs - (now - prev)) / 1000);
  }
  otpCooldowns.set(key, now);
  return 0;
}

function normalizeEmergencyContact(body = {}) {
  const contactName = String(body.emergencyContactName || "").trim();
  const contactPhone = String(body.emergencyContactPhone || "").trim();
  const rawCombined = String(body.emergencyContact || "").trim();
  const combined =
    contactName && contactPhone
      ? `${contactName} (${contactPhone})`
      : contactPhone || rawCombined;
  return {
    emergencyContactName: contactName,
    emergencyContactPhone: contactPhone || rawCombined.replace(/[^+\d]/g, ""),
    emergencyContact: combined,
  };
}

function isAnyonePreference(pref) {
  const clean = String(pref || "ANYONE").trim().toUpperCase();
  return clean === "ANYONE" || clean === "ANYONE (DEFAULT)";
}

function reserveRideSeats(ride, seatsRequested = 1) {
  const count = Math.max(1, Number(seatsRequested) || 1);
  const current = Number(ride.seatsLeft ?? ride.seatsAvailable ?? ride.seats_left ?? 0);
  if (current < count) {
    return { ok: false, error: "Not enough open seats remaining on this ride." };
  }
  ride.seatsLeft = current - count;
  ride.seatsAvailable = ride.seatsLeft;
  return { ok: true, seatsRemaining: ride.seatsLeft };
}

function generatePickupPin() {
  return String(crypto.randomInt(1000, 10000));
}

function generateSixDigitOtp() {
  return String(crypto.randomInt(100000, 1000000));
}

/** Send a real OTP SMS via MSG91 when credentials are configured. */
async function sendRealSmsOtp(phone10Digit, code) {
  const authKey = String(process.env.MSG91_AUTH_KEY || "").trim();
  const templateId = String(process.env.MSG91_TEMPLATE_ID || "").trim();

  // Return false in local dev if MSG91 credentials aren't configured yet
  if (
    !authKey ||
    !templateId ||
    authKey.startsWith("your_") ||
    templateId.startsWith("your_")
  ) {
    return false;
  }

  const mobileWithCountryCode = `91${phone10Digit}`;
  const url = new URL("https://control.msg91.com/api/v5/otp");
  url.searchParams.set("template_id", templateId);
  url.searchParams.set("mobile", mobileWithCountryCode);
  url.searchParams.set("otp", code);

  const resp = await fetch(url.toString(), {
    method: "POST",
    headers: {
      authkey: authKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ otp: code }),
  });

  const data = await resp.json().catch(() => ({}));
  if (!resp.ok || data?.type === "error") {
    throw new Error(data?.message || "MSG91 OTP delivery failed");
  }

  return true;
}

app.post("/api/auth/send-otp", async (req, res) => {
  const name = String(req.body?.name || "").trim();
  const phone = String(req.body?.phone || "").replace(/\D/g, "");
  const role = req.body?.role === "DRIVER" ? "DRIVER" : "PASSENGER";

  if (!name) {
    return res.status(400).json({ error: "Full name is required." });
  }
  if (!/^[6-9]\d{9}$/.test(phone)) {
    return res.status(400).json({ error: "Enter a valid 10-digit Indian mobile number." });
  }

  const clientIp =
    String(req.headers["x-forwarded-for"] || req.ip || "unknown")
      .split(",")[0]
      .trim() || "unknown";
  if (!enforceHourlyRateCap(otpHourlyIpHits, clientIp, 20)) {
    return res
      .status(429)
      .json({ error: "Too many OTP requests from this network. Please try again later." });
  }

  const rateKey = `${role}:${phone}`;
  const retryAfterSeconds = enforceOtpCooldown(rateKey);
  if (retryAfterSeconds > 0) {
    return res.status(429).json({
      error: `Please wait ${retryAfterSeconds}s before requesting another OTP.`,
      retryAfterSeconds,
    });
  }
  if (!enforceHourlyRateCap(otpHourlyPhoneHits, rateKey, 5)) {
    return res
      .status(429)
      .json({ error: "Hourly OTP limit reached for this mobile number. Try again later." });
  }

  const code = generateSixDigitOtp();
  const expiresAt = Date.now() + 5 * 60 * 1000;
  otpStore.set(rateKey, {
    codeHash: hashOtp(code, phone, role),
    name,
    role,
    expiresAt,
    attempts: 0,
  });

  const isProd = process.env.NODE_ENV === "production";

  try {
    const sentViaSms = await sendRealSmsOtp(phone, code);
    if (sentViaSms) {
      logEvent("info", "otp_sent_sms", { role, phone: maskPhone(phone) });
      return res.json({
        ok: true,
        delivery: "sms",
        message: `OTP sent via SMS to +91 ${phone}`,
        expiresInSeconds: 300,
      });
    }
    if (isProd) {
      otpStore.delete(rateKey);
      otpCooldowns.delete(rateKey);
      return res.status(503).json({ error: "OTP SMS service is not configured for production." });
    }
  } catch (err) {
    logEvent("error", "otp_sms_failed", { role, phone: maskPhone(phone), error: err.message });
    if (isProd) {
      otpStore.delete(rateKey);
      otpCooldowns.delete(rateKey);
      return res.status(502).json({ error: "Unable to send OTP SMS right now. Please try again." });
    }
  }

  if (!isProd) {
    console.log(`[TravelVibe Dev OTP] ${role} +91${maskPhone(phone)}: ${code}`);
  }
  return res.json({
    ok: true,
    delivery: "dev",
    message: `Dev OTP generated for +91 ${phone}`,
    expiresInSeconds: 300,
    ...(isProd ? {} : { devOtp: code }),
  });
});

app.post("/api/auth/verify-otp", async (req, res) => {
  const phone = String(req.body?.phone || "").replace(/\D/g, "");
  const otp = String(req.body?.otp || "").trim();
  const name = String(req.body?.name || "").trim();
  const role = req.body?.role === "DRIVER" ? "DRIVER" : "PASSENGER";

  const key = `${role}:${phone}`;
  const record = otpStore.get(key);
  if (!record) {
    return res.status(400).json({ error: "No OTP request found. Please request a new OTP." });
  }
  if (Date.now() > record.expiresAt) {
    otpStore.delete(key);
    return res.status(400).json({ error: "OTP expired. Please request a new OTP." });
  }
  if (record.attempts >= 5) {
    otpStore.delete(key);
    return res.status(429).json({ error: "Too many incorrect attempts. Request a new OTP." });
  }
  if (!verifyOtpHash(otp, phone, role, record.codeHash)) {
    record.attempts += 1;
    if (record.attempts >= 5) {
      otpStore.delete(key);
      return res.status(429).json({ error: "Too many incorrect attempts. Request a new OTP." });
    }
    return res.status(400).json({ error: "Invalid 6-digit OTP. Please try again." });
  }

  otpStore.delete(key);
  const { user, session } = await withDbTransaction(() => {
    const db = readDb();
    db.users = db.users || [];
    let matchedUser = db.users.find((u) => u.phone === phone && u.role === role);
    if (!matchedUser) {
      matchedUser = {
        id: `${role === "DRIVER" ? "drv" : "pax"}-${Date.now()}`,
        role,
        name: name || record.name,
        phone,
        verifiedPhone: true,
        createdAt: new Date().toISOString(),
      };
      db.users.push(matchedUser);
    } else if (name && matchedUser.name !== name) {
      matchedUser.name = name;
    }

    const sessionRole = role === "DRIVER" ? "driver" : "passenger";
    const createdSession = {
      sessionId: `sess-${Date.now()}`,
      role: sessionRole,
      name: matchedUser.name,
      phone: matchedUser.phone,
      emergencyContactName: sessionRole === "passenger" ? matchedUser.emergencyContactName || "" : "",
      emergencyContactPhone: sessionRole === "passenger" ? matchedUser.emergencyContactPhone || "" : "",
      emergencyContact: sessionRole === "passenger" ? matchedUser.emergencyContact || "" : "",
      vehicleLabel: sessionRole === "driver" ? matchedUser.vehicleLabel || "Private Vehicle" : "",
      verifiedPhone: true,
      loggedInAt: new Date().toISOString(),
    };

    db.sessions = db.sessions || [];
    db.sessions.unshift(createdSession);
    writeDb(db);
    return { user: matchedUser, session: createdSession };
  });

  setSignedSessionCookie(res, session);
  res.json({ ok: true, user, session });
});

app.post("/api/auth/login", async (req, res) => {
  const { role, name, phone, vehicleLabel } = req.body || {};
  if (role !== "passenger" && role !== "driver") {
    return res.status(400).json({ error: "Role must be 'passenger' or 'driver'." });
  }
  if (!String(name || "").trim() || !String(phone || "").trim()) {
    return res.status(400).json({ error: "Name and phone number are required." });
  }

  const cleanPhone = String(phone).trim();
  const normalizedPhoneDigits = cleanPhone.replace(/\D/g, "");
  const emergency =
    role === "passenger"
      ? normalizeEmergencyContact(req.body)
      : { emergencyContactName: "", emergencyContactPhone: "", emergencyContact: "" };

  const session = await withDbTransaction(() => {
    const db = readDb();

    if (role === "passenger") {
      db.users = db.users || [];
      const userMatch = db.users.find(
        (u) =>
          u.role === "PASSENGER" &&
          (u.phone === cleanPhone || (normalizedPhoneDigits && u.phone === normalizedPhoneDigits))
      );
      if (userMatch) {
        userMatch.name = String(name).trim();
        userMatch.emergencyContactName = emergency.emergencyContactName;
        userMatch.emergencyContactPhone = emergency.emergencyContactPhone;
        userMatch.emergencyContact = emergency.emergencyContact;
      } else {
        db.users.push({
          id: `pax-${Date.now()}`,
          role: "PASSENGER",
          name: String(name).trim(),
          phone: normalizedPhoneDigits || cleanPhone,
          verifiedPhone: false,
          emergencyContactName: emergency.emergencyContactName,
          emergencyContactPhone: emergency.emergencyContactPhone,
          emergencyContact: emergency.emergencyContact,
          createdAt: new Date().toISOString(),
        });
      }

      if (emergency.emergencyContact) {
        for (const reqRecord of db.requests || []) {
          const reqDigits = String(reqRecord.passengerPhone || "").replace(/\D/g, "");
          if (
            reqRecord.passengerPhone === cleanPhone ||
            (normalizedPhoneDigits && reqDigits === normalizedPhoneDigits)
          ) {
            reqRecord.emergencyContactName = emergency.emergencyContactName;
            reqRecord.emergencyContactPhone = emergency.emergencyContactPhone;
            reqRecord.emergencyContact = emergency.emergencyContact;
          }
        }
      }
    }

    const createdSession = {
      sessionId: `sess-${Date.now()}`,
      role,
      name: String(name).trim(),
      phone: cleanPhone,
      emergencyContactName: emergency.emergencyContactName,
      emergencyContactPhone: emergency.emergencyContactPhone,
      emergencyContact: emergency.emergencyContact,
      vehicleLabel: role === "driver" ? String(vehicleLabel || "Private Vehicle").trim() : "",
      loggedInAt: new Date().toISOString(),
    };

    db.sessions = db.sessions || [];
    db.sessions.unshift(createdSession);
    writeDb(db);
    return createdSession;
  });

  setSignedSessionCookie(res, session);
  res.status(201).json({ session });
});

app.post("/api/auth/logout", (_req, res) => {
  clearSignedSessionCookie(res);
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
    const stopsList = Array.isArray(ride.stops)
      ? ride.stops.map((s) => String(s).toLowerCase())
      : String(ride.stops || "")
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
    const originOk =
      !origin ||
      String(ride.origin || "").toLowerCase().includes(origin) ||
      stopsList.some((s) => s.includes(origin));
    const destOk =
      !destination ||
      String(ride.destination || "").toLowerCase().includes(destination) ||
      stopsList.some((s) => s.includes(destination));
    return originOk && destOk;
  });

  const publicRides = matchingRides.map((ride) => ({
    ...ride,
    driverPhone: ride.driverPhone ? maskPhone(ride.driverPhone) : "",
    requests: Array.isArray(ride.requests)
      ? ride.requests.map((r) => ({
        id: r.id,
        passengerName: r.passengerName,
        seatsRequested: r.seatsRequested,
        boardingPoint: r.boardingPoint || ride.origin,
        droppingPoint: r.droppingPoint || ride.destination,
        luggageSize: r.luggageSize,
        status: r.status,
        payment: r.payment || null,
        createdAt: r.createdAt,
      }))
      : [],
  }));

  res.json({
    rides: publicRides,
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
    driverPhone = "",
    vehicleNumber = "",
    driverLicence = "",
  } = req.body || {};

  const cleanCarCompany = String(
    carCompany || req.body?.vehicleMake || req.body?.make || ""
  ).trim();
  const cleanCarModel = String(
    carModel || req.body?.vehicleModel || req.body?.model || ""
  ).trim();
  const explicitCarName = String(
    req.body?.carName || req.body?.vehicleName || ""
  ).trim();
  const cleanCarName =
    explicitCarName ||
    (cleanCarCompany && cleanCarModel
      ? cleanCarModel.toLowerCase().startsWith(cleanCarCompany.toLowerCase())
        ? cleanCarModel
        : `${cleanCarCompany} ${cleanCarModel}`
      : cleanCarModel || cleanCarCompany || "");

  const resolvedVehicle = String(
    vehicleType || req.body?.bodyType || vehicleLabel || cleanCarName || ""
  ).trim();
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

  const resolvedGender = genderPreference || "ANYONE";
  const resolvedAutoApprove =
    typeof req.body?.autoApprove === "boolean"
      ? req.body.autoApprove
      : isAnyonePreference(resolvedGender);

  const newRide = {
    id: `ride-${Date.now()}`,
    origin: String(origin).trim(),
    destination: String(destination).trim(),
    stops: Array.isArray(stops) ? stops : [],
    departureDate: String(departureDate || departureAt.slice(0, 10)),
    departureTime: formattedLabel,
    departureAt,
    carCompany: cleanCarCompany,
    carModel: cleanCarModel,
    carName: cleanCarName,
    vehicleNumber: vehicleNumber ? String(vehicleNumber).trim() : "",
    vehicleType: resolvedVehicle,
    vehicleLabel: cleanCarName || resolvedVehicle,
    rideMode: rideMode === "PER_SEAT_TICKET" ? "PER_SEAT_TICKET" : "FUEL_TOLL_SPLIT",
    amountInr: resolvedAmount,
    seatsAvailable: resolvedSeats,
    seatsLeft: resolvedSeats,
    totalSeats: Number(req.body.totalSeats || resolvedSeats),
    genderPreference: resolvedGender,
    luggageSpace: luggageSpace || "ENOUGH_SPACE",
    autoApprove: resolvedAutoApprove,
    driverName: String(driverName).trim(),
    driverPhone: String(driverPhone || "").trim(),
    verified: true,
    verification: {
      phoneVerified: true,
      rcVerified: Boolean(vehicleNumber || req.body?.rcVerified !== false),
      licenceVerified: Boolean(driverLicence || req.body?.licenceVerified !== false),
      insuranceVerified: Boolean(req.body?.insuranceVerified !== false),
    },
    requests: [],
    createdAt: new Date().toISOString(),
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
  res.status(201).json({ ok: true, ride: newRide });
});

// Request / instant-confirm a seat (transactional + idempotent)
app.post("/api/payments/create-order", async (req, res) => {
  const { rideId, seatsRequested = 1, seatNumbers = [], paymentMethod = "UPI" } = req.body || {};
  const allowedMethods = ["UPI", "CARD", "NETBANKING"];
  const normalizedMethod = allowedMethods.includes(String(paymentMethod || "").toUpperCase())
    ? String(paymentMethod).toUpperCase()
    : "UPI";

  const outcome = await withDbTransaction(() => {
    const db = readDb();
    const ride = (db.rides || []).find((r) => r.id === rideId);
    if (!ride) return { httpStatus: 404, body: { error: "Ride not found." } };

    const chosenCodes = Array.isArray(seatNumbers) ? seatNumbers : [];
    const seats = chosenCodes.length > 0 ? chosenCodes.length : Math.max(1, Number(seatsRequested) || 1);
    const unitPrice = Number(ride.pricePerSeat ?? ride.amountInr ?? 0);
    let fullAmount = unitPrice * seats;

    if (ride.rideMode === "PER_SEAT_TICKET" && Array.isArray(ride.seatMap) && chosenCodes.length > 0) {
      const allSeats = ride.seatMap.flatMap((row) => row.seats);
      fullAmount = chosenCodes.reduce((sum, code) => {
        const seat = allSeats.find((s) => s.code === code);
        return sum + Number(seat?.price || unitPrice);
      }, 0);
    }

    const order = {
      orderId: `pay_100_${Date.now()}`,
      rideId: ride.id,
      seatsRequested: seats,
      unitPrice,
      totalAmount: fullAmount,
      advancePercent: 100,
      currency: "INR",
      paymentMethod: normalizedMethod,
      status: "PAID_100_ADVANCE",
      createdAt: new Date().toISOString(),
    };

    db.paymentOrders = db.paymentOrders || [];
    db.paymentOrders.unshift(order);
    writeDb(db);
    return { httpStatus: 201, body: { ok: true, order } };
  });

  res.status(outcome.httpStatus).json(outcome.body);
});

app.post("/api/rides/:id/requests", async (req, res) => {
  const idempotencyKey = String(
    req.header("idempotency-key") || req.body?.idempotencyKey || req.body?.idempotency_key || ""
  ).trim();

  const outcome = await withDbTransaction(() => {
    const db = readDb();
    const ride = db.rides.find((r) => r.id === req.params.id);
    if (!ride) return { httpStatus: 404, body: { error: "Ride not found" } };
    if (ride.status && ride.status !== "ACTIVE") {
      return { httpStatus: 409, body: { error: "This ride is no longer accepting bookings." } };
    }
    if (!isRideUpcoming(ride)) {
      return { httpStatus: 400, body: { error: "This ride has already departed." } };
    }

    if (idempotencyKey) {
      const existing = (db.requests || []).find(
        (b) => b.rideId === ride.id && b.idempotencyKey === idempotencyKey
      );
      if (existing) {
        return {
          httpStatus: 200,
          body: {
            ok: true,
            idempotentReplay: true,
            booking: existing,
            request: existing,
            ride,
            seatsLeft: ride.seatsLeft,
            seatMap: ride.seatMap || null,
          },
        };
      }
    }

    const seatNumbers = Array.isArray(req.body.seatNumbers) ? req.body.seatNumbers : [];
    const seatsRequested =
      seatNumbers.length > 0
        ? seatNumbers.length
        : Math.max(1, Number(req.body?.seatsRequested ?? req.body?.seats ?? 1));
    const currentAvailable = Number(ride.seatsLeft ?? ride.seatsAvailable ?? ride.seats_left ?? 0);

    if (seatsRequested < 1) {
      return { httpStatus: 400, body: { error: "At least 1 seat must be requested." } };
    }
    if (currentAvailable < seatsRequested) {
      return { httpStatus: 409, body: { error: "Not enough open seats remaining on this ride." } };
    }

    const canAutoApprove = Boolean(ride.autoApprove) && isAnyonePreference(ride.genderPreference);
    const status = canAutoApprove ? "APPROVED" : "PENDING";

    let totalAmountInr = ride.amountInr * seatsRequested;

    // Lock specific seats if this commercial ride has a seatMap
    if (ride.rideMode === "PER_SEAT_TICKET" && Array.isArray(ride.seatMap)) {
      if (seatNumbers.length === 0) {
        return {
          httpStatus: 400,
          body: { error: "Please select at least one seat from the seat map." },
        };
      }
      const allSeats = ride.seatMap.flatMap((row) => row.seats);
      for (const code of seatNumbers) {
        const seat = allSeats.find((s) => s.code === code);
        if (!seat || seat.status === "SOLD") {
          return { httpStatus: 409, body: { error: `Seat ${code} is no longer available.` } };
        }
      }
      totalAmountInr = 0;
      for (const code of seatNumbers) {
        const seat = allSeats.find((s) => s.code === code);
        if (status === "APPROVED") {
          seat.status = "SOLD";
          seat.occupantGender = req.body.passengerGender || "M";
        }
        totalAmountInr += Number(seat.price || ride.amountInr);
      }
      if (status === "APPROVED") {
        ride.seatsLeft = allSeats.filter((s) => s.status !== "SOLD").length;
        ride.seatsAvailable = ride.seatsLeft;
      }
    } else if (status === "APPROVED") {
      const reservation = reserveRideSeats(ride, seatsRequested);
      if (!reservation.ok) {
        return { httpStatus: 409, body: { error: reservation.error } };
      }
    }

    const bookingId = `req-${Date.now()}`;
    const createdAt = new Date().toISOString();
    const emergency = normalizeEmergencyContact(req.body);
    const boardingPoint = String(req.body?.boardingPoint || ride.origin || "").trim();
    const droppingPoint = String(req.body?.droppingPoint || ride.destination || "").trim();
    const passengerPhone = String(req.body.passengerPhone || "").trim();
    const passengerDigits = passengerPhone.replace(/\D/g, "");

    if (emergency.emergencyContact && (passengerPhone || passengerDigits)) {
      const userMatch = (db.users || []).find(
        (u) =>
          u.role === "PASSENGER" &&
          (u.phone === passengerPhone || (passengerDigits && u.phone === passengerDigits))
      );
      if (userMatch) {
        userMatch.emergencyContactName = emergency.emergencyContactName;
        userMatch.emergencyContactPhone = emergency.emergencyContactPhone;
        userMatch.emergencyContact = emergency.emergencyContact;
      }
    }

    const paymentMethodRaw = String(req.body?.paymentMethod || "UPI").toUpperCase();
    const paymentMethod = ["UPI", "CARD", "NETBANKING"].includes(paymentMethodRaw)
      ? paymentMethodRaw
      : "UPI";
    const paymentOrderId = String(req.body?.paymentOrderId || `pay_100_${Date.now()}`).trim();
    const pickupPin = generatePickupPin();
    const payment = {
      orderId: paymentOrderId,
      method: paymentMethod,
      advancePercent: 100,
      amountPaid: totalAmountInr,
      status: status === "APPROVED" ? "PAID_100_ADVANCE" : "AUTHORIZED_PENDING_APPROVAL",
      refundAmount: 0,
      policy: "100% refund if driver does not show up; no refund if passenger does not show up.",
    };

    const booking = {
      id: bookingId,
      rideId: ride.id,
      idempotencyKey: idempotencyKey || undefined,
      origin: ride.origin,
      destination: ride.destination,
      boardingPoint,
      droppingPoint,
      route: `${boardingPoint} -> ${droppingPoint}`,
      passengerName: String(req.body.passengerName || "Guest Rider").trim(),
      passengerPhone,
      emergencyContactName: emergency.emergencyContactName,
      emergencyContactPhone: emergency.emergencyContactPhone,
      emergencyContact: emergency.emergencyContact,
      luggageSize: req.body?.luggageSize || ride.luggageSpace || "ENOUGH_SPACE",
      seatNumbers,
      seatsRequested,
      totalAmount: totalAmountInr,
      totalAmountInr,
      boarded: false,
      pickupPin,
      payment,
      status,
      createdAt,
    };

    ride.requests = ride.requests || [];
    ride.requests.push({
      id: bookingId,
      passengerName: booking.passengerName,
      passengerPhone: booking.passengerPhone,
      emergencyContactName: booking.emergencyContactName,
      emergencyContactPhone: booking.emergencyContactPhone,
      emergencyContact: booking.emergencyContact,
      luggageSize: booking.luggageSize,
      seatNumbers,
      seatsRequested,
      totalAmount: totalAmountInr,
      boardingPoint,
      droppingPoint,
      totalAmountInr,
      payment,
      status,
      createdAt,
    });

    db.requests.unshift(booking);
    writeDb(db);
    return {
      httpStatus: 201,
      body: {
        ok: true,
        booking,
        request: booking,
        ride,
        seatsLeft: ride.seatsLeft,
        seatMap: ride.seatMap || null,
      },
    };
  });

  res.status(outcome.httpStatus).json(outcome.body);
});

app.post("/api/rides/:rideId/requests/:requestId/decision", async (req, res) => {
  const decision = req.body?.decision === "APPROVED" ? "APPROVED" : "DECLINED";
  const outcome = await withDbTransaction(() => {
    const db = readDb();
    const ride = (db.rides || []).find((r) => r.id === req.params.rideId);
    if (!ride) return { httpStatus: 404, body: { error: "Ride not found." } };

    const reqItem = (ride.requests || []).find((q) => q.id === req.params.requestId);
    const booking = (db.requests || []).find((b) => b.id === req.params.requestId);
    if (!reqItem && !booking) {
      return { httpStatus: 404, body: { error: "Request not found." } };
    }

    const target = reqItem || booking;
    const currentStatus = String(target.status || "").toUpperCase();
    const requestedSeats = Math.max(1, Number(target.seatsRequested || 1));
    const seatNumbers = Array.isArray(target.seatNumbers) ? target.seatNumbers : [];

    if (currentStatus === "PENDING" && decision === "APPROVED") {
      if (ride.rideMode === "PER_SEAT_TICKET" && Array.isArray(ride.seatMap) && seatNumbers.length > 0) {
        const allSeats = ride.seatMap.flatMap((row) => row.seats);
        for (const code of seatNumbers) {
          const seat = allSeats.find((s) => s.code === code);
          if (!seat || seat.status === "SOLD") {
            return { httpStatus: 409, body: { error: `Seat ${code} is no longer available.` } };
          }
        }
        for (const code of seatNumbers) {
          const seat = allSeats.find((s) => s.code === code);
          seat.status = "SOLD";
        }
        ride.seatsLeft = allSeats.filter((s) => s.status !== "SOLD").length;
        ride.seatsAvailable = ride.seatsLeft;
      } else {
        const reservation = reserveRideSeats(ride, requestedSeats);
        if (!reservation.ok) {
          return { httpStatus: 409, body: { error: reservation.error } };
        }
      }
    }

    const settledAt = new Date().toISOString();
    const updatePaymentForDecision = (existingPayment, paidFallback) => {
      if (!existingPayment) return undefined;
      if (decision === "APPROVED") {
        return { ...existingPayment, status: "PAID_100_ADVANCE", refundAmount: 0 };
      }
      return {
        ...existingPayment,
        status: "REFUNDED_100",
        refundAmount: Number(existingPayment.amountPaid ?? paidFallback ?? 0),
        settledAt,
      };
    };

    if (reqItem) {
      reqItem.status = decision;
      if (reqItem.payment) {
        reqItem.payment = updatePaymentForDecision(reqItem.payment, reqItem.totalAmountInr);
      }
    }
    if (booking) {
      booking.status = decision;
      if (booking.payment) {
        booking.payment = updatePaymentForDecision(booking.payment, booking.totalAmountInr);
      }
    }
    writeDb(db);
    return {
      httpStatus: 200,
      body: { ok: true, request: reqItem || booking, booking, ride, seatsLeft: ride.seatsLeft },
    };
  });

  res.status(outcome.httpStatus).json(outcome.body);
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

  const wasApproved = booking.status === "APPROVED" || booking.status === "CONFIRMED";
  const cancelledAt = new Date().toISOString();
  booking.status = "CANCELLED";
  booking.boarded = false;
  booking.cancelledAt = cancelledAt;
  if (booking.payment) {
    const paid = Number(booking.payment.amountPaid ?? booking.totalAmountInr ?? 0);
    booking.payment = {
      ...booking.payment,
      status: "REFUNDED_100",
      refundAmount: paid,
      settledAt: cancelledAt,
    };
  }

  const ride = db.rides.find((item) => item.id === booking.rideId);
  if (ride) {
    const rideReq = (ride.requests || []).find((q) => q.id === booking.id);
    if (rideReq) {
      rideReq.status = "CANCELLED";
      if (booking.payment) rideReq.payment = booking.payment;
    }
  }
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
      ride.seatsAvailable = ride.seatsLeft;
    } else {
      ride.seatsLeft = Number(ride.seatsLeft ?? ride.seatsAvailable ?? 0) + Number(booking.seatsRequested || 1);
      ride.seatsAvailable = ride.seatsLeft;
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
  const completedAt = new Date().toISOString();
  booking.status = "COMPLETED";
  booking.boarded = true;
  booking.completedAt = completedAt;
  if (
    booking.payment &&
    booking.payment.status !== "REFUNDED_100" &&
    booking.payment.status !== "FORFEITED_NO_REFUND"
  ) {
    booking.payment = {
      ...booking.payment,
      status: "RELEASED_TO_DRIVER",
      settledAt: booking.payment.settledAt || completedAt,
    };
  }
  booking.rating =
    Number.isFinite(parsedRating) && parsedRating >= 1 && parsedRating <= 5
      ? parsedRating
      : null;
  booking.completionNote =
    typeof req.body?.note === "string" ? req.body.note.trim() : "";

  const ride = db.rides.find((item) => item.id === booking.rideId);
  if (ride) {
    const rideReq = (ride.requests || []).find((q) => q.id === booking.id);
    if (rideReq) {
      rideReq.status = "COMPLETED";
      if (booking.payment) rideReq.payment = booking.payment;
    }
  }

  writeDb(db);
  res.json({ booking });
});

app.post("/api/requests/:requestId/verify-boarding", async (req, res) => {
  const cleanPin = String(req.body?.pin || "").trim();
  if (!/^\d{4}$/.test(cleanPin)) {
    return res.status(400).json({ error: "Enter the passenger's 4-digit Pickup PIN." });
  }

  const outcome = await withDbTransaction(() => {
    const db = readDb();
    const booking = (db.requests || []).find((r) => r.id === req.params.requestId);
    if (!booking) {
      return { httpStatus: 404, body: { error: "Booking not found." } };
    }

    const currentStatus = String(booking.status || "").toUpperCase();
    if (["CANCELLED", "CANCELED", "DECLINED", "DRIVER_NO_SHOW", "PASSENGER_NO_SHOW"].includes(currentStatus)) {
      return { httpStatus: 400, body: { error: "This booking can no longer be boarded." } };
    }
    if (String(booking.pickupPin || "") !== cleanPin) {
      return { httpStatus: 400, body: { error: "Invalid 4-digit Pickup PIN." } };
    }

    const boardedAt = new Date().toISOString();
    booking.status = "BOARDED";
    booking.boarded = true;
    booking.boardedAt = boardedAt;
    booking.payment = {
      ...(booking.payment || {
        orderId: `pay_100_${Date.now()}`,
        method: "UPI",
        advancePercent: 100,
        amountPaid: Number(booking.totalAmountInr || 0),
        refundAmount: 0,
      }),
      status: "RELEASED_TO_DRIVER",
      settledAt: boardedAt,
    };

    const ride = (db.rides || []).find((item) => item.id === booking.rideId);
    if (ride) {
      const rideReq = (ride.requests || []).find((q) => q.id === booking.id);
      if (rideReq) {
        rideReq.status = "BOARDED";
        rideReq.boarded = true;
        rideReq.payment = booking.payment;
      }
    }

    writeDb(db);
    return { httpStatus: 200, body: { ok: true, request: booking, booking, ride } };
  });

  res.status(outcome.httpStatus).json(outcome.body);
});

app.post("/api/requests/:requestId/no-show", async (req, res) => {
  const party = String(req.body?.party || "").toUpperCase();
  if (party !== "DRIVER" && party !== "PASSENGER") {
    return res.status(400).json({ error: "Specify party as DRIVER or PASSENGER." });
  }

  const outcome = await withDbTransaction(() => {
    const db = readDb();
    const booking = (db.requests || []).find((r) => r.id === req.params.requestId);
    if (!booking) {
      return { httpStatus: 404, body: { error: "Booking not found." } };
    }

    const currentStatus = String(booking.status || "").toUpperCase();
    if (booking.boarded || currentStatus === "BOARDED" || currentStatus === "COMPLETED") {
      return { httpStatus: 400, body: { error: "Cannot record a no-show after passenger has boarded." } };
    }
    if (["CANCELLED", "CANCELED", "DRIVER_NO_SHOW", "PASSENGER_NO_SHOW"].includes(currentStatus)) {
      return { httpStatus: 400, body: { error: "This booking is already settled or cancelled." } };
    }

    const settledAt = new Date().toISOString();
    const paid = Number(booking.payment?.amountPaid ?? booking.totalAmountInr ?? 0);
    const wasSeatHeld = currentStatus === "APPROVED" || currentStatus === "CONFIRMED";

    if (party === "DRIVER") {
      booking.status = "DRIVER_NO_SHOW";
      booking.boarded = false;
      booking.settledAt = settledAt;
      booking.payment = {
        ...(booking.payment || { orderId: `pay_100_${Date.now()}`, method: "UPI", advancePercent: 100, amountPaid: paid }),
        status: "REFUNDED_100",
        refundAmount: paid,
        settledAt,
      };
    } else {
      booking.status = "PASSENGER_NO_SHOW";
      booking.boarded = false;
      booking.settledAt = settledAt;
      booking.payment = {
        ...(booking.payment || { orderId: `pay_100_${Date.now()}`, method: "UPI", advancePercent: 100, amountPaid: paid }),
        status: "FORFEITED_NO_REFUND",
        refundAmount: 0,
        settledAt,
      };
    }

    const ride = (db.rides || []).find((item) => item.id === booking.rideId);
    if (ride) {
      const rideReq = (ride.requests || []).find((q) => q.id === booking.id);
      if (rideReq) {
        rideReq.status = booking.status;
        rideReq.payment = booking.payment;
      }
      if (party === "DRIVER" && wasSeatHeld) {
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
          ride.seatsAvailable = ride.seatsLeft;
        } else {
          ride.seatsLeft = Number(ride.seatsLeft ?? ride.seatsAvailable ?? 0) + Number(booking.seatsRequested || 1);
          ride.seatsAvailable = ride.seatsLeft;
        }
      }
    }

    writeDb(db);
    return { httpStatus: 200, body: { ok: true, request: booking, booking, ride } };
  });

  res.status(outcome.httpStatus).json(outcome.body);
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
    const passengerDigits = String(booking.passengerPhone || "").replace(/\D/g, "");
    const userMatch = (db.users || []).find(
      (u) =>
        u.role === "PASSENGER" &&
        (u.phone === booking.passengerPhone || (passengerDigits && u.phone === passengerDigits))
    );
    return {
      ...booking,
      origin: booking.origin || ride?.origin || (routeParts[0] || "").trim(),
      destination: booking.destination || ride?.destination || (routeParts[1] || "").trim(),
      boardingPoint: booking.boardingPoint || booking.origin || ride?.origin || (routeParts[0] || "").trim(),
      droppingPoint: booking.droppingPoint || booking.destination || ride?.destination || (routeParts[1] || "").trim(),
      departureAt: ride?.departureAt || "",
      departureDate: ride?.departureDate || "",
      departureTime: ride?.departureTime || "Scheduled",
      carCompany: ride?.carCompany || "",
      carModel: ride?.carModel || "",
      carName:
        ride?.carName ||
        [ride?.carCompany, ride?.carModel].filter(Boolean).join(" ").trim(),
      vehicleNumber: ride?.vehicleNumber || "",
      vehicleType: ride?.vehicleType || "",
      vehicleLabel:
        ride?.carName ||
        [ride?.carCompany, ride?.carModel].filter(Boolean).join(" ").trim() ||
        ride?.vehicleLabel ||
        "Shared Vehicle",
      rideMode: ride?.rideMode || "FUEL_TOLL_SPLIT",
      amountInr: ride?.amountInr || 0,
      luggageSpace: ride?.luggageSpace || "ENOUGH_SPACE",
      verification: ride?.verification || null,
      autoApprove: ride?.autoApprove ?? true,
      genderPreference: ride?.genderPreference || "ANYONE",
      emergencyContactName: booking.emergencyContactName || userMatch?.emergencyContactName || "",
      emergencyContactPhone: booking.emergencyContactPhone || userMatch?.emergencyContactPhone || "",
      emergencyContact: booking.emergencyContact || userMatch?.emergencyContact || "",
    };
  });

  const upcomingRides = enrichedTrips.filter((t) => {
    const status = String(t.status || "").toUpperCase();
    return ![
      "COMPLETED",
      "CANCELLED",
      "CANCELED",
      "DECLINED",
      "DRIVER_NO_SHOW",
      "PASSENGER_NO_SHOW",
    ].includes(status);
  });
  const pastTrips = enrichedTrips.filter((t) => {
    const status = String(t.status || "").toUpperCase();
    const isCancelled =
      status === "CANCELLED" || status === "CANCELED" || Boolean(t.cancelledAt);
    const isCompleted = status === "COMPLETED";
    const isNoShow =
      status === "DRIVER_NO_SHOW" || status === "PASSENGER_NO_SHOW";
    return isCancelled || isCompleted || isNoShow;
  });

  res.json({
    upcomingRides,
    driverRides: db.rides,
    pastTrips,
  });
});

app.use((err, req, res, _next) => {
  logEvent("error", "unhandled_api_error", {
    method: req.method,
    path: req.path,
    error: err?.message || "Unknown error",
  });
  res.status(500).json({ error: "Internal server error. Please try again." });
});

const PORT = Number(process.env.PORT || 4000);
app.listen(PORT, () => {
  logEvent("info", "server_started", {
    port: PORT,
    nodeEnv: process.env.NODE_ENV || "development",
  });
  console.log(`TravelVibe persistent API running on http://localhost:${PORT}`);
});
