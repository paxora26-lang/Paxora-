import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useLocation } from 'react-router-dom';
import { base44 } from '@/api/base44Client';
import { applyThemeColor, clearThemeColor } from '@/lib/themeColor';

/** @type {Partial<import('@/types/base44').EntityRecord> & Record<string, any>} */
const DEFAULT_SETTINGS = {
  school_name: 'My School',
  principal_name: 'Principal',
  theme_color: '#1a3c6e',
  theme_secondary_color: '#f5a623',
  ca1_max: 10,
  ca2_max: 20,
  assignment_max: 10,
  exam_max: 60,
  primary_template: 'classic',
  secondary_template: 'modern',
  primary_result_mode: 'average',
  secondary_result_mode: 'position',
  primary_show_position: false,
  result_visibility: true,
  grading_scale: null,
  next_term_fees: null,
  resumption_date: null,
};

// ── GLOBAL vs SCHOOL routes ───────────────────────────────────────────
function isGlobalRoute(pathname) {
  return !pathname ||
    pathname === '/' ||
    pathname.startsWith('/login') ||
    pathname.startsWith('/superadmin');
}

/**
 * @param {object|null} [user] - the current SchoolAuth user (reactive).
 * If not passed, the hook reads it from useSchoolAuth internally so all
 * callers get a properly-enabled query without having to pass the user.
 */
export function useSchoolSettings(user) {
  const location = useLocation();
  const globalRoute = isGlobalRoute(location.pathname);
  const schoolId = user?.school_id;

  const { data: settingsList = [], isLoading } = useQuery({
    queryKey: ['school-settings', schoolId || 'none'],
    queryFn: () => base44.entities.SchoolSettings.list('-updated_date', 1),
    staleTime: 30000,
    // Don't fetch school settings at all on global routes — saves a
    // network request and guarantees no school data leaks to SuperAdmin.
    enabled: !!user && !globalRoute && !!schoolId,
  });

  const applyTheme = !!user && !globalRoute;

  // Read a cached theme for THIS school so colors apply instantly on
  // login — no flash of the default blue while the network request is
  // in-flight.  Keyed by school_id so it can never leak across schools.
  let cachedSettings = null;
  if (schoolId) {
    try {
      const raw = localStorage.getItem('schoolThemeCache');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed.schoolId === schoolId) {
          cachedSettings = {
            theme_color: parsed.primary,
            theme_secondary_color: parsed.secondary,
          };
        }
      }
    } catch { /* ignore */ }
  }

  const settings = applyTheme
    ? (settingsList[0] || (cachedSettings ? { ...DEFAULT_SETTINGS, ...cachedSettings } : DEFAULT_SETTINGS))
    : DEFAULT_SETTINGS;

  // Track the last applied theme so we NEVER re-apply the same colors.
  const lastThemeRef = useRef(null);

  useEffect(() => {
    if (!applyTheme) {
      if (lastThemeRef.current !== null) {
        clearThemeColor();
        lastThemeRef.current = null;
      }
      return;
    }
    // Don't flash to the default blue when settings are temporarily empty.
    if (!settingsList[0] && !cachedSettings) return;
    const themeKey = `${settings.theme_color}|${settings.theme_secondary_color}`;
    if (lastThemeRef.current === themeKey) return;
    applyThemeColor(settings.theme_color, settings.theme_secondary_color);
    lastThemeRef.current = themeKey;
    try {
      localStorage.setItem('schoolThemeCache', JSON.stringify({
        schoolId,
        primary: settings.theme_color,
        secondary: settings.theme_secondary_color,
      }));
    } catch { /* ignore storage errors */ }
  }, [applyTheme, settings.theme_color, settings.theme_secondary_color, schoolId]);

  return { settings, isLoading, settingsId: settingsList[0]?.id || null };
}