// web/src/data/vehicleTypes.js
export const VEHICLE_TYPES = [
  // Private / Cost-Sharing Vehicles
  { label: "Private Hatchback", category: "Hatchback", defaultSeats: 3, maxSeats: 4 },
  { label: "Private Sedan", category: "Sedan", defaultSeats: 3, maxSeats: 4 },
  { label: "Private SUV", category: "SUV", defaultSeats: 4, maxSeats: 6 },
  { label: "Private MUV / MPV", category: "MUV / MPV", defaultSeats: 5, maxSeats: 7 },
  { label: "Private Compact SUV", category: "Compact SUV", defaultSeats: 3, maxSeats: 4 },
  { label: "Private Coupe", category: "Coupe", defaultSeats: 2, maxSeats: 3 },
  { label: "Private Wagon", category: "Wagon", defaultSeats: 3, maxSeats: 4 },
  { label: "Private Convertible", category: "Convertible", defaultSeats: 2, maxSeats: 3 },

  // Commercial Passenger Vehicles
  { label: "Commercial Cab / Taxi", category: "Sedan / SUV Cab", defaultSeats: 4, maxSeats: 6 },
  { label: "Commercial Tempo Traveller", category: "Tempo Traveller", defaultSeats: 12, maxSeats: 17 },
  { label: "Commercial Mini Bus / Coach", category: "Mini Bus", defaultSeats: 20, maxSeats: 32 },
];
