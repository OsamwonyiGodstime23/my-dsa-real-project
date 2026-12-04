import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { calculateRefund } from "../src/domain/refundPolicy.js";
import { createApp } from "../src/http/app.js";
import { createManualClock } from "../src/lib/clock.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { signToken, verifyToken } from "../src/lib/token.js";
import { createDatabase } from "../src/db/connection.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { createMaintenanceJob } from "../src/jobs/maintenance.js";
import { createSeatService } from "../src/services/seatService.js";
import { createWaitlistService } from "../src/services/waitlistService.js";

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const INITIAL_TIME = Date.parse("2030-01-01T12:00:00.000Z");
const EVENT_START = new Date(INITIAL_TIME + 20 * DAY_MS).toISOString();
const TEST_SECRET = "build-eight-test-secret";

function createTestServices({
  now = INITIAL_TIME,
  bookingHoldMs = 10 * 60 * 1000,
  offerDurationMs = 10 * 60 * 1000,
  paymentGateway = mockPaymentGateway
} = {}) {
  const clock = createManualClock(now);
  const repository = createMemoryRepository();
  const eventService = createEventService(repository);
  const seatService = createSeatService(repository);
  const waitlistService = createWaitlistService(repository, seatService, {
    clock,
    offerDurationMs
  });
  const bookingService = createBookingService(repository, paymentGateway, {
    clock,
    bookingHoldMs,
    seatService,
    waitlistService
  });
  return {
    clock,
    repository,
    eventService,
    seatService,
    waitlistService,
    bookingService
  };
}

async function createTicketedEvent(services, { capacity = 1, date = EVENT_START } = {}) {
  const event = await services.eventService.createEvent({
    title: "Build 8 Test Event",
    city: "Lagos",
    venue: "Test Hall",
    date
  }, "build8-organizer");
  const tier = await services.eventService.addTier(event.id, {
    name: "General",
    priceCents: 101,
    capacity
  }, "build8-organizer");
  await services.eventService.publishEvent(event.id, "build8-organizer");
  return { event, tier };
}

async function createPaidBooking(services, event, tier, userId = "buyer") {
  const booking = await services.bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, userId);
  await services.bookingService.payBooking(booking.reference, userId);
  return booking;
}

test("refund is 100% exactly seven days before an event", () => {
  const startsAt = new Date(INITIAL_TIME + 7 * DAY_MS).toISOString();
  assert.equal(calculateRefund({ amountCents: 101, startsAt, now: INITIAL_TIME }), 101);
});

test("refund is 50% at six days and 23 hours before an event", () => {
  const startsAt = new Date(INITIAL_TIME + 7 * DAY_MS).toISOString();
  assert.equal(calculateRefund({
    amountCents: 101,
    startsAt,
    now: INITIAL_TIME + HOUR_MS
  }), 50);
});

test("refund is 50% exactly two days before an event", () => {
  const startsAt = new Date(INITIAL_TIME + 2 * DAY_MS).toISOString();
  assert.equal(calculateRefund({ amountCents: 101, startsAt, now: INITIAL_TIME }), 50);
});

test("refund is 0% at one day and 23 hours before an event", () => {
  const startsAt = new Date(INITIAL_TIME + 2 * DAY_MS).toISOString();
  assert.equal(calculateRefund({
    amountCents: 101,
    startsAt,
    now: INITIAL_TIME + HOUR_MS
  }), 0);
});

test("refund policy rejects started events and invalid whole-cent amounts", () => {
  assert.throws(() => calculateRefund({
    amountCents: 100,
    startsAt: new Date(INITIAL_TIME).toISOString(),
    now: INITIAL_TIME
  }), { code: "EVENT_STARTED" });
  assert.throws(() => calculateRefund({
    amountCents: 1.5,
    startsAt: EVENT_START,
    now: INITIAL_TIME
  }), { code: "VALIDATION" });
});

test("a paid booking is refunded and seats are released only once", async () => {
  const refunds = [];
  const services = createTestServices({
    paymentGateway: {
      charge: mockPaymentGateway.charge,
      async refund(options) {
        refunds.push(options);
        return mockPaymentGateway.refund(options);
      }
    }
  });
  const { event, tier } = await createTicketedEvent(services);
  const booking = await createPaidBooking(services, event, tier);

  const cancelled = await services.bookingService.cancelBooking(booking.reference, "buyer");
  assert.equal(cancelled.status, "refunded");
  assert.equal(cancelled.refundCents, 101);
  assert.deepEqual(refunds, [{ reference: booking.reference, amountCents: 101 }]);
  assert.deepEqual(await services.repository.getTier(tier.id), {
    ...tier,
    sold: 0,
    available: 1
  });
  await assert.rejects(
    services.bookingService.cancelBooking(booking.reference, "buyer"),
    { code: "INVALID_TRANSITION" }
  );
  assert.equal((await services.repository.getTier(tier.id)).available, 1);
  assert.equal(refunds.length, 1);
});

test("a paid booking within two days is cancelled with a zero-value refund", async () => {
  const refunds = [];
  const services = createTestServices({
    now: INITIAL_TIME,
    paymentGateway: {
      charge: mockPaymentGateway.charge,
      async refund(options) {
        refunds.push(options);
        return mockPaymentGateway.refund(options);
      }
    }
  });
  const startsAt = new Date(INITIAL_TIME + DAY_MS).toISOString();
  const { event, tier } = await createTicketedEvent(services, { date: startsAt });
  const booking = await createPaidBooking(services, event, tier);

  const cancelled = await services.bookingService.cancelBooking(booking.reference, "buyer");
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.refundCents, 0);
  assert.deepEqual(refunds, [{ reference: booking.reference, amountCents: 0 }]);
  assert.equal((await services.repository.getTier(tier.id)).available, 1);
});

test("waitlist offers go to the first person and hold the released seats", async () => {
  const services = createTestServices();
  const { event, tier } = await createTicketedEvent(services);
  const booking = await createPaidBooking(services, event, tier, "original-buyer");
  await services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "attendee-a");
  await services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "attendee-b");
  await assert.rejects(
    services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "attendee-a"),
    { code: "ALREADY_ON_WAITLIST" }
  );

  await services.bookingService.cancelBooking(booking.reference, "original-buyer");
  const offers = await services.repository.listActiveWaitlistOffers();
  assert.equal(offers.length, 1);
  assert.equal(offers[0].userId, "attendee-a");
  assert.equal((await services.repository.getTier(tier.id)).available, 0);

  const accepted = await services.waitlistService.accept(offers[0].id, "attendee-a");
  assert.equal(accepted.userId, "attendee-a");
  assert.equal(accepted.quantity, 1);
  assert.equal((await services.repository.getTier(tier.id)).available, 0);
  assert.equal((await services.repository.getWaitlistEntry(offers[0].entryId)).status, "accepted");
});

test("an expired offer passes held seats to the next person and cannot be accepted", async () => {
  const services = createTestServices({ offerDurationMs: 1000 });
  const { event, tier } = await createTicketedEvent(services);
  const booking = await createPaidBooking(services, event, tier);
  await services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "attendee-a");
  await services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "attendee-b");
  await services.bookingService.cancelBooking(booking.reference, "buyer");
  const firstOffer = (await services.repository.listActiveWaitlistOffers())[0];

  services.clock.advance(1000);
  assert.deepEqual(await services.waitlistService.expireOffers(), [firstOffer.id]);
  const nextOffer = (await services.repository.listActiveWaitlistOffers())[0];
  assert.equal(nextOffer.userId, "attendee-b");
  assert.equal((await services.repository.getTier(tier.id)).available, 0);
  await assert.rejects(
    services.waitlistService.accept(firstOffer.id, "attendee-a"),
    { code: "OFFER_EXPIRED" }
  );
});

test("maintenance expires unpaid bookings and offers released seats", async () => {
  const services = createTestServices({ bookingHoldMs: 1000 });
  const { event, tier } = await createTicketedEvent(services);
  const booking = await services.bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, "hold-buyer");
  await services.waitlistService.join({ eventId: event.id, tierId: tier.id }, "waitlisted-buyer");

  const maintenance = createMaintenanceJob(services);
  services.clock.advance(999);
  assert.deepEqual(await maintenance.run(), { expiredBookings: [], expiredOffers: [] });
  services.clock.advance(1);
  assert.deepEqual(await maintenance.run(), {
    expiredBookings: [booking.reference],
    expiredOffers: []
  });
  const savedBooking = await services.repository.getBookingByReference(booking.reference);
  assert.equal(savedBooking.status, "cancelled");
  assert.equal(savedBooking.cancellationReason, "expired");
  assert.equal((await services.repository.listActiveWaitlistOffers())[0].userId, "waitlisted-buyer");
  await assert.rejects(
    services.bookingService.payBooking(booking.reference, "hold-buyer"),
    { code: "BOOKING_EXPIRED" }
  );
});

test("maintenance leaves paid bookings and their seats unchanged", async () => {
  const services = createTestServices({ bookingHoldMs: 1000 });
  const { event, tier } = await createTicketedEvent(services, { capacity: 2 });
  const booking = await createPaidBooking(services, event, tier, "paid-buyer");
  const maintenance = createMaintenanceJob(services);

  services.clock.advance(1000);
  assert.deepEqual(await maintenance.run(), { expiredBookings: [], expiredOffers: [] });
  assert.equal((await services.repository.getBookingByReference(booking.reference)).status, "paid");
  assert.equal((await services.repository.getTier(tier.id)).sold, 1);
  assert.equal((await services.repository.getTier(tier.id)).available, 1);
});

test("SQLite atomically releases a cancelled booking and persists held waitlist seats", async () => {
  const database = createDatabase(":memory:");
  try {
    const clock = createManualClock(INITIAL_TIME);
    const repository = createSqliteRepository(database);
    const eventService = createEventService(repository);
    const seatService = createSeatService(repository);
    const waitlistService = createWaitlistService(repository, seatService, { clock });
    const bookingService = createBookingService(repository, mockPaymentGateway, {
      clock,
      seatService,
      waitlistService
    });
    const services = { eventService };
    const { event, tier } = await createTicketedEvent(services);
    const booking = await bookingService.bookTickets({
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, "sqlite-buyer");
    await waitlistService.join({ eventId: event.id, tierId: tier.id }, "sqlite-waiter");

    await bookingService.cancelBooking(booking.reference, "sqlite-buyer");
    const savedBooking = await repository.getBookingByReference(booking.reference);
    assert.equal(savedBooking.status, "cancelled");
    assert.equal((await repository.getTier(tier.id)).available, 0);
    const [offer] = await repository.listActiveWaitlistOffers("sqlite-waiter");
    assert.equal(offer.quantity, 1);

    await assert.rejects(
      bookingService.cancelBooking(booking.reference, "sqlite-buyer"),
      { code: "INVALID_TRANSITION" }
    );
    assert.equal((await repository.getTier(tier.id)).available, 0);
  } finally {
    database.close();
  }
});

test("waitlist HTTP routes reject available tiers and return/accept attendee offers", async () => {
  const services = createTestServices();
  const { event, tier } = await createTicketedEvent(services);
  const attendee = signToken({
    sub: "api-attendee",
    email: "attendee@example.test",
    role: "attendee"
  }, TEST_SECRET);
  const booking = await services.bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, "api-buyer");
  const server = createApp({
    authService: { verifyAccessToken: (token) => verifyToken(token, TEST_SECRET) },
    eventService: services.eventService,
    bookingService: services.bookingService,
    waitlistService: services.waitlistService
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const baseUrl = `http://127.0.0.1:${server.address().port}`;
    const post = (path, token, body) => fetch(`${baseUrl}${path}`, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        ...(body === undefined ? {} : { "content-type": "application/json" })
      },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    await post("/api/bookings", attendee, {
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    });
    const joined = await post("/api/waitlist", attendee, {
      eventId: event.id,
      tierId: tier.id
    });
    assert.equal(joined.status, 201);

    const duplicate = await post("/api/waitlist", attendee, {
      eventId: event.id,
      tierId: tier.id
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, "ALREADY_ON_WAITLIST");

    const { tier: availableTier } = await createTicketedEvent(services, { capacity: 2 });
    const notSoldOut = await post("/api/waitlist", attendee, {
      eventId: availableTier.eventId,
      tierId: availableTier.id
    });
    assert.equal(notSoldOut.status, 409);
    assert.equal((await notSoldOut.json()).error.code, "NOT_SOLD_OUT");

    await services.bookingService.cancelBooking(booking.reference, "api-buyer");
    const offersResponse = await fetch(`${baseUrl}/api/waitlist/offers`, {
      headers: { authorization: `Bearer ${attendee}` }
    });
    assert.equal(offersResponse.status, 200);
    const [offer] = await offersResponse.json();
    assert.equal(offer.userId, "api-attendee");
    const accepted = await post(`/api/waitlist/offers/${offer.id}/accept`, attendee);
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).userId, "api-attendee");
  } finally {
    server.close();
    await once(server, "close");
  }
});
