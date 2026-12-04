import { getToken } from "./session.js";

async function request(path, { method = "GET", body, authenticated = false } = {}) {
  const headers = {};
  if (body !== undefined) {
    headers["content-type"] = "application/json";
  }
  if (authenticated) {
    const token = getToken();
    if (token) {
      headers.authorization = `Bearer ${token}`;
    }
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const result = await response.json();
  if (!response.ok) {
    const error = new Error(result?.error?.message ?? "The request could not be completed.");
    error.code = result?.error?.code ?? "REQUEST_FAILED";
    error.status = response.status;
    throw error;
  }
  return result;
}

function queryString(criteria) {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(criteria)) {
    if (value !== undefined && value !== null && value !== "") {
      params.set(key, String(value));
    }
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

export function listEvents(criteria = {}) {
  return request(`/api/events${queryString(criteria)}`);
}

export function getEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}`);
}

export function signup(credentials) {
  return request("/api/auth/signup", { method: "POST", body: credentials });
}

export function login(credentials) {
  return request("/api/auth/login", { method: "POST", body: credentials });
}

export function getCurrentUser() {
  return request("/api/auth/me", { authenticated: true });
}

export function createBooking(booking) {
  return request("/api/bookings", { method: "POST", body: booking, authenticated: true });
}

export function listBookings() {
  return request("/api/bookings", { authenticated: true });
}

export function pay(reference, options = {}) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/pay`, {
    method: "POST",
    body: options,
    authenticated: true
  });
}

export function cancelBooking(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancel`, {
    method: "POST",
    authenticated: true
  });
}

export function getCancellationQuote(reference) {
  return request(`/api/bookings/${encodeURIComponent(reference)}/cancellation-quote`, {
    authenticated: true
  });
}

export function joinWaitlist(entry) {
  return request("/api/waitlist", {
    method: "POST",
    body: entry,
    authenticated: true
  });
}

export function listWaitlistOffers() {
  return request("/api/waitlist/offers", { authenticated: true });
}

export function acceptWaitlistOffer(offerId) {
  return request(`/api/waitlist/offers/${encodeURIComponent(offerId)}/accept`, {
    method: "POST",
    authenticated: true
  });
}

export function checkInTicket(code, eventId) {
  return request("/api/checkin", {
    method: "POST",
    body: { code, ...(eventId ? { eventId } : {}) },
    authenticated: true
  });
}

export function listOrganizerEvents() {
  return request("/api/organizer/events", { authenticated: true });
}

export function createEvent(event) {
  return request("/api/events", { method: "POST", body: event, authenticated: true });
}

export function createTier(eventId, tier) {
  return request(`/api/events/${encodeURIComponent(eventId)}/tiers`, {
    method: "POST",
    body: tier,
    authenticated: true
  });
}

export function publishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/publish`, {
    method: "POST",
    authenticated: true
  });
}

export function unpublishEvent(eventId) {
  return request(`/api/events/${encodeURIComponent(eventId)}/unpublish`, {
    method: "POST",
    authenticated: true
  });
}
