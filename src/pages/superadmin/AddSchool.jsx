import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { ArrowLeft, Upload, Loader2, Save, AlertCircle, Palette } from 'lucide-react';
import { logSubscriptionChange } from '@/lib/subscriptionAudit';
import { hashPassword } from '@/lib/passwordSecurity';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import { generateDomain, buildLoginId } from '@/lib/loginDomain';
import BranchListEditor from '@/components/superadmin/BranchListEditor';
import PageHeader from '@/components/shared/PageHeader';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/components/ui/select';
import { uploadPublicFile } from '@/lib/fileUpload';

export default function AddSchool() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [form, setForm] = useState({
    school_name: '',
    school_identifier: '',
    school_email: '',
    school_phone: '',
    school_address: '',
    school_logo: '',
    school_website: '',
    theme_color: '#1a3c6e',
    theme_secondary_color: '#f5a623',
    has_branches: false,
    branches: [],
    plan: 'plan_a',
    subscription_start_date: new Date().toISOString().split('T')[0],
    subscription_expiry_date: '',
    status: 'active',
    max_students: 500,
    max_staff: 50,
    max_parents: 1000,
    max_branches: 1,
  });

  const [admin, setAdmin] = useState({
    full_name: '',
    username: '',
    password: '',
    confirm_password: '',
  });

  const [logoFile, setLogoFile] = useState(null);
  const [logoPreview, setLogoPreview] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [identifierError, setIdentifierError] = useState('');

  const updateForm = (key, value) => setForm((f) => ({ ...f, [key]: value }));
  const updateAdmin = (key, value) => setAdmin((a) => ({ ...a, [key]: value }));

  const handleLogoChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setLogoFile(file);
    setLogoPreview(URL.createObjectURL(file));
  };

  const validateIdentifier = async (identifier) => {
    if (!identifier) return;
    try {
      const existing = await superAdmin.entities.School.filter({ school_identifier: identifier.toUpperCase() });
      if (existing && existing.length > 0) {
        setIdentifierError('This identifier is already taken. Please choose another.');
      } else {
        setIdentifierError('');
      }
    } catch {
      setIdentifierError('');
    }
  };

  const handleSubmit = async () => {
    setError('');

    // Validate required fields
    if (!form.school_name || !form.school_identifier || !form.school_email || !form.school_phone || !form.school_address) {
      setError('Please fill in all required school information fields.');
      return;
    }
    if (identifierError) {
      setError('Please fix the identifier error before continuing.');
      return;
    }
    if (!admin.full_name || !admin.username || !admin.password) {
      setError('Please fill in all school administrator fields.');
      return;
    }
    if (admin.password !== admin.confirm_password) {
      setError('Administrator passwords do not match.');
      return;
    }
    if (admin.password.length < 6) {
      setError('Administrator password must be at least 6 characters.');
      return;
    }
    if (!form.subscription_start_date || !form.subscription_expiry_date) {
      setError('Please set subscription start and expiry dates.');
      return;
    }
    if (new Date(form.subscription_expiry_date) <= new Date(form.subscription_start_date)) {
      setError('Subscription expiry date must be after the start date.');
      return;
    }

    // Build the complete login ID from the username + generated school domain
    const adminEmail = buildLoginId(admin.username, form.school_identifier);
    if (!adminEmail) {
      setError('Please enter a valid administrator username.');
      return;
    }

    // Global uniqueness check — admin email must be unique across ALL schools
    const { valid: adminEmailUnique, error: adminEmailError } = await validateLoginUniqueness(adminEmail, 'email');
    if (!adminEmailUnique) {
      setError(adminEmailError);
      return;
    }

    setLoading(true);

    try {
      // 1. Upload logo if provided
      let logoUrl = '';
      if (logoFile) {
        try {
          const result = await uploadPublicFile(logoFile, { maxBytes: 2 * 1024 * 1024, imageOnly: true });
          logoUrl = result.file_url;
        } catch {
          // Non-blocking — logo is optional
        }
      }

      // 2. Create the School
      const school = await superAdmin.entities.School.create({
        school_name: form.school_name,
        school_identifier: form.school_identifier.toUpperCase(),
        school_email: form.school_email,
        school_phone: form.school_phone,
        school_address: form.school_address,
        school_logo: logoUrl,
        school_website: form.school_website || null,
        status: form.status,
        has_branches: form.has_branches,
        plan: form.plan,
        subscription_start_date: form.subscription_start_date,
        subscription_expiry_date: form.subscription_expiry_date,
        max_students: Number(form.max_students) || 0,
        max_staff: Number(form.max_staff) || 0,
        max_parents: Number(form.max_parents) || 0,
        max_branches: form.has_branches ? Number(form.max_branches) || 1 : 1,
      });

      // 3. Create the School Administrator (SchoolUser with role 'admin')
      //    has_branches + school_identifier + all subscription limits are
      //    set on the admin so the school portal can read them without
      //    needing access to the School entity (which is RLS-restricted).
      const { hash: adminPwdHash } = await hashPassword(admin.password);
      const schoolUser = await superAdmin.entities.SchoolUser.create({
        login_id: adminEmail,
        password: adminPwdHash,
        role: 'admin',
        full_name: admin.full_name,
        account_status: 'active',
        school_id: school.id,
        plan: form.plan,
        plan_start_date: form.subscription_start_date,
        plan_expires_at: form.subscription_expiry_date,
        auto_deactivated: false,
        has_branches: form.has_branches,
        school_identifier: form.school_identifier.toUpperCase(),
        max_students: Number(form.max_students) || 0,
        max_staff: Number(form.max_staff) || 0,
        max_parents: Number(form.max_parents) || 0,
        max_branches: form.has_branches ? Number(form.max_branches) || 1 : 1,
      });

      // 3a. Create LoginCredential + LoginIndex so the admin can log in.
      //     The client-side login flow reads from these two tables (not
      //     SchoolUser) — without them, login fails with "invalid login
      //     credentials" even though the SchoolUser exists.  Written via
      //     the superAdmin client (direct Supabase) so school_id is set
      //     correctly, bypassing the school-scoped data proxy.
      try {
        await superAdmin.entities.LoginCredential.create({
          login_id: adminEmail,
          password_hash: adminPwdHash,
          school_id: school.id,
          role: 'admin',
          account_status: 'active',
        });
        await superAdmin.entities.LoginIndex.create({
          login_id: adminEmail,
          school_id: school.id,
          role: 'admin',
          account_status: 'active',
          full_name: admin.full_name,
          staff_role: null,
          branch_id: null,
          has_branches: form.has_branches,
        });
      } catch (credErr) {
        console.warn('[AddSchool] credential/index creation failed:', credErr?.message);
      }

      // 3b. Log the school creation to the subscription audit log
      await logSubscriptionChange({
        schoolId: school.id,
        schoolName: form.school_name,
        schoolIdentifier: form.school_identifier.toUpperCase(),
        action: 'school_created',
        newPlan: form.plan,
        newLimits: {
          max_students: Number(form.max_students) || 0,
          max_staff: Number(form.max_staff) || 0,
          max_parents: Number(form.max_parents) || 0,
          max_branches: form.has_branches ? Number(form.max_branches) || 1 : 1,
        },
        newExpiry: form.subscription_expiry_date,
      });

      // 4. Link admin to school
      await superAdmin.entities.School.update(school.id, { admin_user_id: schoolUser.id });

      // 5. Create hidden "Main" branch for schools without branches,
      //    or the configured branches for multi-branch schools.
      if (!form.has_branches) {
        await superAdmin.entities.Branch.create({
          branch_name: 'Main',
          branch_identifier: 'MAIN',
          status: 'active',
          is_default: true,
          school_id: school.id,
        });
      } else {
        // Create each configured branch for this school.
        for (const branch of form.branches) {
          if (!branch.branch_name?.trim() || !branch.branch_identifier?.trim()) continue;
          await superAdmin.entities.Branch.create({
            branch_name: branch.branch_name.trim(),
            branch_identifier: branch.branch_identifier.trim().toUpperCase(),
            status: 'active',
            is_default: false,
            school_id: school.id,
          });
        }
      }

      // 6. Create the school's settings record with the brand theme chosen
      //    here. This is the only place the theme is set — the school admin
      //    cannot change it, so it stays consistent for their portals.
      await superAdmin.entities.SchoolSettings.create({
        school_id: school.id,
        school_name: form.school_name,
        school_logo: logoUrl || null,
        theme_color: form.theme_color,
        theme_secondary_color: form.theme_secondary_color,
        ca1_max: 10,
        ca2_max: 20,
        assignment_max: 10,
        exam_max: 60,
        primary_template: 'classic',
        secondary_template: 'modern',
        primary_result_mode: 'average',
        secondary_result_mode: 'position',
        primary_show_position: false,
        result_visibility: true,
      });

      // 7. Invalidate cache and navigate
      queryClient.invalidateQueries({ queryKey: ['superadmin-schools'] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-schools-paginated'] });
      navigate('/superadmin/schools');
    } catch (e) {
      setError(e.message || 'Failed to create school. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader title="Add New School" subtitle="Create a school and its first administrator"
        actions={
          <button onClick={() => navigate('/superadmin/schools')} className="p-2 rounded-xl hover:bg-muted transition-colors">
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

      {/* Section 1 - School Information */}
      <Section title="School Information" number={1}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="School Name" required>
            <input
              type="text"
              value={form.school_name}
              onChange={(e) => updateForm('school_name', e.target.value)}
              placeholder="e.g. Altus College High School"
              className="form-input"
            />
          </Field>
          <Field label="School Identifier" required hint={form.school_identifier ? `Globally unique • Login domain: ${generateDomain(form.school_identifier)}` : 'Globally unique (e.g. ACHS)'}>
            <input
              type="text"
              value={form.school_identifier}
              onChange={(e) => {
                updateForm('school_identifier', e.target.value.toUpperCase());
                validateIdentifier(e.target.value.toUpperCase());
              }}
              placeholder="ACHS"
              className="form-input uppercase"
              style={{ textTransform: 'uppercase' }}
            />
            {identifierError && <p className="text-xs text-red-600 mt-1">{identifierError}</p>}
          </Field>
          <Field label="School Email" required>
            <input
              type="email"
              value={form.school_email}
              onChange={(e) => updateForm('school_email', e.target.value)}
              placeholder="info@school.com"
              className="form-input"
            />
          </Field>
          <Field label="School Phone" required>
            <input
              type="tel"
              value={form.school_phone}
              onChange={(e) => updateForm('school_phone', e.target.value)}
              placeholder="+234 800 000 0000"
              className="form-input"
            />
          </Field>
          <Field label="School Address" required>
            <input
              type="text"
              value={form.school_address}
              onChange={(e) => updateForm('school_address', e.target.value)}
              placeholder="123 School Road, City"
              className="form-input"
            />
          </Field>
          <Field label="School Website (Optional)">
            <input
              type="url"
              value={form.school_website}
              onChange={(e) => updateForm('school_website', e.target.value)}
              placeholder="https://school.com"
              className="form-input"
            />
          </Field>
          <div className="sm:col-span-2">
            <label className="block text-sm font-medium text-foreground mb-1.5">School Logo (Optional)</label>
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl border-2 border-border bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                {logoPreview ? (
                  <img src={logoPreview} alt="Logo preview" className="w-full h-full object-cover" />
                ) : (
                  <Upload className="w-5 h-5 text-muted-foreground" />
                )}
              </div>
              <input type="file" accept="image/*" onChange={handleLogoChange} className="text-sm" />
            </div>
          </div>
          {/* Brand Colors — set by the platform admin; applies to this school's portals only */}
          <div className="sm:col-span-2 mt-2">
            <label className="block text-sm font-medium text-foreground mb-1.5 flex items-center gap-1.5"><Palette className="w-4 h-4" />Brand Colors</label>
            <p className="text-xs text-muted-foreground mb-2">These colors define the look of this school's Admin, Staff, Student and Parent portals.</p>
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

      {/* Section 2 - School Admin */}
      <Section title="School Administrator" number={2} subtitle="This person becomes the first admin who logs into the school portal (not the Super Admin portal)">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Full Name" required>
            <input type="text" value={admin.full_name} onChange={(e) => updateAdmin('full_name', e.target.value)} placeholder="John Doe" className="form-input" />
          </Field>
          <Field label="Login Username" required hint={form.school_identifier ? `Full login ID: ${(admin.username.trim() || 'username')}${generateDomain(form.school_identifier)}` : 'Set the school identifier first'}>
            <div className="flex">
              <input
                type="text"
                value={admin.username}
                onChange={(e) => updateAdmin('username', e.target.value)}
                placeholder="admin"
                className="flex h-9 flex-1 min-w-0 rounded-md border border-input bg-transparent px-3 py-1 text-sm shadow-sm transition-colors placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-r-none border-r-0"
              />
              <span className="inline-flex items-center px-3 h-9 rounded-r-md border border-l-0 border-input bg-muted text-muted-foreground text-sm font-medium whitespace-nowrap select-none">
                {generateDomain(form.school_identifier) || '@—'}
              </span>
            </div>
          </Field>
          <Field label="Password" required>
            <input type="password" value={admin.password} onChange={(e) => updateAdmin('password', e.target.value)} placeholder="Min 6 characters" className="form-input" />
          </Field>
          <Field label="Confirm Password" required>
            <input type="password" value={admin.confirm_password} onChange={(e) => updateAdmin('confirm_password', e.target.value)} placeholder="Re-enter password" className="form-input" />
          </Field>
        </div>
      </Section>

      {/* Section 3 - School Structure */}
      <Section title="School Structure" number={3}>
        <Field label="Does this school have multiple branches?">
          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => updateForm('has_branches', false)}
              className={`px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${!form.has_branches ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
            >
              No — Single Campus
            </button>
            <button
              type="button"
              onClick={() => updateForm('has_branches', true)}
              className={`px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.has_branches ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
            >
              Yes — Multiple Branches
            </button>
          </div>
          {form.has_branches && (
            <div className="mt-4 space-y-2">
              <p className="text-sm font-medium text-foreground">Configure Branches</p>
              <p className="text-xs text-muted-foreground">Add branches for this school. Section letters (A, B, C) are set on each Class in the school portal — admission numbers like {(form.school_identifier || 'XXX').toUpperCase()}{form.branches?.[0]?.branch_identifier || 'BRANCH'}/A01/2025 use the class's section letter automatically.</p>
              <BranchListEditor
                branches={form.branches}
                onChange={(branches) => updateForm('branches', branches)}
                maxBranches={Number(form.max_branches) || 1}
                schoolIdentifier={form.school_identifier}
              />
            </div>
          )}
          {!form.has_branches && (
            <p className="text-xs text-muted-foreground mt-2">A default hidden campus will be created automatically.</p>
          )}
        </Field>
      </Section>

      {/* Section 4 - Subscription */}
      <Section title="Subscription" number={4}>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Plan" required>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => updateForm('plan', 'plan_a')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.plan === 'plan_a' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
              >
                Plan A
              </button>
              <button
                type="button"
                onClick={() => updateForm('plan', 'plan_b')}
                className={`flex-1 px-4 py-2.5 rounded-xl text-sm font-medium border-2 transition-colors ${form.plan === 'plan_b' ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}
              >
                Plan B
              </button>
            </div>
          </Field>
          <Field label="School Status" required>
            <Select value={form.status} onValueChange={(v) => updateForm('status', v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="active">Active</SelectItem>
                <SelectItem value="suspended">Suspended</SelectItem>
                <SelectItem value="disabled">Disabled</SelectItem>
              </SelectContent>
            </Select>
          </Field>
          <Field label="Subscription Start Date" required>
            <input type="date" value={form.subscription_start_date} onChange={(e) => updateForm('subscription_start_date', e.target.value)} className="form-input" />
          </Field>
          <Field label="Subscription Expiry Date" required>
            <input type="date" value={form.subscription_expiry_date} onChange={(e) => updateForm('subscription_expiry_date', e.target.value)} className="form-input" />
          </Field>
        </div>
      </Section>

      {/* Section 5 - System Limits */}
      <Section title="System Limits" number={5} subtitle="These limits are actively enforced on all creation paths including manual entry and CSV imports">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <Field label="Maximum Students">
            <input type="number" min="0" value={form.max_students} onChange={(e) => updateForm('max_students', e.target.value)} className="form-input" />
          </Field>
          <Field label="Maximum Staff">
            <input type="number" min="0" value={form.max_staff} onChange={(e) => updateForm('max_staff', e.target.value)} className="form-input" />
          </Field>
          <Field label="Maximum Parents">
            <input type="number" min="0" value={form.max_parents} onChange={(e) => updateForm('max_parents', e.target.value)} className="form-input" />
          </Field>
          {form.has_branches && (
            <Field label="Maximum Branches">
              <input type="number" min="1" value={form.max_branches} onChange={(e) => updateForm('max_branches', e.target.value)} className="form-input" />
            </Field>
          )}
        </div>
      </Section>

      {/* Actions */}
      <div className="flex items-center justify-end gap-3 pt-2">
        <button onClick={() => navigate('/superadmin/schools')} className="px-4 py-2.5 rounded-xl text-sm font-medium border border-border text-muted-foreground hover:bg-muted transition-colors">
          Cancel
        </button>
        <button
          onClick={handleSubmit}
          disabled={loading || !!identifierError}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
          {loading ? 'Creating...' : 'Create School'}
        </button>
      </div>
    </div>
  );
}

function Section({ title, number, subtitle = undefined, children }) {
  return (
    <div className="bg-card rounded-2xl border border-border p-5">
      <div className="flex items-center gap-3 mb-4">
        <div className="w-7 h-7 rounded-lg bg-primary/10 text-primary flex items-center justify-center text-sm font-bold flex-shrink-0">{number}</div>
        <div>
          <h3 className="font-semibold text-foreground text-sm">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
      </div>
      {children}
    </div>
  );
}

function Field({ label, required = false, hint = undefined, children }) {
  return (
    <div>
      <label className="block text-sm font-medium text-foreground mb-1.5">
        {label}{required && <span className="text-red-500 ml-0.5">*</span>}
      </label>
      {children}
      {hint && <p className="text-xs text-muted-foreground mt-1">{hint}</p>}
    </div>
  );
}