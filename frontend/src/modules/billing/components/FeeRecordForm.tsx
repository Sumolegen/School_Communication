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
  computeFinalFeePreview,
  FEE_STRUCTURE_TERMS,
  formatCurrency,
  isValidDecimalInput,
  parseStrictAmount,
  roundMoney,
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
  const [feeCategory, setFeeCategory] = useState(existingRecord?.feeCategory ?? FEE_STRUCTURE_TERMS[0]);
  const [totalFeeAmount, setTotalFeeAmount] = useState(
    existingRecord ? String(existingRecord.totalFeeAmount) : '',
  );
  const [dueDate, setDueDate] = useState(
    existingRecord?.dueDate ? existingRecord.dueDate.slice(0, 10) : '',
  );
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const termOptions: string[] =
    existingRecord?.feeCategory && !(FEE_STRUCTURE_TERMS as readonly string[]).includes(existingRecord.feeCategory)
      ? [existingRecord.feeCategory, ...FEE_STRUCTURE_TERMS]
      : [...FEE_STRUCTURE_TERMS];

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

  const resolvedCategory = feeCategory.trim();
  const parsedTotal = parseStrictAmount(totalFeeAmount);
  const hasValidPositiveTotal = parsedTotal !== null && parsedTotal > 0;
  const finalPreview = hasValidPositiveTotal ? computeFinalFeePreview(parsedTotal, 0) : 0;
  const projectedBalance =
    isEditing && existingRecord && hasValidPositiveTotal
      ? roundMoney(finalPreview - Number(existingRecord.amountPaid ?? 0))
      : null;

  const handleStructureChange = (structId: string) => {
    setFeeStructureId(structId);
    const found = feeStructures.find((f) => f.id === structId);
    if (found) {
      setFeeCategory(found.feeCategory);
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
    if (!resolvedCategory) {
      setError('Please specify a fee category.');
      return;
    }
    if (parsedTotal === null || parsedTotal <= 0) {
      setError('Please enter a valid Total Fee Amount greater than ₹0.');
      return;
    }

    setSubmitting(true);
    try {
      if (isEditing && existingRecord && onSubmitUpdate) {
        await onSubmitUpdate(existingRecord.id, {
          feeCategory: resolvedCategory,
          totalFeeAmount: parsedTotal,
          discountAmount: 0,
          dueDate: dueDate || null,
        });
      } else if (onSubmitCreate) {
        await onSubmitCreate({
          studentId,
          feeStructureId: feeStructureId || undefined,
          academicYearId: academicYearId || undefined,
          feeCategory: resolvedCategory,
          totalFeeAmount: parsedTotal,
          discountAmount: 0,
          dueDate: dueDate || undefined,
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
            {termOptions.map((cat) => (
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

      <FormField label="Total Fee Amount (INR)" required>
        <input
          type="text"
          inputMode="decimal"
          className="input"
          value={totalFeeAmount}
          onChange={(e) => {
            if (isValidDecimalInput(e.target.value)) {
              setTotalFeeAmount(e.target.value);
            }
          }}
          placeholder="e.g. 15000"
          required
        />
      </FormField>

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
          flexDirection: 'column',
          gap: 6,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between' }}>
          <span>Calculated Final Fee Amount</span>
          <span>{hasValidPositiveTotal ? formatCurrency(finalPreview) : '—'}</span>
        </div>
        {projectedBalance !== null && (
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontSize: '0.84rem',
              paddingTop: 6,
              borderTop: '1px solid rgba(15, 41, 74, 0.12)',
              color:
                projectedBalance < 0
                  ? 'var(--danger-text)'
                  : projectedBalance === 0
                    ? 'var(--success-text)'
                    : 'var(--warning-text)',
            }}
          >
            <span>Calculated Balance After Paid ({formatCurrency(existingRecord?.amountPaid)})</span>
            <span>
              {formatCurrency(projectedBalance)}
              {projectedBalance < 0 ? ' (Overpaid)' : projectedBalance === 0 ? ' (PAID)' : ''}
            </span>
          </div>
        )}
      </div>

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
