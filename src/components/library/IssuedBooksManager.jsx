import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Plus, BookCopy, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { isPast, parseISO, isValid } from 'date-fns';
import { AppSearchFilterBar, AppSegmentedTabs, AppListCard } from '@/components/mobile';

const EMPTY = { book_id: '', book_title: '', student_id: '', student_name: '', admission_number: '', issued_date: new Date().toISOString().slice(0,10), due_date: '', status: 'issued' };

export default function IssuedBooksManager() {
  const { currentUser } = useSchoolAuth();
  const qc = useQueryClient();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [search, setSearch] = useState('');
  const [filterStatus, setFilterStatus] = useState('all');
  const [saving, setSaving] = useState(false);
  const [returnTarget, setReturnTarget] = useState(null);

  const { data: issued = [], isLoading } = useQuery({ queryKey: ['issued-books'], queryFn: () => base44.entities.IssuedBook.list('-issued_date', 500), staleTime: 30000 });
  const { data: books = [] } = useQuery({ queryKey: ['library-books'], queryFn: () => base44.entities.LibraryBook.list('title', 500), staleTime: 60000 });
  const { data: students = [] } = useQuery({ queryKey: ['students'], queryFn: () => base44.entities.Student.list('full_name', 500), staleTime: 60000 });

  const set = (k, v) => setForm(p => ({ ...p, [k]: v }));

  const getStatus = (record) => {
    if (record.status === 'returned') return 'returned';
    if (record.due_date && record.status !== 'returned') {
      const parsed = parseISO(record.due_date);
      if (isValid(parsed) && isPast(parsed)) return 'overdue';
    }
    return 'issued';
  };

  const filtered = issued.filter(i => {
    const matchSearch = !search || i.book_title?.toLowerCase().includes(search.toLowerCase()) || i.student_name?.toLowerCase().includes(search.toLowerCase());
    const st = getStatus(i);
    const matchStatus = filterStatus === 'all' || st === filterStatus;
    return matchSearch && matchStatus;
  });

  const handleBookSelect = (bookId) => {
    const book = books.find(b => b.id === bookId);
    set('book_id', bookId);
    set('book_title', book?.title || '');
  };

  const handleStudentSelect = (studentId) => {
    const s = students.find(s => s.id === studentId);
    set('student_id', studentId);
    set('student_name', s?.full_name || '');
    set('admission_number', s?.admission_number || '');
  };

  const handleIssue = async () => {
    if (!form.book_id || !form.student_name || !form.issued_date) { toast.error('Book, student and issue date are required'); return; }
    setSaving(true);
    try {
      await base44.entities.IssuedBook.create({
        ...form,
        issued_by: currentUser?.full_name,
        issued_by_id: currentUser?.id,
        issued_by_role: currentUser?.role,
      });
      // Reduce available copies
      const book = books.find(b => b.id === form.book_id);
      if (book && book.available_copies > 0) {
        await base44.entities.LibraryBook.update(form.book_id, { available_copies: book.available_copies - 1 });
        qc.invalidateQueries({ queryKey: ['library-books'] });
      }
      qc.invalidateQueries({ queryKey: ['issued-books'] });
      toast.success('Book issued');
      setOpen(false); setForm(EMPTY);
    } catch (err) {
      toast.error(err?.message || 'Failed to issue book');
    } finally {
      setSaving(false);
    }
  };

  const requestReturn = (record) => {
    const isIssuer = record.issued_by_id && record.issued_by_id === currentUser?.id;
    const isAdmin = currentUser?.role === 'admin';
    if (!isIssuer && !isAdmin) {
      toast.error('Only the teacher who issued this book or an admin can return it.');
      return;
    }
    setReturnTarget(record);
  };

  const confirmReturn = async () => {
    const record = returnTarget;
    if (!record) return;
    setReturnTarget(null);
    try {
      await base44.entities.IssuedBook.update(record.id, { status: 'returned', returned_date: new Date().toISOString().slice(0,10) });
      const book = books.find(b => b.id === record.book_id);
      if (book) {
        await base44.entities.LibraryBook.update(record.book_id, { available_copies: (book.available_copies || 0) + 1 });
        qc.invalidateQueries({ queryKey: ['library-books'] });
      }
      qc.invalidateQueries({ queryKey: ['issued-books'] });
      toast.success('Marked as returned');
    } catch (err) {
      toast.error(err?.message || 'Failed to return book');
    }
  };

  const STATUS_STYLE = { issued: 'text-blue-600', returned: 'text-emerald-600', overdue: 'text-red-600' };
  /** @type {Record<string, 'info' | 'success' | 'error'>} */
  const STATUS_TONE = { issued: 'info', returned: 'success', overdue: 'error' };

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center gap-3">
        <AppSearchFilterBar
          value={search}
          onChange={setSearch}
          placeholder="Search by book or student..."
          className="flex-1"
        />
        <Button onClick={() => { setForm(EMPTY); setOpen(true); }} className="w-full sm:w-auto rounded-full min-h-[44px]">
          <Plus className="w-4 h-4 mr-2" />Issue Book
        </Button>
      </div>

      <AppSegmentedTabs
        value={filterStatus}
        onChange={setFilterStatus}
        items={[
          { value: 'all', label: 'All', count: issued.length },
          { value: 'issued', label: 'Issued', count: issued.filter(r => getStatus(r) === 'issued').length },
          { value: 'overdue', label: 'Overdue', count: issued.filter(r => getStatus(r) === 'overdue').length },
          { value: 'returned', label: 'Returned', count: issued.filter(r => getStatus(r) === 'returned').length },
        ]}
      />

      {isLoading ? <div className="text-center py-8 text-muted-foreground">Loading...</div> :
        filtered.length === 0 ? <div className="text-center py-12 text-muted-foreground bg-card rounded-2xl border border-border"><BookCopy className="w-10 h-10 mx-auto mb-3 opacity-40" /><p>No records found</p></div> :
        <>
          <div className="md:hidden space-y-2.5">
            {filtered.map(r => {
              const status = getStatus(r);
              const canReturn = status !== 'returned' && (r.issued_by_id === currentUser?.id || currentUser?.role === 'admin');
              return (
                <AppListCard
                  key={r.id}
                  icon={BookCopy}
                  iconBgClass={status === 'overdue' ? 'bg-red-500/10 text-red-600' : status === 'returned' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-blue-500/10 text-blue-600'}
                  title={r.book_title}
                  subtitle={[r.student_name, r.admission_number].filter(Boolean).join(' · ')}
                  meta={`Issued ${r.issued_date}${r.due_date ? ` · Due ${r.due_date}` : ''}`}
                  statusText={status.charAt(0).toUpperCase() + status.slice(1)}
                  statusTone={STATUS_TONE[status]}
                  actions={canReturn ? (
                    <Button size="sm" variant="outline" className="h-9 rounded-full px-3 text-xs" onClick={() => requestReturn(r)}>
                      <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />Return
                    </Button>
                  ) : null}
                />
              );
            })}
          </div>

          <div className="hidden md:block bg-card border border-border rounded-2xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/40 border-b border-border">
                  <tr>
                    <th className="text-left px-4 py-3 font-semibold">Book</th>
                    <th className="text-left px-4 py-3 font-semibold">Student</th>
                    <th className="text-left px-4 py-3 font-semibold">Issued</th>
                    <th className="text-left px-4 py-3 font-semibold">Due</th>
                    <th className="text-left px-4 py-3 font-semibold">Status</th>
                    <th className="text-right px-4 py-3"></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map(r => {
                    const status = getStatus(r);
                    return (
                      <tr key={r.id} className="border-t border-border hover:bg-muted/20">
                        <td className="px-4 py-3 font-medium text-foreground">{r.book_title}</td>
                        <td className="px-4 py-3"><p className="text-foreground">{r.student_name}</p><p className="text-xs text-muted-foreground">{r.admission_number}</p></td>
                        <td className="px-4 py-3 text-muted-foreground">{r.issued_date}</td>
                        <td className="px-4 py-3 text-muted-foreground">{r.due_date || '—'}</td>
                        <td className="px-4 py-3"><span className={`text-xs font-semibold capitalize ${STATUS_STYLE[status]}`}>{status}</span></td>
                        <td className="px-4 py-3 text-right">
                          {status !== 'returned' && (r.issued_by_id === currentUser?.id || currentUser?.role === 'admin') && (
                            <Button size="sm" variant="outline" onClick={() => requestReturn(r)}>
                              <CheckCircle2 className="w-3.5 h-3.5 mr-1 text-emerald-600" />Return
                            </Button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </>
      }

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader><DialogTitle>Issue Book</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1"><Label>Book *</Label>
              <Select value={form.book_id} onValueChange={handleBookSelect}>
                <SelectTrigger><SelectValue placeholder="Select book" /></SelectTrigger>
                <SelectContent>
                  {books.filter(b => b.available_copies > 0).map(b => <SelectItem key={b.id} value={b.id}>{b.title} ({b.available_copies} left)</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1"><Label>Student</Label>
              <Select value={form.student_id} onValueChange={handleStudentSelect}>
                <SelectTrigger><SelectValue placeholder="Select student" /></SelectTrigger>
                <SelectContent>
                  {students.map(s => <SelectItem key={s.id} value={s.id}>{s.full_name} ({s.admission_number})</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Or type manually:</p>
              <Input placeholder="Student name (if not in list)" value={form.student_name} onChange={e => set('student_name', e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Issue Date *</Label><Input type="date" value={form.issued_date} onChange={e => set('issued_date', e.target.value)} /></div>
              <div className="space-y-1"><Label>Due Date</Label><Input type="date" value={form.due_date} onChange={e => set('due_date', e.target.value)} /></div>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button onClick={handleIssue} disabled={saving}>{saving ? <Loader2 className="w-4 h-4 mr-2 animate-spin" /> : null}Issue Book</Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!returnTarget} onOpenChange={(v) => { if (!v) setReturnTarget(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Book Return</AlertDialogTitle>
            <AlertDialogDescription>Mark &ldquo;{returnTarget?.book_title}&rdquo; as returned?</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={confirmReturn}>Mark Returned</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}