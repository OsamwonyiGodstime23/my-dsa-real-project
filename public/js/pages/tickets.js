import {
  acceptWaitlistOffer,
  cancelBooking,
  getCancellationQuote,
  getCurrentUser,
  listBookings,
  listWaitlistOffers,
  pay
} from "../api.js";
import { clearSession, getToken } from "../session.js";
import { el, formatNaira } from "../ui.js";

const app = document.querySelector("#app");
const status = el("p", { className: "status", role: "status", "aria-live": "polite" });
const error = el("p", { className: "error", role: "alert", "aria-live": "assertive" });
const bookingsList = el("div", { className: "booking-list" });
const offersList = el("div", { className: "booking-list" });

app.append(
  el("a", { className: "back-link", href: "./index.html", text: "← Browse events" }),
  el("h1", { text: "My tickets" }),
  status,
  error,
  el("h2", { text: "Waitlist offers" }),
  offersList,
  el("h2", { text: "Bookings" }),
  bookingsList
);

function showLoginRequired() {
  status.textContent = "";
  app.append(el("p", {}, [
    el("span", { text: "Sign in to see your bookings. " }),
    el("a", { href: "./login.html", text: "Sign in or create an account" })
  ]));
}

async function loadBookings() {
  status.textContent = "Loading your tickets…";
  error.textContent = "";
  bookingsList.replaceChildren();
  try {
    const user = await getCurrentUser();
    if (user.role !== "attendee") {
      status.textContent = "My tickets are available to attendee accounts.";
      return;
    }

    const bookings = await listBookings();
    const offers = await listWaitlistOffers();
    status.textContent = bookings.length
      ? `${bookings.length} booking${bookings.length === 1 ? "" : "s"}`
      : "You do not have any bookings yet.";
    offersList.replaceChildren(...offers.map(renderOffer));
    for (const booking of bookings) {
      const actions = [];
      if (booking.status === "pending") {
        actions.push(el("button", {
          className: "button",
          type: "button",
          text: "Pay now",
          onclick: () => updateBooking(booking.reference, "pay")
        }));
        actions.push(el("button", {
          className: "button button-secondary",
          type: "button",
          text: "Cancel booking",
          onclick: () => confirmCancellation(booking.reference)
        }));
      }
      if (booking.status === "paid") {
        actions.push(el("button", {
          className: "button button-secondary",
          type: "button",
          text: "Cancel booking",
          onclick: () => confirmCancellation(booking.reference)
        }));
      }
      bookingsList.append(el("article", { className: "booking-card" }, [
        el("h2", { text: `Booking ${booking.reference}` }),
        el("p", { text: `Event: ${booking.eventId}` }),
        el("p", { text: `${booking.quantity} ticket${booking.quantity === 1 ? "" : "s"} · ${formatNaira(booking.totalCents)}` }),
        el("p", { text: `Status: ${booking.status}` }),
        el("div", { className: "button-row" }, actions)
      ]));
    }
  } catch (requestError) {
    if (requestError.code === "UNAUTHENTICATED") {
      clearSession();
      showLoginRequired();
      return;
    }
    status.textContent = "";
    error.textContent = requestError.message || "Unable to load your tickets. Please try again.";
  }
}

function renderOffer(offer) {
  const countdown = el("strong", { role: "timer" });
  const acceptButton = el("button", {
    className: "button",
    type: "button",
    text: "Accept offer",
    onclick: async () => {
      acceptButton.disabled = true;
      error.textContent = "";
      status.textContent = "Accepting waitlist offer…";
      try {
        await acceptWaitlistOffer(offer.id);
        await loadBookings();
      } catch (requestError) {
        status.textContent = "";
        error.textContent = requestError.code === "OFFER_EXPIRED"
          ? "This waitlist offer has expired."
          : requestError.message || "Unable to accept this offer.";
        acceptButton.disabled = false;
      }
    }
  });
  const card = el("article", { className: "booking-card" }, [
    el("h3", { text: `${offer.event?.title ?? "Event"} · ${offer.tier?.name ?? "Ticket tier"}` }),
    el("p", { text: `${offer.quantity} ticket${offer.quantity === 1 ? "" : "s"} · ${formatNaira((offer.tier?.priceCents ?? 0) * offer.quantity)}` }),
    el("p", {}, [el("span", { text: "Offer expires in " }), countdown]),
    acceptButton
  ]);
  const updateCountdown = () => {
    const secondsLeft = Math.max(0, Math.ceil((offer.expiresAt - Date.now()) / 1000));
    const minutes = Math.floor(secondsLeft / 60);
    countdown.textContent = `${minutes}:${String(secondsLeft % 60).padStart(2, "0")}`;
    if (secondsLeft === 0) {
      acceptButton.disabled = true;
      countdown.textContent = "expired";
    }
  };
  updateCountdown();
  const timer = window.setInterval(() => {
    updateCountdown();
    if (offer.expiresAt <= Date.now()) {
      window.clearInterval(timer);
    }
  }, 1000);
  return card;
}

async function confirmCancellation(reference) {
  error.textContent = "";
  status.textContent = "Checking cancellation refund…";
  try {
    const quote = await getCancellationQuote(reference);
    status.textContent = "";
    const refund = formatNaira(quote.refundCents);
    if (!window.confirm(`Cancel this booking? Your refund will be ${refund}.`)) {
      return;
    }
    await updateBooking(reference, "cancel");
  } catch (requestError) {
    status.textContent = "";
    error.textContent = requestError.message || "Unable to calculate the refund.";
  }
}

async function updateBooking(reference, action) {
  error.textContent = "";
  status.textContent = action === "pay" ? "Processing payment…" : "Cancelling booking…";
  try {
    if (action === "pay") {
      await pay(reference);
    } else {
      await cancelBooking(reference);
    }
    await loadBookings();
  } catch (requestError) {
    status.textContent = "";
    error.textContent = requestError.message || "The booking could not be updated.";
  }
}

if (getToken()) {
  await loadBookings();
} else {
  showLoginRequired();
}
