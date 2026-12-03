import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Award, Save } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { StatusPill } from '@/components/common/StatusPill';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import {
  AssessmentItem,
  ClassSection,
  ExamMarkItem,
  ExamTermItem,
  ExamTermType,
  StudentRecord,
  SubjectItem,
} from '@/types';

interface ExamColumn {
  key: string;
  examTermId?: string;
  termType: ExamTermType;
  label: string;
}

const STANDARD_TERM_DEFS: Array<{ termType: ExamTermType; defaultLabel: string; order: number }> = [
  { termType: 'UNIT_TEST', defaultLabel: 'Unit Test', order: 1 },
  { termType: 'QUARTERLY', defaultLabel: 'Quarterly', order: 2 },
  { termType: 'HALF_YEARLY', defaultLabel: 'Half Yearly', order: 3 },
  { termType: 'ANNUAL', defaultLabel: 'Annual', order: 4 },
];

const TERM_ORDER_MAP: Record<ExamTermType, number> = {
  UNIT_TEST: 1,
  QUARTERLY: 2,
  HALF_YEARLY: 3,
  ANNUAL: 4,
};

function buildExamColumns(terms: ExamTermItem[]): ExamColumn[] {
  const existingCols: ExamColumn[] = [...terms]
    .sort((a, b) => {
      const orderDiff = (TERM_ORDER_MAP[a.termType] ?? 99) - (TERM_ORDER_MAP[b.termType] ?? 99);
      if (orderDiff !== 0) return orderDiff;
      return a.startDate.localeCompare(b.startDate) || a.name.localeCompare(b.name);
    })
    .map((t) => ({
      key: t.id,
      examTermId: t.id,
      termType: t.termType,
      label: t.name,
    }));

  const presentTypes = new Set(existingCols.map((c) => c.termType));
  for (const def of STANDARD_TERM_DEFS) {
    if (!presentTypes.has(def.termType)) {
      existingCols.push({
        key: `std_${def.termType}`,
        termType: def.termType,
        label: def.defaultLabel,
      });
    }
  }

  return existingCols.sort((a, b) => (TERM_ORDER_MAP[a.termType] ?? 99) - (TERM_ORDER_MAP[b.termType] ?? 99));
}

export const MarksPage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const isAdmin =
    user?.role === 'PRINCIPAL' ||
    user?.role === 'SCHOOL_ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'VICE_PRINCIPAL' ||
    user?.role === 'SECRETARY';
  // Admins have read-only access to marks and grades; only Teachers enter marks
  const canEnter = !isAdmin && hasPermission('MARKS_ENTER');

  const [terms, setTerms] = useState<ExamTermItem[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [marks, setMarks] = useState<ExamMarkItem[]>([]);

  // Admin read-only section -> student -> all terms & subjects state
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [adminSectionStudents, setAdminSectionStudents] = useState<StudentRecord[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState('');
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [studentMarks, setStudentMarks] = useState<ExamMarkItem[]>([]);

  // Teacher marks entry state (assessment-wise)
  const [mode, setMode] = useState<'VIEW' | 'ENTER'>(canEnter ? 'ENTER' : 'VIEW');
  const [assessments, setAssessments] = useState<AssessmentItem[]>([]);
  const [selectedAssessmentId, setSelectedAssessmentId] = useState('');
  const [sectionStudents, setSectionStudents] = useState<StudentRecord[]>([]);
  const [draftScores, setDraftScores] = useState<Record<string, { marks: string; remarks: string }>>({});

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    try {
      const [termList, assessmentList, subjectList, sectionList] = await Promise.all([
        academicsService.listExamTerms(),
        canEnter ? academicsService.listAssessments() : Promise.resolve([]),
        isAdmin ? academicsService.listSubjects() : Promise.resolve([]),
        isAdmin ? studentsService.listSections() : Promise.resolve([]),
      ]);
      setTerms(termList);
      if (canEnter) {
        setAssessments(assessmentList);
        setSelectedAssessmentId((prev) => prev || assessmentList[0]?.id || '');
      }
      if (isAdmin) {
        setSubjects(subjectList);
        setSections(sectionList);
        setSelectedSectionId((prev) => prev || sectionList[0]?.id || '');
      }
    } catch {
      // handled in data fetchers
    }
  }, [canEnter, isAdmin]);

  useEffect(() => {
    void loadMetadata();
  }, [loadMetadata]);

  // Admin: load students whenever selected Class & Section changes
  useEffect(() => {
    if (!isAdmin || !selectedSectionId) {
      if (isAdmin) setAdminSectionStudents([]);
      return;
    }

    let cancelled = false;
    studentsService
      .listStudents({ sectionId: selectedSectionId, limit: 100 })
      .then((res) => {
        if (cancelled) return;
        setAdminSectionStudents(res.items);
        setSelectedStudentId((prev) =>
          res.items.some((s) => s.id === prev) ? prev : (res.items[0]?.id ?? ''),
        );
      })
      .catch(() => {
        if (!cancelled) setAdminSectionStudents([]);
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedSectionId]);

  const examColumns = useMemo(() => buildExamColumns(terms), [terms]);
  const activeSubjects = useMemo(() => {
    const active = subjects.filter((s) => s.isActive);
    const list = active.length > 0 ? active : subjects;
    return [...list].sort((a, b) => a.name.localeCompare(b.name));
  }, [subjects]);

  const loadAdminStudentMarks = useCallback(async () => {
    if (!isAdmin) return;
    if (!selectedStudentId) {
      setStudentMarks([]);
      setLoading(false);
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await academicsService.listMarks({ studentId: selectedStudentId });
      setStudentMarks(data);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, selectedStudentId]);

  const loadViewMarks = useCallback(async () => {
    if (isAdmin) {
      await loadAdminStudentMarks();
      return;
    }

    setLoading(true);
    setError(null);
    try {
      const data = await academicsService.listMarks({
        studentId: activeStudent?.id,
        termId: selectedTermId || undefined,
      });
      setMarks(data);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isAdmin, loadAdminStudentMarks, activeStudent?.id, selectedTermId]);

  const loadAssessmentStudents = useCallback(async () => {
    const assessment = assessments.find((a) => a.id === selectedAssessmentId);
    if (!assessment) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [stuRes, existingMarks] = await Promise.all([
        studentsService.listStudents({ sectionId: assessment.sectionId, limit: 100 }),
        academicsService.listMarks({ assessmentId: assessment.id }),
      ]);
      setSectionStudents(stuRes.items);
      const existingMap = new Map(existingMarks.map((m) => [m.studentId, m]));
      const nextDraft: Record<string, { marks: string; remarks: string }> = {};
      for (const stu of stuRes.items) {
        const m = existingMap.get(stu.id);
        nextDraft[stu.id] = {
          marks: m ? String(m.marksObtained) : '',
          remarks: m?.remarks ?? '',
        };
      }
      setDraftScores(nextDraft);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [assessments, selectedAssessmentId]);

  useEffect(() => {
    if (isAdmin) {
      void loadAdminStudentMarks();
    } else if (mode === 'ENTER' && canEnter) {
      void loadAssessmentStudents();
    } else {
      void loadViewMarks();
    }
  }, [isAdmin, mode, canEnter, loadAdminStudentMarks, loadAssessmentStudents, loadViewMarks]);

  const getCellMark = (subjectId: string, col: ExamColumn): ExamMarkItem | undefined =>
    studentMarks.find(
      (m) =>
        m.assessment?.subjectId === subjectId &&
        (col.examTermId
          ? m.assessment?.examTermId === col.examTermId
          : m.assessment?.examTerm?.termType === col.termType),
    );

  const handleSaveMarks = async () => {
    const assessment = assessments.find((a) => a.id === selectedAssessmentId);
    if (!assessment) return;

    const entries = Object.entries(draftScores)
      .filter(([, val]) => val.marks.trim() !== '')
      .map(([studentId, val]) => ({
        studentId,
        marksObtained: Number(val.marks),
        remarks: val.remarks.trim() || undefined,
      }));

    if (entries.length === 0) {
      showToast('error', 'Enter marks for at least one student.');
      return;
    }

    setSaving(true);
    try {
      const res = await academicsService.bulkEnterMarks({ assessmentId: assessment.id, entries });
      showToast('success', `Saved marks for ${res.savedCount} student(s).`);
      await loadAssessmentStudents();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const selectedAdminStudent = adminSectionStudents.find((s) => s.id === selectedStudentId);
  const visibleAdminColumns = selectedTermId
    ? examColumns.filter((c) => c.examTermId === selectedTermId)
    : examColumns;

  const filteredViewMarks = selectedTermId
    ? studentMarks.filter((m) => m.assessment?.examTermId === selectedTermId)
    : studentMarks;

  return (
    <div>
      <PageHeader
        title="Marks & Examination Results"
        subtitle={
          isAdmin
            ? 'Read-only view of student marks, grades, percentage, and pass/fail status across all subjects and terms'
            : 'Subject-wise marks, grades, percentage, pass/fail status, and teacher remarks'
        }
        actions={
          canEnter && (
            <>
              <Button variant={mode === 'ENTER' ? 'primary' : 'outline'} onClick={() => setMode('ENTER')}>
                <Award size={16} /> Enter Marks
              </Button>
              <Button variant={mode === 'VIEW' ? 'primary' : 'outline'} onClick={() => setMode('VIEW')}>
                View Published Marks
              </Button>
            </>
          )
        }
      />

      {isAdmin ? (
        <>
          <div
            className="card"
            style={{
              marginBottom: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <select
              aria-label="Class and Section"
              className="select"
              style={{ width: 'auto', minWidth: 200 }}
              value={selectedSectionId}
              onChange={(e) => setSelectedSectionId(e.target.value)}
            >
              {sections.length === 0 && <option value="">No sections found</option>}
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>

            <select
              aria-label="Student"
              className="select"
              style={{ width: 'auto', minWidth: 240 }}
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(e.target.value)}
              disabled={adminSectionStudents.length === 0}
            >
              {adminSectionStudents.length === 0 ? (
                <option value="">No students in this section</option>
              ) : (
                adminSectionStudents.map((stu) => (
                  <option key={stu.id} value={stu.id}>
                    {stu.fullName} ({stu.rollNo ? `Roll #${stu.rollNo}` : stu.admissionNo})
                  </option>
                ))
              )}
            </select>

            <select
              aria-label="Exam Term"
              className="select"
              style={{ width: 'auto', minWidth: 200 }}
              value={selectedTermId}
              onChange={(e) => setSelectedTermId(e.target.value)}
            >
              <option value="">All Exam Terms</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.termType})
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={loadAdminStudentMarks} />
          ) : !selectedStudentId ? (
            <EmptyState
              title="No student selected"
              description="Select a Class & Section that has enrolled students to view marks and grades across all subjects."
            />
          ) : activeSubjects.length === 0 ? (
            <EmptyState title="No subjects configured for this school" />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div className="card">
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    flexWrap: 'wrap',
                    gap: 8,
                    marginBottom: 12,
                  }}
                >
                  <div>
                    <strong style={{ fontSize: '1.02rem', color: 'var(--brand-primary)' }}>
                      {selectedAdminStudent?.fullName} — All Subjects &amp; Exam Terms
                    </strong>{' '}
                    <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                      • {selectedAdminStudent?.admissionNo}
                      {selectedAdminStudent?.rollNo ? ` • Roll #${selectedAdminStudent.rollNo}` : ''}
                    </span>
                  </div>
                  <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                    View Only (Teachers manage marks)
                  </span>
                </div>

                <div className="table-wrap">
                  <table className="table">
                    <thead>
                      <tr>
                        <th style={{ minWidth: 160 }}>Subject</th>
                        {visibleAdminColumns.map((col) => (
                          <th key={col.key} style={{ minWidth: 145 }}>
                            {col.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {activeSubjects.map((subj) => (
                        <tr key={subj.id}>
                          <td>
                            <strong>{subj.name}</strong>
                            <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)' }}>{subj.code}</div>
                          </td>
                          {visibleAdminColumns.map((col) => {
                            const savedMark = getCellMark(subj.id, col);
                            if (!savedMark) {
                              return (
                                <td key={col.key} style={{ color: 'var(--text-muted)' }}>
                                  —
                                </td>
                              );
                            }
                            return (
                              <td key={col.key}>
                                <div style={{ fontWeight: 600 }}>
                                  {savedMark.marksObtained} / {savedMark.assessment?.maxMarks ?? 100}
                                </div>
                                <div style={{ marginTop: 4, display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.75rem' }}>
                                  <span>{savedMark.percentage}%</span>
                                  <strong>{savedMark.grade}</strong>
                                  <StatusPill status={savedMark.isPassed ? 'PASS' : 'FAIL'} />
                                </div>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                    <tfoot>
                      <tr style={{ background: 'var(--bg-muted)', fontWeight: 700 }}>
                        <td>Overall Total</td>
                        {visibleAdminColumns.map((col) => {
                          let obtained = 0;
                          let max = 0;
                          let count = 0;
                          for (const subj of activeSubjects) {
                            const savedMark = getCellMark(subj.id, col);
                            if (savedMark) {
                              obtained += savedMark.marksObtained;
                              max += savedMark.assessment?.maxMarks ?? 100;
                              count += 1;
                            }
                          }
                          const pct = max > 0 ? Number(((obtained / max) * 100).toFixed(1)) : 0;
                          return (
                            <td key={col.key}>
                              {count > 0 ? `${obtained} / ${max} (${pct}%)` : '—'}
                            </td>
                          );
                        })}
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </div>

              {filteredViewMarks.length > 0 && (
                <DataTable
                  rows={filteredViewMarks}
                  rowKey={(m) => m.id}
                  columns={[
                    { key: 'term', header: 'Term', render: (m) => m.assessment?.examTerm?.name ?? '—' },
                    { key: 'subject', header: 'Subject', render: (m) => <strong>{m.assessment?.subject?.name}</strong> },
                    {
                      key: 'score',
                      header: 'Marks',
                      render: (m) => `${m.marksObtained} / ${m.assessment?.maxMarks ?? 100}`,
                    },
                    { key: 'pct', header: '%', render: (m) => `${m.percentage}%` },
                    { key: 'grade', header: 'Grade', render: (m) => <strong>{m.grade}</strong> },
                    { key: 'status', header: 'Result', render: (m) => <StatusPill status={m.isPassed ? 'PASS' : 'FAIL'} /> },
                    { key: 'remarks', header: 'Remarks', render: (m) => m.remarks ?? '—' },
                  ]}
                />
              )}
            </div>
          )}
        </>
      ) : mode === 'ENTER' && canEnter ? (
        <>
          <div className="card" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <select
              className="select"
              style={{ width: 'auto', minWidth: 280 }}
              value={selectedAssessmentId}
              onChange={(e) => setSelectedAssessmentId(e.target.value)}
            >
              {assessments.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title} ({a.section?.schoolClass?.name} {a.section?.name} • Max {a.maxMarks})
                </option>
              ))}
            </select>
            <Button variant="accent" onClick={handleSaveMarks} disabled={saving || sectionStudents.length === 0}>
              <Save size={16} /> {saving ? 'Saving...' : 'Save All Marks'}
            </Button>
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={loadAssessmentStudents} />
          ) : sectionStudents.length === 0 ? (
            <EmptyState title="No students found in this assessment section" />
          ) : (
            <DataTable
              rows={sectionStudents}
              rowKey={(s) => s.id}
              columns={[
                { key: 'roll', header: 'Roll #', render: (s) => s.rollNo ?? '—' },
                { key: 'name', header: 'Student', render: (s) => <strong>{s.fullName}</strong> },
                {
                  key: 'marks',
                  header: 'Marks Obtained',
                  render: (s) => (
                    <input
                      type="number"
                      min={0}
                      max={assessments.find((a) => a.id === selectedAssessmentId)?.maxMarks ?? 100}
                      className="input"
                      style={{ width: 110 }}
                      value={draftScores[s.id]?.marks ?? ''}
                      onChange={(e) =>
                        setDraftScores((prev) => ({
                          ...prev,
                          [s.id]: { marks: e.target.value, remarks: prev[s.id]?.remarks ?? '' },
                        }))
                      }
                    />
                  ),
                },
                {
                  key: 'remarks',
                  header: 'Teacher Remarks',
                  render: (s) => (
                    <input
                      className="input"
                      placeholder="Optional remark..."
                      value={draftScores[s.id]?.remarks ?? ''}
                      onChange={(e) =>
                        setDraftScores((prev) => ({
                          ...prev,
                          [s.id]: { marks: prev[s.id]?.marks ?? '', remarks: e.target.value },
                        }))
                      }
                    />
                  ),
                },
              ]}
            />
          )}
        </>
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <select
              className="select"
              style={{ width: 'auto', minWidth: 220 }}
              value={selectedTermId}
              onChange={(e) => setSelectedTermId(e.target.value)}
            >
              <option value="">All Exam Terms</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.termType})
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <LoadingState />
          ) : error ? (
            <ErrorState message={error} onRetry={loadViewMarks} />
          ) : (
            <DataTable
              rows={marks}
              rowKey={(m) => m.id}
              emptyTitle="No marks published yet"
              columns={[
                { key: 'term', header: 'Term', render: (m) => m.assessment?.examTerm?.name ?? '—' },
                { key: 'subject', header: 'Subject', render: (m) => <strong>{m.assessment?.subject?.name}</strong> },
                {
                  key: 'score',
                  header: 'Marks',
                  render: (m) => `${m.marksObtained} / ${m.assessment?.maxMarks ?? 100}`,
                },
                { key: 'pct', header: '%', render: (m) => `${m.percentage}%` },
                { key: 'grade', header: 'Grade', render: (m) => <strong>{m.grade}</strong> },
                { key: 'status', header: 'Result', render: (m) => <StatusPill status={m.isPassed ? 'PASS' : 'FAIL'} /> },
                { key: 'remarks', header: 'Remarks', render: (m) => m.remarks ?? '—' },
              ]}
            />
          )}
        </>
      )}
    </div>
  );
};
