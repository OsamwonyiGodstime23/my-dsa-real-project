import { createBooking, getEvent, pay } from "../api.js";
import { el, formatNaira } from "../ui.js";

const app = document.querySelector("#app");
const eventId = new URLSearchParams(window.location.search).get("id");

app.append(el("a", { className: "back-link", href: "./index.html", text: "← Browse events" }));

async function render() {
  if (!eventId) {
    app.append(el("h1", { text: "Event not found" }), el("p", { text: "No event id was provided." }));
    return;
  }

  const event = await getEvent(eventId);
  if (!event) {
    app.append(el("h1", { text: "Event not found" }));
    return;
  }

  app.append(
    el("header", { className: "event-header" }, [
      el("p", { className: "event-city", text: event.city }),
      el("h1", { text: event.title }),
      el("p", { text: `${event.venue} · ${new Date(`${event.date}T00:00:00`).toLocaleDateString()}` })
    ]),
    el("section", { className: "tier-section" }, [
      el("h2", { text: "Choose tickets" }),
      el("div", { id: "tier-list", className: "tier-list" })
    ]),
    el("section", { id: "checkout", className: "checkout", hidden: true })
  );

  const tierList = document.querySelector("#tier-list");
  for (const tier of event.tiers) {
    const soldOut = tier.available === 0;
    const maximum = soldOut ? 0 : Math.min(10, tier.available);
    const quantityLabel = el("label", { for: `quantity-${tier.id}`, text: "Quantity" });
    const quantity = el("select", {
      id: `quantity-${tier.id}`,
      name: "quantity",
      disabled: soldOut
    });

    if (!soldOut) {
      for (let count = 1; count <= maximum; count += 1) {
        quantity.append(el("option", { value: String(count), text: String(count) }));
      }
    } else {
      quantity.append(el("option", { value: "0", text: "0" }));
    }

    const button = el("button", {
      type: "button",
      className: "button",
      disabled: soldOut,
      text: soldOut ? "Sold out" : "Choose tickets"
    });

    button.addEventListener("click", async () => {
      button.disabled = true;
      try {
        const booking = await createBooking({
          eventId: event.id,
          tierId: tier.id,
          quantity: Number(quantity.value)
        });
        showCheckout(event, tier, booking);
      } catch (error) {
        showInlineError(error.code === "SOLD_OUT" ? error.message : "Unable to create the booking.");
        button.disabled = false;
      }
    });

    tierList.append(el("article", { className: `tier-card${soldOut ? " sold-out" : ""}` }, [
      el("div", {}, [
        el("h3", { text: tier.name }),
        el("p", { className: "tier-price", text: formatNaira(tier.priceCents) }),
        el("p", { className: soldOut ? "sold-out-label" : "seat-count", text: soldOut ? "Sold out" : `${tier.available} seats left` })
      ]),
      el("div", { className: "tier-actions" }, [quantityLabel, quantity, button])
    ]));
  }
}

function showInlineError(message) {
  let alert = document.querySelector("#booking-error");
  if (!alert) {
    alert = el("p", { id: "booking-error", className: "error", role: "alert" });
    app.append(alert);
  }
  alert.textContent = message;
}

function showCheckout(event, tier, booking) {
  const checkout = document.querySelector("#checkout");
  checkout.replaceChildren();
  checkout.hidden = false;

  let remainingSeconds = 10 * 60;
  const countdown = el("strong", { text: "10:00" });
  const countdownTimer = setInterval(() => {
    remainingSeconds -= 1;
    if (remainingSeconds <= 0) {
      clearInterval(countdownTimer);
      countdown.textContent = "00:00";
      paymentButton.disabled = true;
      paymentError.textContent = "Seat hold expired. Please choose tickets again.";
      return;
    }
    const minutes = Math.floor(remainingSeconds / 60);
    const seconds = remainingSeconds % 60;
    countdown.textContent = `${minutes}:${String(seconds).padStart(2, "0")}`;
  }, 1000);

  const paymentError = el("p", { className: "error", role: "alert" });
  const declineCard = el("input", { id: "decline-card", name: "declineCard", type: "checkbox" });
  const paymentButton = el("button", { type: "submit", className: "button", text: "Pay now" });
  const referenceText = el("code", { text: booking.reference });

  const paymentForm = el("form", { id: "payment-form", className: "payment-form" }, [
    el("div", { className: "hold-message" }, [
      el("span", { text: "Seats held for " }), countdown
    ]),
    el("p", {}, [el("span", { text: "Booking: " }), referenceText]),
    el("p", { text: `${booking.quantity} × ${tier.name} · ${formatNaira(booking.totalCents)}` }),
    el("label", { className: "checkbox-label", for: "decline-card" }, [
      declineCard,
      el("span", { text: "Simulate declined card" })
    ]),
    paymentError,
    paymentButton
  ]);

  paymentForm.addEventListener("submit", async (submitEvent) => {
    submitEvent.preventDefault();
    paymentButton.disabled = true;
    paymentError.textContent = "";
    try {
      await pay(booking.reference, { decline: declineCard.checked });
      clearInterval(countdownTimer);
      checkout.replaceChildren(
        el("h2", { text: "Payment successful" }),
        el("p", { text: `Your tickets for ${event.title} are confirmed.` }),
        el("p", {}, [el("span", { text: "Reference: " }), el("strong", { text: booking.reference })])
      );
    } catch (error) {
      paymentError.textContent = error.code === "PAYMENT_DECLINED"
        ? "Payment was declined. Check the card and try again."
        : "Payment could not be completed. Try again.";
      paymentButton.disabled = false;
    }
  });

  checkout.append(
    el("h2", { text: "Checkout" }),
    paymentForm
  );
  checkout.scrollIntoView({ behavior: "smooth" });
}

render();
