# Engineering Decisions

## Problem Understanding

Building two features on top of an existing event ticketing platform:

1. **Ticket Transfer** — Attendees can transfer a confirmed ticket to another registered user by email. Immediate, no approval workflow.
2. **Event Waitlist** — When an event is sold out, attendees can join a waitlist. When a cancellation happens, the next person on the waitlist is automatically promoted to a confirmed ticket.

Key challenges:

- Transfer must invalidate the original ticket and issue fresh credentials to the recipient
- Waitlist auto-promotion must be atomic with the cancellation to avoid race conditions
- The schema already has a `WAITLISTED` booking status and the seed creates waitlisted entries — I need to stay consistent with this pattern
- The `transfer.ts` utility already exists and handles the cancel+create cycle — I should reuse it rather than duplicate logic

## Approach

### Data Model

- **No new tables.** The existing `Booking` model with `status: WAITLISTED` is the right pattern — the seed already uses it and a previous developer clearly intended this approach.
- Add `waitlistPosition` (Int, nullable) to `Booking` to track queue order for display. Position is assigned at join time using `COUNT` of existing waitlist entries + 1.
- Positions are display-only; actual promotion order uses `createdAt` ASC (FIFO) to avoid gaps from leaves causing confusion.

### Story 1: Ticket Transfer

- New endpoint: `POST /api/bookings/:id/transfer` with `{ recipientEmail }` body
- Reuse existing `transferBooking()` utility from `lib/transfer.ts` — it already handles cancel+create + capacity counters correctly
- Validations: booking must be CONFIRMED, must belong to requesting user, recipient must exist, no self-transfers
- Frontend: add transfer form to `/tickets/[id]` page below the QR code

### Story 2: Waitlist

- Fill in the stub `waitlist.ts` with three endpoints:
  - `POST /api/waitlist/:eventId/join`
  - `DELETE /api/waitlist/:eventId/leave`
  - `GET /api/waitlist/:eventId/position`
- Auto-promotion: hook into the existing `DELETE /api/bookings/:id` cancellation handler — after decrementing capacity, find the earliest waitlisted booking (by `createdAt`) and promote it to CONFIRMED with fresh ticket credentials
- Frontend: show "Join Waitlist" on sold-out events, show position on bookings page, show WAITLISTED badge

### Why reuse `transferBooking()` over a simple `userId` update

The comment in `transfer.ts` itself documents this trade-off. For attendee transfers, a direct `userId` update would be simpler and preserve booking continuity. However, the existing utility already works correctly, is tested by the organizer reassignment flow, and issuing fresh credentials on transfer is actually a security benefit (old QR codes become invalid). I'll use it.

### Why synchronous auto-promotion

Async promotion (queues, jobs) would be over-engineering for this scale. Doing it inside the cancellation transaction ensures atomicity — either the cancel + promotion both succeed or both roll back.

## Risks & Assumptions

- **Assumption:** Waitlist position gaps (when someone leaves mid-queue) are acceptable — positions are reassigned on display by re-querying order, not stored permanently.
- **Assumption:** A user can only be on the waitlist once per event (enforced server-side).
- **Risk:** The `transferBooking()` utility does a decrement+increment capacity dance. If the event is at exact capacity during transfer, this briefly dips below capacity which could allow a race condition. Acceptable for this scope.
- **Question for PM:** Should waitlisted users be charged at promotion time? Assuming no payment simulation needed (existing bookings use `pricePaid: 0` for waitlist, promoted booking inherits event price).

## Implementation Sequence

1. Schema change — add `waitlistPosition` to Booking, run `db push`
2. Backend: Transfer endpoint (`POST /api/bookings/:id/transfer`)
3. Backend: Waitlist endpoints (join, leave, position)
4. Backend: Hook auto-promotion into cancellation flow
5. Frontend: Transfer UI on ticket page
6. Frontend: Waitlist UI on event page + bookings page
7. Frontend: API client + type updates
8. Tests: API-level tests for both stories including edge cases
