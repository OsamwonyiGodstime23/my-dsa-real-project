# API examples

Start the server with `npm start` in one terminal. Each write request uses
`x-user-id` as the caller identity; these examples use `organizer-1` for setup
and `attendee-1` for booking and payment.

## Create an event

```sh
curl -X POST http://localhost:3000/api/events \
  -H "content-type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"title":"Lagos Tech Meetup","city":"Lagos","venue":"Civic Centre","date":"2027-05-10"}'
```

Use the returned event `id` to create a ticket tier:

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/tiers \
  -H "content-type: application/json" \
  -H "x-user-id: organizer-1" \
  -d '{"name":"General","priceCents":500000,"capacity":100}'
```

## Publish the event

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/publish \
  -H "x-user-id: organizer-1"
```

To take it out of the public list:

```sh
curl -X POST http://localhost:3000/api/events/EVENT_ID/unpublish \
  -H "x-user-id: organizer-1"
```

## Search published events

```sh
curl "http://localhost:3000/api/events?q=tech&city=Lagos&maxPriceCents=600000&onlyAvailable=true&sortBy=date"
```

## Book tickets

```sh
curl -X POST http://localhost:3000/api/bookings \
  -H "content-type: application/json" \
  -H "x-user-id: attendee-1" \
  -d '{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}'
```

## Pay for a booking

Use the booking `reference` returned by the booking request. A successful mock
payment requires no card details:

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/pay \
  -H "x-user-id: attendee-1"
```

To simulate a declined payment and leave the booking pending, send
`{"decline":true}` as a JSON body.

## Cancel an unpaid booking

```sh
curl -X POST http://localhost:3000/api/bookings/BOOKING_REFERENCE/cancel \
  -H "x-user-id: attendee-1"
```
