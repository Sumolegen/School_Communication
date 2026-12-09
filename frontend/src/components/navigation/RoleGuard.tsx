import React from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { LoadingState } from '@/components/cards/LoadingState';
import { ROUTES } from '@/constants';
import { useAuth } from '@/hooks';
import { RoleCode } from '@/types';

interface RoleGuardProps {
  allowedRoles?: RoleCode[];
  children: React.ReactNode;
}

export const RoleGuard: React.FC<RoleGuardProps> = ({ allowedRoles, children }) => {
  const { user, loading, isAuthenticated } = useAuth();
  const { pathname } = useLocation();

  if (loading) {
    return (
      <div style={{ padding: 40 }}>
        <LoadingState message="Checking school session..." />
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to={ROUTES.LOGIN} replace />;
  }

  if (user.role === 'BILLING_STAFF' && !pathname.startsWith('/billing')) {
    return <Navigate to={ROUTES.BILLING_DASHBOARD} replace />;
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    const fallbackRoute = user.role === 'BILLING_STAFF' ? ROUTES.BILLING_DASHBOARD : ROUTES.DASHBOARD;
    return <Navigate to={fallbackRoute} replace />;
  }

  return <>{children}</>;
};
