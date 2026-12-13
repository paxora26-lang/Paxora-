import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { listAll } from '@/lib/entityPagination';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Lock, GraduationCap, Loader2, AlertCircle, Mail, Phone } from 'lucide-react';
import { toast } from 'sonner';
import { changePassword } from '@/lib/passwordSecurity';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import DeleteAccountCard from '@/components/profile/DeleteAccountCard';
import { AppSummaryCard, AppListCard } from '@/components/mobile';

export default function ParentProfile() {
  const { currentUser } = useSchoolAuth();
  const [pwForm, setPwForm] = useState({ current: '', newPw: '', confirm: '' });
  const [saving, setSaving] = useState(false);

  const { data: parentArr = [], isLoading: profileLoading } = useQuery({
    queryKey: ['parent', 'me', currentUser?.id],
    queryFn: () => base44.entities.Parent.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
  });
  const myProfile = parentArr?.[0] || null;

  const childIds = myProfile?.student_ids || [];
  const { data: myChildren = [] } = useQuery({
    queryKey: ['students', 'byIds', childIds.join(',')],
    queryFn: () => childIds.length > 0 ? base44.entities.Student.filter({ id: { $in: childIds } }, 'full_name', 100) : [],
    enabled: childIds.length > 0,
  });

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => listAll(base44.entities.Class) });

  const handlePasswordChange = async (e) => {
    e.preventDefault();
    if (!pwForm.current || !pwForm.newPw || !pwForm.confirm) { toast.error('Fill all fields'); return; }
    if (pwForm.newPw !== pwForm.confirm) { toast.error('Passwords do not match'); return; }
    if (pwForm.newPw.length < 4) { toast.error('New password must be at least 4 characters'); return; }
    setSaving(true);
    try {
      const { success, error } = await changePassword(currentUser.id, pwForm.current, pwForm.newPw);
      if (!success) { toast.error(error || 'Current password is incorrect'); return; }
      toast.success('Password updated');
      setPwForm({ current: '', newPw: '', confirm: '' });
    } catch {
      toast.error('Failed to update password');
    } finally {
      setSaving(false);
    }
  };

  if (profileLoading) return (
    <div className="p-12 text-center">
      <Loader2 className="w-8 h-8 animate-spin text-muted-foreground mx-auto mb-3" />
      <p className="text-muted-foreground text-sm">Loading profile...</p>
    </div>
  );

  if (!myProfile) return (
    <div className="p-12 text-center">
      <AlertCircle className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
      <p className="text-muted-foreground">Profile not set up. Contact admin.</p>
    </div>
  );

  const initials = (myProfile.full_name || 'P').split(' ').map(n => n[0]).join('').slice(0, 2).toUpperCase();

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="hidden md:block">
        <PageHeader title="My Profile" subtitle="Your account details and linked children" />
      </div>

      {/* Reference 1 Profile Avatar Header */}
      <div className="flex flex-col items-center text-center pt-1 pb-2">
        <div className="w-20 h-20 rounded-full bg-primary/15 text-primary flex items-center justify-center text-2xl font-bold ring-4 ring-background shadow-sm">
          {initials}
        </div>
        <h2 className="mt-3 text-xl font-bold text-foreground tracking-tight">{myProfile.full_name}</h2>
        <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">{myProfile.email}</p>
      </div>

      <AppSummaryCard
        label="Guardian Account"
        value={`${myChildren.length} ${myChildren.length === 1 ? 'Child' : 'Children'}`}
        subtitle={myProfile.phone || myProfile.email || 'Active parent account'}
      />

      <div className="space-y-2">
        <AppListCard
          icon={Mail}
          iconBgClass="bg-primary/10 text-primary"
          title="Email Address"
          subtitle={myProfile.email || '—'}
        />
        {myProfile.phone && (
          <AppListCard
            icon={Phone}
            iconBgClass="bg-muted text-foreground"
            title="Phone Number"
            subtitle={myProfile.phone}
          />
        )}
      </div>

      <div className="space-y-2.5">
        <h3 className="text-sm font-semibold text-foreground px-0.5">Linked Children</h3>
        {myChildren.length === 0 ? (
          <div className="bg-card rounded-2xl border border-border p-5 text-center text-sm text-muted-foreground">
            No children linked yet. Contact admin.
          </div>
        ) : (
          <div className="space-y-2">
            {myChildren.map(child => {
              const cls = classes.find(c => c.id === child.class_id);
              return (
                <AppListCard
                  key={child.id}
                  icon={GraduationCap}
                  iconBgClass="bg-emerald-500/10 text-emerald-600"
                  title={child.full_name}
                  subtitle={[formatClassName(cls), child.admission_number].filter(Boolean).join(' · ')}
                />
              );
            })}
          </div>
        )}
      </div>

      <Card className="rounded-2xl">
        <CardHeader><CardTitle className="flex items-center gap-2 text-base"><Lock className="w-4 h-4 text-primary" /> Change Password</CardTitle></CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordChange} className="space-y-4">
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
                <Label>Confirm</Label>
                <Input className="min-h-[44px]" type="password" value={pwForm.confirm} onChange={e => setPwForm(p => ({ ...p, confirm: e.target.value }))} />
              </div>
            </div>
            <Button type="submit" disabled={saving} className="w-full sm:w-auto rounded-full min-h-[44px] px-6">
              {saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null} Update Password
            </Button>
          </form>
        </CardContent>
      </Card>

      <DeleteAccountCard role="parent" profileEntity="Parent" />
    </div>
  );
}