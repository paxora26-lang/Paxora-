/**
 * HTML escaping, DOMPurify rich-text sanitization, safe URL sanitization,
 * and iframe-based printing utilities.
 * Prevents XSS when interpolating user/school fields into print/certificate HTML
 * or rendering formatted educational content.
 */

import DOMPurify from 'dompurify';

const ESCAPE_MAP = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (ch) => ESCAPE_MAP[ch]);
}

const ALLOWED_TAGS = [
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's',
  'h1', 'h2', 'h3', 'h4', 'ul', 'ol', 'li',
  'blockquote', 'code', 'pre', 'a', 'span',
];

const ALLOWED_ATTR = ['href', 'target', 'rel', 'class'];

export function sanitizeHtml(dirtyHtml) {
  if (dirtyHtml === null || dirtyHtml === undefined) return '';
  const raw = String(dirtyHtml);
  if (!raw.trim()) return '';

  // Works both in browser DOM and Node (when DOMPurify has a window/fallback)
  if (typeof DOMPurify?.sanitize === 'function' && typeof window !== 'undefined') {
    const clean = DOMPurify.sanitize(raw, {
      ALLOWED_TAGS,
      ALLOWED_ATTR,
      ALLOW_DATA_ATTR: false,
      FORBID_TAGS: ['script', 'style', 'iframe', 'object', 'embed', 'form', 'svg', 'math'],
      FORBID_ATTR: ['onerror', 'onload', 'onclick', 'onmouseover', 'onfocus', 'style'],
    });
    return clean;
  }

  // Defensive fallback sanitizer when running outside browser DOM (e.g., Node unit tests)
  return raw
    .replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math)[^>]*\/?>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, '$1=""');
}

export function stripHtmlToText(html) {
  if (!html) return '';
  return String(html).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

const SAFE_IMAGE_DATA_RE = /^data:image\/(jpeg|jpg|png|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

export function sanitizeUrl(url) {
  if (!url || typeof url !== 'string') return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('//')) return '';
  if (trimmed.startsWith('/')) return trimmed;
  if (SAFE_IMAGE_DATA_RE.test(trimmed)) return trimmed;
  try {
    const parsed = new URL(trimmed, 'https://placeholder.invalid');
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return trimmed;
    }
  } catch {
    return '';
  }
  return '';
}

export function sanitizeCssColor(color, fallback = '#1a3c6e') {
  if (!color || typeof color !== 'string') return fallback;
  const trimmed = color.trim();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(trimmed)) return trimmed;
  if (/^(rgb|hsl)a?\(\s*[\d.,%\s]+\)$/i.test(trimmed)) return trimmed;
  if (/^[a-z]{3,20}$/i.test(trimmed)) return trimmed;
  return fallback;
}

export function printHtmlInIframe(fullHtmlDocument) {
  if (typeof document === 'undefined') return;
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;pointer-events:none;';
  document.body.appendChild(iframe);

  const win = iframe.contentWindow;
  if (!win) {
    iframe.remove();
    return;
  }

  const doc = win.document;
  doc.open();
  doc.write(fullHtmlDocument);
  doc.close();
  win.focus();

  const imgs = Array.from(doc.querySelectorAll('img'));
  const pending = imgs.filter((img) => !(img.complete && img.naturalWidth > 0));
  let printed = false;

  const triggerPrint = () => {
    if (printed) return;
    printed = true;
    try {
      win.print();
    } finally {
      setTimeout(() => {
        if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
      }, 2000);
    }
  };

  if (pending.length === 0) {
    setTimeout(triggerPrint, 350);
  } else {
    let done = 0;
    const onDone = () => {
      done += 1;
      if (done >= pending.length) setTimeout(triggerPrint, 250);
    };
    pending.forEach((img) => {
      img.addEventListener('load', onDone, { once: true });
      img.addEventListener('error', onDone, { once: true });
    });
    setTimeout(triggerPrint, 4000);
  }
}
