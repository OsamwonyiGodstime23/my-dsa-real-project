import { createApp } from "./http/app.js";
import { config } from "./config.js";
import { createDatabase } from "./db/connection.js";
import { createSqliteRepository } from "./repositories/sqlite.js";
import { createBookingService } from "./services/bookingService.js";
import { createEventService } from "./services/eventService.js";
import { createAuthService } from "./services/authService.js";
import { createSeatService } from "./services/seatService.js";
import { createWaitlistService } from "./services/waitlistService.js";
import { createCheckinService } from "./services/checkinService.js";
import { createMaintenanceJob } from "./jobs/maintenance.js";
import { mockPaymentGateway } from "./lib/mockPaymentGateway.js";

const database = createDatabase();
const repository = createSqliteRepository(database);
const authService = createAuthService(repository);
const seatService = createSeatService(repository);
const waitlistService = createWaitlistService(repository, seatService);
const bookingService = createBookingService(repository, mockPaymentGateway, {
  seatService,
  waitlistService
});
const checkinService = createCheckinService(repository);
const server = createApp({
  authService,
  eventService: createEventService(repository),
  bookingService,
  waitlistService,
  checkinService
});
server.listen(config.port, () => {
  console.log(`Event ticketing server listening on port ${config.port}`);
});

const maintenance = createMaintenanceJob({ bookingService, waitlistService });
const maintenanceTimer = setInterval(() => {
  maintenance.run().catch((error) => {
    console.error("Ticketing maintenance failed:", error);
  });
}, 60 * 1000);
maintenanceTimer.unref();
