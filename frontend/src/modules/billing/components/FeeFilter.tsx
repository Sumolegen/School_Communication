import React from 'react';
import { RotateCcw, Search } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { AcademicYear, SchoolClass } from '@/types';
import { BillingFilterParams } from '../types/billing.types';

interface FeeFilterProps {
  value: BillingFilterParams;
  onChange: (next: BillingFilterParams) => void;
  onReset?: () => void;
  classes?: SchoolClass[];
  academicYears?: AcademicYear[];
  showSection?: boolean;
  showStatus?: boolean;
  showMethod?: boolean;
  showDateRange?: boolean;
  showSearch?: boolean;
  searchPlaceholder?: string;
}

export const FeeFilter: React.FC<FeeFilterProps> = ({
  value,
  onChange,
  onReset,
  classes = [],
  academicYears = [],
  showSection = false,
  showStatus = false,
  showMethod = false,
  showDateRange = false,
  showSearch = true,
  searchPlaceholder = 'Search by name, class, section, or adm no...',
}) => {
  const update = (patch: Partial<BillingFilterParams>) => {
    onChange({ ...value, ...patch, page: 1 });
  };

  const sectionOptions = value.classId
    ? (classes.find((c) => c.id === value.classId)?.sections ?? []).map((sec) => ({
        id: sec.id,
        label: sec.name,
      }))
    : classes.flatMap((cls) =>
        (cls.sections ?? []).map((sec) => ({
          id: sec.id,
          label: `${cls.name} - ${sec.name}`,
        })),
      );

  const handleClassChange = (nextClassId: string) => {
    const validSection =
      value.sectionId &&
      (!nextClassId ||
        (classes.find((c) => c.id === nextClassId)?.sections ?? []).some((s) => s.id === value.sectionId));
    update({
      classId: nextClassId,
      sectionId: validSection ? value.sectionId : '',
    });
  };

  return (
    <div className="card no-print" style={{ marginBottom: 16, padding: 16 }}>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
          gap: 12,
          alignItems: 'end',
        }}
      >
        {showSearch && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Search
            </label>
            <div style={{ position: 'relative' }}>
              <Search
                size={15}
                style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
              />
              <input
                className="input"
                style={{ paddingLeft: 32 }}
                value={value.search ?? ''}
                onChange={(e) => update({ search: e.target.value })}
                placeholder={searchPlaceholder}
              />
            </div>
          </div>
        )}

        {classes.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Class
            </label>
            <select
              className="select"
              value={value.classId ?? ''}
              onChange={(e) => handleClassChange(e.target.value)}
            >
              <option value="">All Authorized Classes</option>
              {classes.map((cls) => (
                <option key={cls.id} value={cls.id}>
                  {cls.name}
                </option>
              ))}
            </select>
          </div>
        )}

        {showSection && classes.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Section
            </label>
            <select
              className="select"
              value={value.sectionId ?? ''}
              onChange={(e) => update({ sectionId: e.target.value })}
            >
              <option value="">All Sections</option>
              {sectionOptions.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {academicYears.length > 0 && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Academic Year
            </label>
            <select
              className="select"
              value={value.academicYearId ?? ''}
              onChange={(e) => update({ academicYearId: e.target.value })}
            >
              <option value="">All Academic Years</option>
              {academicYears.map((ay) => (
                <option key={ay.id} value={ay.id}>
                  {ay.name} {ay.isCurrent ? '(Current)' : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        {showStatus && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Payment Status
            </label>
            <select
              className="select"
              value={value.paymentStatus ?? ''}
              onChange={(e) => update({ paymentStatus: e.target.value as BillingFilterParams['paymentStatus'] })}
            >
              <option value="">All Statuses</option>
              <option value="PAID">PAID</option>
              <option value="PENDING">PENDING</option>
            </select>
          </div>
        )}

        {showMethod && (
          <div>
            <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
              Payment Method
            </label>
            <select
              className="select"
              value={value.paymentMethod ?? ''}
              onChange={(e) => update({ paymentMethod: e.target.value as BillingFilterParams['paymentMethod'] })}
            >
              <option value="">All Methods</option>
              <option value="CASH">Cash</option>
              <option value="UPI">UPI</option>
              <option value="BANK_TRANSFER">Bank Transfer</option>
              <option value="CHEQUE">Cheque</option>
            </select>
          </div>
        )}

        {showDateRange && (
          <>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
                From Date (IST)
              </label>
              <input
                type="date"
                className="input"
                value={value.startDate ?? ''}
                onChange={(e) => update({ startDate: e.target.value })}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 600, marginBottom: 4, color: 'var(--text-secondary)' }}>
                To Date (IST)
              </label>
              <input
                type="date"
                className="input"
                value={value.endDate ?? ''}
                onChange={(e) => update({ endDate: e.target.value })}
              />
            </div>
          </>
        )}

        {onReset && (
          <div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onReset}
              style={{ height: 42, padding: '0 12px' }}
              title="Reset Filters"
              aria-label="Reset Filters"
            >
              <RotateCcw size={15} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
};
