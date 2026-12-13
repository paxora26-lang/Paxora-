import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { GraduationCap, Loader2, CheckCircle2, AlertCircle, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { runValidation, validateRequired, validateEmail } from '@/lib/validate';
import { logError } from '@/lib/systemLogger';
import { useSubscriptionLimits } from '@/hooks/useSubscriptionLimits';
import { useBranches } from '@/hooks/useBranches';
import PageHeader from '@/components/shared/PageHeader';
import BranchSelector from '@/components/branches/BranchSelector';
import { generateAdmissionNumber, getAdmissionPrefix } from '@/lib/admissionNumber';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import { invalidateStudents } from '@/lib/cacheInvalidation';
import { formatClassName, sortClasses } from '@/lib/classUtils';
import { uploadPublicFile } from '@/lib/fileUpload';
import { apiFetch } from '@/lib/apiClient';
import { createStudentFormSchema } from '@/lib/schemas';

function FieldError({ msg }) {
  if (!msg) return null;
  return <p className="text-xs text-destructive flex items-center gap-1 mt-1"><AlertCircle className="w-3 h-3" />{msg}</p>;
}

export default function AddStudent() {
  const queryClient = useQueryClient();
  const { canCreate } = useSubscriptionLimits();
  const { hasBranches, schoolIdentifier, activeBranches } = useBranches();
  const [loading, setLoading] = useState(false);
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}));
  const [passportUrl, setPassportUrl] = useState('');
  const [passportUploading, setPassportUploading] = useState(false);
  const [form, setForm] = useState({
    full_name: '', admission_suffix: '', email: '', branch_id: '', class_id: '', section: '', department_id: '', password: '', confirm_password: ''
  });

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 0 });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list('name', 50), staleTime: 0 });

  // Admission number: generated centrally from school/branch identifier + class section letter + suffix
  const selectedBranch = activeBranches.find(b => b.id === form.branch_id);
  const branchIdForPrefix = hasBranches ? (selectedBranch?.branch_identifier || '') : null;
  const selectedClass = classes.find(c => c.id === form.class_id);
  const classSectionLetter = selectedClass?.section_letter || '';
  const admissionPrefix = getAdmissionPrefix(schoolIdentifier, branchIdForPrefix, classSectionLetter);
  const fullAdmissionNumber = generateAdmissionNumber(schoolIdentifier, branchIdForPrefix, form.admission_suffix, classSectionLetter);

  const filteredClasses = sortClasses(classes.filter(c => {
    if (form.section && c.section !== form.section) return false;
    if (hasBranches && form.branch_id && c.branch_id !== form.branch_id) return false;
    if (hasBranches && !form.branch_id) return false;
    return true;
  }));
  const isSSSClass = selectedClass?.section === 'Senior Secondary';

  const handleChange = (field, value) => {
    setForm(prev => {
      const next = { ...prev, [field]: value };
      if (field === 'branch_id') { next.class_id = ''; next.section = ''; next.department_id = ''; }
      if (field === 'section') { next.class_id = ''; next.department_id = ''; }
      if (field === 'class_id') { const cls = classes.find(c => c.id === value); if (cls?.section !== 'Senior Secondary') next.department_id = ''; }
      return next;
    });
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFieldErrors({});

    // Field-level validation
    const { valid, errors } = runValidation({
      full_name:        validateRequired(form.full_name, 'Full name'),
      admission_suffix: validateRequired(form.admission_suffix, 'Admission number'),
      section:          validateRequired(form.section, 'Section'),
      class_id:         validateRequired(form.class_id, 'Class'),
      password:         validateRequired(form.password, 'Password'),
      email:            validateEmail(form.email),
      department_id:    isSSSClass && !form.department_id ? 'Department is required for SSS students' : null,
    });
    if (hasBranches && !form.branch_id) {
      setFieldErrors({ branch_id: 'Please select a branch' });
      toast.error('Please select a branch');
      setLoading(false);
      return;
    }

    if (!valid) {
      setFieldErrors(errors);
      toast.error(Object.values(errors)[0]);
      return;
    }

    if (form.password !== form.confirm_password) {
      setFieldErrors({ confirm_password: 'Passwords do not match' });
      toast.error('Passwords do not match');
      return;
    }

    const schemaCheck = createStudentFormSchema.safeParse({
      full_name: form.full_name,
      admission_number: fullAdmissionNumber,
      class_id: form.class_id,
      section: form.section,
      email: form.email.trim() || '',
      password: form.password,
    });
    if (!schemaCheck.success) {
      const msg = schemaCheck.error.issues[0]?.message || 'Invalid student details';
      setFieldErrors({ password: msg });
      toast.error(msg);
      return;
    }

    setLoading(true);

    // Global uniqueness check — admission number must be unique across ALL schools.
    const { valid: admUnique, error: admError } = await validateLoginUniqueness(fullAdmissionNumber, 'admission number');
    if (!admUnique) {
      setFieldErrors({ admission_suffix: admError });
      toast.error(admError);
      setLoading(false);
      return;
    }
    const existingStudent = await base44.entities.Student.filter({ admission_number: fullAdmissionNumber });
    if (existingStudent.length > 0) {
      setFieldErrors({ admission_suffix: `Admission number already assigned to another student` });
      toast.error(`Admission number already assigned to another student`);
      setLoading(false);
      return;
    }

    // Enforce the configurable student limit (set by the platform owner).
    const limitCheck = canCreate('students');
    if (!limitCheck.allowed) {
      toast.error(limitCheck.message);
      setLoading(false);
      return;
    }

    try {
      await apiFetch('/api/admin/users', {
        method: 'POST',
        body: JSON.stringify({
          role: 'student',
          login_id: fullAdmissionNumber.toLowerCase(),
          password: schemaCheck.data.password,
          full_name: schemaCheck.data.full_name,
          admission_number: fullAdmissionNumber,
          class_id: schemaCheck.data.class_id,
          section: schemaCheck.data.section,
          branch_id: hasBranches ? form.branch_id : null,
          department_id: isSSSClass && form.department_id ? form.department_id : null,
          email: schemaCheck.data.email ? schemaCheck.data.email.toLowerCase() : '',
          passport_url: passportUrl || '',
        }),
      });

      invalidateStudents(queryClient);
      toast.success(`Student created! Admission No: ${fullAdmissionNumber}`);
      setForm({ full_name: '', admission_suffix: '', email: '', branch_id: '', class_id: '', section: '', department_id: '', password: '', confirm_password: '' });
      setPassportUrl('');
      setFieldErrors({});
    } catch (err) {
      logError('AddStudent', err?.message || 'Failed to create student');
      toast.error(err?.message || 'Failed to create student. Please try again.');
    }
    setLoading(false);
  };

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      <PageHeader title="Add Student" subtitle="Create a new student account and profile" />
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2 text-base">
            <GraduationCap className="w-5 h-5 text-emerald-600" /> Student Information
          </CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} className="space-y-4">
            {/* Passport Upload */}
            <div className="space-y-2">
              <Label>Passport Photograph <span className="text-muted-foreground text-xs">(optional, max 700 KB)</span></Label>
              <div className="flex items-center gap-4">
                <div className="w-20 h-20 rounded-xl border-2 border-dashed border-border bg-muted flex items-center justify-center overflow-hidden shrink-0">
                  {passportUrl
                    ? <img src={passportUrl} alt="passport" className="w-full h-full object-cover" />
                    : <Upload className="w-6 h-6 text-muted-foreground" />}
                </div>
                <div className="flex flex-col gap-2">
                  <label className="cursor-pointer">
                    <Button type="button" variant="outline" size="sm" asChild>
                      <span>{passportUploading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <Upload className="w-4 h-4 mr-2" />}{passportUploading ? 'Uploading...' : passportUrl ? 'Change Photo' : 'Upload Photo'}</span>
                    </Button>
                    <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                      const file = e.target.files?.[0]; if (!file) return;
                      setPassportUploading(true);
                      try {
                        const { file_url } = await uploadPublicFile(file, { maxBytes: 700 * 1024, imageOnly: true });
                        setPassportUrl(file_url);
                        toast.success('Passport uploaded');
                      } catch (err) {
                        toast.error(err?.message || 'Could not upload passport');
                      } finally {
                        setPassportUploading(false);
                        e.target.value = '';
                      }
                    }} />
                  </label>
                  {passportUrl && <Button type="button" variant="ghost" size="sm" className="text-destructive" onClick={() => setPassportUrl('')}><X className="w-4 h-4 mr-1" />Remove</Button>}
                </div>
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Full Name *</Label>
                <Input placeholder="Enter full name" value={form.full_name} onChange={e => handleChange('full_name', e.target.value)} className={fieldErrors.full_name ? 'border-destructive' : ''} />
                <FieldError msg={fieldErrors.full_name} />
              </div>
              <div className="space-y-2">
                <Label>Admission Number *</Label>
                <div className="flex">
                  <span className="inline-flex items-center px-3 rounded-l-md border border-r-0 border-input bg-muted text-sm font-mono font-medium text-muted-foreground whitespace-nowrap">{admissionPrefix}</span>
                  <Input placeholder="01/2025" value={form.admission_suffix} onChange={e => handleChange('admission_suffix', e.target.value)} className={`rounded-l-none ${fieldErrors.admission_suffix ? 'border-destructive' : ''}`} />
                </div>
                <FieldError msg={fieldErrors.admission_suffix} />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Email <span className="text-muted-foreground text-xs">(for notifications)</span></Label>
              <Input type="email" placeholder="e.g. parent@email.com" value={form.email} onChange={e => handleChange('email', e.target.value)} className={fieldErrors.email ? 'border-destructive' : ''} />
              <FieldError msg={fieldErrors.email} />
            </div>
            {hasBranches && (
              <BranchSelector value={form.branch_id} onChange={(v) => handleChange('branch_id', v)} required className={fieldErrors.branch_id ? 'has-error' : ''} />
            )}
            {fieldErrors.branch_id && <FieldError msg={fieldErrors.branch_id} />}
            {hasBranches && selectedBranch && classSectionLetter && (
              <div className="space-y-1">
                <p className="text-xs text-muted-foreground">Admission number preview: <span className="font-mono font-medium text-foreground">{fullAdmissionNumber || admissionPrefix + '...'}</span></p>
                <p className="text-xs text-muted-foreground">Section letter "{classSectionLetter}" comes from the selected class.</p>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Section *</Label>
                <Select value={form.section} onValueChange={v => handleChange('section', v)} disabled={hasBranches && !form.branch_id}>
                  <SelectTrigger className={fieldErrors.section ? 'border-destructive' : ''}><SelectValue placeholder={hasBranches && !form.branch_id ? 'Select branch first' : 'Select section'} /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="Primary">Primary</SelectItem>
                    <SelectItem value="Junior Secondary">Junior Secondary (JSS)</SelectItem>
                    <SelectItem value="Senior Secondary">Senior Secondary (SSS)</SelectItem>
                  </SelectContent>
                </Select>
                <FieldError msg={fieldErrors.section} />
              </div>
              <div className="space-y-2">
                <Label>Class *</Label>
                <Select value={form.class_id} onValueChange={v => handleChange('class_id', v)} disabled={!form.section}>
                  <SelectTrigger className={fieldErrors.class_id ? 'border-destructive' : ''}><SelectValue placeholder={!form.section ? 'Select section first' : 'Select class'} /></SelectTrigger>
                  <SelectContent>
                    {filteredClasses.length > 0 ? (
                      filteredClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)
                    ) : (
                      <div className="px-3 py-4 text-center">
                        <p className="text-xs text-muted-foreground">
                          {hasBranches && form.branch_id
                            ? 'No classes found for this branch and section. Add classes in Manage Classes first.'
                            : !form.section
                              ? 'Select a section first.'
                              : 'No classes found for this section.'}
                        </p>
                      </div>
                    )}
                  </SelectContent>
                </Select>
                <FieldError msg={fieldErrors.class_id} />
              </div>
            </div>
            {isSSSClass && (
              <div className="space-y-2">
                <Label>Department *</Label>
                <Select value={form.department_id} onValueChange={v => handleChange('department_id', v)}>
                  <SelectTrigger><SelectValue placeholder="Select department" /></SelectTrigger>
                  <SelectContent>
                    {departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Password *</Label>
                <Input type="password" placeholder="Create password" value={form.password} onChange={e => handleChange('password', e.target.value)} className={fieldErrors.password ? 'border-destructive' : ''} />
                <FieldError msg={fieldErrors.password} />
              </div>
              <div className="space-y-2">
                <Label>Confirm Password *</Label>
                <Input type="password" placeholder="Confirm password" value={form.confirm_password} onChange={e => handleChange('confirm_password', e.target.value)} className={fieldErrors.confirm_password ? 'border-destructive' : ''} />
                <FieldError msg={fieldErrors.confirm_password} />
              </div>
            </div>
            <Button type="submit" className="w-full" disabled={loading}>
              {loading ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : <CheckCircle2 className="w-4 h-4 mr-2" />}
              Create Student
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}