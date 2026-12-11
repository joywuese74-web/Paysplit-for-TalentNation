-- 003: a record of every KYC check (identity lookup and selfie match).
-- We keep ONLY the last 4 digits of the BVN/NIN, never the full number.
CREATE TABLE kyc_checks (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id),
  provider    TEXT NOT NULL,                                      -- e.g. 'dojah'
  method      TEXT NOT NULL CHECK (method IN ('BVN','NIN')),
  id_last4    TEXT NOT NULL,
  step        TEXT NOT NULL CHECK (step IN ('identity','selfie')),
  result      TEXT NOT NULL CHECK (result IN ('passed','failed')),
  reason      TEXT,
  confidence  NUMERIC,                                            -- selfie match score from the provider
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX kyc_checks_by_user ON kyc_checks(user_id, created_at DESC);

ALTER TABLE kyc_checks ENABLE ROW LEVEL SECURITY;
