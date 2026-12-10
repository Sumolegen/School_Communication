import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Wand2 } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { ConfirmDialog } from '@/components/modals/ConfirmDialog';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { Pagination } from '@/components/tables/Pagination';
import { isPrincipalOrAdmin } from '@/constants';
import { useAuth, useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ClassSection, SchoolClass, StudentRecord, StudentStatus } from '@/types';
import { buildClassSectionSearchTokens, sortBySearchPrefix } from '@/utils';

interface ParentDirectoryOption {
  id: string;
  fullName: string;
  phone: string;
  email?: string | null;
}

type ParentLinkEntry = NonNullable<StudentRecord['parentLinks']>[number] & {
  updatedAt?: string;
  createdAt?: string;
};

function getActiveParentLink(student: StudentRecord): ParentLinkEntry | null {
  const links = (student.parentLinks ?? []) as ParentLinkEntry[];
  if (links.length === 0) return null;

  const cleanGuardian = student.guardianPhone?.replace(/[\s\-+]/g, '');
  if (cleanGuardian) {
    const matched = links.find((p) => p.parentUser.phone.replace(/[\s\-+]/g, '') === cleanGuardian);
    if (matched) return matched;
  }

  return [...links].sort((a, b) =>
    (b.updatedAt ?? b.createdAt ?? '').localeCompare(a.updatedAt ?? a.createdAt ?? ''),
  )[0];
}

export const StudentsPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();

  const isPrincipal = isPrincipalOrAdmin(user?.role);
  const canManageStudents =
    hasPermission('STUDENT_MANAGE') &&
    (isPrincipal || user?.role === 'VICE_PRINCIPAL' || user?.role === 'SECRETARY');
  const canManageClasses = isPrincipal && hasPermission('CLASS_MANAGE');

  const initialStudentsRes = studentsService.getCachedStudents({ page: 1 });
  const initialClassesRes = studentsService.getCachedClasses();
  const initialSectionsRes: ClassSection[] = (initialClassesRes ?? []).flatMap((cls) =>
    (cls.sections ?? []).map((sec) => ({
      ...sec,
      schoolClass: sec.schoolClass ?? { id: cls.id, name: cls.name, displayOrder: cls.displayOrder },
    })),
  );
  const initialParentsRes = canManageStudents ? studentsService.getCachedParents() ?? [] : [];

  const [students, setStudents] = useState<StudentRecord[]>(initialStudentsRes?.items ?? []);
  const [classes, setClasses] = useState<SchoolClass[]>(initialClassesRes ?? []);
  const [sections, setSections] = useState<ClassSection[]>(initialSectionsRes);
  const [registeredParents, setRegisteredParents] = useState<ParentDirectoryOption[]>(initialParentsRes);
  const [sectionFilter, setSectionFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ACTIVE' | 'INACTIVE' | 'TRANSFERRED' | 'ALL'>('ACTIVE');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(initialStudentsRes?.meta.totalPages ?? 1);
  const [loading, setLoading] = useState(!initialStudentsRes);
  const [error, setError] = useState<string | null>(null);

  const [studentModal, setStudentModal] = useState(false);
  const [classModal, setClassModal] = useState(false);
  const [editSectionModal, setEditSectionModal] = useState(false);
  const [editingStudent, setEditingStudent] = useState<StudentRecord | null>(null);
  const [deletingStudent, setDeletingStudent] = useState<StudentRecord | null>(null);
  const [deletingBusy, setDeletingBusy] = useState(false);
  const [generatedParentCreds, setGeneratedParentCreds] = useState<{ phone: string; temporaryPin: string } | null>(null);

  const [editSecTargetId, setEditSecTargetId] = useState('');
  const [editSecClassName, setEditSecClassName] = useState('');
  const [editSecName, setEditSecName] = useState('');
  const [savingSection, setSavingSection] = useState(false);

  const [admissionNo, setAdmissionNo] = useState('');
  const [fullName, setFullName] = useState('');
  const [sectionId, setSectionId] = useState(initialSectionsRes[0]?.id ?? '');
  const [rollNo, setRollNo] = useState('');
  const [dateOfBirth, setDateOfBirth] = useState('');
  const [gender, setGender] = useState('');
  const [bloodGroup, setBloodGroup] = useState('');
  const [address, setAddress] = useState('');
  const [guardianPhone, setGuardianPhone] = useState('');
  const [parentFullName, setParentFullName] = useState('');
  const [parentRelationship, setParentRelationship] = useState<'FATHER' | 'MOTHER' | 'GUARDIAN'>('GUARDIAN');
  const [className, setClassName] = useState('');
  const [sectionName, setSectionName] = useState('A');
  const [selectedClassId, setSelectedClassId] = useState(initialClassesRes?.[0]?.id ?? '');

  const [editFullName, setEditFullName] = useState('');
  const [editSectionId, setEditSectionId] = useState('');
  const [editRollNo, setEditRollNo] = useState('');
  const [editDateOfBirth, setEditDateOfBirth] = useState('');
  const [editGender, setEditGender] = useState('');
  const [editBloodGroup, setEditBloodGroup] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [editStatus, setEditStatus] = useState<StudentStatus>('ACTIVE');
  const [editParentName, setEditParentName] = useState('');
  const [editParentPhone, setEditParentPhone] = useState('');
  const [editRelationship, setEditRelationship] = useState<'FATHER' | 'MOTHER' | 'GUARDIAN'>('GUARDIAN');
  const classesLoadedRef = useRef(Boolean(initialClassesRes));
  const parentsLoadedRef = useRef(initialParentsRes.length > 0);

  const loadParentsLazy = useCallback(async () => {
    if (!canManageStudents || parentsLoadedRef.current) return;
    try {
      const parentList = await studentsService.listParents();
      parentsLoadedRef.current = true;
      setRegisteredParents(parentList);
    } catch {
      // Optional quick-pick parent list; ignore transient errors
    }
  }, [canManageStudents]);

  const loadClassesMetadata = useCallback(async (force = false) => {
    if (classesLoadedRef.current && !force) return;
    const clsRes = await studentsService.listClasses();
    const derivedSections: ClassSection[] = clsRes
      .filter((c) => c.isActive !== false)
      .flatMap((cls) =>
        (cls.sections ?? []).map((sec) => ({
          ...sec,
          schoolClass: sec.schoolClass ?? { id: cls.id, name: cls.name, displayOrder: cls.displayOrder },
        })),
      );
    classesLoadedRef.current = true;
    setClasses(clsRes);
    setSections(derivedSections);
    if (derivedSections[0]) {
      setSectionId((prev) => prev || derivedSections[0].id);
    }
    if (clsRes[0]) {
      setSelectedClassId((prev) => prev || clsRes[0].id);
    }
  }, []);

  const loadData = useCallback(
    async (forceClasses = false) => {
      const queryParams = {
        page,
        search: debouncedSearch || undefined,
        sectionId: sectionFilter || undefined,
        status: canManageStudents ? statusFilter : 'ACTIVE',
      };
      const cachedStudents = forceClasses ? null : studentsService.getCachedStudents(queryParams);
      if (cachedStudents) {
        setStudents(
          sortBySearchPrefix(cachedStudents.items, debouncedSearch, (s) => [
            s.fullName,
            s.admissionNo,
            s.rollNo,
            ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
          ]),
        );
        setTotalPages(cachedStudents.meta.totalPages);
        setLoading(false);
      } else if (students.length === 0) {
        setLoading(true);
      }
      setError(null);
      try {
        const [stuRes] = await Promise.all([
          studentsService.listStudents(queryParams),
          loadClassesMetadata(forceClasses),
        ]);
        setStudents(
          sortBySearchPrefix(stuRes.items, debouncedSearch, (s) => [
            s.fullName,
            s.admissionNo,
            s.rollNo,
            ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
          ]),
        );
        setTotalPages(stuRes.meta.totalPages);
        void loadParentsLazy();
      } catch (err) {
        if (!cachedStudents && students.length === 0) {
          setError(getApiErrorMessage(err));
        }
      } finally {
        setLoading(false);
      }
    },
    [page, debouncedSearch, sectionFilter, statusFilter, canManageStudents, loadClassesMetadata, loadParentsLazy],
  );

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleAutoAdmissionNo = async () => {
    try {
      const next = await studentsService.getNextAdmissionNo();
      setAdmissionNo(next);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleCreateStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedParentName = parentFullName.trim();
    const trimmedPhone = guardianPhone.trim();

    if (isPrincipal && (!trimmedParentName || !trimmedPhone)) {
      showToast('error', 'Please enter both Parent Full Name and Parent Mobile Number.');
      return;
    }

    try {
      const created = await studentsService.createStudent({
        admissionNo: admissionNo.trim() || undefined,
        fullName,
        sectionId,
        rollNo: rollNo || undefined,
        dateOfBirth: dateOfBirth || undefined,
        gender: gender || undefined,
        bloodGroup: bloodGroup || undefined,
        address: address || undefined,
        ...(trimmedPhone ? { guardianPhone: trimmedPhone } : {}),
        ...(isPrincipal && trimmedParentName ? { parentFullName: trimmedParentName } : {}),
        ...(trimmedPhone ? { parentRelationship } : {}),
      });
      if (created.generatedParentCredentials) {
        setGeneratedParentCreds(created.generatedParentCredentials);
      }
      showToast('success', `Student ${created.fullName} (${created.admissionNo}) created & linked to parent.`);
      setStudentModal(false);
      setAdmissionNo('');
      setFullName('');
      setRollNo('');
      setDateOfBirth('');
      setGender('');
      setBloodGroup('');
      setAddress('');
      setGuardianPhone('');
      setParentFullName('');
      parentsLoadedRef.current = false;
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleEditStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingStudent) return;

    const trimmedParentName = editParentName.trim();
    const trimmedParentPhone = editParentPhone.trim();

    if ((trimmedParentName && !trimmedParentPhone) || (!trimmedParentName && trimmedParentPhone)) {
      showToast('error', 'Please enter both Parent Full Name and Parent Mobile Number.');
      return;
    }

    try {
      await studentsService.updateStudent(editingStudent.id, {
        fullName: editFullName.trim(),
        sectionId: editSectionId,
        rollNo: editRollNo.trim() || undefined,
        dateOfBirth: editDateOfBirth || undefined,
        gender: editGender || undefined,
        bloodGroup: editBloodGroup || undefined,
        address: editAddress || undefined,
        status: editStatus,
        ...(trimmedParentPhone ? { guardianPhone: trimmedParentPhone } : {}),
      });

      if (trimmedParentName && trimmedParentPhone && (isPrincipal || registeredParents.some((p) => p.phone === trimmedParentPhone))) {
        await studentsService.linkParent(editingStudent.id, {
          parentFullName: trimmedParentName,
          parentPhone: trimmedParentPhone,
          relationship: editRelationship,
        });
        parentsLoadedRef.current = false;
      }

      showToast('success', `Updated ${editFullName.trim()} successfully.`);
      setEditingStudent(null);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDeleteStudent = async () => {
    if (!deletingStudent) return;
    setDeletingBusy(true);
    try {
      await studentsService.updateStudent(deletingStudent.id, { status: 'INACTIVE', isActive: false });
      showToast('success', `Marked ${deletingStudent.fullName} as inactive.`);
      setDeletingStudent(null);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setDeletingBusy(false);
    }
  };

  const handleCreateClassSection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      let targetClassId = selectedClassId;
      if (className.trim()) {
        const created = await studentsService.createClass({ name: className.trim() });
        targetClassId = created.id;
      }
      if (targetClassId && sectionName.trim()) {
        await studentsService.createSection({ classId: targetClassId, name: sectionName.trim() });
      }
      showToast('success', 'Class & section saved.');
      setClassModal(false);
      setClassName('');
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const openEditSectionModal = (targetId?: string) => {
    const chosen = sections.find((s) => s.id === (targetId || sectionFilter)) ?? sections[0];
    if (!chosen) {
      showToast('error', 'No sections available to edit.');
      return;
    }
    setEditSecTargetId(chosen.id);
    setEditSecClassName(chosen.schoolClass?.name ?? '');
    setEditSecName(chosen.name);
    setEditSectionModal(true);
  };

  const handleUpdateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editSecTargetId || savingSection) return;
    const nextClassName = editSecClassName.trim();
    const nextSectionName = editSecName.trim();
    if (!nextSectionName || !nextClassName) {
      showToast('error', 'Both Class Name and Section Name are required.');
      return;
    }

    const currentSection = sections.find((s) => s.id === editSecTargetId);
    const classChanged = currentSection ? nextClassName !== (currentSection.schoolClass?.name ?? '') : true;

    setSavingSection(true);
    try {
      await studentsService.updateSection(editSecTargetId, {
        name: nextSectionName,
        ...(classChanged ? { className: nextClassName } : {}),
      });
      showToast('success', 'Class & section updated.');
      setEditSectionModal(false);
      await loadData(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSavingSection(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Students & Classes"
        subtitle="Student directory, admission numbers, sections, status & parent relationships"
        actions={
          <>
            {canManageClasses && sections.length > 0 && (
              <Button variant="outline" onClick={() => openEditSectionModal()}>
                <Pencil size={15} /> Edit Section
              </Button>
            )}
            {canManageClasses && (
              <Button variant="outline" onClick={() => setClassModal(true)}>
                <Plus size={16} /> Add Class / Section
              </Button>
            )}
            {canManageStudents && (
              <Button
                variant="accent"
                onClick={() => {
                  setStudentModal(true);
                  void handleAutoAdmissionNo();
                  void loadParentsLazy();
                }}
              >
                <Plus size={16} /> Add Student
              </Button>
            )}
          </>
        }
      />

      {generatedParentCreds && (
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
            <strong>New Parent Login Generated:</strong> Mobile <code>{generatedParentCreds.phone}</code> • Temporary PIN{' '}
            <code>{generatedParentCreds.temporaryPin}</code>
          </div>
          <Button size="sm" variant="outline" onClick={() => setGeneratedParentCreds(null)}>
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
            placeholder="Search by name, class, section, or admission no..."
            value={search}
            onChange={(e) => {
              setPage(1);
              setSearch(e.target.value);
            }}
          />
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="select"
            style={{ width: 'auto', minWidth: 200 }}
            value={sectionFilter}
            onChange={(e) => {
              setPage(1);
              setSectionFilter(e.target.value);
            }}
          >
            <option value="">All Authorized Sections</option>
            {sections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.schoolClass?.name} - {sec.name}
              </option>
            ))}
          </select>
          {canManageStudents && (
            <select
              className="select"
              style={{ width: 'auto', minWidth: 150 }}
              value={statusFilter}
              onChange={(e) => {
                setPage(1);
                setStatusFilter(e.target.value as 'ACTIVE' | 'INACTIVE' | 'TRANSFERRED' | 'ALL');
              }}
            >
              <option value="ACTIVE">Active Students</option>
              <option value="INACTIVE">Inactive</option>
              <option value="TRANSFERRED">Transferred</option>
              <option value="ALL">All Statuses</option>
            </select>
          )}
          {canManageClasses && sectionFilter && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              style={{ padding: '8px 10px' }}
              title="Edit selected section name"
              aria-label="Edit selected section"
              onClick={() => openEditSectionModal(sectionFilter)}
            >
              <Pencil size={15} />
            </Button>
          )}
        </div>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadData(true)} />
      ) : (
        <>
          <DataTable
            rows={students}
            rowKey={(s) => s.id}
            emptyTitle="No students found"
            columns={[
              { key: 'adm', header: 'Admission No', render: (s) => <strong>{s.admissionNo}</strong> },
              { key: 'name', header: 'Student Name', render: (s) => s.fullName },
              {
                key: 'class',
                header: 'Class & Section',
                render: (s) => `${s.section?.schoolClass?.name ?? ''} - ${s.section?.name ?? ''}`,
              },
              { key: 'roll', header: 'Roll No', render: (s) => s.rollNo ?? '—' },
              {
                key: 'parentName',
                header: 'Parent Name',
                render: (s) => getActiveParentLink(s)?.parentUser.fullName || '—',
              },
              {
                key: 'parentContact',
                header: 'Parent Contact',
                render: (s) => getActiveParentLink(s)?.parentUser.phone || s.guardianPhone || '—',
              },
              {
                key: 'status',
                header: 'Status',
                render: (s) => {
                  const st = s.status ?? (s.isActive ? 'ACTIVE' : 'INACTIVE');
                  return (
                    <Badge variant={st === 'ACTIVE' ? 'primary' : st === 'TRANSFERRED' ? 'accent' : 'danger'}>
                      {st}
                    </Badge>
                  );
                },
              },
              ...(canManageStudents
                ? [
                    {
                      key: 'actions',
                      header: 'Actions',
                      render: (s: StudentRecord) => (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <Button
                            size="sm"
                            variant="outline"
                            style={{ padding: '6px 9px' }}
                            title="Edit student & parent"
                            aria-label={`Edit ${s.fullName}`}
                            onClick={() => {
                              const activeLink = getActiveParentLink(s);
                              const existingParent = activeLink?.parentUser;
                              const rel = activeLink?.relationship;
                              setEditingStudent(s);
                              setEditFullName(s.fullName);
                              setEditSectionId(s.sectionId);
                              setEditRollNo(s.rollNo ?? '');
                              setEditDateOfBirth(s.dateOfBirth ? String(s.dateOfBirth).slice(0, 10) : '');
                              setEditGender(s.gender ?? '');
                              setEditBloodGroup(s.bloodGroup ?? '');
                              setEditAddress(s.address ?? '');
                              setEditStatus(s.status ?? (s.isActive ? 'ACTIVE' : 'INACTIVE'));
                              setEditParentName(existingParent?.fullName ?? '');
                              setEditParentPhone(existingParent?.phone ?? s.guardianPhone ?? '');
                              setEditRelationship(
                                rel === 'FATHER' || rel === 'MOTHER' || rel === 'GUARDIAN' ? rel : 'GUARDIAN',
                              );
                              void loadParentsLazy();
                            }}
                          >
                            <Pencil size={15} />
                          </Button>
                          <Button
                            size="sm"
                            variant="danger"
                            style={{ padding: '6px 9px' }}
                            title="Deactivate student"
                            aria-label={`Delete ${s.fullName}`}
                            onClick={() => setDeletingStudent(s)}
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
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </>
      )}

      <Modal open={studentModal} title="Add Student & Link Parent" onClose={() => setStudentModal(false)} maxWidth={820}>
        <form onSubmit={handleCreateStudent}>
          <div className="grid-3">
            <FormField label="Admission No">
              <div style={{ display: 'flex', gap: 6 }}>
                <input className="input" value={admissionNo} onChange={(e) => setAdmissionNo(e.target.value)} />
                <Button type="button" size="sm" variant="outline" title="Generate next ID" onClick={handleAutoAdmissionNo}>
                  <Wand2 size={14} />
                </Button>
              </div>
            </FormField>
            <FormField label="Roll Number">
              <input className="input" value={rollNo} onChange={(e) => setRollNo(e.target.value)} />
            </FormField>
            <FormField label="Student Full Name" required>
              <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </FormField>
          </div>
          <div className="grid-4">
            <FormField label="Class & Section" required>
              <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)} required>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.schoolClass?.name} - {sec.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Date of Birth">
              <input className="input" type="date" value={dateOfBirth} onChange={(e) => setDateOfBirth(e.target.value)} />
            </FormField>
            <FormField label="Gender">
              <select className="select" value={gender} onChange={(e) => setGender(e.target.value)}>
                <option value="">-- Select --</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </FormField>
            <FormField label="Blood Group">
              <input className="input" placeholder="e.g. O+" value={bloodGroup} onChange={(e) => setBloodGroup(e.target.value)} />
            </FormField>
          </div>
          <div className={registeredParents.length > 0 ? 'grid-2' : undefined}>
            <FormField label="Residential Address">
              <input className="input" value={address} onChange={(e) => setAddress(e.target.value)} />
            </FormField>
            {registeredParents.length > 0 && (
              <FormField
                label="Registered Parents"
                hint={!isPrincipal ? 'Admin-created parent accounts only.' : undefined}
              >
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    const chosen = registeredParents.find((p) => p.id === e.target.value);
                    if (chosen) {
                      setParentFullName(chosen.fullName);
                      setGuardianPhone(chosen.phone);
                    }
                  }}
                >
                  <option value="">-- Choose registered parent --</option>
                  {registeredParents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.phone})
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </div>
          <div className="grid-3">
            <FormField label={isPrincipal ? 'Parent Full Name' : 'Parent Full Name (Admin-created)'} required={isPrincipal}>
              <input
                className="input"
                value={parentFullName}
                onChange={(e) => setParentFullName(e.target.value)}
                required={isPrincipal}
                disabled={!isPrincipal}
                placeholder={!isPrincipal ? 'Pick registered parent above' : ''}
              />
            </FormField>
            <FormField label={isPrincipal ? 'Parent Mobile Number' : 'Guardian Contact Number (optional)'} required={isPrincipal}>
              <input
                className="input"
                value={guardianPhone}
                onChange={(e) => setGuardianPhone(e.target.value)}
                required={isPrincipal}
              />
            </FormField>
            <FormField label="Relationship">
              <select
                className="select"
                value={parentRelationship}
                onChange={(e) => setParentRelationship(e.target.value as 'FATHER' | 'MOTHER' | 'GUARDIAN')}
              >
                <option value="FATHER">Father</option>
                <option value="MOTHER">Mother</option>
                <option value="GUARDIAN">Guardian</option>
              </select>
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            Save Student
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(editingStudent)}
        title={`Edit Student — ${editingStudent?.fullName ?? ''}`}
        onClose={() => setEditingStudent(null)}
        maxWidth={820}
      >
        <form onSubmit={handleEditStudent}>
          <div className="grid-3">
            <FormField label="Student Full Name" required>
              <input className="input" value={editFullName} onChange={(e) => setEditFullName(e.target.value)} required />
            </FormField>
            <FormField label="Roll Number">
              <input className="input" value={editRollNo} onChange={(e) => setEditRollNo(e.target.value)} />
            </FormField>
            <FormField label="Class & Section" required>
              <select className="select" value={editSectionId} onChange={(e) => setEditSectionId(e.target.value)} required>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.schoolClass?.name} - {sec.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid-4">
            <FormField label="Student Status" required>
              <select
                className="select"
                value={editStatus}
                onChange={(e) => setEditStatus(e.target.value as StudentStatus)}
              >
                <option value="ACTIVE">ACTIVE</option>
                <option value="INACTIVE">INACTIVE</option>
                <option value="TRANSFERRED">TRANSFERRED</option>
              </select>
            </FormField>
            <FormField label="Date of Birth">
              <input className="input" type="date" value={editDateOfBirth} onChange={(e) => setEditDateOfBirth(e.target.value)} />
            </FormField>
            <FormField label="Gender">
              <select className="select" value={editGender} onChange={(e) => setEditGender(e.target.value)}>
                <option value="">-- Select --</option>
                <option value="Male">Male</option>
                <option value="Female">Female</option>
                <option value="Other">Other</option>
              </select>
            </FormField>
            <FormField label="Blood Group">
              <input className="input" value={editBloodGroup} onChange={(e) => setEditBloodGroup(e.target.value)} />
            </FormField>
          </div>
          <div className={registeredParents.length > 0 ? 'grid-2' : undefined}>
            <FormField label="Address">
              <input className="input" value={editAddress} onChange={(e) => setEditAddress(e.target.value)} />
            </FormField>
            {registeredParents.length > 0 && (
              <FormField label="Registered Parents">
                <select
                  className="select"
                  value=""
                  onChange={(e) => {
                    const chosen = registeredParents.find((p) => p.id === e.target.value);
                    if (chosen) {
                      setEditParentName(chosen.fullName);
                      setEditParentPhone(chosen.phone);
                    }
                  }}
                >
                  <option value="">-- Choose registered parent --</option>
                  {registeredParents.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.fullName} ({p.phone})
                    </option>
                  ))}
                </select>
              </FormField>
            )}
          </div>
          <div className="grid-3">
            <FormField label={isPrincipal ? 'Parent Full Name' : 'Linked Parent Name (Admin-only)'}>
              <input
                className="input"
                value={editParentName}
                onChange={(e) => setEditParentName(e.target.value)}
                disabled={!isPrincipal}
              />
            </FormField>
            <FormField label={isPrincipal ? 'Parent Mobile Number' : 'Guardian Contact Number'}>
              <input
                className="input"
                value={editParentPhone}
                onChange={(e) => setEditParentPhone(e.target.value)}
                disabled={!isPrincipal}
              />
            </FormField>
            <FormField label="Relationship">
              <select
                className="select"
                value={editRelationship}
                onChange={(e) => setEditRelationship(e.target.value as 'FATHER' | 'MOTHER' | 'GUARDIAN')}
              >
                <option value="FATHER">FATHER</option>
                <option value="MOTHER">MOTHER</option>
                <option value="GUARDIAN">GUARDIAN</option>
              </select>
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            Save Changes
          </Button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletingStudent)}
        title="Deactivate Student"
        message={`Mark ${deletingStudent?.fullName ?? 'this student'} (${deletingStudent?.admissionNo ?? ''}) as inactive? Academic and attendance records are preserved.`}
        confirmLabel="Deactivate"
        busy={deletingBusy}
        onConfirm={handleDeleteStudent}
        onCancel={() => setDeletingStudent(null)}
      />

      <Modal open={classModal} title="Create Class / Section" onClose={() => setClassModal(false)}>
        <form onSubmit={handleCreateClassSection}>
          <FormField label="Select Existing Class">
            <select className="select" value={selectedClassId} onChange={(e) => setSelectedClassId(e.target.value)}>
              <option value="">-- Create a new class below --</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Or New Class Name" hint="Leave empty if adding section to an existing class">
            <input className="input" value={className} onChange={(e) => setClassName(e.target.value)} placeholder="e.g. Class 12" />
          </FormField>
          <FormField label="Section Name" required>
            <input className="input" value={sectionName} onChange={(e) => setSectionName(e.target.value)} required />
          </FormField>
          <Button type="submit" variant="accent">
            Save Class & Section
          </Button>
        </form>
      </Modal>

      <Modal open={editSectionModal} title="Edit Class & Section" onClose={() => setEditSectionModal(false)}>
        <form onSubmit={handleUpdateSection}>
          <FormField label="Select Class & Section" required>
            <select
              className="select"
              value={editSecTargetId}
              onChange={(e) => {
                const nextId = e.target.value;
                setEditSecTargetId(nextId);
                const chosen = sections.find((s) => s.id === nextId);
                if (chosen) {
                  setEditSecClassName(chosen.schoolClass?.name ?? '');
                  setEditSecName(chosen.name);
                }
              }}
              required
            >
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid-2">
            <FormField label="Class Name" required>
              <input
                className="input"
                value={editSecClassName}
                onChange={(e) => setEditSecClassName(e.target.value)}
                required
              />
            </FormField>
            <FormField label="Section Name" required>
              <input
                className="input"
                value={editSecName}
                onChange={(e) => setEditSecName(e.target.value)}
                required
              />
            </FormField>
          </div>
          <Button type="submit" variant="accent" disabled={savingSection}>
            {savingSection ? 'Saving...' : 'Save Changes'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
