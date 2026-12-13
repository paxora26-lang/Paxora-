import { escapeHtml } from '@/lib/htmlUtils';

/**
 * Prints the result template perfectly on A4.
 * Uses a hidden iframe approach which works reliably on both desktop and mobile.
 */
export function downloadResultPdf(element, filename = 'progress-report.pdf') {
  if (!element) return;

  // Collect all inline styles from the document
  const styles = Array.from(document.styleSheets)
    .map(sheet => {
      try {
        return Array.from(sheet.cssRules).map(r => r.cssText).join('\n');
      } catch {
        return sheet.href ? `@import url("${sheet.href}");` : '';
      }
    })
    .join('\n');

  const content = element.innerHTML;

  // Create a hidden iframe — works on mobile Safari/Chrome unlike window.open
  const iframe = document.createElement('iframe');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;opacity:0;';
  document.body.appendChild(iframe);

  const doc = iframe.contentWindow.document;
  doc.open();
  doc.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8"/>
  <meta name="viewport" content="width=device-width,initial-scale=1"/>
  <title>${escapeHtml(String(filename).replace('.pdf', ''))}</title>
  <style>
    ${styles}

    @page {
      size: A4 portrait;
      margin: 8mm;
    }

    *, *::before, *::after {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      color-adjust: exact !important;
    }

    html, body {
      margin: 0;
      padding: 0;
      background: white;
    }

    /* Override the @media print CSS from index.css which uses
       position:absolute; inset:0 — that breaks printing in an iframe
       because the containing block is 0x0, making the template invisible.
       These overrides force the template into normal flow. */
    @media screen, print {
      body * { visibility: visible !important; }
      .result-template {
        position: relative !important;
        inset: auto !important;
        width: 100% !important;
        max-width: 100% !important;
        min-height: auto !important;
        box-sizing: border-box !important;
        visibility: visible !important;
      }
      .result-template * { visibility: visible !important; }
    }
  </style>
</head>
<body>${content}</body>
</html>`);
  doc.close();

  iframe.contentWindow.focus();

  // Wait for all images (signature, stamp, logo, passport) to finish
  // loading before printing — prevents broken/empty image spaces in the PDF.
  const win = iframe.contentWindow;
  const imgs = Array.from(win.document.querySelectorAll('img'));
  const loaded = imgs.filter(img => img.complete && img.naturalWidth > 0);
  const pending = imgs.filter(img => !(img.complete && img.naturalWidth > 0));

  const printNow = () => {
    win.print();
    setTimeout(() => {
      if (iframe.parentNode) iframe.parentNode.removeChild(iframe);
    }, 2000);
  };

  if (pending.length === 0) {
    // All images already loaded — small render delay then print.
    setTimeout(printNow, 500);
  } else {
    let done = 0;
    const onImgDone = () => { done++; if (done >= pending.length) setTimeout(printNow, 300); };
    pending.forEach(img => {
      img.addEventListener('load', onImgDone, { once: true });
      img.addEventListener('error', onImgDone, { once: true });
    });
    // Failsafe: never wait longer than 4s for slow/failed images.
    setTimeout(() => { if (done < pending.length) printNow(); }, 4000);
  }
}