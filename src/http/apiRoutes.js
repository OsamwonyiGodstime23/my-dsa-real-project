import { DomainError } from "../domain/errors.js";

function requireUserId(request) {
  const userId = request.headers["x-user-id"];
  if (typeof userId !== "string" || userId.trim() === "") {
    throw new DomainError("The x-user-id header is required", "UNAUTHENTICATED");
  }
  return userId.trim();
}

function parseQueryInteger(value, label) {
  if (value === null) {
    return undefined;
  }
  if (!/^\d+$/.test(value)) {
    throw new DomainError(`${label} must be a non-negative whole number`, "VALIDATION");
  }
  const number = Number(value);
  if (!Number.isSafeInteger(number)) {
    throw new DomainError(`${label} must be a non-negative whole number`, "VALIDATION");
  }
  return number;
}

function parseQueryBoolean(value, label) {
  if (value === null) {
    return undefined;
  }
  if (value === "true") return true;
  if (value === "false") return false;
  throw new DomainError(`${label} must be true or false`, "VALIDATION");
}

export function registerApiRoutes(router, eventService, bookingService) {
  router.post("/api/events", async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(body, requireUserId(request))
  }));

  router.post("/api/events/:id/tiers", async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(params.id, body, requireUserId(request))
  }));

  router.post("/api/events/:id/publish", async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(params.id, requireUserId(request))
  }));

  router.post("/api/events/:id/unpublish", async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(params.id, requireUserId(request))
  }));

  router.get("/api/events", async ({ url }) => {
    const criteria = {
      q: url.searchParams.get("q") ?? undefined,
      city: url.searchParams.get("city") ?? undefined,
      from: url.searchParams.get("from") ?? undefined,
      to: url.searchParams.get("to") ?? undefined,
      maxPriceCents: parseQueryInteger(url.searchParams.get("maxPriceCents"), "maxPriceCents"),
      onlyAvailable: parseQueryBoolean(url.searchParams.get("onlyAvailable"), "onlyAvailable")
    };
    const sortBy = url.searchParams.get("sortBy") ?? "date";
    return { status: 200, body: await eventService.listEvents(criteria, sortBy) };
  });

  router.post("/api/bookings", async ({ request, body }) => ({
    status: 201,
    body: await bookingService.bookTickets(body, requireUserId(request))
  }));

  router.post("/api/bookings/:reference/pay", async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.payBooking(
      params.reference,
      requireUserId(request),
      body === undefined ? {} : body
    )
  }));

  router.post("/api/bookings/:reference/cancel", async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancelBooking(params.reference, requireUserId(request))
  }));
}
