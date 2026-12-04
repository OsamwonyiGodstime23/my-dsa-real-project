const TOKEN_KEY = "event-ticketing.access-token";

export function getToken() {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function saveToken(token) {
  if (typeof token !== "string" || token.length === 0) {
    throw new TypeError("A valid access token is required");
  }
  sessionStorage.setItem(TOKEN_KEY, token);
}

export function clearSession() {
  sessionStorage.removeItem(TOKEN_KEY);
}
