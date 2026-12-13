import React, { useState, useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { Settings, School, BookOpen, Eye, LayoutTemplate, Calculator, Loader2, Upload, CalendarDays, Trophy } from 'lucide-react';
import TemplateManager from '@/components/cards/TemplateManager';
import BrandingCard from '@/components/admin/BrandingCard';
import SchoolBankAccountCard from '@/components/admin/SchoolBankAccountCard';
import GmailConnectionCard from '@/components/messages/GmailConnectionCard';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';
import { uploadPublicFile } from '@/lib/fileUpload';
import { sanitizeUrl } from '@/lib/htmlUtils';
import { apiFetch } from '@/lib/apiClient';

export default function AdminSettings() {
  const queryClient = useQueryClient();
  const { currentUser } = useSchoolAuth();
  const { settings, settingsId } = useSchoolSettings(currentUser);
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [logoUploading, setLogoUploading] = useState(false);
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    if (settings && (!form || !dirty)) {
      setForm({
        school_name: settings.school_name || '',
        principal_name: settings.principal_name || '',
        school_logo: settings.school_logo || '',
        ca1_max: settings.ca1_max ?? 10,
        ca2_max: settings.ca2_max ?? 20,
        assignment_max: settings.assignment_max ?? 10,
        exam_max: settings.exam_max ?? 60,
        primary_template: settings.primary_template || 'classic',
        secondary_template: settings.secondary_template || 'modern',
        primary_result_mode: settings.primary_result_mode || 'average',
        secondary_result_mode: settings.secondary_result_mode || 'position',
        primary_show_position: settings.primary_show_position ?? false,
        result_visibility: settings.result_visibility ?? true,
        next_term_fees: settings.next_term_fees ?? '',
        resumption_date: settings.resumption_date || '',
        ranking_overall_enabled: settings.ranking_overall_enabled ?? true,
        ranking_department_enabled: settings.ranking_department_enabled ?? true,
        ranking_subject_enabled: settings.ranking_subject_enabled ?? false,
        ranking_min_completion_pct: settings.ranking_min_completion_pct ?? 0,
        ranking_tie_method: settings.ranking_tie_method || 'standard',
        report_show_department_position: settings.report_show_department_position ?? true,
        report_show_subject_position: settings.report_show_subject_position ?? false,
      });
    }
  }, [settings, dirty]);

  const set = (key, val) => { setForm(p => ({ ...p, [key]: val })); setDirty(true); };

  const handleSave = async () => {
    setSaving(true);
    try {
      const data = { ...form };
      const visibilityChanged = Boolean(settings) && Boolean(settings.result_visibility) !== Boolean(form.result_visibility);
      if (settingsId) {
        await base44.entities.SchoolSettings.update(settingsId, data);
      } else {
        await base44.entities.SchoolSettings.create(data);
      }
      if (visibilityChanged) {
        await apiFetch('/api/admin/results/publish', {
          method: 'POST',
          body: JSON.stringify({ result_visibility: Boolean(form.result_visibility) }),
        });
      }
      // Invalidate and wait for refetch to confirm the save persisted
      await queryClient.invalidateQueries({ queryKey: ['school-settings'] });
      setDirty(false);
      toast.success('Settings saved successfully');
    } catch (err) {
      toast.error(err?.message || 'Failed to save settings');
      // Keep dirty=true so the user's unsaved values are preserved
    } finally {
      setSaving(false);
    }
  };

  const handleLogoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoUploading(true);
    try {
      const { file_url } = await uploadPublicFile(file, { maxBytes: 2 * 1024 * 1024, imageOnly: true });
      set('school_logo', file_url);
      toast.success('Logo uploaded');
    } catch (err) {
      toast.error(err?.message || 'Logo upload failed');
    } finally {
      setLogoUploading(false);
      e.target.value = '';
    }
  };

  const totalMax = form ? (Number(form.ca1_max) + Number(form.ca2_max) + Number(form.assignment_max) + Number(form.exam_max)) : 100;

  if (!form) return <div className="p-8 text-center text-muted-foreground">Loading settings...</div>;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader title="School Settings" subtitle="Configure the academic system globally"
        actions={
          <Button onClick={handleSave} disabled={saving} className="w-full sm:w-auto rounded-full min-h-[42px] px-5">
            {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Settings className="w-4 h-4 mr-2" />}
            Save All Settings
          </Button>
        }
      />

      {/* School Identity */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><School className="w-4 h-4" />School Identity</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>School Name</Label>
              <Input value={form.school_name} onChange={e => set('school_name', e.target.value)} placeholder="Enter school name" />
            </div>
            <div className="space-y-2">
              <Label>Principal Name</Label>
              <Input value={form.principal_name} onChange={e => set('principal_name', e.target.value)} placeholder="Principal's full name" />
            </div>
          </div>
          <div className="space-y-2">
            <Label>School Logo</Label>
            <div className="flex items-center gap-3">
              {sanitizeUrl(form.school_logo) && (
                <img src={sanitizeUrl(form.school_logo)} alt="Logo" className="w-14 h-14 object-contain rounded-xl border border-border" />
              )}
              <label className="cursor-pointer">
                <Button variant="outline" size="sm" asChild>
                  <span>
                    {logoUploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}
                    {logoUploading ? 'Uploading...' : 'Upload Logo'}
                  </span>
                </Button>
                <input type="file" accept="image/*" className="hidden" onChange={handleLogoUpload} />
              </label>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* School Signature & Stamp */}
      <BrandingCard
        settings={settings}
        settingsId={settingsId}
        onSaved={() => queryClient.invalidateQueries({ queryKey: ['school-settings'] })}
      />

      {/* School Bank Account */}
      <SchoolBankAccountCard />

      {/* School Email Delivery & Channel Controls */}
      <GmailConnectionCard />

      {/* Theme Colors are configured per-school by the platform admin from the Super Admin portal */}

      {/* Grading System */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Calculator className="w-4 h-4" />Grading System
            <span className="ml-auto text-sm font-normal text-muted-foreground">Total Max: <span className={`font-bold ${totalMax === 100 ? 'text-emerald-600' : 'text-destructive'}`}>{totalMax}</span></span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {totalMax !== 100 && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-3 text-sm text-destructive">
              Total must equal 100. Current: {totalMax}
            </div>
          )}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {[
              { key: 'ca1_max', label: '1st CA (Test 1)' },
              { key: 'ca2_max', label: '2nd CA (Test 2)' },
              { key: 'assignment_max', label: 'Assignment' },
              { key: 'exam_max', label: 'Exam' },
            ].map(({ key, label }) => (
              <div key={key} className="space-y-2">
                <Label>{label}</Label>
                <Input
                  type="number" min="0" max="100"
                  value={form[key]}
                  onChange={e => set(key, Number(e.target.value))}
                  className="text-center font-bold"
                />
              </div>
            ))}
          </div>
          <Separator />
          <div>
            <p className="text-sm font-medium text-foreground mb-3">Default Grading Scale</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-6 gap-2 text-xs">
              {[['A','70–100','Excellent'],['B','60–69','Very Good'],['C','50–59','Good'],['D','45–49','Pass'],['E','40–44','Fair'],['F','0–39','Fail']].map(([g,r,rm]) => (
                <div key={g} className="bg-muted rounded-xl p-2 text-center">
                  <p className="font-bold text-sm">{g}</p>
                  <p className="text-muted-foreground">{r}</p>
                  <p className="text-muted-foreground">{rm}</p>
                </div>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Result Modes */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><BookOpen className="w-4 h-4" />Result Configuration</CardTitle></CardHeader>
        <CardContent className="space-y-6">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-4 p-4 bg-muted/40 rounded-xl">
              <p className="font-semibold text-sm text-foreground">Primary Section</p>
              <div className="space-y-2">
                <Label>Result Mode</Label>
                <Select value={form.primary_result_mode} onValueChange={v => set('primary_result_mode', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="average">Average Only</SelectItem>
                    <SelectItem value="position">With Position</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-center justify-between">
                <Label>Show Position in Result</Label>
                <Switch checked={form.primary_show_position} onCheckedChange={v => set('primary_show_position', v)} />
              </div>
            </div>
            <div className="space-y-4 p-4 bg-muted/40 rounded-xl">
              <p className="font-semibold text-sm text-foreground">Secondary Section</p>
              <div className="space-y-2">
                <Label>Result Mode</Label>
                <Select value={form.secondary_result_mode} onValueChange={v => set('secondary_result_mode', v)}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="average">Average Only</SelectItem>
                    <SelectItem value="position">With Position</SelectItem>
                    <SelectItem value="cgpa">CGPA System</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Ranking & Position */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Trophy className="w-4 h-4" />Ranking & Position</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">Overall, department, and subject positions are calculated independently — a student can be 14th overall and 1st in their department at the same time. Only a student's eligible subjects (matching their section and department) count toward their average and rankings.</p>
          <div className="space-y-3">
            <div className="flex items-center justify-between p-3 bg-muted/40 rounded-xl">
              <div>
                <p className="font-medium text-foreground text-sm">Overall Class Position</p>
                <p className="text-xs text-muted-foreground mt-0.5">Rank each student against all students in their class.</p>
              </div>
              <Switch checked={form.ranking_overall_enabled} onCheckedChange={v => set('ranking_overall_enabled', v)} />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/40 rounded-xl">
              <div>
                <p className="font-medium text-foreground text-sm">Department Position</p>
                <p className="text-xs text-muted-foreground mt-0.5">Rank each student against students in the same department/arm.</p>
              </div>
              <Switch checked={form.ranking_department_enabled} onCheckedChange={v => set('ranking_department_enabled', v)} />
            </div>
            <div className="flex items-center justify-between p-3 bg-muted/40 rounded-xl">
              <div>
                <p className="font-medium text-foreground text-sm">Subject Position (per subject)</p>
                <p className="text-xs text-muted-foreground mt-0.5">Show a position column for each subject on the report sheet.</p>
              </div>
              <Switch checked={form.ranking_subject_enabled} onCheckedChange={v => set('ranking_subject_enabled', v)} />
            </div>
          </div>
          <Separator />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Tie-Handling Method</Label>
              <Select value={form.ranking_tie_method} onValueChange={v => set('ranking_tie_method', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="standard">Standard (1, 1, 3)</SelectItem>
                  <SelectItem value="dense">Dense (1, 1, 2)</SelectItem>
                  <SelectItem value="modified">Modified (1, 2, 3)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Min Completion for Ranking (%)</Label>
              <Input type="number" min="0" max="100" value={form.ranking_min_completion_pct} onChange={e => set('ranking_min_completion_pct', Number(e.target.value))} />
              <p className="text-xs text-muted-foreground">0 = rank with at least one score. 100 = require all eligible subjects.</p>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Templates */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><LayoutTemplate className="w-4 h-4" />Result Templates</CardTitle></CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
            <div className="space-y-2">
              <Label>Primary Section Template</Label>
              <Select value={form.primary_template} onValueChange={v => set('primary_template', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="classic">Classic</SelectItem>
                  <SelectItem value="modern">Modern</SelectItem>
                  <SelectItem value="minimal">Minimal</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Secondary Section Template</Label>
              <Select value={form.secondary_template} onValueChange={v => set('secondary_template', v)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="classic">Classic</SelectItem>
                  <SelectItem value="modern">Modern</SelectItem>
                  <SelectItem value="minimal">Minimal</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Next Term Info */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><CalendarDays className="w-4 h-4" />Next Term Information</CardTitle></CardHeader>
        <CardContent className="space-y-4">
          <p className="text-xs text-muted-foreground">These values will be printed on every student's result sheet automatically.</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-2">
              <Label>Next Term School Fees</Label>
              <Input type="text" placeholder="e.g. Fifty Thousand Naira (₦50,000)" value={form.next_term_fees} onChange={e => set('next_term_fees', e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Next Term Resumption Date</Label>
              <Input type="date" value={form.resumption_date} onChange={e => set('resumption_date', e.target.value)} />
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Visibility */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Eye className="w-4 h-4" />Result Visibility</CardTitle></CardHeader>
        <CardContent>
          <div className="flex items-center justify-between p-4 bg-muted/40 rounded-xl">
            <div>
              <p className="font-medium text-foreground">Students Can View Results</p>
              <p className="text-sm text-muted-foreground mt-1">
                {form.result_visibility ? 'Results are currently visible to students' : 'Results are hidden from students'}
              </p>
            </div>
            <Switch checked={form.result_visibility} onCheckedChange={v => set('result_visibility', v)} />
          </div>
        </CardContent>
      </Card>

      {/* Card & Certificate Templates */}
      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><LayoutTemplate className="w-4 h-4" />Card & Certificate Templates</CardTitle></CardHeader>
        <CardContent>
          <TemplateManager />
        </CardContent>
      </Card>

      <div className="flex justify-end pt-2">
        <Button onClick={handleSave} disabled={saving} size="lg" className="w-full sm:w-auto rounded-full min-h-[46px] px-6">
          {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}
          Save All Settings
        </Button>
      </div>
    </div>
  );
}