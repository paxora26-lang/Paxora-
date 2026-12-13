// ─────────────────────────────────────────────────────────────────────────
// Shared Gmail sending helpers — used by sendSchoolMessage (batch BCC) and
// aiAgentWrite (single email, called by the school's SuperAgent).
//
// All email goes out through the shared "School Gmail" workspace connector.
// ─────────────────────────────────────────────────────────────────────────

function utf8ToBase64(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function base64UrlEncode(str: string): string {
  return utf8ToBase64(str).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Build an RFC 2822 MIME message with UTF-8 encoded subject + body.
// Recipients go in Bcc so each recipient only sees the sender.
export function buildMime(
  senderEmail: string,
  senderName: string,
  bccList: string[],
  subject: string,
  body: string
): string {
  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(subject)}?=`;
  const encodedBody = utf8ToBase64(body);
  return [
    `From: ${senderName} <${senderEmail}>`,
    `To: ${senderEmail}`,
    `Bcc: ${bccList.join(', ')}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedBody,
  ].join('\r\n');
}

// Build a single-recipient MIME message (To header, no Bcc).
export function buildSingleMime(
  senderEmail: string,
  senderName: string,
  to: string,
  subject: string,
  body: string
): string {
  const encodedSubject = `=?UTF-8?B?${utf8ToBase64(subject)}?=`;
  const encodedBody = utf8ToBase64(body);
  return [
    `From: ${senderName} <${senderEmail}>`,
    `To: ${to}`,
    `Subject: ${encodedSubject}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    encodedBody,
  ].join('\r\n');
}

// Get the shared Gmail connector access token. Returns null if not connected.
export async function getGmailToken(svc: any): Promise<string | null> {
  try {
    const conn = await svc.connectors.getConnection('gmail');
    return conn.accessToken || null;
  } catch {
    return null;
  }
}

// Get the connected Gmail address (required for the From header — Gmail
// rejects messages where From doesn't match the authenticated account).
export async function getSenderEmail(token: string): Promise<string | null> {
  try {
    const profileRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/profile', {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (profileRes.ok) {
      const profile = await profileRes.json();
      if (profile.emailAddress) return profile.emailAddress as string;
    }
  } catch {
    // fall through
  }
  return null;
}

// Send a single email to one recipient via the shared Gmail connector.
// Returns { success, message_id?, error? }.
export async function sendSingleEmail(
  svc: any,
  opts: { to: string; subject: string; body: string; recipientName?: string; senderName?: string }
): Promise<{ success: boolean; message_id?: string; error?: string }> {
  const token = await getGmailToken(svc);
  if (!token) return { success: false, error: 'Gmail not connected' };

  const senderEmail = await getSenderEmail(token);
  if (!senderEmail) return { success: false, error: 'Could not resolve sender Gmail address' };

  const senderName = opts.senderName || senderEmail;
  const greeting = opts.recipientName ? `Dear ${opts.recipientName},\n\n` : '';
  const fullBody = greeting + opts.body;

  const mime = buildSingleMime(senderEmail, senderName, opts.to, opts.subject, fullBody);
  const raw = base64UrlEncode(mime);

  try {
    const sendRes = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ raw }),
    });
    if (sendRes.ok) {
      const data = await sendRes.json();
      return { success: true, message_id: data.id };
    }
    const errText = await sendRes.text();
    return { success: false, error: `Gmail API ${sendRes.status}: ${errText}` };
  } catch (e: any) {
    return { success: false, error: e.message || 'Network error sending email' };
  }
}