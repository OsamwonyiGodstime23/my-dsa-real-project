import { createClock } from "../lib/clock.js";

export function createMaintenanceJob({
  bookingService,
  waitlistService,
  clock = createClock()
}) {
  if (!bookingService || typeof bookingService.expirePendingBookings !== "function") {
    throw new TypeError("A booking service is required for maintenance");
  }
  if (!waitlistService || typeof waitlistService.expireOffers !== "function") {
    throw new TypeError("A waitlist service is required for maintenance");
  }

  return {
    async run() {
      const now = clock.now();
      const expiredBookings = await bookingService.expirePendingBookings(now);
      const expiredOffers = await waitlistService.expireOffers(now);
      return { expiredBookings, expiredOffers };
    }
  };
}
