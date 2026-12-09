-- PaySplit: initial database schema
-- Money is stored in KOBO as whole numbers (BIGINT). Never decimals.
-- Percentages are stored in BASIS POINTS: 20% = 2000.

-- ========== PEOPLE ==========
CREATE TABLE profiles (
  id                  UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  first_name          TEXT NOT NULL,
  last_name           TEXT NOT NULL,
  email               TEXT NOT NULL UNIQUE,
  phone               TEXT,
  country             TEXT,
  role                TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user','admin')),
  kyc_status          TEXT NOT NULL DEFAULT 'not_started'
                      CHECK (kyc_status IN ('not_started','pending','in_review','approved','rejected')),
  kyc_method          TEXT CHECK (kyc_method IN ('BVN','NIN')),
  expected_salary_day INT CHECK (expected_salary_day BETWEEN 1 AND 31),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE salary_accounts (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL UNIQUE REFERENCES profiles(id),   -- one salary account per user
  provider       TEXT NOT NULL,                                   -- e.g. 'monnify'
  provider_ref   TEXT NOT NULL UNIQUE,                            -- our accountReference at Monnify
  account_number TEXT,
  account_name   TEXT,
  bank_name      TEXT,
  status         TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','active','failed')),
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== DESTINATIONS ==========
CREATE TABLE wallets (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID NOT NULL REFERENCES profiles(id),
  name        TEXT NOT NULL,
  category    TEXT NOT NULL CHECK (category IN
              ('Savings','Emergency','Rent','Bills','Education','Travel','Investment','Other')),
  target_kobo BIGINT CHECK (target_kobo > 0),                    -- optional target
  description TEXT,
  archived_at TIMESTAMPTZ,                                        -- "removed" without deleting history
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE beneficiaries (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES profiles(id),
  name           TEXT NOT NULL,
  category       TEXT NOT NULL CHECK (category IN
                 ('Family','Personal','Rent','Utilities','Education','Bills','Other')),
  bank_code      TEXT NOT NULL,
  bank_name      TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name   TEXT,
  narration      TEXT,
  archived_at    TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== INSTRUCTIONS ==========
CREATE TABLE split_rules (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id        UUID NOT NULL REFERENCES profiles(id),
  name           TEXT NOT NULL,
  wallet_id      UUID REFERENCES wallets(id),
  beneficiary_id UUID REFERENCES beneficiaries(id),
  method         TEXT NOT NULL CHECK (method IN ('fixed','percent')),
  value          BIGINT NOT NULL CHECK (value > 0),               -- kobo (fixed) or basis points (percent)
  priority       INT NOT NULL CHECK (priority BETWEEN 1 AND 10),  -- 1 runs first
  status         TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','paused')),
  deleted_at     TIMESTAMPTZ,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- exactly ONE destination: a wallet OR a beneficiary, never both, never neither
  CHECK ((wallet_id IS NULL) <> (beneficiary_id IS NULL)),
  -- a percentage can't be more than 100% (10000 basis points)
  CHECK (method <> 'percent' OR value <= 10000)
);
-- ONE rule per destination (ignoring deleted rules)
CREATE UNIQUE INDEX one_rule_per_wallet      ON split_rules(wallet_id)      WHERE wallet_id IS NOT NULL AND deleted_at IS NULL;
CREATE UNIQUE INDEX one_rule_per_beneficiary ON split_rules(beneficiary_id) WHERE beneficiary_id IS NOT NULL AND deleted_at IS NULL;

-- ========== MONEY ARRIVING ==========
CREATE TABLE salary_payments (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id            UUID NOT NULL REFERENCES profiles(id),
  provider           TEXT NOT NULL,
  provider_reference TEXT NOT NULL UNIQUE,                        -- same payment can never be recorded twice
  amount_kobo        BIGINT NOT NULL CHECK (amount_kobo > 0),
  currency           TEXT NOT NULL DEFAULT 'NGN',
  status             TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','failed')),
  source             TEXT NOT NULL DEFAULT 'live' CHECK (source IN ('live','admin_test')),
  received_at        TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== RUNNING THE SPLIT ==========
CREATE TABLE split_executions (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  salary_payment_id    UUID NOT NULL UNIQUE REFERENCES salary_payments(id),  -- a salary is split ONCE
  user_id              UUID NOT NULL REFERENCES profiles(id),
  trigger              TEXT NOT NULL CHECK (trigger IN ('auto','manual','admin')),
  status               TEXT NOT NULL DEFAULT 'pending'
                       CHECK (status IN ('pending','successful','partially_completed','failed')),
  total_allocated_kobo BIGINT NOT NULL DEFAULT 0,
  remaining_kobo       BIGINT NOT NULL DEFAULT 0,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE split_allocations (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  execution_id     UUID NOT NULL REFERENCES split_executions(id),
  rule_id          UUID,                         -- kept even if the rule is later deleted
  -- snapshot of the rule at the moment it ran (history must survive edits)
  rule_name        TEXT NOT NULL,
  destination_type TEXT NOT NULL CHECK (destination_type IN ('wallet','beneficiary')),
  destination_id   UUID NOT NULL,
  destination_name TEXT NOT NULL,
  method           TEXT NOT NULL,
  value            BIGINT NOT NULL,
  priority         INT NOT NULL,
  requested_kobo   BIGINT NOT NULL,
  actual_kobo      BIGINT NOT NULL DEFAULT 0,
  status           TEXT NOT NULL CHECK (status IN ('success','pending','failed','skipped')),
  skip_reason      TEXT,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE transfers (
  id                 UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  allocation_id      UUID NOT NULL REFERENCES split_allocations(id),
  beneficiary_id     UUID NOT NULL REFERENCES beneficiaries(id),
  idempotency_key    TEXT NOT NULL UNIQUE,                        -- a retry can never pay twice
  provider_reference TEXT,
  amount_kobo        BIGINT NOT NULL CHECK (amount_kobo > 0),
  status             TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','success','failed','retrying')),
  failure_reason     TEXT,
  attempts           INT NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== THE LEDGER (double-entry) ==========
-- An "account" in the ledger = a place money can sit: a user's salary account,
-- a wallet, or the outside world (money coming in / going out).
CREATE TABLE ledger_accounts (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID REFERENCES profiles(id),            -- NULL for system accounts
  type       TEXT NOT NULL CHECK (type IN ('salary','wallet','external_in','external_out')),
  wallet_id  UUID UNIQUE REFERENCES wallets(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- One entry = one financial event (e.g. "₦80,000 to Rent wallet")
CREATE TABLE ledger_entries (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  reference   TEXT NOT NULL UNIQUE,
  type        TEXT NOT NULL CHECK (type IN
              ('salary_in','wallet_allocation','beneficiary_transfer','wallet_to_salary','reversal')),
  description TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Each entry has 2+ lines that ADD UP TO ZERO: -80,000 from salary, +80,000 to wallet.
-- Lines are never edited; mistakes are fixed with a new 'reversal' entry.
CREATE TABLE ledger_lines (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  entry_id    UUID NOT NULL REFERENCES ledger_entries(id),
  account_id  UUID NOT NULL REFERENCES ledger_accounts(id),
  amount_kobo BIGINT NOT NULL CHECK (amount_kobo <> 0),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== HOUSEKEEPING ==========
CREATE TABLE webhook_events (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider     TEXT NOT NULL,
  event_id     TEXT NOT NULL,
  payload      JSONB NOT NULL,
  received_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, event_id)                          -- the same webhook is processed ONCE
);

CREATE TABLE notifications (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    UUID NOT NULL REFERENCES profiles(id),
  type       TEXT NOT NULL,
  title      TEXT NOT NULL,
  body       TEXT,
  read_at    TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    UUID,
  action      TEXT NOT NULL,                           -- e.g. 'rule.update', 'login', 'kyc.approved'
  target_type TEXT,
  target_id   UUID,
  metadata    JSONB,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ========== SECURITY ==========
-- Lock the public "Data API" door: only our own server (which connects
-- directly as the database owner) can read or write these tables.
ALTER TABLE profiles          ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_accounts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE wallets           ENABLE ROW LEVEL SECURITY;
ALTER TABLE beneficiaries     ENABLE ROW LEVEL SECURITY;
ALTER TABLE split_rules       ENABLE ROW LEVEL SECURITY;
ALTER TABLE salary_payments   ENABLE ROW LEVEL SECURITY;
ALTER TABLE split_executions  ENABLE ROW LEVEL SECURITY;
ALTER TABLE split_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE transfers         ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_accounts   ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries    ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_lines      ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_events    ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications     ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs        ENABLE ROW LEVEL SECURITY;

-- System ledger accounts for "the outside world"
INSERT INTO ledger_accounts (type) VALUES ('external_in'), ('external_out');