import { createApp } from "./http/app.js";
import { config } from "./config.js";
import { createMemoryRepository } from "./repositories/memory.js";
import { createBookingService } from "./services/bookingService.js";
import { createEventService } from "./services/eventService.js";
import { mockPaymentGateway } from "./lib/mockPaymentGateway.js";

const repository = createMemoryRepository();
const server = createApp({
  eventService: createEventService(repository),
  bookingService: createBookingService(repository, mockPaymentGateway)
});
server.listen(config.port, () => {
  console.log(`Event ticketing server listening on port ${config.port}`);
});
