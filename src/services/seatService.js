import { DomainError } from "../domain/errors.js";

export function createSeatService(repository) {
  return {
    async reserve(tierId, quantity) {
      if (!(await repository.reserveSeats(tierId, quantity))) {
        throw new DomainError("Not enough tickets remain", "SOLD_OUT");
      }
    },

    async release(tierId, quantity) {
      if (!(await repository.releaseSeats(tierId, quantity))) {
        throw new Error("Seats could not be released exactly once");
      }
      return repository.getTier(tierId);
    }
  };
}
