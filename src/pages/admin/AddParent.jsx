import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Users, Loader2, CheckCircle2, Search, ChevronLeft, ChevronRight } from 'lucide-react';
import { toast } from 'sonner';
import { useBranches } from '@/hooks/useBranches';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import BranchSelector from '@/components/branches/BranchSelector';
import PageHeader from '@/components/shared/PageHeader';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { generateDomain, buildLoginId } from '@/lib/loginDomain';
import UsernameDomainInput from '@/components/auth/UsernameDomainInput';
import { invalidateParents } from '@/lib/cacheInvalidation';
import { formatClassName } from '@/lib/classUtils';
import { apiFetch } from '@/lib/apiClient';
import { createParentFormSchema } from '@/lib/schemas';

const STUDENT_PER_PAGE = 15;

export default function AddParent() {
  const queryClient = useQueryClient();
  const { hasBranches, defaultBranchId } = useBranches();
  const { canCreate } = useSubscriptionLimits();
  const { planUser } = useSchoolPlan();
  const schoolIdentifier = planUser?.school_identifier || '';
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState({ full_name: '', username: '', gmail: '', phone: '', password: '', confirm_password: '' });
  const [selectedStudentIds, setSelectedStudentIds] = useState([]);
  const [filterBranchId, setFilterBranchId] = useState('');
  const [filterClassId, setFilterClassId] = useState('');
  const [searchName, setSearchName] = useState('');
  const [studentPage, setStudentPage] = useState(1);

  const { data: students = [] } = useQuery({ queryKey: ['students'], queryFn: () => base44.entities.Student.list() });
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list() });

  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);

  // Only filter students when a class is selected
  const filteredStudents = useMemo(() => {
    if (!filterClassId) return [];
    return students.filter(s => {
      const matchClass = s.class_id === filterClassId;
      const matchName = !searchName || s.full_name.toLowerCase().includes(searchName.toLowerCase()) || s.admission_number.toLowerCase().includes(searchName.toLowerCase());
      return matchClass && matchName;
    });
  }, [students, filterClassId, searchName]);

  const totalStudentPages = Math.ceil(filteredStudents.length / STUDENT_PER_PAGE);
  const paginatedStudents = filteredStudents.slice((studentPage - 1) * STUDENT_PER_PAGE, studentPage * STUDENT_PER_PAGE);

  const toggleStudent = (id) => {
    setSelectedStudentIds(prev => prev.includes(id) ? prev.filter(s => s !== id) : [...prev, id]);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const email = buildLoginId(form.username, schoolIdentifier);
    const parsed = createParentFormSchema.safeParse({
      full_name: form.full_name,
      email: email || '',
      gmail: form.gmail.trim() || '',
      phone: form.phone.trim() || '',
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

    // Enforce the configurable parent limit (set by the platform owner).
    const limitCheck = canCreate('parents');
    if (!limitCheck.allowed) {
      toast.error(limitCheck.message);
      setLoading(false);
      return;
    }

    const firstStudent = students.find(s => s.id === selectedStudentIds[0]);
    const inheritedBranchId = firstStudent?.branch_id || defaultBranchId;
    if (hasBranches && !inheritedBranchId) {
      toast.error('Cannot create parent: no branch could be determined. Please select a branch or link at least one student with a valid branch assignment.');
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
          role: 'parent',
          login_id: parsed.data.email.toLowerCase(),
          password: parsed.data.password,
          full_name: parsed.data.full_name,
          gmail: parsed.data.gmail ? parsed.data.gmail.toLowerCase() : '',
          phone: parsed.data.phone || undefined,
          branch_id: inheritedBranchId || null,
          student_ids: selectedStudentIds,
        }),
      });

      invalidateParents(queryClient);
      toast.success(`Parent account created! Login: ${email}`);
      setForm({ full_name: '', username: '', gmail: '', phone: '', password: '', confirm_password: '' });
      setSelectedStudentIds([]);
      setFilterClassId('');
      setSearchName('');
      setStudentPage(1);
    } catch (err) {
      toast.error(err?.message || 'Could not create parent');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader title="Add Parent" subtitle="Create a parent account and link their children" />

      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <Users className="w-5 h-5 text-violet-600" /> Parent Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Full Name *</Label>
                <Input placeholder="Parent full name" value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <UsernameDomainInput
                  label="Email"
                  required
                  labelExtra="(used to login)"
                  username={form.username}
                  onUsernameChange={(v) => setForm(p => ({ ...p, username: v }))}
                  domain={generateDomain(schoolIdentifier)}
                  placeholder="parent"
                />
              </div>
            </div>

            <div className="space-y-2">
              <Label>Gmail <span className="text-xs text-muted-foreground">(for messaging, must be @gmail.com)</span></Label>
              <Input type="email" placeholder="parent@gmail.com" value={form.gmail} onChange={e => setForm(p => ({ ...p, gmail: e.target.value }))} />
            </div>

            <div className="space-y-2">
              <Label>Phone <span className="text-xs text-muted-foreground">(optional)</span></Label>
              <Input placeholder="+234..." value={form.phone} onChange={e => setForm(p => ({ ...p, phone: e.target.value }))} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Password *</Label>
                <Input type="password" placeholder="Create password" value={form.password} onChange={e => setForm(p => ({ ...p, password: e.target.value }))} />
              </div>
              <div className="space-y-2">
                <Label>Confirm Password *</Label>
                <Input type="password" placeholder="Confirm password" value={form.confirm_password} onChange={e => setForm(p => ({ ...p, confirm_password: e.target.value }))} />
              </div>
            </div>

            {/* Link children */}
            <div className="space-y-2">
              <Label>
                Link Children <span className="text-xs text-muted-foreground">(select all that apply)</span>
                {selectedStudentIds.length > 0 && (
                  <span className="ml-2 bg-primary text-primary-foreground text-xs px-2 py-0.5 rounded-full">{selectedStudentIds.length} selected</span>
                )}
              </Label>

              {/* Step 1: Select branch first (only for multi-branch schools) */}
              {hasBranches && (
                <BranchSelector
                  value={filterBranchId}
                  onChange={(v) => { setFilterBranchId(v); setFilterClassId(''); setSearchName(''); setStudentPage(1); }}
                />
              )}

              {/* Step 2: Select class */}
              <Select value={filterClassId} onValueChange={v => { setFilterClassId(v); setSearchName(''); setStudentPage(1); }} disabled={hasBranches && !filterBranchId}>
                <SelectTrigger>
                  <SelectValue placeholder={hasBranches && !filterBranchId ? '— Select a branch first —' : '— Select a class to browse students —'} />
                </SelectTrigger>
                <SelectContent>
                  {classes
                    .filter(c => !hasBranches || !filterBranchId || c.branch_id === filterBranchId)
                    .map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                </SelectContent>
              </Select>

              {/* Step 2: Once class selected, show search + list */}
              {filterClassId && (
                <>
                  <div className="relative">
                    <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted-foreground" />
                    <Input
                      className="pl-7 h-8 text-xs"
                      placeholder="Search by name or admission no..."
                      value={searchName}
                      onChange={e => { setSearchName(e.target.value); setStudentPage(1); }}
                    />
                  </div>

                  <div className="border border-border rounded-lg bg-muted/20">
                    {filteredStudents.length === 0 ? (
                      <p className="text-sm text-muted-foreground py-4 text-center">No students in this class.</p>
                    ) : (
                      <>
                        <div className="divide-y divide-border">
                          {paginatedStudents.map(s => {
                            const isSelected = selectedStudentIds.includes(s.id);
                            return (
                              <label
                                key={s.id}
                                className={`flex items-center gap-3 px-3 py-2.5 cursor-pointer transition-colors ${isSelected ? 'bg-primary/10' : 'hover:bg-muted/50'}`}
                              >
                                <Checkbox
                                  checked={isSelected}
                                  onCheckedChange={() => toggleStudent(s.id)}
                                />
                                <span className="text-sm font-medium flex-1">{s.full_name}</span>
                                <span className="text-xs text-muted-foreground">{s.admission_number}</span>
                              </label>
                            );
                          })}
                        </div>
                        {totalStudentPages > 1 && (
                          <div className="flex items-center justify-between px-3 py-2 border-t border-border text-xs text-muted-foreground">
                            <span>Page {studentPage} of {totalStudentPages} ({filteredStudents.length} students)</span>
                            <div className="flex gap-1">
                              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={studentPage === 1} onClick={() => setStudentPage(p => p - 1)}>
                                <ChevronLeft className="w-3.5 h-3.5" />
                              </Button>
                              <Button size="icon" variant="ghost" className="h-6 w-6" disabled={studentPage === totalStudentPages} onClick={() => setStudentPage(p => p + 1)}>
                                <ChevronRight className="w-3.5 h-3.5" />
                              </Button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>

            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Create Parent Account
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}