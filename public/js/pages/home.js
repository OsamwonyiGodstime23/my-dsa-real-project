import { listEvents } from "../api.js";
import { el, formatNaira } from "../ui.js";

const app = document.querySelector("#app");

const searchLabel = el("label", { for: "event-search", text: "Search" });
const search = el("input", { id: "event-search", name: "search", type: "search", placeholder: "Title or venue" });

const cityLabel = el("label", { for: "city-filter", text: "City" });
const city = el("select", { id: "city-filter", name: "city" }, [
  el("option", { value: "", text: "All cities" })
]);

const priceLabel = el("label", { for: "max-price", text: "Maximum price (₦)" });
const maxPrice = el("input", { id: "max-price", name: "maxPrice", type: "number", min: "0", step: "1", placeholder: "No limit" });

const sortLabel = el("label", { for: "sort-events", text: "Sort" });
const sort = el("select", { id: "sort-events", name: "sort" }, [
  el("option", { value: "date", text: "Date" }),
  el("option", { value: "price", text: "Price" }),
  el("option", { value: "availability", text: "Availability" })
]);

const availableOnlyLabel = el("label", { className: "checkbox-label" }, [
  el("input", { id: "available-only", name: "availableOnly", type: "checkbox" }),
  el("span", { text: "Available events only" })
]);

const filters = el("form", { id: "event-filters", className: "filters" }, [
  el("div", { className: "filter-field" }, [searchLabel, search]),
  el("div", { className: "filter-field" }, [cityLabel, city]),
  el("div", { className: "filter-field" }, [priceLabel, maxPrice]),
  el("div", { className: "filter-field" }, [sortLabel, sort]),
  el("div", { className: "filter-field filter-action" }, [availableOnlyLabel])
]);

const heading = el("h1", { text: "Find an event" });
const status = el("p", { id: "event-status", className: "status", "aria-live": "polite" });
const grid = el("div", { id: "event-grid", className: "event-grid" });
app.append(heading, filters, status, grid);

async function renderEvents() {
  status.textContent = "Loading events…";
  grid.replaceChildren();

  const rawMaximum = maxPrice.value.trim();
  const criteria = {
    q: search.value,
    city: city.value,
    maxPriceCents: rawMaximum === "" ? undefined : Number(rawMaximum) * 100,
    sortBy: sort.value,
    onlyAvailable: document.querySelector("#available-only").checked
  };

  if (criteria.maxPriceCents !== undefined &&
    (!Number.isSafeInteger(criteria.maxPriceCents) || criteria.maxPriceCents < 0)) {
    status.textContent = "Enter a valid maximum price.";
    return;
  }

  try {
    const events = await listEvents(criteria);
    if (city.options.length === 1) {
      populateCities(events);
    }
    status.textContent = events.length === 0 ? "No events match these filters." : `${events.length} event${events.length === 1 ? "" : "s"} found.`;

    for (const event of events) {
      const cheapest = event.tiers.length
        ? Math.min(...event.tiers.map((tier) => tier.priceCents))
        : 0;
      const totalAvailable = event.tiers.reduce((sum, tier) => sum + tier.available, 0);

      const card = el("article", { className: "event-card" }, [
        el("p", { className: "event-city", text: event.city }),
        el("h2", { text: event.title }),
        el("p", { text: event.venue }),
        el("p", { className: "event-date", text: new Date(`${event.date}T00:00:00`).toLocaleDateString() }),
        el("div", { className: "event-card-footer" }, [
          el("strong", { text: event.tiers.length ? `From ${formatNaira(cheapest)}` : "No tiers" }),
          el("a", {
            className: "button",
            href: `./event.html?id=${encodeURIComponent(event.id)}`,
            text: totalAvailable === 0 ? "View sold out event" : "View event"
          })
        ])
      ]);
      grid.append(card);
    }
  } catch (error) {
    status.textContent = error.message || "Unable to load events. Please try again.";
  }
}

function populateCities(events) {
  const cities = [...new Set(events.map((event) => event.city))].sort();
  for (const cityName of cities) {
    city.append(el("option", { value: cityName, text: cityName }));
  }
}

filters.addEventListener("submit", (event) => {
  event.preventDefault();
  renderEvents();
});
filters.addEventListener("change", renderEvents);
renderEvents();
