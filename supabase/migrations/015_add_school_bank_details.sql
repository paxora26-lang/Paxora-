-- 015_add_school_bank_details.sql
-- School bank account details for fee payments, shown on parent/student portals.
-- Additive, backward compatible, with safe defaults.

ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS bank_name text;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS account_name text;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS account_number text;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS show_bank_details boolean DEFAULT false;

-- Reload PostgREST schema cache
NOTIFY pgrst, 'reload schema';