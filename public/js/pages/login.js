import { login, signup } from "../api.js";
import { saveToken } from "../session.js";
import { el } from "../ui.js";

const app = document.querySelector("#app");
const status = el("p", { className: "status", role: "status", ariaLive: "polite" });
const error = el("p", { className: "error", role: "alert", ariaLive: "assertive" });
let mode = "login";

function render() {
  const isSignup = mode === "signup";
  const email = el("input", {
    id: "email",
    name: "email",
    type: "email",
    autocomplete: "email",
    required: true,
    maxlength: "254"
  });
  const password = el("input", {
    id: "password",
    name: "password",
    type: "password",
    autocomplete: isSignup ? "new-password" : "current-password",
    minlength: "8",
    required: true
  });
  const role = el("select", { id: "role", name: "role" }, [
    el("option", { value: "attendee", text: "Attendee" }),
    el("option", { value: "organizer", text: "Organizer" }),
    el("option", { value: "staff", text: "Staff" })
  ]);
  const roleField = el("div", { className: "form-field", hidden: !isSignup }, [
    el("label", { for: "role", text: "Account type" }),
    role
  ]);
  const submit = el("button", {
    className: "button",
    type: "submit",
    text: isSignup ? "Create account" : "Sign in"
  });
  const form = el("form", { className: "form-panel", id: "auth-form" }, [
    el("h1", { text: isSignup ? "Create your account" : "Sign in" }),
    el("div", { className: "form-field" }, [
      el("label", { for: "email", text: "Email" }),
      email
    ]),
    el("div", { className: "form-field" }, [
      el("label", { for: "password", text: "Password (at least 8 characters)" }),
      password
    ]),
    roleField,
    status,
    error,
    submit
  ]);

  const modeButton = el("button", {
    type: "button",
    className: "text-button",
    text: isSignup ? "Already have an account? Sign in" : "New here? Create an account",
    onclick: () => {
      mode = isSignup ? "login" : "signup";
      error.textContent = "";
      render();
    }
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    status.textContent = isSignup ? "Creating your account…" : "Signing in…";
    error.textContent = "";
    submit.disabled = true;
    try {
      const credentials = {
        email: email.value,
        password: password.value
      };
      const result = isSignup
        ? await signup({ ...credentials, role: role.value })
        : await login(credentials);
      saveToken(result.token);
      window.location.assign(result.user.role === "organizer"
        ? "./organizer.html"
        : "./tickets.html");
    } catch (requestError) {
      status.textContent = "";
      error.textContent = requestError.code === "INVALID_CREDENTIALS"
        ? "Email or password is incorrect."
        : requestError.code === "EMAIL_TAKEN"
          ? "An account with this email already exists. Sign in instead."
          : requestError.message || "Unable to complete your request. Please try again.";
      submit.disabled = false;
    }
  });

  app.replaceChildren(
    el("a", { className: "back-link", href: "./index.html", text: "← Browse events" }),
    form,
    modeButton
  );
}

render();
