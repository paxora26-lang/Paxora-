import React, { useState, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Award, Printer, Search } from 'lucide-react';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { format } from 'date-fns';
import { escapeHtml, sanitizeUrl, sanitizeCssColor, printHtmlInIframe } from '@/lib/htmlUtils';

const CERT_TYPES = [
  { value: 'best_student', label: 'Best Performing Student' },
  { value: 'achievement', label: 'Outstanding Achievement' },
  { value: 'testimonial', label: 'Testimonial' },
  { value: 'award', label: 'General Award' },
];

function Certificate({ student, certType, occasion, settings, template }) {
  const bg = template?.bg_color || '#ffffff';
  const accent = template?.accent_color || '#1a3c6e';
  const borderColor = template?.bg_color || '#1a3c6e';
  const typeLabel = CERT_TYPES.find(t => t.value === certType)?.label || 'Certificate';
  return (
    <div className="w-full max-w-[7in] mx-auto aspect-[1.41/1] border-4 sm:border-8 rounded-2xl p-4 sm:p-8 flex flex-col items-center justify-between text-center print-cert overflow-hidden"
      style={{ borderColor, background: bg, fontFamily: 'Georgia, serif' }}>
      {/* Top */}
      <div className="flex flex-col items-center gap-1.5 sm:gap-2 w-full">
        {settings?.school_logo && <img src={settings.school_logo} alt="logo" className="w-10 h-10 sm:w-16 sm:h-16 object-contain" />}
        <p className="text-sm sm:text-xl font-bold truncate max-w-full" style={{ color: accent }}>{settings?.school_name || 'School Name'}</p>
        <div className="w-16 sm:w-24 h-0.5 rounded-full" style={{ background: accent }} />
        <p className="text-lg sm:text-3xl font-bold mt-1 sm:mt-2" style={{ color: accent }}>CERTIFICATE</p>
        <p className="text-xs sm:text-base font-semibold" style={{ color: accent }}>OF {typeLabel.toUpperCase()}</p>
      </div>
      {/* Middle */}
      <div className="space-y-1 sm:space-y-2 py-2 sm:py-4">
        <p className="text-xs sm:text-sm" style={{ color: accent }}>This is to certify that</p>
        <p className="text-base sm:text-2xl font-bold" style={{ color: accent }}>{student?.full_name || 'Student Name'}</p>
        {student?.admission_number && <p className="text-xs sm:text-sm opacity-70" style={{ color: accent }}>Admission No: {student.admission_number}</p>}
        <p className="text-xs sm:text-sm max-w-md" style={{ color: accent }}>
          {certType === 'testimonial'
            ? `has been a student of this institution and has demonstrated outstanding character and academic dedication.`
            : occasion || `has been recognized for ${typeLabel.toLowerCase()} during the academic session.`}
        </p>
      </div>
      {/* Footer */}
      <div className="flex items-end justify-between w-full">
        <div className="text-center">
          <div className="w-24 h-0.5 mb-1" style={{ background: accent }} />
          <p className="text-xs" style={{ color: accent }}>Date: {format(new Date(), 'dd MMM yyyy')}</p>
        </div>
        <div className="text-center">
          <div className="w-24 h-0.5 mb-1" style={{ background: accent }} />
          <p className="text-xs" style={{ color: accent }}>{settings?.principal_name || 'Principal'}</p>
          <p className="text-[10px] opacity-70" style={{ color: accent }}>Principal</p>
        </div>
      </div>
    </div>
  );
}

function buildCertificateHtml(student, certType, occasion, settings, template) {
  const bg = sanitizeCssColor(template?.bg_color, '#ffffff');
  const accent = sanitizeCssColor(template?.accent_color, '#1a3c6e');
  const borderColor = sanitizeCssColor(template?.bg_color, '#1a3c6e');
  const typeLabel = CERT_TYPES.find(t => t.value === certType)?.label || 'Certificate';
  const safeLogoUrl = sanitizeUrl(settings?.school_logo);
  const logoImg = safeLogoUrl ? `<img src="${escapeHtml(safeLogoUrl)}" style="width:64px;height:64px;object-fit:contain;margin:0 auto;" />` : '';
  const bodyText = certType === 'testimonial'
    ? `has been a student of this institution and has demonstrated outstanding character and academic dedication.`
    : (occasion || `has been recognized for ${typeLabel.toLowerCase()} during the academic session.`);
  const admLine = student?.admission_number ? `<p style="font-size:14px;opacity:0.7;color:${accent};margin:4px 0;">Admission No: ${escapeHtml(student.admission_number)}</p>` : '';
  const dateStr = format(new Date(), 'dd MMM yyyy');
  return `
    <div style="width:100%;max-width:7in;margin:0 auto;aspect-ratio:1.41/1;border:8px solid ${borderColor};border-radius:16px;padding:32px;display:flex;flex-direction:column;align-items:center;justify-content:space-between;text-align:center;background:${bg};font-family:Georgia,serif;box-sizing:border-box;">
      <div style="display:flex;flex-direction:column;align-items:center;gap:8px;width:100%;">
        ${logoImg}
        <p style="font-size:20px;font-weight:bold;color:${accent};margin:4px 0;">${escapeHtml(settings?.school_name || 'School Name')}</p>
        <div style="width:96px;height:2px;border-radius:99px;background:${accent};"></div>
        <p style="font-size:30px;font-weight:bold;margin-top:8px;color:${accent};">CERTIFICATE</p>
        <p style="font-size:16px;font-weight:600;color:${accent};margin:0;">OF ${escapeHtml(typeLabel.toUpperCase())}</p>
      </div>
      <div style="padding:16px 0;">
        <p style="font-size:14px;color:${accent};margin:4px 0;">This is to certify that</p>
        <p style="font-size:24px;font-weight:bold;color:${accent};margin:4px 0;">${escapeHtml(student?.full_name || 'Student Name')}</p>
        ${admLine}
        <p style="font-size:14px;max-width:420px;margin:8px auto 0;color:${accent};">${escapeHtml(bodyText)}</p>
      </div>
      <div style="display:flex;align-items:flex-end;justify-content:space-between;width:100%;">
        <div style="text-align:center;">
          <div style="width:96px;height:2px;margin-bottom:4px;background:${accent};"></div>
          <p style="font-size:12px;color:${accent};margin:0;">Date: ${escapeHtml(dateStr)}</p>
        </div>
        <div style="text-align:center;">
          <div style="width:96px;height:2px;margin-bottom:4px;background:${accent};"></div>
          <p style="font-size:12px;color:${accent};margin:0;">${escapeHtml(settings?.principal_name || 'Principal')}</p>
          <p style="font-size:10px;opacity:0.7;color:${accent};margin:0;">Principal</p>
        </div>
      </div>
    </div>`;
}

export default function CertificateManager() {
  const [certType, setCertType] = useState('best_student');
  const [selectedStudent, setSelectedStudent] = useState(null);
  const [search, setSearch] = useState('');
  const [occasion, setOccasion] = useState('');
  const printRef = useRef(null);
  const { settings } = useSchoolSettings();

  const { data: students = [] } = useQuery({ queryKey: ['students'], queryFn: () => base44.entities.Student.list('full_name', 1000), staleTime: 60000 });
  const { data: templates = [] } = useQuery({ queryKey: ['card-templates'], queryFn: () => base44.entities.CardTemplate.list(), staleTime: 60000 });

  const certTemplate = templates.find(t => t.type === `certificate_${certType}` && t.is_default) || templates.find(t => t.type?.startsWith('certificate')) || null;

  const filteredStudents = students.filter(s =>
    !search || s.full_name?.toLowerCase().includes(search.toLowerCase()) || s.admission_number?.toLowerCase().includes(search.toLowerCase())
  );

  const printCert = () => {
    if (!selectedStudent) return;
    const content = buildCertificateHtml(selectedStudent, certType, occasion, settings, certTemplate);
    printHtmlInIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(selectedStudent.full_name)} - Certificate</title><style>
      body{margin:0;padding:40px;background:white;}
      @media print{body{padding:0;}}
    </style></head><body>${content}</body></html>`);
  };

  return (
    <div className="space-y-6">
      {/* Controls */}
      <div className="bg-card border border-border rounded-xl p-4 space-y-4">
        <p className="font-semibold text-foreground text-sm">Certificate Generator</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1">
            <Label>Certificate Type</Label>
            <Select value={certType} onValueChange={setCertType}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {CERT_TYPES.map(t => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label>Occasion / Reason (optional)</Label>
            <Input placeholder="e.g. First position in 2024/2025 session" value={occasion} onChange={e => setOccasion(e.target.value)} />
          </div>
        </div>
        <div className="space-y-1">
          <Label>Select Student</Label>
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
            <Input className="pl-8" placeholder="Search student..." value={search} onChange={e => setSearch(e.target.value)} />
          </div>
          {search && filteredStudents.length > 0 && (
            <div className="border border-border rounded-xl bg-card shadow-md max-h-40 overflow-y-auto mt-1">
              {filteredStudents.slice(0, 10).map(s => (
                <button key={s.id} onClick={() => { setSelectedStudent(s); setSearch(s.full_name); }}
                  className="w-full text-left px-4 py-2.5 text-sm hover:bg-muted transition-colors border-b border-border last:border-0"
                >
                  <p className="font-medium text-foreground">{s.full_name}</p>
                  <p className="text-xs text-muted-foreground">{s.admission_number}</p>
                </button>
              ))}
            </div>
          )}
        </div>
        <Button onClick={printCert} disabled={!selectedStudent} className="w-full sm:w-auto">
          <Printer className="w-4 h-4 mr-2" />Print Certificate
        </Button>
      </div>

      {/* Preview */}
      {selectedStudent ? (
        <div>
          <p className="text-sm font-medium text-muted-foreground mb-3">Preview:</p>
          <Certificate student={selectedStudent} certType={certType} occasion={occasion} settings={settings} template={certTemplate} />
        </div>
      ) : (
        <div className="text-center py-12 text-muted-foreground">
          <Award className="w-10 h-10 mx-auto mb-3 opacity-40" />
          <p>Select a student to preview certificate</p>
        </div>
      )}

      <div ref={printRef} className="hidden">
        {selectedStudent && <Certificate student={selectedStudent} certType={certType} occasion={occasion} settings={settings} template={certTemplate} />}
      </div>
    </div>
  );
}