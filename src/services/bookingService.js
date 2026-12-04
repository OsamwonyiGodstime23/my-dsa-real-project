import { assertTransition } from "../domain/bookingStateMachine.js";
import { DomainError } from "../domain/errors.js";
import { newId, newReference } from "../domain/ids.js";
import { calculateRefund } from "../domain/refundPolicy.js";
import { createClock } from "../lib/clock.js";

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
    throw new DomainError(`Booking ${booking.reference} was not found`, "NOT_FOUND");
  }
}

const DEFAULT_BOOKING_HOLD_MS = 10 * 60 * 1000;

export function createBookingService(
  repository,
  paymentGateway,
  {
    clock = createClock(),
    bookingHoldMs = DEFAULT_BOOKING_HOLD_MS,
    seatService,
    waitlistService
  } = {}
) {
  if (!Number.isSafeInteger(bookingHoldMs) || bookingHoldMs <= 0) {
    throw new TypeError("Booking hold duration must be a positive whole number of milliseconds");
  }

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
        refundCents: 0,
        cancellationReason: null,
        createdAt: clock.now(),
        status: "pending"
      };
      if (!(await repository.reserveSeats(tier.id, quantity))) {
        throw new DomainError(`Not enough tickets remain in ${tier.name}`, "SOLD_OUT");
      }
      return repository.createBooking(booking);
    },

    async getBookingForUser(reference, userId) {
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      return booking;
    },

    async listBookingsForUser(userId) {
      return repository.listBookingsByUser(requireText(userId, "User id"));
    },

    async payBooking(reference, userId, options = {}) {
      requireRecord(options, "Payment options");
      if (options.decline !== undefined && typeof options.decline !== "boolean") {
        throw new DomainError("decline must be a boolean", "VALIDATION");
      }
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      if (booking.status === "cancelled" && booking.cancellationReason === "expired") {
        throw new DomainError("The unpaid booking has expired", "BOOKING_EXPIRED");
      }
      if (
        booking.status === "pending" &&
        clock.now() - booking.createdAt >= bookingHoldMs
      ) {
        await this.expirePendingBooking(booking.reference);
        throw new DomainError("The unpaid booking has expired", "BOOKING_EXPIRED");
      }
      assertTransition(booking.status, "paid");

      const result = await paymentGateway.charge({ decline: options.decline === true });
      if (!result.success) {
        throw new DomainError("Payment was declined", "PAYMENT_DECLINED");
      }

      const paidBooking = await repository.compareAndSetBookingStatus(
        booking.reference,
        "pending",
        "paid",
        0
      );
      if (!paidBooking) {
        const currentBooking = await findBooking(repository, reference);
        if (currentBooking.status === "cancelled" && currentBooking.cancellationReason === "expired") {
          throw new DomainError("The unpaid booking has expired", "BOOKING_EXPIRED");
        }
        assertTransition(currentBooking.status, "paid");
      }
      return paidBooking;
    },

    async getCancellationQuoteForUser(reference, userId) {
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      if (booking.status === "pending") {
        return {
          reference: booking.reference,
          amountCents: booking.totalCents,
          refundCents: 0,
          status: booking.status
        };
      }
      if (booking.status !== "paid") {
        assertTransition(booking.status, "cancelled");
      }
      const event = await repository.getEvent(booking.eventId);
      if (!event) {
        throw new DomainError(`Event ${booking.eventId} was not found`, "NOT_FOUND");
      }
      return {
        reference: booking.reference,
        amountCents: booking.totalCents,
        refundCents: calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.date,
          now: clock.now()
        }),
        status: booking.status
      };
    },

    async cancelBooking(reference, userId) {
      const booking = await findBooking(repository, reference);
      requireOwner(booking, userId);
      if (booking.status !== "pending" && booking.status !== "paid") {
        assertTransition(booking.status, "cancelled");
      }
      assertTransition(booking.status, "cancelled");
      const previousStatus = booking.status;

      let refundCents = 0;
      if (previousStatus === "paid") {
        const event = await repository.getEvent(booking.eventId);
        if (!event) {
          throw new DomainError(`Event ${booking.eventId} was not found`, "NOT_FOUND");
        }
        refundCents = calculateRefund({
          amountCents: booking.totalCents,
          startsAt: event.date,
          now: clock.now()
        });
      }

      const nextStatus = previousStatus === "paid" && refundCents > 0
        ? "refunded"
        : "cancelled";
      assertTransition(previousStatus, nextStatus);
      const cancelled = await repository.cancelBookingAndReleaseSeats(
        booking.reference,
        previousStatus,
        nextStatus,
        refundCents,
        previousStatus === "pending" ? "user" : null
      );
      if (!cancelled) {
        const currentBooking = await findBooking(repository, reference);
        assertTransition(currentBooking.status, "cancelled");
      }

      if (previousStatus === "paid") {
        const refundResult = await paymentGateway.refund({
          reference: booking.reference,
          amountCents: refundCents
        });
        if (!refundResult.success) {
          throw new DomainError("The refund could not be completed", "REFUND_FAILED");
        }
      }
      if (seatService && waitlistService) {
        await waitlistService.offerAvailable(booking.tierId);
      }
      return cancelled;
    },

    async expirePendingBooking(reference, now = clock.now()) {
      const booking = await repository.getBookingByReference(reference);
      if (
        !booking ||
        booking.status !== "pending" ||
        now - booking.createdAt < bookingHoldMs
      ) {
        return null;
      }
      const expired = await repository.cancelBookingAndReleaseSeats(
        booking.reference,
        "pending",
        "cancelled",
        0,
        "expired"
      );
      if (expired && seatService && waitlistService) {
        await waitlistService.offerAvailable(booking.tierId);
      }
      return expired;
    },

    async expirePendingBookings(now = clock.now()) {
      const bookings = await repository.listBookings();
      const expired = [];
      for (const booking of bookings) {
        if (await this.expirePendingBooking(booking.reference, now)) {
          expired.push(booking.reference);
        }
      }
      return expired;
    }
  };
}
