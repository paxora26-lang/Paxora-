import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { GraduationCap, PowerOff } from 'lucide-react';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import { useSchoolSettings } from '@/hooks/useSchoolSettings';
import { getPortalDestinations } from '@/lib/mobileNavGroups';
import { Button } from '@/components/ui/button';
import StaffNotificationBell from '@/components/staff/StaffNotificationBell';
import NotificationBanner from '@/components/shared/NotificationBanner';
import AppShell from '@/components/layout/AppShell';
import PaxoraAgentDrawer from '@/components/ai/PaxoraAgentDrawer';

/**
 * School portal layout (Admin, Staff, Student, Parent) powered by AppShell.
 *
 * @param {Object} props
 * @param {Array<any>} props.navItems
 * @param {string} props.title
 * @param {Array<any>=} props.bottomTabs
 */
export default function DashboardLayout({ navItems, title, bottomTabs = undefined }) {
  const { currentUser, logout } = useSchoolAuth();
  const { portalInactive, planUser } = useSchoolPlan();
  const { settings } = useSchoolSettings(currentUser);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const schoolName = settings?.school_name || title;
  const schoolLogo = settings?.school_logo || null;
  const schoolIdentifier = planUser?.school_identifier || '';
  const role = currentUser?.role || '';
  const isStaff = role === 'staff';
  const isAdmin = role === 'admin';
  const destinations = getPortalDestinations(role);

  const handleLogout = () => {
    logout();
    navigate('/');
  };

  const handleRefresh = async () => {
    await queryClient.invalidateQueries();
  };

  if (portalInactive) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="max-w-md w-full text-center space-y-5">
          <div className="w-16 h-16 rounded-2xl bg-amber-100 text-amber-600 flex items-center justify-center mx-auto">
            <PowerOff className="w-8 h-8" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-foreground">Portal Inactive</h1>
            <p className="text-sm text-muted-foreground mt-2">
              {isAdmin
                ? "Your school's subscription plan has expired. All portals are locked and no changes can be made. Your school's data is fully preserved and will be restored the moment the plan is renewed. Please contact the platform administrator to reactivate."
                : "This school portal is currently deactivated because the subscription plan has expired. Please contact your school administrator to reactivate it."}
            </p>
          </div>
          <Button variant="outline" onClick={handleLogout}>Sign Out</Button>
        </div>
      </div>
    );
  }

  return (
    <AppShell
      role={role}
      title={title}
      brandName={schoolName}
      brandSubtitle={`${role ? role.charAt(0).toUpperCase() + role.slice(1) : 'School'} Portal${schoolIdentifier ? ` · ${schoolIdentifier}` : ''}`}
      brandLogo={schoolLogo}
      BrandIcon={GraduationCap}
      user={{
        full_name: currentUser?.full_name,
        subtitle: currentUser?.login_id,
        avatar: currentUser?.avatar_url,
      }}
      navItems={navItems}
      bottomTabs={bottomTabs}
      rootPath={destinations.homePath}
      notificationPath={destinations.notificationPath}
      profilePath={destinations.profilePath}
      notificationSlot={isStaff ? <StaffNotificationBell /> : null}
      banners={isAdmin ? <NotificationBanner /> : null}
      floatingSlot={<PaxoraAgentDrawer scope="school" userRole={role || 'admin'} />}
      useKeepAlive={true}
      onRefresh={handleRefresh}
      onLogout={handleLogout}
    />
  );
}