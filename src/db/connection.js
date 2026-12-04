import { mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";

const DEFAULT_DATABASE_PATH = fileURLToPath(new URL("../../data/ticketing.sqlite", import.meta.url));
const SCHEMA = readFileSync(new URL("./schema.sql", import.meta.url), "utf8");

export function createDatabase(databasePath = DEFAULT_DATABASE_PATH) {
  if (typeof databasePath !== "string" || databasePath.trim() === "") {
    throw new TypeError("Database path must be a non-empty string");
  }

  if (databasePath !== ":memory:") {
    const absolutePath = resolve(databasePath);
    mkdirSync(dirname(absolutePath), { recursive: true });
    databasePath = absolutePath;
  }

  const database = new DatabaseSync(databasePath);
  database.exec("PRAGMA foreign_keys = ON");
  database.exec(SCHEMA);
  const userColumns = new Set(
    database.prepare("PRAGMA table_info(users)").all().map(({ name }) => name)
  );
  if (!userColumns.has("email")) {
    database.exec("ALTER TABLE users ADD COLUMN email TEXT");
  }
  if (!userColumns.has("password_hash")) {
    database.exec("ALTER TABLE users ADD COLUMN password_hash TEXT");
  }
  if (!userColumns.has("role")) {
    database.exec(`
      ALTER TABLE users
      ADD COLUMN role TEXT CHECK (role IN ('attendee', 'organizer', 'staff'))
    `);
  }
  const bookingColumns = new Set(
    database.prepare("PRAGMA table_info(bookings)").all().map(({ name }) => name)
  );
  if (!bookingColumns.has("refund_cents")) {
    database.exec("ALTER TABLE bookings ADD COLUMN refund_cents INTEGER NOT NULL DEFAULT 0");
  }
  if (!bookingColumns.has("created_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN created_at INTEGER NOT NULL DEFAULT 0");
  }
  if (!bookingColumns.has("cancellation_reason")) {
    database.exec("ALTER TABLE bookings ADD COLUMN cancellation_reason TEXT");
  }
  if (!bookingColumns.has("checked_in_at")) {
    database.exec("ALTER TABLE bookings ADD COLUMN checked_in_at INTEGER");
  }
  database.exec("CREATE UNIQUE INDEX IF NOT EXISTS users_email_unique ON users(email)");
  return database;
}
