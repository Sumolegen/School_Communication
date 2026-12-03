import React, { useCallback, useEffect, useState } from 'react';
import { CalendarDays, Clock, Pencil, Plus, Trash2, Users } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { staffService } from '@/services/staff.service';
import { studentsService } from '@/services/students.service';
import { timetableService } from '@/services/timetable.service';
import { ClassSection, DayOfWeek, StaffMember, SubjectItem, TimetableEntryItem } from '@/types';

const DAYS: DayOfWeek[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

export const TimetablePage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const isAdmin =
    user?.role === 'PRINCIPAL' ||
    user?.role === 'SCHOOL_ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'VICE_PRINCIPAL';
  const isTeacher = user?.role === 'TEACHER';
  const canManage = hasPermission('TIMETABLE_MANAGE');

  const [sections, setSections] = useState<ClassSection[]>([]);
  const [sectionsLoaded, setSectionsLoaded] = useState(false);
  const [sectionId, setSectionId] = useState(activeStudent?.sectionId ?? '');
  const [teacherView, setTeacherView] = useState<'SECTION' | 'MY'>('SECTION');
  const [filterTeacherId, setFilterTeacherId] = useState('');
  const [entries, setEntries] = useState<TimetableEntryItem[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingEntry, setEditingEntry] = useState<TimetableEntryItem | null>(null);
  const [formSectionId, setFormSectionId] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState<DayOfWeek>('MON');
  const [periodNo, setPeriodNo] = useState(1);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:45');
  const [subjectId, setSubjectId] = useState('');
  const [teacherStaffId, setTeacherStaffId] = useState('');

  useEffect(() => {
    if (activeStudent?.sectionId) {
      setSectionId(activeStudent.sectionId);
    }
  }, [activeStudent?.sectionId]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    setSectionsLoaded(false);

    studentsService
      .listSections()
      .then((list) => {
        if (cancelled) return;
        setSections(list);
        setSectionId((prev) => {
          if (activeStudent?.sectionId) return activeStudent.sectionId;
          if (prev && list.some((s) => s.id === prev)) return prev;
          return list[0]?.id ?? '';
        });
        setFormSectionId((prev) => (prev && list.some((s) => s.id === prev) ? prev : (list[0]?.id ?? '')));
      })
      .catch(() => {
        if (!cancelled) setSections([]);
      })
      .finally(() => {
        if (!cancelled) setSectionsLoaded(true);
      });

    if (canManage) {
      Promise.all([academicsService.listSubjects(), staffService.listStaff({ teachersOnly: true })])
        .then(([subj, st]) => {
          if (cancelled) return;
          setSubjects(subj);
          setStaffList(st.items);
          if (subj[0]) setSubjectId(subj[0].id);
          if (st.items[0]) setTeacherStaffId(st.items[0].id);
        })
        .catch(() => {});
    }

    return () => {
      cancelled = true;
    };
  }, [user?.id, canManage, activeStudent?.sectionId]);

  const loadSchedule = useCallback(async () => {
    if (!sectionsLoaded) return;
    if (isTeacher && teacherView === 'SECTION' && !sectionId) {
      setEntries([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const list = isTeacher
        ? await timetableService.getSchedule(
            teacherView === 'MY'
              ? { scope: 'MY_SCHEDULE' }
              : { scope: 'SECTION', sectionId: sectionId || undefined },
          )
        : isAdmin
          ? await timetableService.getSchedule({
              sectionId: sectionId || undefined,
              teacherStaffId: filterTeacherId || undefined,
            })
          : await timetableService.getSchedule({ sectionId: sectionId || undefined });
      setEntries(list);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [sectionsLoaded, isTeacher, isAdmin, teacherView, sectionId, filterTeacherId]);

  useEffect(() => {
    void loadSchedule();
  }, [loadSchedule]);

  const openCreateModal = () => {
    setEditingEntry(null);
    setFormSectionId(sectionId || sections[0]?.id || '');
    setDayOfWeek('MON');
    setPeriodNo(1);
    setStartTime('09:00');
    setEndTime('09:45');
    setSubjectId(subjects[0]?.id ?? '');
    setTeacherStaffId(staffList[0]?.id ?? '');
    setModalOpen(true);
  };

  const openEditModal = (item: TimetableEntryItem) => {
    setEditingEntry(item);
    setFormSectionId(item.sectionId);
    setDayOfWeek(item.dayOfWeek);
    setPeriodNo(item.periodNo);
    setStartTime(item.startTime);
    setEndTime(item.endTime);
    setSubjectId(item.subject.id);
    setTeacherStaffId(item.teacher.id);
    setModalOpen(true);
  };

  const handleSaveEntry = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (
        editingEntry &&
        (editingEntry.sectionId !== formSectionId ||
          editingEntry.dayOfWeek !== dayOfWeek ||
          editingEntry.periodNo !== periodNo)
      ) {
        await timetableService.removeEntry(editingEntry.id);
      }
      await timetableService.upsertEntry({
        sectionId: formSectionId,
        dayOfWeek,
        periodNo,
        startTime,
        endTime,
        subjectId,
        teacherStaffId,
      });
      showToast('success', 'Timetable period saved.');
      setModalOpen(false);
      setEditingEntry(null);
      await loadSchedule();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDeleteEntry = async (item: TimetableEntryItem) => {
    if (!window.confirm(`Delete ${item.dayOfWeek} Period ${item.periodNo} (${item.subject.name})?`)) return;
    try {
      await timetableService.removeEntry(item.id);
      showToast('success', 'Timetable period deleted.');
      await loadSchedule();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Weekly Timetable"
        subtitle="Day-by-day class schedule displaying period timings, subjects, and teachers"
        actions={
          <>
            {isTeacher && (
              <>
                <Button variant={teacherView === 'SECTION' ? 'primary' : 'outline'} onClick={() => setTeacherView('SECTION')}>
                  <Users size={16} /> Section Timetable
                </Button>
                <Button variant={teacherView === 'MY' ? 'primary' : 'outline'} onClick={() => setTeacherView('MY')}>
                  <CalendarDays size={16} /> My Timetable
                </Button>
              </>
            )}
            {canManage && (
              <Button variant="accent" onClick={openCreateModal}>
                <Plus size={16} /> Add / Update Period
              </Button>
            )}
          </>
        }
      />

      {(isAdmin || (isTeacher && teacherView === 'SECTION' && sections.length > 0) || (!isAdmin && !isTeacher && sections.length > 0)) && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          {sections.length > 0 && (
            <select
              aria-label="Class and Section"
              className="select"
              style={{ width: 'auto', minWidth: 220 }}
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
            >
              {isAdmin && <option value="">All Sections</option>}
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>
          )}
          {isAdmin && staffList.length > 0 && (
            <select
              aria-label="Teacher"
              className="select"
              style={{ width: 'auto', minWidth: 220 }}
              value={filterTeacherId}
              onChange={(e) => setFilterTeacherId(e.target.value)}
            >
              <option value="">All Teachers</option>
              {staffList.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.user.fullName}
                </option>
              ))}
            </select>
          )}
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadSchedule} />
      ) : isTeacher && teacherView === 'SECTION' && sections.length === 0 ? (
        <EmptyState title="No class & section assigned" description="Ask your school administrator to assign you to a class section." />
      ) : entries.length === 0 ? (
        <EmptyState
          title={
            isTeacher && teacherView === 'MY'
              ? 'No teaching periods assigned to you yet'
              : 'No timetable entries yet'
          }
        />
      ) : (
        <div className="grid-3">
          {DAYS.map((day) => {
            const dayEntries = entries.filter((e) => e.dayOfWeek === day).sort((a, b) => a.periodNo - b.periodNo);
            return (
              <div key={day} className="card">
                <h3 style={{ margin: '0 0 12px', color: 'var(--brand-primary)', borderBottom: '2px solid var(--brand-accent)', paddingBottom: 6 }}>
                  {day}
                </h3>
                {dayEntries.length === 0 ? (
                  <div style={{ color: 'var(--text-muted)', fontSize: '0.85rem' }}>No periods scheduled</div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    {dayEntries.map((item) => (
                      <div key={item.id} style={{ padding: 10, borderRadius: 8, background: 'var(--bg-muted)' }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                          <span>Period {item.periodNo}</span>
                          <span>
                            <Clock size={12} style={{ verticalAlign: 'middle' }} /> {item.startTime} – {item.endTime}
                          </span>
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8, marginTop: 2 }}>
                          <div>
                            <div style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>{item.subject.name}</div>
                            {(isTeacher && teacherView === 'MY') || (isAdmin && (!sectionId || filterTeacherId)) ? (
                              <div style={{ fontSize: '0.82rem', color: 'var(--brand-accent)', fontWeight: 600 }}>
                                {item.section?.schoolClass?.name} - {item.section?.name}
                              </div>
                            ) : null}
                            <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>{item.teacher.user.fullName}</div>
                          </div>
                          {canManage && (
                            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                              <Button
                                size="sm"
                                variant="outline"
                                title="Edit Period"
                                aria-label={`Edit ${item.dayOfWeek} Period ${item.periodNo}`}
                                onClick={() => openEditModal(item)}
                              >
                                <Pencil size={13} />
                              </Button>
                              <Button
                                size="sm"
                                variant="outline"
                                title="Delete Period"
                                aria-label={`Delete ${item.dayOfWeek} Period ${item.periodNo}`}
                                onClick={() => handleDeleteEntry(item)}
                              >
                                <Trash2 size={13} color="#dc2626" />
                              </Button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingEntry ? 'Edit Timetable Period' : 'Add / Update Timetable Period'}
        onClose={() => {
          setModalOpen(false);
          setEditingEntry(null);
        }}
      >
        <form onSubmit={handleSaveEntry}>
          <FormField label="Class & Section" required>
            <select className="select" value={formSectionId} onChange={(e) => setFormSectionId(e.target.value)} required>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>
          </FormField>
          <div className="grid-2">
            <FormField label="Day of Week" required>
              <select className="select" value={dayOfWeek} onChange={(e) => setDayOfWeek(e.target.value as DayOfWeek)}>
                {DAYS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Period #" required>
              <input className="input" type="number" min={1} max={12} value={periodNo} onChange={(e) => setPeriodNo(Number(e.target.value))} required />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Start Time" required>
              <input className="input" type="time" value={startTime} onChange={(e) => setStartTime(e.target.value)} required />
            </FormField>
            <FormField label="End Time" required>
              <input className="input" type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} required />
            </FormField>
          </div>
          <div className="grid-2">
            <FormField label="Subject" required>
              <select className="select" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Teacher" required>
              <select className="select" value={teacherStaffId} onChange={(e) => setTeacherStaffId(e.target.value)} required>
                {staffList.map((st) => (
                  <option key={st.id} value={st.id}>
                    {st.user.fullName}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            Save Period
          </Button>
        </form>
      </Modal>
    </div>
  );
};
