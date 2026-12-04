import { parseIsoDate } from "../domain/dates.js";
import { DomainError } from "../domain/errors.js";
import { newId } from "../domain/ids.js";
import { searchEvents } from "../domain/eventSearch.js";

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

function requireUserId(userId) {
  return requireText(userId, "User id");
}

async function findEvent(repository, eventId) {
  const id = requireText(eventId, "Event id");
  const event = await repository.getEvent(id);
  if (!event) {
    throw new DomainError(`Event ${id} was not found`, "NOT_FOUND");
  }
  return event;
}

async function findOwnedEvent(repository, eventId, organizerId) {
  const event = await findEvent(repository, eventId);
  if (event.organizerId !== organizerId) {
    throw new DomainError("Only the event organizer can change this event", "FORBIDDEN");
  }
  return event;
}

export function createEventService(repository) {
  return {
    async createEvent(input, userId) {
      requireRecord(input, "Event");
      const event = {
        id: newId(),
        title: requireText(input.title, "Event title"),
        city: requireText(input.city, "Event city"),
        venue: requireText(input.venue, "Event venue"),
        date: input.date,
        published: false,
        organizerId: requireUserId(userId)
      };
      parseIsoDate(event.date, "Event date");
      return repository.createEvent(event);
    },

    async addTier(eventId, input, userId) {
      requireUserId(userId);
      const event = await findOwnedEvent(repository, eventId, userId);
      requireRecord(input, "Tier");
      const name = requireText(input.name, "Tier name");
      const { priceCents, capacity } = input;
      if (!Number.isSafeInteger(priceCents) || priceCents < 0) {
        throw new DomainError("Price in cents must be a non-negative whole number", "VALIDATION");
      }
      if (!Number.isSafeInteger(capacity) || capacity < 1) {
        throw new DomainError("Tier capacity must be a positive whole number", "VALIDATION");
      }

      return repository.createTier({
        id: newId(),
        eventId: event.id,
        name,
        priceCents,
        capacity,
        sold: 0,
        available: capacity
      });
    },

    async publishEvent(eventId, userId) {
      requireUserId(userId);
      const event = await findOwnedEvent(repository, eventId, userId);
      const tiers = await repository.listTiersForEvent(event.id);
      if (tiers.length === 0) {
        throw new DomainError("An event needs at least one ticket tier before publishing", "INVALID_STATE");
      }
      event.published = true;
      return repository.saveEvent(event);
    },

    async unpublishEvent(eventId, userId) {
      requireUserId(userId);
      const event = await findOwnedEvent(repository, eventId, userId);
      event.published = false;
      return repository.saveEvent(event);
    },

    async getEvent(eventId) {
      const event = await findEvent(repository, eventId);
      return {
        ...event,
        tiers: await repository.listTiersForEvent(event.id)
      };
    },

    async listOrganizerEvents(userId) {
      requireUserId(userId);
      const events = await repository.listEventsByOrganizer(userId);
      return Promise.all(events.map(async (event) => ({
        ...event,
        tiers: await repository.listTiersForEvent(event.id)
      })));
    },

    async listEvents(criteria = {}, sortBy = "date") {
      const events = await repository.listEvents();
      const publishedEvents = events.filter((event) => event.published);
      const summaries = await Promise.all(publishedEvents.map(async (event) => ({
        id: event.id,
        title: event.title,
        city: event.city,
        venue: event.venue,
        date: event.date,
        published: event.published,
        tiers: await repository.listTiersForEvent(event.id)
      })));
      return searchEvents(summaries, criteria, sortBy);
    }
  };
}
