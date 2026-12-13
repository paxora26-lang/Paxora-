import React, { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent } from '@/components/ui/card';
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel,
  AlertDialogContent, AlertDialogDescription, AlertDialogFooter,
  AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { ArrowRight, GraduationCap, Loader2, CheckCircle2 } from 'lucide-react';
import { toast } from 'sonner';
import { useBranches } from '@/hooks/useBranches';
import BranchSelector from '@/components/branches/BranchSelector';
import { formatClassName } from '@/lib/classUtils';
import { useSessions } from '@/hooks/useSessions';
import { useSchoolAuth } from '@/lib/schoolAuth';
import { isTerminalClass, graduateStudents } from '@/lib/studentLifecycle';
import PageHeader from '@/components/shared/PageHeader';
import { apiFetch } from '@/lib/apiClient';
import { filterAll } from '@/lib/entityPagination';

export default function StudentPromotions() {
  const queryClient = useQueryClient();
  const { hasBranches } = useBranches();
  const { activeSessionName } = useSessions();
  const { currentUser } = useSchoolAuth();
  const [filterBranchId, setFilterBranchId] = useState('');
  const [selectedClassId, setSelectedClassId] = useState('');
  const [targetClassId, setTargetClassId] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [promoting, setPromoting] = useState(false);
  const [graduating, setGraduating] = useState(false);
  const [done, setDone] = useState(null);
  const [confirmMode, setConfirmMode] = useState(null); // 'promote' | 'graduate' | null

  const { data: classes = [] } = useQuery({ queryKey: ['classes', currentUser?.school_id || 'none'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 30000 });
  const { data: classStudents = [] } = useQuery({
    queryKey: ['promotion-class-students', currentUser?.school_id || 'none', selectedClassId],
    queryFn: async () => {
      const list = await filterAll(base44.entities.Student, { class_id: selectedClassId }, 'full_name');
      return list.filter((s) => (s.enrollment_status || 'active') === 'active');
    },
    enabled: !!selectedClassId,
    staleTime: 0,
  });

  // Filter classes by branch for multi-branch schools
  const branchFilteredClasses = hasBranches && filterBranchId
    ? classes.filter(c => c.branch_id === filterBranchId)
    : classes;

  const selectedClass = classes.find(c => c.id === selectedClassId);
  const nextClass = classes.find(c => c.id === targetClassId) || null;
  const isTerminal = isTerminalClass(selectedClass);

  const toggleAll = () => {
    if (selected.size === classStudents.length) setSelected(new Set());
    else setSelected(new Set(classStudents.map(s => s.id)));
  };

  const toggleOne = (id) => {
    setSelected(prev => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  };

  const handleClassChange = (v) => {
    setSelectedClassId(v);
    setTargetClassId('');
    setSelected(new Set());
    setDone(null);
  };

  const handleBranchChange = (v) => {
    setFilterBranchId(v);
    setSelectedClassId('');
    setTargetClassId('');
    setSelected(new Set());
    setDone(null);
  };

  const requestPromote = () => {
    if (!nextClass) { toast.error('Please select a class to promote to'); return; }
    if (selected.size === 0) { toast.error('Select at least one student'); return; }
    setConfirmMode('promote');
  };

  const handlePromote = async () => {
    if (!nextClass || selected.size === 0) return;

    setPromoting(true);
    const toPromote = classStudents.filter(s => selected.has(s.id));
    try {
      await Promise.all(toPromote.map(s =>
        apiFetch(`/api/admin/students/${encodeURIComponent(s.id)}`, {
          method: 'PATCH',
          body: JSON.stringify({
            class_id: nextClass.id,
            section: nextClass.section,
          }),
        })
      ));
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['students-paginated'] });
      const promotedToName = formatClassName(nextClass);
      setDone({ names: toPromote.map(s => s.full_name), toClass: promotedToName });
      setSelected(new Set());
      setConfirmMode(null);
      toast.success(`${toPromote.length} student(s) promoted to ${promotedToName}`);
    } catch (err) {
      toast.error(err?.message || 'Could not promote students');
    } finally {
      setPromoting(false);
    }
  };

  const requestGraduate = () => {
    if (selected.size === 0) { toast.error('Select at least one student'); return; }
    setConfirmMode('graduate');
  };

  // Graduate SS3 students — soft status change, history preserved.
  const handleGraduate = async () => {
    if (selected.size === 0) return;

    setGraduating(true);
    const toGraduate = classStudents.filter(s => selected.has(s.id));
    try {
      await graduateStudents(toGraduate, activeSessionName, currentUser, currentUser?.school_identifier);
      queryClient.invalidateQueries({ queryKey: ['students'] });
      queryClient.invalidateQueries({ queryKey: ['students-all'] });
      queryClient.invalidateQueries({ queryKey: ['students-paginated'] });
      setDone({ names: toGraduate.map(s => s.full_name), toClass: 'Graduated' });
      setSelected(new Set());
      setConfirmMode(null);
      toast.success(`${toGraduate.length} student(s) marked as Graduated`);
    } catch (e) {
      toast.error('Could not graduate students');
    } finally {
      setGraduating(false);
    }
  };

  // Group classes by section
  const grouped = useMemo(() => {
    const g = { 'Primary': [], 'Junior Secondary': [], 'Senior Secondary': [] };
    classes.forEach(c => { if (g[c.section]) g[c.section].push(c); });
    return g;
  }, [classes]);

  return (
    <div className="space-y-6">
      <PageHeader title="Student Promotions" subtitle="Select a class, then choose exactly which class to promote its students to" />

      {/* Class Selection */}
      <Card>
        <CardContent className="p-5 space-y-4">
          {hasBranches && (
            <div className="space-y-2 max-w-xs">
              <Label>Branch</Label>
              <BranchSelector value={filterBranchId} onChange={handleBranchChange} />
            </div>
          )}
          <div className="space-y-2">
            <Label>Current Class</Label>
            <Select value={selectedClassId} onValueChange={handleClassChange} disabled={hasBranches && !filterBranchId}>
              <SelectTrigger className="w-full sm:w-72"><SelectValue placeholder={hasBranches && !filterBranchId ? '— Select a branch first —' : 'Select a class'} /></SelectTrigger>
              <SelectContent>
                {Object.entries(grouped).map(([section, clsList]) => {
                  const sectionClasses = clsList.filter(c => !hasBranches || !filterBranchId || c.branch_id === filterBranchId);
                  return sectionClasses.length > 0 ? (
                    <React.Fragment key={section}>
                      <div className="px-2 py-1 text-xs font-bold text-muted-foreground uppercase tracking-wide">{section}</div>
                      {sectionClasses.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
                    </React.Fragment>
                  ) : null;
                })}
              </SelectContent>
            </Select>
          </div>

          {selectedClass && (
            isTerminal ? (
              <div className="space-y-2">
                <div className="flex items-start gap-2 p-3 bg-amber-50 border border-amber-200 rounded-lg">
                  <GraduationCap className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
                  <p className="text-sm text-amber-800">
                    <strong>{formatClassName(selectedClass)}</strong> is the final senior secondary class.
                    Students who complete it should be marked as Graduated — SS4 is not created.
                    Their academic history (scores, results, report cards) is preserved.
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <Label>Promote To (select any class)</Label>
                <div className="flex items-center gap-3 flex-wrap">
                  <Badge className="bg-primary/10 text-primary border-0">{formatClassName(selectedClass)}</Badge>
                  <ArrowRight className="w-4 h-4 text-muted-foreground" />
                  <Select value={targetClassId} onValueChange={setTargetClassId}>
                    <SelectTrigger className="w-56">
                      <SelectValue placeholder="Select target class" />
                    </SelectTrigger>
                    <SelectContent>
                      {branchFilteredClasses.filter(c => c.id !== selectedClassId).map(c => (
                      <SelectItem key={c.id} value={c.id}>{formatClassName(c)} ({c.section})</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {nextClass && <Badge className="bg-emerald-100 text-emerald-700 border-0">{formatClassName(nextClass)}</Badge>}
                </div>
              </div>
            )
          )}
        </CardContent>
      </Card>

      {/* Results of last promotion */}
      {done && (
        <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-4">
          <div className="flex items-center gap-2 mb-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
            <p className="font-semibold text-emerald-700 text-sm">{done.names.length} student(s) promoted to {done.toClass}</p>
          </div>
          <p className="text-xs text-emerald-600">{done.names.join(', ')}</p>
        </div>
      )}

      {/* Student list */}
      {selectedClassId && (
        <div className="bg-card rounded-2xl border border-border overflow-hidden">
          {classStudents.length === 0 ? (
            <div className="p-12 text-center">
              <GraduationCap className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
              <p className="text-muted-foreground">No students in {formatClassName(selectedClass)}</p>
            </div>
          ) : (
            <>
              {/* Header row with select all */}
              <div className="flex items-center justify-between px-4 py-3 bg-muted/30 border-b border-border">
                <label className="flex items-center gap-2 cursor-pointer text-sm font-medium">
                  <input
                    type="checkbox"
                    checked={selected.size === classStudents.length && classStudents.length > 0}
                    onChange={toggleAll}
                    className="w-4 h-4 rounded"
                  />
                  Select All ({classStudents.length} students)
                </label>
                <span className="text-xs text-muted-foreground tabular-nums">{selected.size} selected</span>
              </div>

              <div className="divide-y divide-border max-h-96 overflow-y-auto">
                {classStudents.map(s => (
                  <label key={s.id} className="flex items-center gap-3 px-4 py-3.5 hover:bg-muted/30 cursor-pointer transition-colors">
                    <input
                      type="checkbox"
                      checked={selected.has(s.id)}
                      onChange={() => toggleOne(s.id)}
                      className="w-4 h-4 rounded"
                    />
                    <div className="w-9 h-9 rounded-full bg-primary/10 text-primary flex items-center justify-center text-sm font-semibold shrink-0">
                      {s.full_name?.[0]?.toUpperCase()}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-sm text-foreground truncate">{s.full_name}</p>
                      <p className="text-xs text-muted-foreground">{s.admission_number}</p>
                    </div>
                  </label>
                ))}
              </div>

              <div className="p-4 bg-muted/20 border-t border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-sm text-muted-foreground tabular-nums">{selected.size} of {classStudents.length} selected</p>
                {isTerminal ? (
                  <Button onClick={requestGraduate} disabled={graduating || selected.size === 0} className="w-full sm:w-auto rounded-full h-11">
                    {graduating
                      ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Graduating...</>
                      : <><GraduationCap className="w-4 h-4 mr-2" />Mark {selected.size || ''} as Graduated</>}
                  </Button>
                ) : (
                  <Button onClick={requestPromote} disabled={promoting || selected.size === 0 || !nextClass} className="w-full sm:w-auto rounded-full h-11">
                    {promoting
                      ? <><Loader2 className="w-4 h-4 mr-2 animate-spin" />Promoting...</>
                      : <><ArrowRight className="w-4 h-4 mr-2" />{nextClass ? `Promote to ${formatClassName(nextClass)}` : 'Promote'}</>}
                  </Button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      <AlertDialog open={!!confirmMode} onOpenChange={(open) => !open && setConfirmMode(null)}>
        <AlertDialogContent className="max-w-sm">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmMode === 'graduate' ? 'Graduate students?' : 'Promote students?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmMode === 'graduate'
                ? `${selected.size} SS3 student(s) will be marked as Graduated. Their academic history will be preserved and they will be removed from the active student list.`
                : `Promote ${selected.size} student(s) from ${formatClassName(selectedClass)} → ${formatClassName(nextClass)}?`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={promoting || graduating}>Cancel</AlertDialogCancel>
            <AlertDialogAction
              onClick={confirmMode === 'graduate' ? handleGraduate : handlePromote}
              disabled={promoting || graduating}
            >
              {confirmMode === 'graduate'
                ? (graduating ? 'Graduating...' : 'Confirm Graduation')
                : (promoting ? 'Promoting...' : 'Confirm Promotion')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}