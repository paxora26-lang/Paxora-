import React, { useState, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { base44 } from '@/api/base44Client';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { CreditCard, Search, Printer, Palette, Save, X, Download } from 'lucide-react';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { toast } from 'sonner';
import { formatClassName } from '@/lib/classUtils';
import { escapeHtml, sanitizeUrl, sanitizeCssColor, printHtmlInIframe } from '@/lib/htmlUtils';

function StudentIdCard({ student, classMap, deptMap, settings, template }) {
  const bg = template?.bg_color || '#1a3c6e';
  const accent = template?.accent_color || '#f5a623';
  const text = template?.text_color || '#ffffff';
  return (
    <div
      className="w-full max-w-[3.375in] aspect-[3.375/2.125] rounded-xl overflow-hidden shadow-lg flex flex-col select-none print-card mx-auto"
      style={{ background: bg, fontFamily: 'Arial, sans-serif' }}
    >
      {/* Header */}
      <div className="px-3 py-2 flex items-center gap-2" style={{ background: accent }}>
        {settings?.school_logo && <img src={settings.school_logo} alt="logo" className="w-6 h-6 object-contain rounded" />}
        <p className="font-bold text-xs truncate" style={{ color: bg }}>{template?.header_text || settings?.school_name || 'School Name'}</p>
      </div>
      {/* Body */}
      <div className="flex flex-1 px-3 py-2 gap-3 items-center">
        {/* Passport */}
        <div className="shrink-0 w-14 h-16 rounded-lg overflow-hidden border-2" style={{ borderColor: accent, background: '#ffffff30' }}>
          {student.passport_url
            ? <img src={student.passport_url} alt="passport" className="w-full h-full object-cover" />
            : <div className="w-full h-full flex items-center justify-center text-lg font-bold" style={{ color: accent }}>{student.full_name?.charAt(0)?.toUpperCase()}</div>
          }
        </div>
        {/* Info */}
        <div className="flex-1 min-w-0" style={{ color: text }}>
          <p className="font-bold text-xs truncate">{student.full_name}</p>
          <p className="text-[10px] opacity-80 mt-0.5">Adm: {student.admission_number}</p>
          <p className="text-[10px] opacity-80">{classMap[student.class_id] || student.section}</p>
          {student.department_id && <p className="text-[10px] opacity-80">{deptMap[student.department_id] || ''}</p>}
          <div className="mt-1 px-2 py-0.5 rounded-full text-[9px] font-bold w-fit" style={{ background: accent, color: bg }}>STUDENT</div>
        </div>
      </div>
      {/* Footer */}
      <div className="px-3 py-1 text-[9px] text-center opacity-60" style={{ color: text }}>{template?.footer_text || 'Valid for current academic session'}</div>
    </div>
  );
}

function buildCardHtml(s, template, settings, classMap) {
  const bg = sanitizeCssColor(template?.bg_color, '#1a3c6e');
  const accent = sanitizeCssColor(template?.accent_color, '#f5a623');
  const text = sanitizeCssColor(template?.text_color, '#ffffff');
  const footer = escapeHtml(template?.footer_text || 'Valid for current academic session');
  const schoolName = escapeHtml(template?.header_text || settings?.school_name || 'School Name');
  const safeLogo = sanitizeUrl(settings?.school_logo);
  const safePassport = sanitizeUrl(s.passport_url);
  const logoImg = safeLogo ? `<img src="${escapeHtml(safeLogo)}" style="width:20px;height:20px;object-fit:contain;border-radius:2px;" />` : '';
  const passportImg = safePassport
    ? `<img src="${escapeHtml(safePassport)}" style="width:100%;height:100%;object-fit:cover;" />`
    : `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-size:22px;font-weight:bold;color:${accent};">${escapeHtml((s.full_name || '?').charAt(0).toUpperCase())}</div>`;
  return `
    <div style="width:3.375in;height:2.125in;border-radius:10px;overflow:hidden;display:flex;flex-direction:column;font-family:Arial,sans-serif;background:${bg};flex-shrink:0;">
      <div style="padding:6px 10px;display:flex;align-items:center;gap:6px;background:${accent};">
        ${logoImg}
        <span style="font-weight:bold;font-size:11px;color:${bg};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${schoolName}</span>
      </div>
      <div style="display:flex;flex:1;padding:6px 10px;gap:10px;align-items:center;">
        <div style="width:52px;height:60px;border-radius:6px;overflow:hidden;border:2px solid ${accent};flex-shrink:0;background:rgba(255,255,255,0.2);">
          ${passportImg}
        </div>
        <div style="flex:1;color:${text};">
          <div style="font-weight:bold;font-size:11px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${escapeHtml(s.full_name || '')}</div>
          <div style="font-size:9px;opacity:0.8;margin-top:2px;">Adm: ${escapeHtml(s.admission_number || '')}</div>
          <div style="font-size:9px;opacity:0.8;">${escapeHtml(classMap[s.class_id] || s.section || '')}</div>
          <div style="margin-top:4px;padding:1px 6px;background:${accent};color:${bg};border-radius:99px;font-size:8px;font-weight:bold;display:inline-block;">STUDENT</div>
        </div>
      </div>
      <div style="padding:3px 10px;text-align:center;font-size:8px;opacity:0.6;color:${text};">${footer}</div>
    </div>`;
}

function openCardPrintWindow(cardsHtml, title) {
  printHtmlInIframe(`<!DOCTYPE html><html><head><meta charset="utf-8"/><title>${escapeHtml(title)}</title><style>
    body{margin:0;padding:16px;background:#e5e7eb;}
    .grid{display:flex;flex-wrap:wrap;gap:12px;}
    @page{size:A4;margin:10mm;}
    @media print{body{background:white;padding:4mm;} .grid{gap:8px;}}
  </style></head><body><div class="grid">${cardsHtml}</div></body></html>`);
}

export default function IdCardManager() {
  const [filterClass, setFilterClass] = useState('all');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState(new Set());
  const [showColorEditor, setShowColorEditor] = useState(false);
  const [saving, setSaving] = useState(false);
  const printRef = useRef(null);
  const { settings } = useSchoolSettings();
  const queryClient = useQueryClient();

  const { data: students = [] } = useQuery({ queryKey: ['students'], queryFn: () => base44.entities.Student.list('full_name', 1000), staleTime: 60000 });
  const { data: classes = [] } = useQuery({ queryKey: ['classes'], queryFn: () => base44.entities.Class.list('name', 200), staleTime: 300000 });
  const { data: departments = [] } = useQuery({ queryKey: ['departments'], queryFn: () => base44.entities.Department.list('name', 50), staleTime: 300000 });
  const { data: templates = [], refetch: refetchTemplates } = useQuery({ queryKey: ['card-templates'], queryFn: () => base44.entities.CardTemplate.filter({ type: 'id_card_student' }), staleTime: 60000 });

  const classMap = Object.fromEntries(classes.map(c => [c.id, formatClassName(c)]));
  const deptMap = Object.fromEntries(departments.map(d => [d.id, d.name]));
  const defaultTemplate = templates.find(t => t.is_default) || templates[0];

  // Local color state for editor
  const [colors, setColors] = useState(null);
  const effectiveColors = colors || {
    bg_color: defaultTemplate?.bg_color || '#1a3c6e',
    accent_color: defaultTemplate?.accent_color || '#f5a623',
    text_color: defaultTemplate?.text_color || '#ffffff',
    footer_text: defaultTemplate?.footer_text || 'Valid for current academic session',
  };

  const openColorEditor = () => {
    setColors({
      bg_color: defaultTemplate?.bg_color || '#1a3c6e',
      accent_color: defaultTemplate?.accent_color || '#f5a623',
      text_color: defaultTemplate?.text_color || '#ffffff',
      footer_text: defaultTemplate?.footer_text || 'Valid for current academic session',
    });
    setShowColorEditor(true);
  };

  const saveColors = async () => {
    setSaving(true);
    try {
      if (defaultTemplate?.id) {
        await base44.entities.CardTemplate.update(defaultTemplate.id, { ...colors, is_default: true });
      } else {
        await base44.entities.CardTemplate.create({ name: 'Default Student ID', type: 'id_card_student', is_default: true, ...colors });
      }
      await refetchTemplates();
      queryClient.invalidateQueries({ queryKey: ['card-templates'] });
      setShowColorEditor(false);
      toast.success('Card colors saved!');
    } finally {
      setSaving(false);
    }
  };

  // Override template with live editor colors for preview
  const liveTemplate = showColorEditor ? { ...(defaultTemplate || {}), ...effectiveColors } : defaultTemplate;

  const filtered = students.filter(s => {
    const matchClass = filterClass === 'all' || s.class_id === filterClass;
    const matchSearch = !search || s.full_name?.toLowerCase().includes(search.toLowerCase()) || s.admission_number?.toLowerCase().includes(search.toLowerCase());
    return matchClass && matchSearch;
  });

  const toggleSelect = (id) => setSelected(p => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const selectAll = () => setSelected(new Set(filtered.map(s => s.id)));
  const clearAll = () => setSelected(new Set());

  const toGenerate = filtered.filter(s => selected.size === 0 || selected.has(s.id));

  const printCards = () => {
    const cards = toGenerate.map(s => buildCardHtml(s, liveTemplate, settings, classMap)).join('');
    openCardPrintWindow(cards, 'ID Cards');
  };

  const downloadSingleCard = (student) => {
    const card = buildCardHtml(student, defaultTemplate, settings, classMap);
    openCardPrintWindow(card, `${student.full_name} - ID Card`);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3 flex-wrap">
        <div className="relative flex-1 min-w-[160px]">
          <Search className="absolute left-2.5 top-2.5 w-4 h-4 text-muted-foreground" />
          <Input className="pl-8" placeholder="Search students..." value={search} onChange={e => setSearch(e.target.value)} />
        </div>
        <Select value={filterClass} onValueChange={setFilterClass}>
          <SelectTrigger className="w-36"><SelectValue placeholder="All Classes" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All Classes</SelectItem>
            {classes.map(c => <SelectItem key={c.id} value={c.id}>{formatClassName(c)}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="outline" size="sm" onClick={selectAll}>Select All</Button>
        {selected.size > 0 && <Button variant="ghost" size="sm" onClick={clearAll}>Clear ({selected.size})</Button>}
        <Button variant="outline" onClick={openColorEditor}><Palette className="w-4 h-4 mr-2" />Card Colors</Button>
        <Button onClick={printCards}><Printer className="w-4 h-4 mr-2" />Print {selected.size > 0 ? `(${selected.size})` : 'All'}</Button>
      </div>

      {/* Color Editor Panel */}
      {showColorEditor && (
        <div className="bg-card border border-border rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-semibold text-sm text-foreground">Customize Card Colors</h3>
            <button onClick={() => setShowColorEditor(false)} className="text-muted-foreground hover:text-foreground"><X className="w-4 h-4" /></button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="space-y-1.5">
              <Label className="text-xs">Background Color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={effectiveColors.bg_color} onChange={e => setColors(c => ({ ...c, bg_color: e.target.value }))} className="w-9 h-9 rounded border cursor-pointer" />
                <span className="text-xs text-muted-foreground font-mono">{effectiveColors.bg_color}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Accent Color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={effectiveColors.accent_color} onChange={e => setColors(c => ({ ...c, accent_color: e.target.value }))} className="w-9 h-9 rounded border cursor-pointer" />
                <span className="text-xs text-muted-foreground font-mono">{effectiveColors.accent_color}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label className="text-xs">Text Color</Label>
              <div className="flex items-center gap-2">
                <input type="color" value={effectiveColors.text_color} onChange={e => setColors(c => ({ ...c, text_color: e.target.value }))} className="w-9 h-9 rounded border cursor-pointer" />
                <span className="text-xs text-muted-foreground font-mono">{effectiveColors.text_color}</span>
              </div>
            </div>
            <div className="space-y-1.5 col-span-2 sm:col-span-1">
              <Label className="text-xs">Footer Text</Label>
              <Input value={effectiveColors.footer_text} onChange={e => setColors(c => ({ ...c, footer_text: e.target.value }))} className="text-xs h-9" />
            </div>
          </div>
          <div className="flex gap-2">
            <Button size="sm" onClick={saveColors} disabled={saving}>
              <Save className="w-3.5 h-3.5 mr-1.5" />{saving ? 'Saving…' : 'Save Colors'}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => { setColors(null); setShowColorEditor(false); }}>Reset</Button>
          </div>
        </div>
      )}

      {filtered.length === 0 ? (
        <div className="text-center py-12 text-muted-foreground"><CreditCard className="w-10 h-10 mx-auto mb-3 opacity-40" /><p>No students found</p></div>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">Click a card to select/deselect for printing. {selected.size > 0 && <span className="font-medium text-primary">{selected.size} selected</span>}</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {filtered.map(s => (
              <div key={s.id} className="relative group">
                <div onClick={() => toggleSelect(s.id)}
                  className={`cursor-pointer rounded-xl transition-all ${selected.has(s.id) ? 'ring-2 ring-primary ring-offset-2' : 'hover:opacity-90'}`}
                >
                  <StudentIdCard student={s} classMap={classMap} deptMap={deptMap} settings={settings} template={liveTemplate} />
                </div>
                <Button
                  size="icon"
                  variant="secondary"
                  className="absolute top-1.5 right-1.5 h-7 w-7 shadow opacity-0 group-hover:opacity-100 transition-opacity"
                  title="Download this card"
                  onClick={(e) => { e.stopPropagation(); downloadSingleCard(s); }}
                >
                  <Download className="w-3.5 h-3.5" />
                </Button>
              </div>
            ))}
          </div>
        </>
      )}

      {/* Hidden print area */}
      <div ref={printRef} className="hidden">
        {toGenerate.map(s => (
          <StudentIdCard key={s.id} student={s} classMap={classMap} deptMap={deptMap} settings={settings} template={defaultTemplate} />
        ))}
      </div>
    </div>
  );
}