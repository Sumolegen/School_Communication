import React, { useCallback, useEffect, useState } from 'react';
import { ArrowUpRight, CheckCircle2, FolderKanban, Pencil, Plus, Power, Users } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { isPrincipalOrAdmin } from '@/constants';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { staffService } from '@/services/staff.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, ClassSection, SchoolClass, StaffMember, StudentRecord } from '@/types';

function isSeniorSecondaryClassName(name: string): boolean {
  const n = name.trim().toLowerCase().replace(/\s+/g, ' ');
  return n === 'class 11' || n === 'class 12' || n === 'grade 11' || n === 'grade 12';
}

export const ClassesPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();

  const isPrincipal = isPrincipalOrAdmin(user?.role);
  const canManageClasses = isPrincipal && hasPermission('CLASS_MANAGE');
  const canAssignSecretary = isPrincipal && hasPermission('STAFF_HIERARCHY_MANAGE');
  const canPromoteStudents = hasPermission('STUDENT_PROMOTE') && (isPrincipal || user?.role === 'VICE_PRINCIPAL');

  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [secretaries, setSecretaries] = useState<StaffMember[]>([]);
  const [teachers, setTeachers] = useState<StaffMember[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Selected class students drawer modal
  const [viewingClass, setViewingClass] = useState<SchoolClass | null>(null);
  const [classStudents, setClassStudents] = useState<StudentRecord[]>([]);
  const [loadingClassStudents, setLoadingClassStudents] = useState(false);

  // Create/Edit class modal
  const [classModalOpen, setClassModalOpen] = useState(false);
  const [editingClass, setEditingClass] = useState<SchoolClass | null>(null);
  const [classNameInput, setClassNameInput] = useState('');
  const [displayOrderInput, setDisplayOrderInput] = useState('');

  // Create Section modal
  const [sectionModalOpen, setSectionModalOpen] = useState(false);
  const [targetClassId, setTargetClassId] = useState('');
  const [sectionNameInput, setSectionNameInput] = useState('A');
  const [sectionTeacherId, setSectionTeacherId] = useState('');

  // Assign Secretary modal
  const [assignSecretaryClass, setAssignSecretaryClass] = useState<SchoolClass | null>(null);
  const [selectedSecretaryId, setSelectedSecretaryId] = useState('');

  // Promote Students modal
  const [promoteModalOpen, setPromoteModalOpen] = useState(false);
  const [promoteSourceSectionId, setPromoteSourceSectionId] = useState('');
  const [promoteTargetSectionId, setPromoteTargetSectionId] = useState('');
  const [sourceStudents, setSourceStudents] = useState<StudentRecord[]>([]);
  const [selectedStudentIds, setSelectedStudentIds] = useState<string[]>([]);
  const [promoting, setPromoting] = useState(false);

  // Academic year modal
  const [yearModalOpen, setYearModalOpen] = useState(false);
  const [newYearName, setNewYearName] = useState('');
  const [newYearStart, setNewYearStart] = useState('');
  const [newYearEnd, setNewYearEnd] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, secRes, yearList] = await Promise.all([
        studentsService.listClasses(),
        studentsService.listSections(),
        schoolService.listAcademicYears().catch(() => []),
      ]);
      setClasses(clsRes);
      setSections(secRes);
      setAcademicYears(yearList);
      if (clsRes[0]) setTargetClassId((prev) => prev || clsRes[0].id);
      if (secRes[0]) {
        setPromoteSourceSectionId((prev) => prev || secRes[0].id);
        setPromoteTargetSectionId((prev) => prev || secRes[0].id);
      }

      if (isPrincipal) {
        const [secStaff, teacherStaff] = await Promise.all([
          staffService.listStaff({ roleCode: 'SECRETARY', limit: 50 }),
          staffService.listStaff({ teachersOnly: true, limit: 100 }),
        ]);
        setSecretaries(secStaff.items);
        setTeachers(teacherStaff.items);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isPrincipal]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const loadSourceStudents = useCallback(async (secId: string) => {
    if (!secId) {
      setSourceStudents([]);
      setSelectedStudentIds([]);
      return;
    }
    try {
      const res = await studentsService.listStudents({ sectionId: secId, status: 'ACTIVE', limit: 100 });
      setSourceStudents(res.items);
      setSelectedStudentIds(res.items.map((s) => s.id));
    } catch {
      setSourceStudents([]);
    }
  }, []);

  useEffect(() => {
    if (promoteModalOpen && promoteSourceSectionId) {
      void loadSourceStudents(promoteSourceSectionId);
    }
  }, [promoteModalOpen, promoteSourceSectionId, loadSourceStudents]);

  const openClassStudents = async (cls: SchoolClass) => {
    setViewingClass(cls);
    setLoadingClassStudents(true);
    try {
      const res = await studentsService.listStudents({ classId: cls.id, status: 'ALL', limit: 100 });
      setClassStudents(res.items);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
      setClassStudents([]);
    } finally {
      setLoadingClassStudents(false);
    }
  };

  const handleSaveClass = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const displayOrder = displayOrderInput.trim() ? Number(displayOrderInput) : undefined;
      if (editingClass) {
        await studentsService.updateClass(editingClass.id, {
          name: classNameInput.trim(),
          ...(displayOrder !== undefined ? { displayOrder } : {}),
        });
        showToast('success', `Updated class ${classNameInput.trim()}.`);
      } else {
        await studentsService.createClass({
          name: classNameInput.trim(),
          ...(displayOrder !== undefined ? { displayOrder } : {}),
        });
        showToast('success', `Created class ${classNameInput.trim()}.`);
      }
      setClassModalOpen(false);
      setEditingClass(null);
      setClassNameInput('');
      setDisplayOrderInput('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleToggleClassActive = async (cls: SchoolClass) => {
    try {
      const next = cls.isActive === false;
      await studentsService.updateClass(cls.id, { isActive: next });
      showToast('success', `${cls.name} ${next ? 'activated' : 'deactivated'}.`);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleCreateSection = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await studentsService.createSection({
        classId: targetClassId,
        name: sectionNameInput.trim(),
        ...(sectionTeacherId ? { classTeacherId: sectionTeacherId } : {}),
      });
      showToast('success', 'Section created successfully.');
      setSectionModalOpen(false);
      setSectionNameInput('A');
      setSectionTeacherId('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleAssignSecretary = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignSecretaryClass) return;
    try {
      await studentsService.assignSecretaryToClass(
        assignSecretaryClass.id,
        selectedSecretaryId || null,
      );
      showToast('success', `Updated secretary assignment for ${assignSecretaryClass.name}.`);
      setAssignSecretaryClass(null);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handlePromote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedStudentIds.length === 0 || !promoteTargetSectionId || promoting) {
      showToast('error', 'Select at least one student and a target class section.');
      return;
    }
    setPromoting(true);
    try {
      const res = await studentsService.promoteStudents({
        studentIds: selectedStudentIds,
        targetSectionId: promoteTargetSectionId,
      });
      showToast(
        'success',
        `Promoted ${res.promotedCount} student(s) to ${res.targetSection.className} - ${res.targetSection.name}.`,
      );
      setPromoteModalOpen(false);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setPromoting(false);
    }
  };

  const handleCreateAcademicYear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await schoolService.createAcademicYear({
        name: newYearName.trim(),
        startDate: newYearStart,
        endDate: newYearEnd,
        isCurrent: true,
      });
      showToast('success', `Academic year ${newYearName.trim()} created & activated.`);
      setNewYearName('');
      setNewYearStart('');
      setNewYearEnd('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Class Management (LKG – Class 12)"
        subtitle="Manage school classes, sections, class teachers, secretary assignments, academic years & student promotion"
        actions={
          <>
            {canPromoteStudents && sections.length > 0 && (
              <Button variant="outline" onClick={() => setPromoteModalOpen(true)}>
                <ArrowUpRight size={16} /> Promote Students
              </Button>
            )}
            {isPrincipal && hasPermission('ACADEMIC_YEAR_MANAGE') && (
              <Button variant="outline" onClick={() => setYearModalOpen(true)}>
                <FolderKanban size={16} /> Academic Years
              </Button>
            )}
            {canManageClasses && (
              <>
                <Button variant="outline" onClick={() => setSectionModalOpen(true)}>
                  <Plus size={16} /> Add Section
                </Button>
                <Button
                  variant="accent"
                  onClick={() => {
                    setEditingClass(null);
                    setClassNameInput('');
                    setDisplayOrderInput('');
                    setClassModalOpen(true);
                  }}
                >
                  <Plus size={16} /> Add Class
                </Button>
              </>
            )}
          </>
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <DataTable
          rows={classes}
          rowKey={(c) => c.id}
          emptyTitle="No classes configured"
          columns={[
            {
              key: 'name',
              header: 'Class',
              render: (c) => (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <strong>{c.name}</strong>
                  {c.isActive === false && <Badge variant="danger">Inactive</Badge>}
                </div>
              ),
            },
            {
              key: 'sections',
              header: 'Sections & Class Teachers',
              render: (c) =>
                c.sections?.length ? (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {c.sections.map((sec) => (
                      <Badge key={sec.id} variant="default">
                        Sec {sec.name} ({sec._count?.students ?? 0})
                        {sec.classTeacher?.user?.fullName ? ` • ${sec.classTeacher.user.fullName}` : ''}
                      </Badge>
                    ))}
                  </div>
                ) : (
                  'No sections'
                ),
            },
            {
              key: 'secretary',
              header: 'Managed By',
              render: (c) =>
                isSeniorSecondaryClassName(c.name) ? (
                  <Badge variant="accent">Principal (Direct)</Badge>
                ) : c.secretaryAssignment ? (
                  <Badge variant="primary">
                    {c.secretaryAssignment.fullName} ({c.secretaryAssignment.employeeCode})
                  </Badge>
                ) : (
                  <span style={{ color: 'var(--text-muted)', fontSize: '0.84rem' }}>Unassigned</span>
                ),
            },
            {
              key: 'students',
              header: 'Students',
              render: (c) =>
                (c.sections ?? []).reduce((sum, sec) => sum + (sec._count?.students ?? 0), 0),
            },
            {
              key: 'actions',
              header: 'Actions',
              render: (c) => (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => openClassStudents(c)}
                    title="View class-wise students"
                  >
                    <Users size={14} /> Students
                  </Button>
                  {canAssignSecretary && !isSeniorSecondaryClassName(c.name) && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        setAssignSecretaryClass(c);
                        setSelectedSecretaryId(c.secretaryAssignment?.staffId ?? '');
                      }}
                    >
                      Assign Secretary
                    </Button>
                  )}
                  {canManageClasses && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        style={{ padding: '6px 8px' }}
                        title="Edit class"
                        onClick={() => {
                          setEditingClass(c);
                          setClassNameInput(c.name);
                          setDisplayOrderInput(String(c.displayOrder));
                          setClassModalOpen(true);
                        }}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant={c.isActive === false ? 'primary' : 'danger'}
                        style={{ padding: '6px 8px' }}
                        title={c.isActive === false ? 'Activate class' : 'Deactivate class'}
                        onClick={() => handleToggleClassActive(c)}
                      >
                        <Power size={14} />
                      </Button>
                    </>
                  )}
                </div>
              ),
            },
          ]}
        />
      )}

      {/* Class-wise student list modal */}
      <Modal
        open={Boolean(viewingClass)}
        title={`Class-Wise Student List — ${viewingClass?.name ?? ''}`}
        onClose={() => setViewingClass(null)}
      >
        {loadingClassStudents ? (
          <LoadingState message="Loading students..." />
        ) : classStudents.length === 0 ? (
          <p style={{ color: 'var(--text-muted)' }}>No students enrolled in {viewingClass?.name}.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {classStudents.map((stu) => (
              <div
                key={stu.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'var(--bg-muted)',
                }}
              >
                <div>
                  <strong>{stu.fullName}</strong>{' '}
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    ({stu.admissionNo}) • Sec {stu.section?.name}
                  </span>
                </div>
                <Badge variant={stu.isActive ? 'primary' : 'danger'}>
                  {stu.status ?? (stu.isActive ? 'ACTIVE' : 'INACTIVE')}
                </Badge>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* Add / Edit Class Modal */}
      <Modal
        open={classModalOpen}
        title={editingClass ? `Edit Class — ${editingClass.name}` : 'Create New Class'}
        onClose={() => setClassModalOpen(false)}
      >
        <form onSubmit={handleSaveClass}>
          <FormField label="Class Name" required>
            <input
              className="input"
              placeholder="e.g. LKG, UKG, Class 1, Class 11"
              value={classNameInput}
              onChange={(e) => setClassNameInput(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Display Order">
            <input
              className="input"
              type="number"
              min={0}
              placeholder="Auto-inferred if blank"
              value={displayOrderInput}
              onChange={(e) => setDisplayOrderInput(e.target.value)}
            />
          </FormField>
          <Button type="submit" variant="accent">
            {editingClass ? 'Save Changes' : 'Create Class'}
          </Button>
        </form>
      </Modal>

      {/* Create Section Modal */}
      <Modal open={sectionModalOpen} title="Add Section to Class" onClose={() => setSectionModalOpen(false)}>
        <form onSubmit={handleCreateSection}>
          <FormField label="Class" required>
            <select
              className="select"
              value={targetClassId}
              onChange={(e) => setTargetClassId(e.target.value)}
              required
            >
              {classes
                .filter((c) => c.isActive !== false)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
            </select>
          </FormField>
          <FormField label="Section Name" required>
            <input
              className="input"
              placeholder="e.g. A, B, C"
              value={sectionNameInput}
              onChange={(e) => setSectionNameInput(e.target.value)}
              required
            />
          </FormField>
          <FormField label="Class Teacher (optional)">
            <select
              className="select"
              value={sectionTeacherId}
              onChange={(e) => setSectionTeacherId(e.target.value)}
            >
              <option value="">-- Assign Later --</option>
              {teachers.map((t) => {
                const existingSection = sections.find((s) => s.classTeacherId === t.id);
                return (
                  <option key={t.id} value={t.id} disabled={Boolean(existingSection)}>
                    {t.user.fullName} ({t.employeeCode})
                    {existingSection
                      ? ` — Already Class Teacher for ${existingSection.schoolClass?.name ?? 'Class'} - ${existingSection.name}`
                      : ''}
                  </option>
                );
              })}
            </select>
          </FormField>
          <Button type="submit" variant="accent">
            Create Section
          </Button>
        </form>
      </Modal>

      {/* Assign Secretary Modal */}
      <Modal
        open={Boolean(assignSecretaryClass)}
        title={`Assign Secretary Staff — ${assignSecretaryClass?.name ?? ''}`}
        onClose={() => setAssignSecretaryClass(null)}
      >
        <form onSubmit={handleAssignSecretary}>
          <FormField label="Secretary Staff Member">
            <select
              className="select"
              value={selectedSecretaryId}
              onChange={(e) => setSelectedSecretaryId(e.target.value)}
            >
              <option value="">-- Unassigned (Principal Managed) --</option>
              {secretaries.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.user.fullName} ({s.employeeCode})
                </option>
              ))}
            </select>
          </FormField>
          <Button type="submit" variant="accent">
            Save Class Assignment
          </Button>
        </form>
      </Modal>

      {/* Promote Students Modal */}
      <Modal
        open={promoteModalOpen}
        title="Promote Students to Next Class / Academic Year"
        onClose={() => setPromoteModalOpen(false)}
      >
        <form onSubmit={handlePromote}>
          <div className="grid-2">
            <FormField label="From Class & Section" required>
              <select
                className="select"
                value={promoteSourceSectionId}
                onChange={(e) => setPromoteSourceSectionId(e.target.value)}
                required
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.schoolClass?.name} - {s.name} ({s.academicYear?.name ?? ''})
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Promote To Class & Section" required>
              <select
                className="select"
                value={promoteTargetSectionId}
                onChange={(e) => setPromoteTargetSectionId(e.target.value)}
                required
              >
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.schoolClass?.name} - {s.name} ({s.academicYear?.name ?? ''})
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: '0.88rem', fontWeight: 600, marginBottom: 8 }}>
              Select Students ({selectedStudentIds.length}/{sourceStudents.length})
            </div>
            {sourceStudents.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>
                No active students found in this source section.
              </div>
            ) : (
              <div
                style={{
                  maxHeight: 200,
                  overflowY: 'auto',
                  border: '1px solid var(--border-color)',
                  borderRadius: 8,
                  padding: 8,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                {sourceStudents.map((stu) => {
                  const checked = selectedStudentIds.includes(stu.id);
                  return (
                    <label key={stu.id} style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: '0.88rem' }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) =>
                          setSelectedStudentIds((prev) =>
                            e.target.checked ? [...prev, stu.id] : prev.filter((id) => id !== stu.id),
                          )
                        }
                      />
                      <span>
                        {stu.fullName} ({stu.admissionNo})
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
          <Button type="submit" variant="accent" disabled={promoting || selectedStudentIds.length === 0}>
            {promoting ? 'Promoting...' : 'Promote Selected Students'}
          </Button>
        </form>
      </Modal>

      {/* Academic Years Modal */}
      <Modal open={yearModalOpen} title="Manage Academic Years" onClose={() => setYearModalOpen(false)}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
          {academicYears.map((y) => (
            <div
              key={y.id}
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                padding: '8px 12px',
                borderRadius: 8,
                background: 'var(--bg-muted)',
              }}
            >
              <div>
                <strong>{y.name}</strong>{' '}
                <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                  ({y.startDate.slice(0, 10)} → {y.endDate.slice(0, 10)})
                </span>
              </div>
              {y.isCurrent ? (
                <Badge variant="primary">
                  <CheckCircle2 size={12} /> Active
                </Badge>
              ) : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    await schoolService.setCurrentAcademicYear(y.id);
                    showToast('success', `${y.name} activated.`);
                    await loadData();
                  }}
                >
                  Activate
                </Button>
              )}
            </div>
          ))}
        </div>
        <form onSubmit={handleCreateAcademicYear}>
          <FormField label="New Academic Year" required>
            <input
              className="input"
              placeholder="e.g. 2027-2028"
              value={newYearName}
              onChange={(e) => setNewYearName(e.target.value)}
              required
            />
          </FormField>
          <div className="grid-2">
            <FormField label="Start Date" required>
              <input className="input" type="date" value={newYearStart} onChange={(e) => setNewYearStart(e.target.value)} required />
            </FormField>
            <FormField label="End Date" required>
              <input className="input" type="date" value={newYearEnd} onChange={(e) => setNewYearEnd(e.target.value)} required />
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            Add & Activate Academic Year
          </Button>
        </form>
      </Modal>
    </div>
  );
};
