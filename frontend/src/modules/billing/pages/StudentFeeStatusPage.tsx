import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Search } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { PageHeader } from '@/components/navigation/PageHeader';
import { ROUTES } from '@/constants';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { ClassSection, SchoolClass, StudentRecord } from '@/types';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { billingApi } from '../services/billing.api';
import { BillingPaymentStatus, FeeRecordItem } from '../types/billing.types';
import { formatCurrency } from '../utils/billing.utils';

type StudentComputedStatus = BillingPaymentStatus | 'NO_FEE';

interface StudentFeeStatusRow {
  student: StudentRecord;
  classId: string;
  className: string;
  sectionId: string;
  sectionName: string;
  status: StudentComputedStatus;
  finalFeeAmount: number;
  amountPaid: number;
  balanceAmount: number;
  recordCount: number;
}

function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function computeOverallStatus(records: FeeRecordItem[]): {
  status: StudentComputedStatus;
  finalFeeAmount: number;
  amountPaid: number;
  balanceAmount: number;
} {
  if (records.length === 0) {
    return { status: 'NO_FEE', finalFeeAmount: 0, amountPaid: 0, balanceAmount: 0 };
  }

  let finalTotal = 0;
  let paidTotal = 0;
  for (const r of records) {
    finalTotal += Number(r.finalFeeAmount ?? 0);
    paidTotal += Number(r.amountPaid ?? 0);
  }
  const finalFeeAmount = roundMoney(finalTotal);
  const amountPaid = roundMoney(paidTotal);
  const balanceAmount = roundMoney(finalFeeAmount - amountPaid);

  let status: BillingPaymentStatus;
  if (balanceAmount < 0) {
    status = 'OVERPAID';
  } else if (balanceAmount === 0) {
    status = 'PAID';
  } else if (amountPaid > 0) {
    status = 'PARTIALLY_PAID';
  } else {
    status = 'PENDING';
  }

  return { status, finalFeeAmount, amountPaid, balanceAmount };
}

async function fetchAllStudents(): Promise<StudentRecord[]> {
  const first = await studentsService.listStudents({ page: 1, limit: 100 });
  const items = [...first.items];
  const totalPages = first.meta?.totalPages ?? 1;
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        studentsService.listStudents({ page: i + 2, limit: 100 }),
      ),
    );
    for (const res of rest) {
      items.push(...res.items);
    }
  }
  return items;
}

async function fetchAllFeeRecords(): Promise<FeeRecordItem[]> {
  const first = await billingApi.listFeeRecords({ page: 1, limit: 100 });
  const items = [...first.items];
  const totalPages = first.meta?.totalPages ?? 1;
  if (totalPages > 1) {
    const rest = await Promise.all(
      Array.from({ length: totalPages - 1 }, (_, i) =>
        billingApi.listFeeRecords({ page: i + 2, limit: 100 }),
      ),
    );
    for (const res of rest) {
      items.push(...res.items);
    }
  }
  return items;
}

export const StudentFeeStatusPage: React.FC = () => {
  const navigate = useNavigate();
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [feeRecords, setFeeRecords] = useState<FeeRecordItem[]>([]);

  const [search, setSearch] = useState('');
  const [classId, setClassId] = useState('');
  const [sectionId, setSectionId] = useState('');
  const [statusFilter, setStatusFilter] = useState<StudentComputedStatus | ''>('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clsRes, stuList, recList] = await Promise.all([
        studentsService.listClasses(),
        fetchAllStudents(),
        fetchAllFeeRecords(),
      ]);
      const activeClasses = clsRes
        .filter((c) => c.isActive !== false)
        .sort((a, b) => a.displayOrder - b.displayOrder);
      const flattenedSections = activeClasses.flatMap((cls) =>
        (cls.sections ?? []).map((sec) => ({
          ...sec,
          classId: sec.classId ?? cls.id,
          schoolClass: sec.schoolClass ?? { id: cls.id, name: cls.name, displayOrder: cls.displayOrder },
        })),
      );
      setClasses(activeClasses);
      setSections(flattenedSections);
      setStudents(stuList);
      setFeeRecords(recList);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load student fee statuses.'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const availableSections = useMemo(() => {
    if (!classId) return sections;
    return sections.filter((s) => (s.classId ?? s.schoolClass?.id) === classId);
  }, [classId, sections]);

  const rows = useMemo<StudentFeeStatusRow[]>(() => {
    const recordsByStudent = new Map<string, FeeRecordItem[]>();
    for (const rec of feeRecords) {
      const list = recordsByStudent.get(rec.studentId);
      if (list) {
        list.push(rec);
      } else {
        recordsByStudent.set(rec.studentId, [rec]);
      }
    }

    return students.map((stu) => {
      const studentRecords = recordsByStudent.get(stu.id) ?? [];
      const metrics = computeOverallStatus(studentRecords);
      return {
        student: stu,
        classId: stu.section?.classId ?? stu.section?.schoolClass?.id ?? '',
        className: stu.section?.schoolClass?.name ?? '',
        sectionId: stu.sectionId ?? stu.section?.id ?? '',
        sectionName: stu.section?.name ?? '',
        status: metrics.status,
        finalFeeAmount: metrics.finalFeeAmount,
        amountPaid: metrics.amountPaid,
        balanceAmount: metrics.balanceAmount,
        recordCount: studentRecords.length,
      };
    });
  }, [feeRecords, students]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((row) => {
      if (classId && row.classId !== classId) return false;
      if (sectionId && row.sectionId !== sectionId) return false;
      if (statusFilter && row.status !== statusFilter) return false;
      if (q) {
        const nameMatch = row.student.fullName.toLowerCase().includes(q);
        const admMatch = row.student.admissionNo.toLowerCase().includes(q);
        const rollMatch = (row.student.rollNo ?? '').toLowerCase().includes(q);
        if (!nameMatch && !admMatch && !rollMatch) return false;
      }
      return true;
    });
  }, [rows, classId, sectionId, statusFilter, search]);

  return (
    <div>
      <PageHeader
        title="Student Fee Status"
        subtitle="Filter by class, section, status, or student name to review paid and pending fee statuses"
        actions={
          <Link to={ROUTES.BILLING_STUDENT_FEES}>
            <Button type="button" variant="outline">
              <ArrowLeft size={16} /> Back to Student Fee Details
            </Button>
          </Link>
        }
      />

      <div className="card" style={{ marginBottom: 16 }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'minmax(200px, 1.6fr) repeat(3, minmax(140px, 1fr))',
            gap: 12,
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
              placeholder="Search student name or admission no..."
              aria-label="Search student"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <select
            className="select"
            aria-label="Filter by Class"
            value={classId}
            onChange={(e) => {
              const nextClassId = e.target.value;
              setClassId(nextClassId);
              if (
                sectionId &&
                nextClassId &&
                !sections.some((s) => s.id === sectionId && (s.classId ?? s.schoolClass?.id) === nextClassId)
              ) {
                setSectionId('');
              }
            }}
          >
            <option value="">All Classes</option>
            {classes.map((cls) => (
              <option key={cls.id} value={cls.id}>
                {cls.name}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by Section"
            value={sectionId}
            onChange={(e) => setSectionId(e.target.value)}
          >
            <option value="">All Sections</option>
            {availableSections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {classId ? sec.name : `${sec.schoolClass?.name ?? ''} - ${sec.name}`}
              </option>
            ))}
          </select>

          <select
            className="select"
            aria-label="Filter by Fee Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as StudentComputedStatus | '')}
          >
            <option value="">All Statuses</option>
            <option value="PAID">Paid</option>
            <option value="PENDING">Pending</option>
            <option value="PARTIALLY_PAID">Partially Paid</option>
            <option value="OVERPAID">Overpaid</option>
            <option value="NO_FEE">No Fee Record</option>
          </select>
        </div>
      </div>

      {loading ? (
        <LoadingState message="Loading student fee status..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : filteredRows.length === 0 ? (
        <EmptyState
          title="No matching students"
          description="Try changing the search query, class, section, or status filter."
        />
      ) : (
        <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {filteredRows.map((row) => (
            <div
              key={row.student.id}
              onClick={() => navigate(`${ROUTES.BILLING_STUDENT_FEES}?studentId=${row.student.id}`)}
              style={{
                padding: '12px 16px',
                borderRadius: 10,
                border: '1px solid var(--border-color)',
                background: '#fff',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
                flexWrap: 'wrap',
                cursor: 'pointer',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                <div style={{ minWidth: 124, display: 'flex', alignItems: 'center' }}>
                  {row.status === 'NO_FEE' ? (
                    <Badge variant="default">NO FEE</Badge>
                  ) : (
                    <PaymentStatusBadge status={row.status} />
                  )}
                </div>
                <div>
                  <div style={{ fontWeight: 700, color: 'var(--brand-primary)', fontSize: '0.96rem' }}>
                    {row.student.fullName}
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                    {row.className} {row.sectionName} • Adm: {row.student.admissionNo}
                  </div>
                </div>
              </div>

              <div style={{ textAlign: 'right', fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {row.recordCount > 0 ? (
                  <>
                    <div>
                      Paid: <strong>{formatCurrency(row.amountPaid)}</strong> / {formatCurrency(row.finalFeeAmount)}
                    </div>
                    {row.balanceAmount > 0 && (
                      <div style={{ color: '#b91c1c', fontWeight: 600 }}>
                        Due: {formatCurrency(row.balanceAmount)}
                      </div>
                    )}
                  </>
                ) : (
                  <span style={{ color: 'var(--text-muted)' }}>No fee records yet</span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
