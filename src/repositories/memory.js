export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();
  const users = new Map();
  const waitlistEntries = new Map();
  const waitlistOffers = new Map();

  return {
    async createEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async createUser(user) {
      if (Array.from(users.values()).some((saved) => saved.email === user.email)) {
        const error = new Error("UNIQUE constraint failed: users.email");
        error.code = "ERR_SQLITE_CONSTRAINT_UNIQUE";
        throw error;
      }
      users.set(user.id, user);
      return user;
    },

    async getUserByEmail(email) {
      return Array.from(users.values()).find((user) => user.email === email) ?? null;
    },

    async getUserById(id) {
      return users.get(id) ?? null;
    },

    async getEvent(id) {
      return events.get(id) ?? null;
    },

    async listEvents() {
      return Array.from(events.values());
    },

    async listEventsByOrganizer(organizerId) {
      return Array.from(events.values()).filter((event) => event.organizerId === organizerId);
    },

    async saveEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async createTier(tier) {
      tiers.set(tier.id, tier);
      return tier;
    },

    async getTier(id) {
      return tiers.get(id) ?? null;
    },

    async reserveSeats(id, quantity) {
      const tier = tiers.get(id);
      if (!tier || quantity > tier.available) {
        return false;
      }
      tier.available -= quantity;
      tier.sold += quantity;
      return true;
    },

    async releaseSeats(id, quantity) {
      const tier = tiers.get(id);
      if (!tier || quantity > tier.sold) {
        return false;
      }
      tier.sold -= quantity;
      tier.available += quantity;
      return true;
    },

    async listTiersForEvent(eventId) {
      return Array.from(tiers.values()).filter((tier) => tier.eventId === eventId);
    },

    async saveTier(tier) {
      tiers.set(tier.id, tier);
      return tier;
    },

    async createBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },

    async compareAndSetBookingStatus(
      reference,
      expectedStatus,
      nextStatus,
      refundCents = 0,
      cancellationReason = null
    ) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return null;
      }
      booking.status = nextStatus;
      booking.refundCents = refundCents;
      booking.cancellationReason = cancellationReason;
      return booking;
    },

    async cancelBookingAndReleaseSeats(
      reference,
      expectedStatus,
      nextStatus,
      refundCents = 0,
      cancellationReason = null
    ) {
      const booking = bookings.get(reference);
      if (!booking || booking.status !== expectedStatus) {
        return null;
      }
      const tier = tiers.get(booking.tierId);
      if (!tier || booking.quantity > tier.sold) {
        return null;
      }
      tier.sold -= booking.quantity;
      tier.available += booking.quantity;
      booking.status = nextStatus;
      booking.refundCents = refundCents;
      booking.cancellationReason = cancellationReason;
      return booking;
    },

    async getBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async checkInBooking(reference, checkedInAt, eventId) {
      const booking = bookings.get(reference);
      if (!booking || (eventId !== undefined && booking.eventId !== eventId)) {
        return null;
      }
      if (booking.checkedInAt !== undefined && booking.checkedInAt !== null) {
        return { duplicate: true, checkedInAt: booking.checkedInAt };
      }
      if (booking.status !== "paid") {
        return { invalidStatus: true };
      }
      booking.checkedInAt = checkedInAt;
      return { checkedIn: true, checkedInAt };
    },

    async saveBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },

    async listBookings() {
      return Array.from(bookings.values());
    },

    async listBookingsByUser(userId) {
      return Array.from(bookings.values()).filter((booking) => booking.userId === userId);
    },

    async createWaitlistEntry(entry) {
      const duplicate = Array.from(waitlistEntries.values()).some((saved) =>
        saved.tierId === entry.tierId &&
        saved.userId === entry.userId &&
        (saved.status === "waiting" || saved.status === "offered")
      );
      if (duplicate) {
        const error = new Error("Waitlist entry already exists");
        error.code = "ERR_SQLITE_CONSTRAINT_UNIQUE";
        throw error;
      }
      waitlistEntries.set(entry.id, entry);
      return entry;
    },

    async getWaitlistEntry(id) {
      return waitlistEntries.get(id) ?? null;
    },

    async listWaitlistEntries(tierId) {
      return Array.from(waitlistEntries.values())
        .filter((entry) => entry.tierId === tierId && entry.status === "waiting")
        .sort((left, right) => left.createdAt - right.createdAt);
    },

    async saveWaitlistEntry(entry) {
      waitlistEntries.set(entry.id, entry);
      return entry;
    },

    async createWaitlistOffer(offer) {
      const entry = waitlistEntries.get(offer.entryId);
      if (!entry || entry.status !== "waiting") {
        return false;
      }
      entry.status = "offered";
      waitlistOffers.set(offer.id, offer);
      return offer;
    },

    async getWaitlistOffer(id) {
      return waitlistOffers.get(id) ?? null;
    },

    async listActiveWaitlistOffers(userId) {
      return Array.from(waitlistOffers.values()).filter((offer) =>
        offer.status === "active" && (userId === undefined || offer.userId === userId)
      );
    },

    async expireWaitlistOffer(id, now) {
      const offer = waitlistOffers.get(id);
      if (!offer || offer.status !== "active" || offer.expiresAt > now) {
        return null;
      }
      offer.status = "expired";
      const entry = waitlistEntries.get(offer.entryId);
      if (entry) {
        entry.status = "expired";
      }
      return offer;
    },

    async acceptWaitlistOffer(id, userId, booking, now) {
      const offer = waitlistOffers.get(id);
      if (!offer || offer.userId !== userId || offer.status !== "active" || offer.expiresAt <= now) {
        return null;
      }
      offer.status = "accepted";
      offer.bookingReference = booking.reference;
      const entry = waitlistEntries.get(offer.entryId);
      if (entry) {
        entry.status = "accepted";
      }
      bookings.set(booking.reference, booking);
      return booking;
    }
  };
}
