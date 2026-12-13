-- 007: transactional emails (PRD FR-24)
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.

-- "Email updates" switch in Profile & Settings (optional emails only; service emails always go)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS notify_email BOOLEAN NOT NULL DEFAULT true;

-- Every in-app notification is also our email "outbox":
--   related_id   = the transfer (etc.) it is about, so a receipt can show its details
--   email_status = NULL (not looked at yet), 'sent', 'failed', 'skipped' (user turned emails off),
--                  'not_needed' (no email for this kind), 'not_configured' (no email key on the server)
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS related_id UUID;
ALTER TABLE notifications ADD COLUMN IF NOT EXISTS email_status TEXT;

-- Don't email notifications that existed before this change
UPDATE notifications SET email_status = 'not_needed' WHERE email_status IS NULL;

CREATE INDEX IF NOT EXISTS notifications_email_todo ON notifications(created_at) WHERE email_status IS NULL;

-- One monthly split summary per user per month, never two
CREATE TABLE IF NOT EXISTS monthly_summaries (
  user_id    UUID NOT NULL REFERENCES profiles(id),
  month      TEXT NOT NULL,                       -- e.g. '2026-11'
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, month)
);
ALTER TABLE monthly_summaries ENABLE ROW LEVEL SECURITY;
