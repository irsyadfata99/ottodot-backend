-- parents
CREATE TABLE parents (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL
);

-- students (anak dari parent)
CREATE TABLE students (
  id SERIAL PRIMARY KEY,
  parent_id INTEGER NOT NULL REFERENCES parents(id),
  name TEXT NOT NULL
);

-- trial_classes
CREATE TABLE trial_classes (
  id SERIAL PRIMARY KEY,
  subject TEXT NOT NULL,
  starts_at TIMESTAMP NOT NULL,
  capacity INTEGER NOT NULL DEFAULT 4
);

-- bookings
CREATE TABLE bookings (
  id SERIAL PRIMARY KEY,
  student_id INTEGER NOT NULL REFERENCES students(id),
  trial_class_id INTEGER NOT NULL REFERENCES trial_classes(id),
  status TEXT NOT NULL CHECK (status IN ('pending_payment', 'confirmed', 'payment_failed', 'cancelled')),
  created_at TIMESTAMP NOT NULL DEFAULT now()

  -- NOTE (fix): removed the old `UNIQUE (student_id, trial_class_id, status)`
  -- table constraint. It applied to EVERY status value, not just
  -- 'confirmed', so it incorrectly blocked legitimate cases like a student
  -- having two payment_failed bookings for the same class (retry after a
  -- failed payment). The only duplicate we actually need to prevent is a
  -- duplicate CONFIRMED booking, which is enforced below by the partial
  -- unique index instead.
);

-- payment_attempts
CREATE TABLE payment_attempts (
  id SERIAL PRIMARY KEY,
  booking_id INTEGER NOT NULL REFERENCES bookings(id),
  status TEXT NOT NULL CHECK (status IN ('success', 'failed')),
  created_at TIMESTAMP NOT NULL DEFAULT now()
);

-- The single source of truth for "no duplicate confirmed booking":
-- only enforced on rows where status = 'confirmed', so pending/failed/
-- cancelled rows for the same (student, class) pair are never blocked.
CREATE UNIQUE INDEX unique_confirmed_booking_per_student_class
ON bookings (student_id, trial_class_id)
WHERE status = 'confirmed';