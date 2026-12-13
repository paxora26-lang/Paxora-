import React, { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { clearThemeColor } from '@/lib/themeColor';

// ─────────────────────────────────────────────────────────────────────────
// PLATFORM ADMIN ROUTE GUARD
//
// Protects every /superadmin route.  Authentication is checked against
// the PlatformAdmin session ONLY — never against Base44 User role or
// SchoolUser.  School administrators (even with role 'admin',
// 'principal', or 'owner') cannot enter this portal because they do
// not have a PlatformAdmin session.
//
// If no platform session exists, redirect to the dedicated Platform
// Admin login page at /superadmin/login.
// ─────────────────────────────────────────────────────────────────────────

export default function PlatformAdminProtectedRoute({ children }) {
  const { platformUser, isLoadingPlatformAuth } = usePlatformAuth();

  // SuperAdmin portal is always Paxora blue — clear any school theme
  // immediately on mount so it never flashes on screen.
  useEffect(() => { clearThemeColor(); }, []);

  if (isLoadingPlatformAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950">
        <div className="w-8 h-8 border-4 border-slate-700 border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  // No PlatformAdmin session → redirect to the platform login page.
  // This is the sole gate — Base44 User role is NEVER checked here.
  if (!platformUser) {
    return <Navigate to="/superadmin/login" replace />;
  }

  // Only active PlatformAdmins may proceed
  if (platformUser.status !== 'active') {
    return <Navigate to="/superadmin/login" replace />;
  }

  return children;
}