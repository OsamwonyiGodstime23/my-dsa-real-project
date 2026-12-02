import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

test("SQLite repository persists service data when the database is reopened", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ticketing-build-5-"));
  const databasePath = join(directory, "tickets.sqlite");
  let database = createDatabase(databasePath);

  try {
    let repository = createSqliteRepository(database);
    const eventService = createEventService(repository);
    const bookingService = createBookingService(repository, mockPaymentGateway);
    const organizerId = "persistent-organizer";

    const event = await eventService.createEvent({
      title: "Persistent Showcase",
      city: "Lagos",
      venue: "Main Hall",
      date: "2027-06-15"
    }, organizerId);
    const tier = await eventService.addTier(event.id, {
      name: "General",
      priceCents: 5000,
      capacity: 3
    }, organizerId);
    await eventService.publishEvent(event.id, organizerId);
    const booking = await bookingService.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity: 2
    }, "persistent-attendee");
    database.close();

    database = createDatabase(databasePath);
    repository = createSqliteRepository(database);
    assert.deepEqual(await repository.getEvent(event.id), {
      ...event,
      published: true
    });
    assert.deepEqual(await repository.getTier(tier.id), {
      ...tier,
      sold: 2,
      available: 1
    });
    assert.deepEqual(await repository.getBookingByReference(booking.reference), booking);
  } finally {
    database.close();
    await rm(directory, { recursive: true, force: true });
  }
});
