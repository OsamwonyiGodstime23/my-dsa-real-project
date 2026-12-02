import { createDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";

const database = createDatabase();
const repository = createSqliteRepository(database);

try {
  database.exec("BEGIN IMMEDIATE");
  const existingEvent = await repository.getEvent("seed-event-build-5");
  if (existingEvent) {
    database.exec("COMMIT");
    console.log("Seed data already exists; nothing was added.");
  } else {
    const event = {
      id: "seed-event-build-5",
      title: "Lagos Music Showcase",
      city: "Lagos",
      venue: "Freedom Park",
      date: "2027-06-15",
      published: true,
      organizerId: "seed-organizer"
    };
    await repository.createEvent(event);
    await repository.createTier({
      id: "seed-tier-build-5",
      eventId: event.id,
      name: "General admission",
      priceCents: 5000,
      capacity: 100,
      sold: 0,
      available: 100
    });
    database.exec("COMMIT");
    console.log("Seed data added.");
  }
} catch (error) {
  database.exec("ROLLBACK");
  throw error;
} finally {
  database.close();
}
