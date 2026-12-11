-- 004: outgoing transfers can now come from a WALLET ("Send money"), not only from a salary split.
-- Also adds 'awaiting_otp': Monnify can ask for a one-time code before it sends money.

-- A transfer from a wallet has no split allocation
ALTER TABLE transfers ALTER COLUMN allocation_id DROP NOT NULL;

ALTER TABLE transfers
  ADD COLUMN user_id   UUID REFERENCES profiles(id),
  ADD COLUMN source    TEXT NOT NULL DEFAULT 'split' CHECK (source IN ('split','wallet')),
  ADD COLUMN wallet_id UUID REFERENCES wallets(id),
  ADD COLUMN narration TEXT;

-- Fill in the owner of transfers created by splits before this migration
UPDATE transfers t SET user_id = e.user_id
FROM split_allocations a JOIN split_executions e ON e.id = a.execution_id
WHERE a.id = t.allocation_id AND t.user_id IS NULL;

ALTER TABLE transfers ALTER COLUMN user_id SET NOT NULL;

-- Every transfer must say where its money came from
ALTER TABLE transfers ADD CONSTRAINT transfer_has_origin CHECK (
  (source = 'split'  AND allocation_id IS NOT NULL) OR
  (source = 'wallet' AND wallet_id IS NOT NULL)
);

-- One more status: waiting for the one-time code (OTP)
ALTER TABLE transfers DROP CONSTRAINT transfers_status_check;
ALTER TABLE transfers ADD CONSTRAINT transfers_status_check
  CHECK (status IN ('pending','awaiting_otp','success','failed','retrying'));

CREATE INDEX transfers_by_user ON transfers(user_id, created_at DESC);
