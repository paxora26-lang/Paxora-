import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { ChevronLeft } from 'lucide-react';

/**
 * PageHeader — consistent page title, subtitle, and action area.
 *
 * Automatically renders a back button on any route that is NOT the main index
 * of its portal (e.g. /admin/students shows back; /admin does not). The portal
 * root is derived from the first path segment, so this works across all
 * portals (admin, staff, student, parent, superadmin) without configuration.
 *
 * <PageHeader title="Students" subtitle="Manage student enrollment" />
 * <PageHeader title="Students" actions={<Button>Add Student</Button>} />
 */
export default function PageHeader({ title, subtitle = undefined, actions = null, children = null }) {
  const location = useLocation();
  const navigate = useNavigate();

  const segments = location.pathname.split('/').filter(Boolean);
  const portalRoot = segments.length > 0 ? `/${segments[0]}` : '/';
  // Root tab paths are the portal index and its first-level destinations
  // (e.g. /student, /student/attendance, /staff/my-students). The back button
  // only appears on deeper, drilled-in pages (3+ path segments).
  const isRootTabPath = segments.length <= 2;

  const handleBack = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate(portalRoot);
  };

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex items-center gap-2 min-w-0">
        {!isRootTabPath && (
          <button
            type="button"
            onClick={handleBack}
            aria-label="Back"
            className="hidden lg:flex shrink-0 -ml-1 w-8 h-8 items-center justify-center rounded-lg hover:bg-muted transition-colors active:scale-95"
          >
            <ChevronLeft className="w-5 h-5 text-foreground" />
          </button>
        )}
        <div className="min-w-0">
          <h1 className="page-title">{title}</h1>
          {subtitle && <p className="page-subtitle">{subtitle}</p>}
        </div>
      </div>
      {(actions || children) && (
        <div className="w-full lg:w-auto flex items-center gap-2 lg:shrink-0">
          {actions || children}
        </div>
      )}
    </div>
  );
}