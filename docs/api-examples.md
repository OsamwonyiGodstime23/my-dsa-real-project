# API examples

Set both `JWT_SECRET` and `TICKET_TOKEN_SECRET` before starting the server.
Use private random values of at least 32 characters, and never reuse one secret
for both purposes.

```powershell
$env:JWT_SECRET = "replace-with-a-private-random-secret"
$env:TICKET_TOKEN_SECRET = "replace-with-a-different-private-random-secret"
npm start
```

Sign up or log in to receive a bearer token. Use the `token` value in the
`Authorization` header for protected requests.

## Sign up and log in

```sh
curl -X POST http://localhost:3000/api/auth/signup \
  -H "content-type: application/json" \
  -d '{"email":"organizer@example.test","password":"correct-horse-battery","role":"organizer"}'
```

```sh
curl -X POST http://localhost:3000/api/auth/login \
  -H "content-type: application/json" \
  -d '{"email":"organizer@example.test","password":"correct-horse-battery"}'
```

The signup and login response contains a `user` object and a signed `token`.
The response never contains the password or its stored hash.

## Create an event

```sh
curl -X POST http://localhost:3000/api/events \
  -H "content-type: application/json" \
  -H "Authorization: Bearer ORGANIZER_TOKEN" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Civic Centre","date":"2027-05-10"}'
```

Use the returned event `id` to create a ticket tier:

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "content-type: application/json" \
  -H "Authorization: Bearer ORGANIZER_TOKEN" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

## Publish the event

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```

To take it out of the public list:

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/unpublish \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```

## Search published events

```sh
curl "http://localhost:3000/api/events?q=tech&city=Lagos&maxPriceCents=600000&onlyAvailable=true&sortBy=date"
```

## Book tickets

```sh
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "Authorization: Bearer ATTENDEE_TOKEN" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}'
```

## Read your bookings and pay

```sh
curl http://localhost:3000/api/bookings \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

Use a booking `reference` from the response to read or pay for your booking.
Other attendees' bookings are returned as `NOT_FOUND`.

```sh
curl http://localhost:3000/api/bookings/BOOKING_REFERENCE \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/pay \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

To simulate a declined payment and leave the booking pending, send
`{"decline":true}` as a JSON body.

## Cancel an unpaid booking

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/cancel \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

## Preview and cancel a booking

Preview the refund before asking the attendee to confirm cancellation:

```sh
curl http://localhost:3000/api/bookings/BOOKING_REFERENCE/cancellation-quote \
  -H "Authorization: Bearer TOKEN"
```

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/cancel \
  -H "Authorization: Bearer TOKEN"
```

Paid bookings are refunded according to the time remaining before the event.
Pending bookings are cancelled without a refund. Unpaid bookings expire after
10 minutes.

## Join a waitlist and accept an offer

Join a sold-out ticket tier. The requested quantity must be available together
before an offer is made:

```sh
curl -X POST http://localhost:3000/api/waitlist \
  -H "content-type: application/json" \
  -H "Authorization: Bearer TOKEN" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}'
```

Read active offers for the signed-in attendee. Offers hold the seats for
10 minutes:

```sh
curl http://localhost:3000/api/waitlist/offers \
  -H "Authorization: Bearer TOKEN"
```

Accept an offer before its `expiresAt` time:

```sh
curl -X POST http://localhost:3000/api/waitlist/offers/OFFER_ID/accept \
  -H "Authorization: Bearer TOKEN"
```

## Current user and organizer dashboard

```sh
curl http://localhost:3000/api/auth/me \
  -H "Authorization: Bearer ATTENDEE_TOKEN"
```

```sh
curl http://localhost:3000/api/organizer/events \
  -H "Authorization: Bearer ORGANIZER_TOKEN"
```
