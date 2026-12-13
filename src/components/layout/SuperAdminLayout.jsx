import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import {
  Building2,
  LayoutDashboard,
  School,
  PlusCircle,
  CreditCard,
  Ban,
  PowerOff,
  ScrollText,
  Settings,
  Search,
  Users,
  Bot,
  Gauge,
  Smartphone,
} from 'lucide-react';
import { usePlatformAuth } from '@/lib/platformAuth.jsx';
import { hasPermission, ROLE_LABELS } from '@/lib/platformPermissions';
import { Input } from '@/components/ui/input';
import ChangePasswordDialog from '@/components/superadmin/ChangePasswordDialog';
import AppShell from '@/components/layout/AppShell';
import PaxoraAgentDrawer from '@/components/ai/PaxoraAgentDrawer';

const superAdminBottomTabs = [
  { path: '/superadmin', label: 'Dashboard', short: 'Home', icon: LayoutDashboard, exact: true },
  { path: '/superadmin/schools', label: 'All Schools', short: 'Schools', icon: School },
  { path: '/superadmin/subscriptions', label: 'Subscriptions', short: 'Plans', icon: CreditCard },
  { path: '/superadmin/admins', label: 'Platform Admins', short: 'Admins', icon: Users },
];

const allNavItems = [
  { path: '/superadmin', label: 'Dashboard', icon: LayoutDashboard, exact: true, permission: 'dashboard.view' },
  { path: '/superadmin/schools', label: 'All Schools', icon: School, permission: 'schools.view' },
  { path: '/superadmin/add-school', label: 'Add School', icon: PlusCircle, permission: 'schools.create' },
  { path: '/superadmin/subscriptions', label: 'Subscriptions', icon: CreditCard, permission: 'subscriptions.view' },
  { path: '/superadmin/suspended', label: 'Suspended Schools', icon: Ban, permission: 'schools.view' },
  { path: '/superadmin/disabled', label: 'Disabled Schools', icon: PowerOff, permission: 'schools.view' },
  { path: '/superadmin/admins', label: 'Platform Admins', icon: Users, permission: 'admins.view' },
  { path: '/superadmin/audit-logs', label: 'Audit Logs', icon: ScrollText, permission: 'audit.view' },
  { path: '/superadmin/platform-settings', label: 'Platform Settings', icon: Settings, permission: 'settings.view' },
  { path: '/superadmin/ai', label: 'AI Management', icon: Bot },
  { path: '/superadmin/performance', label: 'Performance', icon: Gauge },
  { path: '/superadmin/sms-credits', label: 'SMS Credits', icon: Smartphone },
];

export default function SuperAdminLayout() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { platformUser, platformLogout } = usePlatformAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [showPasswordChange, setShowPasswordChange] = useState(false);

  const handleLogout = () => {
    platformLogout();
    navigate('/superadmin/login');
  };

  const handleRefresh = async () => {
    await queryClient.invalidateQueries();
  };

  const navItems = allNavItems.filter(
    (item) => !item.permission || hasPermission(platformUser?.role, item.permission)
  );

  const handleSearch = (e) => {
    if (e.key === 'Enter' && searchQuery.trim()) {
      navigate(`/superadmin/schools?q=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  return (
    <>
      <AppShell
        role="superadmin"
        title="Platform Admin"
        brandName="PaxoraEdu Platform"
        brandSubtitle="Super Admin Portal"
        BrandIcon={Building2}
        user={{
          full_name: platformUser?.full_name || 'Platform Admin',
          badge: ROLE_LABELS[platformUser?.role] || platformUser?.role || 'Super Admin',
          subtitle: platformUser?.email,
        }}
        navItems={navItems}
        bottomTabs={superAdminBottomTabs}
        rootPath="/superadmin"
        notificationPath="/superadmin/audit-logs"
        profilePath="/superadmin/platform-settings"
        sidebarHeaderExtra={
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <Input
              placeholder="Search schools..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              onKeyDown={handleSearch}
              className="h-9 pl-8 text-xs rounded-full bg-muted/50 border-border/80"
            />
          </div>
        }
        floatingSlot={<PaxoraAgentDrawer scope="superadmin" userRole="superadmin" />}
        useKeepAlive={false}
        onRefresh={handleRefresh}
        onLogout={handleLogout}
        onChangePassword={() => setShowPasswordChange(true)}
      />

      <ChangePasswordDialog
        open={showPasswordChange}
        onOpenChange={setShowPasswordChange}
        mode="self"
      />
    </>
  );
}