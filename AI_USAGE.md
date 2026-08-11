# AI Usage

## Tools used

- **Claude** (Anthropic) — used throughout for backend code review and for
  scaffolding the entire frontend (types, API client, components, pages).

## What AI helped with

- **Frontend scaffolding end-to-end**: given the backend's actual route
  files, controllers, and `types/index.ts`, Claude generated the frontend's
  type definitions, a typed `fetch` wrapper (`api/client.ts`), per-resource
  API functions (`api/classes.ts`, `api/bookings.ts`, `api/roster.ts`),
  React components (`ClassList`, `BookingForm`, `StatusBanner`,
  `RosterTable`), pages, and plain CSS — built to match the backend's real
  request/response shapes rather than generic assumptions.
- **Backend code review**: Claude reviewed `schema.sql`,
  `booking.service.ts`, `payment.service.ts`, and `booking.test.ts` for
  correctness on the core invariants (duplicate confirmed bookings,
  overbooking, payment-failure handling, and the last-seat race condition),
  and caught two real bugs (see below).
- **Explaining trade-offs**: e.g. why row-level locking (`SELECT ... FOR
UPDATE`) was an appropriate choice for the race condition versus
  optimistic locking, which fed directly into the README's "architectural
  decisions" section.

## Where AI was wrong or had to be corrected

- **A schema bug Claude caught**: the original `schema.sql` had a table
  constraint `UNIQUE (student_id, trial_class_id, status)`, which applies
  to _every_ status value, not just `confirmed`. That would incorrectly
  block legitimate cases — e.g. a student having two `payment_failed` rows
  for the same class after retrying. Claude flagged this and it was
  replaced with reliance on the existing partial unique index
  (`WHERE status = 'confirmed'`), which is the correct scope.
- **A missing error-handling case Claude caught**: `createBooking`'s
  `INSERT` wasn't wrapped in a try/catch, so a Postgres unique-violation
  error (code `23505`) from a race at that layer would have leaked as a
  raw 500 instead of a clean `409 DUPLICATE_CONFIRMED_BOOKING`. Fixed by
  wrapping the insert and translating that specific error code.
- **Claude repeatedly guessed wrong about the API contract before seeing
  the real backend code**, and those guesses were corrected against the
  actual files rather than assumed correct:
  - Assumed routes were mounted under `/api/...` — the real backend mounts
    them at the root (`/classes`, `/bookings`, no prefix).
  - Assumed request bodies used `snake_case` (`student_id`,
    `trial_class_id`) matching the DB columns — the real Zod schema
    expects `camelCase` (`studentId`, `trialClassId`).
  - Assumed the error response shape was `{ message, code }` — the real
    shape (from the Express error handler) is `{ error, message }`.
  - Assumed `GET /classes/:id/roster` returned a bare array — the real
    controller wraps it as `{ trial_class_id, confirmed_count, students }`.
  - Each of these was only caught because the actual route/controller/
    `app.ts` files were shared and checked against, not because the model
    self-corrected — this is the main reason every API-contract detail in
    this project was verified against source files before being used,
    rather than trusted from a first guess.
- **A TypeScript build error Claude introduced**: the first version of
  `ApiError` used constructor parameter properties (`public code: ...`),
  which isn't allowed under this project's `erasableSyntaxOnly` TS setting.
  Fixed by declaring fields explicitly and assigning them in the
  constructor body instead.

## How the final result was verified

- Every API endpoint's path, HTTP method, request body shape, and response
  shape used in the frontend was checked directly against the backend's
  actual `routes/`, `controllers/`, and `app.ts` files — not assumed from
  convention.
- The backend's fixed files (`schema.sql`, `booking.service.ts`) were
  reviewed line-by-line against the specific invariants the assignment
  requires (no duplicate confirmed bookings, no overbooking, payment
  failure isolation, last-seat race condition), not just skimmed for
  general code quality.
- `npm test` was run after each backend fix to confirm the existing test
  suite (including the concurrent last-seat race tests) still passes.
