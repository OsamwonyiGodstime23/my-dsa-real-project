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
    status: row.status,
    refundCents: row.refund_cents ?? 0,
    createdAt: row.created_at ?? 0,
    cancellationReason: row.cancellation_reason ?? null,
    ...(row.checked_in_at === null || row.checked_in_at === undefined
      ? {}
      : { checkedInAt: row.checked_in_at })
  };
}

function waitlistEntryFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    createdAt: row.created_at,
    status: row.status
  };
}

function waitlistOfferFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    entryId: row.entry_id,
    eventId: row.event_id,
    tierId: row.tier_id,
    userId: row.user_id,
    quantity: row.quantity,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    status: row.status,
    bookingReference: row.booking_reference
  };
}

function userFromRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    email: row.email,
    passwordHash: row.password_hash,
    role: row.role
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
  const bookingColumns = `
    id, reference, event_id, tier_id, user_id, quantity, total_cents, status,
    refund_cents, created_at, cancellation_reason, checked_in_at
  `;
  const offerColumns = `
    id, entry_id, event_id, tier_id, user_id, quantity, created_at, expires_at,
    status, booking_reference
  `;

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

    async createUser(user) {
      database.prepare(`
        INSERT INTO users (id, email, password_hash, role)
        VALUES (?, ?, ?, ?)
      `).run(user.id, user.email, user.passwordHash, user.role);
      return user;
    },

    async getUserByEmail(email) {
      return userFromRow(database.prepare(`
        SELECT id, email, password_hash, role FROM users WHERE email = ?
      `).get(email));
    },

    async getUserById(id) {
      return userFromRow(database.prepare(`
        SELECT id, email, password_hash, role FROM users WHERE id = ?
      `).get(id));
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

    async listEventsByOrganizer(organizerId) {
      return database.prepare(`
        SELECT id, title, city, venue, date, published, organizer_id
        FROM events WHERE organizer_id = ? ORDER BY rowid
      `).all(organizerId).map(eventFromRow);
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

    async releaseSeats(tierId, quantity) {
      return database.prepare(`
        UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?
      `).run(quantity, tierId, quantity).changes === 1;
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
          id, reference, event_id, tier_id, user_id, quantity, total_cents,
          refund_cents, created_at, cancellation_reason, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        booking.id,
        booking.reference,
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.refundCents ?? 0,
        booking.createdAt ?? 0,
        booking.cancellationReason ?? null,
        booking.status
      );
      return booking;
    },

    async getBookingByReference(reference) {
      const row = database.prepare(`
        SELECT ${bookingColumns}
        FROM bookings WHERE reference = ?
      `).get(reference);
      return bookingFromRow(row);
    },

    async checkInBooking(reference, checkedInAt, eventId) {
      const update = eventId === undefined
        ? database.prepare(`
            UPDATE bookings SET checked_in_at = ?
            WHERE reference = ? AND status = 'paid' AND checked_in_at IS NULL
          `).run(checkedInAt, reference)
        : database.prepare(`
            UPDATE bookings SET checked_in_at = ?
            WHERE reference = ? AND event_id = ? AND status = 'paid' AND checked_in_at IS NULL
          `).run(checkedInAt, reference, eventId);
      if (update.changes === 1) {
        return { checkedIn: true, checkedInAt };
      }

      const row = database.prepare(`
        SELECT status, checked_in_at, event_id FROM bookings WHERE reference = ?
      `).get(reference);
      if (row?.checked_in_at !== null && row?.checked_in_at !== undefined) {
        return { duplicate: true, checkedInAt: row.checked_in_at };
      }
      if (row && row.status !== "paid") {
        return { invalidStatus: true };
      }
      return null;
    },

    async compareAndSetBookingStatus(
      reference,
      expectedStatus,
      nextStatus,
      refundCents = 0,
      cancellationReason = null
    ) {
      const changed = database.prepare(`
        UPDATE bookings SET status = ?, refund_cents = ?, cancellation_reason = ?
        WHERE reference = ? AND status = ?
      `).run(nextStatus, refundCents, cancellationReason, reference, expectedStatus);
      return changed.changes === 1
        ? this.getBookingByReference(reference)
        : null;
    },

    async cancelBookingAndReleaseSeats(
      reference,
      expectedStatus,
      nextStatus,
      refundCents = 0,
      cancellationReason = null
    ) {
      let transactionOpen = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        transactionOpen = true;
        const row = database.prepare(`
          SELECT ${bookingColumns} FROM bookings WHERE reference = ?
        `).get(reference);
        const booking = bookingFromRow(row);
        if (!booking || booking.status !== expectedStatus) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        const changed = database.prepare(`
          UPDATE bookings SET status = ?, refund_cents = ?, cancellation_reason = ?
          WHERE reference = ? AND status = ?
        `).run(nextStatus, refundCents, cancellationReason, reference, expectedStatus);
        if (changed.changes !== 1) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        const released = database.prepare(`
          UPDATE ticket_tiers SET sold = sold - ? WHERE id = ? AND sold >= ?
        `).run(booking.quantity, booking.tierId, booking.quantity);
        if (released.changes !== 1) {
          throw new Error("Booking seats could not be released exactly once");
        }
        database.exec("COMMIT");
        transactionOpen = false;
        return this.getBookingByReference(reference);
      } catch (error) {
        if (transactionOpen) {
          database.exec("ROLLBACK");
        }
        throw error;
      }
    },

    async saveBooking(booking) {
      database.prepare(`
        UPDATE bookings
        SET event_id = ?, tier_id = ?, user_id = ?, quantity = ?, total_cents = ?,
            refund_cents = ?, created_at = ?, cancellation_reason = ?, status = ?,
            checked_in_at = ?
        WHERE reference = ?
      `).run(
        booking.eventId,
        booking.tierId,
        booking.userId,
        booking.quantity,
        booking.totalCents,
        booking.refundCents ?? 0,
        booking.createdAt ?? 0,
        booking.cancellationReason ?? null,
        booking.status,
        booking.checkedInAt ?? null,
        booking.reference
      );
      return booking;
    },

    async listBookings() {
      return database.prepare(`
        SELECT ${bookingColumns}
        FROM bookings ORDER BY rowid
      `).all().map(bookingFromRow);
    },

    async listBookingsByUser(userId) {
      return database.prepare(`
        SELECT ${bookingColumns}
        FROM bookings WHERE user_id = ? ORDER BY rowid
      `).all(userId).map(bookingFromRow);
    },

    async createWaitlistEntry(entry) {
      ensureUser.run(entry.userId);
      database.prepare(`
        INSERT INTO waitlist_entries
          (id, event_id, tier_id, user_id, quantity, created_at, status)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        entry.id,
        entry.eventId,
        entry.tierId,
        entry.userId,
        entry.quantity,
        entry.createdAt,
        entry.status
      );
      return entry;
    },

    async getWaitlistEntry(id) {
      return waitlistEntryFromRow(database.prepare(`
        SELECT id, event_id, tier_id, user_id, quantity, created_at, status
        FROM waitlist_entries WHERE id = ?
      `).get(id));
    },

    async listWaitlistEntries(tierId) {
      return database.prepare(`
        SELECT id, event_id, tier_id, user_id, quantity, created_at, status
        FROM waitlist_entries
        WHERE tier_id = ? AND status = 'waiting'
        ORDER BY created_at, rowid
      `).all(tierId).map(waitlistEntryFromRow);
    },

    async saveWaitlistEntry(entry) {
      database.prepare(`
        UPDATE waitlist_entries SET status = ? WHERE id = ?
      `).run(entry.status, entry.id);
      return entry;
    },

    async createWaitlistOffer(offer) {
      let transactionOpen = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        transactionOpen = true;
        const changed = database.prepare(`
          UPDATE waitlist_entries SET status = 'offered'
          WHERE id = ? AND status = 'waiting'
        `).run(offer.entryId);
        if (changed.changes !== 1) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return false;
        }
        database.prepare(`
          INSERT INTO waitlist_offers (
            id, entry_id, event_id, tier_id, user_id, quantity,
            created_at, expires_at, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          offer.id,
          offer.entryId,
          offer.eventId,
          offer.tierId,
          offer.userId,
          offer.quantity,
          offer.createdAt,
          offer.expiresAt,
          offer.status
        );
        database.exec("COMMIT");
        transactionOpen = false;
        return offer;
      } catch (error) {
        if (transactionOpen) {
          database.exec("ROLLBACK");
        }
        throw error;
      }
    },

    async getWaitlistOffer(id) {
      return waitlistOfferFromRow(database.prepare(`
        SELECT ${offerColumns} FROM waitlist_offers WHERE id = ?
      `).get(id));
    },

    async listActiveWaitlistOffers(userId) {
      const rows = userId === undefined
        ? database.prepare(`
            SELECT ${offerColumns} FROM waitlist_offers
            WHERE status = 'active' ORDER BY created_at
          `).all()
        : database.prepare(`
            SELECT ${offerColumns} FROM waitlist_offers
            WHERE status = 'active' AND user_id = ? ORDER BY created_at
          `).all(userId);
      return rows.map(waitlistOfferFromRow);
    },

    async expireWaitlistOffer(id, now) {
      let transactionOpen = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        transactionOpen = true;
        const offer = waitlistOfferFromRow(database.prepare(`
          SELECT ${offerColumns} FROM waitlist_offers WHERE id = ?
        `).get(id));
        if (!offer || offer.status !== "active" || offer.expiresAt > now) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        const changed = database.prepare(`
          UPDATE waitlist_offers SET status = 'expired'
          WHERE id = ? AND status = 'active' AND expires_at <= ?
        `).run(id, now);
        if (changed.changes !== 1) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        database.prepare(`
          UPDATE waitlist_entries SET status = 'expired'
          WHERE id = ? AND status = 'offered'
        `).run(offer.entryId);
        database.exec("COMMIT");
        transactionOpen = false;
        return { ...offer, status: "expired" };
      } catch (error) {
        if (transactionOpen) {
          database.exec("ROLLBACK");
        }
        throw error;
      }
    },

    async acceptWaitlistOffer(id, userId, booking, now) {
      let transactionOpen = false;
      try {
        database.exec("BEGIN IMMEDIATE");
        transactionOpen = true;
        const offer = waitlistOfferFromRow(database.prepare(`
          SELECT ${offerColumns} FROM waitlist_offers WHERE id = ?
        `).get(id));
        if (
          !offer ||
          offer.userId !== userId ||
          offer.status !== "active" ||
          offer.expiresAt <= now
        ) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        const changed = database.prepare(`
          UPDATE waitlist_offers SET status = 'accepted', booking_reference = ?
          WHERE id = ? AND status = 'active' AND expires_at > ?
        `).run(booking.reference, id, now);
        if (changed.changes !== 1) {
          database.exec("ROLLBACK");
          transactionOpen = false;
          return null;
        }
        database.prepare(`
          UPDATE waitlist_entries SET status = 'accepted'
          WHERE id = ? AND status = 'offered'
        `).run(offer.entryId);
        ensureUser.run(booking.userId);
        database.prepare(`
          INSERT INTO bookings (
            id, reference, event_id, tier_id, user_id, quantity, total_cents,
            refund_cents, created_at, cancellation_reason, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          booking.id,
          booking.reference,
          booking.eventId,
          booking.tierId,
          booking.userId,
          booking.quantity,
          booking.totalCents,
          booking.refundCents ?? 0,
          booking.createdAt,
          booking.cancellationReason ?? null,
          booking.status
        );
        database.exec("COMMIT");
        transactionOpen = false;
        return booking;
      } catch (error) {
        if (transactionOpen) {
          database.exec("ROLLBACK");
        }
        throw error;
      }
    }
  };
}
