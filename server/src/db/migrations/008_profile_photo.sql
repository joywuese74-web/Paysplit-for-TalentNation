-- 008: profile photo
-- Run once in Supabase: SQL Editor -> New query -> paste -> Run. Safe to run twice.

-- The photo is resized in the browser to a small square (about 200 x 200, ~15 KB) and saved here
-- as a data URL ("data:image/jpeg;base64,..."). Empty = show the initials avatar.
-- This is never the KYC selfie: identity images are not stored by PaySplit at all.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS avatar TEXT;
