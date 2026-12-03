import React, { useCallback, useEffect, useState } from 'react';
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
        <div className="card" style={{ marginBottom: 16 }}>
          <select className="select" style={{ width: 'auto', minWidth: 240 }} value={selectedStudentId} onChange={(e) => setSelectedStudentId(e.target.value)}>
            {students.map((s) => (
              <option key={s.id} value={s.id}>
                {s.fullName} ({s.admissionNo})
              </option>
            ))}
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
