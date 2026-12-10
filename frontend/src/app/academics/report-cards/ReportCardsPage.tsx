import React, { useCallback, useEffect, useState } from 'react';
import { Printer, Search } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { StatusPill } from '@/components/common/StatusPill';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ClassSection, ExamTermItem, ReportCardResponse, StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, filterAndRankBySearch } from '@/utils';

export const ReportCardsPage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const isAdmin =
    user?.role === 'PRINCIPAL' ||
    user?.role === 'SCHOOL_ADMIN' ||
    user?.role === 'SUPER_ADMIN' ||
    user?.role === 'VICE_PRINCIPAL' ||
    user?.role === 'SECRETARY';
  const isStaffOrAdmin = isAdmin || user?.role === 'TEACHER';

  const [sections, setSections] = useState<ClassSection[]>([]);
  const [selectedSectionId, setSelectedSectionId] = useState('');
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState(activeStudent?.id ?? '');
  const [terms, setTerms] = useState<ExamTermItem[]>([]);
  const [selectedTermId, setSelectedTermId] = useState('');
  const [report, setReport] = useState<ReportCardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeStudent?.id) setSelectedStudentId(activeStudent.id);
  }, [activeStudent?.id]);

  useEffect(() => {
    academicsService.listExamTerms().then(setTerms).catch(() => {});
    if (isAdmin) {
      studentsService
        .listSections()
        .then((secList) => {
          setSections(secList);
          setSelectedSectionId((prev) => prev || secList[0]?.id || '');
        })
        .catch(() => {});
    } else if (isStaffOrAdmin) {
      studentsService
        .listStudents({ limit: 100 })
        .then((res) => {
          setStudents(res.items);
          if (!selectedStudentId && res.items[0]) setSelectedStudentId(res.items[0].id);
        })
        .catch(() => {});
    }
  }, [isAdmin, isStaffOrAdmin]);

  // Admin: filter students strictly to the selected Class & Section
  useEffect(() => {
    if (!isAdmin) return;
    if (!selectedSectionId) {
      setStudents([]);
      setSelectedStudentId('');
      return;
    }

    let cancelled = false;
    studentsService
      .listStudents({ sectionId: selectedSectionId, limit: 100 })
      .then((res) => {
        if (cancelled) return;
        setStudents(res.items);
        setSelectedStudentId((prev) =>
          res.items.some((s) => s.id === prev) ? prev : (res.items[0]?.id ?? ''),
        );
      })
      .catch(() => {
        if (!cancelled) {
          setStudents([]);
          setSelectedStudentId('');
        }
      });

    return () => {
      cancelled = true;
    };
  }, [isAdmin, selectedSectionId]);

  const loadReport = useCallback(async () => {
    if (!selectedStudentId) {
      setReport(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setReport(await academicsService.getReportCard(selectedStudentId, selectedTermId || undefined));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [selectedStudentId, selectedTermId]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  return (
    <div>
      <PageHeader
        title="Progress Report Card"
        subtitle="Formatted printable report card with subject marks, grades, percentage, and attendance"
        actions={
          report && (
            <Button variant="accent" onClick={() => window.print()}>
              <Printer size={16} /> Print / Save as PDF
            </Button>
          )
        }
      />

      <div className="card no-print" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        {isAdmin && (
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
        )}
        {isStaffOrAdmin && (
          <div style={{ position: 'relative', minWidth: 220, flex: '1 1 220px' }}>
            <Search
              size={15}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: 'var(--text-muted)',
                pointerEvents: 'none',
              }}
            />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search by name, class, or section..."
              aria-label="Search student by name, class, or section"
              value={studentSearch}
              onChange={(e) => {
                const nextVal = e.target.value;
                setStudentSearch(nextVal);
                if (nextVal.trim()) {
                  const matches = filterAndRankBySearch(students, nextVal, (s) => [
                    s.fullName,
                    s.admissionNo,
                    s.rollNo,
                    ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
                  ]);
                  if (matches.length > 0 && !matches.some((m) => m.id === selectedStudentId)) {
                    setSelectedStudentId(matches[0].id);
                  }
                }
              }}
            />
          </div>
        )}
        {isStaffOrAdmin && (
          <select
            aria-label="Student"
            className="select"
            style={{ width: 'auto', minWidth: 240 }}
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            disabled={students.length === 0}
          >
            {(() => {
              const filtered = filterAndRankBySearch(students, studentSearch, (s) => [
                s.fullName,
                s.admissionNo,
                s.rollNo,
                ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
              ]);
              if (filtered.length === 0) {
                return <option value="">{students.length === 0 ? 'No students in this section' : 'No matching students'}</option>;
              }
              return filtered.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.admissionNo})
                </option>
              ));
            })()}
          </select>
        )}
        <select
          aria-label="Exam Term"
          className="select"
          style={{ width: 'auto', minWidth: 200 }}
          value={selectedTermId}
          onChange={(e) => setSelectedTermId(e.target.value)}
        >
          <option value="">All Terms Combined</option>
          {terms.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadReport} />
      ) : !report ? (
        <EmptyState title="Select a student to view report card" />
      ) : (
        <div className="card" style={{ padding: 28 }}>
          <div
            style={{
              background: report.school.primaryColor || '#0F294A',
              color: '#ffffff',
              padding: 20,
              borderRadius: 12,
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div>
              <h2 style={{ margin: 0 }}>{report.school.name}</h2>
              <div style={{ fontSize: '0.84rem', opacity: 0.85 }}>
                Academic Progress Report • {report.examTerm?.name ?? 'Full Academic Year'}
              </div>
            </div>
            <div style={{ textAlign: 'right', fontSize: '0.84rem' }}>
              <div>Academic Year: {report.student.academicYear}</div>
              <div>{report.school.contactPhone ?? ''}</div>
            </div>
          </div>

          <div className="grid-4" style={{ margin: '18px 0', padding: 14, background: 'var(--bg-muted)', borderRadius: 10 }}>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Student</div>
              <strong>{report.student.fullName}</strong>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Admission No</div>
              <strong>{report.student.admissionNo}</strong>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Class & Section</div>
              <strong>
                {report.student.className} - {report.student.sectionName}
              </strong>
            </div>
            <div>
              <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>Attendance</div>
              <strong>{report.summary.attendancePercentage}%</strong>
            </div>
          </div>

          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Term</th>
                  <th>Subject</th>
                  <th>Marks</th>
                  <th>Max</th>
                  <th>%</th>
                  <th>Grade</th>
                  <th>Result</th>
                  <th>Remarks</th>
                </tr>
              </thead>
              <tbody>
                {report.subjects.length === 0 ? (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
                      No marks recorded yet for this selection.
                    </td>
                  </tr>
                ) : (
                  report.subjects.map((sub) => (
                    <tr key={sub.markId}>
                      <td>{sub.termName}</td>
                      <td>
                        <strong>{sub.subjectName}</strong>
                      </td>
                      <td>{sub.marksObtained}</td>
                      <td>{sub.maxMarks}</td>
                      <td>{sub.percentage}%</td>
                      <td>
                        <strong>{sub.grade}</strong>
                      </td>
                      <td>
                        <StatusPill status={sub.isPassed ? 'PASS' : 'FAIL'} />
                      </td>
                      <td>{sub.remarks ?? '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div
            style={{
              marginTop: 18,
              padding: 16,
              borderRadius: 10,
              background: 'var(--brand-primary-soft)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div>
              <strong>Total:</strong> {report.summary.totalObtained} / {report.summary.totalMax} ({report.summary.overallPercentage}%)
            </div>
            <div>
              <strong>Overall Grade:</strong> {report.summary.overallGrade}
            </div>
            <StatusPill status={report.summary.resultStatus} />
          </div>
        </div>
      )}
    </div>
  );
};
