-- OTOMOTO Database Schema for Cloudflare D1

-- Users
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  name TEXT NOT NULL,
  telegram_chat_id TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Vehicles
CREATE TABLE IF NOT EXISTS vehicles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  plate TEXT,
  type TEXT NOT NULL CHECK(type IN ('motor', 'mobil')),
  current_km INTEGER DEFAULT 0,
  daily_avg_km REAL DEFAULT 0,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Service Types (template per vehicle)
CREATE TABLE IF NOT EXISTS service_types (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  wear_type TEXT NOT NULL CHECK(wear_type IN ('km', 'time', 'both')),
  interval_km INTEGER,
  interval_months INTEGER,
  estimated_cost INTEGER,
  is_custom INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Service Records (actual history)
CREATE TABLE IF NOT EXISTS service_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  service_type_id INTEGER REFERENCES service_types(id) ON DELETE SET NULL,
  date TEXT NOT NULL,
  km_at_service INTEGER NOT NULL,
  cost INTEGER NOT NULL,
  location TEXT,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

-- KM Logs (odometer tracking)
CREATE TABLE IF NOT EXISTS km_logs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  vehicle_id INTEGER NOT NULL REFERENCES vehicles(id) ON DELETE CASCADE,
  km INTEGER NOT NULL,
  date TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Licenses (SIM)
CREATE TABLE IF NOT EXISTS licenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id),
  type TEXT NOT NULL,
  number TEXT,
  issued_date TEXT NOT NULL,
  expiry_date TEXT NOT NULL,
  notes TEXT,
  created_at TEXT DEFAULT (datetime('now')),
  updated_at TEXT DEFAULT (datetime('now'))
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_vehicles_user ON vehicles(user_id);
CREATE INDEX IF NOT EXISTS idx_service_types_vehicle ON service_types(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_service_records_vehicle ON service_records(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_service_records_date ON service_records(date);
CREATE INDEX IF NOT EXISTS idx_km_logs_vehicle ON km_logs(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_km_logs_date ON km_logs(date);
CREATE INDEX IF NOT EXISTS idx_licenses_user ON licenses(user_id);
