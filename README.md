# Ottodot Trial Class Booking System

A trial-class booking system built for Ottodot's Senior Full-Stack take-home
assignment. Parents can book a trial class for their child, go through a
mock payment step, and see the resulting booking status. Admins/teachers can
view the confirmed roster per class.

> ⏱️ **Time spent:** ~[FILL IN — e.g. "4 hours"]

---

## What was built

- **Booking flow**: pick a child → pick an available trial class → submit →
  mock payment (success or forced failure) → status shown immediately.
- **Class list with live availability**: seats left / full state, computed
  server-side from confirmed bookings.
- **Admin roster view**: confirmed students per trial class (name, parent
  name, parent email, booking id).
- **Core invariants enforced at the data layer, not just in application code**:
  - No duplicate **confirmed** booking for the same child + class.
  - No more than `capacity` confirmed bookings per class (no overbooking).
  - A failed payment never puts a child on the confirmed roster.
  - **Last-seat race condition** is handled correctly: if two parents both
    complete payment for the last seat at nearly the same time, exactly one
    ends up `confirmed` and the other ends up `payment_failed` — never two
    confirmed, never a phantom "confirmed" that later has to be reversed.

## Tech stack

- **Backend**: Node.js, Express, TypeScript, PostgreSQL (`pg`), Zod for
  request validation, Jest for tests.
- **Frontend**: React + Vite + TypeScript, plain CSS (no UI framework — kept
  deliberately simple; see "What was cut" below).

---

## How to run

### Prerequisites

- Node.js 18+
- PostgreSQL running locally (or any reachable instance)

### 1. Database

```bash
createdb ottodot_trial_booking   # or use an existing empty database
psql ottodot_trial_booking -f backend/src/db/schema.sql
psql ottodot_trial_booking -f backend/src/db/seed.sql
```

`seed.sql` assumes it's run against a **freshly created, empty** database —
it relies on `SERIAL` ids starting at 1. If you need to reseed, truncate
first (see `backend/tests/helpers.ts` → `resetDb()` for the exact statement)
or drop and recreate the database.

### 2. Backend

```bash
cd backend
cp .env.example .env   # fill in DATABASE_URL, PORT
npm install
npm run dev             # starts the API (default http://localhost:3000)
```

### 3. Frontend

```bash
cd frontend
cp .env.example .env   # set VITE_API_BASE_URL to the backend URL
npm install
npm run dev             # starts Vite (default http://localhost:5173)
```

### 4. Tests

```bash
cd backend
npm test
```

Tests use their own fixtures (`tests/helpers.ts`, `resetDb()` +
`seedFixtures()`) and truncate the DB before each test — they do **not**
depend on `seed.sql`. Run them against a database you don't mind being
wiped (a local/dev DB, not anything with data you care about).

---

## Manually verifying the race condition

The seed data includes a class (`Science Trial`, id 2) with exactly 3/4
seats confirmed — one seat left. To see the race condition handled live:

1. Open two browser tabs on the booking page.
2. In each tab, book **different children** into `Science Trial`.
3. Click "Pay Now" in both tabs as close together as possible.
4. Exactly one will show `Confirmed`; the other will show `Payment Failed`
   (reason: class is now full). Refresh the roster tab — it will show
   exactly 1 confirmed student added, never 2.

This is also covered by an automated test (`booking.test.ts` →
"last-seat race condition") that fires 2 and then 5 concurrent payment
confirmations at a single-seat class and asserts exactly one winner.

---

## Key architectural / data-model decisions

### Why row-level locking (`SELECT ... FOR UPDATE`) instead of optimistic locking

The confirmation step (`confirmBookingPayment`) locks the `trial_classes`
row with `FOR UPDATE` before re-counting confirmed bookings and running the
mock payment. This serializes concurrent confirmations for the _same_
class — a second request has to wait for the first transaction to commit
or roll back before it can even read a fresh count.

I chose pessimistic locking over optimistic locking (e.g. a version column

- retry) because:

* The payment step is the exact moment we need correctness, and it's
  low-frequency/low-latency enough that blocking briefly is a non-issue.
* It avoids writing retry logic in the application layer for a case where
  "wait until we can be conclusive" is simpler than "act and revert."
* It keeps the logic in one transaction instead of spread across a
  compare-and-swap and a compensating cancellation.

### Why a partial unique index instead of a full unique constraint

```sql
CREATE UNIQUE INDEX unique_confirmed_booking_per_student_class
ON bookings (student_id, trial_class_id)
WHERE status = 'confirmed';
```

This is the actual guarantee against duplicate bookings — independent of
the row lock, in case any code path ever writes to `confirmed` outside
`confirmBookingPayment`. It's scoped with `WHERE status = 'confirmed'`
deliberately: a student can have multiple `payment_failed` or
`pending_payment` rows for the same class (e.g. retrying after a failed
payment) without hitting a constraint violation — only a second
**confirmed** row for the same (student, class) pair is disallowed.

An earlier draft of the schema had a full `UNIQUE (student_id,
trial_class_id, status)` table constraint, which was a bug — it blocked
those legitimate retry cases too. It was removed in favor of relying
solely on the partial index.

### Two layers of duplicate/capacity protection

- `createBooking` does a fast pre-check (plain `SELECT`) so most invalid
  requests fail immediately with a clear error, without needing a lock.
- `confirmBookingPayment` re-checks both capacity and duplicate-confirmed
  status **inside the locked transaction**, right before running payment.
  This is the check that actually matters for correctness — the pre-check
  in `createBooking` is a UX nicety, not the guarantee.

### Payment failure semantics

A failed payment (including "class filled up while you were paying") is
modeled as a **successful API call describing an outcome**, not an HTTP
error — `POST /bookings/:id/pay` returns `200` with the booking in
`payment_failed` status (plus an optional `reason`). Only genuine failures
(booking not found, already processed, real duplicate-confirmed conflict)
are surfaced as non-2xx errors. This keeps "the payment gateway said no"
and "the request itself was invalid" as clearly distinct failure modes for
the frontend to branch on.

---

## Assumptions

- One trial class booking per (student, class) pair is the only thing that
  needs to be unique — a student _can_ be confirmed in multiple different
  classes.
- Payment is fully mocked; there's no real payment gateway integration, and
  "failure" is either random or explicitly forced via a `forceFail` flag
  (used by the "Simulate Failed Payment" button in the UI, and by tests).
- Parent/child selection in the frontend is backed by hardcoded seed data
  (see "What was cut" below) rather than a real parent-facing account
  system — out of scope for this assignment.
- `capacity` is fixed per class at creation time; there's no admin UI to
  change it.

## What was deliberately cut (out of scope for the timebox)

- **No `GET /parents` / `GET /students` endpoints or parent
  login/accounts.** The frontend hardcodes the same students from
  `seed.sql` in a dropdown. In a real system this would be a proper
  authenticated parent flow.
- **No `react-router` / URL-based routing.** The frontend switches between
  "Book a Trial" and "Admin: Roster" with simple tab state, not routes.
  Fine for a demo, not fine for deep-linking or a real admin panel.
- **No `cancelled` booking flow.** The status exists in the schema/type but
  there's no UI or endpoint to cancel a booking.
- **No retry/backoff or queueing for the lock wait.** Under the row lock,
  a second request simply waits for the transaction to finish; there's no
  explicit timeout tuning beyond Postgres/pg-pool defaults. Under very high
  concurrency this could pile up waiting connections — see "what I'd
  monitor" below.
- **No pagination** on the classes list or roster — fine at the scale of a
  trial-class product, not fine at real scale.
- **Minimal frontend polish.** Plain CSS, no design system, no loading
  skeletons — intentional, since the assignment says backend/data-model
  judgment is what's being evaluated.

## What I'd monitor in production

- **Lock wait time on `trial_classes` during confirmation.** If a class
  becomes a hot spot (many parents confirming near-simultaneously), the
  `FOR UPDATE` serialization could become a bottleneck. I'd track p95/p99
  time spent in `confirmBookingPayment` and alert if it climbs.
- **Rate of `CLASS_FULL` outcomes vs. successful confirmations**, to
  understand how often parents are losing the last-seat race — a high rate
  might justify a "waitlist" feature.
- **Rate of `payment_failed`** broken out by reason (genuine mock failure
  vs. class-full-race) — these look the same in the UI today but mean
  different things operationally.
- **DB connection pool saturation**, since row locks hold a connection for
  the duration of the transaction.

## Next steps (if I had more time)

- Real parent authentication + a proper `/students` endpoint instead of
  hardcoded seed data in the frontend.
- A waitlist for full classes, with automatic promotion if a confirmed
  booking is cancelled.
- Idempotency key on `POST /bookings/:id/pay` so a network retry from the
  client can't double-submit a payment attempt.
- Replace the tab-based frontend nav with `react-router` once there's a
  real need for deep links (e.g. sharing a link to a specific class's
  roster).
- Structured logging + the monitoring points above wired up to an actual
  observability stack.
