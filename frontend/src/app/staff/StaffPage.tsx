import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { ConfirmDialog } from '@/components/modals/ConfirmDialog';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { useAuth, useNotifications } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { staffService } from '@/services/staff.service';
import { studentsService } from '@/services/students.service';
import { ClassSection, StaffAssignment, StaffMember, SubjectItem } from '@/types';

type StaffAssignmentWithDates = StaffAssignment & {
  createdAt?: string;
  updatedAt?: string;
};

function getLatestAssignment(staff: StaffMember): StaffAssignmentWithDates | null {
  const list = (staff.staffAssignments ?? []) as StaffAssignmentWithDates[];
  if (list.length === 0) return null;
  return [...list].sort((a, b) =>
    (b.updatedAt ?? b.createdAt ?? '').localeCompare(a.updatedAt ?? a.createdAt ?? ''),
  )[0];
}

export const StaffPage: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useNotifications();
  const isAdmin = user?.role === 'SCHOOL_ADMIN' || user?.role === 'SUPER_ADMIN';

  const initialStaffCache = staffService.getCachedStaff();
  const initialActiveStaff = (initialStaffCache?.items ?? []).filter(
    (s) => s.isActive !== false && s.user?.isActive !== false,
  );
  const initialSectionsCache = studentsService.getCachedSections() ?? [];

  const [staffList, setStaffList] = useState<StaffMember[]>(initialActiveStaff);
  const [sections, setSections] = useState<ClassSection[]>(initialSectionsCache);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(!initialStaffCache);
  const [error, setError] = useState<string | null>(null);

  const [staffModal, setStaffModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [deletingStaff, setDeletingStaff] = useState<StaffMember | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designation, setDesignation] = useState('Subject Teacher');
  const [qualification, setQualification] = useState('');

  const [editEmployeeCode, setEditEmployeeCode] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editQualification, setEditQualification] = useState('');

  const [assignStaffId, setAssignStaffId] = useState(initialActiveStaff[0]?.id ?? '');
  const [assignSectionId, setAssignSectionId] = useState(initialSectionsCache[0]?.id ?? '');
  const [assignSubjectId, setAssignSubjectId] = useState('');
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [submittingAssign, setSubmittingAssign] = useState(false);
  const metadataLoadedRef = useRef(false);

  const loadAssignMetadataLazy = useCallback(async () => {
    if (!isAdmin || metadataLoadedRef.current) return;
    try {
      const secRes = await studentsService.listSections();
      const subjRes = await academicsService.listSubjects();
      metadataLoadedRef.current = true;
      setSections(secRes);
      setSubjects(subjRes);
      if (secRes[0]) {
        setAssignSectionId((prev) => prev || secRes[0].id);
      }
    } catch {
      // Loaded on demand when Assign modal opens if transient failure occurs
    }
  }, [isAdmin]);

  const loadData = useCallback(async (forceRefresh = false) => {
    const cached = forceRefresh ? null : staffService.getCachedStaff();
    if (cached) {
      const cachedActive = cached.items.filter((s) => s.isActive !== false && s.user?.isActive !== false);
      setStaffList(cachedActive);
      if (cachedActive[0]) {
        setAssignStaffId((prev) => prev || cachedActive[0].id);
      }
      setLoading(false);
    } else if (staffList.length === 0) {
      setLoading(true);
    }
    setError(null);
    try {
      const staffRes = await staffService.listStaff();
      const activeItems = staffRes.items.filter((s) => s.isActive !== false && s.user?.isActive !== false);
      setStaffList(activeItems);
      if (activeItems[0]) {
        setAssignStaffId((prev) => prev || activeItems[0].id);
      }
      void loadAssignMetadataLazy();
    } catch (err) {
      if (!cached && staffList.length === 0) {
        setError(getApiErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [loadAssignMetadataLazy]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await staffService.createStaff({
        fullName,
        phone,
        employeeCode,
        designation,
        qualification: qualification || undefined,
        isTeacher: true,
      });
      showToast('success', 'Teacher added and pre-registered.');
      setStaffModal(false);
      setFullName('');
      setPhone('');
      setEmployeeCode('');
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleAssign = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignStaffId || !assignSectionId || submittingAssign) return;
    setSubmittingAssign(true);
    try {
      await staffService.createAssignment({
        staffId: assignStaffId,
        sectionId: assignSectionId,
        subjectId: assignSubjectId || undefined,
        isClassTeacher,
      });

      showToast('success', 'Class/subject assigned to teacher.');
      setAssignModal(false);
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSubmittingAssign(false);
    }
  };

  const openEditStaffModal = (staff: StaffMember) => {
    setEditingStaff(staff);
    setEditEmployeeCode(staff.employeeCode);
    setEditFullName(staff.user.fullName);
    setEditPhone(staff.user.phone ?? '');
    setEditDesignation(staff.designation);
    setEditQualification(staff.qualification ?? '');
  };

  const handleEditStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff || savingEdit) return;

    const trimmedCode = editEmployeeCode.trim();
    const trimmedName = editFullName.trim();
    const trimmedPhone = editPhone.trim();
    const trimmedDesignation = editDesignation.trim();
    const trimmedQual = editQualification.trim();

    if (!trimmedCode || !trimmedName || !trimmedDesignation) {
      showToast('error', 'Employee code, name, and designation are required.');
      return;
    }

    setSavingEdit(true);
    try {
      const codeChanged = trimmedCode !== editingStaff.employeeCode;
      const phoneChanged = Boolean(trimmedPhone && trimmedPhone !== (editingStaff.user.phone ?? ''));

      const updated = await staffService.updateStaff(editingStaff.id, {
        fullName: trimmedName,
        designation: trimmedDesignation,
        qualification: trimmedQual,
        ...(codeChanged ? { employeeCode: trimmedCode } : {}),
        ...(phoneChanged ? { phone: trimmedPhone } : {}),
      });

      setStaffList((prev) =>
        prev.map((s) =>
          s.id === updated.id
            ? {
                ...s,
                ...updated,
                user: { ...s.user, ...updated.user },
                staffAssignments: updated.staffAssignments ?? s.staffAssignments,
              }
            : s,
        ),
      );
      showToast('success', `Updated ${trimmedName} successfully.`);
      setEditingStaff(null);
      void loadData(true);
    } catch (err) {
      const msg = getApiErrorMessage(err);
      if (msg.includes('should not exist')) {
        showToast('error', 'Restart the backend server (Ctrl+C then npm start) to update Employee Code or Mobile Number.');
      } else {
        showToast('error', msg);
      }
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!deletingStaff || deletingBusy) return;
    setDeletingBusy(true);
    const target = deletingStaff;
    try {
      await staffService.deleteStaff(target.id);
      setStaffList((prev) => {
        const remaining = prev.filter((s) => s.id !== target.id);
        setAssignStaffId((curr) => (curr === target.id ? remaining[0]?.id ?? '' : curr));
        return remaining;
      });
      showToast('success', `Removed ${target.user.fullName} from active staff.`);
      setDeletingStaff(null);
      void loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setDeletingBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Staff & Teacher Assignments"
        subtitle="Faculty directory, subject allocations, and class teacher assignments"
        actions={
          isAdmin && (
            <>
              <Button
                variant="outline"
                onClick={() => {
                  const activeStaff = staffList.find((s) => s.id === assignStaffId) ?? staffList[0];
                  if (activeStaff) {
                    setAssignStaffId(activeStaff.id);
                    const latest = getLatestAssignment(activeStaff);
                    if (latest) {
                      setAssignSectionId(latest.sectionId);
                      setAssignSubjectId(latest.subjectId ?? '');
                      setIsClassTeacher(latest.isClassTeacher);
                    }
                  }
                  setAssignModal(true);
                  void loadAssignMetadataLazy();
                }}
              >
                <Plus size={16} /> Assign Class / Subject
              </Button>
              <Button variant="accent" onClick={() => setStaffModal(true)}>
                <Plus size={16} /> Add Teacher
              </Button>
            </>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadData(true)} />
      ) : (
        <DataTable
          rows={staffList}
          rowKey={(s) => s.id}
          emptyTitle="No staff members found"
          columns={[
            { key: 'code', header: 'Code', render: (s) => <strong>{s.employeeCode}</strong> },
            { key: 'name', header: 'Name', render: (s) => s.user.fullName },
            { key: 'desig', header: 'Designation', render: (s) => s.designation },
            {
              key: 'assignments',
              header: 'Assigned Classes & Subjects',
              render: (s) => {
                const latest = getLatestAssignment(s);
                if (!latest) return '—';
                return (
                  <Badge variant={latest.isClassTeacher ? 'accent' : 'primary'}>
                    {latest.section?.schoolClass?.name} {latest.section?.name}
                    {latest.subject ? ` • ${latest.subject.name}` : latest.isClassTeacher ? ' • Class Teacher' : ''}
                  </Badge>
                );
              },
            },
            ...(isAdmin
              ? [
                  { key: 'phone', header: 'Mobile', render: (s: StaffMember) => s.user.phone ?? '—' },
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (s: StaffMember) => (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          style={{ padding: '6px 9px' }}
                          title="Edit staff"
                          aria-label={`Edit ${s.user.fullName}`}
                          onClick={() => openEditStaffModal(s)}
                        >
                          <Pencil size={15} />
                        </Button>
                        <Button
                          size="sm"
                          variant="danger"
                          style={{ padding: '6px 9px' }}
                          title="Delete staff"
                          aria-label={`Delete ${s.user.fullName}`}
                          onClick={() => setDeletingStaff(s)}
                        >
                          <Trash2 size={15} />
                        </Button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}

      <Modal open={staffModal} title="Add Teacher / Staff" onClose={() => setStaffModal(false)}>
        <form onSubmit={handleCreateStaff}>
          <div className="grid-2">
            <FormField label="Employee Code" required>
              <input className="input" value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} required />
            </FormField>
            <FormField label="Mobile Number" required>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </FormField>
          </div>
          <FormField label="Full Name" required>
            <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
          </FormField>
          <div className="grid-2">
            <FormField label="Designation" required>
              <input className="input" value={designation} onChange={(e) => setDesignation(e.target.value)} required />
            </FormField>
            <FormField label="Qualification">
              <input className="input" value={qualification} onChange={(e) => setQualification(e.target.value)} />
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            Save Teacher
          </Button>
        </form>
      </Modal>

      <Modal open={assignModal} title="Assign Class & Subject" onClose={() => setAssignModal(false)}>
        <form onSubmit={handleAssign}>
          <FormField label="Teacher" required>
            <select
              className="select"
              value={assignStaffId}
              onChange={(e) => {
                const nextId = e.target.value;
                setAssignStaffId(nextId);
                const chosen = staffList.find((s) => s.id === nextId);
                const latest = chosen ? getLatestAssignment(chosen) : null;
                if (latest) {
                  setAssignSectionId(latest.sectionId);
                  setAssignSubjectId(latest.subjectId ?? '');
                  setIsClassTeacher(latest.isClassTeacher);
                } else {
                  setAssignSubjectId('');
                  setIsClassTeacher(false);
                }
              }}
              required
            >
              {staffList.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.user.fullName} ({s.employeeCode})
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Class & Section" required>
            <select className="select" value={assignSectionId} onChange={(e) => setAssignSectionId(e.target.value)} required>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Subject (optional if Class Teacher)">
            <select className="select" value={assignSubjectId} onChange={(e) => setAssignSubjectId(e.target.value)}>
              <option value="">-- General / Homeroom --</option>
              {subjects.map((sub) => (
                <option key={sub.id} value={sub.id}>
                  {sub.name} ({sub.code})
                </option>
              ))}
            </select>
          </FormField>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
            <input id="is-ct" type="checkbox" checked={isClassTeacher} onChange={(e) => setIsClassTeacher(e.target.checked)} />
            <label htmlFor="is-ct" style={{ fontSize: '0.9rem', fontWeight: 600 }}>
              Assign as Class Teacher for this section
            </label>
          </div>
          <Button type="submit" variant="accent" disabled={submittingAssign}>
            {submittingAssign ? 'Saving...' : 'Save Assignment'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingStaff)}
        title={`Edit Staff — ${editingStaff?.user.fullName ?? ''}`}
        onClose={() => !savingEdit && setEditingStaff(null)}
      >
        <form onSubmit={handleEditStaff}>
          <div className="grid-2">
            <FormField label="Employee Code" required>
              <input
                className="input"
                value={editEmployeeCode}
                onChange={(e) => setEditEmployeeCode(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Mobile Number" required>
              <input
                className="input"
                value={editPhone}
                onChange={(e) => setEditPhone(e.target.value)}
                required
              />
            </FormField>
          </div>
          <FormField label="Full Name" required>
            <input
              className="input"
              value={editFullName}
              onChange={(e) => setEditFullName(e.target.value)}
              required
            />
          </FormField>
          <div className="grid-2">
            <FormField label="Designation" required>
              <input
                className="input"
                value={editDesignation}
                onChange={(e) => setEditDesignation(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Qualification">
              <input
                className="input"
                value={editQualification}
                onChange={(e) => setEditQualification(e.target.value)}
              />
            </FormField>
          </div>
          <Button type="submit" variant="accent" disabled={savingEdit}>
            {savingEdit ? 'Saving...' : 'Save Changes'}
          </Button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingStaff)}
        title="Delete Staff Member"
        message={`Are you sure you want to remove ${deletingStaff?.user.fullName ?? 'this staff member'} (${deletingStaff?.employeeCode ?? ''}) from active staff?`}
        confirmLabel="Delete"
        busy={deletingBusy}
        onConfirm={handleDeleteStaff}
        onCancel={() => !deletingBusy && setDeletingStaff(null)}
      />
    </div>
  );
};
