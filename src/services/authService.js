import { DomainError } from "../domain/errors.js";
import { hashPassword, verifyPassword } from "../lib/password.js";
import { signToken, verifyToken } from "../lib/token.js";
import { newId } from "../domain/ids.js";

const ROLES = new Set(["attendee", "organizer", "staff"]);
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const INVALID_CREDENTIALS_MESSAGE = "Email or password is incorrect";

function publicUser(user) {
  return { id: user.id, email: user.email, role: user.role };
}

function validateCredentials(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new DomainError("Authentication details must be an object", "VALIDATION");
  }
  if (typeof input.email !== "string") {
    throw new DomainError("Email must be valid", "VALIDATION");
  }
  const email = input.email.trim().toLowerCase();
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) {
    throw new DomainError("Email must be valid", "VALIDATION");
  }
  if (typeof input.password !== "string") {
    throw new DomainError("Password must be a string", "VALIDATION");
  }
  return { email, password: input.password };
}

export function createAuthService(repository, { secret = process.env.JWT_SECRET } = {}) {
  if (!repository ||
    typeof repository.createUser !== "function" ||
    typeof repository.getUserByEmail !== "function") {
    throw new TypeError("A user repository is required");
  }
  if (typeof secret !== "string" || secret.length === 0) {
    throw new TypeError("JWT_SECRET must be set to a non-empty string");
  }

  const dummyHashPromise = hashPassword("invalid-login-timing-secret");

  function issueToken(user) {
    return signToken({
      sub: user.id,
      email: user.email,
      role: user.role
    }, secret);
  }

  return {
    async signup(input) {
      const { email, password } = validateCredentials(input);
      if (password.length < 8) {
        throw new DomainError("Password must be at least 8 characters", "VALIDATION");
      }
      const role = input.role ?? "attendee";
      if (!ROLES.has(role)) {
        throw new DomainError("Role must be attendee, organizer, or staff", "VALIDATION");
      }
      if (await repository.getUserByEmail(email)) {
        throw new DomainError("An account with this email already exists", "EMAIL_TAKEN");
      }

      const passwordHash = await hashPassword(password);
      const user = {
        id: newId(),
        email,
        passwordHash,
        role
      };
      try {
        await repository.createUser(user);
      } catch (error) {
        if (await repository.getUserByEmail(email)) {
          throw new DomainError("An account with this email already exists", "EMAIL_TAKEN");
        }
        throw error;
      }
      return { user: publicUser(user), token: issueToken(user) };
    },

    async login(input) {
      const { email, password } = validateCredentials(input);
      const user = await repository.getUserByEmail(email);
      const hash = user?.passwordHash ?? await dummyHashPromise;
      const passwordMatches = await verifyPassword(password, hash);
      if (!user || !passwordMatches) {
        throw new DomainError(INVALID_CREDENTIALS_MESSAGE, "INVALID_CREDENTIALS");
      }
      return { user: publicUser(user), token: issueToken(user) };
    },

    async getCurrentUser(userId) {
      const user = await repository.getUserById(userId);
      if (!user) {
        throw new DomainError("User was not found", "NOT_FOUND");
      }
      return publicUser(user);
    },

    verifyAccessToken(token) {
      return verifyToken(token, secret);
    }
  };
}
