import {
  createEvent,
  createTier,
  getCurrentUser,
  listOrganizerEvents,
  publishEvent,
  unpublishEvent
} from "../api.js";
import { clearSession, getToken } from "../session.js";
import { el, formatNaira } from "../ui.js";

const app = document.querySelector("#app");
const status = el("p", { className: "status", role: "status", "aria-live": "polite" });
const error = el("p", { className: "error", role: "alert", "aria-live": "assertive" });
const eventsList = el("div", { className: "organizer-events" });

function renderPage() {
  const form = el("form", { className: "form-panel", id: "event-form" }, [
    el("h2", { text: "Create an event" }),
    field("Event title", "title", "text"),
    field("City", "city", "text"),
    field("Venue", "venue", "text"),
    field("Date", "date", "date"),
    el("button", { className: "button", type: "submit", text: "Create draft event" })
  ]);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.textContent = "";
    status.textContent = "Creating event…";
    const submit = form.querySelector("button[type=submit]");
    submit.disabled = true;
    const formData = new FormData(form);
    try {
      await createEvent({
        title: formData.get("title"),
        city: formData.get("city"),
        venue: formData.get("venue"),
        date: formData.get("date")
      });
      form.reset();
      await loadEvents();
      submit.disabled = false;
    } catch (requestError) {
      status.textContent = "";
      error.textContent = requestError.message || "Unable to create the event.";
      submit.disabled = false;
    }
  });

  app.replaceChildren(
    el("a", { className: "back-link", href: "./index.html", text: "← Browse events" }),
    el("h1", { text: "Organizer dashboard" }),
    status,
    error,
    form,
    el("h2", { text: "Your events" }),
    eventsList
  );
}

function field(label, name, type, options = {}) {
  return el("div", { className: "form-field" }, [
    el("label", { for: name, text: label }),
    el("input", {
      id: name,
      name,
      type,
      required: true,
      ...(type === "number" ? { min: "0", step: "1" } : {}),
      ...options
    })
  ]);
}

function renderEvent(event) {
  const tierForm = el("form", { className: "tier-form" }, [
    field("Tier name", "name", "text"),
    field("Price (cents)", "priceCents", "number"),
    field("Capacity", "capacity", "number", { min: "1" }),
    el("button", { className: "button", type: "submit", text: "Add tier" })
  ]);
  tierForm.addEventListener("submit", async (submitEvent) => {
    submitEvent.preventDefault();
    await runAction("Adding ticket tier…", async () => {
      const formData = new FormData(tierForm);
      await createTier(event.id, {
        name: formData.get("name"),
        priceCents: Number(formData.get("priceCents")),
        capacity: Number(formData.get("capacity"))
      });
      await loadEvents();
    });
  });

  const tierItems = event.tiers.map((tier) => el("li", {
    text: `${tier.name} · ${formatNaira(tier.priceCents)} · ${tier.available} of ${tier.capacity} available`
  }));
  const publishButton = el("button", {
    className: "button",
    type: "button",
    disabled: !event.published && event.tiers.length === 0,
    text: event.published ? "Unpublish" : "Publish",
    onclick: () => runAction(
      event.published ? "Unpublishing event…" : "Publishing event…",
      async () => {
        if (event.published) {
          await unpublishEvent(event.id);
        } else {
          await publishEvent(event.id);
        }
        await loadEvents();
      }
    )
  });

  return el("article", { className: "event-card organizer-event" }, [
    el("p", { className: "event-city", text: `${event.city} · ${event.date}` }),
    el("h3", { text: event.title }),
    el("p", { text: event.venue }),
    el("p", { text: event.published ? "Published" : "Draft" }),
    el("ul", {}, tierItems),
    tierForm,
    publishButton
  ]);
}

async function runAction(loadingMessage, action) {
  error.textContent = "";
  status.textContent = loadingMessage;
  try {
    await action();
  } catch (requestError) {
    status.textContent = "";
    error.textContent = requestError.message || "Unable to complete that action.";
  }
}

async function loadEvents() {
  status.textContent = "Loading your events…";
  eventsList.replaceChildren();
  try {
    const events = await listOrganizerEvents();
    eventsList.replaceChildren(...events.map(renderEvent));
    status.textContent = events.length
      ? `${events.length} event${events.length === 1 ? "" : "s"}`
      : "You have not created any events yet.";
  } catch (requestError) {
    if (requestError.code === "UNAUTHENTICATED") {
      clearSession();
      status.textContent = "Your session has expired.";
      app.append(el("a", { href: "./login.html", text: "Sign in again" }));
      return;
    }
    status.textContent = "";
    error.textContent = requestError.message || "Unable to load your events.";
  }
}

async function start() {
  if (!getToken()) {
    app.append(
      el("h1", { text: "Organizer dashboard" }),
      el("p", {}, [
        el("span", { text: "Sign in with an organizer account to continue. " }),
        el("a", { href: "./login.html", text: "Sign in or create an account" })
      ])
    );
    return;
  }

  try {
    const user = await getCurrentUser();
    if (user.role !== "organizer") {
      app.append(
        el("h1", { text: "Organizer dashboard" }),
        el("p", { className: "error", role: "alert", text: "This page is available to organizer accounts only." })
      );
      return;
    }
  } catch (requestError) {
    if (requestError.code === "UNAUTHENTICATED") {
      clearSession();
      app.append(
        el("p", { text: "Your session has expired." }),
        el("a", { href: "./login.html", text: "Sign in again" })
      );
      return;
    }
    app.append(el("p", { className: "error", role: "alert", text: requestError.message }));
    return;
  }

  renderPage();
  await loadEvents();
}

await start();
