export function createMemoryRepository() {
  const events = new Map();
  const tiers = new Map();
  const bookings = new Map();

  return {
    async createEvent(event) {
      events.set(event.id, event);
      return event;
    },

    async getEvent(id) {
      return events.get(id) ?? null;
    },

    async listEvents() {
      return Array.from(events.values());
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

    async getBookingByReference(reference) {
      return bookings.get(reference) ?? null;
    },

    async saveBooking(booking) {
      bookings.set(booking.reference, booking);
      return booking;
    },

    async listBookings() {
      return Array.from(bookings.values());
    }
  };
}
