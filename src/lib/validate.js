/**
 * Field-level validation helpers used across all forms.
 * Returns { valid: boolean, errors: { [fieldName]: string } }
 */

export function validateRequired(value, label) {
  if (value === null || value === undefined) return `${label} is required`;
  if (typeof value === 'string' && !value.trim()) return `${label} is required`;
  return null;
}

/**
 * @param {any} value
 * @param {string} label
 * @param {{ min?: number, max?: number }} [bounds]
 */
export function validateNumber(value, label, { min, max } = {}) {
  const n = parseFloat(value);
  if (isNaN(n)) return `${label} must be a valid number`;
  if (min !== undefined && n < min) return `${label} must be at least ${min}`;
  if (max !== undefined && n > max) return `${label} must be at most ${max}`;
  return null;
}

export function validateEmail(value) {
  if (!value || !value.trim()) return null; // email often optional
  const re = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!re.test(value.trim())) return 'Email address is not valid';
  return null;
}

export function validateDate(value, label) {
  if (!value) return null; // dates are often optional
  const d = new Date(value);
  if (isNaN(d.getTime())) return `${label} is not a valid date`;
  return null;
}

/**
 * Run a schema of validators and return { valid, errors }.
 * schema = { fieldName: [{ validator: fn, args }] }
 *
 * Quick usage:
 *   const { valid, errors } = runValidation({
 *     student_id: validateRequired(form.student_id, 'Student'),
 *     amount_due: validateNumber(form.amount_due, 'Amount due', { min: 1 }),
 *   });
 */
export function runValidation(errorsMap) {
  /** @type {Record<string, string>} */
  const errors = {};
  for (const [field, msg] of Object.entries(errorsMap)) {
    if (msg) errors[field] = msg;
  }
  return { valid: Object.keys(errors).length === 0, errors };
}