import React from 'react';
import { useSchoolPlan } from '@/hooks/useSchoolPlan';
import FeatureUnavailable from './FeatureUnavailable';

// Wraps a route's page so direct URL access to a plan-gated feature
// is blocked when the current plan doesn't include it.
export default function PlanFeatureGate({ feature, featureLabel, backTo, backLabel, children }) {
  const { isFeatureAvailable, isLoading } = useSchoolPlan();
  if (isLoading) return null;
  if (!isFeatureAvailable(feature)) {
    return <FeatureUnavailable feature={featureLabel || feature} backTo={backTo} backLabel={backLabel} />;
  }
  return children;
}