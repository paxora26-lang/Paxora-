import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Users, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useBranches } from '@/hooks/useBranches';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import BranchSelector from '@/components/branches/BranchSelector';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import PageHeader from '@/components/shared/PageHeader';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { generateDomain, buildLoginId } from '@/lib/loginDomain';
import UsernameDomainInput from '@/components/auth/UsernameDomainInput';
import { invalidateStaff } from '@/lib/cacheInvalidation';
import { apiFetch } from '@/lib/apiClient';
import { createStaffFormSchema } from '@/lib/schemas';

export default function AddStaff() {
  const queryClient = useQueryClient();
  const { hasBranches } = useBranches();
  const { canCreate } = useSubscriptionLimits();
  const { planUser } = useSchoolPlan();
  const schoolIdentifier = planUser?.school_identifier || '';
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ full_name: '', username: '', gmail: '', department_id: '', branch_id: '', password: '', confirm_password: '' });

  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list() });

  const handleChange = (field, value) => setForm(prev => ({ ...prev, [field]: value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    const email = buildLoginId(form.username, schoolIdentifier);
    const parsed = createStaffFormSchema.safeParse({
      full_name: form.full_name,
      email: email || '',
      gmail: form.gmail.trim() || '',
      password: form.password,
    });
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message || 'Please fill all required fields');
      return;
    }
    if (form.gmail.trim() && !form.gmail.trim().toLowerCase().endsWith('@gmail.com')) {
      toast.error('Gmail address must end with @gmail.com');
      return;
    }
    if (form.password !== form.confirm_password) {
      toast.error('Passwords do not match');
      return;
    }

    setLoading(true);

    // Enforce the configurable staff limit (set by the platform owner).
    const limitCheck = canCreate('staff');
    if (!limitCheck.allowed) {
      toast.error(limitCheck.message);
      setLoading(false);
      return;
    }

    // Global uniqueness check — email must be unique across ALL schools.
    const { valid: unique, error: uniqueError } = await validateLoginUniqueness(email, 'email');
    if (!unique) {
      toast.error(uniqueError);
      setLoading(false);
      return;
    }

    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          role: 'staff',
          login_id: parsed.data.email.toLowerCase(),
          password: parsed.data.password,
          full_name: parsed.data.full_name,
          gmail: parsed.data.gmail ? parsed.data.gmail.toLowerCase() : '',
          department_id: form.department_id || null,
          branch_id: form.branch_id || null,
        }),
      });

      invalidateStaff(queryClient);
      toast.success(`Staff member created! Login: ${email}`);
      setForm({ full_name: '', username: '', gmail: '', department_id: '', branch_id: '', password: '', confirm_password: '' });
    } catch (err) {
      toast.error(err?.message || 'Could not create staff member');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader title="Add Staff" subtitle="Create a new staff account and profile" />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="w-5 h-5 text-primary" /> Staff Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Full Name *</Label>
                <Input placeholder="Enter full name" value={form.full_name} onChange={e => handleChange('full_name', e.target.value)} />
              </div>
              <div className="space-y-2">
                <UsernameDomainInput
                  label="Email"
                  required
                  username={form.username}
                  onUsernameChange={(v) => handleChange('username', v)}
                  domain={generateDomain(schoolIdentifier)}
                  placeholder="staff"
                />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Gmail <span className="text-xs text-muted-foreground">(for messaging, must be @gmail.com)</span></Label>
              <Input type="email" placeholder="staff@gmail.com" value={form.gmail} onChange={e => handleChange('gmail', e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Department <span className="text-xs text-muted-foreground">(optional)</span></Label>
              <Select value={form.department_id} onValueChange={v => handleChange('department_id', v)}>
                <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                <SelectContent>
                  {departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {hasBranches && (
              <BranchSelector value={form.branch_id} onChange={(v) => handleChange('branch_id', v)} />
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Password *</Label>
                <Input type="password" placeholder="Create password" value={form.password} onChange={e => handleChange('password', e.target.value)} />
              </div>
              <div className="space-y-2">
                <Label>Confirm Password *</Label>
                <Input type="password" placeholder="Confirm password" value={form.confirm_password} onChange={e => handleChange('confirm_password', e.target.value)} />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Create Staff Member
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}