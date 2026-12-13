import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { getMaintenanceMode } from '@/lib/platformSettings';
import { canAccessPath } from '@/lib/permissions';
import MaintenanceScreen from '@/components/MaintenanceScreen';

export default function ProtectedRoute({ allowedRoles, children }) {
  const { currentUser, isLoading } = useSchoolAuth();
  const location = useLocation();

  // Reactive non-blocking maintenance-mode check — does NOT hold up route rendering
  // with a blocking spinner while revalidating in the background.
  const { data: maintenance } = useQuery({
    queryKey: ['platform-maintenance'],
    queryFn: getMaintenanceMode,
    staleTime: 60000,
    refetchOnWindowFocus: true,
    enabled: !!currentUser,
  });

  if (isLoading) {
    return (
      <div className="fixed inset-0 flex items-center justify-center">
        <div className="w-8 h-8 border-4 border-muted border-t-primary rounded-full animate-spin" />
      </div>
    );
  }

  if (maintenance && currentUser) {
    return <MaintenanceScreen />;
  }

  if (!currentUser) {
    return <Navigate to="/" replace />;
  }

  if (!allowedRoles.includes(currentUser.role)) {
    return <Navigate to="/" replace />;
  }

  if (!canAccessPath(currentUser.role, currentUser.staff_role, location.pathname)) {
    return <Navigate to={`/${currentUser.role}`} replace />;
  }

  return children;
}