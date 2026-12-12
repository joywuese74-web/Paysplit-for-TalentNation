-- 005: details collected by the Setup Checklist (Figma "Configure your Salary Partitions")
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.

-- Step 1 "Income": who pays me and roughly how much (used for planning and rule previews only;
-- the real amount always comes from the confirmed salary payment)
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS employer TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS monthly_salary_kobo BIGINT CHECK (monthly_salary_kobo IS NULL OR monthly_salary_kobo > 0);

-- Step 2 "Wallet": the colour the user picks for the wallet card
ALTER TABLE wallets ADD COLUMN IF NOT EXISTS accent_color TEXT CHECK (accent_color IS NULL OR accent_color ~ '^#[0-9a-fA-F]{6}$');
