// ─────────────────────────────────────────────────────────────────────────
// Centralized CSV utilities for the multi-tenant SaaS architecture.
//
// Shared by all CSV Import and Export modules:
//   • Robust CSV parsing (handles quoted fields, commas, newlines)
//   • Field validators (email, phone, date, gender)
//   • Branch-aware template generators (students, staff, parents)
//   • Import report generation (downloadable CSV)
//   • Audit logging (writes ImportExportLog records)
//
// Every function here is pure — no React hooks — so it can be used
// from any component or utility module without prop-drilling.
// ─────────────────────────────────────────────────────────────────────────

import { base44 } from '@/api/base44Client';
import { csvEscape, buildCsv, downloadCsv } from '@/lib/csvExport';

// ── CSV Parsing ───────────────────────────────────────────────────────────

/**
 * Parses a CSV string into { headers, rows }.
 * Handles quoted fields containing commas and embedded quotes.
 */
export function parseCsvText(text) {
  if (!text || !text.trim()) return { headers: [], rows: [] };

  // Strip BOM that Excel/Windows may prepend
  let csv = text;
  if (csv.charCodeAt(0) === 0xFEFF) csv = csv.slice(1);

  // ── Proper RFC-4180 CSV parser ──────────────────────────────────────
  // Handles: quoted fields containing commas, newlines, and escaped
  // double-quotes ("").  Does NOT pre-split on \n so multi-line quoted
  // fields are preserved correctly.
  const records = [];
  let cur = '';
  let inQ = false;
  let row = [];

  for (let i = 0; i < csv.length; i++) {
    const ch = csv[i];
    if (inQ) {
      if (ch === '"') {
        if (csv[i + 1] === '"') { cur += '"'; i++; } // escaped quote
        else { inQ = false; }
      } else {
        cur += ch;
      }
    } else {
      if (ch === '"') {
        inQ = true;
      } else if (ch === ',') {
        row.push(cur);
        cur = '';
      } else if (ch === '\n') {
        row.push(cur);
        records.push(row);
        row = [];
        cur = '';
      } else if (ch === '\r') {
        // skip — handled by \n
      } else {
        cur += ch;
      }
    }
  }
  // Flush the last field/row
  if (cur !== '' || row.length > 0) {
    row.push(cur);
    records.push(row);
  }

  // Drop completely empty rows
  const nonEmpty = records.filter((r) => r.some((c) => c.trim() !== ''));
  if (nonEmpty.length < 1) return { headers: [], rows: [] };

  const headers = nonEmpty[0].map((h) => h.trim().toLowerCase().replace(/\s+/g, '_'));
  const rows = nonEmpty.slice(1).map((rowArr) =>
    Object.fromEntries(headers.map((h, i) => [h, (rowArr[i] ?? '').trim()]))
  );

  return { headers, rows };
}

// ── Validation Helpers ─────────────────────────────────────────────────────

export function isValidEmail(email) {
  if (!email?.trim()) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

export function isValidPhone(phone) {
  if (!phone?.trim()) return false;
  // Accept international and local formats: +234..., 0803..., etc.
  return /^[+]?[\d\s\-()]{7,}$/.test(phone.trim());
}

export function isValidDate(dateStr) {
  if (!dateStr?.trim()) return false;
  const d = new Date(dateStr.trim());
  return !isNaN(d.getTime());
}

export function normalizeGender(v) {
  if (!v?.trim()) return null;
  const g = v.trim().toLowerCase();
  if (g === 'm' || g === 'male') return 'Male';
  if (g === 'f' || g === 'female') return 'Female';
  return null;
}

export const SECTIONS = ['Primary', 'Junior Secondary', 'Senior Secondary'];

// ── Template Generators (branch-aware) ────────────────────────────────────

function triggerDownload(csv, filename) {
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function downloadStudentTemplate(hasBranches) {
  if (hasBranches) {
    const csv = buildCsv(
      ['full_name', 'admission_number', 'branch', 'section', 'class_name', 'department', 'email', 'password'],
      [
        { full_name: 'John Doe', admission_number: '01/2025', branch: 'Main', section: 'Primary', class_name: 'Primary 1', department: '', email: '', password: 'mypassword' },
        { full_name: 'Jane Smith', admission_number: '01/2025', branch: 'North', section: 'Junior Secondary', class_name: 'JSS1', department: '', email: '', password: 'mypassword' },
        { full_name: 'Alice Brown', admission_number: '02/2025', branch: 'South', section: 'Senior Secondary', class_name: 'SSS1', department: 'Science', email: '', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'students_import_template.csv');
  } else {
    const csv = buildCsv(
      ['full_name', 'admission_number', 'section', 'class_name', 'department', 'email', 'password'],
      [
        { full_name: 'John Doe', admission_number: '01/2025', section: 'Primary', class_name: 'Primary 1', department: '', email: '', password: 'mypassword' },
        { full_name: 'Jane Smith', admission_number: '02/2025', section: 'Junior Secondary', class_name: 'JSS1', department: '', email: '', password: 'mypassword' },
        { full_name: 'Alice Brown', admission_number: '03/2025', section: 'Senior Secondary', class_name: 'SSS1', department: 'Science', email: '', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'students_import_template.csv');
  }
}

export function downloadStaffTemplate(hasBranches) {
  // NOTE: staff log in with a username + the school's auto-generated domain
  // (e.g. "ade.johnson@phi.com"), matching the Add Staff form.  Only the
  // username is imported — the domain is appended server-side.
  if (hasBranches) {
    const csv = buildCsv(
      ['full_name', 'username', 'branch', 'department', 'assigned_class', 'gmail', 'password'],
      [
        { full_name: 'Mrs. Ade Johnson', username: 'ade.johnson', branch: 'Main', department: 'Science', assigned_class: '', gmail: '', password: 'mypassword' },
        { full_name: 'Mr. Bola Ige', username: 'bola.ige', branch: 'North', department: '', assigned_class: 'JSS1', gmail: 'bola.ige@gmail.com', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'staff_import_template.csv');
  } else {
    const csv = buildCsv(
      ['full_name', 'username', 'department', 'assigned_class', 'gmail', 'password'],
      [
        { full_name: 'Mrs. Ade Johnson', username: 'ade.johnson', department: 'Science', assigned_class: '', gmail: '', password: 'mypassword' },
        { full_name: 'Mr. Bola Ige', username: 'bola.ige', department: '', assigned_class: 'JSS1', gmail: 'bola.ige@gmail.com', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'staff_import_template.csv');
  }
}

export function downloadParentTemplate(hasBranches) {
  // NOTE: parents log in with a username + the school's auto-generated domain
  // (e.g. "obanigba@phi.com"), matching the Add Parent form.  Only the
  // username is imported — the domain is appended server-side.
  if (hasBranches) {
    const csv = buildCsv(
      ['full_name', 'username', 'phone', 'branch', 'student_admission_numbers', 'student_classes', 'gmail', 'password'],
      [
        { full_name: 'Mr. Obanigba', username: 'obanigba', phone: '08034882719', branch: 'Main', student_admission_numbers: '01/2025', student_classes: 'Grade 7 A', gmail: '', password: 'mypassword' },
        { full_name: 'Mrs. Fasipe', username: 'fasipe', phone: '09051337233', branch: 'North', student_admission_numbers: 'A01/2025|B02/2025', student_classes: 'Grade 8 B|Grade 9 A', gmail: 'fasipe@gmail.com', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'parents_import_template.csv');
  } else {
    const csv = buildCsv(
      ['full_name', 'username', 'phone', 'student_admission_numbers', 'student_classes', 'gmail', 'password'],
      [
        { full_name: 'Mr. Obanigba', username: 'obanigba', phone: '08034882719', student_admission_numbers: '01/2025', student_classes: 'Grade 7 A', gmail: '', password: 'mypassword' },
        { full_name: 'Mrs. Fasipe', username: 'fasipe', phone: '09051337233', student_admission_numbers: '02/2025|03/2025', student_classes: 'Grade 8 B|Grade 9 A', gmail: 'fasipe@gmail.com', password: 'mypassword' },
      ]
    );
    triggerDownload(csv, 'parents_import_template.csv');
  }
}

// ── Import Report Generation ──────────────────────────────────────────────

/**
 * Generates and downloads a professional CSV import report.
 * @param {{ result: any, metadata: any }} params
 */
export function downloadImportReport({ result, metadata }) {
  const { success = 0, failed = 0, totalRows = 0, failedRows = [], duplicateRows = 0, warnings = [] } = result;
  const { module, schoolName, schoolIdentifier, branchName, importedBy } = metadata;
  const date = metadata.date || new Date();
  const successRate = totalRows > 0 ? Math.round((success / totalRows) * 100) : 0;

  const lines = [];
  lines.push('=== IMPORT REPORT ===');
  lines.push(`Module,${csvEscape(module)}`);
  lines.push(`School,${csvEscape(schoolName || '')}${schoolIdentifier ? ' (' + schoolIdentifier + ')' : ''}`);
  if (branchName) lines.push(`Branch,${csvEscape(branchName)}`);
  lines.push(`Imported By,${csvEscape(importedBy || '')}`);
  lines.push(`Date,${date.toLocaleDateString()}`);
  lines.push(`Time,${date.toLocaleTimeString()}`);
  lines.push('');
  lines.push('=== SUMMARY ===');
  lines.push(`Total Rows,${totalRows}`);
  lines.push(`Rows Imported,${success}`);
  lines.push(`Rows Skipped,${failed}`);
  lines.push(`Duplicate Rows,${duplicateRows}`);
  lines.push(`Success Rate,${successRate}%`);
  lines.push('');
  if (warnings.length > 0) {
    lines.push('=== WARNINGS ===');
    warnings.forEach((w) => lines.push(`-,${csvEscape(w)}`));
    lines.push('');
  }
  if (failedRows.length > 0) {
    lines.push('=== SKIPPED RECORDS ===');
    lines.push('Row,Record,Reason');
    failedRows.forEach((r) => {
      const record = r.full_name || r.name || r.email || '\u2014';
      lines.push(`${r._rowNum},${csvEscape(record)},${csvEscape(r._failReason || '')}`);
    });
  }

  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `import_report_${module}_${date.toISOString().split('T')[0]}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

// ── Audit Logging ──────────────────────────────────────────────────────────

/**
 * Writes an ImportExportLog audit record.
 * Never throws — audit logging must not break the actual operation.
 *
 * @param {object} params
 * @param {string} params.operationType - 'import' | 'export'
 * @param {string} params.module - 'students' | 'staff' | 'parents' | ...
 * @param {number} params.recordsTotal
 * @param {number} [params.recordsImported]
 * @param {number} [params.recordsSkipped]
 * @param {number} [params.recordsExported]
 * @param {string} params.result - 'success' | 'partial' | 'failed' | 'rejected'
 * @param {string} [params.errorSummary]
 * @param {object} [params.filtersApplied]
 * @param {string} [params.fileFormat] - 'csv' | 'json'
 * @param {object} [params.user] - { full_name, role }
 * @param {string} [params.schoolIdentifier]
 * @param {string} [params.branchId]
 * @param {string} [params.branchName]
 */
export async function logImportExport({
  operationType,
  module,
  recordsTotal,
  recordsImported = 0,
  recordsSkipped = 0,
  recordsExported = 0,
  result,
  errorSummary = '',
  filtersApplied = null,
  fileFormat = 'csv',
  user = null,
  schoolIdentifier = '',
  branchId = null,
  branchName = null,
}) {
  try {
    await base44.entities.ImportExportLog.create({
      operation_type: operationType,
      module,
      school_identifier: schoolIdentifier || '',
      branch_id: branchId || null,
      branch_name: branchName || null,
      user_name: user?.full_name || '',
      user_role: user?.role || '',
      records_total: recordsTotal,
      records_imported: recordsImported,
      records_skipped: recordsSkipped,
      records_exported: recordsExported,
      result,
      error_summary: errorSummary,
      filters_applied: filtersApplied,
      file_format: fileFormat,
      operation_time: new Date().toISOString(),
    });
  } catch (e) {
    // Audit logging must never break the actual operation.
    console.warn('Failed to log import/export audit entry:', e?.message);
  }
}

// Re-export the core CSV helpers for convenience
export { csvEscape, buildCsv, downloadCsv };