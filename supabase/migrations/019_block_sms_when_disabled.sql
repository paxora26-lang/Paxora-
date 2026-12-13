-- ═══════════════════════════════════════════════════════════════════════
-- MIGRATION 019 — Block SMS notification jobs for schools with sms_enabled=false
--
-- The external SuperAgent creates channel='sms' NotificationJob records
-- directly via the Base44 SDK (asServiceRole bypasses RLS), ignoring the
-- aiAgentWrite.create_notification_jobs guard.  This trigger is the final
-- safety net: it rejects ANY insert or update that sets channel='sms' for
-- a school whose SchoolAIConfig has sms_enabled=false.
--
-- The trigger fires BEFORE INSERT and BEFORE UPDATE on notification_job,
-- looks up the school's sms_enabled flag, and raises an exception when the
-- channel is 'sms' but SMS is disabled — so the SuperAgent gets a hard
-- error no matter which path it uses.
-- ═══════════════════════════════════════════════════════════════════════

-- 1 ── Helper function: resolve sms_enabled for a school_id.
--    Returns true when SMS is allowed, false when disabled or config missing.
create or replace function is_sms_enabled_for_school(p_school_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select sms_enabled from school_ai_config where school_id = p_school_id limit 1),
    false
  );
$$;

-- 2 ── Trigger function: reject SMS jobs when sms_enabled=false.
create or replace function block_sms_when_disabled()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.channel = 'sms' and not is_sms_enabled_for_school(new.school_id) then
    raise exception 'SMS is disabled for this school (sms_enabled=false). Route to email or in-app instead.'
      using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- 3 ── Attach the trigger BEFORE INSERT and BEFORE UPDATE.
drop trigger if exists trg_block_sms_insert on notification_job;
create trigger trg_block_sms_insert
  before insert on notification_job
  for each row
  execute function block_sms_when_disabled();

drop trigger if exists trg_block_sms_update on notification_job;
create trigger trg_block_sms_update
  before update on notification_job
  for each row
  execute function block_sms_when_disabled();