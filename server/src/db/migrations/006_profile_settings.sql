-- 006: Profile & Settings page
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.

-- "Notifications" card: show in-app alerts (the bell badge and the dashboard card)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS notify_in_app BOOLEAN NOT NULL DEFAULT true;

-- "Password" row: "Last changed ..."
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
