import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CalendarDays, Pencil } from 'lucide-react';
import { toast } from 'sonner';
import Paginator from '@/components/ui/Pagination';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

const PER_PAGE = 20;

export default function AdminAttendance() {
  const queryClient = useQueryClient();
  const today = new Date().toISOString().split('T')[0];
  const [filterClass, setFilterClass] = useState('');
  const [filterDate, setFilterDate] = useState(today);
  const [editRecord, setEditRecord] = useState(null);
  const [page, setPage] = useState(1);

  // Server-side filter — date defaults to today so we never load the
  // entire attendance history at once (which would be 100K+ records
  // for a large school).
  /** @type {import('@/types/base44').EntityFilter} */
  const filter = {};
  if (filterDate) filter.date = filterDate;
  if (filterClass) filter.class_id = filterClass;

  const { data: attendance = [], isLoading } = useQuery({
    queryKey: ['attendance', filterClass, filterDate],
    queryFn: () => base44.entities.Attendance.filter(filter, '-date'),
  });

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list() });

  // Load student names ONLY for students on the current page — not
  // the entire school's student list.
  const pageRecords = useMemo(() => attendance.slice((page - 1) * PER_PAGE, page * PER_PAGE), [attendance, page]);
  const studentIds = useMemo(() => [...new Set(pageRecords.map(a => a.student_id).filter(Boolean))], [pageRecords]);
  const { data: students = [] } = useQuery({
    queryKey: ['students', 'byIds', studentIds],
    queryFn: () => base44.entities.Student.filter({ id: { $in: studentIds } }),
    enabled: studentIds.length > 0,
  });

  const studentMap = useMemo(() => Object.fromEntries(students.map(s => [s.id, s])), [students]);
  const classMap = useMemo(() => Object.fromEntries(classes.map(c => [c.id, c])), [classes]);
  const getStudentName = (id) => studentMap[id]?.full_name || id;
  const getClassName = (id) => formatClassName(classMap[id]) || id;

  const handleSave = async () => {
    try {
      await base44.entities.Attendance.update(editRecord.id, { status: editRecord.status });
      queryClient.invalidateQueries({ queryKey: ['attendance'] });
      toast.success('Attendance updated');
      setEditRecord(null);
    } catch (err) {
      toast.error(err?.message || 'Failed to update attendance');
    }
  };

  return (
    <div className="space-y-4 sm:space-y-6">
      <PageHeader title="Attendance Records" subtitle={`${attendance.length} records`} />

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:flex gap-3">
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Date</Label>
          <Input type="date" value={filterDate} onChange={e => { setFilterDate(e.target.value); setPage(1); }} className="w-full lg:w-44 h-11 rounded-xl" />
        </div>
        <div className="space-y-1">
          <Label className="text-xs text-muted-foreground">Class</Label>
          <Select value={filterClass || 'all'} onValueChange={v => { setFilterClass(v === 'all' ? '' : v); setPage(1); }}>
            <SelectTrigger className="w-full lg:w-52 h-11 rounded-xl"><SelectValue placeholder="All Classes" /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All Classes</SelectItem>
              {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {isLoading ? (
        <div className="space-y-2">
          {[...Array(5)].map((_, i) => (
            <div key={i} className="h-16 rounded-2xl border border-border bg-card animate-pulse" />
          ))}
        </div>
      ) : attendance.length === 0 ? (
        <div className="bg-card rounded-2xl border border-border p-12 text-center">
          <CalendarDays className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No attendance records for this date</p>
        </div>
      ) : (
        <>
          <div className="md:hidden space-y-2">
            {pageRecords.map(r => (
              <AppListCard
                key={r.id}
                title={getStudentName(r.student_id)}
                subtitle={`${getClassName(r.class_id)} · ${r.date}`}
                statusText={r.status === 'present' ? 'Present' : 'Absent'}
                statusTone={r.status === 'present' ? 'success' : 'error'}
                actions={
                  <Button size="icon" variant="ghost" aria-label={`Edit attendance for ${getStudentName(r.student_id)}`} onClick={() => setEditRecord({ ...r })}>
                    <Pencil className="w-4 h-4" />
                  </Button>
                }
              />
            ))}
            <div className="pt-2">
              <Paginator total={attendance.length} page={page} perPage={PER_PAGE} onPage={setPage} />
            </div>
          </div>

          <div className="hidden md:block bg-card rounded-2xl border border-border overflow-hidden">
            <div className="overflow-x-auto">
              <Table responsive>
                <TableHeader>
                  <TableRow>
                    <TableHead>Student</TableHead>
                    <TableHead>Class</TableHead>
                    <TableHead>Date</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Edit</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {pageRecords.map(r => (
                    <TableRow key={r.id}>
                      <TableCell data-label="Student">{getStudentName(r.student_id)}</TableCell>
                      <TableCell data-label="Class">{getClassName(r.class_id)}</TableCell>
                      <TableCell data-label="Date">{r.date}</TableCell>
                      <TableCell data-label="Status">
                        <Badge variant={r.status === 'present' ? 'default' : 'destructive'} className="capitalize">{r.status}</Badge>
                      </TableCell>
                      <TableCell data-label="Edit" className="text-right">
                        <Button size="icon" variant="ghost" onClick={() => setEditRecord({ ...r })}>
                          <Pencil className="w-4 h-4" />
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="p-4">
                <Paginator total={attendance.length} page={page} perPage={PER_PAGE} onPage={setPage} />
              </div>
            </div>
          </div>
        </>
      )}

      <Dialog open={!!editRecord} onOpenChange={() => setEditRecord(null)}>
        <DialogContent>
          <DialogHeader><DialogTitle>Edit Attendance</DialogTitle></DialogHeader>
          {editRecord && (
            <div className="space-y-4">
              <p className="text-sm text-muted-foreground">Student: <span className="font-medium text-foreground">{getStudentName(editRecord.student_id)}</span></p>
              <p className="text-sm text-muted-foreground">Date: <span className="font-medium text-foreground">{editRecord.date}</span></p>
              <Select value={editRecord.status} onValueChange={v => setEditRecord(p => ({ ...p, status: v }))}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="present">Present</SelectItem>
                  <SelectItem value="absent">Absent</SelectItem>
                </SelectContent>
              </Select>
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setEditRecord(null)}>Cancel</Button>
                <Button onClick={handleSave}>Save</Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}