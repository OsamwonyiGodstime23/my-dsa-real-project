import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createDatabase } from "../src/db/connection.js";
import { createApp } from "../src/http/app.js";
import { createRateLimiter } from "../src/lib/rateLimit.js";
import { signTicketToken, verifyTicketToken } from "../src/lib/ticketToken.js";
import { signToken } from "../src/lib/token.js";
import { createSqliteRepository } from "../src/repositories/sqlite.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";
import { createAuthService } from "../src/services/authService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createCheckinService } from "../src/services/checkinService.js";
import { createEventService } from "../src/services/eventService.js";

const AUTH_SECRET = "build-nine-auth-secret-0123456789";
const TICKET_SECRET = "build-nine-ticket-secret-0123456789";

function createTestSetup(rateLimiters = {}) {
  const database = createDatabase(":memory:");
  const repository = createSqliteRepository(database);
  const authService = createAuthService(repository, { secret: AUTH_SECRET });
  const eventService = createEventService(repository);
  const bookingService = createBookingService(repository, mockPaymentGateway);
  const checkinService = createCheckinService(repository, { secret: TICKET_SECRET });
  const server = createApp({
    authService,
    eventService,
    bookingService,
    checkinService,
    ...rateLimiters
  });
  return { database, repository, authService, eventService, bookingService, checkinService, server };
}

async function withServer(server, callback) {
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    server.close();
    await once(server, "close");
  }
}

function accessToken(role) {
  return signToken({
    sub: `build9-${role}`,
    email: `${role}@example.test`,
    role
  }, AUTH_SECRET);
}

async function createPaidTicket(services) {
  const event = await services.eventService.createEvent({
    title: "Build 9 Check-in",
    city: "Lagos",
    venue: "Test Hall",
    date: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString()
  }, "build9-organizer");
  const tier = await services.eventService.addTier(event.id, {
    name: "General",
    priceCents: 5000,
    capacity: 2
  }, "build9-organizer");
  await services.eventService.publishEvent(event.id, "build9-organizer");
  const booking = await services.bookingService.bookTickets({
    eventId: event.id,
    tierId: tier.id,
    quantity: 1
  }, "build9-attendee");
  await services.bookingService.payBooking(booking.reference, "build9-attendee");
  return { event, booking };
}

async function postCheckin(baseUrl, token, code, eventId) {
  return fetch(`${baseUrl}/api/checkin`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json"
    },
    body: JSON.stringify({ code, ...(eventId ? { eventId } : {}) })
  });
}

test("ticket token contains only a booking reference and issued-at value", () => {
  const code = signTicketToken("BK-123", TICKET_SECRET, { issuedAt: 1234 });
  const payload = JSON.parse(Buffer.from(code.split(".")[0], "base64url").toString("utf8"));
  assert.deepEqual(payload, { reference: "BK-123", iat: 1234 });
  assert.deepEqual(verifyTicketToken(code, TICKET_SECRET), {
    reference: "BK-123",
    issuedAt: 1234
  });
});

test("forged ticket codes are rejected as INVALID", async () => {
  const services = createTestSetup();
  try {
    const { event } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode("made-up-reference");
    await withServer(services.server, async (baseUrl) => {
      for (const forged of [
        `${code.slice(0, -1)}${code.endsWith("A") ? "B" : "A"}`,
        `${code}=`
      ]) {
        const response = await postCheckin(baseUrl, accessToken("staff"), forged, event.id);
        assert.equal(response.status, 400);
        assert.equal((await response.json()).error.code, "INVALID");
      }
    });
  } finally {
    services.database.close();
  }
});

test("a second scan is rejected and reports the original check-in time", async () => {
  const services = createTestSetup();
  try {
    const { event, booking } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode(booking.reference);
    await withServer(services.server, async (baseUrl) => {
      const first = await postCheckin(baseUrl, accessToken("staff"), code, event.id);
      assert.equal(first.status, 200);
      const firstResult = await first.json();
      const duplicate = await postCheckin(baseUrl, accessToken("staff"), code, event.id);
      assert.equal(duplicate.status, 409);
      const duplicateResult = await duplicate.json();
      assert.equal(duplicateResult.error.code, "DUPLICATE");
      assert.match(duplicateResult.error.message, new RegExp(
        new Date(firstResult.checkedInAt).toISOString()
      ));
    });
  } finally {
    services.database.close();
  }
});

test("cancelled bookings cannot be checked in", async () => {
  const services = createTestSetup();
  try {
    const { event, booking } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode(booking.reference);
    await services.bookingService.cancelBooking(booking.reference, "build9-attendee");
    await withServer(services.server, async (baseUrl) => {
      const response = await postCheckin(baseUrl, accessToken("staff"), code, event.id);
      assert.equal(response.status, 409);
      assert.equal((await response.json()).error.code, "BOOKING_NOT_ELIGIBLE");
    });
  } finally {
    services.database.close();
  }
});

test("only staff can access the check-in endpoint", async () => {
  const services = createTestSetup();
  try {
    const { event, booking } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode(booking.reference);
    await withServer(services.server, async (baseUrl) => {
      const response = await postCheckin(baseUrl, accessToken("attendee"), code, event.id);
      assert.equal(response.status, 403);
      assert.equal((await response.json()).error.code, "FORBIDDEN");
    });
  } finally {
    services.database.close();
  }
});

test("simultaneous scans admit exactly one staff member", async () => {
  const services = createTestSetup();
  try {
    const { event, booking } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode(booking.reference);
    await withServer(services.server, async (baseUrl) => {
      const results = await Promise.all([
        postCheckin(baseUrl, accessToken("staff"), code, event.id),
        postCheckin(baseUrl, accessToken("staff"), code, event.id)
      ]);
      assert.deepEqual(results.map(({ status }) => status).sort(), [200, 409]);
      const bodies = await Promise.all(results.map((response) => response.json()));
      assert.equal(bodies.filter((body) => body.reference === booking.reference).length, 1);
      assert.equal(bodies.filter((body) => body.error?.code === "DUPLICATE").length, 1);
    });
  } finally {
    services.database.close();
  }
});

test("event-scoped scans reject a valid ticket from another event", async () => {
  const services = createTestSetup();
  try {
    const { event, booking } = await createPaidTicket(services);
    const code = services.checkinService.issueTicketCode(booking.reference);
    await withServer(services.server, async (baseUrl) => {
      const response = await postCheckin(baseUrl, accessToken("staff"), code, "different-event");
      assert.equal(response.status, 400);
      assert.equal((await response.json()).error.code, "INVALID");
      assert.equal(
        (await services.repository.getBookingByReference(booking.reference)).checkedInAt ?? null,
        null
      );
      assert.ok(event.id);
    });
  } finally {
    services.database.close();
  }
});

test("security headers are applied to API and static responses", async () => {
  const services = createTestSetup();
  try {
    await withServer(services.server, async (baseUrl) => {
      for (const path of ["/health", "/checkin.html"]) {
        const response = await fetch(`${baseUrl}${path}`);
        assert.match(response.headers.get("content-security-policy"), /script-src 'self'/);
        assert.equal(response.headers.get("x-content-type-options"), "nosniff");
        assert.equal(response.headers.get("referrer-policy"), "strict-origin-when-cross-origin");
      }
    });
  } finally {
    services.database.close();
  }
});

test("rate limiter blocks attempts beyond the configured window limit", () => {
  let now = 100;
  const limiter = createRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
  limiter.consume("127.0.0.1");
  limiter.consume("127.0.0.1");
  assert.throws(() => limiter.consume("127.0.0.1"), { code: "RATE_LIMITED" });
  now += 1000;
  assert.doesNotThrow(() => limiter.consume("127.0.0.1"));
});

test("login and check-in routes enforce their per-IP rate limits", async () => {
  const services = createTestSetup({
    loginRateLimiter: createRateLimiter({ limit: 1, windowMs: 60_000 }),
    checkinRateLimiter: createRateLimiter({ limit: 1, windowMs: 60_000 })
  });
  try {
    await withServer(services.server, async (baseUrl) => {
      const login = () => fetch(`${baseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: "unknown@example.test", password: "incorrect" })
      });
      assert.equal((await login()).status, 401);
      assert.equal((await login()).status, 429);

      const scan = () => postCheckin(baseUrl, accessToken("staff"), "forged", "event-1");
      assert.equal((await scan()).status, 400);
      assert.equal((await scan()).status, 429);
    });
  } finally {
    services.database.close();
  }
});
