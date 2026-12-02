function eventFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    title: row.title,
    city: row.city,
    venue: row.venue,
    date: row.date,
    published: row.published === 1,
    organizerId: row.organizer_id
  };
}

function tierFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    name: row.name,
    priceCents: row.price_cents,
    capacity: row.capacity,
    sold: row.sold,
    available: row.capacity - row.sold
  };
}

function bookingFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    reference: row.reference,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    totalCents: row.total_cents,
    status: row.status
  };
}

export function createSqliteRepository(database) {
  if (!database || typeof database.prepare !== "function") {
    throw new TypeError("A SQLite database connection is required");
  }

  const ensureUser = database.prepare("INSERT OR IGNORE INTO users (id) VALUES (?)");
  const reserveTierSeats = database.prepare(`
    UPDATE ticket_tiers
    SET sold = sold + ?
    WHERE id = ? AND sold + ? <= capacity
  `);

  return {
    async createEvent(event) {
      ensureUser.run(event.organizerId);
      database.prepare(`
        INSERT INTO events (id, title, city, venue, date, published, organizer_id)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        event.id,
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId
      );
      return event;
    },

    async getEvent(id) {
      const row = database.prepare(`
        SELECT id, title, city, venue, date, published, organizer_id
        FROM events WHERE id = ?
      `).get(id);
      return eventFromRow(row);
    },

    async listEvents() {
      return database.prepare(`
        SELECT id, title, city, venue, date, published, organizer_id
        FROM events ORDER BY rowid
      `).all().map(eventFromRow);
    },

    async saveEvent(event) {
      database.prepare(`
        UPDATE events
        SET title = ?, city = ?, venue = ?, date = ?, published = ?, organizer_id = ?
        WHERE id = ?
      `).run(
        event.title,
        event.city,
        event.venue,
        event.date,
        event.published ? 1 : 0,
        event.organizerId,
        event.id
      );
      return event;
    },

    async createTier(tier) {
      database.prepare(`
        INSERT INTO ticket_tiers (id, event_id, name, price_cents, capacity, sold)
        VALUES (?, ?, ?, ?, ?, ?)
      `).run(tier.id, tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold);
      return tier;
    },

    async getTier(id) {
      const row = database.prepare(`
        SELECT id, event_id, name, price_cents, capacity, sold
        FROM ticket_tiers WHERE id = ?
      `).get(id);
      return tierFromRow(row);
    },

    async reserveSeats(tierId, quantity) {
      return reserveTierSeats.run(quantity, tierId, quantity).changes === 1;
    },

    async listTiersForEvent(eventId) {
      return database.prepare(`
        SELECT id, event_id, name, price_cents, capacity, sold
        FROM ticket_tiers WHERE event_id = ? ORDER BY rowid
      `).all(eventId).map(tierFromRow);
    },

    async saveTier(tier) {
      database.prepare(`
        UPDATE ticket_tiers
        SET event_id = ?, name = ?, price_cents = ?, capacity = ?, sold = ?
        WHERE id = ?
      `).run(tier.eventId, tier.name, tier.priceCents, tier.capacity, tier.sold, tier.id);
      return tier;
    },

    async createBooking(booking) {
      ensureUser.run(booking.userId);
      database.prepare(`
        INSERT INTO bookings (
          id, reference, event_id, tier_id, user_id, quantity, total_cents, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.status
      );
      return booking;
    },

    async getBookingByReference(reference) {
      const row = database.prepare(`
        SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status
        FROM bookings WHERE reference = ?
      `).get(reference);
      return bookingFromRow(row);
    },

    async saveBooking(booking) {
      database.prepare(`
        UPDATE bookings
        SET event_id = ?, tier_id = ?, user_id = ?, quantity = ?, total_cents = ?, status = ?
        WHERE reference = ?
      `).run(
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.status,
        booking.reference
      );
      return booking;
    },

    async listBookings() {
      return database.prepare(`
        SELECT id, reference, event_id, tier_id, user_id, quantity, total_cents, status
        FROM bookings ORDER BY rowid
      `).all().map(bookingFromRow);
    }
  };
}
