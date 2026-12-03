import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BarChart } from '@/components/charts/BarChart';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { analyticsService } from '@/services/analytics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ClassSection, SubjectPerformanceItem } from '@/types';

export const SubjectPerformancePage: React.FC = () => {
  const initialSections = studentsService.getCachedSections() ?? [];
  const initialItems = analyticsService.getCachedSubjectPerformance(undefined);

  const [sections, setSections] = useState<ClassSection[]>(initialSections);
  const [sectionId, setSectionId] = useState('');
  const [items, setItems] = useState<SubjectPerformanceItem[]>(initialItems ?? []);
  const [loading, setLoading] = useState(!initialItems);
  const [error, setError] = useState<string | null>(null);
  const sectionsLoadedRef = useRef(initialSections.length > 0);

  const loadSectionsLazy = useCallback(async () => {
    if (sectionsLoadedRef.current) return;
    try {
      const secList = await studentsService.listSections();
      sectionsLoadedRef.current = true;
      setSections(secList);
    } catch {
      // Optional section filter; ignore transient background errors
    }
  }, []);

  const loadAnalytics = useCallback(async () => {
    const cached = analyticsService.getCachedSubjectPerformance(sectionId || undefined);
    if (cached) {
      setItems(cached);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);
    try {
      const res = await analyticsService.getSubjectPerformance(sectionId || undefined);
      setItems(res);
      void loadSectionsLazy();
    } catch (err) {
      if (!cached) {
        setError(getApiErrorMessage(err));
      }
    } finally {
      setLoading(false);
    }
  }, [sectionId, loadSectionsLazy]);

  useEffect(() => {
    void loadAnalytics();
  }, [loadAnalytics]);

  return (
    <div>
      <PageHeader title="Subject Performance Analytics" subtitle="Average scores, pass rates, and top benchmarks across subjects" />

      {sections.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <select className="select" style={{ width: 'auto', minWidth: 220 }} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            <option value="">All Authorized Sections</option>
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.schoolClass?.name} - {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAnalytics} />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <BarChart
            title="Subject Average Score (%)"
            items={items.map((i) => ({ label: i.subjectName, value: i.averagePercentage, sublabel: `Pass ${i.passRate}%` }))}
          />
          <DataTable
            rows={items}
            rowKey={(i) => i.subjectId}
            columns={[
              { key: 'name', header: 'Subject', render: (i) => <strong>{i.subjectName}</strong> },
              { key: 'avg', header: 'Average %', render: (i) => `${i.averagePercentage}%` },
              { key: 'pass', header: 'Pass Rate', render: (i) => `${i.passRate}%` },
              { key: 'high', header: 'Highest %', render: (i) => `${i.highestPercentage}%` },
              { key: 'entries', header: 'Records', render: (i) => i.entriesCount },
            ]}
          />
        </div>
      )}
    </div>
  );
};
