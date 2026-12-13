import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { Button } from '@/components/ui/button';

export default function FeatureUnavailable({ feature, backTo, backLabel }) {
  const navigate = useNavigate();
  return (
    <div className="flex flex-col items-center justify-center text-center py-16 px-4">
      <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
        <Lock className="w-8 h-8 text-muted-foreground" />
      </div>
      <h2 className="text-xl font-bold text-foreground">{feature} is not available</h2>
      <p className="text-sm text-muted-foreground mt-2 max-w-md">
        This feature isn&apos;t included in your current subscription plan. Please contact your platform administrator to upgrade to Plan B and unlock it.
      </p>
      {backTo && (
        <Button variant="outline" className="mt-6" onClick={() => navigate(backTo)}>
          {backLabel || 'Go back'}
        </Button>
      )}
    </div>
  );
}