import { PoolClient } from "pg";
import { pool, withTransaction } from "../config/db";
import { processMockPayment } from "./payment.service";
import { Booking, TrialClassWithAvailability, RosterEntry } from "../types";

export class BookingError extends Error {
  constructor(
    message: string,
    public code: string,
    public status = 400,
  ) {
    super(message);
    this.name = "BookingError";
  }
}

/** Postgres unique_violation error code. */
const PG_UNIQUE_VIOLATION = "23505";

/**
 * List trial classes with live availability (confirmed count / seats left).
 */
export async function listClassesWithAvailability(): Promise<
  TrialClassWithAvailability[]
> {
  const { rows } = await pool.query(`
    SELECT
      tc.id,
      tc.subject,
      tc.starts_at,
      tc.capacity,
      COUNT(b.id) FILTER (WHERE b.status = 'confirmed') AS confirmed_count,
      tc.capacity - COUNT(b.id) FILTER (WHERE b.status = 'confirmed') AS available_seats
    FROM trial_classes tc
    LEFT JOIN bookings b ON b.trial_class_id = tc.id
    GROUP BY tc.id
    ORDER BY tc.starts_at ASC
  `);

  return rows.map((r) => ({
    ...r,
    capacity: Number(r.capacity),
    confirmed_count: Number(r.confirmed_count),
    available_seats: Number(r.available_seats),
  }));
}

/**
 * Step 1: Parent submits a trial booking request.
 * Creates a row in `pending_payment` state. Does NOT touch capacity yet -
 * capacity is only enforced at confirmation time (see confirmBookingPayment).
 *
 * Two layers of duplicate-confirmed-booking protection here:
 *   1. A fast pre-check (SELECT) so we can fail fast with a friendly error
 *      in the common case.
 *   2. A try/catch around the INSERT itself: if two requests race past the
 *      pre-check at the same time, the DB's partial unique index
 *      (unique_confirmed_booking_per_student_class) is the real guarantee.
 *      That only fires on the eventual UPDATE to 'confirmed' inside
 *      confirmBookingPayment though - this catch here is defensive, in case
 *      any future code path ever inserts directly with status='confirmed'.
 */
export async function createBooking(
  studentId: number,
  trialClassId: number,
): Promise<Booking> {
  const existing = await pool.query(
    `SELECT id FROM bookings
     WHERE student_id = $1 AND trial_class_id = $2 AND status = 'confirmed'`,
    [studentId, trialClassId],
  );

  if (existing.rows.length > 0) {
    throw new BookingError(
      "This student already has a confirmed booking for this class.",
      "DUPLICATE_CONFIRMED_BOOKING",
      409,
    );
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO bookings (student_id, trial_class_id, status)
       VALUES ($1, $2, 'pending_payment')
       RETURNING *`,
      [studentId, trialClassId],
    );

    return rows[0];
  } catch (err: any) {
    if (err?.code === PG_UNIQUE_VIOLATION) {
      throw new BookingError(
        "This student already has a confirmed booking for this class.",
        "DUPLICATE_CONFIRMED_BOOKING",
        409,
      );
    }
    throw err;
  }
}

/**
 * Step 2: Parent completes the mock payment for a pending booking.
 *
 * This is the critical section for the last-seat race condition.
 * Strategy:
 *   1. Open a transaction.
 *   2. `SELECT ... FOR UPDATE` the trial_classes row - this serializes
 *      any concurrent confirmation attempt for the SAME class. A second
 *      request for the same class will block here until this transaction
 *      commits or rolls back.
 *   3. Re-count confirmed bookings for the class INSIDE the transaction,
 *      after acquiring the lock, so the count is guaranteed fresh.
 *   4. Only if there is still room do we run the mock payment and
 *      confirm the booking. Otherwise we fail it as "class full" without
 *      even attempting payment.
 *   5. The DB-level partial unique index on (student_id, trial_class_id)
 *      WHERE status = 'confirmed' is a second, independent guarantee
 *      against duplicate confirmed bookings. The UPDATE below is also
 *      wrapped so that if it ever fires, it's translated into a
 *      BookingError instead of a raw Postgres error.
 */
export async function confirmBookingPayment(
  bookingId: number,
  options?: { forceFail?: boolean },
): Promise<Booking> {
  return withTransaction(async (client: PoolClient) => {
    const bookingResult = await client.query(
      `SELECT * FROM bookings WHERE id = $1 FOR UPDATE`,
      [bookingId],
    );

    if (bookingResult.rows.length === 0) {
      throw new BookingError("Booking not found.", "BOOKING_NOT_FOUND", 404);
    }

    const booking: Booking = bookingResult.rows[0];

    if (booking.status !== "pending_payment") {
      throw new BookingError(
        `Booking is not payable in status '${booking.status}'.`,
        "INVALID_BOOKING_STATE",
        409,
      );
    }

    // Lock the trial_classes row - this is what serializes concurrent
    // confirmations for the same class (the last-seat race).
    const classResult = await client.query(
      `SELECT * FROM trial_classes WHERE id = $1 FOR UPDATE`,
      [booking.trial_class_id],
    );

    if (classResult.rows.length === 0) {
      throw new BookingError("Trial class not found.", "CLASS_NOT_FOUND", 404);
    }

    const trialClass = classResult.rows[0];

    const countResult = await client.query(
      `SELECT COUNT(*) FROM bookings
       WHERE trial_class_id = $1 AND status = 'confirmed'`,
      [booking.trial_class_id],
    );
    const confirmedCount = parseInt(countResult.rows[0].count, 10);

    if (confirmedCount >= trialClass.capacity) {
      // Class filled up while this booking was pending (lost the race).
      await client.query(
        `UPDATE bookings SET status = 'payment_failed' WHERE id = $1`,
        [bookingId],
      );
      await client.query(
        `INSERT INTO payment_attempts (booking_id, status) VALUES ($1, 'failed')`,
        [bookingId],
      );
      throw new BookingError(
        "This class is now full. Payment was not processed.",
        "CLASS_FULL",
        409,
      );
    }

    // Duplicate-confirmed-booking guard, rechecked under lock.
    const dupResult = await client.query(
      `SELECT id FROM bookings
       WHERE student_id = $1 AND trial_class_id = $2 AND status = 'confirmed'`,
      [booking.student_id, booking.trial_class_id],
    );
    if (dupResult.rows.length > 0) {
      await client.query(
        `UPDATE bookings SET status = 'payment_failed' WHERE id = $1`,
        [bookingId],
      );
      await client.query(
        `INSERT INTO payment_attempts (booking_id, status) VALUES ($1, 'failed')`,
        [bookingId],
      );
      throw new BookingError(
        "This student is already confirmed for this class.",
        "DUPLICATE_CONFIRMED_BOOKING",
        409,
      );
    }

    // Room available - attempt the mock payment.
    const paymentStatus = await processMockPayment(options);

    await client.query(
      `INSERT INTO payment_attempts (booking_id, status) VALUES ($1, $2)`,
      [bookingId, paymentStatus],
    );

    if (paymentStatus === "failed") {
      const failed = await client.query(
        `UPDATE bookings SET status = 'payment_failed' WHERE id = $1 RETURNING *`,
        [bookingId],
      );
      return failed.rows[0];
    }

    try {
      const confirmed = await client.query(
        `UPDATE bookings SET status = 'confirmed' WHERE id = $1 RETURNING *`,
        [bookingId],
      );
      return confirmed.rows[0];
    } catch (err: any) {
      if (err?.code === PG_UNIQUE_VIOLATION) {
        // Belt-and-suspenders: should be unreachable given the row lock
        // above, but if it ever fires, fail cleanly instead of leaking a
        // raw Postgres error.
        await client.query(
          `UPDATE bookings SET status = 'payment_failed' WHERE id = $1`,
          [bookingId],
        );
        throw new BookingError(
          "This student is already confirmed for this class.",
          "DUPLICATE_CONFIRMED_BOOKING",
          409,
        );
      }
      throw err;
    }
  });
}

export async function getBooking(bookingId: number): Promise<Booking> {
  const { rows } = await pool.query(`SELECT * FROM bookings WHERE id = $1`, [
    bookingId,
  ]);
  if (rows.length === 0) {
    throw new BookingError("Booking not found.", "BOOKING_NOT_FOUND", 404);
  }
  return rows[0];
}

/**
 * Roster for a trial class - only CONFIRMED students, for admin/teacher view.
 */
export async function getClassRoster(
  trialClassId: number,
): Promise<RosterEntry[]> {
  const { rows } = await pool.query(
    `SELECT
       b.id AS booking_id,
       s.id AS student_id,
       s.name AS student_name,
       p.name AS parent_name,
       p.email AS parent_email
     FROM bookings b
     JOIN students s ON s.id = b.student_id
     JOIN parents p ON p.id = s.parent_id
     WHERE b.trial_class_id = $1 AND b.status = 'confirmed'
     ORDER BY b.created_at ASC`,
    [trialClassId],
  );
  return rows;
}
