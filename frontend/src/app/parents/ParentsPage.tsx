import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Search, UserCheck, UserX } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { Pagination } from '@/components/tables/Pagination';
import { isPrincipalOrAdmin } from '@/constants';
import { useAuth, useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ParentAccountRecord, SchoolClass, StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, sortBySearchPrefix } from '@/utils';

export const ParentsPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isAdmin = isPrincipalOrAdmin(user?.role);
  const canManage = hasPermission('PARENT_MANAGE');
  const canCreateCredentials = isAdmin && canManage;

  const [parents, setParents] = useState<ParentAccountRecord[]>([]);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [allStudents, setAllStudents] = useState<StudentRecord[]>([]);
  const [classFilter, setClassFilter] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [createModal, setCreateModal] = useState(false);
  const [editingParent, setEditingParent] = useState<ParentAccountRecord | null>(null);
  const [generatedCredsBanner, setGeneratedCredsBanner] = useState<{
    name: string;
    phone: string;
    pin: string;
  } | null>(null);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [pinOrPassword, setPinOrPassword] = useState('');
  const [relationship, setRelationship] = useState<'FATHER' | 'MOTHER' | 'GUARDIAN'>('GUARDIAN');
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [parentsRes, clsRes, stuRes] = await Promise.all([
        studentsService.listParentAccounts({
          page,
          search: debouncedSearch || undefined,
          classId: classFilter || undefined,
          includeInactive: true,
        }),
        studentsService.listClasses(),
        studentsService.listStudents({ limit: 100 }),
      ]);
      setParents(
        sortBySearchPrefix(parentsRes.items, debouncedSearch, (p) => [
          p.fullName,
          p.phone,
          p.email,
          ...p.parentLinks.map((l) => l.student.fullName),
          ...p.parentLinks.map((l) => l.student.admissionNo),
          ...p.parentLinks.flatMap((l) =>
            buildClassSectionSearchTokens(l.student.section?.schoolClass?.name, l.student.section?.name),
          ),
        ]),
      );
      setTotalPages(parentsRes.meta.totalPages);
      setClasses(clsRes.filter((c) => c.isActive !== false));
      setAllStudents(stuRes.items.filter((s) => s.isActive));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [page, debouncedSearch, classFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateParent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0) {
      showToast('error', 'Select at least one child to link to this parent account.');
      return;
    }
    try {
      const res = await studentsService.createParentAccount({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        pinOrPassword: pinOrPassword.trim() || undefined,
        studentIds: selectedStudentIds,
        relationship,
      });
      if (res.temporaryPin) {
        setGeneratedCredsBanner({
          name: res.parent.fullName,
          phone: res.parent.phone,
          pin: res.temporaryPin,
        });
      }
      showToast('success', `Parent account saved for ${res.parent.fullName}.`);
      setCreateModal(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setPinOrPassword('');
      setSelectedStudentIds([]);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const openEditModal = (p: ParentAccountRecord) => {
    setEditingParent(p);
    setFullName(p.fullName);
    setPhone(p.phone);
    setEmail(p.email ?? '');
    setPinOrPassword('');
    setSelectedStudentIds(p.parentLinks.map((l) => l.student.id));
    const rel = p.parentLinks[0]?.relationship;
    setRelationship(rel === 'FATHER' || rel === 'MOTHER' || rel === 'GUARDIAN' ? rel : 'GUARDIAN');
  };

  const handleUpdateParent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingParent) return;
    const prevIds = editingParent.parentLinks.map((l) => l.student.id);
    const addStudentIds = selectedStudentIds.filter((id) => !prevIds.includes(id));
    const removeStudentIds = prevIds.filter((id) => !selectedStudentIds.includes(id));

    try {
      await studentsService.updateParentAccount(editingParent.id, {
        ...(isAdmin
          ? {
              fullName: fullName.trim(),
              phone: phone.trim(),
              email: email.trim() || undefined,
              ...(pinOrPassword.trim() ? { newPinOrPassword: pinOrPassword.trim() } : {}),
            }
          : {}),
        ...(addStudentIds.length ? { addStudentIds } : {}),
        ...(removeStudentIds.length ? { removeStudentIds } : {}),
        relationship,
      });
      showToast('success', `Updated ${fullName.trim()} successfully.`);
      setEditingParent(null);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleToggleParentActive = async (p: ParentAccountRecord) => {
    try {
      await studentsService.updateParentAccount(p.id, { isActive: !p.isActive });
      showToast('success', `${p.fullName} ${p.isActive ? 'deactivated' : 'reactivated'}.`);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Parent Accounts & Child Linking"
        subtitle="Manage parent logins and multi-child links within your authorized classes"
        actions={
          canCreateCredentials && (
            <Button
              variant="accent"
              onClick={() => {
                setFullName('');
                setPhone('');
                setEmail('');
                setPinOrPassword('');
                setSelectedStudentIds([]);
                setCreateModal(true);
              }}
            >
              <Plus size={16} /> Create Parent Login
            </Button>
          )
        }
      />

      {generatedCredsBanner && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            borderLeft: '4px solid var(--brand-accent)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div>
            <strong>Parent Credentials Generated for {generatedCredsBanner.name}:</strong>{' '}
            <span>
              Mobile: <code>{generatedCredsBanner.phone}</code> • Temporary PIN:{' '}
              <code>{generatedCredsBanner.pin}</code> (shown once — share securely with parent)
            </span>
          </div>
          <Button size="sm" variant="outline" onClick={() => setGeneratedCredsBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <div style={{ flex: '1 1 240px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Search by name, class, section, mobile, or child..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
        <select
          className="select"
          style={{ width: 'auto', minWidth: 190 }}
          value={classFilter}
          onChange={(e) => {
            setPage(1);
            setClassFilter(e.target.value);
          }}
        >
          <option value="">All Classes</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <>
          <DataTable
            rows={parents}
            rowKey={(p) => p.id}
            emptyTitle="No parent accounts found"
            columns={[
              { key: 'name', header: 'Parent Name', render: (p) => <strong>{p.fullName}</strong> },
              { key: 'phone', header: 'Mobile (Login)', render: (p) => p.phone },
              ...(isSuperAdmin
                ? [
                    {
                      key: 'password',
                      header: 'Password',
                      render: (p: ParentAccountRecord) =>
                        p.visiblePassword ? (
                          <code style={{ fontWeight: 600 }}>{p.visiblePassword}</code>
                        ) : (
                          <span style={{ color: 'var(--text-muted)' }}>Not set</span>
                        ),
                    },
                  ]
                : []),
              { key: 'email', header: 'Email', render: (p) => p.email || '—' },
              {
                key: 'children',
                header: 'Linked Children',
                render: (p) => (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {p.parentLinks.map((l) => (
                      <Badge key={l.id} variant="primary">
                        {l.student.fullName} ({l.student.section.schoolClass.name} {l.student.section.name})
                      </Badge>
                    ))}
                  </div>
                ),
              },
              {
                key: 'status',
                header: 'Status',
                render: (p) => (
                  <Badge variant={p.isActive ? 'primary' : 'danger'}>{p.isActive ? 'Active' : 'Inactive'}</Badge>
                ),
              },
              ...(canManage
                ? [
                    {
                      key: 'actions',
                      header: 'Actions',
                      render: (p: ParentAccountRecord) => (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <Button
                            size="sm"
                            variant="outline"
                            style={{ padding: '6px 9px' }}
                            title={isAdmin ? 'Edit parent & credentials' : 'Link children'}
                            onClick={() => openEditModal(p)}
                          >
                            <Pencil size={14} />
                          </Button>
                          {isAdmin && (
                            <Button
                              size="sm"
                              variant={p.isActive ? 'danger' : 'primary'}
                              style={{ padding: '6px 9px' }}
                              title={p.isActive ? 'Deactivate parent' : 'Activate parent'}
                              onClick={() => handleToggleParentActive(p)}
                            >
                              {p.isActive ? <UserX size={14} /> : <UserCheck size={14} />}
                            </Button>
                          )}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}

      <Modal
        open={createModal || Boolean(editingParent)}
        title={editingParent ? `Edit Parent — ${editingParent.fullName}` : 'Create Parent Login & Link Children'}
        onClose={() => {
          setCreateModal(false);
          setEditingParent(null);
        }}
      >
        <form onSubmit={editingParent ? handleUpdateParent : handleCreateParent}>
          {!isAdmin && editingParent && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: 8,
                background: 'var(--bg-muted)',
                border: '1px solid var(--border-color)',
                fontSize: '0.82rem',
                color: 'var(--text-secondary)',
                marginBottom: 12,
              }}
            >
              Only Principal / School Admin can create or modify Parent user name, mobile login, or PIN. You can manage child links below.
            </div>
          )}
          <div className="grid-2">
            <FormField label="Parent Full Name" required={isAdmin}>
              <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required={isAdmin} disabled={!isAdmin} />
            </FormField>
            <FormField label="Mobile Number" required={isAdmin}>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} required={isAdmin} disabled={!isAdmin} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Email (optional)">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} disabled={!isAdmin} />
            </FormField>
            {isAdmin && (
              <FormField label={editingParent ? 'Reset PIN / Password (optional)' : 'PIN / Password (auto-generated if blank)'}>
                <input
                  className="input"
                  type="password"
                  value={pinOrPassword}
                  onChange={(e) => setPinOrPassword(e.target.value)}
                  placeholder={editingParent ? 'Leave blank to keep existing' : 'Auto 6-digit PIN if blank'}
                />
              </FormField>
            )}
          </div>
          <FormField label="Relationship">
            <select
              className="select"
              value={relationship}
              onChange={(e) => setRelationship(e.target.value as 'FATHER' | 'MOTHER' | 'GUARDIAN')}
            >
              <option value="FATHER">Father</option>
              <option value="MOTHER">Mother</option>
              <option value="GUARDIAN">Guardian</option>
            </select>
          </FormField>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: 6 }}>
              Link Children ({selectedStudentIds.length} selected)
            </div>
            <div
              style={{
                maxHeight: 180,
                overflowY: 'auto',
                border: '1px solid var(--border-color)',
                borderRadius: 8,
                padding: 8,
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {allStudents.map((stu) => (
                <label key={stu.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.86rem' }}>
                  <input
                    type="checkbox"
                    checked={selectedStudentIds.includes(stu.id)}
                    onChange={(e) =>
                      setSelectedStudentIds((prev) =>
                        e.target.checked ? [...prev, stu.id] : prev.filter((id) => id !== stu.id),
                      )
                    }
                  />
                  <span>
                    {stu.fullName} ({stu.admissionNo}) — {stu.section?.schoolClass?.name} {stu.section?.name}
                  </span>
                </label>
              ))}
            </div>
          </div>
          <Button type="submit" variant="accent">
            {editingParent ? 'Save Changes' : 'Create Parent Account'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
