import React, { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Plus, ChevronLeft, ChevronRight, Bell, Trash2, X } from 'lucide-react';
import { format, startOfMonth, endOfMonth, eachDayOfInterval, getDay, addMonths, subMonths, isSameDay, parseISO, addDays, isValid } from 'date-fns';
import { toast } from 'sonner';
import PageHeader from '@/components/shared/PageHeader';
import { apiFetch } from '@/lib/apiClient';

function parseSafeDate(val) {
  if (!val) return null;
  const parsed = parseISO(String(val));
  return isValid(parsed) ? parsed : null;
}

const DUTY_COLORS = {
  'Gate Duty': 'bg-primary/10 text-primary border-primary/20',
  'Morning Assembly': 'bg-amber-500/10 text-amber-600 border-amber-500/20',
  'Lunch Supervision': 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20',
  'Library Duty': 'bg-violet-500/10 text-violet-600 border-violet-500/20',
  'Exam Invigilation': 'bg-destructive/10 text-destructive border-destructive/20',
  'General Supervision': 'bg-muted text-muted-foreground border-border',
};

const DUTY_TYPES = Object.keys(DUTY_COLORS);

export default function DutyRoster() {
  const queryClient = useQueryClient();
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [filterDept, setFilterDept] = useState('all');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ staff_id: '', duty_type: '', notes: '' });

  const { data: rosters = [] } = useQuery({
    queryKey: ['duty-roster'],
    queryFn: () => base44.entities.DutyRoster.list(),
    staleTime: 60000,
  });

  const { data: staff = [] } = useQuery({
    queryKey: ['staff'],
    queryFn: () => base44.entities.StaffMember.list('-created_date', 500),
    staleTime: 300000,
  });

  const { data: departments = [] } = useQuery({
    queryKey: ['departments'],
    queryFn: () => base44.entities.Department.list(),
    staleTime: 300000,
  });

  const createMutation = useMutation({
    mutationFn: /** @param {Record<string, any>} data */ (data) => base44.entities.DutyRoster.create(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['duty-roster'] });
      setShowForm(false);
      setForm({ staff_id: '', duty_type: '', notes: '' });
      toast.success('Duty assigned successfully');
    },
    onError: (err) => toast.error(err?.message || 'Failed to assign duty'),
  });

  const deleteMutation = useMutation({
    mutationFn: /** @param {string} id */ (id) => base44.entities.DutyRoster.delete(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['duty-roster'] });
      toast.success('Duty removed');
    },
    onError: (err) => toast.error(err?.message || 'Failed to remove duty'),
  });

  const notifyMutation = useMutation({
    mutationFn: /** @param {Record<string, any>} roster */ async (roster) => {
      const staffMember = staff.find(s => s.id === roster.staff_id);

      const parsedDate = parseSafeDate(roster.duty_date);
      const dayShort = parsedDate ? format(parsedDate, 'EEEE, MMM d yyyy') : (roster.duty_date || 'Upcoming Date');
      const dayLong = parsedDate ? format(parsedDate, 'EEEE, MMMM d, yyyy') : (roster.duty_date || 'Upcoming Date');

      const subject = `Duty Reminder: ${roster.duty_type} on ${dayShort}`;
      const staffName = staffMember?.full_name || roster.staff_name || 'Staff';
      const body = `Dear ${staffName},\n\nThis is a reminder that you have been assigned to duty:\n\nDuty Type: ${roster.duty_type}\nDate: ${dayLong}\n${roster.notes ? `\nNotes: ${roster.notes}` : ''}\n\nPlease ensure you are available on this day.\n\nRegards,\nSchool Administration`;

      let emailSent = false;
      let portalNotified = false;

      if (staffMember) {
        const emailAddr = (staffMember.gmail || staffMember.email || '').trim();
        if (emailAddr && emailAddr.includes('@')) {
          try {
            await apiFetch('/api/email/send', {
              method: 'POST',
              body: JSON.stringify({
                to: emailAddr,
                subject,
                body,
                studentName: staffName,
                recipientRole: 'staff',
                notificationType: 'general_message',
              }),
            });
            emailSent = true;
          } catch {
            // Email unconfigured or failed — fall back to portal notification
          }
        }

        // Portal notification fallback when email is unavailable
        if (!emailSent && staffMember.user_id) {
          try {
            await base44.entities.StaffNotification.create({
              staff_user_id: staffMember.user_id,
              title: subject,
              body,
              type: 'general',
              is_read: false,
            });
            portalNotified = true;
          } catch {
            // Portal notification also failed — non-fatal
          }
        }
      }

      // Mark roster as notified regardless of delivery method
      await base44.entities.DutyRoster.update(roster.id, { notified: true });
      return { emailSent, portalNotified, skipped: !staffMember };
    },
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['duty-roster'] });
      if (result?.emailSent) {
        toast.success('Email notification sent to staff member');
      } else if (result?.portalNotified) {
        toast.success('Portal notification sent (email unavailable)');
      } else if (result?.skipped) {
        toast.success('Duty marked as notified (staff record not found)');
      } else {
        toast.success('Duty marked as notified');
      }
    },
    onError: () => toast.error('Failed to send notification'),
  });

  const notifyUpcoming = async () => {
    const today = new Date();
    const threeDaysLater = addDays(today, 3);
    const upcoming = rosters.filter(r => {
      const d = parseSafeDate(r.duty_date);
      return d && d >= today && d <= threeDaysLater && !r.notified;
    });
    if (upcoming.length === 0) { toast.info('No upcoming unnotified duties in the next 3 days'); return; }
    let successCount = 0;
    let failCount = 0;
    for (const r of upcoming) {
      try {
        await notifyMutation.mutateAsync(r);
        successCount++;
      } catch {
        failCount++;
      }
    }
    if (failCount === 0) {
      toast.success(`Notified ${successCount} staff member(s)`);
    } else {
      toast.warning(`Notified ${successCount}, ${failCount} failed`);
    }
  };

  // Calendar logic
  const monthStart = startOfMonth(currentMonth);
  const monthEnd = endOfMonth(currentMonth);
  const days = eachDayOfInterval({ start: monthStart, end: monthEnd });
  const startPad = getDay(monthStart); // 0=Sun

  const filteredRosters = rosters.filter(r =>
    filterDept === 'all' || r.department_id === filterDept
  );

  const getDayRosters = (day) =>
    filteredRosters.filter(r => {
      const d = parseSafeDate(r.duty_date);
      return d ? isSameDay(d, day) : false;
    });

  const selectedDayRosters = selectedDate ? getDayRosters(selectedDate) : [];

  const handleAssign = () => {
    if (!form.staff_id || !form.duty_type || !selectedDate) return;
    const staffMember = staff.find(s => s.id === form.staff_id);
    createMutation.mutate({
      staff_id: form.staff_id,
      staff_name: staffMember?.full_name || '',
      department_id: staffMember?.department_id || '',
      duty_date: format(selectedDate, 'yyyy-MM-dd'),
      duty_type: form.duty_type,
      notes: form.notes,
      notified: false,
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader title="Staff Duty Roster" subtitle="Assign and manage daily staff duties"
        actions={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={notifyUpcoming}>
              <Bell className="w-4 h-4 mr-1" /> Notify Upcoming
            </Button>
          </div>
        }
      />

      {/* Filter */}
      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground font-medium">Filter by Department:</span>
        <Select value={filterDept} onValueChange={setFilterDept}>
          <SelectTrigger className="w-48">
            <SelectValue placeholder="All Departments" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Departments</SelectItem>
            {departments.map(d => (
              <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Calendar */}
        <div className="lg:col-span-2 bg-card rounded-2xl border border-border p-3.5 sm:p-5">
          {/* Month nav */}
          <div className="flex items-center justify-between mb-4">
            <Button variant="ghost" size="icon" aria-label="Previous month" onClick={() => setCurrentMonth(m => subMonths(m, 1))}>
              <ChevronLeft className="w-4 h-4" />
            </Button>
            <h2 className="font-semibold text-foreground">{format(currentMonth, 'MMMM yyyy')}</h2>
            <Button variant="ghost" size="icon" aria-label="Next month" onClick={() => setCurrentMonth(m => addMonths(m, 1))}>
              <ChevronRight className="w-4 h-4" />
            </Button>
          </div>

          {/* Day headers */}
          <div className="grid grid-cols-7 gap-1 mb-1">
            {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map(d => (
              <div key={d} className="text-center text-[11px] sm:text-xs font-medium text-muted-foreground py-1">{d}</div>
            ))}
          </div>

          {/* Days grid */}
          <div className="grid grid-cols-7 gap-1">
            {Array.from({ length: startPad }).map((_, i) => <div key={`pad-${i}`} />)}
            {days.map(day => {
              const dayRosters = getDayRosters(day);
              const isSelected = selectedDate && isSameDay(day, selectedDate);
              const isToday = isSameDay(day, new Date());
              return (
                <button
                  key={day.toISOString()}
                  type="button"
                  onClick={() => { setSelectedDate(day); setShowForm(false); }}
                  className={`min-h-[48px] sm:min-h-[68px] rounded-xl p-1 sm:p-1.5 text-left border transition-all text-xs flex flex-col justify-between ${
                    isSelected ? 'border-primary bg-accent' :
                    isToday ? 'border-secondary bg-secondary/5' :
                    'border-transparent hover:border-border hover:bg-muted/50'
                  }`}
                >
                  <span className={`font-semibold text-xs tabular-nums block ${isToday ? 'text-secondary' : 'text-foreground'}`}>
                    {format(day, 'd')}
                  </span>
                  {dayRosters.length > 0 && (
                    <>
                      <div className="sm:hidden flex items-center gap-0.5 mt-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-primary" />
                        <span className="text-[10px] font-semibold text-primary tabular-nums">{dayRosters.length}</span>
                      </div>
                      <div className="hidden sm:block space-y-0.5 mt-1">
                        {dayRosters.slice(0, 2).map(r => (
                          <div key={r.id} className={`rounded px-1 py-0.5 text-[10px] truncate border ${DUTY_COLORS[r.duty_type]}`}>
                            {r.staff_name?.split(' ')[0]}
                          </div>
                        ))}
                        {dayRosters.length > 2 && (
                          <div className="text-[10px] text-muted-foreground">+{dayRosters.length - 2} more</div>
                        )}
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Side Panel */}
        <div className="space-y-4">
          {selectedDate ? (
            <div className="bg-card rounded-xl border border-border p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-foreground text-sm">{format(selectedDate, 'EEEE, MMM d')}</h3>
                <Button size="sm" onClick={() => setShowForm(v => !v)}>
                  <Plus className="w-3 h-3 mr-1" /> Assign
                </Button>
              </div>

              {/* Assign form */}
              {showForm && (
                <div className="border border-border rounded-lg p-3 space-y-3 bg-muted/30">
                  <p className="text-xs font-medium text-foreground">Assign Duty</p>
                  <Select value={form.staff_id} onValueChange={v => setForm(f => ({ ...f, staff_id: v }))}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Select Staff" />
                    </SelectTrigger>
                    <SelectContent>
                      {staff.map(s => (
                        <SelectItem key={s.id} value={s.id}>{s.full_name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={form.duty_type} onValueChange={v => setForm(f => ({ ...f, duty_type: v }))}>
                    <SelectTrigger className="h-8 text-xs">
                      <SelectValue placeholder="Duty Type" />
                    </SelectTrigger>
                    <SelectContent>
                      {DUTY_TYPES.map(t => (
                        <SelectItem key={t} value={t}>{t}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <input
                    className="w-full text-xs rounded-md border border-input bg-transparent px-3 py-1.5 placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    placeholder="Notes (optional)"
                    value={form.notes}
                    onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                  />
                  <div className="flex gap-2">
                    <Button size="sm" className="flex-1 h-7 text-xs" onClick={handleAssign} disabled={!form.staff_id || !form.duty_type || createMutation.isPending}>
                      {createMutation.isPending ? 'Saving...' : 'Save'}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setShowForm(false)}>
                      <X className="w-3 h-3" />
                    </Button>
                  </div>
                </div>
              )}

              {/* Duties list */}
              {selectedDayRosters.length === 0 ? (
                <p className="text-xs text-muted-foreground text-center py-4">No duties assigned</p>
              ) : (
                <div className="space-y-2">
                  {selectedDayRosters.map(r => (
                    <div key={r.id} className="rounded-lg border border-border p-3 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-medium text-foreground truncate">{r.staff_name}</p>
                          <Badge className={`text-[10px] mt-1 border ${DUTY_COLORS[r.duty_type]}`} variant="outline">
                            {r.duty_type}
                          </Badge>
                        </div>
                        <div className="flex gap-1 shrink-0">
                          {!r.notified && (
                            <Button size="icon" variant="ghost" className="h-7 w-7" title="Notify" onClick={() => notifyMutation.mutate(r)}>
                              <Bell className="w-3 h-3 text-amber-500" />
                            </Button>
                          )}
                          <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => deleteMutation.mutate(r.id)}>
                            <Trash2 className="w-3 h-3 text-destructive" />
                          </Button>
                        </div>
                      </div>
                      {r.notes && <p className="text-xs text-muted-foreground">{r.notes}</p>}
                      {r.notified && <p className="text-[10px] text-green-600">✓ Notified</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <div className="bg-card rounded-xl border border-border p-5 text-center">
              <p className="text-sm text-muted-foreground">Select a day on the calendar to view or assign duties</p>
            </div>
          )}

          {/* Legend */}
          <div className="bg-card rounded-xl border border-border p-4">
            <p className="text-xs font-semibold text-foreground mb-2">Duty Types</p>
            <div className="space-y-1.5">
              {DUTY_TYPES.map(t => (
                <div key={t} className="flex items-center gap-2">
                  <div className={`w-2.5 h-2.5 rounded-full border ${DUTY_COLORS[t]}`} />
                  <span className="text-xs text-muted-foreground">{t}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}