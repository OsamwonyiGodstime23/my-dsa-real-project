import { DomainError } from "../domain/errors.js";

export function createRateLimiter({
  limit,
  windowMs,
  now = () => Date.now()
}) {
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new TypeError("Rate limit must be a positive whole number");
  }
  if (!Number.isSafeInteger(windowMs) || windowMs < 1) {
    throw new TypeError("Rate-limit window must be a positive whole number of milliseconds");
  }
  if (typeof now !== "function") {
    throw new TypeError("Rate-limit clock must be a function");
  }

  const attempts = new Map();
  let requestsSinceCleanup = 0;
  return {
    consume(key) {
      if (typeof key !== "string" || key.length === 0) {
        throw new TypeError("Rate-limit key must be a non-empty string");
      }
      const currentTime = now();
      requestsSinceCleanup += 1;
      if (requestsSinceCleanup >= 256) {
        for (const [attemptKey, entry] of attempts) {
          if (currentTime - entry.startedAt >= windowMs) {
            attempts.delete(attemptKey);
          }
        }
        requestsSinceCleanup = 0;
      }
      const entry = attempts.get(key);
      if (!entry || currentTime - entry.startedAt >= windowMs) {
        attempts.set(key, { startedAt: currentTime, count: 1 });
        return;
      }
      if (entry.count >= limit) {
        throw new DomainError("Too many attempts. Please try again later.", "RATE_LIMITED");
      }
      entry.count += 1;
    }
  };
}
