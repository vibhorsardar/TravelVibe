# TravelVibe 🚗✨

> **Festival & intercity shared travel across India.** Compare fuel & toll splits or commercial per-seat tickets with strict role security and visual seat selection.

---

## 📁 Repository Structure

```
TravelVibe/
├── server/          # Node.js + Express backend API
│   ├── data/        # Persistent database (db.json)
│   ├── index.js     # API routes (Auth, Rides, Bookings, Trips)
│   └── package.json
├── web/             # Vite + React frontend application
│   ├── src/         # React components, UI state, seat-map selector
│   ├── index.html
│   └── package.json
├── .gitignore
└── README.md
```

---

## 🚀 Quick Start

### 1. Start the Backend API
```powershell
cd server
npm install
node index.js
```
The persistent API will start at **`http://localhost:4000`**.

### 2. Start the Frontend App
```powershell
cd ../web
npm install
npm run dev
```
Open **`http://localhost:5173`** in your browser.

---

## 🌟 Key Features

- **Role-Scoped Authentication**: Strict segregation between Passenger and Driver sessions—drivers cannot book passenger seats, and role switching requires logging out first.
- **Visual Commercial Seat Map**: Interactive 4-column cabin view with front door indicator, driver steering wheel position, aisle roof exits, occupant gender tags, and real-time seat selection.
- **Emergency Contact Safety Gate**: Mandatory emergency contact on file before confirming any seat booking, with a 1-click **Copy Trip & SOS Info** clipboard tool.
- **Booking Lifecycle**:
  - Instant seat confirmation & real-time seat counter decrement.
  - One-click seat cancellation that automatically releases seats back to the cabin.
  - Trip completion with 1–5 star experience rating and highway/trip review notes.
- **Zero Advance Payment Hold**: Transparent trip settlement in v1 without hidden 25% holds.
