// ─────────────────────────────────────────────────────────────────────────
// CENTRALIZED ADMISSION NUMBER GENERATION & VALIDATION
//
// Single source of truth for building and validating globally-unique
// student admission numbers.  Used by:
//   • Manual Student Registration (AddStudent)
//   • CSV Student Import (StudentCsvImport)
//   • Client-side fallback import (clientStudentImport)
//   • Any future bulk import or migration path
//
// Format:
//   Schools WITHOUT branches:           SchoolIdentifier / Suffix         → ACHS/01/2025
//   Schools WITH branches (no section):  SchoolIdentifier + BranchCode / Suffix
//                                                                        → SCHLAGOS/01/2025
//   Schools WITH branches + section:    SchoolIdentifier + BranchCode / Section + Suffix
//                                                                        → SCHLAGOS/A01/2025
//
// The administrator only enters the suffix (e.g. "01/2025").  The prefix
// is ALWAYS generated automatically from the school/branch identifier
// and optional section, guaranteeing globally unique login IDs across
// all schools.
// ─────────────────────────────────────────────────────────────────────────

/**
 * Builds the full admission number from the school identifier, optional
 * branch identifier, optional section, and the user-entered suffix.
 *
 * @param {string} schoolIdentifier  — e.g. "ACHS" (from admin SchoolUser)
 * @param {string|null} branchIdentifier — e.g. "LAGOS" (null for non-branch schools)
 * @param {string} suffix — the admin-entered part, e.g. "01/2025"
 * @param {string|null} [section] - optional branch section letter, e.g. "A"
 * @returns {string} full admission number, e.g. "ACHS/01/2025" or "SCHLAGOS/A01/2025"
 */
export function generateAdmissionNumber(schoolIdentifier, branchIdentifier, suffix, section) {
  const cleanSuffix = String(suffix || '').trim();
  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const branch = String(branchIdentifier || '').trim().toUpperCase();
  const sec = String(section || '').trim().toUpperCase();

  // For branch schools, combine school identifier + branch code.
  // For non-branch schools, use just the school identifier.
  const prefix = branch ? school + branch : school;

  // If a section is provided, insert it between the prefix/slash and the suffix.
  return `${prefix}/${sec}${cleanSuffix}`;
}

/**
 * Normalizes a CSV admission-number value to its full form, prepending the
 * school/branch prefix (and optional section) ONLY when it isn't already present.
 *
 * Accepts either the suffix alone ("01/2021"), the suffix with section
 * ("A01/2021"), or the full admission number ("SCHLAGOS/A01/2021") from the
 * CSV.  This prevents double-prefixing while still auto-prepending for
 * suffix-only entries.
 *
 * @param {string} schoolIdentifier  — e.g. "SCH" (from admin SchoolUser)
 * @param {string|null} branchIdentifier — e.g. "LAGOS" (null for non-branch schools)
 * @param {string} value — the CSV cell value (suffix, suffix+section, or full admission number)
 * @param {string|null} [section] - optional branch section letter, e.g. "A"
 * @returns {string} the final, normalized admission number
 */
export function normalizeAdmissionNumber(schoolIdentifier, branchIdentifier, value, section) {
  const raw = String(value || '').trim();
  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const branch = String(branchIdentifier || '').trim().toUpperCase();
  const sec = String(section || '').trim().toUpperCase();
  const prefix = branch ? school + branch : school;
  const prefixWithSlash = prefix + '/';

  // Already starts with the expected prefix (case-insensitive)?  Normalize
  // the prefix casing but preserve the rest exactly as entered.
  if (raw.toUpperCase().startsWith(prefixWithSlash)) {
    return prefixWithSlash + raw.slice(prefixWithSlash.length);
  }

  // Otherwise, auto-prepend the prefix + section.
  return prefixWithSlash + sec + raw;
}

/**
 * Returns the admission-number prefix that should be displayed in the UI
 * as a read-only badge before the suffix input.
 *
 * @param {string} schoolIdentifier
 * @param {string|null} branchIdentifier
 * @param {string|null} [section] - optional branch section letter
 * @returns {string} e.g. "ACHS/" or "SCHLAGOS/" or "SCHLAGOS/A"
 */
export function getAdmissionPrefix(schoolIdentifier, branchIdentifier, section) {
  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const branch = String(branchIdentifier || '').trim().toUpperCase();
  const sec = String(section || '').trim().toUpperCase();
  const prefix = branch ? school + branch : school;
  return sec ? `${prefix}/${sec}` : `${prefix}/`;
}

/**
 * Centralized validation — parses a full admission number and validates it
 * against the school's configured branches and their sections.
 *
 * Used by both manual entry and bulk import so they can never disagree.
 *
 * @param {string} fullAdm — the full admission number, e.g. "SCHLAGOS/A01/2025"
 * @param {string} schoolIdentifier — e.g. "SCH"
 * @param {Array} branches — the school's configured branches (from Branch entity)
 * @returns {{ valid: boolean, error: string|null, branch: object|null, section: string|null, suffix: string|null }}
 */
export function validateAdmissionNumber(fullAdm, schoolIdentifier, branches) {
  const adm = String(fullAdm || '').trim();
  if (!adm) {
    return { valid: false, error: 'Admission number is required', branch: null, section: null, suffix: null };
  }

  const school = String(schoolIdentifier || '').trim().toUpperCase();
  const admUpper = adm.toUpperCase();

  // ── Try to match a branch prefix ──────────────────────────────
  // Sort branches by identifier length descending so longer identifiers
  // are matched first (prevents partial matches).
  const sortedBranches = [...(branches || [])].sort((a, b) =>
    String(b.branch_identifier || '').length - String(a.branch_identifier || '').length
  );

  let matchedBranch = null;
  let remaining = null;

  for (const branch of sortedBranches) {
    const branchId = String(branch.branch_identifier || '').trim().toUpperCase();
    if (!branchId) continue;
    const prefix = school + branchId + '/';
    if (admUpper.startsWith(prefix)) {
      matchedBranch = branch;
      remaining = adm.slice(prefix.length); // preserve original casing of suffix
      break;
    }
  }

  // ── If no branch matched, check school-only prefix (no branches) ──
  if (!matchedBranch) {
    const prefix = school + '/';
    if (admUpper.startsWith(prefix)) {
      remaining = adm.slice(prefix.length);
    } else {
      return {
        valid: false,
        error: `Admission number must start with the school prefix "${school}/"`,
        branch: null,
        section: null,
        suffix: null,
      };
    }
  }

  // ── Extract section from the remaining part ───────────────────
  let section = null;
  let suffix = remaining;

  // The section letter (if present) is the first character of the remaining
  // part.  It comes from the Class's section_letter field, not from a branch
  // config — so we extract it if it looks like a section letter (single
  // uppercase letter followed by a digit) but don't validate it against a
  // predefined list.
  if (matchedBranch) {
    const firstChar = String(remaining || '').charAt(0).toUpperCase();
    const rest = String(remaining).slice(1);
    if (firstChar && /[A-Z]/.test(firstChar) && rest && /^\d/.test(rest)) {
      section = firstChar;
      suffix = rest;
    }
  }

  if (!suffix) {
    return {
      valid: false,
      error: 'Admission number is missing the student number/year part',
      branch: matchedBranch,
      section,
      suffix: null,
    };
  }

  return { valid: true, error: null, branch: matchedBranch, section, suffix };
}

/**
 * Flexible admission-number matching — tries multiple strategies to match
 * a CSV-entered value against a list of students.
 *
 * Accepts:
 *   • Full admission number:  "ACHS/01/2025" or "SCHLAGOS/A01/2025"
 *   • Suffix with section:    "A01/2025"
 *   • Suffix only:            "01/2025"
 *   • With leading slash:     "/01/2025"
 *
 * Strategy:
 *   1. Exact match (case-insensitive)
 *   2. Strip leading slashes, try exact match
 *   3. Suffix match — student's admission number ends with "/{value}"
 *   4. If multiple matches and a class is provided, disambiguate by class_id
 *
 * @param {string} admValue — the CSV cell value
 * @param {Array} students — student records with admission_number and class_id
 * @param {string|null} [classId] - optional Class.id to disambiguate
 * @returns {object|null} the matched student, or null if not found / ambiguous
 */
export function findStudentByAdmissionNumber(admValue, students, classId) {
  const raw = String(admValue || '').trim();
  if (!raw || !students || !students.length) return null;

  const lower = raw.toLowerCase();

  // 1. Exact match
  let match = students.find(
    (s) => String(s.admission_number || '').trim().toLowerCase() === lower
  );
  if (match) return match;

  // 2. Strip leading slashes, try exact match
  const stripped = raw.replace(/^\/+/, '').trim().toLowerCase();
  match = students.find(
    (s) => String(s.admission_number || '').trim().toLowerCase() === stripped
  );
  if (match) return match;

  // 3. Suffix match — student's admission number ends with "/{stripped}"
  let suffixMatches = students.filter((s) => {
    const full = String(s.admission_number || '').trim().toLowerCase();
    return full.endsWith('/' + stripped);
  });

  // 4. If class provided, narrow by class_id
  if (classId && suffixMatches.length > 1) {
    const byClass = suffixMatches.filter((s) => s.class_id === classId);
    if (byClass.length === 1) return byClass[0];
  }

  if (suffixMatches.length === 1) return suffixMatches[0];

  // 5. Try without leading slash separator (broader suffix match)
  if (suffixMatches.length === 0) {
    const broadMatches = students.filter((s) => {
      const full = String(s.admission_number || '').trim().toLowerCase();
      return full.endsWith(stripped) && full !== stripped;
    });
    if (classId && broadMatches.length > 1) {
      const byClass = broadMatches.filter((s) => s.class_id === classId);
      if (byClass.length === 1) return byClass[0];
    }
    if (broadMatches.length === 1) return broadMatches[0];
  }

  return null;
}