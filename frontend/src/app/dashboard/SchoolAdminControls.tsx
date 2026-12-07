import React, { useEffect, useState } from 'react';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import { useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { AcademicYear } from '@/types';

export const SchoolAdminControls: React.FC = () => {
  const { showToast } = useNotifications();

  const [years, setYears] = useState<AcademicYear[]>([]);
  const [yearName, setYearName] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const loadAcademicYears = async () => {
    try {
      const yearList = await schoolService.listAcademicYears();
      setYears(yearList);
    } catch {
      // Ignore silent load errors
    }
  };

  useEffect(() => {
    void loadAcademicYears();
  }, []);

  const handleCreateYear = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await schoolService.createAcademicYear({ name: yearName, startDate, endDate, isCurrent: true });
      setYearName('');
      setStartDate('');
      setEndDate('');
      showToast('success', 'Academic year created and activated.');
      await loadAcademicYears();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div className="card" style={{ marginTop: 20 }}>
      <h3 style={{ margin: '0 0 12px', fontSize: '1.02rem', color: 'var(--brand-primary)' }}>
        Academic Years
      </h3>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
        {years.map((y) => (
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
              <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--success-text)' }}>ACTIVE</span>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={async () => {
                  await schoolService.setCurrentAcademicYear(y.id);
                  await loadAcademicYears();
                }}
              >
                Set Active
              </Button>
            )}
          </div>
        ))}
      </div>

      <form onSubmit={handleCreateYear}>
        <FormField label="New Academic Year Name" required>
          <input className="input" placeholder="e.g. 2027-2028" value={yearName} onChange={(e) => setYearName(e.target.value)} required />
        </FormField>
        <div className="grid-2">
          <FormField label="Start Date" required>
            <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
          </FormField>
          <FormField label="End Date" required>
            <input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
          </FormField>
        </div>
        <Button type="submit" variant="primary" size="sm">
          Add & Activate Year
        </Button>
      </form>
    </div>
  );
};
