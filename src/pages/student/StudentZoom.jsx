import React from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Badge } from '@/components/ui/badge';
import { Video, ExternalLink, CalendarDays, Clock } from 'lucide-react';
import { format, parseISO, isAfter, startOfDay, isValid } from 'date-fns';
import PageHeader from '@/components/shared/PageHeader';
import { sanitizeUrl } from '@/lib/htmlUtils';

function parseSafeDate(val) {
  if (!val) return null;
  const d = parseISO(String(val));
  return isValid(d) ? d : null;
}

export default function StudentZoom() {
  const { currentUser } = useSchoolAuth();

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
    staleTime: 300000,
  });
  const myProfile = myProfileArr?.[0] || null;
  const { data: meetLinks = [], isLoading } = useQuery({ queryKey: ['meet-links'], queryFn: () => base44.entities.ZoomLink.list('-scheduled_date', 200), staleTime: 30000 });
  const today = startOfDay(new Date());
  const todayStr = format(today, 'yyyy-MM-dd');

  // A session is visible if it targets this student's class, OR it's an
  // "All Classes" session scoped to this student's branch.
  const myLinks = meetLinks.filter(z => {
    if (!z.is_active) return false;
    if (z.class_id === myProfile?.class_id) return true;
    if (z.class_id === 'all' && (!z.branch_id || z.branch_id === myProfile?.branch_id)) return true;
    return false;
  });

  const upcoming = myLinks.filter(z => {
    const parsed = parseSafeDate(z.scheduled_date);
    return (parsed && isAfter(parsed, today)) || z.scheduled_date === todayStr;
  });
  const past = myLinks.filter(z => {
    const parsed = parseSafeDate(z.scheduled_date);
    return parsed && !isAfter(parsed, today) && z.scheduled_date !== todayStr;
  });

  const MeetCard = ({ z }) => {
    const parsed = parseSafeDate(z.scheduled_date);
    const safeUrl = sanitizeUrl(z.meet_url);
    return (
      <div className="bg-card rounded-xl border border-border p-4 space-y-3">
        <div>
          <p className="font-semibold text-foreground">{z.title}</p>
          <div className="flex flex-wrap gap-1.5 mt-1">
            {z.subject && <Badge variant="outline" className="text-xs">{z.subject}</Badge>}
          </div>
        </div>
        <div className="space-y-1 text-xs text-muted-foreground">
          <div className="flex items-center gap-1.5">
            <CalendarDays className="w-3.5 h-3.5" />
            {parsed ? format(parsed, 'EEEE, MMMM d yyyy') : (z.scheduled_date || '—')}
          </div>
          {z.scheduled_time && (
            <div className="flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5" />
              {z.scheduled_time} · {z.duration_minutes} min
            </div>
          )}
        </div>
        {z.description && <p className="text-xs text-muted-foreground">{z.description}</p>}
        {safeUrl && (
          <a href={safeUrl} target="_blank" rel="noopener noreferrer"
            className="inline-flex items-center gap-2 text-sm text-white bg-primary hover:bg-primary/90 px-3 py-1.5 rounded-lg font-medium transition-colors">
            <ExternalLink className="w-4 h-4" /> Join Google Meet
          </a>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <PageHeader title="Google Meet Sessions" subtitle="Online classes scheduled for your class" />
      </div>

      {isLoading ? (
        <div className="text-center text-muted-foreground py-12">Loading sessions...</div>
      ) : myLinks.length === 0 ? (
        <div className="bg-card rounded-xl border border-border p-12 text-center">
          <Video className="w-10 h-10 text-muted-foreground mx-auto mb-3" />
          <p className="text-muted-foreground">No Google Meet sessions scheduled for your class yet</p>
        </div>
      ) : (
        <>
          {upcoming.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-semibold text-foreground text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                Upcoming Sessions ({upcoming.length})
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {upcoming.map(z => <MeetCard key={z.id} z={z} />)}
              </div>
            </div>
          )}
          {past.length > 0 && (
            <div className="space-y-3">
              <h2 className="font-semibold text-muted-foreground text-sm flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-slate-400 inline-block" />
                Past Sessions
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 opacity-60">
                {past.map(z => <MeetCard key={z.id} z={z} />)}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}