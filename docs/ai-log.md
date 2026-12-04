# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 1

### Prompt 1: Build 1 domain core (docs/build-1.md)
- **What I asked:** Implement the in-memory ticket booking domain, readable IDs, linked FIFO waitlist, demo, and lookup benchmark.
- **What came back:** The initial implementation had the main domain flows, but exported `referenceCode` rather than `newReference`, omitted validation for several fields, and used `Math.random` for benchmark targets.
- **What was wrong (or "nothing"):** I added the requested `newReference` API, strengthened input and safe-integer validation, made booking failures leave inventory unchanged, and switched benchmark selection to `node:crypto`. I was unsure whether an attendee waiting for a partial number of available seats should be admitted to the queue; the current rule queues only if that attendee's full requested quantity is unavailable.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** Add stable merge sort, event publishing and summaries, pure event search/filter/sort functions, Build 2 acceptance tests, and an `npm test` command.
- **What came back:** Added the requested domain behavior and 25 built-in tests; the existing demo now creates and publishes a complete event before booking.
- **What was wrong (or "nothing"):** The Build 2 document's S04 section had no class-written criteria, so tests cover publishing a tiered event, rejecting tierless publication, and hiding an unpublished event. Date-only range bounds use the ISO date portion so the entire written calendar day is included.

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 5

### Prompt 1: SQLite persistence and overselling reproduction (docs/build-5.md)
- **What I asked:** Replace the server's in-memory repository with SQLite, add an idempotent seed script, and demonstrate 50 simultaneous attempts for the last seat without fixing overselling.
- **What came back:** Added the SQLite schema/connection/repository, persistent server wiring, seed and overselling scripts, and npm commands.
- **What was wrong (or "nothing"):** The prompt named a root `README.md`, but the repository guide is `docs/README.md`; I read that guide instead. The race remains intentionally unfixed; SQLite's sold-seat constraint still holds while booking records can oversell because the service saves inventory from stale reads.

### Prompt 2: Atomic SQLite seat reservation (docs/build-5.md)
- **What I asked:** Move seat reservation to a single conditional SQLite update, report `SOLD_OUT` when it changes no rows, and prove that 50 concurrent requests produce one success.
- **What came back:** The SQLite repository now increments `sold` only when the requested seats fit, and the booking service uses that result instead of a prior availability check.
- **What was wrong (or "nothing"):** The earlier service checked a potentially stale availability value and then saved that stale total, allowing concurrent calls to overwrite each other's inventory. A process-local lock cannot coordinate separate server processes, and repeated reads can all observe the same stale seat count; the conditional database update is the single source of truth. No other uncertainty.

## Build 3

### Prompt 1: Build 3 architecture and server skeleton (docs/build-3.md)
- **What I asked:** Document the architecture, add the booking state machine, create a small HTTP router and static-file server, configure the port, and test the behavior.
- **What came back:** Added the requested diagrams, transition rules, HTTP endpoints, static-file containment checks, startup script, and built-in Node tests.
- **What was wrong (or "nothing"):** The prompt named a root `README.md`, but the repository keeps that guide at `docs/README.md`; I read the existing guide there instead. No Build 3 behavior needed correction after the focused tests.

## Build 6

### Prompt 1: Browser website on mock data (docs/build-6.md)
- **What I asked:** Build the browse, event detail, ticket selection, checkout countdown, and mock payment screens in plain HTML, CSS and browser modules.
- **What came back:** Added two static pages, mock data/API modules, DOM helper utilities, responsive styles, filter and sort controls, sold-out tiers, quantity limits, a countdown, and retryable declined-card feedback.
- **What was wrong (or "nothing"):** The mock API does not persist across full browser refreshes; the prompt explicitly requested mockData.js-backed data, so that is intentional. The project has no supplied browser test harness, so the UI was validated through static checks and a running local server rather than an automated DOM test. No other rule was uncertain.
