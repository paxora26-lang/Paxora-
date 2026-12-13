-- 012_add_ranking_columns.sql
-- Additive columns for the multi-department ranking engine.
-- Backward compatible: all columns are nullable / have defaults.
-- No existing data is touched.

-- ── Subject: multi-department applicability ──
-- Empty array (default) = general subject (all departments).
-- Populated = only students in these departments are eligible.
-- A subject can belong to multiple departments (e.g. Science + Arts).
-- The legacy single department_id column is kept for backward compatibility.
ALTER TABLE subject ADD COLUMN IF NOT EXISTS department_ids jsonb DEFAULT '[]'::jsonb;

-- ── SchoolSettings: per-school ranking configuration ──
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS ranking_overall_enabled boolean DEFAULT true;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS ranking_department_enabled boolean DEFAULT true;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS ranking_subject_enabled boolean DEFAULT false;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS ranking_min_completion_pct numeric DEFAULT 0;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS ranking_tie_method text DEFAULT 'standard';
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS report_show_department_position boolean DEFAULT true;
ALTER TABLE school_settings ADD COLUMN IF NOT EXISTS report_show_subject_position boolean DEFAULT false;

-- Reload the PostgREST schema cache so the new columns are recognized
-- immediately without a manual service restart.
NOTIFY pgrst, 'reload schema';