import { DomainError } from "../domain/errors.js";

export function requireUser(request, verifyAccessToken) {
  const authorization = request.headers.authorization;
  const match = typeof authorization === "string"
    ? /^Bearer ([^\s]+)$/i.exec(authorization)
    : null;
  if (!match) {
    throw new DomainError("A valid bearer token is required", "UNAUTHENTICATED");
  }

  try {
    return verifyAccessToken(match[1]);
  } catch {
    throw new DomainError("A valid bearer token is required", "UNAUTHENTICATED");
  }
}

export function requireRole(user, ...allowedRoles) {
  if (!user || !allowedRoles.includes(user.role)) {
    throw new DomainError("You do not have permission to perform this action", "FORBIDDEN");
  }
  return user;
}
