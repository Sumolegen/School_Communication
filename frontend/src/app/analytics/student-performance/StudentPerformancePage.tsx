import React, { useCallback, useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { BarChart } from '@/components/charts/BarChart';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth } from '@/hooks';
import { analyticsService } from '@/services/analytics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { StudentAnalyticsResponse, StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, filterAndRankBySearch } from '@/utils';

export const StudentPerformancePage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const isStaffOrAdmin =
    user?.role === 'PRINCIPAL' ||
    user?.role === 'SCHOOL_ADMIN' ||
    user?.role === 'VICE_PRINCIPAL' ||
    user?.role === 'SECRETARY' ||
    user?.role === 'TEACHER' ||
    user?.role === 'SUPER_ADMIN';

  const initialStudentsCache = isStaffOrAdmin ? studentsService.getCachedStudents({ limit: 100 }) : null;
  const initialStudentList = (initialStudentsCache?.items ?? []).filter((s) => s.isActive !== false);
  const initialStudentId = activeStudent?.id ?? initialStudentList[0]?.id ?? '';
  const initialAnalytics = initialStudentId ? analyticsService.getCachedStudentPerformance(initialStudentId) : null;

  const [students, setStudents] = useState<StudentRecord[]>(initialStudentList);
  const [studentSearch, setStudentSearch] = useState('');
  const [selectedStudentId, setSelectedStudentId] = useState(initialStudentId);
  const [data, setData] = useState<StudentAnalyticsResponse | null>(initialAnalytics);
  const [loading, setLoading] = useState(!initialAnalytics);
  const [loadingStudents, setLoadingStudents] = useState(isStaffOrAdmin && initialStudentList.length === 0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (activeStudent?.id) setSelectedStudentId(activeStudent.id);
  }, [activeStudent?.id]);

  const loadStudentsList = useCallback(async () => {
    if (!isStaffOrAdmin) return;
    const cached = studentsService.getCachedStudents({ limit: 100 });
    const cachedActive = (cached?.items ?? []).filter((s) => s.isActive !== false);
    if (cachedActive.length > 0) {
      setStudents(cachedActive);
      setSelectedStudentId((prev) => prev || cachedActive[0].id);
      setLoadingStudents(false);
    } else {
      setLoadingStudents(true);
    }
    setError(null);
    try {
      const res = await studentsService.listStudents({ limit: 100 });
      const activeItems = res.items.filter((s) => s.isActive !== false);
      setStudents(activeItems);
      if (activeItems[0]) {
        setSelectedStudentId((prev) => prev || activeItems[0].id);
      }
    } catch (err) {
      if (cachedActive.length === 0) {
        setError(getApiErrorMessage(err));
      }
    } finally {
      setLoadingStudents(false);
    }
  }, [isStaffOrAdmin]);

  useEffect(() => {
    void loadStudentsList();
  }, [loadStudentsList]);

  const loadAnalytics = useCallback(async () => {
    if (!selectedStudentId) {
      if (!loadingStudents) {
        setLoading(false);
      }
      return;
    }
    const cached = analyticsService.getCachedStudentPerformance(selectedStudentId);
    if (cached) {
      setData(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      setData(await analyticsService.getStudentPerformance(selectedStudentId));
    } catch (err) {
      if (!cached) {
        setError(getApiErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [selectedStudentId, loadingStudents]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  const handleRetry = () => {
    if (isStaffOrAdmin && students.length === 0) {
      void loadStudentsList();
    } else {
      void loadAnalytics();
    }
  };

  return (
    <div>
      <PageHeader title="Student Performance Analytics" subtitle="Subject proficiency breakdown and term progression" />

      {isStaffOrAdmin && students.length > 0 && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 12,
            alignItems: 'center',
          }}
        >
          <div style={{ position: 'relative' }}>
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
          <select
            className="select"
            value={selectedStudentId}
            onChange={(e) => setSelectedStudentId(e.target.value)}
          >
            {(() => {
              const filtered = filterAndRankBySearch(students, studentSearch, (s) => [
                s.fullName,
                s.admissionNo,
                s.rollNo,
                ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
              ]);
              if (filtered.length === 0) {
                return <option value="">No matching students found</option>;
              }
              return filtered.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.admissionNo}){s.section?.schoolClass?.name ? ` — ${s.section.schoolClass.name} ${s.section.name ?? ''}` : ''}
                </option>
              ));
            })()}
          </select>
        </div>
      )}

      {loading || loadingStudents ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={handleRetry} />
      ) : !data ? (
        <EmptyState title="Select a student to view analytics" />
      ) : (
        <div className="grid-2">
          <BarChart
            title={`Subject Averages — ${data.studentName}`}
            items={data.subjectBreakdown.map((s) => ({
              label: s.subjectName,
              value: s.averagePercentage,
              sublabel: `${s.assessmentsCount} test(s)`,
            }))}
          />
          <BarChart
            title="Term Trend"
            orientation="vertical"
            items={data.termTrend.map((t) => ({ label: t.termName, value: t.percentage }))}
          />
        </div>
      )}
    </div>
  );
};
