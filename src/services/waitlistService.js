import { DomainError } from "../domain/errors.js";
import { newId, newReference } from "../domain/ids.js";
import { createClock } from "../lib/clock.js";

const DEFAULT_OFFER_DURATION_MS = 10 * 60 * 1000;

function requireText(value, label) {
  if (typeof value !== "string" || value.trim() === "") {
    throw new DomainError(`${label} must be a non-empty string`, "VALIDATION");
  }
  return value.trim();
}

function requireQuantity(quantity) {
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 10) {
    throw new DomainError("Waitlist quantity must be a whole number from 1 to 10", "VALIDATION");
  }
}

function requireRecord(value, label) {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new DomainError(`${label} must be an object`, "VALIDATION");
  }
}

export function createWaitlistService(
  repository,
  seatService,
  { clock = createClock(), offerDurationMs = DEFAULT_OFFER_DURATION_MS } = {}
) {
  if (!Number.isSafeInteger(offerDurationMs) || offerDurationMs <= 0) {
    throw new TypeError("Waitlist offer duration must be a positive whole number of milliseconds");
  }

  async function expireOffer(offerId, now = clock.now()) {
    const expiredOffer = await repository.expireWaitlistOffer(offerId, now);
    if (!expiredOffer) {
      return false;
    }
    await seatService.release(expiredOffer.tierId, expiredOffer.quantity);
    await offerAvailable(expiredOffer.tierId);
    return true;
  }

  async function offerAvailable(tierId) {
    const offers = [];
    while (true) {
      const tier = await repository.getTier(tierId);
      if (!tier || tier.available < 1) {
        return offers;
      }

      const [first] = await repository.listWaitlistEntries(tierId);
      if (!first || first.quantity > tier.available) {
        return offers;
      }

      await seatService.reserve(tierId, first.quantity);
      const now = clock.now();
      const offer = {
        id: newId(),
        entryId: first.id,
        eventId: first.eventId,
        tierId,
        userId: first.userId,
        quantity: first.quantity,
        createdAt: now,
        expiresAt: now + offerDurationMs,
        status: "active"
      };
      try {
        const created = await repository.createWaitlistOffer(offer);
        if (!created) {
          await seatService.release(tierId, first.quantity);
          continue;
        }
        offers.push(created);
      } catch (error) {
        await seatService.release(tierId, first.quantity);
        throw error;
      }
    }
  }

  return {
    async join(input, userId) {
      requireRecord(input, "Waitlist entry");
      const { eventId, tierId, quantity = 1 } = input;
      const eventKey = requireText(eventId, "Event id");
      const tierKey = requireText(tierId, "Tier id");
      const callerId = requireText(userId, "User id");
      requireQuantity(quantity);
      const event = await repository.getEvent(eventKey);
      const tier = await repository.getTier(tierKey);
      if (!event || !tier || tier.eventId !== event.id) {
        throw new DomainError("Event or ticket tier was not found", "NOT_FOUND");
      }
      if (tier.available > 0) {
        throw new DomainError("Waitlists are only available for sold-out tiers", "NOT_SOLD_OUT");
      }

      const entry = {
        id: newId(),
        eventId: event.id,
        tierId: tier.id,
        userId: callerId,
        quantity,
        createdAt: clock.now(),
        status: "waiting"
      };
      try {
        return await repository.createWaitlistEntry(entry);
      } catch (error) {
        if (error?.code === "ERR_SQLITE_CONSTRAINT_UNIQUE") {
          throw new DomainError("You are already on this tier's waitlist", "ALREADY_ON_WAITLIST");
        }
        throw error;
      }
    },

    offerAvailable,

    async listOffersForUser(userId) {
      const offers = await repository.listActiveWaitlistOffers(requireText(userId, "User id"));
      return Promise.all(offers.map(async (offer) => ({
        ...offer,
        event: await repository.getEvent(offer.eventId),
        tier: await repository.getTier(offer.tierId)
      })));
    },

    async accept(offerId, userId) {
      const callerId = requireText(userId, "User id");
      const offerKey = requireText(offerId, "Offer id");
      const offer = await repository.getWaitlistOffer(offerKey);
      if (!offer || offer.userId !== callerId) {
        throw new DomainError("Waitlist offer was not found", "NOT_FOUND");
      }
      const now = clock.now();
      if (offer.expiresAt <= now) {
        await expireOffer(offer.id, now);
        throw new DomainError("The waitlist offer has expired", "OFFER_EXPIRED");
      }

      const tier = await repository.getTier(offer.tierId);
      if (!tier) {
        throw new DomainError("Ticket tier was not found", "NOT_FOUND");
      }
      const booking = {
        id: newId(),
        reference: newReference(),
        eventId: offer.eventId,
        tierId: offer.tierId,
        userId: callerId,
        quantity: offer.quantity,
        totalCents: tier.priceCents * offer.quantity,
        refundCents: 0,
        createdAt: now,
        status: "pending"
      };
      const accepted = await repository.acceptWaitlistOffer(offer.id, callerId, booking, now);
      if (accepted) {
        return accepted;
      }
      const currentOffer = await repository.getWaitlistOffer(offer.id);
      if (currentOffer?.status === "active" && currentOffer.expiresAt <= clock.now()) {
        await expireOffer(currentOffer.id);
        throw new DomainError("The waitlist offer has expired", "OFFER_EXPIRED");
      }
      throw new DomainError("Waitlist offer is no longer available", "INVALID_TRANSITION");
    },

    async expireOffers(now = clock.now()) {
      const offers = await repository.listActiveWaitlistOffers();
      const expired = [];
      for (const offer of offers) {
        if (offer.expiresAt <= now && await expireOffer(offer.id, now)) {
          expired.push(offer.id);
        }
      }
      return expired;
    }
  };
}
