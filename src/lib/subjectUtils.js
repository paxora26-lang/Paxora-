/**
 * Returns subjects relevant to a class based on its section.
 * Sections: Primary | Junior Secondary | Senior Secondary
 * Subject sections: Primary | Junior Secondary | Senior Secondary | All Secondary | Both
 */
export function getRelevantSubjects(subjects, classObj, sampleStudent) {
  if (!classObj) return [];
  const classSection = classObj.section;
  return subjects.filter(sub => {
    if (sub.is_active === false) return false;
    const s = sub.section;
    if (s === 'Both') return true; // applies to all
    if (s === 'All Secondary') return classSection === 'Junior Secondary' || classSection === 'Senior Secondary';
    if (s === classSection) {
      return true;
    }
    // Legacy support: old "Secondary" section maps to both junior & senior
    if (s === 'Secondary') return classSection === 'Junior Secondary' || classSection === 'Senior Secondary';
    return false;
  });
}

/**
 * Checks whether a single subject applies to a given section and optional student departmentId.
 */
export function isSubjectRelevant(subject, section, departmentId = null) {
  if (!subject || subject.is_active === false) return false;
  const s = subject.section;
  const sectionMatch =
    s === 'Both' ||
    s === section ||
    ((s === 'All Secondary' || s === 'Secondary') &&
      (section === 'Junior Secondary' || section === 'Senior Secondary'));
  if (!sectionMatch) return false;

  const deptIds = Array.isArray(subject.department_ids) ? subject.department_ids.filter(Boolean) : [];
  if (deptIds.length > 0) {
    return !!departmentId && deptIds.includes(departmentId);
  }
  if (subject.department_id) {
    return !!departmentId && subject.department_id === departmentId;
  }
  return true;
}

export const SECTION_COLOR = {
  'Primary': 'bg-green-100 text-green-700',
  'Junior Secondary': 'bg-blue-100 text-blue-700',
  'Senior Secondary': 'bg-purple-100 text-purple-700',
  'Secondary': 'bg-indigo-100 text-indigo-700',
};