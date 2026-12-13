-- Add external SuperAgent columns to school_ai_config
-- These fields store the per-school external SuperAgent integration details:
--   external_agent_api_key — API key to authenticate calls from Base44 to the
--                           school's external SuperAgent (e.g. PHC ORIGINAL)
--   external_agent_url     — Base44 app URL the external SuperAgent calls back
--                           to push results into this app
-- Without these columns the data proxy cannot sync the Base44 values to
-- Supabase, and the SuperAdmin / Admin portals (which read from Supabase)
-- lose the external agent configuration.

ALTER TABLE school_ai_config
  ADD COLUMN IF NOT EXISTS external_agent_api_key text,
  ADD COLUMN IF NOT EXISTS external_agent_url text;