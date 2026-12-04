import { mockEvents } from "./mockData.js";

const wait = () => new Promise((resolve) => setTimeout(resolve, 100));

function cheapestPrice(event) {
  if (!event.tiers.length) return Infinity;
  return Math.min(...event.tiers.map((tier) => tier.priceCents));
}

export async function listEvents(criteria = {}) {
  await wait();
  const query = (criteria.q ?? "").trim().toLowerCase();
  const city = (criteria.city ?? "").trim().toLowerCase();
  let events = mockEvents.filter((event) => event.published);

  if (query) {
    events = events.filter((event) =>
      event.title.toLowerCase().includes(query) || event.venue.toLowerCase().includes(query)
    );
  }
  if (city) {
    events = events.filter((event) => event.city.toLowerCase() === city);
  }
  if (criteria.maxPriceCents !== undefined) {
    events = events.filter((event) => cheapestPrice(event) <= criteria.maxPriceCents);
  }
  if (criteria.onlyAvailable) {
    events = events.filter((event) => event.tiers.some((tier) => tier.available > 0));
  }

  const sortBy = criteria.sortBy ?? "date";
  return events
    .slice()
    .sort((left, right) => {
      if (sortBy === "price") return cheapestPrice(left) - cheapestPrice(right);
      if (sortBy === "availability") {
        const leftSeats = left.tiers.reduce((sum, tier) => sum + tier.available, 0);
        const rightSeats = right.tiers.reduce((sum, tier) => sum + tier.available, 0);
        return rightSeats - leftSeats;
      }
      return left.date.localeCompare(right.date);
    });
}

export async function getEvent(eventId) {
  await wait();
  const event = mockEvents.find((candidate) => candidate.id === eventId);
  return event ? structuredClone(event) : null;
}

export async function createBooking({ eventId, tierId, quantity }) {
  await wait();
  const event = mockEvents.find((candidate) => candidate.id === eventId);
  const tier = event?.tiers.find((candidate) => candidate.id === tierId);
  if (!tier) {
    const error = new Error("Tier was not found");
    error.code = "NOT_FOUND";
    throw error;
  }
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    const error = new Error("Ticket quantity must be a whole number from 1 to 10");
    error.code = "VALIDATION";
    throw error;
  }
  if (quantity > tier.available) {
    const error = new Error(`Only ${tier.available} tickets remain in ${tier.name}`);
    error.code = "SOLD_OUT";
    throw error;
  }

  tier.available -= quantity;
  tier.sold += quantity;
  const referenceBytes = new Uint8Array(4);
  crypto.getRandomValues(referenceBytes);
  const referenceSuffix = [...referenceBytes]
    .map((byte) => byte.toString(36).padStart(2, "0"))
    .join("")
    .toUpperCase()
    .slice(0, 5);

  return {
    id: `booking-${Date.now()}-${tierId}`,
    reference: `MCK${referenceSuffix}`,
    eventId,
    tierId,
    userId: "attendee-mock",
    quantity,
    totalCents: tier.priceCents * quantity,
    status: "pending"
  };
}

export async function pay(reference, options = {}) {
  await wait();
  if (options.decline === true) {
    const error = new Error("Payment was declined");
    error.code = "PAYMENT_DECLINED";
    throw error;
  }
  return { reference, status: "paid" };
}
