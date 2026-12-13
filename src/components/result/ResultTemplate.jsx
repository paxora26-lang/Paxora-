import React from 'react';
import { DEFAULT_GRADING_SCALE, getGrade, computeCGPA, getMaxTotal } from '@/lib/gradeEngine';
import { formatClassName } from '@/lib/classUtils';

export default function ResultTemplate({ data, settings, template = 'classic' }) {
  const {
    student, myClass, myDept, staffMember,
    enrichedScores, attendanceSummary,
    totalScore, average, position, session, term,
    overallPosition, departmentPosition, subjectPositions,
  } = data;

  const scale = (settings?.grading_scale?.length > 0) ? settings.grading_scale : DEFAULT_GRADING_SCALE;
  const section = student?.section;
  const resultMode = section === 'Primary' ? settings?.primary_result_mode : settings?.secondary_result_mode;
  const showPosition = section === 'Primary'
    ? (settings?.primary_show_position || resultMode === 'position')
    : (resultMode === 'position');
  const showCGPA = resultMode === 'cgpa';
  const maxTotal = getMaxTotal(settings);
  const cgpa = showCGPA ? computeCGPA(enrichedScores, maxTotal) : null;
  const { grade: overallGrade } = getGrade(average, scale);

  // Ranking display flags — independent scopes, none replaces another.
  const showOverall = showPosition && settings?.ranking_overall_enabled !== false && overallPosition?.rank;
  const showDept = showPosition
    && settings?.ranking_department_enabled !== false
    && settings?.report_show_department_position !== false
    && departmentPosition?.rank && myDept;
  const showSubjectPos = settings?.ranking_subject_enabled === true
    && settings?.report_show_subject_position !== false;

  const props = { data, settings, scale, showPosition, showCGPA, cgpa, overallGrade, maxTotal, showOverall, showDept, showSubjectPos, overallPosition, departmentPosition, subjectPositions, position };

  if (template === 'modern') return <ModernTemplate {...props} />;
  if (template === 'minimal') return <MinimalTemplate {...props} />;
  return <ClassicTemplate {...props} />;
}

/* ─────────────────────────────────────────────
   CLASSIC TEMPLATE — traditional school report
   ───────────────────────────────────────────── */
function ClassicTemplate({ data, settings, scale, showPosition, showCGPA, cgpa, overallGrade, maxTotal, showOverall, showDept, overallPosition, departmentPosition, subjectPositions, showSubjectPos, position }) {
  const { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, session, term } = data;
  const ca1Max = settings?.ca1_max || 10;
  const ca2Max = settings?.ca2_max || 20;
  const asgnMax = settings?.assignment_max || 10;
  const examMax = settings?.exam_max || 60;

  return (
    <div className="result-template bg-white text-gray-900" style={{ fontFamily: 'Georgia, serif', width: '100%', minHeight: '297mm', padding: '12mm 14mm', boxSizing: 'border-box' }}>

      {/* ── HEADER ── */}
      <div style={{ textAlign: 'center', borderBottom: '3px double #1a1a2e', paddingBottom: '10px', marginBottom: '12px' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: '16px', marginBottom: '6px' }}>
          {settings?.school_logo && (
            <img src={settings.school_logo} alt="Logo" style={{ width: '64px', height: '64px', objectFit: 'contain' }} />
          )}
          <div>
            <div style={{ fontSize: '20px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '1px', color: '#1a1a2e' }}>
              {settings?.school_name || 'School Name'}
            </div>
            <div style={{ fontSize: '11px', color: '#555', marginTop: '2px' }}>Academic Report Sheet</div>
          </div>
        </div>
        <div style={{ display: 'flex', justifyContent: 'center', gap: '24px', fontSize: '12px', marginTop: '6px' }}>
          <span style={{ background: '#1a1a2e', color: 'white', padding: '2px 10px', borderRadius: '3px' }}>{session}</span>
          <span style={{ background: '#1a1a2e', color: 'white', padding: '2px 10px', borderRadius: '3px' }}>{term}</span>
        </div>
      </div>

      {/* ── STUDENT INFO ── */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '12px', border: '1px solid #999' }}>
        <tbody>
          <tr>
            <td style={infoLabelStyle}>Student Name:</td>
            <td style={infoValueStyle}>{student?.full_name || '—'}</td>
            <td style={infoLabelStyle}>Admission No.:</td>
            <td style={infoValueStyle}>{student?.admission_number || '—'}</td>
          </tr>
          <tr>
            <td style={infoLabelStyle}>Class:</td>
            <td style={infoValueStyle}>{myClass ? formatClassName(myClass) : '—'}</td>
            <td style={infoLabelStyle}>Section:</td>
            <td style={infoValueStyle}>{student?.section || '—'}</td>
          </tr>
          {myDept && (
            <tr>
              <td style={infoLabelStyle}>Department:</td>
              <td style={infoValueStyle}>{myDept?.name || '—'}</td>
              <td style={infoLabelStyle}>Class Teacher:</td>
              <td style={infoValueStyle}>{staffMember?.full_name || '—'}</td>
            </tr>
          )}
          {!myDept && (
            <tr>
              <td style={infoLabelStyle}>Class Teacher:</td>
              <td style={{ ...infoValueStyle, borderRight: 'none' }} colSpan={3}>{staffMember?.full_name || '—'}</td>
            </tr>
          )}
        </tbody>
      </table>

      {/* ── SCORES TABLE ── */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '12px' }}>
        <thead>
          <tr style={{ background: '#1a1a2e', color: 'white' }}>
            <th style={{ ...thStyle, textAlign: 'left', width: '28%' }}>Subject</th>
            <th style={thStyle}>CA1<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{ca1Max}</span></th>
            <th style={thStyle}>CA2<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{ca2Max}</span></th>
            <th style={thStyle}>Asgn<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{asgnMax}</span></th>
            <th style={thStyle}>Exam<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{examMax}</span></th>
            <th style={thStyle}>Total<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{maxTotal}</span></th>
            <th style={thStyle}>Grade</th>
            <th style={thStyle}>Remark</th>
            {showSubjectPos && <th style={thStyle}>Pos</th>}
          </tr>
        </thead>
        <tbody>
          {enrichedScores.map((r, i) => {
            const { grade, remark } = getGrade(r.total || 0, scale);
            const gradeColor = gradeToColor(grade);
            const subjPos = subjectPositions?.[r.subject_id];
            return (
              <tr key={r.id} style={{ background: i % 2 === 0 ? '#f8f8f8' : '#fff' }}>
                <td style={{ ...tdStyle, textAlign: 'left', fontWeight: '500' }}>{r.subjectName}</td>
                <td style={tdStyle}>{r.test1 ?? 0}</td>
                <td style={tdStyle}>{r.test2 ?? 0}</td>
                <td style={tdStyle}>{r.assignment ?? 0}</td>
                <td style={tdStyle}>{r.exam ?? 0}</td>
                <td style={{ ...tdStyle, fontWeight: 'bold' }}>{r.total ?? 0}</td>
                <td style={{ ...tdStyle, fontWeight: 'bold', color: gradeColor }}>{grade}</td>
                <td style={{ ...tdStyle, fontSize: '10px' }}>{r.remark || remark}</td>
                {showSubjectPos && <td style={tdStyle}>{subjPos?.rank ? `${subjPos.rank}${ordinal(subjPos.rank)}` : '—'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>

      {/* ── SUMMARY + ATTENDANCE ROW ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
        {/* Summary */}
        <div style={{ border: '1px solid #999', borderRadius: '4px', padding: '8px' }}>
          <div style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', borderBottom: '1px solid #ccc', paddingBottom: '4px', marginBottom: '6px' }}>Academic Summary</div>
          <table style={{ width: '100%', fontSize: '12px' }}>
            <tbody>
              <SummaryRow label="Total Score" value={`${totalScore}`} />
              <SummaryRow label="Average Score" value={`${average} / 100`} />
              <SummaryRow label="Overall Grade" value={overallGrade} bold />
              {showOverall && <SummaryRow label="Overall Class Position" value={formatPosition(overallPosition)} bold />}
              {showDept && <SummaryRow label="Department Position" value={`${formatPosition(departmentPosition)} — ${myDept.name}`} bold />}
              {showPosition && !showOverall && position && <SummaryRow label="Class Position" value={`${position}${ordinal(position)}`} bold />}
              {showCGPA && cgpa !== null && <SummaryRow label="CGPA" value={`${cgpa} / 4.0`} bold />}
            </tbody>
          </table>
        </div>

        {/* Attendance */}
        <div style={{ border: '1px solid #999', borderRadius: '4px', padding: '8px' }}>
          <div style={{ fontSize: '11px', fontWeight: 'bold', textTransform: 'uppercase', borderBottom: '1px solid #ccc', paddingBottom: '4px', marginBottom: '6px' }}>Attendance Summary</div>
          <table style={{ width: '100%', fontSize: '12px' }}>
            <tbody>
              <SummaryRow label="Days Present" value={attendanceSummary.present} />
              <SummaryRow label="Days Absent" value={attendanceSummary.absent} />
              <SummaryRow label="Total School Days" value={attendanceSummary.present + attendanceSummary.absent} />
              <SummaryRow label="Attendance Rate" value={`${attendanceSummary.percentage}%`} bold />
            </tbody>
          </table>
        </div>
      </div>

      {/* ── GRADING KEY ── */}
      <div style={{ marginBottom: '12px', fontSize: '10px', border: '1px solid #ccc', borderRadius: '4px', padding: '6px' }}>
        <span style={{ fontWeight: 'bold', marginRight: '8px' }}>Grading Scale:</span>
        {scale.map(s => (
          <span key={s.grade} style={{ marginRight: '10px', background: '#f0f0f0', padding: '1px 5px', borderRadius: '2px' }}>
            {s.grade}: {s.min}–{s.max} ({s.remark})
          </span>
        ))}
      </div>

      <NextTermInfo settings={settings} />

      {/* ── SIGNATURES ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '40px', marginTop: '20px', paddingTop: '12px', borderTop: '1px solid #999' }}>
        <div style={{ textAlign: 'center', fontSize: '12px' }}>
          <div style={{ height: '36px', borderBottom: '1px solid #555', marginBottom: '4px' }}></div>
          <div style={{ fontWeight: 'bold' }}>Class Teacher</div>
          <div style={{ color: '#555', fontSize: '11px' }}>{staffMember?.full_name || '_______________'}</div>
        </div>
        <PrincipalSignature settings={settings} lineColor="#555" label="Principal / Head Teacher" nameColor="#555" />
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────
   MODERN TEMPLATE — colored header, clean cards
   ───────────────────────────────────────────── */
function ModernTemplate({ data, settings, scale, showPosition, showCGPA, cgpa, overallGrade, maxTotal, showOverall, showDept, overallPosition, departmentPosition, subjectPositions, showSubjectPos }) {
  const { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, session, term } = data;
  const ca1Max = settings?.ca1_max || 10;
  const ca2Max = settings?.ca2_max || 20;
  const asgnMax = settings?.assignment_max || 10;
  const examMax = settings?.exam_max || 60;

  return (
    <div className="result-template bg-white text-gray-900" style={{ fontFamily: 'Arial, sans-serif', width: '100%', minHeight: '297mm', boxSizing: 'border-box' }}>

      {/* ── HEADER BANNER ── */}
      <div style={{ background: '#1e3a5f', color: 'white', padding: '16px 20px', display: 'flex', alignItems: 'center', gap: '16px' }}>
        {settings?.school_logo && (
          <img src={settings.school_logo} alt="Logo" style={{ width: '60px', height: '60px', objectFit: 'contain', background: 'white', borderRadius: '8px', padding: '4px' }} />
        )}
        <div style={{ flex: 1 }}>
          <div style={{ fontSize: '20px', fontWeight: 'bold', textTransform: 'uppercase', letterSpacing: '0.5px' }}>{settings?.school_name || 'School Name'}</div>
          <div style={{ fontSize: '11px', color: '#93c5fd', marginTop: '2px' }}>Student Academic Report Card</div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11px', color: '#bfdbfe' }}>
          <div style={{ marginBottom: '3px', background: 'rgba(255,255,255,0.15)', padding: '3px 10px', borderRadius: '4px' }}>{session}</div>
          <div style={{ background: 'rgba(255,255,255,0.15)', padding: '3px 10px', borderRadius: '4px' }}>{term}</div>
        </div>
      </div>

      <div style={{ padding: '14px 18px' }}>

        {/* ── STUDENT INFO ── */}
        <div style={{ background: '#eff6ff', border: '1px solid #bfdbfe', borderRadius: '6px', padding: '10px 14px', marginBottom: '12px' }}>
          <table style={{ width: '100%', fontSize: '12px', borderCollapse: 'collapse' }}>
            <tbody>
              <tr>
                <td style={{ padding: '2px 4px', color: '#64748b', width: '18%' }}>Student Name</td>
                <td style={{ padding: '2px 4px', fontWeight: 'bold', width: '32%' }}>{student?.full_name || '—'}</td>
                <td style={{ padding: '2px 4px', color: '#64748b', width: '18%' }}>Admission No.</td>
                <td style={{ padding: '2px 4px', fontWeight: 'bold' }}>{student?.admission_number || '—'}</td>
              </tr>
              <tr>
                <td style={{ padding: '2px 4px', color: '#64748b' }}>Class</td>
                <td style={{ padding: '2px 4px', fontWeight: 'bold' }}>{myClass ? formatClassName(myClass) : '—'}</td>
                <td style={{ padding: '2px 4px', color: '#64748b' }}>Section</td>
                <td style={{ padding: '2px 4px', fontWeight: 'bold' }}>{student?.section || '—'}</td>
              </tr>
              <tr>
                {myDept ? (
                  <>
                    <td style={{ padding: '2px 4px', color: '#64748b' }}>Department</td>
                    <td style={{ padding: '2px 4px', fontWeight: 'bold' }}>{myDept.name}</td>
                  </>
                ) : <><td></td><td></td></>}
                <td style={{ padding: '2px 4px', color: '#64748b' }}>Class Teacher</td>
                <td style={{ padding: '2px 4px', fontWeight: 'bold' }}>{staffMember?.full_name || '—'}</td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* ── SCORES TABLE ── */}
        <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '12px', fontSize: '12px' }}>
          <thead>
            <tr style={{ background: '#1e3a5f', color: 'white' }}>
              <th style={{ ...thStyle, textAlign: 'left', width: '30%' }}>Subject</th>
              <th style={thStyle}>CA1<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{ca1Max}</span></th>
              <th style={thStyle}>CA2<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{ca2Max}</span></th>
              <th style={thStyle}>Asgn<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{asgnMax}</span></th>
              <th style={thStyle}>Exam<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{examMax}</span></th>
              <th style={thStyle}>Total<br /><span style={{ fontSize: '9px', fontWeight: 'normal' }}>/{maxTotal}</span></th>
              <th style={thStyle}>Grade</th>
              <th style={thStyle}>Remark</th>
              {showSubjectPos && <th style={thStyle}>Pos</th>}
            </tr>
          </thead>
          <tbody>
            {enrichedScores.map((r, i) => {
              const { grade, remark } = getGrade(r.total || 0, scale);
              const gradeColor = gradeToColor(grade);
              const subjPos = subjectPositions?.[r.subject_id];
              return (
                <tr key={r.id} style={{ background: i % 2 === 0 ? '#f8faff' : '#fff' }}>
                  <td style={{ ...tdStyle, textAlign: 'left', fontWeight: '500', borderColor: '#dbeafe' }}>{r.subjectName}</td>
                  <td style={{ ...tdStyle, borderColor: '#dbeafe' }}>{r.test1 ?? 0}</td>
                  <td style={{ ...tdStyle, borderColor: '#dbeafe' }}>{r.test2 ?? 0}</td>
                  <td style={{ ...tdStyle, borderColor: '#dbeafe' }}>{r.assignment ?? 0}</td>
                  <td style={{ ...tdStyle, borderColor: '#dbeafe' }}>{r.exam ?? 0}</td>
                  <td style={{ ...tdStyle, fontWeight: 'bold', color: '#1e3a5f', borderColor: '#dbeafe' }}>{r.total ?? 0}</td>
                  <td style={{ ...tdStyle, fontWeight: 'bold', color: gradeColor, borderColor: '#dbeafe' }}>{grade}</td>
                  <td style={{ ...tdStyle, fontSize: '10px', borderColor: '#dbeafe' }}>{r.remark || remark}</td>
                  {showSubjectPos && <td style={{ ...tdStyle, borderColor: '#dbeafe' }}>{subjPos?.rank ? `${subjPos.rank}${ordinal(subjPos.rank)}` : '—'}</td>}
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* ── SUMMARY + ATTENDANCE ── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
          <div style={{ background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: '8px', padding: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#0369a1', textTransform: 'uppercase', marginBottom: '8px' }}>Academic Summary</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', textAlign: 'center' }}>
              <ModernStatBox label="Total" value={totalScore} bg="#1e3a5f" />
              <ModernStatBox label="Average" value={`${average}%`} bg="#059669" />
              <ModernStatBox label="Grade" value={overallGrade} bg2="#6d28d9" />
              {showOverall && <ModernStatBox label="Overall Pos" value={formatPosition(overallPosition)} bg="#d97706" />}
              {showDept && <ModernStatBox label={`Dept Pos (${myDept.name})`} value={formatPosition(departmentPosition)} bg="#7c3aed" />}
              {showCGPA && cgpa !== null && <ModernStatBox label="CGPA" value={`${cgpa}/4.0`} bg="#7c3aed" />}
            </div>
          </div>
          <div style={{ background: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '8px', padding: '10px' }}>
            <div style={{ fontSize: '11px', fontWeight: 'bold', color: '#15803d', textTransform: 'uppercase', marginBottom: '8px' }}>Attendance</div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px', textAlign: 'center' }}>
              <div style={{ background: '#dcfce7', borderRadius: '6px', padding: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#15803d' }}>{attendanceSummary.present}</div>
                <div style={{ fontSize: '10px', color: '#555' }}>Present</div>
              </div>
              <div style={{ background: '#fee2e2', borderRadius: '6px', padding: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#dc2626' }}>{attendanceSummary.absent}</div>
                <div style={{ fontSize: '10px', color: '#555' }}>Absent</div>
              </div>
              <div style={{ background: '#dbeafe', borderRadius: '6px', padding: '8px' }}>
                <div style={{ fontSize: '20px', fontWeight: 'bold', color: '#1d4ed8' }}>{attendanceSummary.percentage}%</div>
                <div style={{ fontSize: '10px', color: '#555' }}>Rate</div>
              </div>
            </div>
          </div>
        </div>

        {/* ── GRADING KEY ── */}
        <div style={{ marginBottom: '12px', fontSize: '10px', background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: '4px', padding: '6px 10px' }}>
          <span style={{ fontWeight: 'bold', marginRight: '8px' }}>Key:</span>
          {scale.map(s => (
            <span key={s.grade} style={{ marginRight: '8px' }}><strong>{s.grade}</strong>: {s.min}–{s.max} ({s.remark})</span>
          ))}
        </div>

        <NextTermInfo settings={settings} />

        {/* ── SIGNATURES ── */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '40px', paddingTop: '12px', borderTop: '2px solid #1e3a5f' }}>
          <div style={{ textAlign: 'center', fontSize: '12px' }}>
            <div style={{ height: '36px', borderBottom: '1px solid #94a3b8', marginBottom: '4px' }}></div>
            <div style={{ fontWeight: 'bold', color: '#1e3a5f' }}>Class Teacher</div>
            <div style={{ color: '#64748b', fontSize: '11px' }}>{staffMember?.full_name || '_______________'}</div>
          </div>
          <PrincipalSignature settings={settings} lineColor="#94a3b8" label="Principal / Head Teacher" labelColor="#1e3a5f" nameColor="#64748b" />
        </div>
      </div>
    </div>
  );
}

/* ─────────────────────────────────────────────
   MINIMAL TEMPLATE — clean monospace/technical
   ───────────────────────────────────────────── */
function MinimalTemplate({ data, settings, scale, showPosition, showCGPA, cgpa, overallGrade, maxTotal, showOverall, showDept, overallPosition, departmentPosition, subjectPositions, showSubjectPos }) {
  const { student, myClass, myDept, staffMember, enrichedScores, attendanceSummary, totalScore, average, session, term } = data;
  const ca1Max = settings?.ca1_max || 10;
  const ca2Max = settings?.ca2_max || 20;
  const asgnMax = settings?.assignment_max || 10;
  const examMax = settings?.exam_max || 60;

  return (
    <div className="result-template bg-white text-gray-900" style={{ fontFamily: '"Courier New", monospace', width: '100%', minHeight: '297mm', padding: '14mm 16mm', boxSizing: 'border-box' }}>

      {/* ── HEADER ── */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', borderBottom: '2px solid #000', paddingBottom: '8px', marginBottom: '10px' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
          {settings?.school_logo && <img src={settings.school_logo} alt="Logo" style={{ width: '50px', height: '50px', objectFit: 'contain' }} />}
          <div>
            <div style={{ fontSize: '16px', fontWeight: 'bold', textTransform: 'uppercase' }}>{settings?.school_name || 'School'}</div>
            <div style={{ fontSize: '10px', color: '#666' }}>Academic Result Sheet</div>
          </div>
        </div>
        <div style={{ textAlign: 'right', fontSize: '11px', lineHeight: '1.6' }}>
          <div><strong>{session}</strong></div>
          <div><strong>{term}</strong></div>
        </div>
      </div>

      {/* ── STUDENT INFO ── */}
      <table style={{ width: '100%', fontSize: '11px', borderCollapse: 'collapse', marginBottom: '10px', border: '1px solid #000' }}>
        <tbody>
          <tr>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', width: '18%', fontWeight: 'bold' }}>NAME</td>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000', width: '32%' }}>{student?.full_name || '—'}</td>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', width: '18%', fontWeight: 'bold' }}>ADM. NO.</td>
            <td style={{ padding: '3px 6px' }}>{student?.admission_number || '—'}</td>
          </tr>
          <tr style={{ borderTop: '1px solid #000' }}>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', fontWeight: 'bold' }}>CLASS</td>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000' }}>{myClass ? formatClassName(myClass) : '—'}</td>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', fontWeight: 'bold' }}>SECTION</td>
            <td style={{ padding: '3px 6px' }}>{student?.section || '—'}</td>
          </tr>
          {myDept && (
            <tr style={{ borderTop: '1px solid #000' }}>
              <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', fontWeight: 'bold' }}>DEPT.</td>
              <td style={{ padding: '3px 6px', borderRight: '1px solid #000' }}>{myDept.name}</td>
              <td style={{ padding: '3px 6px', borderRight: '1px solid #000', background: '#f0f0f0', fontWeight: 'bold' }}>TEACHER</td>
              <td style={{ padding: '3px 6px' }}>{staffMember?.full_name || '—'}</td>
            </tr>
          )}
        </tbody>
      </table>

      {/* ── SCORES TABLE ── */}
      <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '11px', border: '1px solid #000' }}>
        <thead>
          <tr style={{ background: '#000', color: '#fff' }}>
            <th style={{ padding: '4px 6px', textAlign: 'left', borderRight: '1px solid #555', width: '30%' }}>SUBJECT</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>CA1/{ca1Max}</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>CA2/{ca2Max}</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>ASGN/{asgnMax}</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>EXAM/{examMax}</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>TOTAL/{maxTotal}</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: '1px solid #555' }}>GRD</th>
            <th style={{ padding: '4px 6px', textAlign: 'center', borderRight: showSubjectPos ? '1px solid #555' : 'none' }}>REMARK</th>
            {showSubjectPos && <th style={{ padding: '4px 6px', textAlign: 'center' }}>POS</th>}
          </tr>
        </thead>
        <tbody>
          {enrichedScores.map((r, i) => {
            const { grade, remark } = getGrade(r.total || 0, scale);
            const subjPos = subjectPositions?.[r.subject_id];
            return (
              <tr key={r.id} style={{ background: i % 2 === 0 ? '#f8f8f8' : '#fff', borderTop: '1px solid #ccc' }}>
                <td style={{ padding: '3px 6px', borderRight: '1px solid #ccc' }}>{r.subjectName}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{r.test1 ?? 0}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{r.test2 ?? 0}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{r.assignment ?? 0}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{r.exam ?? 0}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', fontWeight: 'bold', borderRight: '1px solid #ccc' }}>{r.total ?? 0}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', fontWeight: 'bold', borderRight: '1px solid #ccc' }}>{grade}</td>
                <td style={{ padding: '3px 6px', textAlign: 'center', fontSize: '10px', borderRight: showSubjectPos ? '1px solid #ccc' : 'none' }}>{r.remark || remark}</td>
                {showSubjectPos && <td style={{ padding: '3px 6px', textAlign: 'center' }}>{subjPos?.rank ? `${subjPos.rank}${ordinal(subjPos.rank)}` : '—'}</td>}
              </tr>
            );
          })}
          <tr style={{ borderTop: '2px solid #000', background: '#e8e8e8', fontWeight: 'bold' }}>
            <td style={{ padding: '3px 6px', borderRight: '1px solid #ccc' }}>TOTALS</td>
            <td colSpan={4} style={{ borderRight: '1px solid #ccc' }}></td>
            <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{totalScore}</td>
            <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: '1px solid #ccc' }}>{overallGrade}</td>
            <td style={{ padding: '3px 6px', textAlign: 'center', borderRight: showSubjectPos ? '1px solid #ccc' : 'none' }}>Avg: {average}%</td>
            {showSubjectPos && <td></td>}
          </tr>
        </tbody>
      </table>

      {/* ── SUMMARY + ATTENDANCE ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '10px', fontSize: '11px' }}>
        <table style={{ border: '1px solid #000', borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr style={{ background: '#000', color: '#fff' }}>
              <th colSpan={2} style={{ padding: '3px 6px', textAlign: 'left' }}>ACADEMIC SUMMARY</th>
            </tr>
          </thead>
          <tbody>
            <SummaryRowMono label="Total Score" value={totalScore} />
            <SummaryRowMono label="Average" value={`${average} / 100`} />
            <SummaryRowMono label="Overall Grade" value={overallGrade} />
            {showOverall && <SummaryRowMono label="Overall Position" value={formatPosition(overallPosition)} />}
            {showDept && <SummaryRowMono label={`Dept Position (${myDept.name})`} value={formatPosition(departmentPosition)} />}
            {showCGPA && cgpa !== null && <SummaryRowMono label="CGPA" value={`${cgpa} / 4.0`} />}
          </tbody>
        </table>
        <table style={{ border: '1px solid #000', borderCollapse: 'collapse', width: '100%' }}>
          <thead>
            <tr style={{ background: '#000', color: '#fff' }}>
              <th colSpan={2} style={{ padding: '3px 6px', textAlign: 'left' }}>ATTENDANCE</th>
            </tr>
          </thead>
          <tbody>
            <SummaryRowMono label="Days Present" value={attendanceSummary.present} />
            <SummaryRowMono label="Days Absent" value={attendanceSummary.absent} />
            <SummaryRowMono label="Total Days" value={attendanceSummary.present + attendanceSummary.absent} />
            <SummaryRowMono label="Rate" value={`${attendanceSummary.percentage}%`} />
          </tbody>
        </table>
      </div>

      {/* ── KEY ── */}
      <div style={{ fontSize: '9px', borderTop: '1px solid #aaa', paddingTop: '4px', marginBottom: '12px' }}>
        <strong>GRADING: </strong>
        {scale.map(s => <span key={s.grade} style={{ marginRight: '8px' }}>{s.grade}={s.min}–{s.max}</span>)}
      </div>

      <NextTermInfo settings={settings} />

      {/* ── SIGNATURES ── */}
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '40px', paddingTop: '8px', borderTop: '2px solid #000', marginTop: '8px' }}>
        <div style={{ textAlign: 'center', fontSize: '11px' }}>
          <div style={{ height: '32px', borderBottom: '1px solid #000', marginBottom: '3px' }}></div>
          <div style={{ fontWeight: 'bold' }}>CLASS TEACHER</div>
          <div style={{ color: '#555' }}>{staffMember?.full_name || '_______________'}</div>
        </div>
        <PrincipalSignature settings={settings} lineColor="#000" label="PRINCIPAL" nameColor="#555" fontSize="11px" height={32} />
      </div>
    </div>
  );
}

/* ── Shared style objects ── */
/** @type {React.CSSProperties} */
const thStyle = {
  padding: '6px 4px',
  textAlign: 'center',
  border: '1px solid rgba(255,255,255,0.3)',
  fontSize: '11px',
  lineHeight: '1.2',
};

/** @type {React.CSSProperties} */
const tdStyle = {
  padding: '5px 4px',
  textAlign: 'center',
  border: '1px solid #ccc',
  fontSize: '11px',
};

/** @type {React.CSSProperties} */
const infoLabelStyle = {
  padding: '4px 8px',
  background: '#f0f0f0',
  fontWeight: 'bold',
  fontSize: '11px',
  border: '1px solid #bbb',
  whiteSpace: 'nowrap',
  width: '18%',
};

const infoValueStyle = {
  padding: '4px 8px',
  fontSize: '12px',
  border: '1px solid #bbb',
  width: '32%',
};

/* ── Helpers ── */
function SummaryRow({ label, value, bold = false }) {
  return (
    <tr>
      <td style={{ padding: '2px 4px', color: '#555', fontSize: '11px', width: '60%' }}>{label}</td>
      <td style={{ padding: '2px 4px', fontWeight: bold ? 'bold' : 'normal', fontSize: '12px', textAlign: 'right' }}>{value}</td>
    </tr>
  );
}

function SummaryRowMono({ label, value }) {
  return (
    <tr style={{ borderTop: '1px solid #ccc' }}>
      <td style={{ padding: '3px 6px', background: '#f5f5f5', fontWeight: 'bold', fontSize: '10px', width: '60%' }}>{label}</td>
      <td style={{ padding: '3px 6px', textAlign: 'right', fontSize: '10px' }}>{value}</td>
    </tr>
  );
}

function ModernStatBox({ label, value, bg = '#1e3a5f', bg2 = undefined }) {
  return (
    <div style={{ background: bg2 || bg, color: 'white', borderRadius: '6px', padding: '6px 4px', textAlign: 'center' }}>
      <div style={{ fontSize: '16px', fontWeight: 'bold', lineHeight: '1.2' }}>{value}</div>
      <div style={{ fontSize: '9px', opacity: 0.85, marginTop: '2px' }}>{label}</div>
    </div>
  );
}

function gradeToColor(grade) {
  switch (grade) {
    case 'A': return '#15803d';
    case 'B': return '#1d4ed8';
    case 'C': return '#d97706';
    case 'D': return '#ea580c';
    case 'E': return '#dc2626';
    case 'F': return '#991b1b';
    default: return '#374151';
  }
}

function ordinal(n) {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return s[(v - 20) % 10] || s[v] || s[0];
}

/** Format a ranking object { rank, outOf } as "14th / 45". */
function formatPosition(pos) {
  if (!pos || !pos.rank) return '—';
  return `${pos.rank}${ordinal(pos.rank)} / ${pos.outOf}`;
}

function NextTermInfo({ settings }) {
  const fees = settings?.next_term_fees;
  const date = settings?.resumption_date;
  if (!fees && !date) return null;
  return (
    <div style={{ marginTop: '10px', padding: '6px 10px', background: '#fffbeb', border: '1px solid #fde68a', borderRadius: '4px', fontSize: '11px', display: 'flex', gap: '24px', flexWrap: 'wrap' }}>
      <span style={{ fontWeight: 'bold', color: '#92400e' }}>NEXT TERM INFO:</span>
      {fees ? <span>📋 School Fees: <strong>{fees}</strong></span> : null}
      {date ? <span>📅 Resumption Date: <strong>{date}</strong></span> : null}
    </div>
  );
}

/**
 * Principal / Authorized signature area with optional signature image and
 * school stamp.  The signature image fills the underline area (aspect-ratio
 * preserved, never stretched).  The stamp overlaps the bottom-right corner
 * of the signature line — the conventional position on official documents.
 *
 * If no images are uploaded, the original blank-line + name layout is shown.
 * crossOrigin="anonymous" ensures html2canvas can rasterize the images in PDFs.
 */
function PrincipalSignature({ settings, lineColor = '#555', label = 'Principal / Head Teacher', labelColor = undefined, nameColor = '#555', fontSize = '12px', height = 36 }) {
  const sig = settings?.school_signature_url;
  const stamp = settings?.school_stamp_url;
  return (
    <div style={{ textAlign: 'center', fontSize, position: 'relative' }}>
      <div style={{ height: `${height}px`, borderBottom: `1px solid ${lineColor}`, marginBottom: '4px', position: 'relative', display: 'flex', alignItems: 'flex-end', justifyContent: 'center' }}>
        {sig ? (
          <img src={sig} alt="Signature" crossOrigin="anonymous"
            style={{ maxHeight: `${height - 2}px`, maxWidth: '85%', objectFit: 'contain' }} />
        ) : null}
        {stamp ? (
          <img src={stamp} alt="School Stamp" crossOrigin="anonymous"
            style={{ position: 'absolute', right: '0', bottom: '-2px', maxHeight: '52px', maxWidth: '52px', objectFit: 'contain', opacity: 0.92 }} />
        ) : null}
      </div>
      <div style={{ fontWeight: 'bold', color: labelColor }}>{label}</div>
      <div style={{ color: nameColor, fontSize: '11px' }}>{settings?.principal_name || '_______________'}</div>
    </div>
  );
}