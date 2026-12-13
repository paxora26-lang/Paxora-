import React, { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, LineChart, Line, Cell } from 'recharts';
import { TrendingUp, TrendingDown, Minus, Award, Target, BookOpen, Loader2 } from 'lucide-react';
import PageHeader from '@/components/shared/PageHeader';
import { AppListCard } from '@/components/mobile';

function TrendIcon({ value }) {
  if (value > 0) return <TrendingUp className="w-4 h-4 text-emerald-500" />;
  if (value < 0) return <TrendingDown className="w-4 h-4 text-red-500" />;
  return <Minus className="w-4 h-4 text-muted-foreground" />;
}

export default function StudentProgress() {
  const { currentUser } = useSchoolAuth();

  // Load ONLY the current student (1 record) instead of all students.
  const { data: myProfileArr = [] } = useQuery({
    queryKey: ['student', 'me', currentUser?.id],
    queryFn: () => base44.entities.Student.filter({ user_id: currentUser?.id }, undefined, 1),
    enabled: !!currentUser?.id,
    staleTime: 60000,
  });
  const myProfile = myProfileArr?.[0] || null;

  const { data: exams = [], isLoading } = useQuery({
    queryKey: ['cbt_exams'],
    queryFn: () => base44.entities.CbtExam.list('-created_date', 200),
    staleTime: 30000,
    enabled: !!myProfile,
  });

  const { data: mySubmissions = [] } = useQuery({
    queryKey: ['cbt_my_submissions', myProfile?.id],
    queryFn: () => myProfile ? base44.entities.CbtSubmission.filter({ student_id: myProfile.id, status: 'submitted' }) : [],
    staleTime: 30000,
    enabled: !!myProfile,
  });

  // Build enriched submission data
  const enriched = useMemo(() => {
    return mySubmissions.map(sub => {
      const exam = exams.find(e => e.id === sub.exam_id);
      if (!exam) return null;
      const mcqCount = (exam.questions || []).filter(q => q.type === 'mcq').length;
      const pct = mcqCount > 0 ? Math.round((sub.score / mcqCount) * 100) : null;
      return {
        ...sub,
        examTitle: exam.title,
        subject: exam.subject || 'General',
        term: exam.term,
        session: exam.session,
        type: exam.type,
        mcqCount,
        pct,
        submittedAt: sub.submitted_at ? new Date(sub.submitted_at) : new Date(sub.created_date),
      };
    }).filter(Boolean).filter(s => s.pct !== null).sort((a, b) => a.submittedAt - b.submittedAt);
  }, [mySubmissions, exams]);

  // Chart data: performance over time
  const timelineData = enriched.map((s, i) => ({
    name: s.examTitle.length > 14 ? s.examTitle.slice(0, 14) + '…' : s.examTitle,
    score: s.pct,
    index: i + 1,
  }));

  // Per-subject averages
  const subjectMap = {};
  enriched.forEach(s => {
    if (!subjectMap[s.subject]) subjectMap[s.subject] = [];
    subjectMap[s.subject].push(s.pct);
  });
  const subjectData = Object.entries(subjectMap).map(([subject, scores]) => ({
    subject: subject.length > 12 ? subject.slice(0, 12) + '…' : subject,
    avg: Math.round(scores.reduce((a, b) => a + b, 0) / scores.length),
    count: scores.length,
  })).sort((a, b) => b.avg - a.avg);

  // Stats
  const totalExams = enriched.length;
  const avgScore = totalExams ? Math.round(enriched.reduce((s, e) => s + e.pct, 0) / totalExams) : 0;
  const best = enriched.reduce((b, e) => (!b || e.pct > b.pct ? e : b), null);
  const recent5 = enriched.slice(-5);
  const trend = recent5.length >= 2 ? recent5[recent5.length - 1].pct - recent5[0].pct : 0;

  // Graded buckets
  const buckets = { 'A (70-100)': 0, 'B (60-69)': 0, 'C (50-59)': 0, 'Below 50': 0 };
  enriched.forEach(e => {
    if (e.pct >= 70) buckets['A (70-100)']++;
    else if (e.pct >= 60) buckets['B (60-69)']++;
    else if (e.pct >= 50) buckets['C (50-59)']++;
    else buckets['Below 50']++;
  });

  if (isLoading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (totalExams === 0) {
    return (
      <div className="space-y-4">
        <PageHeader title="My Progress" subtitle="Track your exam performance over time" />
        <div className="p-16 text-center bg-card rounded-xl border border-border">
          <Target className="w-12 h-12 text-muted-foreground mx-auto mb-3 opacity-40" />
          <p className="font-medium text-foreground">No exam results yet</p>
          <p className="text-sm text-muted-foreground mt-1">Complete some CBT exams and your progress will appear here</p>
        </div>
      </div>
    );
  }

  const COLORS = ['#1a3c6e', '#059669', '#d97706', '#dc2626'];

  return (
    <div className="space-y-6 pb-8">
      <PageHeader title="My Progress" subtitle="Your exam performance trends and analytics" />

      {/* Stats row */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-primary/10 flex items-center justify-center shrink-0">
              <BookOpen className="w-5 h-5 text-primary" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Exams Taken</p>
              <p className="text-xl font-bold text-foreground">{totalExams}</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${avgScore >= 70 ? 'bg-emerald-100' : avgScore >= 50 ? 'bg-amber-100' : 'bg-red-100'}`}>
              <Target className={`w-5 h-5 ${avgScore >= 70 ? 'text-emerald-600' : avgScore >= 50 ? 'text-amber-600' : 'text-red-500'}`} />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Overall Avg</p>
              <p className="text-xl font-bold text-foreground">{avgScore}%</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-amber-100 flex items-center justify-center shrink-0">
              <Award className="w-5 h-5 text-amber-600" />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Best Score</p>
              <p className="text-xl font-bold text-foreground">{best?.pct ?? 0}%</p>
            </div>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 flex items-center gap-3">
            <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${trend > 0 ? 'bg-emerald-100' : trend < 0 ? 'bg-red-100' : 'bg-muted'}`}>
              <TrendIcon value={trend} />
            </div>
            <div>
              <p className="text-xs text-muted-foreground">Recent Trend</p>
              <p className={`text-xl font-bold ${trend > 0 ? 'text-emerald-600' : trend < 0 ? 'text-red-500' : 'text-foreground'}`}>
                {trend > 0 ? `+${trend}` : trend}%
              </p>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Score Timeline */}
      {timelineData.length >= 2 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Score Trend Over Time</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={200}>
              <LineChart data={timelineData} margin={{ top: 5, right: 10, left: -20, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
                <XAxis dataKey="name" tick={{ fontSize: 10 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 10 }} />
                <Tooltip formatter={(v) => [`${v}%`, 'Score']} />
                <Line type="monotone" dataKey="score" stroke="#1a3c6e" strokeWidth={2} dot={{ r: 4, fill: '#1a3c6e' }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Subject Performance */}
      {subjectData.length > 0 && (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Performance by Subject</CardTitle>
          </CardHeader>
          <CardContent>
            <ResponsiveContainer width="100%" height={Math.max(160, subjectData.length * 44)}>
              <BarChart data={subjectData} layout="vertical" margin={{ top: 0, right: 40, left: 10, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 10 }} />
                <YAxis type="category" dataKey="subject" tick={{ fontSize: 11 }} width={90} />
                <Tooltip formatter={(v) => [`${v}%`, 'Average']} />
                <Bar dataKey="avg" radius={[0, 4, 4, 0]}>
                  {subjectData.map((entry, i) => (
                    <Cell key={i} fill={entry.avg >= 70 ? '#059669' : entry.avg >= 50 ? '#d97706' : '#dc2626'} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      )}

      {/* Grade Distribution */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Grade Distribution</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {Object.entries(buckets).map(([label, count], i) => (
              <div key={label} className="text-center p-3 rounded-lg border border-border">
                <p className="text-2xl font-bold" style={{ color: COLORS[i] }}>{count}</p>
                <p className="text-xs text-muted-foreground mt-1">{label}</p>
              </div>
            ))}
          </div>
        </CardContent>
      </Card>

      {/* Recent Exams list */}
      <div className="space-y-2">
        <h2 className="text-sm font-semibold text-foreground px-1">All Exam Results</h2>
        {[...enriched].reverse().map((s, i) => (
          <AppListCard
            key={s.id || i}
            title={s.examTitle}
            subtitle={[s.subject, s.term, s.session].filter(Boolean).join(' · ')}
            rightValue={`${s.pct}%`}
            rightMeta={`${s.score}/${s.mcqCount}`}
            statusTone={s.pct >= 70 ? 'success' : s.pct >= 50 ? 'warning' : 'error'}
          />
        ))}
      </div>
    </div>
  );
}