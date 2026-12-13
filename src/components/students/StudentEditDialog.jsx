import React, { useEffect, useState } from 'react';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Upload, X, Loader2, Eye, EyeOff, KeyRound, ArrowLeft } from 'lucide-react';
import { toast } from 'sonner';
import { formatClassName } from '@/lib/classUtils';
import { validateLoginUniqueness } from '@/lib/globalUniqueness';
import { hashPasswordClient, syncCredential } from '@/lib/credentialSync';
import { supabaseUpdate } from '@/lib/supabaseClientWrite';
import { uploadPublicFile } from '@/lib/fileUpload';
import { apiFetch } from '@/lib/apiClient';

export default function StudentEditDialog({ student, loginUser, classes, departments, open, onClose, onSaved }) {
  const { currentUser } = useSchoolAuth();
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [passportUploading, setPassportUploading] = useState(false);
  const [showPwd, setShowPwd] = useState(false);

  useEffect(() => {
    if (student) {
      setForm({
        ...student,
        password: '',
        originalAdmission: student.admission_number,
      });
      setShowPwd(false);
    }
  }, [student, loginUser]);

  if (!form) return null;

  const handleSave = async (e) => {
    e.preventDefault();
    setSaving(true);
    try {
      const studentFields = {
        full_name: form.full_name,
        admission_number: form.admission_number,
        class_id: form.class_id,
        section: form.section,
        department_id: form.department_id || null,
        passport_url: form.passport_url || null,
        gmail: form.gmail || '',
      };

      // If admission number changed, recheck global uniqueness and update login_id.
      if (form.admission_number !== form.originalAdmission) {
        const newLoginId = form.admission_number.toLowerCase();
        const { valid, error } = await validateLoginUniqueness(newLoginId, 'admission number');
        if (!valid) {
          toast.error(error);
          setSaving(false);
          return;
        }
        if (form.user_id) {
          await supabaseUpdate('SchoolUser', form.user_id, { login_id: newLoginId });
        }
        // Sync login_id change to LoginIndex + LoginCredential.
        try {
          const oldLoginId = form.originalAdmission.toLowerCase();
          const indices = await base44.entities.LoginIndex.filter({ login_id: oldLoginId });
          for (const i of indices) await base44.entities.LoginIndex.update(i.id, { login_id: newLoginId });
          const creds = await base44.entities.LoginCredential.filter({ login_id: oldLoginId });
          for (const c of creds) await base44.entities.LoginCredential.update(c.id, { login_id: newLoginId });
        } catch {}
      }

      const newPassword = form.password ? form.password : null;
      if (newPassword) {
        let serverSynced = false;
        if (form.user_id) {
          try {
            await apiFetch(`/api/admin/users/${encodeURIComponent(form.user_id)}/reset-password`, {
              method: 'POST',
              body: JSON.stringify({ new_password: newPassword }),
            });
            serverSynced = true;
          } catch (resetErr) {
            if (resetErr?.status === 400 || resetErr?.status === 403) {
              throw resetErr;
            }
          }
        }
        if (!serverSynced) {
          const hash = await hashPasswordClient(newPassword);
          if (form.user_id) {
            await supabaseUpdate('SchoolUser', form.user_id, { password: hash });
          }
          try {
            await syncCredential({
              login_id: form.admission_number.toLowerCase(),
              password_hash: hash,
              school_id: currentUser.school_id,
              role: 'student',
              account_status: 'active',
              full_name: form.full_name,
              branch_id: form.branch_id || null,
              has_branches: currentUser.has_branches || false,
            });
          } catch (syncErr) {
            console.warn('[StudentEditDialog] credential sync failed:', syncErr?.message);
          }
        }
      }

      // Update student record directly in Supabase (avoids the entity
      // proxy's Base44 fallback that throws "entity not recognized" on
      // the published URL).
      try {
        await supabaseUpdate('Student', form.id, studentFields);
      } catch (studentErr) {
        // The live DB may not yet have the 'gmail' column (migration 005 not
        // applied). Retry without gmail so the rest of the edit still saves.
        if (/gmail/i.test(studentErr?.message || '')) {
          const { gmail, ...fieldsWithoutGmail } = studentFields;
          await supabaseUpdate('Student', form.id, fieldsWithoutGmail);
        } else {
          throw studentErr;
        }
      }

      onSaved({ id: form.id, ...studentFields });
      toast.success('Student updated');
      onClose();
    } catch (err) {
      toast.error(err?.message || 'Could not save changes');
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onClose}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto">
        <DialogHeader className="flex-row items-center gap-2 space-y-0 pr-8">
          <Button type="button" size="icon" variant="ghost" onClick={onClose} aria-label="Back" className="-ml-2 shrink-0">
            <ArrowLeft className="w-5 h-5" />
          </Button>
          <DialogTitle>Edit Student</DialogTitle>
        </DialogHeader>
        <form onSubmit={handleSave} className="space-y-4">
          {/* Passport */}
          <div className="space-y-2">
            <Label>Passport Photograph <span className="text-muted-foreground text-xs">(max 700 KB)</span></Label>
            <div className="flex items-center gap-4">
              <div className="w-16 h-16 rounded-xl border-2 border-dashed border-border bg-muted flex items-center justify-center overflow-hidden shrink-0">
                {form.passport_url
                  ? <img src={form.passport_url} alt="passport" className="w-full h-full object-cover" />
                  : <Upload className="w-5 h-5 text-muted-foreground" />}
              </div>
              <div className="flex flex-col gap-1.5">
                <label className="cursor-pointer">
                  <Button type="button" variant="outline" size="sm" asChild>
                    <span>{passportUploading ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : <Upload className="w-4 h-4 mr-1" />}{passportUploading ? 'Uploading...' : form.passport_url ? 'Change' : 'Upload'}</span>
                  </Button>
                  <input type="file" accept="image/*" className="hidden" onChange={async (e) => {
                    const file = e.target.files?.[0];
                    e.target.value = '';
                    if (!file) return;
                    setPassportUploading(true);
                    try {
                      const { file_url } = await uploadPublicFile(file, { maxBytes: 700 * 1024, imageOnly: true });
                      setForm(p => ({ ...p, passport_url: file_url }));
                      toast.success('Passport updated');
                    } catch (err) {
                      toast.error(err?.message || 'Could not upload passport');
                    } finally {
                      setPassportUploading(false);
                    }
                  }} />
                </label>
                {form.passport_url && (
                  <Button type="button" variant="ghost" size="sm" className="text-destructive h-7" onClick={() => setForm(p => ({ ...p, passport_url: '' }))}>
                    <X className="w-3.5 h-3.5 mr-1" />Remove
                  </Button>
                )}
              </div>
            </div>
          </div>

          <div className="space-y-2">
            <Label>Full Name</Label>
            <Input value={form.full_name} onChange={e => setForm(p => ({ ...p, full_name: e.target.value }))} />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label>Section</Label>
              <Select value={form.section} onValueChange={v => setForm(p => ({ ...p, section: v, class_id: '', department_id: '' }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="Primary">Primary</SelectItem>
                  <SelectItem value="Junior Secondary">Junior Secondary (JSS)</SelectItem>
                  <SelectItem value="Senior Secondary">Senior Secondary (SSS)</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Class</Label>
              <Select value={form.class_id} onValueChange={v => setForm(p => ({ ...p, class_id: v }))}>
                <SelectTrigger><SelectValue placeholder="Select class" /></SelectTrigger>
                <SelectContent>
                  {classes.filter(c => c.section === form.section).map(c => (
                    <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {form.section === 'Senior Secondary' && (
            <div className="space-y-2">
              <Label>Department (optional)</Label>
              <Select value={form.department_id || 'none'} onValueChange={v => setForm(p => ({ ...p, department_id: v === 'none' ? '' : v }))}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">None</SelectItem>
                  {departments.map(d => <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}

          <div className="space-y-2">
            <Label>Gmail <span className="text-xs text-muted-foreground">(for messaging, must be @gmail.com)</span></Label>
            <Input type="email" placeholder="student@gmail.com" value={form.gmail || ''} onChange={e => setForm(p => ({ ...p, gmail: e.target.value }))} />
          </div>

          {/* Credentials */}
          <div className="rounded-xl border border-border p-4 space-y-3 bg-muted/30">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4 text-primary" />
              <p className="text-sm font-semibold">Login Credentials</p>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Login ID (Admission No.)</Label>
                <Input
                  value={form.admission_number || ''}
                  onChange={e => setForm(p => ({ ...p, admission_number: e.target.value }))}
                  placeholder="Admission number"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs text-muted-foreground">Password</Label>
                <div className="relative">
                  <Input
                    type={showPwd ? 'text' : 'password'}
                    value={form.password}
                    onChange={e => setForm(p => ({ ...p, password: e.target.value }))}
                    className="pr-9"
                    placeholder="Enter new password to change"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPwd(v => !v)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                    aria-label={showPwd ? 'Hide password' : 'Show password'}
                  >
                    {showPwd ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>
            <p className="text-xs text-muted-foreground">Used with the admission number to sign in to the student portal.</p>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose}><ArrowLeft className="w-4 h-4 mr-1" />Back</Button>
            <Button type="submit" disabled={saving}>{saving ? <Loader2 className="w-4 h-4 mr-1 animate-spin" /> : null}{saving ? 'Saving...' : 'Save Changes'}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}