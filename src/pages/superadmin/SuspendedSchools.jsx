import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { superAdmin } from '@/lib/superAdminClient';
import { CheckCircle, Eye, CreditCard } from 'lucide-react';
import { getStatusBadge, formatDate, getSubscriptionStatus, getSubStatusLabel } from '@/lib/schoolAdminUtils';
import ConfirmDialog from '@/components/superadmin/ConfirmDialog';
import PageHeader from '@/components/shared/PageHeader';

export default function SuspendedSchools() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [dialog, setDialog] = useState(null);
  const [loading, setLoading] = useState(false);

  const { data: schools = [], isLoading } = useQuery({
    queryKey: ['superadmin-schools-all'],
    queryFn: () => superAdmin.entities.School.list('-created_date', 500),
    staleTime: 30000,
  });

  const suspended = schools.filter((s) => s.status === 'suspended');
  const expired = schools.filter((s) => getSubscriptionStatus(s) === 'expired');

  const handleActivate = async () => {
    if (!dialog) return;
    setLoading(true);
    try {
      await superAdmin.entities.School.update(dialog.id, { status: 'active' });
      if (dialog.adminId) {
        await superAdmin.entities.SchoolUser.update(dialog.adminId, { account_status: 'active' });
        // Sync LoginCredential + LoginIndex so client-side login (used during
        // credit exhaustion) also sees the reactivated status — matches SchoolDetails.
        try {
          const admin = await superAdmin.entities.SchoolUser.get(dialog.adminId);
          if (admin?.login_id) {
            const creds = await superAdmin.entities.LoginCredential.filter({ login_id: admin.login_id });
            if (creds?.[0]) await superAdmin.entities.LoginCredential.update(creds[0].id, { account_status: 'active' });
            const indices = await superAdmin.entities.LoginIndex.filter({ login_id: admin.login_id });
            if (indices?.[0]) await superAdmin.entities.LoginIndex.update(indices[0].id, { account_status: 'active' });
          }
        } catch { /* non-blocking */ }
      }
      queryClient.invalidateQueries({ queryKey: ['superadmin-schools-all'] });
      queryClient.invalidateQueries({ queryKey: ['superadmin-school', dialog.id] });
      setDialog(null);
    } catch (e) {
      setDialog({ ...dialog, error: e.message });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      <PageHeader title="Suspended Schools" subtitle={`${suspended.length} suspended · ${expired.length} expired`} />

      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>
        ) : suspended.length === 0 ? (
          <div className="text-center py-12">
            <CheckCircle className="w-10 h-10 text-emerald-500/40 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No suspended schools. All schools are active.</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {suspended.map((school) => {
              const badge = getStatusBadge(school.status);
              return (
                <div key={school.id} className="flex items-center justify-between p-4 hover:bg-muted/30 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                      {school.school_logo ? <img src={school.school_logo} alt="" className="w-full h-full object-cover" /> : <span className="text-sm font-bold text-muted-foreground">{(school.school_name || '?')[0]}</span>}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{school.school_name}</p>
                      <p className="text-xs text-muted-foreground">{school.school_identifier} · Suspended {formatDate(school.updated_date)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className={`text-xs px-2 py-1 rounded-full ${badge.bg} ${badge.text} font-medium`}>{badge.label}</span>
                    <button onClick={() => navigate(`/superadmin/schools/${school.id}`)} className="p-1.5 rounded-lg hover:bg-muted transition-colors" title="View">
                      <Eye className="w-4 h-4 text-muted-foreground" />
                    </button>
                    <button
                      onClick={() => setDialog({ id: school.id, name: school.school_name, adminId: school.admin_user_id })}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 transition-colors"
                    >
                      <CheckCircle className="w-3.5 h-3.5" /> Activate
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="flex items-center gap-3 pt-2">
        <div className="w-10 h-10 rounded-xl bg-red-500/10 flex items-center justify-center">
          <CreditCard className="w-5 h-5 text-red-600" />
        </div>
        <div>
          <h2 className="text-lg font-bold text-foreground">Expired Subscriptions</h2>
          <p className="text-sm text-muted-foreground">{expired.length} expired school{expired.length !== 1 ? 's' : ''} · renew to restore access</p>
        </div>
      </div>

      <div className="bg-card rounded-2xl border border-border overflow-hidden">
        {isLoading ? (
          <div className="text-center py-12"><div className="w-6 h-6 border-4 border-muted border-t-primary rounded-full animate-spin mx-auto" /></div>
        ) : expired.length === 0 ? (
          <div className="text-center py-12">
            <CheckCircle className="w-10 h-10 text-emerald-500/40 mx-auto mb-3" />
            <p className="text-sm text-muted-foreground">No expired subscriptions. All plans are current.</p>
          </div>
        ) : (
          <div className="divide-y divide-border">
            {expired.map((school) => {
              const badge = getSubStatusLabel(school);
              return (
                <div key={school.id} className="flex items-center justify-between p-4 hover:bg-muted/30 transition-colors">
                  <div className="flex items-center gap-3 min-w-0 flex-1">
                    <div className="w-10 h-10 rounded-lg bg-muted flex items-center justify-center overflow-hidden flex-shrink-0">
                      {school.school_logo ? <img src={school.school_logo} alt="" className="w-full h-full object-cover" /> : <span className="text-sm font-bold text-muted-foreground">{(school.school_name || '?')[0]}</span>}
                    </div>
                    <div className="min-w-0">
                      <p className="font-medium text-foreground truncate">{school.school_name}</p>
                      <p className="text-xs text-muted-foreground">{school.school_identifier} · Expired {formatDate(school.subscription_expiry_date)}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className={`text-xs px-2 py-1 rounded-full ${badge.bg} ${badge.text} font-medium`}>{badge.label}</span>
                    <button onClick={() => navigate(`/superadmin/schools/${school.id}`)} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-emerald-500/10 text-emerald-600 hover:bg-emerald-500/20 transition-colors">
                      <CreditCard className="w-3.5 h-3.5" /> Renew Plan
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={!!dialog}
        title="Activate School"
        message={`Activate ${dialog?.name || ''}? This will restore access to the school portal for all users.`}
        confirmLabel="Activate"
        destructive={false}
        loading={loading}
        onConfirm={handleActivate}
        onCancel={() => setDialog(null)}
      />
    </div>
  );
}