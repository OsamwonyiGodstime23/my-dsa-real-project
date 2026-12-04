import { checkInTicket, getCurrentUser } from "../api.js";
import { clearSession, getToken } from "../session.js";
import { el } from "../ui.js";

const app = document.querySelector("#app");
const status = el("p", { className: "status", role: "status", "aria-live": "polite" });
const error = el("p", { className: "error", role: "alert", "aria-live": "assertive" });
const codeInput = el("textarea", {
  name: "code",
  rows: "5",
  required: true,
  autocomplete: "off",
  "aria-label": "Ticket code"
});
const eventInput = el("input", {
  name: "eventId",
  type: "text",
  required: true,
  autocomplete: "off",
  "aria-label": "Event ID"
});
const submit = el("button", {
  className: "button",
  type: "submit",
  text: "Check in ticket"
});
const form = el("form", { className: "form" }, [
  el("label", {}, [el("span", { text: "Ticket code" }), codeInput]),
  el("label", {}, [el("span", { text: "Event ID" }), eventInput]),
  submit
]);

app.append(
  el("a", { className: "back-link", href: "./index.html", text: "Browse events" }),
  el("h1", { text: "Ticket check-in" }),
  status,
  error,
  form
);

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  error.textContent = "";
  status.textContent = "Checking ticket…";
  submit.disabled = true;
  try {
    const result = await checkInTicket(codeInput.value.trim(), eventInput.value.trim());
    status.textContent = `Ticket ${result.reference} checked in at ${new Date(result.checkedInAt).toLocaleString()}.`;
    codeInput.value = "";
  } catch (requestError) {
    status.textContent = "";
    error.textContent = requestError.message || "Unable to check in this ticket.";
  } finally {
    submit.disabled = false;
  }
});

async function initialize() {
  if (!getToken()) {
    status.textContent = "Sign in with a staff account to check in tickets.";
    app.append(el("a", { href: "./login.html", text: "Sign in" }));
    return;
  }
  try {
    const user = await getCurrentUser();
    if (user.role !== "staff") {
      form.hidden = true;
      status.textContent = "Ticket check-in is available to staff accounts only.";
    }
  } catch (requestError) {
    if (requestError.code === "UNAUTHENTICATED") {
      clearSession();
      status.textContent = "Your session has expired. Sign in again.";
      app.append(el("a", { href: "./login.html", text: "Sign in" }));
      return;
    }
    status.textContent = "";
    error.textContent = requestError.message || "Unable to verify your account.";
  }
}

await initialize();
