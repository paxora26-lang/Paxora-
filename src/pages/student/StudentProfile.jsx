import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { listAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Lock, GraduationCap, Hash, Layers, Building2 } from 'lucide-react';
import { toast } from 'sonner';
import { changePassword } from '@/lib/passwordSecurity';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import DeleteAccountCard from '@/components/profile/DeleteAccountCard';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

export default function StudentProfile() {
  const { currentUser } = useSchoolAuth();
  const queryClient = useQueryClient();
  const [pwForm, setPwForm] = useState({ current: '', newPw: '', confirm: '' });
  const [saving, setSaving] = useState(false);

  const { data: myProfileArr = [], isLoading: profileLoading } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = myProfileArr?.[0] || null;
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => listAll(base44.entities.Class) });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => listAll(base44.entities.Department) });

  const myClass = classes.find(c => c.id === myProfile?.class_id);
  const myDept = departments.find(d => d.id === myProfile?.department_id);

  const displayName = myProfile?.full_name || currentUser?.full_name || 'Student';
  const initials = displayName.split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  const handleChangePassword = async (e) => {
    e.preventDefault();
    if (!pwForm.newPw || !pwForm.current) { toast.error('Please fill all fields'); return; }
    if (pwForm.newPw !== pwForm.confirm) { toast.error('Passwords do not match'); return; }
    if (pwForm.newPw.length < 4) { toast.error('New password must be at least 4 characters'); return; }
    setSaving(true);
    try {
      const { success, error } = await changePassword(currentUser.id, pwForm.current, pwForm.newPw);
      if (!success) { toast.error(error || 'Current password is incorrect'); return; }
      queryClient.invalidateQueries({ queryKey: ['school-users'] });
      toast.success('Password changed');
      setPwForm({ current: '', newPw: '', confirm: '' });
    } catch {
      toast.error('Failed to change password');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="hidden md:block">
        <PageHeader title="My Profile" subtitle="Your school information" />
      </div>

      {/* Reference 1 Profile Avatar Header */}
      <div className="flex flex-col items-center text-center pt-1 pb-2">
        <div className="w-20 h-20 rounded-full bg-primary/15 text-primary flex items-center justify-center text-2xl font-bold ring-4 ring-background shadow-sm">
          {initials}
        </div>
        <h2 className="mt-3 text-xl font-bold text-foreground tracking-tight">{displayName}</h2>
        <p className="text-xs sm:text-sm text-muted-foreground mt-0.5 font-mono">
          {myProfile?.admission_number || currentUser?.login_id || 'Student'}
        </p>
      </div>

      {profileLoading ? (
        <div className="bg-card rounded-2xl border border-border p-6 text-center text-muted-foreground text-sm">
          Loading profile...
        </div>
      ) : myProfile ? (
        <>
          <AppSummaryCard
            label="Enrollment"
            value={formatClassName(myClass) || 'Unassigned'}
            subtitle={`${myProfile.section || 'General'} Section`}
            metrics={[
              { label: 'Admission No.', value: myProfile.admission_number || '—' },
              { label: 'Department', value: myDept?.name || 'General' },
            ]}
          />

          <div className="space-y-2">
            <AppListCard
              icon={Hash}
              iconBgClass="bg-primary/10 text-primary"
              title="Admission Number"
              subtitle={myProfile.admission_number || '—'}
            />
            <AppListCard
              icon={GraduationCap}
              iconBgClass="bg-emerald-500/10 text-emerald-600"
              title="Class"
              subtitle={formatClassName(myClass) || '—'}
            />
            <AppListCard
              icon={Layers}
              iconBgClass="bg-muted text-foreground"
              title="Section"
              subtitle={myProfile.section || '—'}
            />
            {myDept && (
              <AppListCard
                icon={Building2}
                iconBgClass="bg-muted text-foreground"
                title="Department"
                subtitle={myDept.name}
              />
            )}
          </div>
        </>
      ) : (
        <div className="bg-card rounded-2xl border border-border p-6 text-center text-muted-foreground text-sm">
          Profile not found. Contact administrator.
        </div>
      )}

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Lock className="w-4 h-4 text-primary" /> Change Password</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handleChangePassword} className="space-y-4">
            <div className="space-y-1.5">
              <Label>Current Password</Label>
              <Input className="min-h-[44px]" type="password" value={pwForm.current} onChange={e => setPwForm(p => ({ ...p, current: e.target.value }))} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <Label>New Password</Label>
                <Input className="min-h-[44px]" type="password" value={pwForm.newPw} onChange={e => setPwForm(p => ({ ...p, newPw: e.target.value }))} />
              </div>
              <div className="space-y-1.5">
                <Label>Confirm Password</Label>
                <Input className="min-h-[44px]" type="password" value={pwForm.confirm} onChange={e => setPwForm(p => ({ ...p, confirm: e.target.value }))} />
              </div>
            </div>
            <Button type="submit" disabled={saving} className="w-full sm:w-auto rounded-full min-h-[44px] px-6">
              {saving ? 'Saving...' : 'Change Password'}
            </Button>
          </form>
        </CardContent>
      </Card>

      <DeleteAccountCard role="student" profileEntity="Student" />
    </div>
  );
}