-- ============================================================================
-- MIZAN — operational log cleanup indexes
-- ----------------------------------------------------------------------------
-- Idempotent migration. Adds indexes used by /api/cron/alerts cleanup:
--   - pin_attempts older than 7 days (by updated_at)
--   - read notifications older than 90 days (by created_at, read_at not null)
--
-- Financial and audit tables are intentionally NOT touched:
--   expenses, expense_shares, settlements, group_alerts, audit_logs.
-- ============================================================================

create index if not exists pin_attempts_updated_idx
  on public.pin_attempts (updated_at);

create index if not exists notifications_read_created_idx
  on public.notifications (created_at)
  where read_at is not null;

notify pgrst, 'reload schema';
