import React, { useState, useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { ArrowLeft, Save, Loader2, Plus, Trash2, Star, ToggleLeft, ToggleRight, RotateCcw, AlertTriangle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { toast } from 'sonner';
import { TASK_LABELS, adminResetAll } from '@/lib/performanceRewards';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import PageHeader from '@/components/shared/PageHeader';

const TASK_KEYS = Object.keys(TASK_LABELS).filter(k => k !== 'admin_bonus');

export default function AdminRewardSettings() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const { data: config = [], isLoading } = useQuery({ queryKey: ['rewardConfig'], queryFn: () => base44.entities.RewardConfig.list() });
  const cfg = config[0];
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [resettingAll, setResettingAll] = useState(false);
  const [confirmResetAll, setConfirmResetAll] = useState(false);

  useEffect(() => {
    if (cfg) {
      setForm({
        enabled: cfg.enabled ?? true,
        max_monthly_bonus: cfg.max_monthly_bonus ?? 500,
        task_points: { ...cfg.task_points },
        tasks_enabled: { ...cfg.tasks_enabled },
        bonus_levels: Array.isArray(cfg.bonus_levels) ? cfg.bonus_levels.map(l => ({ ...l })) : [],
      });
    }
  }, [cfg]);

  // Auto-seed a default reward config when none exists yet for this school.
  // Without this, the page hangs on the spinner forever (and teachers can't earn points).
  useEffect(() => {
    if (isLoading || config.length > 0) return;
    let cancelled = false;
    (async () => {
      try {
        await base44.entities.RewardConfig.create({
          enabled: true,
          max_monthly_bonus: 500,
          task_points: {
            daily_login: 2, attendance_submitted: 5, lesson_note_uploaded: 10,
            assignment_uploaded: 10, student_result_uploaded: 20,
            weekly_report_submitted: 15, announcement_read: 2, training_completed: 25,
          },
          tasks_enabled: {
            daily_login: true, attendance_submitted: true, lesson_note_uploaded: true,
            assignment_uploaded: true, student_result_uploaded: true,
            weekly_report_submitted: true, announcement_read: true, training_completed: true,
          },
          bonus_levels: [
            { min_points: 0, max_points: 299, amount: 0 },
            { min_points: 300, max_points: 499, amount: 100 },
            { min_points: 500, max_points: 699, amount: 250 },
            { min_points: 700, max_points: 899, amount: 400 },
            { min_points: 900, max_points: 999999, amount: 500 },
          ],
        });
        if (!cancelled) queryClient.invalidateQueries({ queryKey: ['rewardConfig'] });
      } catch { /* will retry on next mount */ }
    })();
    return () => { cancelled = true; };
  }, [isLoading, config.length]);

  const updatePoint = (key, val) => setForm(p => ({ ...p, task_points: { ...p.task_points, [key]: Number(val) || 0 } }));
  const toggleTask = (key) => setForm(p => ({ ...p, tasks_enabled: { ...p.tasks_enabled, [key]: !p.tasks_enabled[key] } }));
  const updateLevel = (idx, field, val) => setForm(p => {
    const levels = [...p.bonus_levels];
    levels[idx] = { ...levels[idx], [field]: field === 'amount' || field === 'min_points' || field === 'max_points' ? Number(val) || 0 : val };
    return { ...p, bonus_levels: levels };
  });
  const addLevel = () => setForm(p => ({ ...p, bonus_levels: [...p.bonus_levels, { min_points: 0, max_points: 0, amount: 0 }] }));
  const removeLevel = (idx) => setForm(p => ({ ...p, bonus_levels: p.bonus_levels.filter((_, i) => i !== idx) }));

  const handleResetAll = async () => {
    setResettingAll(true);
    try {
      const res = await adminResetAll(currentUser);
      if (res.error) {
        toast.error(res.error);
      } else {
        toast.success(`All staff points reset to zero (${res.reset_count || 0} staff adjusted)`);
        setConfirmResetAll(false);
        queryClient.invalidateQueries({ queryKey: ['rewardConfig'] });
      }
    } catch {
      toast.error('Failed to reset points');
    }
    setResettingAll(false);
  };

  const handleSave = async () => {
    if (!cfg) return;
    setSaving(true);
    try {
      const savedData = {
        enabled: form.enabled,
        max_monthly_bonus: Number(form.max_monthly_bonus) || 500,
        task_points: form.task_points,
        tasks_enabled: form.tasks_enabled,
        bonus_levels: form.bonus_levels,
      };
      await base44.entities.RewardConfig.update(cfg.id, savedData);
      // Update the cache directly with the just-saved data instead of
      // invalidating + refetching.  A refetch hits the Supabase read replica
      // which can have replication lag and return stale data (before the
      // toggle changes), causing the toggles to visually flip back off.
      queryClient.setQueryData(['rewardConfig'], [{ ...cfg, ...savedData }]);
      toast.success('Reward settings saved');
    } catch {
      toast.error('Failed to save settings');
    }
    setSaving(false);
  };

  if (isLoading || !form) {
    return <div className="flex items-center justify-center py-12"><Loader2 className="w-6 h-6 animate-spin text-muted-foreground" /></div>;
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <div>
        <Link to="/admin/rewards" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-2">
          <ArrowLeft className="w-4 h-4" /> Back to Rewards
        </Link>
        <PageHeader title="Reward Settings" subtitle="Configure points, bonus levels, and task rules" />
      </div>

      {/* Master toggle */}
      <div className="bg-card rounded-2xl border border-border p-5 flex items-center justify-between">
        <div>
          <h3 className="font-semibold text-foreground text-sm">Rewards System</h3>
          <p className="text-xs text-muted-foreground mt-0.5">Enable or disable the entire performance rewards system</p>
        </div>
        <button onClick={() => setForm(p => ({ ...p, enabled: !p.enabled }))} className="shrink-0">
          {form.enabled ? <ToggleRight className="w-12 h-12 text-emerald-500" /> : <ToggleLeft className="w-12 h-12 text-muted-foreground" />}
        </button>
      </div>

      {/* Max monthly bonus */}
      <div className="bg-card rounded-2xl border border-border p-5 space-y-3">
        <h3 className="font-semibold text-foreground text-sm">Maximum Monthly Bonus</h3>
        <div className="flex items-center gap-2">
          <span className="text-lg font-bold text-muted-foreground">₦</span>
          <Input type="number" min="0" value={form.max_monthly_bonus} onChange={e => setForm(p => ({ ...p, max_monthly_bonus: e.target.value }))} className="max-w-32" />
        </div>
      </div>

      {/* Task Points */}
      <div className="bg-card rounded-2xl border border-border p-5">
        <h3 className="font-semibold text-foreground text-sm mb-4 flex items-center gap-2"><Star className="w-4 h-4 text-amber-500" />Points per Task</h3>
        <div className="space-y-3">
          {TASK_KEYS.map(key => (
            <div key={key} className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 flex-1 min-w-0">
                <button onClick={() => toggleTask(key)} className="shrink-0">
                  {form.tasks_enabled[key] ? <ToggleRight className="w-8 h-8 text-emerald-500" /> : <ToggleLeft className="w-8 h-8 text-muted-foreground" />}
                </button>
                <span className={`text-sm ${form.tasks_enabled[key] ? 'text-foreground' : 'text-muted-foreground line-through'}`}>{TASK_LABELS[key]}</span>
              </div>
              <Input type="number" min="0" value={form.task_points[key] ?? 0} onChange={e => updatePoint(key, e.target.value)} disabled={!form.tasks_enabled[key]} className="w-20 text-center" />
            </div>
          ))}
        </div>
      </div>

      {/* Bonus Levels */}
      <div className="bg-card rounded-2xl border border-border p-5">
        <div className="flex items-center justify-between mb-4">
          <h3 className="font-semibold text-foreground text-sm">Bonus Levels</h3>
          <Button size="sm" variant="outline" onClick={addLevel}><Plus className="w-3.5 h-3.5 mr-1" />Add Level</Button>
        </div>
        <div className="space-y-3">
          {form.bonus_levels.map((level, idx) => (
            <div key={idx} className="flex items-center gap-2 p-3 rounded-lg bg-muted/30">
              <div className="flex-1 grid grid-cols-3 gap-2">
                <div>
                  <Label className="text-xs">Min Points</Label>
                  <Input type="number" min="0" value={level.min_points} onChange={e => updateLevel(idx, 'min_points', e.target.value)} className="text-center" />
                </div>
                <div>
                  <Label className="text-xs">Max Points</Label>
                  <Input type="number" min="0" value={level.max_points} onChange={e => updateLevel(idx, 'max_points', e.target.value)} className="text-center" />
                </div>
                <div>
                  <Label className="text-xs">Amount (₦)</Label>
                  <Input type="number" min="0" value={level.amount} onChange={e => updateLevel(idx, 'amount', e.target.value)} className="text-center" />
                </div>
              </div>
              <button onClick={() => removeLevel(idx)} className="mt-5 w-8 h-8 flex items-center justify-center rounded-lg text-red-500 hover:bg-red-50 dark:hover:bg-red-500/10 shrink-0"><Trash2 className="w-4 h-4" /></button>
            </div>
          ))}
        </div>
        <p className="text-xs text-muted-foreground mt-3">Set the last level's max points to a very high number (e.g. 999999) to cover all points above the highest threshold.</p>
      </div>

      {/* Danger Zone — Reset all staff points */}
      <div className="bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/30 rounded-2xl p-5">
        <h3 className="font-semibold text-foreground text-sm flex items-center gap-2"><AlertTriangle className="w-4 h-4 text-red-500" />Danger Zone</h3>
        <p className="text-xs text-muted-foreground mt-1 mb-4">Reset every staff member's performance points back to zero. This cannot be undone.</p>
        {!confirmResetAll ? (
          <Button variant="destructive" onClick={() => setConfirmResetAll(true)}>
            <RotateCcw className="w-4 h-4 mr-2" />Reset All Staff Points to Zero
          </Button>
        ) : (
          <div className="space-y-3">
            <p className="text-sm font-medium text-red-600 dark:text-red-400">Are you sure? All staff point totals will be set to zero immediately.</p>
            <div className="flex flex-wrap gap-2">
              <Button variant="destructive" onClick={handleResetAll} disabled={resettingAll}>
                {resettingAll ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <RotateCcw className="w-4 h-4 mr-2" />}
                Yes, Reset Everyone
              </Button>
              <Button variant="outline" onClick={() => setConfirmResetAll(false)} disabled={resettingAll}>Cancel</Button>
            </div>
          </div>
        )}
      </div>

      <div className="flex justify-end">
        <Button onClick={handleSave} disabled={saving} size="lg">
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Save className="w-4 h-4 mr-2" />}
          Save Settings
        </Button>
      </div>
    </div>
  );
}