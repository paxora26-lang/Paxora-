/**
 * Formats a class name with its section letter.
 * e.g. { name: 'JSS 1', section_letter: 'A' } → 'JSS 1 A'
 *      { name: 'Grade 9', section_letter: '' }  → 'Grade 9'
 */
export function formatClassName(cls) {
  if (!cls) return '';
  const name = cls.name || '';
  const letter = cls.section_letter ? ` ${cls.section_letter}` : '';
  return `${name}${letter}`;
}

/**
 * Computes a sortable key for a class based on educational stage, level, and section.
 * Handles common naming schemes: JSS 1/2/3, SS 1/2/3, Grade 1-12, Primary 1-6,
 * Basic 1-9, Nursery, KG, etc. Within a stage, classes sort by numeric level
 * then by section letter (A before B before C).
 */
function classSortKey(cls) {
  const name = (cls?.name || '').trim();
  const upper = name.toUpperCase().replace(/\s+/g, ' ');
  const letter = (cls?.section_letter || '').trim().toUpperCase();
  const numMatch = upper.match(/(\d+)/);
  const num = numMatch ? parseInt(numMatch[1], 10) : 0;

  let stage = 5; // default: unknown stage sorts between primary and senior
  let level = num;

  if (/(PRE[\s-]?NURS|CRECHE|PLAYGROUP|DAYCARE)/.test(upper)) {
    stage = 0;
  } else if (/^NURS/.test(upper)) {
    stage = 1;
  } else if (/^(KG|KINDERGARTEN|PRE[\s-]?K)/.test(upper)) {
    stage = 2;
  } else if (/^PRIMARY/.test(upper)) {
    stage = 3;
  } else if (/^(JSS|JUNIOR|JHS)/.test(upper)) {
    stage = 4;
  } else if (/^(SSS|SS|SENIOR|SHS)/.test(upper)) {
    stage = 6;
  } else if (/^(GRADE|YEAR|BASIC)/.test(upper)) {
    // Grade / Year / Basic — stage depends on the number
    if (num <= 6) stage = 3;
    else if (num <= 9) stage = 4;
    else stage = 6;
  }

  return [stage, level, letter, name];
}

/**
 * Returns a new array of classes sorted in educational order:
 * stage (Pre-Nursery → Nursery → KG → Primary → JSS → SS) then level
 * (1 before 2 before 3) then section letter (A before B before C).
 */
export function sortClasses(classes) {
  return [...classes].sort((a, b) => {
    const ka = classSortKey(a);
    const kb = classSortKey(b);
    for (let i = 0; i < ka.length; i++) {
      if (ka[i] !== kb[i]) return ka[i] < kb[i] ? -1 : 1;
    }
    return 0;
  });
}