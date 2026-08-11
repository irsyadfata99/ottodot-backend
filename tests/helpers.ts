import { pool } from "../src/config/db";

/**
 * Wipes all rows (keeping schema) and resets identity sequences, so every
 * test starts from a known-empty state instead of relying on seed.sql.
 */
export async function resetDb(): Promise<void> {
  await pool.query(`
    TRUNCATE TABLE payment_attempts, bookings, trial_classes, students, parents
    RESTART IDENTITY CASCADE
  `);
}

export interface Fixtures {
  parentId: number;
  studentAId: number; // primary student used in most tests
  studentBId: number; // a second, different student (for duplicate/roster tests)
  classFullId: number; // capacity 1, easy to fill for overbooking / race tests
  classOpenId: number; // capacity 4, plenty of room
}

/**
 * Inserts a small, known dataset: one parent with two children, one trial
 * class with capacity 1 (to make overbooking/race conditions trivial to
 * trigger) and one with normal capacity 4.
 */
export async function seedFixtures(): Promise<Fixtures> {
  const parent = await pool.query(
    `INSERT INTO parents (name, email) VALUES ('Test Parent', 'parent@test.com') RETURNING id`,
  );
  const parentId = parent.rows[0].id;

  const studentA = await pool.query(
    `INSERT INTO students (parent_id, name) VALUES ($1, 'Student A') RETURNING id`,
    [parentId],
  );
  const studentB = await pool.query(
    `INSERT INTO students (parent_id, name) VALUES ($1, 'Student B') RETURNING id`,
    [parentId],
  );

  const classFull = await pool.query(
    `INSERT INTO trial_classes (subject, starts_at, capacity)
     VALUES ('Race Test Class', now() + interval '1 day', 1) RETURNING id`,
  );
  const classOpen = await pool.query(
    `INSERT INTO trial_classes (subject, starts_at, capacity)
     VALUES ('Open Class', now() + interval '1 day', 4) RETURNING id`,
  );

  return {
    parentId,
    studentAId: studentA.rows[0].id,
    studentBId: studentB.rows[0].id,
    classFullId: classFull.rows[0].id,
    classOpenId: classOpen.rows[0].id,
  };
}
