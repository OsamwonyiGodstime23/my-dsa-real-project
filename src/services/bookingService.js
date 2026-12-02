import { assertTransition } from "../domain/bookingStateMachine.js";
import { DomainError } from "../domain/errors.js";
import { newId, newReference } from "../domain/ids.js";

function requireRecord(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError(`${label} must be an object`, "VALIDATION");
  }
}

function requireText(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${label} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

async function findBooking(repository, reference) {
  const bookingReference = requireText(reference, "Booking reference");
  const booking = await repository.getBookingByReference(bookingReference);
  if (!booking) {
    throw new DomainError(`Booking ${bookingReference} was not found`, "NOT_FOUND");
  }
  return booking;
}

function requireOwner(booking, userId) {
  const callerId = requireText(userId, "User id");
  if (booking.userId !== callerId) {
    throw new DomainError("Only the person who made this booking can use it", "FORBIDDEN");
  }
}

export function createBookingService(repository, paymentGateway) {
  return {
    async bookTickets(input, userId) {
      requireRecord(input, "Booking");
      const callerId = requireText(userId, "User id");
      const eventId = requireText(input.eventId, "Event id");
      const tierId = requireText(input.tierId, "Tier id");
      const quantity = input.quantity;
      if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
        throw new DomainError("Ticket quantity must be a whole number from 1 to 10", "VALIDATION");
      }

      const event = await repository.getEvent(eventId);
      if (!event) {
        throw new DomainError(`Event ${eventId} was not found`, "NOT_FOUND");
      }
      if (!event.published) {
        throw new DomainError("Event must be published before tickets can be booked", "INVALID_STATE");
      }
      const tier = await repository.getTier(tierId);
      if (!tier || tier.eventId !== event.id) {
        throw new DomainError(`Tier ${tierId} was not found`, "NOT_FOUND");
      }
      if (quantity > tier.available) {
        throw new DomainError(`Only ${tier.available} tickets remain in ${tier.name}`, "SOLD_OUT");
      }

      const totalCents = tier.priceCents * quantity;
      if (!Number.isSafeInteger(totalCents)) {
        throw new DomainError("Booking total exceeds the safe whole-cents range", "VALIDATION");
      }

      let reference;
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const candidate = newReference();
        if (!(await repository.getBookingByReference(candidate))) {
          reference = candidate;
          break;
        }
      }
      if (reference === undefined) {
        throw new DomainError("Could not generate a unique booking reference", "ID_GENERATION");
      }

      const booking = {
        id: newId(),
        reference,
        eventId: event.id,
        tierId: tier.id,
        userId: callerId,
        quantity,
        totalCents,
        status: "pending"
      };
      tier.available -= quantity;
      tier.sold += quantity;
      await repository.saveTier(tier);
      return repository.createBooking(booking);
    },

    async payBooking(reference, userId, options = {}) {
      requireRecord(options, "Payment options");
      if (options.decline !== undefined && typeof options.decline !== "boolean") {
        throw new DomainError("decline must be a boolean", "VALIDATION");
      }
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      assertTransition(booking.status, "paid");

      const result = await paymentGateway.charge({ decline: options.decline === true });
      if (!result.success) {
        throw new DomainError("Payment was declined", "PAYMENT_DECLINED");
      }

      booking.status = "paid";
      await repository.saveBooking(booking);
      return booking;
    },

    async cancelBooking(reference, userId) {
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      if (booking.status !== "pending") {
        throw new DomainError("Only unpaid bookings can be cancelled in this build", "INVALID_TRANSITION");
      }
      assertTransition(booking.status, "cancelled");
      const tier = await repository.getTier(booking.tierId);
      if (!tier) {
        throw new DomainError(`Tier ${booking.tierId} was not found`, "NOT_FOUND");
      }
      if (tier.available + booking.quantity > tier.capacity) {
        throw new DomainError("Cancelling this booking would exceed tier capacity", "CONFLICT");
      }

      tier.available += booking.quantity;
      tier.sold -= booking.quantity;
      booking.status = "cancelled";
      await repository.saveTier(tier);
      return repository.saveBooking(booking);
    }
  };
}
