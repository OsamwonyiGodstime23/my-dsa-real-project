import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/http/app.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { createAuthService } from "../src/services/authService.js";
import { signToken } from "../src/lib/token.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

const TEST_SECRET = "build-four-test-secret";

function createApiServer(paymentGateway = mockPaymentGateway) {
  const repository = createMemoryRepository();
  return createApp({
    authService: createAuthService(repository, { secret: TEST_SECRET }),
    eventService: createEventService(repository),
    bookingService: createBookingService(repository, paymentGateway)
  });
}

async function withServer(server, callback) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const { port } = server.address();
    await callback(`http://127.0.0.1:${port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

async function postJson(baseUrl, path, body, userId = "organizer-1") {
  const role = userId.startsWith("attendee") ? "attendee" : "organizer";
  const token = signToken({
    sub: userId,
    email: `${userId}@example.test`,
    role
  }, TEST_SECRET);
  const headers = { authorization: `Bearer ${token}` };
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

test("event API creates events and tiers, publishes, searches, and filters", async () => {
  const server = createApiServer();
  await withServer(server, async (baseUrl) => {
    const createdResponse = await postJson(baseUrl, "/api/events", {
      title: "Lagos Tech Meetup",
      city: "Lagos",
      venue: "Civic Centre",
      date: "2027-05-10"
    });
    assert.equal(createdResponse.status, 201);
    const event = await createdResponse.json();
    assert.equal(event.published, false);

    const invalidEvent = await postJson(baseUrl, "/api/events", {
      title: "",
      city: "Lagos",
      venue: "Civic Centre",
      date: "2027-02-30"
    });
    assert.equal(invalidEvent.status, 400);
    assert.equal((await invalidEvent.json()).error.code, "VALIDATION");

    const tierResponse = await postJson(baseUrl, `/api/events/${event.id}/tiers`, {
      name: "General",
      priceCents: 500000,
      capacity: 3
    });
    assert.equal(tierResponse.status, 201);
    const tier = await tierResponse.json();
    assert.equal(tier.available, 3);

    const invalidTier = await postJson(baseUrl, `/api/events/${event.id}/tiers`, {
      name: "Bad tier",
      priceCents: 500.5,
      capacity: 10
    });
    assert.equal(invalidTier.status, 400);
    assert.equal((await invalidTier.json()).error.code, "VALIDATION");

    const drafts = await fetch(`${baseUrl}/api/events`);
    assert.deepEqual(await drafts.json(), []);

    const publishResponse = await postJson(baseUrl, `/api/events/${event.id}/publish`, undefined);
    assert.equal(publishResponse.status, 200);
    assert.equal((await publishResponse.json()).published, true);

    const searchResponse = await fetch(
      `${baseUrl}/api/events?q=TECH&city=lagos&maxPriceCents=500000&sortBy=price`
    );
    assert.equal(searchResponse.status, 200);
    const results = await searchResponse.json();
    assert.equal(results.length, 1);
    assert.equal(results[0].id, event.id);
    assert.equal(results[0].tiers[0].available, 3);

    const unpublishResponse = await postJson(baseUrl, `/api/events/${event.id}/unpublish`);
    assert.equal(unpublishResponse.status, 200);
    assert.equal((await unpublishResponse.json()).published, false);
    assert.deepEqual(await (await fetch(`${baseUrl}/api/events`)).json(), []);

    const invalidSearch = await fetch(`${baseUrl}/api/events?maxPriceCents=10.5`);
    assert.equal(invalidSearch.status, 400);
    assert.equal((await invalidSearch.json()).error.code, "VALIDATION");
  });
});

test("booking API reserves capacity and rejects invalid or sold-out quantities", async () => {
  const server = createApiServer();
  await withServer(server, async (baseUrl) => {
    const eventResponse = await postJson(baseUrl, "/api/events", {
      title: "Abuja Jazz Night",
      city: "Abuja",
      venue: "Jazz Hall",
      date: "2027-06-01"
    });
    const event = await eventResponse.json();
    const tierResponse = await postJson(baseUrl, `/api/events/${event.id}/tiers`, {
      name: "Standard",
      priceCents: 2500,
      capacity: 3
    });
    const tier = await tierResponse.json();
    await postJson(baseUrl, `/api/events/${event.id}/publish`);

    const bookingResponse = await postJson(baseUrl, "/api/bookings", {
      eventId: event.id,
      tierId: tier.id,
      quantity: 2
    }, "attendee-1");
    assert.equal(bookingResponse.status, 201);
    const booking = await bookingResponse.json();
    assert.equal(booking.totalCents, 5000);
    assert.equal(booking.status, "pending");
    assert.equal(booking.userId, "attendee-1");

    const remaining = await fetch(`${baseUrl}/api/events`);
    assert.equal((await remaining.json())[0].tiers[0].available, 1);

    const soldOut = await postJson(baseUrl, "/api/bookings", {
      eventId: event.id,
      tierId: tier.id,
      quantity: 2
    }, "attendee-2");
    assert.equal(soldOut.status, 409);
    assert.equal((await soldOut.json()).error.code, "SOLD_OUT");

    const invalidQuantity = await postJson(baseUrl, "/api/bookings", {
      eventId: event.id,
      tierId: tier.id,
      quantity: 1.5
    }, "attendee-2");
    assert.equal(invalidQuantity.status, 400);
    assert.equal((await invalidQuantity.json()).error.code, "VALIDATION");
  });
});

test("payment ownership, decline retry, paid transition, and cancellation rules work", async () => {
  let chargeCount = 0;
  let refundCount = 0;
  const paymentGateway = {
    async charge(options) {
      chargeCount += 1;
      return mockPaymentGateway.charge(options);
    },
    async refund(options) {
      refundCount += 1;
      return mockPaymentGateway.refund(options);
    }
  };
  const server = createApiServer(paymentGateway);
  await withServer(server, async (baseUrl) => {
    const eventResponse = await postJson(baseUrl, "/api/events", {
      title: "Build 4 Showcase",
      city: "Lagos",
      venue: "Main Hall",
      date: "2027-07-14"
    });
    const event = await eventResponse.json();
    const tierResponse = await postJson(baseUrl, `/api/events/${event.id}/tiers`, {
      name: "Entry",
      priceCents: 100,
      capacity: 5
    });
    const tier = await tierResponse.json();
    await postJson(baseUrl, `/api/events/${event.id}/publish`);

    const bookingResponse = await postJson(baseUrl, "/api/bookings", {
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, "attendee-1");
    const booking = await bookingResponse.json();

    const wrongOwnerPayment = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
      {},
      "attendee-2"
    );
    assert.equal(wrongOwnerPayment.status, 404);
    assert.equal((await wrongOwnerPayment.json()).error.code, "NOT_FOUND");

    const declined = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
      { decline: true },
      "attendee-1"
    );
    assert.equal(declined.status, 402);
    assert.equal((await declined.json()).error.code, "PAYMENT_DECLINED");

    const success = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
      {},
      "attendee-1"
    );
    assert.equal(success.status, 200);
    assert.equal((await success.json()).status, "paid");
    assert.equal(chargeCount, 2);

    const repeatedPayment = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/pay`,
      {},
      "attendee-1"
    );
    assert.equal(repeatedPayment.status, 409);
    assert.equal((await repeatedPayment.json()).error.code, "INVALID_TRANSITION");
    assert.equal(chargeCount, 2);

    const cancelPaid = await postJson(
      baseUrl,
      `/api/bookings/${booking.reference}/cancel`,
      undefined,
      "attendee-1"
    );
    assert.equal(cancelPaid.status, 200);
    assert.equal((await cancelPaid.json()).status, "refunded");
    assert.equal(refundCount, 1);

    const secondBookingResponse = await postJson(baseUrl, "/api/bookings", {
      eventId: event.id,
      tierId: tier.id,
      quantity: 1
    }, "attendee-1");
    const secondBooking = await secondBookingResponse.json();
    const cancelled = await postJson(
      baseUrl,
      `/api/bookings/${secondBooking.reference}/cancel`,
      undefined,
      "attendee-1"
    );
    assert.equal(cancelled.status, 200);
    assert.equal((await cancelled.json()).status, "cancelled");

    const payCancelled = await postJson(
      baseUrl,
      `/api/bookings/${secondBooking.reference}/pay`,
      {},
      "attendee-1"
    );
    assert.equal(payCancelled.status, 409);
    assert.equal((await payCancelled.json()).error.code, "INVALID_TRANSITION");
  });
});

test("all write routes require a bearer token and errors retain the shared response shape", async () => {
  const server = createApiServer();
  await withServer(server, async (baseUrl) => {
    const response = await fetch(`${baseUrl}/api/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: "Missing caller",
        city: "Lagos",
        venue: "Room",
        date: "2027-01-01"
      })
    });
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), {
      error: {
        code: "UNAUTHENTICATED",
        message: "A valid bearer token is required"
      }
    });
  });
});
