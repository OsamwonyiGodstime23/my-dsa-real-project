import { createHmac, timingSafeEqual } from "node:crypto";
import { DomainError } from "../domain/errors.js";

function requireSecret(secret) {
  if (typeof secret !== "string" || secret.length < 32) {
    throw new TypeError("TICKET_TOKEN_SECRET must be set to at least 32 characters");
  }
  if (process.env.JWT_SECRET && secret === process.env.JWT_SECRET) {
    throw new TypeError("TICKET_TOKEN_SECRET must be different from JWT_SECRET");
  }
  return secret;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function signature(input, secret) {
  return createHmac("sha256", secret).update(input).digest();
}

export function signTicketToken(
  bookingReference,
  secret = process.env.TICKET_TOKEN_SECRET,
  { issuedAt = Date.now() } = {}
) {
  requireSecret(secret);
  if (typeof bookingReference !== "string" || bookingReference.trim() === "") {
    throw new DomainError("Booking reference is required", "VALIDATION");
  }
  if (!Number.isSafeInteger(issuedAt) || issuedAt < 0) {
    throw new DomainError("Ticket issued-at time must be a non-negative integer", "VALIDATION");
  }

  const payload = encodeJson({ reference: bookingReference.trim(), iat: issuedAt });
  return `${payload}.${signature(payload, secret).toString("base64url")}`;
}

export function verifyTicketToken(
  token,
  secret = process.env.TICKET_TOKEN_SECRET
) {
  requireSecret(secret);
  if (typeof token !== "string") {
    throw new DomainError("Ticket code is invalid", "INVALID");
  }

  const parts = token.split(".");
  if (parts.length !== 2 || parts.some((part) => part.length === 0)) {
    throw new DomainError("Ticket code is invalid", "INVALID");
  }

  let payload;
  let providedSignature;
  try {
    payload = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    providedSignature = Buffer.from(parts[1], "base64url");
  } catch {
    throw new DomainError("Ticket code is invalid", "INVALID");
  }

  const expectedSignature = signature(parts[0], secret);
  if (
    providedSignature.toString("base64url") !== parts[1] ||
    providedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(providedSignature, expectedSignature) ||
    !payload ||
    Object.keys(payload).length !== 2 ||
    typeof payload.reference !== "string" ||
    payload.reference.trim() === "" ||
    !Number.isSafeInteger(payload.iat) ||
    payload.iat < 0
  ) {
    throw new DomainError("Ticket code is invalid", "INVALID");
  }

  return { reference: payload.reference, issuedAt: payload.iat };
}
