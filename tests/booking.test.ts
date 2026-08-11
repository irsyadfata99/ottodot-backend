import { pool } from "../src/config/db";
import {
  createBooking,
  confirmBookingPayment,
  getClassRoster,
  BookingError,
} from "../src/services/booking.service";
import { resetDb, seedFixtures, Fixtures } from "./helpers";

describe("Trial booking system", () => {
  let fx: Fixtures;

  beforeEach(async () => {
    await resetDb();
    fx = await seedFixtures();
  });

  afterAll(async () => {
    await pool.end();
  });

  describe("happy path", () => {
    it("creates a pending booking then confirms it on successful payment", async () => {
      const booking = await createBooking(fx.studentAId, fx.classOpenId);
      expect(booking.status).toBe("pending_payment");

      const confirmed = await confirmBookingPayment(booking.id);
      expect(confirmed.status).toBe("confirmed");

      const roster = await getClassRoster(fx.classOpenId);
      expect(roster).toHaveLength(1);
      expect(roster[0].student_id).toBe(fx.studentAId);
    });
  });

  describe("duplicate confirmed booking", () => {
    it("rejects a second confirmed booking for the same child + class", async () => {
      const first = await createBooking(fx.studentAId, fx.classOpenId);
      await confirmBookingPayment(first.id);

      // Insert a second PENDING booking directly via SQL, bypassing
      // createBooking's own early duplicate check, so we can verify
      // confirmBookingPayment's independent guard (the one that matters
      // for the race condition, since it runs under the row lock).
      const secondRow = await pool.query(
        `INSERT INTO bookings (student_id, trial_class_id, status)
         VALUES ($1, $2, 'pending_payment') RETURNING *`,
        [fx.studentAId, fx.classOpenId],
      );
      const second = secondRow.rows[0];

      await expect(confirmBookingPayment(second.id)).rejects.toThrow(
        BookingError,
      );

      const roster = await getClassRoster(fx.classOpenId);
      expect(roster).toHaveLength(1); // still just the one confirmed booking
    });

    it("createBooking itself rejects when a confirmed duplicate already exists", async () => {
      const first = await createBooking(fx.studentAId, fx.classOpenId);
      await confirmBookingPayment(first.id);

      await expect(
        createBooking(fx.studentAId, fx.classOpenId),
      ).rejects.toThrow(BookingError);
    });
  });

  describe("overbooking prevention", () => {
    it("does not allow more than `capacity` confirmed bookings", async () => {
      // classFull has capacity 1
      const bookingA = await createBooking(fx.studentAId, fx.classFullId);
      const confirmedA = await confirmBookingPayment(bookingA.id);
      expect(confirmedA.status).toBe("confirmed");

      const bookingB = await createBooking(fx.studentBId, fx.classFullId);
      const resultB = await confirmBookingPayment(bookingB.id).catch((e) => e);
      expect(resultB).toBeInstanceOf(BookingError);
      expect((resultB as BookingError).code).toBe("CLASS_FULL");

      const roster = await getClassRoster(fx.classFullId);
      expect(roster).toHaveLength(1);
      expect(roster[0].student_id).toBe(fx.studentAId);
    });
  });

  describe("payment failure", () => {
    it("does not add the child to the confirmed roster on payment failure", async () => {
      const booking = await createBooking(fx.studentAId, fx.classOpenId);
      const failed = await confirmBookingPayment(booking.id, {
        forceFail: true,
      });

      expect(failed.status).toBe("payment_failed");

      const roster = await getClassRoster(fx.classOpenId);
      expect(roster).toHaveLength(0);
    });

    it("allows a fresh booking + payment after a prior payment failure", async () => {
      const firstAttempt = await createBooking(fx.studentAId, fx.classOpenId);
      await confirmBookingPayment(firstAttempt.id, { forceFail: true });

      const secondAttempt = await createBooking(fx.studentAId, fx.classOpenId);
      const confirmed = await confirmBookingPayment(secondAttempt.id);
      expect(confirmed.status).toBe("confirmed");
    });
  });

  describe("last-seat race condition", () => {
    it("confirms at most one of two concurrent payments for the last seat", async () => {
      // classFullId has capacity 1 - both users are racing for that 1 seat.
      const bookingA = await createBooking(fx.studentAId, fx.classFullId);
      const bookingB = await createBooking(fx.studentBId, fx.classFullId);

      // Fire both payment confirmations concurrently, simulating User A
      // and User B both completing payment at nearly the same time.
      const [resultA, resultB] = await Promise.allSettled([
        confirmBookingPayment(bookingA.id),
        confirmBookingPayment(bookingB.id),
      ]);

      const outcomes = [resultA, resultB].map((r) =>
        r.status === "fulfilled" ? r.value.status : "rejected",
      );

      const confirmedCount = outcomes.filter((o) => o === "confirmed").length;
      expect(confirmedCount).toBe(1); // exactly one winner

      // the loser should end up payment_failed (not left pending, not confirmed)
      const nonConfirmed = outcomes.filter((o) => o !== "confirmed");
      expect(nonConfirmed).toHaveLength(1);
      expect(["payment_failed", "rejected"]).toContain(nonConfirmed[0]);

      // roster must reflect exactly 1 confirmed student - never 2
      const roster = await getClassRoster(fx.classFullId);
      expect(roster).toHaveLength(1);
    });

    it("holds under a higher-concurrency burst (5 requests, 1 seat)", async () => {
      const students = [];
      for (let i = 0; i < 5; i++) {
        const s = await pool.query(
          `INSERT INTO students (parent_id, name) VALUES ($1, $2) RETURNING id`,
          [fx.parentId, `Burst Student ${i}`],
        );
        students.push(s.rows[0].id);
      }

      const bookings = await Promise.all(
        students.map((studentId) => createBooking(studentId, fx.classFullId)),
      );

      const results = await Promise.allSettled(
        bookings.map((b) => confirmBookingPayment(b.id)),
      );

      const confirmedCount = results.filter(
        (r) => r.status === "fulfilled" && r.value.status === "confirmed",
      ).length;

      expect(confirmedCount).toBe(1);

      const roster = await getClassRoster(fx.classFullId);
      expect(roster).toHaveLength(1);
    });
  });
});
