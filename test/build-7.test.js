import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createApp } from "../src/http/app.js";
import { createMemoryRepository } from "../src/repositories/memory.js";
import { createAuthService } from "../src/services/authService.js";
import { createBookingService } from "../src/services/bookingService.js";
import { createEventService } from "../src/services/eventService.js";
import { signToken } from "../src/lib/token.js";
import { mockPaymentGateway } from "../src/lib/mockPaymentGateway.js";

const TEST_SECRET = "build-seven-test-secret";

function createTestServer() {
  const repository = createMemoryRepository();
  const authService = createAuthService(repository, { secret: TEST_SECRET });
  return {
    repository,
    authService,
    server: createApp({
      authService,
      eventService: createEventService(repository),
      bookingService: createBookingService(repository, mockPaymentGateway)
    })
  };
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

function authHeaders(token) {
  return token ? { authorization: `Bearer ${token}` } : {};
}

async function requestJson(baseUrl, path, { method = "GET", token, body } = {}) {
  const headers = authHeaders(token);
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  return fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
}

async function signup(baseUrl, email, role = "attendee") {
  const response = await requestJson(baseUrl, "/api/auth/signup", {
    method: "POST",
    body: { email, password: "correct-horse-battery", role }
  });
  assert.equal(response.status, 201);
  return response.json();
}

test("signup stores only a password hash and login returns a signed token", async () => {
  const { repository, server } = createTestServer();
  await withServer(server, async (baseUrl) => {
    const created = await signup(baseUrl, "Attendee@example.test");
    assert.deepEqual(created.user, {
      id: created.user.id,
      email: "attendee@example.test",
      role: "attendee"
    });
    assert.equal(typeof created.token, "string");
    assert.equal(Object.hasOwn(created, "password"), false);

    const stored = await repository.getUserByEmail("attendee@example.test");
    assert.notEqual(stored.passwordHash, "correct-horse-battery");
    assert.match(stored.passwordHash, /^scrypt\$/);

    const login = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "ATTENDEE@example.test", password: "correct-horse-battery" }
    });
    assert.equal(login.status, 200);
    const loggedIn = await login.json();
    assert.equal(loggedIn.user.id, created.user.id);
    assert.equal(typeof loggedIn.token, "string");

    const me = await requestJson(baseUrl, "/api/auth/me", { token: loggedIn.token });
    assert.equal(me.status, 200);
    assert.deepEqual(await me.json(), created.user);

    const defaultAttendee = await requestJson(baseUrl, "/api/auth/signup", {
      method: "POST",
      body: { email: "default-attendee@example.test", password: "correct-horse-battery" }
    });
    assert.equal(defaultAttendee.status, 201);
    assert.equal((await defaultAttendee.json()).user.role, "attendee");

    const duplicate = await requestJson(baseUrl, "/api/auth/signup", {
      method: "POST",
      body: { email: "attendee@example.test", password: "another-password", role: "attendee" }
    });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error.code, "EMAIL_TAKEN");
  });
});

test("unknown email and wrong password have the same credential error", async () => {
  const { server } = createTestServer();
  await withServer(server, async (baseUrl) => {
    await signup(baseUrl, "known@example.test");
    const wrongPassword = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "known@example.test", password: "incorrect-password" }
    });
    const unknownEmail = await requestJson(baseUrl, "/api/auth/login", {
      method: "POST",
      body: { email: "unknown@example.test", password: "incorrect-password" }
    });

    assert.equal(wrongPassword.status, 401);
    const wrongPasswordBody = await wrongPassword.json();
    const unknownEmailBody = await unknownEmail.json();
    assert.deepEqual(wrongPasswordBody, unknownEmailBody);
    assert.equal(wrongPasswordBody.error.code, "INVALID_CREDENTIALS");
  });
});

test("bad and expired bearer tokens are rejected as unauthenticated", async () => {
  const { authService, server } = createTestServer();
  await withServer(server, async (baseUrl) => {
    for (const token of ["not.a.token", "edited.token.signature"]) {
      const badToken = await requestJson(baseUrl, "/api/auth/me", { token });
      assert.equal(badToken.status, 401);
      assert.equal((await badToken.json()).error.code, "UNAUTHENTICATED");
    }
    const unsupportedAlgorithmToken = [
      Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: "forged-user" })).toString("base64url"),
      "unsigned"
    ].join(".");
    const unsupportedAlgorithm = await requestJson(baseUrl, "/api/auth/me", {
      token: unsupportedAlgorithmToken
    });
    assert.equal(unsupportedAlgorithm.status, 401);
    assert.equal((await unsupportedAlgorithm.json()).error.code, "UNAUTHENTICATED");

    const expiredToken = signToken({
      sub: "expired-user",
      email: "expired@example.test",
      role: "attendee"
    }, TEST_SECRET, { now: Date.now() - 10_000, expiresInSeconds: 1 });
    assert.throws(() => authService.verifyAccessToken(expiredToken), /Invalid token/);
    const expired = await requestJson(baseUrl, "/api/auth/me", { token: expiredToken });
    assert.equal(expired.status, 401);
    assert.equal((await expired.json()).error.code, "UNAUTHENTICATED");
  });
});

test("role checks block attendees from organizer routes and organizers from other events", async () => {
  const { server } = createTestServer();
  await withServer(server, async (baseUrl) => {
    const organizerA = await signup(baseUrl, "organizer-a@example.test", "organizer");
    const organizerB = await signup(baseUrl, "organizer-b@example.test", "organizer");
    const attendee = await signup(baseUrl, "attendee-role@example.test");

    const attendeeCreate = await requestJson(baseUrl, "/api/events", {
      method: "POST",
      token: attendee.token,
      body: { title: "Not allowed", city: "Lagos", venue: "Hall", date: "2027-07-01" }
    });
    assert.equal(attendeeCreate.status, 403);
    assert.equal((await attendeeCreate.json()).error.code, "FORBIDDEN");

    const created = await requestJson(baseUrl, "/api/events", {
      method: "POST",
      token: organizerA.token,
      body: { title: "Owned Event", city: "Lagos", venue: "Hall", date: "2027-07-01" }
    });
    const event = await created.json();

    const unauthorizedEdit = await requestJson(baseUrl, `/api/events/${event.id}/tiers`, {
      method: "POST",
      token: organizerB.token,
      body: { name: "General", priceCents: 500, capacity: 4 }
    });
    assert.equal(unauthorizedEdit.status, 403);
    assert.equal((await unauthorizedEdit.json()).error.code, "FORBIDDEN");
  });
});

test("attendees can only read their own bookings", async () => {
  const { server } = createTestServer();
  await withServer(server, async (baseUrl) => {
    const organizer = await signup(baseUrl, "booking-organizer@example.test", "organizer");
    const attendeeA = await signup(baseUrl, "booking-a@example.test");
    const attendeeB = await signup(baseUrl, "booking-b@example.test");
    const eventResponse = await requestJson(baseUrl, "/api/events", {
      method: "POST",
      token: organizer.token,
      body: { title: "Ticketed Event", city: "Abuja", venue: "Arena", date: "2027-07-01" }
    });
    const event = await eventResponse.json();
    const tierResponse = await requestJson(baseUrl, `/api/events/${event.id}/tiers`, {
      method: "POST",
      token: organizer.token,
      body: { name: "General", priceCents: 1200, capacity: 5 }
    });
    const tier = await tierResponse.json();
    await requestJson(baseUrl, `/api/events/${event.id}/publish`, {
      method: "POST",
      token: organizer.token
    });
    const bookingResponse = await requestJson(baseUrl, "/api/bookings", {
      method: "POST",
      token: attendeeA.token,
      body: { eventId: event.id, tierId: tier.id, quantity: 1 }
    });
    const booking = await bookingResponse.json();

    const ownBooking = await requestJson(baseUrl, `/api/bookings/${booking.reference}`, {
      token: attendeeA.token
    });
    assert.equal(ownBooking.status, 200);
    assert.equal((await ownBooking.json()).userId, attendeeA.user.id);

    const privateBooking = await requestJson(baseUrl, `/api/bookings/${booking.reference}`, {
      token: attendeeB.token
    });
    assert.equal(privateBooking.status, 404);
    assert.equal((await privateBooking.json()).error.code, "NOT_FOUND");

    const ownList = await requestJson(baseUrl, "/api/bookings", { token: attendeeB.token });
    assert.deepEqual(await ownList.json(), []);
  });
});
