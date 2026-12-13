import React, { useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { ArrowLeft, Pencil, KeyRound, Mail, Ban, CheckCircle, PowerOff, Trash2, Building2, CreditCard, SlidersHorizontal, Users, Shield } from 'lucide-react';
import { getPlanLabel, getStatusBadge, getSubStatusLabel, getExpiryWarning, formatDate, getDaysUntilExpiry } from '@/lib/schoolAdminUtils';
import ConfirmDialog from '@/components/superadmin/ConfirmDialog';
import RenewPlanDialog from '@/components/superadmin/RenewPlanDialog';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import PageHeader from '@/components/shared/PageHeader';
import { apiFetch } from '@/lib/apiClient';
import { AppSummaryCard } from '@/components/mobile';

export default function SchoolDetails() {
  const { id } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState('');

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

  const { data: usage = { students: 0, staff: 0, parents: 0 } } = useQuery({
    queryKey: ['superadmin-school-usage', id],
    queryFn: async () => {
      const [students, staff, parents] = await Promise.all([
        superAdmin.entities.Student.filter({ school_id: id }, undefined, 1000, 0),
        superAdmin.entities.StaffMember.filter({ school_id: id }, undefined, 1000, 0),
        superAdmin.entities.Parent.filter({ school_id: id }, undefined, 1000, 0),
      ]);
      return { students: students.length, staff: staff.length, parents: parents.length };
    },
    enabled: !!id,
    staleTime: 30000,
  });

  const refreshAll = () => {
    queryClient.invalidateQueries({ queryKey: ['superadmin-schools'] });
    queryClient.invalidateQueries({ queryKey: ['superadmin-schools-all'] });
    queryClient.invalidateQueries({ queryKey: ['superadmin-schools-paginated'] });
    queryClient.invalidateQueries({ queryKey: ['superadmin-school', id] });
    queryClient.invalidateQueries({ queryKey: ['superadmin-school-admin'] });
    queryClient.invalidateQueries({ queryKey: ['superadmin-school-usage', id] });
  };

  const handleAction = async (formValues) => {
    if (!dialog) return;
    setActionLoading(true);
    setActionError('');
    try {
      const action = dialog.action;
      if (action === 'suspend' || action === 'activate' || action === 'disable') {
        const status = action === 'activate' ? 'active' : action === 'suspend' ? 'suspended' : 'disabled';
        await apiFetch('/api/admin/superadmin/schools/action', {
          method: 'POST',
          body: JSON.stringify({ school_id: id, status }),
        });
      } else if (action === 'renew') {
        const { plan, expiryDate } = formValues || {};
        if (!plan || !expiryDate) {
          throw new Error('Please select a plan and expiry date');
        }
        const todayStr = new Date().toISOString().split('T')[0];
        const expiryEnd = new Date(`${expiryDate}T23:59:59`).toISOString();
        // School record — plan + dates + status
        await superAdmin.entities.School.update(id, {
          plan,
          subscription_start_date: todayStr,
          subscription_expiry_date: expiryDate,
          status: 'active',
        });
        // Admin user — plan + dates + clear the auto-deactivated lock so
        // all portal logins (students/staff/parents/admin) are restored.
        if (admin?.id) {
          await superAdmin.entities.SchoolUser.update(admin.id, {
            plan,
            plan_start_date: todayStr,
            plan_expires_at: expiryEnd,
            auto_deactivated: false,
            account_status: 'active',
          });
          try {
            const creds = await superAdmin.entities.LoginCredential.filter({ login_id: admin.login_id });
            if (creds?.[0]) await superAdmin.entities.LoginCredential.update(creds[0].id, { account_status: 'active' });
          } catch { /* non-blocking */ }
        }
      } else if (action === 'delete') {
        // ── CASCADE DELETE: remove ALL school-scoped data BEFORE the school
        // record itself.  Deletion is keyed by the school's database `id`
        // (school_id column) — never by name or identifier text.
        //
        // Errors are NOT swallowed: if any entity fails to delete for a real
        // reason (RLS, constraint, etc.), the school record is NOT deleted
        // and the actual error is shown.  Schema-only issues (missing column
        // or table) are skipped silently since they are not data issues.
        const schoolEntities = [
          'Student', 'StaffMember', 'Parent', 'SchoolUser',
          'Branch', 'Class', 'Subject', 'Department',
          'Score', 'Attendance', 'Payment', 'PaymentHistory',
          'CbtExam', 'CbtSubmission', 'SchoolSettings',
          'SchoolAIConfig', 'SchoolAIStatus', 'AIJob', 'AILog', 'NotificationJob',
          'Inventory', 'CoachChat', 'BonusRequest',
          'PointLog', 'IssuedBook', 'TeacherBankDetail', 'AdminActionLog',
          'PerformanceActivity', 'RewardConfig', 'LibraryBook', 'Session',
          'Message', 'ParentNotification', 'CardTemplate', 'ZoomLink',
          'DutyRoster', 'SystemLog', 'QBox', 'ENote', 'EScheme',
          'SystemAuditLog', 'ImportExportLog', 'SubscriptionAuditLog', 'LoginLog',
          'StaffNotification', 'LoginCredential', 'LoginIndex',
        ];
        const deleteErrors = [];
        for (const entityName of schoolEntities) {
          try {
            await superAdmin.entities[entityName].deleteMany({ school_id: id });
          } catch (e) {
            const msg = e?.message || String(e);
            // Schema issues (column/table doesn't exist) are not data issues — skip.
            if (msg.includes('does not exist') || msg.includes('Could not find the table') || msg.includes('PGRST205')) continue;
            deleteErrors.push(`${entityName}: ${msg.substring(0, 150)}`);
          }
        }
        if (deleteErrors.length > 0) {
          throw new Error(
            `Cannot delete school — the following related data could not be removed:\n${deleteErrors.join('\n')}\n\n` +
            `The school record was NOT deleted to prevent orphaned data. Please resolve these issues and try again.`
          );
        }
        await superAdmin.entities.School.delete(id);
        refreshAll();
        navigate('/superadmin/schools');
        return;
      } else if (action === 'resetPassword') {
        const password = formValues?.password;
        if (!password || password.length < 6) {
          throw new Error('Password must be at least 6 characters');
        }
        if (!admin?.id) {
          throw new Error('No administrator account linked to this school');
        }
        await apiFetch(`/api/admin/users/${encodeURIComponent(admin.id)}/reset-password`, {
          method: 'POST',
          body: JSON.stringify({ new_password: password }),
        });
      } else if (action === 'changeEmail') {
        const email = formValues?.email;
        if (!email || !email.includes('@')) {
          throw new Error('Please enter a valid email address');
        }
        const normalizedEmail = email.trim().toLowerCase();
        // Global uniqueness check — email must be unique across ALL schools
        if (normalizedEmail !== admin?.login_id) {
          const { valid: emailUnique, error: emailError } = await validateLoginUniqueness(normalizedEmail, 'email');
          if (!emailUnique) {
            throw new Error(emailError);
          }
        }
        await superAdmin.entities.SchoolUser.update(admin.id, { login_id: normalizedEmail });
        try {
          const creds = await superAdmin.entities.LoginCredential.filter({ login_id: admin.login_id });
          if (creds?.[0]) await superAdmin.entities.LoginCredential.update(creds[0].id, { login_id: normalizedEmail });
          // LoginIndex must also be updated — the client-side login flow
          // reads it first to resolve login_id → school_id.  Without this,
          // login fails with "invalid login credentials" after an email change.
          const indices = await superAdmin.entities.LoginIndex.filter({ login_id: admin.login_id });
          if (indices?.[0]) await superAdmin.entities.LoginIndex.update(indices[0].id, { login_id: normalizedEmail });
        } catch { /* non-blocking */ }
      }
      refreshAll();
      setDialog(null);
    } catch (e) {
      setActionError(e.message || 'Action failed. Please try again.');
    } finally {
      setActionLoading(false);
    }
  };

  if (isLoading) {
    return <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>;
  }

  if (!school) {
    return <div className="text-center py-12"><p className="text-sm text-muted-foreground">School not found.</p></div>;
  }

  const statusBadge = getStatusBadge(school.status);
  const subStatus = getSubStatusLabel(school);
  const warning = getExpiryWarning(school);
  const daysLeft = getDaysUntilExpiry(school);

  return (
    <div className="space-y-5 max-w-4xl mx-auto">
      <PageHeader title={school.school_name} subtitle={`${school.school_identifier} · ${school.school_email || 'No email'}`}
        actions={
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <button onClick={() => navigate('/superadmin/schools')} className="hidden md:inline-flex p-2 rounded-xl hover:bg-muted transition-colors" aria-label="Back to schools">
              <ArrowLeft className="w-5 h-5" />
            </button>
            <button
              onClick={() => navigate(`/superadmin/schools/${id}/edit`)}
              className="w-full sm:w-auto flex items-center justify-center gap-2 px-5 min-h-[42px] rounded-full text-sm font-semibold bg-primary text-primary-foreground hover:bg-primary/90 transition-colors"
            >
              <Pencil className="w-4 h-4" />
              Edit School
            </button>
          </div>
        }
      />

      <AppSummaryCard
        label="Subscription Plan"
        value={getPlanLabel(school.plan)}
        subtitle={`Expires ${formatDate(school.subscription_expiry_date)}`}
        badgeText={statusBadge.label}
        metrics={[
          { label: 'Students', value: `${usage.students}/${school.max_students ?? '—'}` },
          { label: 'Staff', value: `${usage.staff}/${school.max_staff ?? '—'}` },
          { label: 'Days Left', value: daysLeft !== null ? (daysLeft < 0 ? 'Expired' : `${daysLeft}d`) : '—' },
        ]}
        actions={[
          { label: 'Renew Plan', icon: CreditCard, onClick: () => setDialog({ action: 'renew', title: 'Renew Plan' }) },
          { label: 'Edit School', icon: Pencil, variant: 'secondary', onClick: () => navigate(`/superadmin/schools/${id}/edit`) },
        ]}
      />

      {actionError && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-500/10 border border-red-200 dark:border-red-500/20 text-sm text-red-700 dark:text-red-400">
          {actionError}
        </div>
      )}

      {warning && (
        <div className={`flex items-center gap-3 p-3.5 rounded-2xl ${warning.bg} border border-transparent`}>
          <span className={`text-sm font-medium ${warning.text}`}>
            {warning.label === 'Expired' ? 'Subscription has expired' : `Subscription expires in ${daysLeft} day${daysLeft !== 1 ? 's' : ''}`}
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {/* School Info */}
        <InfoCard title="School Information" icon={Building2}>
          <InfoRow label="Name" value={school.school_name} />
          <InfoRow label="Identifier" value={school.school_identifier} mono />
          <InfoRow label="Email" value={school.school_email || '—'} />
          <InfoRow label="Phone" value={school.school_phone || '—'} />
          <InfoRow label="Address" value={school.school_address || '—'} />
          <InfoRow label="Website" value={school.school_website || '—'} />
          <InfoRow label="Has Branches" value={school.has_branches ? 'Yes' : 'No'} />
          <div className="flex items-center justify-between pt-2 mt-2 border-t border-border">
            <span className="text-sm text-muted-foreground">Status</span>
            <span className={`text-xs px-2 py-1 rounded-full ${statusBadge.bg} ${statusBadge.text} font-medium`}>{statusBadge.label}</span>
          </div>
        </InfoCard>

        {/* Subscription */}
        <InfoCard title="Subscription" icon={CreditCard}>
          <InfoRow label="Plan" value={getPlanLabel(school.plan)} />
          <InfoRow label="Start Date" value={formatDate(school.subscription_start_date)} />
          <InfoRow label="Expiry Date" value={formatDate(school.subscription_expiry_date)} />
          <InfoRow label="Days Remaining" value={daysLeft !== null ? (daysLeft < 0 ? `${Math.abs(daysLeft)} days ago` : `${daysLeft} day${daysLeft !== 1 ? 's' : ''}`) : '—'} />
          <div className="flex items-center justify-between pt-2 mt-2 border-t border-border">
            <span className="text-sm text-muted-foreground">Subscription Status</span>
            <span className={`text-xs px-2 py-1 rounded-full ${subStatus.bg} ${subStatus.text} font-medium`}>{subStatus.label}</span>
          </div>
        </InfoCard>

        {/* System Limits */}
        <InfoCard title="System Limits" icon={SlidersHorizontal} subtitle="Enforcement starts in the next phase">
          <InfoRow label="Max Students" value={school.max_students ?? '—'} />
          <InfoRow label="Max Staff" value={school.max_staff ?? '—'} />
          <InfoRow label="Max Parents" value={school.max_parents ?? '—'} />
          <InfoRow label="Max Branches" value={school.max_branches ?? '—'} />
        </InfoCard>

        {/* Current Usage */}
        <InfoCard title="Current Usage" icon={Users}>
          <UsageRow label="Students" used={usage.students} max={school.max_students} />
          <UsageRow label="Staff" used={usage.staff} max={school.max_staff} />
          <UsageRow label="Parents" used={usage.parents} max={school.max_parents} />
        </InfoCard>

        {/* Admin Info */}
        <InfoCard title="School Administrator" icon={Shield}>
          {admin ? (
            <>
              <InfoRow label="Name" value={admin.full_name || '—'} />
              <InfoRow label="Email (Login)" value={admin.login_id || '—'} />
              <InfoRow label="Account Status" value={admin.account_status || '—'} />
              <InfoRow label="Created" value={formatDate(admin.created_date)} />
            </>
          ) : (
            <p className="text-sm text-muted-foreground py-2">No administrator linked to this school yet.</p>
          )}
        </InfoCard>
      </div>

      {/* Actions */}
      <div className="bg-card rounded-2xl border border-border p-4 sm:p-5">
        <h3 className="font-semibold text-foreground text-sm mb-3">School Actions</h3>
        <div className="grid grid-cols-2 sm:flex sm:flex-wrap gap-2">
          <button onClick={() => navigate(`/superadmin/schools/${id}/edit`)} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium border border-border hover:bg-muted transition-colors">
            <Pencil className="w-4 h-4 shrink-0" /> Edit
          </button>
          <button onClick={() => setDialog({ action: 'renew', title: 'Renew Plan' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 transition-colors">
            <CreditCard className="w-4 h-4 shrink-0" /> Renew Plan
          </button>
          <button onClick={() => setDialog({ action: 'resetPassword', title: 'Reset Admin password', message: `Enter a new password for ${admin?.full_name || 'the admin'}.`, password: '' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium border border-border hover:bg-muted transition-colors">
            <KeyRound className="w-4 h-4 shrink-0" /> Reset Password
          </button>
          <button onClick={() => setDialog({ action: 'changeEmail', title: 'Change admin email', message: `Enter a new email for ${admin?.full_name || 'the admin'}.`, email: '' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium border border-border hover:bg-muted transition-colors">
            <Mail className="w-4 h-4 shrink-0" /> Change Email
          </button>
          {school.status !== 'active' && (
            <button onClick={() => setDialog({ action: 'activate', title: 'Activate school', message: `Activate ${school.school_name}? This will restore access to the school portal.`, confirmLabel: 'Activate', destructive: false })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 transition-colors">
              <CheckCircle className="w-4 h-4 shrink-0" /> Activate
            </button>
          )}
          {school.status !== 'suspended' && (
            <button onClick={() => setDialog({ action: 'suspend', title: 'Suspend school', message: `Suspend ${school.school_name}? The school admin and all users will be temporarily blocked from accessing the portal.`, confirmLabel: 'Suspend' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium bg-amber-500/10 text-amber-600 hover:bg-amber-500/20 transition-colors">
              <Ban className="w-4 h-4 shrink-0" /> Suspend
            </button>
          )}
          {school.status !== 'disabled' && (
            <button onClick={() => setDialog({ action: 'disable', title: 'Disable school', message: `Disable ${school.school_name}? The school and all its users will be fully blocked from the platform.`, confirmLabel: 'Disable' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors">
              <PowerOff className="w-4 h-4 shrink-0" /> Disable
            </button>
          )}
          <button onClick={() => setDialog({ action: 'delete', title: 'Delete school', message: `Delete ${school.school_name}? This permanently removes the school and all associated data. This action cannot be undone.`, confirmLabel: 'Delete School' })} className="flex items-center justify-center gap-2 px-3.5 min-h-[42px] rounded-xl text-sm font-medium bg-red-500/10 text-red-600 hover:bg-red-500/20 transition-colors">
            <Trash2 className="w-4 h-4 shrink-0" /> Delete
          </button>
        </div>
      </div>

      {/* Dialogs */}
      <ConfirmDialog
        open={!!dialog && dialog.action !== 'resetPassword' && dialog.action !== 'changeEmail' && dialog.action !== 'renew'}
        title={dialog?.title || ''}
        message={dialog?.message || ''}
        confirmLabel={dialog?.confirmLabel || 'Confirm'}
        destructive={dialog?.destructive !== false}
        loading={actionLoading}
        onConfirm={handleAction}
        onCancel={() => { setDialog(null); setActionError(''); }}
      />

      {dialog?.action === 'resetPassword' && (
        <FormDialog
          title="Reset Admin Password"
          message={`Enter a new password for ${admin?.full_name || 'the admin'}.`}
          fields={[{ key: 'password', label: 'New Password', type: 'password', placeholder: 'Min 6 characters' }]}
          loading={actionLoading}
          onSubmit={handleAction}
          onCancel={() => { setDialog(null); setActionError(''); }}
        />
      )}

      {dialog?.action === 'changeEmail' && (
        <FormDialog
          title="Change Admin Email"
          message={`Enter a new email for ${admin?.full_name || 'the admin'}. This becomes their new login ID.`}
          fields={[{ key: 'email', label: 'New Email', type: 'email', placeholder: 'admin@school.com' }]}
          loading={actionLoading}
          onSubmit={handleAction}
          onCancel={() => { setDialog(null); setActionError(''); }}
        />
      )}

      <RenewPlanDialog
        open={dialog?.action === 'renew'}
        school={school}
        admin={admin}
        loading={actionLoading}
        onConfirm={handleAction}
        onCancel={() => { setDialog(null); setActionError(''); }}
      />
    </div>
  );
}

function InfoCard({ title, icon: Icon, subtitle = undefined, children }) {
  return (
    <div className="bg-card rounded-2xl border border-border p-5">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="w-4 h-4 text-primary" />
        <div>
          <h3 className="font-semibold text-foreground text-sm">{title}</h3>
          {subtitle && <p className="text-xs text-muted-foreground mt-0.5">{subtitle}</p>}
        </div>
      </div>
      <div className="space-y-2.5">{children}</div>
    </div>
  );
}

function InfoRow({ label, value, mono = false }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className={`text-sm font-medium text-foreground text-right ${mono ? 'font-mono' : ''}`}>{value}</span>
    </div>
  );
}

function UsageRow({ label, used, max }) {
  return (
    <div className="flex items-center justify-between">
      <span className="text-sm text-muted-foreground">{label}</span>
      <span className="text-sm font-medium text-foreground">{used ?? '—'} / {max ?? '—'}</span>
    </div>
  );
}

function FormDialog({ title, message, fields, loading, onSubmit, onCancel }) {
  const [values, setValues] = useState({});
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50">
      <div className="bg-card rounded-2xl border border-border shadow-xl max-w-md w-full p-6 space-y-4">
        <div>
          <h3 className="font-semibold text-foreground">{title}</h3>
          <p className="text-sm text-muted-foreground mt-1">{message}</p>
        </div>
        {fields.map((f) => (
          <div key={f.key}>
            <label className="block text-sm font-medium text-foreground mb-1.5">{f.label}</label>
            <input
              type={f.type || 'text'}
              placeholder={f.placeholder}
              value={values[f.key] || ''}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className="form-input"
            />
          </div>
        ))}
        <div className="flex justify-end gap-3">
          <button onClick={onCancel} className="px-4 py-2.5 rounded-xl text-sm font-medium border border-border text-muted-foreground hover:bg-muted transition-colors">Cancel</button>
          <button
            onClick={() => onSubmit(values)}
            disabled={loading}
            className="px-4 py-2.5 rounded-xl text-sm font-medium bg-primary text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50"
          >
            {loading ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}