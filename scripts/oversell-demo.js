import { createDatabase } from "../src/db/connection.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

const database = createDatabase(":memory:");
const repository = createSqliteRepository(database);
const eventService = createEventService(repository);
const bookingService = createBookingService(repository, mockPaymentGateway);

try {
  const organizerId = "oversell-demo-organizer";
  const event = await eventService.createEvent({
    title: "Last Seat Demo",
    city: "Lagos",
    venue: "Demo Hall",
    date: "2027-06-15"
  }, organizerId);
  const tier = await eventService.addTier(event.id, {
    name: "General admission",
    priceCents: 5000,
    capacity: 50
  }, organizerId);
  await eventService.publishEvent(event.id, organizerId);

  for (const quantity of [10, 10, 10, 10, 9]) {
    await bookingService.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity
    }, "oversell-demo-prebooker");
  }

  const beforeRequests = await repository.getTier(tier.id);
  console.log(`Seats remaining before concurrent requests: ${beforeRequests.available}`);

  const results = await Promise.all(Array.from({ length: 50 }, (_, index) =>
    bookingService.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, `oversell-demo-attendee-${index}`).then(
      () => true,
      (error) => {
        if (error.code === "SOLD_OUT") return false;
        throw error;
      }
    )
  ));
  const successfulBookings = results.filter(Boolean).length;
  const soldOutBookings = results.length - successfulBookings;
  const afterRequests = await repository.getTier(tier.id);
  console.log(`Bookings succeeded: ${successfulBookings} of 50`);
  console.log(`Bookings rejected with SOLD_OUT: ${soldOutBookings} of 50`);
  console.log(`Seats recorded as sold: ${afterRequests.sold} of ${afterRequests.capacity}`);
} finally {
  database.close();
}
