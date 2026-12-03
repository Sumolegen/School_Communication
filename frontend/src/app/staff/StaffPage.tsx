import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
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
  const initialSectionsCache = studentsService.getCachedSections() ?? [];

  const [staffList, setStaffList] = useState<StaffMember[]>(initialStaffCache?.items ?? []);
  const [sections, setSections] = useState<ClassSection[]>(initialSectionsCache);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(!initialStaffCache);
  const [error, setError] = useState<string | null>(null);

  const [staffModal, setStaffModal] = useState(false);
  const [assignModal, setAssignModal] = useState(false);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [employeeCode, setEmployeeCode] = useState('');
  const [designation, setDesignation] = useState('Subject Teacher');
  const [qualification, setQualification] = useState('');

  const [assignStaffId, setAssignStaffId] = useState(initialStaffCache?.items[0]?.id ?? '');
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
      setStaffList(cached.items);
      if (cached.items[0]) {
        setAssignStaffId((prev) => prev || cached.items[0].id);
      }
      setLoading(false);
    } else if (staffList.length === 0) {
      setLoading(true);
    }
    setError(null);
    try {
      const staffRes = await staffService.listStaff();
      setStaffList(staffRes.items);
      if (staffRes.items[0]) {
        setAssignStaffId((prev) => prev || staffRes.items[0].id);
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
            ...(isAdmin ? [{ key: 'phone', header: 'Mobile', render: (s: StaffMember) => s.user.phone ?? '—' }] : []),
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
    </div>
  );
};
