# Security checklist

- [ ] Keep `JWT_SECRET` and `TICKET_TOKEN_SECRET` out of Git and configure both as independent secrets.
- [ ] Store password hashes only; never log or return passwords.
- [ ] Sign ticket codes with HMAC-SHA256 using only a booking reference and issue time.
- [ ] Require bearer authentication and enforce attendee, organizer, and staff roles on the server.
- [ ] Check in only paid tickets with an atomic update; reject cancelled, refunded, and already-used tickets.
- [ ] Apply a restrictive Content Security Policy, MIME-sniffing protection, and a strict referrer policy.
- [ ] Rate-limit login and check-in attempts by client IP.
- [ ] Review CI test results before merging changes.
