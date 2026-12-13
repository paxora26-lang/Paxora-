-- Add Gmail + HttpSMS columns to school_ai_config
-- These fields exist in the Base44 entity schema but were missing from Supabase,
-- causing the SuperAdmin AI detail page (which reads from Supabase) to always
-- show Gmail as "Not connected" even when the external SuperAgent has it linked.

ALTER TABLE school_ai_config
  ADD COLUMN IF NOT EXISTS gmail_connector_id text,
  ADD COLUMN IF NOT EXISTS gmail_connected boolean DEFAULT false,
  ADD COLUMN IF NOT EXISTS gmail_address text,
  ADD COLUMN IF NOT EXISTS httpsms_api_key text,
  ADD COLUMN IF NOT EXISTS httpsms_from_number text;