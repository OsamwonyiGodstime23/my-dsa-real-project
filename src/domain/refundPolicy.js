import { parseIsoDate } from "./dates.js";
import { DomainError } from "./errors.js";

const DAY_MS = 24 * 60 * 60 * 1000;

export function calculateRefund({ amountCents, startsAt, now }) {
  if (!Number.isSafeInteger(amountCents) || amountCents < 0) {
    throw new DomainError("Refund amount must be a non-negative whole number of cents", "VALIDATION");
  }
  if (!Number.isSafeInteger(now)) {
    throw new DomainError("Current time must be a whole number of milliseconds", "VALIDATION");
  }

  const startTime = parseIsoDate(startsAt, "Event start").timestamp;
  if (now >= startTime) {
    throw new DomainError("The event has already started", "EVENT_STARTED");
  }

  const timeUntilStart = startTime - now;
  if (timeUntilStart >= 7 * DAY_MS) {
    return Math.floor(amountCents);
  }
  if (timeUntilStart >= 2 * DAY_MS) {
    return Math.floor(amountCents * 0.5);
  }
  return 0;
}
