import { createHmac, timingSafeEqual } from "node:crypto";

const TOKEN_LIFETIME_SECONDS = 60 * 60;

function requireSecret(secret) {
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("JWT_SECRET must be set to a non-empty string");
  }
  return secret;
}

function encodeJson(value) {
  return Buffer.from(JSON.stringify(value)).toString("base64url");
}

function sign(input, secret) {
  return createHmac("sha256", secret).update(input).digest();
}

export function signToken(claims, secret = process.env.JWT_SECRET, options = {}) {
  requireSecret(secret);
  if (!claims || typeof claims !== "object" || Array.isArray(claims)) {
    throw new TypeError("Token claims must be an object");
  }
  const nowSeconds = Math.floor((options.now ?? Date.now()) / 1000);
  const expiresInSeconds = options.expiresInSeconds ?? TOKEN_LIFETIME_SECONDS;
  if (!Number.isSafeInteger(expiresInSeconds) || expiresInSeconds <= 0) {
    throw new TypeError("Token lifetime must be a positive whole number of seconds");
  }

  const header = encodeJson({ alg: "HS256", typ: "JWT" });
  const payload = encodeJson({
    ...claims,
    iat: nowSeconds,
    exp: nowSeconds + expiresInSeconds
  });
  const signingInput = `${header}.${payload}`;
  return `${signingInput}.${sign(signingInput, secret).toString("base64url")}`;
}

export function verifyToken(token, secret = process.env.JWT_SECRET, options = {}) {
  requireSecret(secret);
  if (typeof token !== "string") {
    throw new TypeError("Invalid token");
  }

  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => part.length === 0)) {
    throw new TypeError("Invalid token");
  }

  let header;
  let payload;
  let providedSignature;
  try {
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
    providedSignature = Buffer.from(parts[2], "base64url");
  } catch {
    throw new TypeError("Invalid token");
  }

  if (!header || header.alg !== "HS256" || header.typ !== "JWT") {
    throw new TypeError("Invalid token");
  }

  const expectedSignature = sign(`${parts[0]}.${parts[1]}`, secret);
  if (
    providedSignature.length !== expectedSignature.length ||
    !timingSafeEqual(providedSignature, expectedSignature)
  ) {
    throw new TypeError("Invalid token");
  }

  const nowSeconds = Math.floor((options.now ?? Date.now()) / 1000);
  if (
    !payload ||
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    !["attendee", "organizer", "staff"].includes(payload.role) ||
    !Number.isSafeInteger(payload.exp) ||
    payload.exp <= nowSeconds
  ) {
    throw new TypeError("Invalid token");
  }

  return {
    id: payload.sub,
    email: payload.email,
    role: payload.role,
    issuedAt: payload.iat,
    expiresAt: payload.exp
  };
}
