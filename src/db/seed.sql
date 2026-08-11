-- backend/src/db/seed.sql
--
-- Assumes a fresh DB (schema.sql just run, tables empty). SERIAL ids will
-- start at 1, so the hardcoded ids referenced below (and mirrored in the
-- frontend's data/seededStudents.ts) will line up correctly. Re-running
-- this file against a non-empty DB will violate constraints or duplicate
-- rows - truncate first if you need to reseed.

-- ============ PARENTS ============
INSERT INTO parents (name, email) VALUES
  ('Budi Santoso', 'budi@example.com'),   -- id 1
  ('Siti Aminah', 'siti@example.com'),    -- id 2
  ('John Doe', 'john@example.com');       -- id 3

-- ============ STUDENTS ============
-- Budi punya 1 anak, Siti punya 2 anak, John punya 1 anak
INSERT INTO students (parent_id, name) VALUES
  (1, 'Andi'),        -- id 1, anak Budi
  (2, 'Rina'),        -- id 2, anak Siti
  (2, 'Dewi'),        -- id 3, anak Siti
  (3, 'Kevin');       -- id 4, anak John

-- ============ TRIAL CLASSES ============
INSERT INTO trial_classes (subject, starts_at, capacity) VALUES
  ('Math Trial', '2026-08-15 09:00:00', 4),     -- id 1: 0 confirmed -> plenty of room
  ('Science Trial', '2026-08-15 10:00:00', 4),  -- id 2: nanti diisi 3 confirmed -> exactly 1 seat left
  ('English Trial', '2026-08-15 11:00:00', 1);  -- id 3: capacity 1, will be filled below -> fully booked

-- ============ BOOKINGS ============

-- Kasus 1: Kelas Math (id 1) benar-benar kosong, belum ada booking sama sekali
-- (tidak perlu insert apa-apa untuk kasus ini)

-- Kasus 2: Kelas Science (id 2) sudah punya TEPAT 3 confirmed students
-- -> tinggal 1 seat, dipakai untuk manual last-seat race test di UI
-- (buka 2 tab browser, booking + pay dengan 2 anak berbeda hampir bersamaan)
INSERT INTO bookings (student_id, trial_class_id, status) VALUES
  (2, 2, 'confirmed'),  -- Rina confirmed di Science
  (3, 2, 'confirmed'),  -- Dewi confirmed di Science
  (4, 2, 'confirmed');  -- Kevin confirmed di Science

-- Kasus 3: Duplicate booking attempt untuk anak & kelas yang sama
-- Andi (student_id 1) sudah confirmed di Math (id 1)
INSERT INTO bookings (student_id, trial_class_id, status) VALUES
  (1, 1, 'confirmed');
-- Nanti di UI/test, coba booking lagi (student_id 1, trial_class_id 1)
-- -> harus ditolak: createBooking's early check, lalu jika berhasil lolos
--    sampai confirm, ditolak lagi oleh unique_confirmed_booking_per_student_class
--    partial index sebagai jaminan akhir.

-- Kasus 4: Payment failure case
-- Andi juga mencoba booking ke Science (id 2), tapi payment-nya gagal
INSERT INTO bookings (student_id, trial_class_id, status) VALUES
  (1, 2, 'payment_failed');

INSERT INTO payment_attempts (booking_id, status) VALUES
  ((SELECT id FROM bookings WHERE student_id = 1 AND trial_class_id = 2 AND status = 'payment_failed'), 'failed');

-- Kasus 5: Kelas English (id 3, capacity 1) sudah FULL -> untuk demo tampilan
-- "Full" / 0 available_seats di ClassList, dan untuk test createBooking +
-- confirmBookingPayment terhadap kelas yang sudah tidak ada slot sama sekali
-- (bukan race condition, hanya kelas yang memang sudah penuh dari awal).
INSERT INTO bookings (student_id, trial_class_id, status) VALUES
  (4, 3, 'confirmed');  -- Kevin confirmed di English, mengisi satu-satunya slot

-- ============ RINGKASAN STATE SETELAH SEED ============
-- Math Trial (id 1)    : 0/4 confirmed                    -> banyak slot
-- Science Trial (id 2) : 3/4 confirmed (Rina, Dewi, Kevin) -> tinggal 1 slot (race test)
-- English Trial (id 3) : 1/1 confirmed (Kevin)             -> sudah penuh (0 slot)
-- Andi: confirmed di Math, punya payment_failed record di Science