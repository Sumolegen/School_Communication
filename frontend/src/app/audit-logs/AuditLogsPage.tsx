import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { Pagination } from '@/components/tables/Pagination';
import { ROLE_LABELS } from '@/constants';
import { useAuth, useDebounce } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { auditLogsService } from '@/services/auditLogs.service';
import { AuditLogEntry } from '@/types';
import { formatDate, sortBySearchPrefix } from '@/utils';

export const AuditLogsPage: React.FC = () => {
  const { user } = useAuth();
  const isVicePrincipal = user?.role === 'VICE_PRINCIPAL';

  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [entityType, setEntityType] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await auditLogsService.listLogs({
        page,
        limit: 25,
        entityType: entityType || undefined,
        search: debouncedSearch || undefined,
      });
      setLogs(
        sortBySearchPrefix(res.items, debouncedSearch, (l) => [
          l.actorUser?.fullName,
          l.schoolClass?.name,
          l.action,
          l.description,
        ]),
      );
      setTotalPages(res.meta.totalPages);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, entityType, debouncedSearch]);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  return (
    <div>
      <PageHeader
        title="Staff Activity & Audit Logs"
        subtitle={
          isVicePrincipal
            ? 'Monitoring activities performed by Secretary Staff 1, 2 and 3 (LKG to Class 8)'
            : 'Complete school audit trail across administrative, hierarchy, class, student, and parent updates'
        }
      />

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Search by name, class, action, or description..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
        <select
          className="select"
          style={{ width: 'auto', minWidth: 180 }}
          value={entityType}
          onChange={(e) => {
            setPage(1);
            setEntityType(e.target.value);
          }}
        >
          <option value="">All Activity Categories</option>
          <option value="STUDENT">Student Records</option>
          <option value="PARENT">Parent Accounts</option>
          {!isVicePrincipal && (
            <>
              <option value="CLASS">Classes & Secretaries</option>
              <option value="SECTION">Sections</option>
              <option value="STAFF">Staff & Hierarchy</option>
              <option value="STAFF_ASSIGNMENT">Teacher Assignments</option>
              <option value="PERMISSION">Permissions</option>
              <option value="ACADEMIC_YEAR">Academic Years</option>
            </>
          )}
        </select>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadLogs} />
      ) : (
        <>
          <DataTable
            rows={logs}
            rowKey={(l) => l.id}
            emptyTitle="No recorded activities yet"
            columns={[
              {
                key: 'time',
                header: 'Timestamp',
                render: (l) => (
                  <span style={{ fontSize: '0.82rem', whiteSpace: 'nowrap' }}>
                    {formatDate(l.createdAt)} {new Date(l.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </span>
                ),
              },
              {
                key: 'actor',
                header: 'Staff Member',
                render: (l) => (
                  <div>
                    <strong>{l.actorUser?.fullName ?? 'System'}</strong>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                      {ROLE_LABELS[l.actorRole] ?? l.actorRole}
                    </div>
                  </div>
                ),
              },
              {
                key: 'action',
                header: 'Action',
                render: (l) => <Badge variant="primary">{l.action}</Badge>,
              },
              {
                key: 'class',
                header: 'Class',
                render: (l) => l.schoolClass?.name ?? 'School / General',
              },
              {
                key: 'desc',
                header: 'Details',
                render: (l) => l.description,
              },
            ]}
          />
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}
    </div>
  );
};
