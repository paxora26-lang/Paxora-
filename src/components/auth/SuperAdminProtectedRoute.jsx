import React from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/lib/AuthContext';
import { Shield, LogIn, Lock, ArrowLeft, Loader2 } from 'lucide-react';

// A lightweight login screen shown when no platform user is authenticated.
// The platform owns the auth backend, so we redirect to the Base44 hosted
// login page and come back to /superadmin after success.
function SuperAdminLoginPage() {
  const { navigateToLogin, isLoadingAuth } = useAuth();

  if (isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center bg-slate-950">
        <Loader2 className="w-8 h-8 text-primary animate-spin" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-950 via-slate-900 to-slate-950 flex items-center justify-center p-4">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-0 left-1/4 w-96 h-96 bg-primary/10 rounded-full blur-3xl" />
        <div className="absolute bottom-0 right-1/4 w-96 h-96 bg-primary/5 rounded-full blur-3xl" />
      </div>

      <div className="relative w-full max-w-md">
        <div className="text-center mb-8">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-primary text-primary-foreground mb-4 shadow-lg shadow-primary/30">
            <Shield className="w-8 h-8" />
          </div>
          <h1 className="text-2xl font-bold text-white">Platform Super Admin</h1>
          <p className="text-slate-400 mt-1 text-sm">Sign in to manage all schools on the platform</p>
        </div>

        <div className="bg-slate-900/80 backdrop-blur rounded-xl border border-slate-800 shadow-2xl p-6">
          <div className="flex items-center gap-3 mb-5">
            <Lock className="w-5 h-5 text-primary" />
            <h2 className="text-lg font-semibold text-white">Secure Sign In</h2>
          </div>
          <p className="text-sm text-slate-400 mb-5">
            Only Platform Super Admin accounts can access this portal. School administrators, staff, parents and students must use the school portal.
          </p>
          <button
            onClick={() => navigateToLogin()}
            className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-primary text-primary-foreground font-medium hover:bg-primary/90 transition-colors"
          >
            <LogIn className="w-5 h-5" />
            Sign In as Super Admin
          </button>
        </div>

        <div className="text-center mt-6">
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm text-slate-400 hover:text-white transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            Back to School Portal
          </Link>
        </div>
      </div>
    </div>
  );
}

function SuperAdminAccessDenied() {
  return (
    <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
      <div className="text-center max-w-md">
        <div className="inline-flex items-center justify-center w-16 h-16 rounded-2xl bg-destructive/20 text-destructive mb-4">
          <Lock className="w-8 h-8" />
        </div>
        <h1 className="text-2xl font-bold text-white mb-2">Access Denied</h1>
        <p className="text-slate-400 text-sm mb-6">
          Your account does not have Super Admin privileges. This portal is restricted to Platform Super Admins only.
        </p>
        <Link
          to="/"
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-slate-800 text-white text-sm font-medium hover:bg-slate-700 transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          Back to School Portal
        </Link>
      </div>
    </div>
  );
}

// Guards the /superadmin portal. Only the platform owner (built-in User
// with role 'admin' or 'superadmin') may access it. When no platform
// user is authenticated, show the dedicated SuperAdmin login page.
export default function SuperAdminProtectedRoute({ children }) {
  const { user, isLoadingAuth } = useAuth();

  if (isLoadingAuth) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  // Not authenticated as a platform user — show the SuperAdmin login page.
  if (!user) {
    return <SuperAdminLoginPage />;
  }

  // Only explicitly designated Platform Super Admins may access this
  // portal.  A generic 'admin' role is NOT sufficient — school
  // administrators must be denied regardless of their Base44 role.
  if (user.role !== 'superadmin') {
    return <SuperAdminAccessDenied />;
  }

  return children;
}