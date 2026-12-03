import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Shield } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { PageHeader } from '@/components/navigation/PageHeader';
import { ROLE_LABELS } from '@/constants';
import { useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { RoleCode } from '@/types';

interface RoleRecord {
  id: string;
  code: RoleCode;
  name: string;
  description?: string | null;
  rolePermissions: Array<{ permission: { id: string; code: string; module: string; description?: string } }>;
}

interface PermissionCatalogItem {
  id: string;
  code: string;
  module: string;
  description?: string;
}

const DISPLAY_ROLES: RoleCode[] = ['PRINCIPAL', 'VICE_PRINCIPAL', 'SECRETARY', 'TEACHER', 'PARENT', 'STUDENT'];

export const RolesPermissionsPage: React.FC = () => {
  const { showToast } = useNotifications();
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [catalog, setCatalog] = useState<PermissionCatalogItem[]>([]);
  const [overrides, setOverrides] = useState<
    Array<{ role: { code: RoleCode }; permission: { code: string }; granted: boolean }>
  >([]);
  const [selectedRole, setSelectedRole] = useState<RoleCode>('VICE_PRINCIPAL');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyPerm, setBusyPerm] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [rolesRes, catalogRes, overridesRes] = await Promise.all([
        schoolService.listRoles(),
        schoolService.listPermissionsCatalog(),
        schoolService.listSchoolOverrides(),
      ]);
      setRoles(rolesRes);
      setCatalog(catalogRes);
      setOverrides(overridesRes);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeRoleRecord = roles.find((r) => r.code === selectedRole);
  const basePermSet = new Set(activeRoleRecord?.rolePermissions.map((rp) => rp.permission.code) ?? []);

  const isEffectiveGranted = (permCode: string) => {
    const ov = overrides.find((o) => o.role.code === selectedRole && o.permission.code === permCode);
    if (ov !== undefined) return ov.granted;
    return basePermSet.has(permCode);
  };

  const handleTogglePermission = async (permCode: string) => {
    if (selectedRole === 'PRINCIPAL' || selectedRole === 'SUPER_ADMIN') {
      showToast('error', 'Principal permissions cannot be modified.');
      return;
    }
    const nextGranted = !isEffectiveGranted(permCode);
    setBusyPerm(permCode);
    try {
      await schoolService.upsertPermissionOverride({
        roleCode: selectedRole,
        permissionCode: permCode,
        granted: nextGranted,
      });
      showToast('success', `${nextGranted ? 'Granted' : 'Revoked'} ${permCode} for ${ROLE_LABELS[selectedRole]}.`);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setBusyPerm(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="Roles & Permissions Matrix"
        subtitle="Principal-only RBAC configuration — view system roles and customize school-level permissions"
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16, display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            {DISPLAY_ROLES.map((code) => {
              const active = selectedRole === code;
              return (
                <Button
                  key={code}
                  variant={active ? 'accent' : 'outline'}
                  size="sm"
                  onClick={() => setSelectedRole(code)}
                >
                  <Shield size={14} /> {ROLE_LABELS[code]}
                </Button>
              );
            })}
          </div>

          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <h3 style={{ margin: 0, color: 'var(--brand-primary)' }}>
                  {ROLE_LABELS[selectedRole]} ({selectedRole})
                </h3>
                <p style={{ margin: '4px 0 0', fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                  {activeRoleRecord?.description ?? 'Database-driven RBAC role'}
                </p>
              </div>
              {selectedRole === 'PRINCIPAL' && (
                <Badge variant="accent">
                  <Lock size={12} /> Full Access (Locked)
                </Badge>
              )}
            </div>
          </div>

          <div className="grid-2">
            {catalog
              .filter((p) => p.code !== 'PLATFORM_SCHOOL_MANAGE')
              .map((perm) => {
                const granted = isEffectiveGranted(perm.code);
                const locked =
                  selectedRole === 'PRINCIPAL' ||
                  perm.code === 'PERMISSION_MANAGE' ||
                  perm.code === 'STAFF_HIERARCHY_MANAGE';
                return (
                  <div
                    key={perm.id}
                    className="card"
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: '12px 16px',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <strong style={{ fontSize: '0.9rem' }}>{perm.code}</strong>
                        <Badge variant="default">{perm.module}</Badge>
                      </div>
                      {perm.description && (
                        <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                          {perm.description}
                        </div>
                      )}
                    </div>
                    <Button
                      size="sm"
                      variant={granted ? 'primary' : 'outline'}
                      disabled={locked || busyPerm === perm.code}
                      onClick={() => handleTogglePermission(perm.code)}
                    >
                      {locked ? (granted ? 'Locked On' : 'Reserved') : granted ? 'Granted' : 'Denied'}
                    </Button>
                  </div>
                );
              })}
          </div>
        </>
      )}
    </div>
  );
};
