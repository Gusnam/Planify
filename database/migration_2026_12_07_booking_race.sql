-- Migration: make the booking duplicate check race-proof (live DB, additive)
--
-- appointments.php guarded a booking with SELECT COUNT(*) followed by an
-- INSERT. Two requests aimed at the same slot could both read zero and both
-- insert, so "You already booked that slot." only held when nothing raced it.
--
-- A transaction does not close that gap either: under REPEATABLE READ both
-- transactions still read an empty count and both insert successfully. The
-- database itself has to be the thing that refuses the second row, which is
-- what this key does — appointments.php now turns error 1062 into the same
-- 409 the pre-check produces, so the loser of the race sees no difference.
--
-- The key mirrors the pre-check exactly: one row per student per offer per
-- slot. Two different students booking the same slot stay possible (group
-- sessions); only the same student taking the same slot twice is rejected.
--
-- Safe to apply: the live table had no duplicates when this was written.
ALTER TABLE `appointments`
  ADD UNIQUE KEY `uq_appointment_slot` (`service_id`, `student_id`, `appointment_datetime`);
