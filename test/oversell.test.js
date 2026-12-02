import assert from "node:assert/strict";
import test from "node:test";
import { createDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

test("50 simultaneous booking attempts for the last seat yield one booking", async () => {
  const database = createDatabase(":memory:");

  try {
    const repository = createSqliteRepository(database);
    const eventService = createEventService(repository);
    const bookingService = createBookingService(repository, mockPaymentGateway);
    const organizerId = "oversell-test-organizer";
    const event = await eventService.createEvent({
      title: "Concurrency Test",
      city: "Lagos",
      venue: "Test Hall",
      date: "2027-06-15"
    }, organizerId);
    const tier = await eventService.addTier(event.id, {
      name: "General",
      priceCents: 5000,
      capacity: 50
    }, organizerId);
    await eventService.publishEvent(event.id, organizerId);

    for (const quantity of [10, 10, 10, 10, 9]) {
      await bookingService.bookTickets({
        eventId: event.id,
        tierId: tier.id,
        quantity
      }, "oversell-test-prebooker");
    }

    assert.equal((await repository.getTier(tier.id)).available, 1);
    const results = await Promise.all(Array.from({ length: 50 }, (_, index) =>
      bookingService.bookTickets({
        eventId: event.id,
        tierId: tier.id,
        quantity: 1
      }, `oversell-test-attendee-${index}`).then(
        (booking) => ({ booking }),
        (error) => ({ error })
      )
    ));

    const successes = results.filter(({ booking }) => booking);
    const soldOut = results.filter(({ error }) => error?.code === "SOLD_OUT");
    const unexpectedErrors = results.filter(({ error }) =>
      error && error.code !== "SOLD_OUT"
    );
    const savedTier = await repository.getTier(tier.id);
    const savedBookings = await repository.listBookings();

    assert.equal(successes.length, 1);
    assert.equal(soldOut.length, 49);
    assert.deepEqual(unexpectedErrors, []);
    assert.equal(savedTier.sold, savedTier.capacity);
    assert.equal(savedTier.available, 0);
    assert.equal(savedBookings.length, 6);
  } finally {
    database.close();
  }
});
