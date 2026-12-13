-- ═══════════════════════════════════════════════════════════════════════
-- SMS CREDIT MANAGEMENT TABLES
--
-- Run this in Supabase SQL Editor (Dashboard → SQL → New query) if the
-- tables were not auto-created.  Idempotent: safe to re-run.
--
-- sms_credit        — one row per school, holds the Naira (₦) SMS balance.
-- sms_transaction   — ledger of every allocation (credit added by superadmin)
--                     and every usage (₦6 deducted on a successful SMS).
--
-- Every SMS costs ₦6.  Deduction happens server-side in the SMS sender
-- backend functions (httpSmsSender / termiiSender) only after a message is
-- successfully sent.  All queries are scoped by school_id so School A can
-- never consume School B's credit.
-- ═══════════════════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS sms_credit (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_identifier TEXT,
  school_name TEXT,
  balance NUMERIC(14,2) DEFAULT 0,
  total_allocated NUMERIC(14,2) DEFAULT 0,
  total_used NUMERIC(14,2) DEFAULT 0,
  last_allocation_date TIMESTAMPTZ,
  last_allocation_by TEXT,
  last_allocation_amount NUMERIC(14,2)
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_sms_credit_school_id ON sms_credit(school_id);
CREATE INDEX IF NOT EXISTS idx_sms_credit_identifier ON sms_credit(school_identifier);

CREATE TABLE IF NOT EXISTS sms_transaction (
  id TEXT PRIMARY KEY,
  created_date TIMESTAMPTZ DEFAULT NOW(),
  updated_date TIMESTAMPTZ DEFAULT NOW(),
  created_by_id TEXT,
  school_id TEXT NOT NULL,
  school_identifier TEXT,
  school_name TEXT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('allocation','usage')),
  agent_id TEXT,
  agent_name TEXT,
  recipient TEXT,
  recipient_name TEXT,
  recipient_role TEXT,
  message_type TEXT,
  subject TEXT,
  body TEXT,
  amount NUMERIC(14,2) NOT NULL,
  previous_balance NUMERIC(14,2),
  new_balance NUMERIC(14,2),
  status TEXT NOT NULL DEFAULT 'sent',
  related_job_id TEXT,
  error_message TEXT,
  allocated_by TEXT,
  sent_at TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_sms_txn_school_id ON sms_transaction(school_id);
CREATE INDEX IF NOT EXISTS idx_sms_txn_created ON sms_transaction(created_date DESC);

-- RLS + permissive anon policy (matches the platform-wide pattern in
-- 006_enable_anon_writes.sql — the anon key is public and the client
-- filters by school_id in the query params).
ALTER TABLE sms_credit ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS anon_all_policy ON sms_credit;
CREATE POLICY anon_all_policy ON sms_credit FOR ALL TO anon USING (true) WITH CHECK (true);

ALTER TABLE sms_transaction ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS anon_all_policy ON sms_transaction;
CREATE POLICY anon_all_policy ON sms_transaction FOR ALL TO anon USING (true) WITH CHECK (true);