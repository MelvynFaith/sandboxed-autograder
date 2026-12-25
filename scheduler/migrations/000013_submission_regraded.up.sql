-- When a lecturer or administrator last had a submission graded again, NULL if never.
--
-- A regrade (FR-17) puts a graded submission back to QUEUED and removes its old grade. A student may
-- cancel their own QUEUED submission (FR-16), but not a regrade: that would erase a grade the lecturer
-- asked to have recomputed, and a cancelled submission does not count against the attempt limit. The
-- column tells the two kinds of QUEUED apart. Rows from before this migration count as never regraded.

ALTER TABLE submissions ADD COLUMN regraded_at timestamptz;
