import { DomainError } from "../domain/errors.js";
import { requireRole, requireUser } from "./guards.js";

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

export function registerApiRoutes(
  router,
  eventService,
  bookingService,
  authService,
  waitlistService,
  checkinService,
  checkinRateLimiter
) {
  const signedInUser = (request) => requireUser(request, authService.verifyAccessToken);

  router.post("/api/events", async ({ request, body }) => ({
    status: 201,
    body: await eventService.createEvent(
      body,
      requireRole(signedInUser(request), "organizer").id
    )
  }));

  router.post("/api/events/:id/tiers", async ({ request, params, body }) => ({
    status: 201,
    body: await eventService.addTier(
      params.id,
      body,
      requireRole(signedInUser(request), "organizer").id
    )
  }));

  router.post("/api/events/:id/publish", async ({ request, params }) => ({
    status: 200,
    body: await eventService.publishEvent(
      params.id,
      requireRole(signedInUser(request), "organizer").id
    )
  }));

  router.post("/api/events/:id/unpublish", async ({ request, params }) => ({
    status: 200,
    body: await eventService.unpublishEvent(
      params.id,
      requireRole(signedInUser(request), "organizer").id
    )
  }));

  router.get("/api/events/:id", async ({ params }) => ({
    status: 200,
    body: await eventService.getEvent(params.id)
  }));

  router.get("/api/organizer/events", async ({ request }) => ({
    status: 200,
    body: await eventService.listOrganizerEvents(
      requireRole(signedInUser(request), "organizer").id
    )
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
    body: await bookingService.bookTickets(
      body,
      requireRole(signedInUser(request), "attendee").id
    )
  }));

  router.get("/api/bookings", async ({ request }) => ({
    status: 200,
    body: await Promise.all((await bookingService.listBookingsForUser(
      requireRole(signedInUser(request), "attendee").id
    )).map(async (booking) => booking.status === "paid" && checkinService
      ? { ...booking, ticketCode: checkinService.issueTicketCode(booking.reference) }
      : booking))
  }));

  router.get("/api/bookings/:reference", async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getBookingForUser(
      params.reference,
      requireRole(signedInUser(request), "attendee").id
    )
  }));

  router.post("/api/bookings/:reference/pay", async ({ request, params, body }) => ({
    status: 200,
    body: await bookingService.payBooking(
      params.reference,
      requireRole(signedInUser(request), "attendee").id,
      body === undefined ? {} : body
    )
  }));

  router.post("/api/bookings/:reference/cancel", async ({ request, params }) => ({
    status: 200,
    body: await bookingService.cancelBooking(
      params.reference,
      requireRole(signedInUser(request), "attendee").id
    )
  }));

  router.get("/api/bookings/:reference/cancellation-quote", async ({ request, params }) => ({
    status: 200,
    body: await bookingService.getCancellationQuoteForUser(
      params.reference,
      requireRole(signedInUser(request), "attendee").id
    )
  }));

  if (waitlistService) {
    router.post("/api/waitlist", async ({ request, body }) => ({
      status: 201,
      body: await waitlistService.join(
        body,
        requireRole(signedInUser(request), "attendee").id
      )
    }));

    router.get("/api/waitlist/offers", async ({ request }) => ({
      status: 200,
      body: await waitlistService.listOffersForUser(
        requireRole(signedInUser(request), "attendee").id
      )
    }));

    router.post("/api/waitlist/offers/:id/accept", async ({ request, params }) => ({
      status: 200,
      body: await waitlistService.accept(
        params.id,
        requireRole(signedInUser(request), "attendee").id
      )
    }));
  }

  if (checkinService) {
    router.post("/api/checkin", async ({ request, body }) => {
      checkinRateLimiter?.consume(request.socket?.remoteAddress ?? "unknown");
      requireRole(signedInUser(request), "staff");
      return {
        status: 200,
        body: await checkinService.checkIn(body?.code, { eventId: body?.eventId })
      };
    });
  }
}
