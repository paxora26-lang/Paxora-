import React, { useState, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
  PieChart, Pie, Cell
} from 'recharts';
import { TrendingUp, Users, AlertTriangle, Award, BarChart2, CalendarDays } from 'lucide-react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { DEFAULT_GRADING_SCALE, getGrade } from '@/lib/gradeEngine';
import SessionSelect from '@/components/shared/SessionSelect';
import { useSessions } from '@/hooks/useSessions';
import { formatClassName } from '@/lib/classUtils';
import PageHeader from '@/components/shared/PageHeader';

const COLORS = ['hsl(var(--chart-1))', 'hsl(var(--chart-2))', 'hsl(var(--chart-3))', 'hsl(var(--chart-4))', 'hsl(var(--chart-5))', 'hsl(var(--primary))', 'hsl(var(--secondary))'];

export default function AdminAnalytics() {
  const { activeSessionName } = useSessions();
  const [selectedTerm, setSelectedTerm] = useState('First Term');
  const [selectedSession, setSelectedSession] = useState('');
  const [selectedClass, setSelectedClass] = useState('all');

  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list() });
  const { data: students = [] } = useQuery({ queryKey: ['students'], queryFn: () => base44.entities.Student.list() });
  const { data: scores = [] } = useQuery({
    queryKey: ['scores', 'byFilter', selectedSession, selectedTerm, selectedClass],
    queryFn: () => base44.entities.Score.filter({
      session: selectedSession,
      term: selectedTerm,
      ...(selectedClass !== 'all' && { class_id: selectedClass }),
    }),
    enabled: !!selectedSession,
  });
  const { data: attendance = [] } = useQuery({ queryKey: ['attendance'], queryFn: () => base44.entities.Attendance.list() });
  const { data: subjects = [] } = useQuery({ queryKey: ['subjects'], queryFn: () => base44.entities.Subject.list() });
  const { data: settings = null } = useQuery({ queryKey: ['school-settings'], queryFn: async () => { const r = await base44.entities.SchoolSettings.list(); return r[0] || null; } });

  const scale = settings?.grading_scale?.length > 0 ? settings.grading_scale : DEFAULT_GRADING_SCALE;

  // Filter scores for selected term/session
  const filteredScores = useMemo(() =>
    scores.filter(s => s.term === selectedTerm && s.session === selectedSession &&
      (selectedClass === 'all' || s.class_id === selectedClass)),
    [scores, selectedTerm, selectedSession, selectedClass]);

  // ── 1. Class average performance bar chart ──
  const classPerformance = useMemo(() => {
    return classes.map(cls => {
      const classScores = filteredScores.filter(s => s.class_id === cls.id);
      if (!classScores.length) return { name: formatClassName(cls), average: 0, students: 0 };
      const avg = Math.round(classScores.reduce((sum, s) => sum + (s.total || 0), 0) / classScores.length);
      const uniqueStudents = new Set(classScores.map(s => s.student_id)).size;
      return { name: formatClassName(cls), average: avg, students: uniqueStudents };
    }).filter(c => c.students > 0);
  }, [classes, filteredScores]);

  // ── 2. Grade distribution pie chart ──
  const gradeDistribution = useMemo(() => {
    const counts = {};
    filteredScores.forEach(s => {
      const { grade } = getGrade(s.total || 0, scale);
      counts[grade] = (counts[grade] || 0) + 1;
    });
    return Object.entries(counts)
      .map(([grade, count]) => ({ name: `Grade ${grade}`, value: count, grade }))
      .sort((a, b) => a.grade.localeCompare(b.grade));
  }, [filteredScores, scale]);

  // ── 3. Subject average bar chart ──
  const subjectPerformance = useMemo(() => {
    const subjectMap = {};
    filteredScores.forEach(s => {
      const subj = subjects.find(sub => sub.id === s.subject_id);
      if (!subj) return;
      if (!subjectMap[subj.name]) subjectMap[subj.name] = { total: 0, count: 0 };
      subjectMap[subj.name].total += s.total || 0;
      subjectMap[subj.name].count += 1;
    });
    return Object.entries(subjectMap)
      .map(([name, d]) => ({ name: name.length > 10 ? name.slice(0, 10) + '…' : name, fullName: name, average: Math.round(d.total / d.count) }))
      .sort((a, b) => b.average - a.average);
  }, [filteredScores, subjects]);

  // ── 4. Attendance by class ──
  const attendanceByClass = useMemo(() => {
    return classes.map(cls => {
      const classStudents = students.filter(s => s.class_id === cls.id).map(s => s.id);
      const classAttendance = attendance.filter(a => classStudents.includes(a.student_id));
      if (!classAttendance.length) return null;
      const present = classAttendance.filter(a => a.status === 'present').length;
      const rate = Math.round((present / classAttendance.length) * 100);
      return { name: formatClassName(cls), rate, total: classAttendance.length };
    }).filter(Boolean);
  }, [classes, students, attendance]);

  // ── 5. Struggling students (below 50%) ──
  const strugglingStudents = useMemo(() => {
    const studentMap = {};
    filteredScores.forEach(s => {
      if (!studentMap[s.student_id]) studentMap[s.student_id] = { total: 0, count: 0, class_id: s.class_id };
      studentMap[s.student_id].total += s.total || 0;
      studentMap[s.student_id].count += 1;
    });
    return Object.entries(studentMap)
      .map(([sid, d]) => {
        const student = students.find(s => s.id === sid);
        const cls = classes.find(c => c.id === d.class_id);
        const avg = Math.round(d.total / d.count);
        return { student, cls, avg };
      })
      .filter(r => r.avg < 50 && r.student)
      .sort((a, b) => a.avg - b.avg)
      .slice(0, 10);
  }, [filteredScores, students, classes]);

  // ── 6. Top performers ──
  const topPerformers = useMemo(() => {
    const studentMap = {};
    filteredScores.forEach(s => {
      if (!studentMap[s.student_id]) studentMap[s.student_id] = { total: 0, count: 0, class_id: s.class_id };
      studentMap[s.student_id].total += s.total || 0;
      studentMap[s.student_id].count += 1;
    });
    return Object.entries(studentMap)
      .map(([sid, d]) => {
        const student = students.find(s => s.id === sid);
        const cls = classes.find(c => c.id === d.class_id);
        const avg = Math.round(d.total / d.count);
        return { student, cls, avg };
      })
      .filter(r => r.avg >= 70 && r.student)
      .sort((a, b) => b.avg - a.avg)
      .slice(0, 10);
  }, [filteredScores, students, classes]);

  const totalRecorded = filteredScores.length;
  const overallAvg = totalRecorded > 0
    ? Math.round(filteredScores.reduce((s, r) => s + (r.total || 0), 0) / totalRecorded)
    : 0;
  const attendanceRate = attendance.length > 0
    ? Math.round((attendance.filter(a => a.status === 'present').length / attendance.length) * 100)
    : 0;

  return (
    <div className="space-y-6">
      <PageHeader title="Analytics" subtitle="Performance trends, attendance & score insights"
        actions={
          <div className="flex gap-2 flex-wrap">
            <SessionSelect value={selectedSession || activeSessionName} onValueChange={setSelectedSession} className="w-32 text-sm" />
            <Select value={selectedTerm} onValueChange={setSelectedTerm}>
              <SelectTrigger className="w-36 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                {['First Term', 'Second Term', 'Third Term'].map(t => <SelectItem key={t} value={t}>{t}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={selectedClass} onValueChange={setSelectedClass}>
              <SelectTrigger className="w-36 text-sm"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All Classes</SelectItem>
                {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        }
      />

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KPICard icon={Users} label="Total Students" value={students.length} color="bg-primary" />
        <KPICard icon={BarChart2} label="Overall Average" value={`${overallAvg}%`} color="bg-emerald-600" />
        <KPICard icon={CalendarDays} label="Attendance Rate" value={`${attendanceRate}%`} color="bg-amber-500" />
        <KPICard icon={AlertTriangle} label="Struggling Students" value={strugglingStudents.length} color="bg-red-500" />
      </div>

      {/* Row 1: Class Performance + Grade Distribution */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Class Average Performance" icon={BarChart2}>
          {classPerformance.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={classPerformance} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => [`${v}%`, 'Average']} />
                <Bar dataKey="average" radius={[4, 4, 0, 0]}>
                  {classPerformance.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Grade Distribution" icon={Award}>
          {gradeDistribution.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <PieChart>
                <Pie data={gradeDistribution} cx="50%" cy="50%" outerRadius={85} dataKey="value" label={({ name, percent }) => `${name} (${Math.round(percent * 100)}%)`} labelLine={false}>
                  {gradeDistribution.map((_, i) => <Cell key={i} fill={COLORS[i % COLORS.length]} />)}
                </Pie>
                <Tooltip formatter={(v, n) => [v, n]} />
              </PieChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Row 2: Subject Performance + Attendance by Class */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <ChartCard title="Subject Average Scores" icon={TrendingUp}>
          {subjectPerformance.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={subjectPerformance} layout="vertical" margin={{ top: 5, right: 20, left: 10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 11 }} />
                <YAxis type="category" dataKey="name" tick={{ fontSize: 11 }} width={70} />
                <Tooltip formatter={(v, n, p) => [`${v}%`, p.payload.fullName || n]} />
                <Bar dataKey="average" fill="#1e3a5f" radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>

        <ChartCard title="Attendance Rate by Class" icon={CalendarDays}>
          {attendanceByClass.length === 0 ? <Empty /> : (
            <ResponsiveContainer width="100%" height={240}>
              <BarChart data={attendanceByClass} margin={{ top: 5, right: 10, left: -10, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} />
                <Tooltip formatter={(v) => [`${v}%`, 'Attendance Rate']} />
                <Bar dataKey="rate" radius={[4, 4, 0, 0]}>
                  {attendanceByClass.map((entry, i) => (
                    <Cell key={i} fill={entry.rate >= 75 ? '#10b981' : entry.rate >= 50 ? '#f59e0b' : '#ef4444'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          )}
        </ChartCard>
      </div>

      {/* Row 3: Struggling + Top Performers */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-card rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-4">
            <AlertTriangle className="w-4 h-4 text-red-500" />
            <h3 className="font-semibold text-sm">Struggling Students (below 50%)</h3>
          </div>
          {strugglingStudents.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No struggling students found — great!</p>
          ) : (
            <div className="space-y-2">
              {strugglingStudents.map(({ student, cls, avg }, i) => (
                <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-red-50 border border-red-100">
                  <div>
                    <p className="text-sm font-medium">{student.full_name}</p>
                    <p className="text-xs text-muted-foreground">{formatClassName(cls) || '—'} · {student.admission_number}</p>
                  </div>
                  <Badge variant="destructive">{avg}%</Badge>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="bg-card rounded-xl border border-border p-5">
          <div className="flex items-center gap-2 mb-4">
            <Award className="w-4 h-4 text-amber-500" />
            <h3 className="font-semibold text-sm">Top Performers (70% and above)</h3>
          </div>
          {topPerformers.length === 0 ? (
            <p className="text-sm text-muted-foreground text-center py-6">No scores recorded yet for this filter.</p>
          ) : (
            <div className="space-y-2">
              {topPerformers.map(({ student, cls, avg }, i) => (
                <div key={i} className="flex items-center justify-between p-2 rounded-lg bg-emerald-50 border border-emerald-100">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-muted-foreground w-4">{i + 1}.</span>
                    <div>
                      <p className="text-sm font-medium">{student.full_name}</p>
                      <p className="text-xs text-muted-foreground">{formatClassName(cls) || '—'} · {student.admission_number}</p>
                    </div>
                  </div>
                  <Badge className="bg-emerald-600 text-white">{avg}%</Badge>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function KPICard({ icon: Icon, label, value, color }) {
  return (
    <div className="bg-card rounded-xl border border-border p-4 flex items-center gap-3">
      <div className={`w-10 h-10 rounded-xl ${color} flex items-center justify-center flex-shrink-0`}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        <p className="text-xs text-muted-foreground">{label}</p>
        <p className="text-xl font-bold text-foreground">{value}</p>
      </div>
    </div>
  );
}

function ChartCard({ title, icon: Icon, children }) {
  return (
    <div className="bg-card rounded-xl border border-border p-5">
      <div className="flex items-center gap-2 mb-4">
        <Icon className="w-4 h-4 text-primary" />
        <h3 className="font-semibold text-sm text-foreground">{title}</h3>
      </div>
      {children}
    </div>
  );
}

function Empty() {
  return <p className="text-sm text-muted-foreground text-center py-10">No data available for this filter.</p>;
}