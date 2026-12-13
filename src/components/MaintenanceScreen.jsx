import React from 'react';
import { Wrench } from 'lucide-react';
import { useSchoolAuth } from '@/lib/schoolAuth.jsx';
import { Button } from '@/components/ui/button';

// Shown to school-portal users (admin / staff / student / parent) when the
// superadmin has enabled maintenance mode.  Superadmin is unaffected.
export default function MaintenanceScreen({ message = '' }) {
  const { logout } = useSchoolAuth();
  return (
    <div className="fixed inset-0 flex items-center justify-center bg-background p-6">
      <div className="max-w-md w-full text-center space-y-5">
        <div className="mx-auto w-16 h-16 rounded-2xl bg-warning/15 text-warning flex items-center justify-center">
          <Wrench className="w-8 h-8" />
        </div>
        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-foreground">Under Maintenance</h1>
          <p className="text-sm text-muted-foreground">
            {message ||
              'PaxoraEdu is undergoing scheduled maintenance. School portals are temporarily unavailable. Please check back shortly.'}
          </p>
        </div>
        <Button variant="outline" onClick={() => logout()}>Log out</Button>
      </div>
    </div>
  );
}