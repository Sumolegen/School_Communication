import React, { useCallback, useEffect, useRef, useState } from 'react';
import { GitBranch, Pencil, Plus, Shield, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { ConfirmDialog } from '@/components/modals/ConfirmDialog';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { isPrincipalOrAdmin, ROLE_LABELS } from '@/constants';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { staffService } from '@/services/staff.service';
import { studentsService } from '@/services/students.service';
import {
  ClassSection,
  RoleCode,
  SchoolClass,
  StaffHierarchyResponse,
  StaffMember,
  SubjectItem,
} from '@/types';
import { LeadershipManageModal, LeadershipSummary } from './LeadershipManageModal';

function isSecretaryAllowedClassName(name: string): boolean {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return n !== 'class 11' && n !== 'class 12' && n !== 'grade 11' && n !== 'grade 12';
}

export const StaffPage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();

  const isSuperAdmin = user?.role === 'SUPER_ADMIN';
  const isPrincipal = isPrincipalOrAdmin(user?.role);
  const isVicePrincipal = user?.role === 'VICE_PRINCIPAL';
  const isParentOrStudent = user?.role === 'PARENT' || user?.role === 'STUDENT';
  const showSubjectOnly = user?.role === 'TEACHER' || isParentOrStudent;
  const canManageHierarchy = isPrincipal && hasPermission('STAFF_HIERARCHY_MANAGE');
  const canCreateOrEditTeachers =
    isPrincipal && (hasPermission('STAFF_MANAGE') || hasPermission('TEACHER_MANAGE'));
  const canAssignTeachers = (isPrincipal || isVicePrincipal) && hasPermission('STAFF_ASSIGN');
  const showHierarchyView = isPrincipal || isVicePrincipal || user?.role === 'SECRETARY';
  const showPrivateColumns = isPrincipal || isVicePrincipal || user?.role === 'SECRETARY';

  const initialQueryParams = isParentOrStudent && activeStudent?.id ? { studentId: activeStudent.id } : undefined;
  const initialStaffCache = staffService.getCachedStaff(initialQueryParams);
  const initialActiveStaff = (initialStaffCache?.items ?? []).filter(
    (s) => s.isActive !== false && s.user?.isActive !== false,
  );
  const initialSectionsCache = studentsService.getCachedSections() ?? [];

  const [staffList, setStaffList] = useState<StaffMember[]>(initialActiveStaff);
  const [hierarchy, setHierarchy] = useState<StaffHierarchyResponse | null>(null);
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sections, setSections] = useState<ClassSection[]>(initialSectionsCache);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [roleFilter, setRoleFilter] = useState<string>('');
  const [loading, setLoading] = useState(!initialStaffCache);
  const [error, setError] = useState<string | null>(null);

  const [staffModal, setStaffModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);
  const [leadershipModalRole, setLeadershipModalRole] = useState<'PRINCIPAL' | 'VICE_PRINCIPAL' | null>(null);
  const [editingStaff, setEditingStaff] = useState<StaffMember | null>(null);
  const [deletingStaff, setDeletingStaff] = useState<StaffMember | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  const [newRoleCode, setNewRoleCode] = useState<RoleCode>('TEACHER');
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designation, setDesignation] = useState('Subject Teacher');
  const [qualification, setQualification] = useState('');
  const [pinOrPassword, setPinOrPassword] = useState('');
  const [selectedSecretaryClassIds, setSelectedSecretaryClassIds] = useState<string[]>([]);

  const [editEmployeeCode, setEditEmployeeCode] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editDesignation, setEditDesignation] = useState('');
  const [editQualification, setEditQualification] = useState('');
  const [editRoleCode, setEditRoleCode] = useState<RoleCode>('TEACHER');
  const [editAssignedClassIds, setEditAssignedClassIds] = useState<string[]>([]);
  const [editPinOrPassword, setEditPinOrPassword] = useState('');

  const [assignStaffId, setAssignStaffId] = useState('');
  const [assignSectionId, setAssignSectionId] = useState(initialSectionsCache[0]?.id ?? '');
  const [assignSubjectId, setAssignSubjectId] = useState('');
  const [isClassTeacher, setIsClassTeacher] = useState(false);
  const [submittingAssign, setSubmittingAssign] = useState(false);
  const metadataLoadedRef = useRef(false);

  const loadAssignMetadataLazy = useCallback(async () => {
    if ((!canAssignTeachers && !canManageHierarchy) || metadataLoadedRef.current) return;
    try {
      const [secRes, subjRes, clsRes] = await Promise.all([
        studentsService.listSections(),
        academicsService.listSubjects(),
        studentsService.listClasses(),
      ]);
      metadataLoadedRef.current = true;
      setSections(secRes);
      setSubjects(subjRes);
      setClasses(clsRes.filter((c) => c.isActive !== false));
      if (secRes[0]) {
        setAssignSectionId((prev) => prev || secRes[0].id);
      }
    } catch {
      // Loaded on demand if needed
    }
  }, [canAssignTeachers, canManageHierarchy]);

  const loadData = useCallback(
    async (forceRefresh = false) => {
      const listParams = {
        ...(roleFilter ? { roleCode: roleFilter as RoleCode } : {}),
        ...(isParentOrStudent && activeStudent?.id ? { studentId: activeStudent.id } : {}),
      };
      const queryParams = Object.keys(listParams).length > 0 ? listParams : undefined;
      const cached = forceRefresh ? null : staffService.getCachedStaff(queryParams);
      if (cached) {
        const cachedActive = cached.items.filter((s) => s.isActive !== false && s.user?.isActive !== false);
        setStaffList(cachedActive);
        setLoading(false);
      } else if (staffList.length === 0) {
        setLoading(true);
      }
      setError(null);
      try {
        const [staffRes, hierarchyRes] = await Promise.all([
          staffService.listStaff(queryParams),
          showHierarchyView ? staffService.getHierarchy().catch(() => null) : Promise.resolve(null),
        ]);
        const activeItems = staffRes.items.filter((s) => s.isActive !== false && s.user?.isActive !== false);
        setStaffList(activeItems);
        setHierarchy(hierarchyRes);
        const firstTeacher = activeItems.find((s) => s.isTeacher && (s.roleCode ?? 'TEACHER') === 'TEACHER');
        if (firstTeacher) {
          setAssignStaffId((prev) => prev || firstTeacher.id);
        }
        void loadAssignMetadataLazy();
      } catch (err) {
        if (!cached && staffList.length === 0) {
          setError(getApiErrorMessage(err));
        }
      } finally {
        setLoading(false);
      }
    },
    [activeStudent?.id, isParentOrStudent, loadAssignMetadataLazy, roleFilter, showHierarchyView],
  );

  useEffect(() => {
    void loadData(true);
  }, [loadData]);

  const handleCreateStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPin = pinOrPassword.trim();
    if (!trimmedPin || trimmedPin.length < 4) {
      showToast('error', 'Login PIN / Password is required (minimum 4 characters).');
      return;
    }

    try {
      await staffService.createStaff({
        fullName: fullName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        employeeCode: employeeCode.trim(),
        designation: designation.trim(),
        qualification: qualification.trim() || undefined,
        roleCode: newRoleCode,
        isTeacher: newRoleCode === 'TEACHER',
        pinOrPassword: trimmedPin,
        ...(newRoleCode === 'SECRETARY' ? { assignedClassIds: selectedSecretaryClassIds } : {}),
      });
      showToast('success', `${ROLE_LABELS[newRoleCode]} added successfully.`);
      setStaffModal(false);
      setFullName('');
      setPhone('');
      setEmail('');
      setEmployeeCode('');
      setPinOrPassword('');
      setSelectedSecretaryClassIds([]);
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

  const handleRemoveAssignment = async (assignmentId: string) => {
    try {
      await staffService.deleteAssignment(assignmentId);
      showToast('success', 'Assignment removed.');
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const canEditOrDeleteRow = (staff: StaffMember): boolean => {
    const targetRole = staff.roleCode ?? staff.user?.role?.code ?? 'TEACHER';
    if (
      targetRole === 'PRINCIPAL' ||
      targetRole === 'SCHOOL_ADMIN' ||
      targetRole === 'VICE_PRINCIPAL' ||
      targetRole === 'SUPER_ADMIN'
    ) {
      return isSuperAdmin && staff.userId !== user?.id;
    }
    if (isPrincipal) return canCreateOrEditTeachers;
    if (isVicePrincipal) return canCreateOrEditTeachers && targetRole === 'TEACHER';
    return false;
  };

  const openEditStaffModal = (staff: StaffMember) => {
    const targetRole = (staff.roleCode ?? staff.user?.role?.code ?? 'TEACHER') as RoleCode;
    setEditingStaff(staff);
    setEditEmployeeCode(staff.employeeCode);
    setEditFullName(staff.user.fullName);
    setEditPhone(staff.user.phone ?? '');
    setEditDesignation(staff.designation);
    setEditQualification(staff.qualification ?? '');
    setEditRoleCode(targetRole);
    setEditAssignedClassIds((staff.assignedClasses ?? []).map((c) => c.id));
    setEditPinOrPassword('');
    void loadAssignMetadataLazy();
  };

  const handleEditStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStaff || savingEdit) return;

    const trimmedCode = editEmployeeCode.trim();
    const trimmedName = editFullName.trim();
    const trimmedPhone = editPhone.trim();
    const trimmedDesignation = editDesignation.trim();
    const trimmedQual = editQualification.trim();
    const trimmedNewPin = editPinOrPassword.trim();

    if (!trimmedCode || !trimmedName || !trimmedDesignation) {
      showToast('error', 'Employee code, name, and designation are required.');
      return;
    }
    if (trimmedNewPin && trimmedNewPin.length < 4) {
      showToast('error', 'Reset Login PIN / Password must be at least 4 characters.');
      return;
    }

    setSavingEdit(true);
    try {
      const codeChanged = trimmedCode !== editingStaff.employeeCode;
      const phoneChanged = Boolean(trimmedPhone && trimmedPhone !== (editingStaff.user.phone ?? ''));
      const originalRole = (editingStaff.roleCode ?? editingStaff.user?.role?.code ?? 'TEACHER') as RoleCode;
      const roleChanged = isSuperAdmin && editRoleCode !== originalRole;
      const effectiveRole = roleChanged ? editRoleCode : originalRole;
      const isSecretary = effectiveRole === 'SECRETARY';

      await staffService.updateStaff(editingStaff.id, {
        fullName: trimmedName,
        designation: trimmedDesignation,
        qualification: trimmedQual,
        ...(codeChanged ? { employeeCode: trimmedCode } : {}),
        ...(phoneChanged ? { phone: trimmedPhone } : {}),
        ...(roleChanged ? { roleCode: editRoleCode } : {}),
        ...(isSuperAdmin && trimmedNewPin ? { newPinOrPassword: trimmedNewPin } : {}),
        ...(isPrincipal && isSecretary ? { assignedClassIds: editAssignedClassIds } : {}),
      });

      showToast('success', `Updated ${trimmedName} successfully.`);
      setEditingStaff(null);
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteStaff = async () => {
    if (!deletingStaff || deletingBusy) return;
    setDeletingBusy(true);
    try {
      await staffService.deleteStaff(deletingStaff.id);
      showToast('success', `Removed ${deletingStaff.user.fullName} from active staff.`);
      setDeletingStaff(null);
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setDeletingBusy(false);
    }
  };

  const assignableTeachers = staffList.filter(
    (s) => s.isTeacher && (s.roleCode ?? s.user?.role?.code ?? 'TEACHER') === 'TEACHER',
  );
  const secretaryEligibleClasses = classes.filter((c) => isSecretaryAllowedClassName(c.name));

  const getOtherClassTeacherLabel = useCallback(
    (staffId: string, sectionId: string): string | null => {
      if (!staffId) return null;
      const fromSection = sections.find(
        (sec) => sec.classTeacherId === staffId && sec.id !== sectionId,
      );
      if (fromSection) {
        return `${fromSection.schoolClass?.name ?? 'Class'} - ${fromSection.name}`;
      }
      const staff = assignableTeachers.find((s) => s.id === staffId);
      const fromTeacherSections = staff?.classTeacherSections?.find((sec) => sec.id !== sectionId);
      if (fromTeacherSections) {
        return `${fromTeacherSections.schoolClass?.name ?? 'Class'} - ${fromTeacherSections.name}`;
      }
      const fromAssignments = staff?.staffAssignments?.find(
        (a) => a.isClassTeacher && a.sectionId !== sectionId,
      );
      if (fromAssignments) {
        return `${fromAssignments.section?.schoolClass?.name ?? 'Class'} - ${fromAssignments.section?.name ?? ''}`;
      }
      return null;
    },
    [assignableTeachers, sections],
  );

  const selectedTeacherOtherClassTeacher = getOtherClassTeacherLabel(assignStaffId, assignSectionId);

  useEffect(() => {
    if (selectedTeacherOtherClassTeacher && isClassTeacher) {
      setIsClassTeacher(false);
    }
  }, [selectedTeacherOtherClassTeacher, isClassTeacher]);

  return (
    <div>
      <PageHeader
        title="Staff Hierarchy & Teacher Assignments"
        subtitle={
          user?.role === 'TEACHER'
            ? 'Teachers handling your assigned class & section'
            : user?.role === 'PARENT'
              ? activeStudent
                ? `Subject teachers for ${activeStudent.fullName} (${activeStudent.section?.schoolClass?.name ?? ''} - ${activeStudent.section?.name ?? ''})`
                : "Your child's subject teachers"
              : user?.role === 'STUDENT'
                ? 'Subject teachers for your class & section'
                : 'School organizational structure, Vice Principal, Coordinator class allocations, and multi-class teacher assignments'
        }
        actions={
          <>
            {canAssignTeachers && assignableTeachers.length > 0 && (
              <Button
                variant="outline"
                onClick={() => {
                  if (!assignStaffId && assignableTeachers[0]) {
                    setAssignStaffId(assignableTeachers[0].id);
                  }
                  setAssignModal(true);
                  void loadAssignMetadataLazy();
                }}
              >
                <Plus size={16} /> Assign Class / Subject
              </Button>
            )}
            {canCreateOrEditTeachers && (
              <Button
                variant="accent"
                onClick={() => {
                  setNewRoleCode('TEACHER');
                  setDesignation('Subject Teacher');
                  setPinOrPassword('');
                  setSelectedSecretaryClassIds([]);
                  setStaffModal(true);
                  void loadAssignMetadataLazy();
                }}
              >
                <Plus size={16} /> {canManageHierarchy ? 'Add Staff / Teacher' : 'Add Teacher'}
              </Button>
            )}
          </>
        }
      />

      {/* Organizational Hierarchy Overview */}
      {showHierarchyView && hierarchy && (
        <div className="card" style={{ marginBottom: 18 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <GitBranch size={18} color="var(--brand-primary)" />
              <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--brand-primary)' }}>
                Organizational Hierarchy
              </h3>
            </div>
          </div>

          {(hierarchy.principal || hierarchy.vicePrincipal || isSuperAdmin) && (
            <div className="grid-2" style={{ marginBottom: hierarchy.secretaries.length > 0 ? 14 : 0 }}>
              {(hierarchy.principal || isSuperAdmin) && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border-color)',
                    borderLeft: '4px solid var(--brand-primary)',
                    background: 'var(--bg-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Badge variant="accent">Principal</Badge>
                    {isSuperAdmin && (
                      <Button
                        size="sm"
                        variant={hierarchy.principal ? 'outline' : 'accent'}
                        onClick={() => setLeadershipModalRole('PRINCIPAL')}
                      >
                        {hierarchy.principal ? 'Manage / Assign' : 'Assign Principal'}
                      </Button>
                    )}
                  </div>
                  <div>
                    {hierarchy.principal ? (
                      <>
                        <strong>{hierarchy.principal.user.fullName}</strong>{' '}
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          ({hierarchy.principal.employeeCode})
                        </span>
                        {isSuperAdmin && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                            Mobile: <code>{hierarchy.principal.user.phone ?? '—'}</code> • Password:{' '}
                            <code>{hierarchy.principal.user.visiblePassword ?? '—'}</code>
                          </div>
                        )}
                      </>
                    ) : (
                      <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>Not assigned yet</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {hierarchy.principalDirectClasses?.length ? (
                      hierarchy.principalDirectClasses.map((c) => (
                        <Badge key={c.id} variant="primary">Direct: {c.name}</Badge>
                      ))
                    ) : (
                      <Badge variant="default">Entire School (LKG–Class 12)</Badge>
                    )}
                  </div>
                </div>
              )}

              {(hierarchy.vicePrincipal || isSuperAdmin) && (
                <div
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border-color)',
                    borderLeft: '4px solid var(--brand-accent)',
                    background: 'var(--bg-muted)',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <Badge variant="primary">Vice Principal</Badge>
                    {isSuperAdmin && (
                      <Button
                        size="sm"
                        variant={hierarchy.vicePrincipal ? 'outline' : 'accent'}
                        onClick={() => setLeadershipModalRole('VICE_PRINCIPAL')}
                      >
                        {hierarchy.vicePrincipal ? 'Manage / Assign' : 'Assign Vice Principal'}
                      </Button>
                    )}
                  </div>
                  <div>
                    {hierarchy.vicePrincipal ? (
                      <>
                        <strong>{hierarchy.vicePrincipal.user.fullName}</strong>{' '}
                        <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                          ({hierarchy.vicePrincipal.employeeCode}) • Reports to Principal
                        </span>
                        {isSuperAdmin && (
                          <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                            Mobile: <code>{hierarchy.vicePrincipal.user.phone ?? '—'}</code> • Password:{' '}
                            <code>{hierarchy.vicePrincipal.user.visiblePassword ?? '—'}</code>
                          </div>
                        )}
                      </>
                    ) : (
                      <span style={{ fontSize: '0.86rem', color: 'var(--text-muted)' }}>Not assigned yet</span>
                    )}
                  </div>
                  <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <Badge variant="default">LKG to Class 8 &amp; Coordinators 1–3</Badge>
                  </div>
                </div>
              )}
            </div>
          )}

          {hierarchy.secretaries.length > 0 && (
            <div className="grid-2">
              {hierarchy.secretaries.map((sec) => (
                <div
                  key={sec.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: '1px solid var(--border-color)',
                    background: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                    <strong>{sec.user.fullName}</strong>
                    <Badge variant="default">{sec.employeeCode}</Badge>
                  </div>
                  <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)', marginTop: 2 }}>{sec.designation}</div>
                  {isSuperAdmin && (
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                      Mobile: <code>{sec.user.phone ?? '—'}</code> • Password:{' '}
                      <code>{sec.user.visiblePassword ?? '—'}</code>
                    </div>
                  )}
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 6 }}>
                    {(sec.assignedClasses ?? []).length > 0 ? (
                      sec.assignedClasses!.map((c) => (
                        <Badge key={c.id} variant="primary">{c.name}</Badge>
                      ))
                    ) : (
                      <span style={{ fontSize: '0.76rem', color: 'var(--text-muted)' }}>No classes assigned</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {showHierarchyView && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.88rem', fontWeight: 600 }}>
            <Shield size={16} color="var(--brand-primary)" /> Filter Role:
          </div>
          <select
            className="select"
            style={{ width: 'auto', minWidth: 200 }}
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
          >
            <option value="">All Authorized Staff</option>
            <option value="TEACHER">Teachers</option>
            {isPrincipal && <option value="BILLING_STAFF">Billing Staff</option>}
            {(isPrincipal || isVicePrincipal) && <option value="SECRETARY">Coordinator</option>}
            {isPrincipal && <option value="VICE_PRINCIPAL">Vice Principal</option>}
            {isSuperAdmin && <option value="PRINCIPAL">Principal</option>}
          </select>
        </div>
      )}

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
            {
              key: 'name',
              header: 'Name & Role',
              render: (s) => {
                const rc = (s.roleCode ?? s.user?.role?.code ?? 'TEACHER') as RoleCode;
                return (
                  <div>
                    <div>{s.user.fullName}</div>
                    <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)' }}>
                      {ROLE_LABELS[rc] ?? rc}
                      {s.reportsTo?.user?.fullName ? ` • Reports to ${s.reportsTo.user.fullName}` : ''}
                    </div>
                  </div>
                );
              },
            },
            { key: 'desig', header: 'Designation', render: (s) => s.designation },
            {
              key: 'assignments',
              header: showSubjectOnly ? 'Assigned Subjects' : 'Assigned Classes & Subjects',
              render: (s) => {
                const rc = s.roleCode ?? s.user?.role?.code;
                if (rc === 'SECRETARY') {
                  const secCls = s.assignedClasses ?? [];
                  return secCls.length ? (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {secCls.map((c) => (
                        <Badge key={c.id} variant="primary">{c.name}</Badge>
                      ))}
                    </div>
                  ) : (
                    'Unassigned'
                  );
                }
                if (rc === 'BILLING_STAFF') {
                  return <Badge variant="accent">Billing Module Only</Badge>;
                }
                if (rc === 'VICE_PRINCIPAL') {
                  return <Badge variant="accent">LKG – Class 8</Badge>;
                }
                if (rc === 'PRINCIPAL' || rc === 'SCHOOL_ADMIN') {
                  return <Badge variant="accent">Entire School (LKG – Class 12)</Badge>;
                }
                const list = s.staffAssignments ?? [];
                if (list.length === 0) return '—';
                if (showSubjectOnly) {
                  const scopedList =
                    isParentOrStudent && activeStudent?.sectionId
                      ? list.filter((a) => !a.sectionId || a.sectionId === activeStudent.sectionId)
                      : list;
                  const seen = new Set<string>();
                  const uniqueSubjects = scopedList.filter((a) => {
                    const label = a.subject?.name ?? (a.isClassTeacher ? 'Class Teacher' : '');
                    if (!label || seen.has(label)) return false;
                    seen.add(label);
                    return true;
                  });
                  if (uniqueSubjects.length === 0) return '—';
                  return (
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      {uniqueSubjects.map((a) => (
                        <Badge key={a.id} variant={a.isClassTeacher ? 'accent' : 'primary'}>
                          {a.subject?.name ?? 'Class Teacher'}
                        </Badge>
                      ))}
                    </div>
                  );
                }
                return (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {list.map((a) => (
                      <Badge key={a.id} variant={a.isClassTeacher ? 'accent' : 'primary'}>
                        <span>
                          {a.section?.schoolClass?.name} {a.section?.name}
                          {a.subject ? ` • ${a.subject.name}` : a.isClassTeacher ? ' • Class Teacher' : ''}
                        </span>
                        {canAssignTeachers && (
                          <button
                            type="button"
                            onClick={() => handleRemoveAssignment(a.id)}
                            title="Remove assignment"
                            style={{
                              background: 'transparent',
                              border: 'none',
                              cursor: 'pointer',
                              marginLeft: 6,
                              padding: 0,
                              color: 'inherit',
                              display: 'inline-flex',
                            }}
                          >
                            <X size={12} />
                          </button>
                        )}
                      </Badge>
                    ))}
                  </div>
                );
              },
            },
            ...(showPrivateColumns
              ? [{ key: 'phone', header: 'Mobile', render: (s: StaffMember) => s.user.phone ?? '—' }]
              : []),
            ...(isSuperAdmin
              ? [
                  {
                    key: 'password',
                    header: 'Password',
                    render: (s: StaffMember) =>
                      s.user.visiblePassword ? (
                        <code style={{ fontWeight: 600 }}>{s.user.visiblePassword}</code>
                      ) : (
                        <span style={{ color: 'var(--text-muted)' }}>Not set</span>
                      ),
                  },
                ]
              : []),
            ...(canCreateOrEditTeachers
              ? [
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (s: StaffMember) =>
                      canEditOrDeleteRow(s) ? (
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
                      ) : (
                        <span style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>Protected</span>
                      ),
                  },
                ]
              : []),
          ]}
        />
      )}

      {/* Add Staff / Teacher Modal */}
      <Modal open={staffModal} title="Add Staff / Teacher" onClose={() => setStaffModal(false)}>
        <form onSubmit={handleCreateStaff}>
          {(canManageHierarchy || canCreateOrEditTeachers) && (
            <FormField label="Staff Role" required>
              <select
                className="select"
                value={newRoleCode}
                onChange={(e) => {
                  const r = e.target.value as RoleCode;
                  setNewRoleCode(r);
                  if (r === 'PRINCIPAL') setDesignation('Principal');
                  else if (r === 'VICE_PRINCIPAL') setDesignation('Vice Principal');
                  else if (r === 'SECRETARY') setDesignation('Coordinator');
                  else if (r === 'BILLING_STAFF') setDesignation('Billing Staff');
                  else setDesignation('Subject Teacher');
                }}
              >
                <option value="TEACHER">Teacher</option>
                <option value="BILLING_STAFF">Billing Staff</option>
                {canManageHierarchy && <option value="SECRETARY">Coordinator</option>}
                {canManageHierarchy && isSuperAdmin && <option value="VICE_PRINCIPAL">Vice Principal</option>}
                {canManageHierarchy && isSuperAdmin && <option value="PRINCIPAL">Principal</option>}
              </select>
            </FormField>
          )}
          <div className="grid-2">
            <FormField label="Employee Code" required>
              <input className="input" value={employeeCode} onChange={(e) => setEmployeeCode(e.target.value)} required />
            </FormField>
            <FormField label="Mobile Number" required>
              <input className="input" value={phone} onChange={(e) => setPhone(e.target.value)} required />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Full Name" required>
              <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </FormField>
            <FormField label="Email (optional)">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Designation" required>
              <input className="input" value={designation} onChange={(e) => setDesignation(e.target.value)} required />
            </FormField>
            <FormField label="Qualification">
              <input className="input" value={qualification} onChange={(e) => setQualification(e.target.value)} />
            </FormField>
          </div>
          <FormField label="Login PIN / Password" required>
            <input
              className="input"
              type="password"
              value={pinOrPassword}
              onChange={(e) => setPinOrPassword(e.target.value)}
              placeholder="Enter login PIN or password (min 4 characters)"
              minLength={4}
              maxLength={32}
              required
            />
          </FormField>

          {newRoleCode === 'SECRETARY' && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: 6 }}>
                Assign Classes (LKG to Class 10 only — Class 11 & 12 managed by Principal)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {secretaryEligibleClasses.map((cls) => (
                  <label key={cls.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                    <input
                      type="checkbox"
                      checked={selectedSecretaryClassIds.includes(cls.id)}
                      onChange={(e) =>
                        setSelectedSecretaryClassIds((prev) =>
                          e.target.checked ? [...prev, cls.id] : prev.filter((id) => id !== cls.id),
                        )
                      }
                    />
                    <span>{cls.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

          <Button type="submit" variant="accent">
            Save Staff Member
          </Button>
        </form>
      </Modal>

      {/* Assign Class & Subject Modal */}
      <Modal open={assignModal} title="Assign Class & Subject to Teacher" onClose={() => setAssignModal(false)}>
        <form onSubmit={handleAssign}>
          <FormField label="Teacher" required>
            <select
              className="select"
              value={assignStaffId}
              onChange={(e) => setAssignStaffId(e.target.value)}
              required
            >
              {assignableTeachers.map((s) => (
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
          <div style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <input
                id="is-ct"
                type="checkbox"
                checked={isClassTeacher && !selectedTeacherOtherClassTeacher}
                disabled={Boolean(selectedTeacherOtherClassTeacher)}
                onChange={(e) => setIsClassTeacher(e.target.checked)}
              />
              <label
                htmlFor="is-ct"
                style={{
                  fontSize: '0.9rem',
                  fontWeight: 600,
                  color: selectedTeacherOtherClassTeacher ? 'var(--text-muted)' : 'inherit',
                }}
              >
                Assign as Class Teacher for this section
              </label>
            </div>
            {selectedTeacherOtherClassTeacher && (
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 4, marginLeft: 22 }}>
                Already Class Teacher for {selectedTeacherOtherClassTeacher}. A teacher can only be Class Teacher for one class.
              </div>
            )}
          </div>
          <Button type="submit" variant="accent" disabled={submittingAssign}>
            {submittingAssign ? 'Saving...' : 'Add Assignment'}
          </Button>
        </form>
      </Modal>

      {/* Edit Staff Modal */}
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

          {isSuperAdmin && (
            <>
              <FormField label="Assigned Staff Role" required>
                <select
                  className="select"
                  value={editRoleCode}
                  onChange={(e) => setEditRoleCode(e.target.value as RoleCode)}
                >
                  <option value="PRINCIPAL">Principal</option>
                  <option value="VICE_PRINCIPAL">Vice Principal</option>
                  <option value="SECRETARY">Coordinator</option>
                  <option value="BILLING_STAFF">Billing Staff</option>
                  <option value="TEACHER">Teacher</option>
                </select>
              </FormField>
              <FormField label="Reset Login PIN / Password (optional)">
                <input
                  className="input"
                  type="password"
                  value={editPinOrPassword}
                  onChange={(e) => setEditPinOrPassword(e.target.value)}
                  placeholder="Leave blank to keep existing"
                  minLength={4}
                  maxLength={32}
                />
              </FormField>
            </>
          )}

          {isPrincipal && (isSuperAdmin ? editRoleCode : (editingStaff?.roleCode ?? editingStaff?.user?.role?.code)) === 'SECRETARY' && (
            <div style={{ marginBottom: 14 }}>
              <div style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: 6 }}>
                Assigned Classes (LKG to Class 10)
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                {secretaryEligibleClasses.map((cls) => (
                  <label key={cls.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.86rem' }}>
                    <input
                      type="checkbox"
                      checked={editAssignedClassIds.includes(cls.id)}
                      onChange={(e) =>
                        setEditAssignedClassIds((prev) =>
                          e.target.checked ? [...prev, cls.id] : prev.filter((id) => id !== cls.id),
                        )
                      }
                    />
                    <span>{cls.name}</span>
                  </label>
                ))}
              </div>
            </div>
          )}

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
        onCancel={() => setDeletingStaff(null)}
      />

      {isSuperAdmin && leadershipModalRole && (
        <LeadershipManageModal
          open={Boolean(leadershipModalRole)}
          targetRole={leadershipModalRole}
          currentLeader={(() => {
            const target = leadershipModalRole === 'PRINCIPAL' ? hierarchy?.principal : hierarchy?.vicePrincipal;
            if (!target) return null;
            const summary: LeadershipSummary = {
              id: target.id,
              userId: target.userId ?? target.user.id,
              employeeCode: target.employeeCode,
              fullName: target.user.fullName,
              phone: target.user.phone,
              email: target.user.email,
              designation: target.designation,
              qualification: target.qualification,
            };
            return summary;
          })()}
          onClose={() => setLeadershipModalRole(null)}
          onSuccess={async () => {
            await loadData(true);
          }}
        />
      )}
    </div>
  );
};
