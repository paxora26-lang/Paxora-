// Converts a hex color (#rgb or #rrggbb) to [h, s, l] numbers.
function hexToHsl(hex) {
  if (!hex || typeof hex !== 'string') return null;
  let h = hex.replace('#', '').trim();
  if (h.length === 3) {
    h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
  }
  if (h.length !== 6 || !/^[0-9a-fA-F]{6}$/.test(h)) return null;
  let r = parseInt(h.slice(0, 2), 16) / 255;
  let g = parseInt(h.slice(2, 4), 16) / 255;
  let b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let hue = 0;
  let sat = 0;
  const light = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    sat = light > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r: hue = (g - b) / d + (g < b ? 6 : 0); break;
      case g: hue = (b - r) / d + 2; break;
      case b: hue = (r - g) / d + 4; break;
    }
    hue /= 6;
  }
  return [Math.round(hue * 360), Math.round(sat * 100), Math.round(light * 100)];
}

/**
 * Apply brand theme colors as CSS variables on the document root.
 * Pass null/empty to clear and fall back to the stylesheet defaults.
 */
export function applyThemeColor(primaryHex, secondaryHex) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;

  const apply = (hex, vars) => {
    const hsl = hexToHsl(hex);
    if (hsl) {
      const value = `${hsl[0]} ${hsl[1]}% ${hsl[2]}%`;
      vars.forEach((v) => root.style.setProperty(v, value));
    } else {
      vars.forEach((v) => root.style.removeProperty(v));
    }
  };

  apply(primaryHex, ['--primary', '--ring', '--accent-foreground', '--sidebar-primary', '--chart-1']);
  apply(secondaryHex, ['--secondary', '--chart-2']);

  // Sync the browser/OS chrome (status bar / WebView title bar) to the school's
  // primary brand color so the notch area blends with the portal header.
  if (primaryHex) {
    let meta = document.querySelector('meta[name="theme-color"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'theme-color');
      document.head.appendChild(meta);
    }
    meta.setAttribute('content', primaryHex);
  }
}

/**
 * Remove any school-applied theme so it never leaks into another school's
 * session or the Super Admin portal.  Called on logout (and at the start of
 * a fresh login) so each school's theme only ever colours its own portals.
 */
export function clearThemeColor() {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  ['--primary', '--ring', '--accent-foreground', '--sidebar-primary', '--chart-1', '--secondary', '--chart-2'].forEach((v) => root.style.removeProperty(v));
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) themeMeta.remove();
  try { localStorage.removeItem('schoolTheme'); } catch { /* ignore storage errors */ }
  try { localStorage.removeItem('schoolThemeCache'); } catch { /* ignore storage errors */ }
}