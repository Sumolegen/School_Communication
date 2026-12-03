import React, { useCallback, useEffect, useState } from 'react';
import { BarChart } from '@/components/charts/BarChart';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { StatusPill } from '@/components/common/StatusPill';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ClassSection, StudentRecord } from '@/types';

export const PerformancePage: React.FC = () => {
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
  const [selectedStudentId, setSelectedStudentId] = useState(activeStudent?.id ?? '');
  const [data, setData] = useState<{
    studentName: string;
    terms: Array<{
      termId: string;
      termName: string;
      termType: string;
      totalObtained: number;
      totalMax: number;
      overallPercentage: number;
      subjects: Array<{
        subjectName: string;
        marksObtained: number;
        maxMarks: number;
        percentage: number;
        grade: string;
        isPassed: boolean;
      }>;
    }>;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeStudent?.id) setSelectedStudentId(activeStudent.id);
  }, [activeStudent?.id]);

  useEffect(() => {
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

  const loadComparison = useCallback(async () => {
    if (!selectedStudentId) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setData(await academicsService.getTermComparison(selectedStudentId));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [selectedStudentId]);

  useEffect(() => {
    void loadComparison();
  }, [loadComparison]);

  return (
    <div>
      <PageHeader
        title="Term-Wise Academic Progress"
        subtitle="Tabular comparison across Unit Test, Quarterly, Half-Yearly, and Annual examinations"
      />

      {isStaffOrAdmin && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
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
          <select
            aria-label="Student"
            className="select"
            style={{ width: 'auto', minWidth: 240 }}
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
            disabled={students.length === 0}
          >
            {students.length === 0 ? (
              <option value="">No students in this section</option>
            ) : (
              students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.admissionNo})
                </option>
              ))
            )}
          </select>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadComparison} />
      ) : !data || data.terms.length === 0 ? (
        <EmptyState title="No term exam history available yet" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <BarChart
            title={`Academic Trajectory — ${data.studentName}`}
            orientation="vertical"
            items={data.terms.map((t) => ({
              label: t.termName,
              value: t.overallPercentage,
              sublabel: `${t.totalObtained}/${t.totalMax}`,
            }))}
          />
          {data.terms.map((term) => (
            <div key={term.termId} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <strong style={{ fontSize: '1.05rem', color: 'var(--brand-primary)' }}>
                  {term.termName} ({term.termType})
                </strong>
                <strong>
                  {term.totalObtained} / {term.totalMax} ({term.overallPercentage}%)
                </strong>
              </div>
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      <th>Subject</th>
                      <th>Marks</th>
                      <th>Percentage</th>
                      <th>Grade</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {term.subjects.map((s) => (
                      <tr key={s.subjectName}>
                        <td>{s.subjectName}</td>
                        <td>
                          {s.marksObtained} / {s.maxMarks}
                        </td>
                        <td>{s.percentage}%</td>
                        <td>
                          <strong>{s.grade}</strong>
                        </td>
                        <td>
                          <StatusPill status={s.isPassed ? 'PASS' : 'FAIL'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
