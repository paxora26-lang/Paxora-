// ── Login domain helpers ──────────────────────────────────────────────
// The login domain is always generated from the school's identifier:
//   Lowercase(identifier) + ".com"  →  e.g. "PHI" → "@phi.com"
// Invalid characters are stripped and spaces trimmed so the domain is
// always safe to append to a username.

export function generateDomain(identifier) {
  if (!identifier) return '';
  const cleaned = String(identifier).toLowerCase().trim().replace(/[^a-z0-9]/g, '');
  if (!cleaned) return '';
  return `@${cleaned}.com`;
}

// Build the complete login_id from a username + school identifier.
// The username is lowercased to match the platform's normalized login_ids.
export function buildLoginId(username, identifier) {
  const domain = generateDomain(identifier);
  const u = String(username || '').trim().toLowerCase();
  if (!u || !domain) return '';
  return `${u}${domain}`;
}

// Split a stored login_id (e.g. "teacher@phi.com") into its username + domain
// parts so edit forms can show the username as editable and the domain
// as read-only.
export function splitLoginId(loginId) {
  const value = String(loginId || '').trim();
  const atIndex = value.indexOf('@');
  if (atIndex === -1) return { username: value, domain: '' };
  return { username: value.slice(0, atIndex), domain: value.slice(atIndex) };
}