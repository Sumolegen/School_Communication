import React, { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X } from 'lucide-react';
import { ROUTES } from '@/constants';
import { useAuth, useDebounce, usePermissions } from '@/hooks';
import { billingApi, FeeRecordItem, PaymentStatusBadge } from '@/modules/billing';
import { studentsService } from '@/services/students.service';
import { StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, filterAndRankBySearch, sortBySearchPrefix } from '@/utils';

interface StudentSearchEntry {
  student: StudentRecord;
  feeStatus: 'PAID' | 'PENDING' | null;
}

function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function computeStudentFeeStatus(records: FeeRecordItem[]): 'PAID' | 'PENDING' {
  if (records.length === 0) return 'PENDING';
  let finalTotal = 0;
  let paidTotal = 0;
  for (const r of records) {
    finalTotal += Number(r.finalFeeAmount ?? 0);
    paidTotal += Number(r.amountPaid ?? 0);
  }
  const balance = roundMoney(roundMoney(finalTotal) - roundMoney(paidTotal));
  return balance <= 0 ? 'PAID' : 'PENDING';
}

export const TopBarSearch: React.FC = () => {
  const { user, students: linkedStudents } = useAuth();
  const { hasPermission } = usePermissions();
  const navigate = useNavigate();

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const debouncedQuery = useDebounce(query.trim(), 200);
  const [results, setResults] = useState<StudentSearchEntry[]>([]);
  const [searching, setSearching] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const canViewBilling = user?.role === 'SUPER_ADMIN' || user?.role === 'BILLING_STAFF';

  useEffect(() => {
    if (open) {
      window.setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [open]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setOpen(true);
      } else if (e.key === 'Escape' && open) {
        setOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [open]);

  useEffect(() => {
    if (!open || !user || debouncedQuery.length === 0) {
      setResults([]);
      setSearching(false);
      return;
    }

    let active = true;
    setSearching(true);

    const isParentOrStudent = user.role === 'PARENT' || user.role === 'STUDENT';
    const studentPromise = isParentOrStudent
      ? Promise.resolve(
          filterAndRankBySearch(linkedStudents, debouncedQuery, (s) => [
            s.fullName,
            s.admissionNo,
            s.rollNo,
            ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
          ]).slice(0, 8),
        )
      : hasPermission('STUDENT_VIEW') || canViewBilling
        ? studentsService
            .listStudents({ search: debouncedQuery, limit: 15 })
            .then((r) => r.items)
            .catch(() => [] as StudentRecord[])
        : Promise.resolve([] as StudentRecord[]);

    const feePromise = canViewBilling
      ? billingApi
          .listFeeRecords({ search: debouncedQuery, limit: 100 })
          .then((r) => r.items)
          .catch(() => [] as FeeRecordItem[])
      : Promise.resolve([] as FeeRecordItem[]);

    void Promise.all([studentPromise, feePromise]).then(([stus, feeItems]) => {
      if (!active) return;

      const recordsByStudent = new Map<string, FeeRecordItem[]>();
      for (const rec of feeItems) {
        const list = recordsByStudent.get(rec.studentId);
        if (list) list.push(rec);
        else recordsByStudent.set(rec.studentId, [rec]);
      }

      const rankedStudents = sortBySearchPrefix(stus, debouncedQuery, (s) => [
        s.fullName,
        s.admissionNo,
        s.rollNo,
        ...buildClassSectionSearchTokens(s.section?.schoolClass?.name, s.section?.name),
      ]);

      setResults(
        rankedStudents.map((stu) => ({
          student: stu,
          feeStatus: canViewBilling ? computeStudentFeeStatus(recordsByStudent.get(stu.id) ?? []) : null,
        })),
      );
      setSearching(false);
    });

    return () => {
      active = false;
    };
  }, [canViewBilling, debouncedQuery, hasPermission, linkedStudents, open, user]);

  const handleSelectStudent = (stu: StudentRecord) => {
    setOpen(false);
    setQuery('');
    if (canViewBilling) {
      navigate(`${ROUTES.BILLING_STUDENT_FEES}?studentId=${stu.id}`);
    } else {
      navigate(ROUTES.STUDENTS);
    }
  };

  if (!user) return null;

  const showDropdown = open && query.trim().length > 0;

  return (
    <div ref={containerRef} style={{ position: 'relative', display: 'flex', alignItems: 'center' }}>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Search student"
          title="Search student (Ctrl+K)"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 38,
            height: 38,
            borderRadius: '50%',
            border: 'none',
            cursor: 'pointer',
            background: 'var(--bg-muted)',
            color: 'var(--brand-primary)',
          }}
        >
          <Search size={18} />
        </button>
      ) : (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 38,
            width: 240,
            padding: '0 10px',
            borderRadius: 999,
            border: '1px solid var(--border-color)',
            background: '#ffffff',
          }}
        >
          <Search size={15} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search name, class, section..."
            aria-label="Search student by name, class, or section"
            style={{
              border: 'none',
              outline: 'none',
              background: 'transparent',
              width: '100%',
              fontSize: '0.84rem',
              color: 'var(--text-primary)',
            }}
          />
          <button
            type="button"
            onClick={() => {
              setQuery('');
              setOpen(false);
            }}
            aria-label="Close search"
            style={{
              border: 'none',
              background: 'transparent',
              padding: 2,
              cursor: 'pointer',
              display: 'inline-flex',
              color: 'var(--text-muted)',
            }}
          >
            <X size={14} />
          </button>
        </div>
      )}

      {showDropdown && (
        <div
          className="card hide-scrollbar"
          style={{
            position: 'absolute',
            top: 44,
            right: 0,
            minWidth: 380,
            width: 'max-content',
            maxWidth: 'min(92vw, 540px)',
            maxHeight: 380,
            overflowY: 'auto',
            padding: 8,
            zIndex: 1000,
            boxShadow: '0 10px 28px rgba(15, 41, 74, 0.14)',
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          {searching ? (
            <div style={{ padding: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              Searching students...
            </div>
          ) : results.length === 0 ? (
            <div style={{ padding: '8px', fontSize: '0.82rem', color: 'var(--text-muted)' }}>
              No matching students found.
            </div>
          ) : (
            results.map(({ student: stu, feeStatus }) => {
              const classLabel = [stu.section?.schoolClass?.name, stu.section?.name].filter(Boolean).join(' ');
              return (
                <button
                  key={stu.id}
                  type="button"
                  onClick={() => handleSelectStudent(stu)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 14,
                    padding: '9px 12px',
                    border: '1px solid var(--border-color)',
                    borderRadius: 10,
                    background: '#ffffff',
                    cursor: 'pointer',
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                  }}
                >
                  <div
                    style={{
                      minWidth: 0,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      fontSize: '0.88rem',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    <strong style={{ color: 'var(--brand-primary)' }}>{stu.fullName}</strong>
                    {classLabel ? ` • ${classLabel}` : ''}
                    {` • Adm: ${stu.admissionNo}`}
                  </div>
                  {feeStatus && (
                    <span style={{ flexShrink: 0 }}>
                      <PaymentStatusBadge status={feeStatus} />
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
