import { DomainError } from "../domain/errors.js";
import { verifyTicketToken, signTicketToken } from "../lib/ticketToken.js";

export function createCheckinService(repository, {
  secret = process.env.TICKET_TOKEN_SECRET,
  now = () => Date.now()
} = {}) {
  if (!repository || typeof repository.checkInBooking !== "function") {
    throw new TypeError("A repository with atomic check-in support is required");
  }
  if (typeof secret !== "string" || secret.length < 32) {
    throw new TypeError("TICKET_TOKEN_SECRET must be set to at least 32 characters");
  }
  if (process.env.JWT_SECRET && secret === process.env.JWT_SECRET) {
    throw new TypeError("TICKET_TOKEN_SECRET must be different from JWT_SECRET");
  }
  if (typeof now !== "function") {
    throw new TypeError("Check-in clock must be a function");
  }

  return {
    issueTicketCode(reference, issuedAt) {
      return signTicketToken(reference, secret, { issuedAt });
    },

    async checkIn(code, { eventId } = {}) {
      if (typeof eventId !== "string" || eventId.trim() === "") {
        throw new DomainError("Event ID is required for check-in", "VALIDATION");
      }
      const { reference } = verifyTicketToken(code, secret);
      const result = await repository.checkInBooking(reference, now(), eventId.trim());
      if (result?.checkedIn) {
        return {
          reference,
          checkedInAt: result.checkedInAt
        };
      }
      if (result?.duplicate) {
        throw new DomainError(
          `Ticket was already checked in at ${new Date(result.checkedInAt).toISOString()}`,
          "DUPLICATE"
        );
      }
      if (result?.invalidStatus) {
        throw new DomainError(
          "Cancelled or refunded tickets cannot be checked in",
          "BOOKING_NOT_ELIGIBLE"
        );
      }
      throw new DomainError("Ticket code is invalid", "INVALID");
    }
  };
}
