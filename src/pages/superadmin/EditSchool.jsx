import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { ArrowLeft, Save, Loader2, AlertCircle, Palette } from 'lucide-react';
import { logSubscriptionChange, computeChanges } from '@/lib/subscriptionAudit';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import BranchListEditor from '@/components/superadmin/BranchListEditor';
import PageHeader from '@/components/shared/PageHeader';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';

export default function EditSchool() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const { data: school, isLoading } = useQuery({
    queryKey: ['superadmin-school', id],
    queryFn: () => superAdmin.entities.School.get(id),
    enabled: !!id,
  });

  const { data: admin } = useQuery({
    queryKey: ['superadmin-school-admin', school?.admin_user_id],
    queryFn: () => superAdmin.entities.SchoolUser.get(school.admin_user_id),
    enabled: !!school?.admin_user_id,
  });

  const { data: schoolSettingsList } = useQuery({
    queryKey: ['superadmin-school-settings', id],
    queryFn: () => superAdmin.entities.SchoolSettings.filter({ school_id: id }),
    enabled: !!id,
  });
  const settingsRec = schoolSettingsList?.[0] || null;

  // Load existing branches for this school (superadmin-managed)
  const { data: existingBranches = [] } = useQuery({
    queryKey: ['superadmin-school-branches', id],
    queryFn: () => superAdmin.entities.Branch.filter({ school_id: id }),
    enabled: !!id,
    staleTime: 0,
    refetchOnMount: true,
  });

  const [form, setForm] = useState(null);
  const [adminForm, setAdminForm] = useState(null);

  useEffect(() => {
    if (school) {
      // Include branches from existingBranches if already loaded (handles
      // the race condition where branches arrive before school data)
      const nonDefault = (existingBranches || []).filter(b => !b.is_default);
      setForm({
        school_name: school.school_name || '',
        school_identifier: school.school_identifier || '',
        school_email: school.school_email || '',
        school_phone: school.school_phone || '',
        school_address: school.school_address || '',
        school_website: school.school_website || '',
        has_branches: school.has_branches || false,
        plan: school.plan || 'none',
        subscription_start_date: school.subscription_start_date || '',
        subscription_expiry_date: school.subscription_expiry_date || '',
        status: school.status || 'active',
        max_students: school.max_students ?? 0,
        max_staff: school.max_staff ?? 0,
        max_parents: school.max_parents ?? 0,
        max_branches: school.max_branches ?? 1,
        theme_color: settingsRec?.theme_color || '#1a3c6e',
        theme_secondary_color: settingsRec?.theme_secondary_color || '#f5a623',
        branches: nonDefault.map(b => ({
          id: b.id,
          branch_name: b.branch_name || '',
          branch_identifier: b.branch_identifier || '',
        })),
      });
    }
     
  }, [school]);

  // Patch theme fields once the settings record arrives (loads after school)
  useEffect(() => {
    if (settingsRec && form) {
      setForm(f => ({
        ...f,
        theme_color: settingsRec.theme_color || f.theme_color,
        theme_secondary_color: settingsRec.theme_secondary_color || f.theme_secondary_color,
      }));
    }
     
  }, [settingsRec]);

  // Load existing branches into the form once they arrive
  useEffect(() => {
    if (existingBranches.length > 0 && form) {
      const nonDefault = existingBranches.filter(b => !b.is_default);
      setForm(f => ({
        ...f,
        branches: nonDefault.map(b => ({
          id: b.id,
          branch_name: b.branch_name || '',
          branch_identifier: b.branch_identifier || '',
        })),
      }));
    }
     
  }, [existingBranches]);

  useEffect(() => {
    if (admin) {
      setAdminForm({ full_name: admin.full_name || '', login_id: admin.login_id || '' });
    }
  }, [admin]);

  const updateForm = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const updateAdmin = (key, value) => setAdminForm((a) => ({ ...a, [key]: value }));

  const handleSave = async () => {
    setError('');
    if (!form.school_name || !form.school_identifier) {
      setError('School name and identifier are required.');
      return;
    }
    setLoading(true);
    try {
      const newLimits = {
        max_students: Number(form.max_students) || 0,
        max_staff: Number(form.max_staff) || 0,
        max_parents: Number(form.max_parents) || 0,
        max_branches: form.has_branches ? Number(form.max_branches) || 1 : 1,
      };

      const previousLimits = school ? {
        max_students: school.max_students ?? 0,
        max_staff: school.max_staff ?? 0,
        max_parents: school.max_parents ?? 0,
        max_branches: school.max_branches ?? 1,
      } : null;

      const previousPlan = school?.plan || 'none';
      const newPlan = form.plan;
      const previousExpiry = school?.subscription_expiry_date || null;
      const newExpiry = form.subscription_expiry_date || null;

      // Determine if the subscription was extended (new expiry is later than old)
      const wasExtended = previousExpiry !== newExpiry && newExpiry && (!previousExpiry || new Date(newExpiry) > new Date(previousExpiry));

      await superAdmin.entities.School.update(id, {
        school_name: form.school_name,
        school_identifier: form.school_identifier.toUpperCase(),
        school_email: form.school_email || null,
        school_phone: form.school_phone || null,
        school_address: form.school_address || null,
        school_website: form.school_website || null,
        has_branches: form.has_branches,
        plan: form.plan,
        subscription_start_date: form.subscription_start_date || null,
        subscription_expiry_date: form.subscription_expiry_date || null,
        status: form.status,
        ...newLimits,
      });

      if (adminForm && admin?.id) {
        const newLoginId = adminForm.login_id.trim().toLowerCase();
        // Global uniqueness check — email must be unique across ALL schools
        if (newLoginId !== admin?.login_id) {
          const { valid: emailUnique, error: emailError } = await validateLoginUniqueness(newLoginId, 'email');
          if (!emailUnique) {
            setError(emailError);
            setLoading(false);
            return;
          }
        }
        await superAdmin.entities.SchoolUser.update(admin.id, {
          full_name: adminForm.full_name,
          login_id: newLoginId,
          plan: form.plan,
          plan_start_date: form.subscription_start_date || null,
          plan_expires_at: form.subscription_expiry_date || null,
          has_branches: form.has_branches,
          school_identifier: form.school_identifier.toUpperCase(),
          // Sync all limits to the admin SchoolUser so the school portal
          // can read them without accessing the School entity.
          ...newLimits,
          // Reset auto_deactivated when the subscription is extended so
          // the school portal becomes active again immediately.
          ...(wasExtended ? { auto_deactivated: false } : {}),
        });

        // Sync LoginCredential + LoginIndex so the admin can log in via
        // the client-side login flow (which reads these, not SchoolUser).
        // Handles login_id changes and backfills missing records for
        // schools created before credential syncing was added.
        try {
          const oldLoginId = admin?.login_id || newLoginId;
          const creds = await superAdmin.entities.LoginCredential.filter({ login_id: oldLoginId });
          if (creds && creds.length > 0) {
            const credUpdates = { school_id: id, role: 'admin', account_status: 'active' };
            if (newLoginId !== oldLoginId) credUpdates.login_id = newLoginId;
            await superAdmin.entities.LoginCredential.update(creds[0].id, credUpdates);
          } else if (admin?.password) {
            await superAdmin.entities.LoginCredential.create({
              login_id: newLoginId,
              password_hash: admin.password,
              school_id: id,
              role: 'admin',
              account_status: 'active',
            });
          }
          const indices = await superAdmin.entities.LoginIndex.filter({ login_id: oldLoginId });
          if (indices && indices.length > 0) {
            const idxUpdates = { school_id: id, role: 'admin', account_status: 'active', full_name: adminForm.full_name, has_branches: form.has_branches };
            if (newLoginId !== oldLoginId) idxUpdates.login_id = newLoginId;
            await superAdmin.entities.LoginIndex.update(indices[0].id, idxUpdates);
          } else {
            await superAdmin.entities.LoginIndex.create({
              login_id: newLoginId,
              school_id: id,
              role: 'admin',
              account_status: 'active',
              full_name: adminForm.full_name,
              staff_role: null,
              branch_id: null,
              has_branches: form.has_branches,
            });
          }
        } catch (syncErr) {
          console.warn('[EditSchool] credential/index sync failed:', syncErr?.message);
        }
      }

      // ── Brand colors: save to the school's settings record ───────
      if (settingsRec?.id) {
        await superAdmin.entities.SchoolSettings.update(settingsRec.id, {
          school_name: form.school_name,
          school_logo: school?.school_logo || null,
          theme_color: form.theme_color,
          theme_secondary_color: form.theme_secondary_color,
        });
      } else {
        await superAdmin.entities.SchoolSettings.create({
          school_id: id,
          school_name: form.school_name,
          school_logo: school?.school_logo || null,
          theme_color: form.theme_color,
          theme_secondary_color: form.theme_secondary_color,
          ca1_max: 10, ca2_max: 20, assignment_max: 10, exam_max: 60,
          primary_template: 'classic', secondary_template: 'modern',
          primary_result_mode: 'average', secondary_result_mode: 'position',
          primary_show_position: false, result_visibility: true,
        });
      }
      queryClient.invalidateQueries({ queryKey: ['superadmin-school-settings', id] });

      // ── Branch sync: create new, update existing, delete removed ────
      // Errors are collected (not swallowed) so the user sees exactly why
      // a branch failed to save. The school update itself is not rolled back
      // — it already succeeded — but we stay on the page so the user can fix
      // the branch issues and re-save.
      const branchErrors = [];
      if (form.has_branches) {
        const formBranchIds = new Set((form.branches || []).filter(b => b.id).map(b => b.id));
        const nonDefaultExisting = existingBranches.filter(b => !b.is_default);

        // Delete branches that were removed (only if no dependencies)
        for (const existing of nonDefaultExisting) {
          if (!formBranchIds.has(existing.id)) {
            try {
              const [students, staff] = await Promise.all([
                superAdmin.entities.Student.filter({ branch_id: existing.id }, undefined, 1, 0),
                superAdmin.entities.StaffMember.filter({ branch_id: existing.id }, undefined, 1, 0),
              ]);
              if ((students?.length || 0) === 0 && (staff?.length || 0) === 0) {
                await superAdmin.entities.Branch.delete(existing.id);
              } else {
                branchErrors.push(`Cannot delete branch "${existing.branch_name}" — it still has students or staff assigned.`);
              }
            } catch (delErr) {
              branchErrors.push(`Could not delete branch "${existing.branch_name}": ${delErr?.message || delErr}`);
            }
          }
        }

        // Create new branches and update existing ones
        for (const branch of (form.branches || [])) {
          if (!branch.branch_name?.trim() || !branch.branch_identifier?.trim()) continue;
          const branchData = {
            branch_name: branch.branch_name.trim(),
            branch_identifier: branch.branch_identifier.trim().toUpperCase(),
            status: 'active',
            school_id: id,
          };
          try {
            if (branch.id) {
              await superAdmin.entities.Branch.update(branch.id, branchData);
            } else {
              await superAdmin.entities.Branch.create(branchData);
            }
          } catch (e) {
            branchErrors.push(`Branch "${branch.branch_name}": ${e?.message || e}`);
          }
        }
        queryClient.invalidateQueries({ queryKey: ['superadmin-school-branches', id] });
      }

      // ── Audit logging ──────────────────────────────────────────────
      if (previousPlan !== newPlan) {
        await logSubscriptionChange({
          schoolId: id,
          schoolName: form.school_name,
          schoolIdentifier: form.school_identifier.toUpperCase(),
          action: 'plan_changed',
          previousPlan,
          newPlan,
          previousLimits,
          newLimits,
          previousExpiry,
          newExpiry,
        });
      }

      const limitFields = ['max_students', 'max_staff', 'max_parents', 'max_branches'];
      const limitChanges = computeChanges(previousLimits, newLimits, limitFields);
      if (limitChanges.length > 0) {
        await logSubscriptionChange({
          schoolId: id,
          schoolName: form.school_name,
          schoolIdentifier: form.school_identifier.toUpperCase(),
          action: 'limits_changed',
          previousPlan,
          newPlan,
          previousLimits,
          newLimits,
          changes: limitChanges,
        });
      }

      if (wasExtended) {
        await logSubscriptionChange({
          schoolId: id,
          schoolName: form.school_name,
          schoolIdentifier: form.school_identifier.toUpperCase(),
          action: 'subscription_updated',
          previousPlan,
          newPlan,
          previousExpiry,
          newExpiry,
        });
      }

      if (school?.status !== form.status) {
        await logSubscriptionChange({
          schoolId: id,
          schoolName: form.school_name,
          schoolIdentifier: form.school_identifier.toUpperCase(),
          action: 'status_changed',
          changes: [{ field: 'status', old_value: school?.status, new_value: form.status }],
        });
      }

      queryClient.invalidateQueries({ queryKey: ['superadmin-schools'] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-schools-all'] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-schools-paginated'] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-school', id] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-school-admin'] });
      if (branchErrors.length > 0) {
        setError(`School information saved, but some branch errors occurred:\n${branchErrors.join('\n')}`);
        setLoading(false);
        return;
      }
      navigate(`/superadmin/schools/${id}`);
    } catch (e) {
      setError(e.message || 'Failed to save changes.');
    } finally {
      setLoading(false);
    }
  };

  if (isLoading || !form) {
    return <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>;
  }

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader title="Edit School" subtitle={form.school_name}
        actions={
          <button onClick={() => navigate(`/superadmin/schools/${id}`)} className="p-2 rounded-xl hover:bg-muted transition-colors">
            <ArrowLeft className="w-5 h-5" />
          </button>
        }
      />

      {error && (
        <div className="flex items-start gap-2 p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20">
          <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0 mt-0.5" />
          <p className="text-sm text-red-700 dark:text-red-400">{error}</p>
        </div>
      )}

      <Section title="School Information" number={1}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="School Name" required>
            <input type="text" value={form.school_name} onChange={(e) => updateForm('school_name', e.target.value)} className="form-input" />
          </Field>
          <Field label="School Identifier" required>
            <input type="text" value={form.school_identifier} onChange={(e) => updateForm('school_identifier', e.target.value.toUpperCase())} className="form-input uppercase" style={{ textTransform: 'uppercase' }} />
          </Field>
          <Field label="School Email">
            <input type="email" value={form.school_email} onChange={(e) => updateForm('school_email', e.target.value)} className="form-input" />
          </Field>
          <Field label="School Phone">
            <input type="tel" value={form.school_phone} onChange={(e) => updateForm('school_phone', e.target.value)} className="form-input" />
          </Field>
          <Field label="School Address">
            <input type="text" value={form.school_address} onChange={(e) => updateForm('school_address', e.target.value)} className="form-input" />
          </Field>
          <Field label="School Website">
            <input type="url" value={form.school_website} onChange={(e) => updateForm('school_website', e.target.value)} className="form-input" />
          </Field>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5"><Palette className="w-4 h-4" />Brand Colors</label>
            <p className="text-xs text-muted-foreground mb-2">Controls the look of this school's Admin, Staff, Student and Parent portals.</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">Primary Color</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={form.theme_color} onChange={(e) => updateForm('theme_color', e.target.value)} className="w-10 h-9 rounded-md border border-input cursor-pointer bg-transparent p-0.5" />
                  <input type="text" value={form.theme_color} onChange={(e) => updateForm('theme_color', e.target.value)} className="form-input flex-1" placeholder="#1a3c6e" />
                </div>
              </div>
              <div className="space-y-1.5">
                <label className="text-xs text-muted-foreground">Secondary / Accent</label>
                <div className="flex items-center gap-2">
                  <input type="color" value={form.theme_secondary_color} onChange={(e) => updateForm('theme_secondary_color', e.target.value)} className="w-10 h-9 rounded-md border border-input cursor-pointer bg-transparent p-0.5" />
                  <input type="text" value={form.theme_secondary_color} onChange={(e) => updateForm('theme_secondary_color', e.target.value)} className="form-input flex-1" placeholder="#f5a623" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </Section>

      <Section title="School Administrator" number={2}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Admin Full Name">
            <input type="text" value={adminForm?.full_name || ''} onChange={(e) => updateAdmin('full_name', e.target.value)} className="form-input" />
          </Field>
          <Field label="Admin Email (Login ID)">
            <input type="email" value={adminForm?.login_id || ''} onChange={(e) => updateAdmin('login_id', e.target.value)} className="form-input" />
          </Field>
        </div>
      </Section>

      <Section title="Subscription" number={3}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Plan">
            <div className="flex gap-3">
              <button type="button" onClick={() => updateForm('plan', 'none')} className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.plan === 'none' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>No Plan</button>
              <button type="button" onClick={() => updateForm('plan', 'plan_a')} className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.plan === 'plan_a' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>Plan A</button>
              <button type="button" onClick={() => updateForm('plan', 'plan_b')} className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.plan === 'plan_b' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>Plan B</button>
            </div>
          </Field>
          <Field label="Status">
            <Select value={form.status} onValueChange={(v) => updateForm('status', v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="disabled">Disabled</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Subscription Start Date">
            <input type="date" value={form.subscription_start_date} onChange={(e) => updateForm('subscription_start_date', e.target.value)} className="form-input" />
          </Field>
          <Field label="Subscription Expiry Date">
            <input type="date" value={form.subscription_expiry_date} onChange={(e) => updateForm('subscription_expiry_date', e.target.value)} className="form-input" />
          </Field>
        </div>
      </Section>

      <Section title="System Limits" number={4}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Maximum Students"><input type="number" min="0" value={form.max_students} onChange={(e) => updateForm('max_students', e.target.value)} className="form-input" /></Field>
          <Field label="Maximum Staff"><input type="number" min="0" value={form.max_staff} onChange={(e) => updateForm('max_staff', e.target.value)} className="form-input" /></Field>
          <Field label="Maximum Parents"><input type="number" min="0" value={form.max_parents} onChange={(e) => updateForm('max_parents', e.target.value)} className="form-input" /></Field>
          {form.has_branches && (
            <Field label="Maximum Branches"><input type="number" min="1" value={form.max_branches} onChange={(e) => updateForm('max_branches', e.target.value)} className="form-input" /></Field>
          )}
        </div>
      </Section>

      <Section title="Branches" number={5}>
        <Field label="Does this school have multiple branches?">
          <div className="flex gap-3">
            <button type="button" onClick={() => updateForm('has_branches', false)} className={`px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${!form.has_branches ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>No — Single Campus</button>
            <button type="button" onClick={() => updateForm('has_branches', true)} className={`px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.has_branches ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>Yes — Multiple Branches</button>
          </div>
          {form.has_branches && (
            <div className="mt-4">
              <p className="text-xs text-muted-foreground mb-3">Configure branches for this school. Section letters (A, B, C) are set on each Class in the school portal — admission numbers use the class's section letter automatically.</p>
              <BranchListEditor
                branches={form.branches || []}
                onChange={(branches) => setForm(f => ({ ...f, branches }))}
                maxBranches={Number(form.max_branches) || 1}
                schoolIdentifier={form.school_identifier}
              />
            </div>
          )}
          {!form.has_branches && (
            <p className="text-xs text-muted-foreground mt-2">A default hidden campus is assigned automatically.</p>
          )}
        </Field>
      </Section>

      <div className="flex items-center justify-end gap-3 pt-2">
        <button onClick={() => navigate(`/superadmin/schools/${id}`)} className="px-4 py-2.5 rounded-xl text-sm font-medium border border-border text-muted-foreground hover:bg-muted transition-colors">Cancel</button>
        <button onClick={handleSave} disabled={loading} className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50">
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {loading ? 'Saving...' : 'Save Changes'}
        </button>
      </div>
    </div>
  );
}

function Section({ title, number, children }) {
  return (
    <div className="bg-card rounded-2xl border border-border p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-sm font-bold flex-shrink-0">{number}</div>
        <h3 className="font-semibold text-foreground text-sm">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function Field({ label, required = false, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-1.5">{label}{required && <span className="text-red-500 ml-0.5">*</span>}</label>
      {children}
    </div>
  );
}