import React, { useMemo, useState } from 'react';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import { AcademicYear, StudentRecord } from '@/types';
import {
  CreateFeeRecordPayload,
  FeeRecordItem,
  FeeStructureItem,
  UpdateFeeRecordPayload,
} from '../types/billing.types';
import {
  COMMON_FEE_CATEGORIES,
  computeFinalFeePreview,
  formatCurrency,
} from '../utils/billing.utils';

interface FeeRecordFormProps {
  existingRecord?: FeeRecordItem | null;
  students?: StudentRecord[];
  feeStructures?: FeeStructureItem[];
  academicYears?: AcademicYear[];
  defaultStudentId?: string;
  onSubmitCreate?: (payload: CreateFeeRecordPayload) => Promise<void>;
  onSubmitUpdate?: (id: string, payload: UpdateFeeRecordPayload) => Promise<void>;
  onCancel: () => void;
}

export const FeeRecordForm: React.FC<FeeRecordFormProps> = ({
  existingRecord,
  students = [],
  feeStructures = [],
  academicYears = [],
  defaultStudentId = '',
  onSubmitCreate,
  onSubmitUpdate,
  onCancel,
}) => {
  const isEditing = Boolean(existingRecord);

  const [studentId, setStudentId] = useState(existingRecord?.studentId ?? defaultStudentId);
  const [academicYearId, setAcademicYearId] = useState(
    existingRecord?.academicYearId ?? academicYears.find((y) => y.isCurrent)?.id ?? '',
  );
  const [feeStructureId, setFeeStructureId] = useState(existingRecord?.feeStructureId ?? '');
  const [feeCategory, setFeeCategory] = useState(existingRecord?.feeCategory ?? 'Tuition Fee');
  const [customCategory, setCustomCategory] = useState(
    existingRecord?.feeCategory && !COMMON_FEE_CATEGORIES.includes(existingRecord.feeCategory)
      ? existingRecord.feeCategory
      : '',
  );
  const [totalFeeAmount, setTotalFeeAmount] = useState(
    existingRecord ? String(existingRecord.totalFeeAmount) : '',
  );
  const [discountAmount, setDiscountAmount] = useState(
    existingRecord ? String(existingRecord.discountAmount) : '0',
  );
  const [dueDate, setDueDate] = useState(
    existingRecord?.dueDate ? existingRecord.dueDate.slice(0, 10) : '',
  );
  const [remarks, setRemarks] = useState(existingRecord?.remarks ?? '');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedStudent = useMemo(
    () => students.find((s) => s.id === studentId),
    [students, studentId],
  );

  const matchingStructures = useMemo(() => {
    const classId = existingRecord?.classId ?? selectedStudent?.section?.schoolClass?.id;
    return feeStructures.filter(
      (fs) =>
        fs.isActive &&
        (!classId || fs.classId === classId) &&
        (!academicYearId || fs.academicYearId === academicYearId),
    );
  }, [feeStructures, existingRecord?.classId, selectedStudent, academicYearId]);

  const resolvedCategory = feeCategory === 'Other' && customCategory.trim() ? customCategory.trim() : feeCategory;
  const totalNum = Number(totalFeeAmount || 0);
  const discountNum = Number(discountAmount || 0);
  const finalPreview = computeFinalFeePreview(totalNum, discountNum);

  const handleStructureChange = (structId: string) => {
    setFeeStructureId(structId);
    const found = feeStructures.find((f) => f.id === structId);
    if (found) {
      if (COMMON_FEE_CATEGORIES.includes(found.feeCategory)) {
        setFeeCategory(found.feeCategory);
        setCustomCategory('');
      } else {
        setFeeCategory('Other');
        setCustomCategory(found.feeCategory);
      }
      setTotalFeeAmount(String(found.amount));
      if (found.dueDate) {
        setDueDate(found.dueDate.slice(0, 10));
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!isEditing && !studentId) {
      setError('Please select a student.');
      return;
    }
    if (!resolvedCategory.trim()) {
      setError('Please specify a fee category.');
      return;
    }
    if (!Number.isFinite(totalNum) || totalNum < 0) {
      setError('Total fee amount must be zero or positive.');
      return;
    }
    if (!Number.isFinite(discountNum) || discountNum < 0 || discountNum > totalNum) {
      setError('Discount amount cannot be negative or greater than total fee amount.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && existingRecord && onSubmitUpdate) {
        await onSubmitUpdate(existingRecord.id, {
          feeCategory: resolvedCategory,
          totalFeeAmount: totalNum,
          discountAmount: discountNum,
          dueDate: dueDate || null,
          remarks: remarks.trim() || null,
        });
      } else if (onSubmitCreate) {
        await onSubmitCreate({
          studentId,
          feeStructureId: feeStructureId || undefined,
          academicYearId: academicYearId || undefined,
          feeCategory: resolvedCategory,
          totalFeeAmount: totalNum,
          discountAmount: discountNum,
          dueDate: dueDate || undefined,
          remarks: remarks.trim() || undefined,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save fee record.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={handleSubmit}>
      {!isEditing && (
        <FormField label="Student" required>
          <select
            className="select"
            value={studentId}
            onChange={(e) => {
              setStudentId(e.target.value);
              setFeeStructureId('');
            }}
            required
          >
            <option value="">Select Student</option>
            {students.map((stu) => (
              <option key={stu.id} value={stu.id}>
                {stu.fullName} ({stu.admissionNo}) — {stu.section?.schoolClass?.name ?? ''} {stu.section?.name ?? ''}
              </option>
            ))}
          </select>
        </FormField>
      )}

      {isEditing && existingRecord && (
        <div
          style={{
            padding: 12,
            borderRadius: 'var(--radius-sm)',
            background: 'var(--bg-muted)',
            marginBottom: 14,
            fontSize: '0.86rem',
          }}
        >
          <div>
            <strong>{existingRecord.studentName}</strong> ({existingRecord.admissionNo})
          </div>
          <div style={{ color: 'var(--text-secondary)', marginTop: 2 }}>
            {existingRecord.className} - {existingRecord.sectionName} • {existingRecord.academicYearName} • Paid so far:{' '}
            <strong>{formatCurrency(existingRecord.amountPaid)}</strong>
          </div>
        </div>
      )}

      {!isEditing && academicYears.length > 0 && (
        <FormField label="Academic Year">
          <select
            className="select"
            value={academicYearId}
            onChange={(e) => setAcademicYearId(e.target.value)}
          >
            {academicYears.map((ay) => (
              <option key={ay.id} value={ay.id}>
                {ay.name} {ay.isCurrent ? '(Current)' : ''}
              </option>
            ))}
          </select>
        </FormField>
      )}

      {!isEditing && matchingStructures.length > 0 && (
        <FormField label="Auto-fill from Class Fee Structure (Optional)">
          <select
            className="select"
            value={feeStructureId}
            onChange={(e) => handleStructureChange(e.target.value)}
          >
            <option value="">Manual Fee Entry</option>
            {matchingStructures.map((fs) => (
              <option key={fs.id} value={fs.id}>
                {fs.feeCategory} — {formatCurrency(fs.amount)} ({fs.schoolClass?.name ?? ''})
              </option>
            ))}
          </select>
        </FormField>
      )}

      <div className="grid-2">
        <FormField label="Fee Category" required>
          <select
            className="select"
            value={feeCategory}
            onChange={(e) => setFeeCategory(e.target.value)}
          >
            {COMMON_FEE_CATEGORIES.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>
        </FormField>

        <FormField label="Due Date (Optional)">
          <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
        </FormField>
      </div>

      {feeCategory === 'Other' && (
        <FormField label="Custom Fee Category Name" required>
          <input
            className="input"
            value={customCategory}
            onChange={(e) => setCustomCategory(e.target.value)}
            placeholder="e.g. Excursion Fee"
            required
          />
        </FormField>
      )}

      <div className="grid-2">
        <FormField label="Total Fee Amount (INR)" required>
          <input
            type="number"
            min="0"
            step="0.01"
            className="input"
            value={totalFeeAmount}
            onChange={(e) => setTotalFeeAmount(e.target.value)}
            placeholder="e.g. 15000"
            required
          />
        </FormField>

        <FormField label="Discount Amount (INR)">
          <input
            type="number"
            min="0"
            step="0.01"
            className="input"
            value={discountAmount}
            onChange={(e) => setDiscountAmount(e.target.value)}
            placeholder="0"
          />
        </FormField>
      </div>

      <div
        style={{
          padding: '10px 14px',
          borderRadius: 'var(--radius-sm)',
          background: 'var(--brand-primary-soft)',
          color: 'var(--brand-primary)',
          fontWeight: 600,
          fontSize: '0.9rem',
          marginBottom: 14,
          display: 'flex',
          justifyContent: 'space-between',
        }}
      >
        <span>Calculated Final Fee Amount</span>
        <span>{formatCurrency(finalPreview)}</span>
      </div>

      <FormField label="Remarks (Optional)">
        <textarea
          className="textarea"
          rows={2}
          value={remarks}
          onChange={(e) => setRemarks(e.target.value)}
          placeholder="Optional scholarship or fee schedule note..."
        />
      </FormField>

      {error && (
        <div
          style={{
            padding: '10px 12px',
            borderRadius: 'var(--radius-sm)',
            background: 'var(--danger-bg)',
            color: 'var(--danger-text)',
            fontSize: '0.85rem',
            marginBottom: 12,
          }}
        >
          {error}
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
        <Button type="button" variant="outline" onClick={onCancel} disabled={submitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={submitting}>
          {submitting ? 'Saving...' : isEditing ? 'Update Fee Record' : 'Create Fee Record'}
        </Button>
      </div>
    </form>
  );
};
