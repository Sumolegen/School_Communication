import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { CreditCard, Plus, Search, UserCheck, X } from 'lucide-react';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { authService } from '@/services/auth.service';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, StudentRecord } from '@/types';
import { buildClassSectionSearchTokens, filterAndRankBySearch } from '@/utils';
import { BillingSummary } from '../components/BillingSummary';
import { FeeReceipt } from '../components/FeeReceipt';
import { FeeRecordForm } from '../components/FeeRecordForm';
import { PaymentHistoryTable } from '../components/PaymentHistoryTable';
import { PaymentRecordForm } from '../components/PaymentRecordForm';
import { PaymentStatusBadge } from '../components/PaymentStatusBadge';
import { StudentFeeTable } from '../components/StudentFeeTable';
import { billingApi } from '../services/billing.api';
import {
  CreateFeeRecordPayload,
  FeeReceiptData,
  FeeRecordItem,
  FeeStructureItem,
  PaymentAuditRecordItem,
  PaymentMethod,
  PaymentRecordItem,
  RecordPaymentPayload,
  StudentFeeDetailsResponse,
  UpdateFeeRecordPayload,
  UpdatePaymentPayload,
} from '../types/billing.types';
import { formatCurrency, PAYMENT_METHOD_LABELS } from '../utils/billing.utils';
import { PaymentDateTime } from '../components/PaymentDateTime';

export const StudentFeeDetails: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { showToast } = useNotifications();
  const { hasPermission } = usePermissions();
  const [searchParams, setSearchParams] = useSearchParams();

  const isParent = user?.role === 'PARENT';
  const canManage = !isParent && hasPermission('BILLING_MANAGE');

  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    searchParams.get('studentId') ?? (isParent ? activeStudent?.id ?? '' : ''),
  );
  const [studentSearch, setStudentSearch] = useState('');
  const [searchDropdownOpen, setSearchDropdownOpen] = useState(false);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const [details, setDetails] = useState<StudentFeeDetailsResponse | null>(null);
  const [feeStructures, setFeeStructures] = useState<FeeStructureItem[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);

  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [feeModalOpen, setFeeModalOpen] = useState(false);
  const [editingFeeRecord, setEditingFeeRecord] = useState<FeeRecordItem | null>(null);
  const [collectingRecords, setCollectingRecords] = useState<FeeRecordItem[]>([]);
  const [selectedFeeRecordIds, setSelectedFeeRecordIds] = useState<string[]>([]);
  const [paidTermsSummary, setPaidTermsSummary] = useState<Array<{ term: string; amountPaid: number; receiptId: string; receiptNumber: string }> | null>(null);
  const [editingPayment, setEditingPayment] = useState<PaymentRecordItem | null>(null);
  const [receiptItems, setReceiptItems] = useState<FeeReceiptData[]>([]);
  const [auditModalData, setAuditModalData] = useState<{
    receiptNumber: string;
    auditRecords: PaymentAuditRecordItem[];
  } | null>(null);

  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (searchContainerRef.current && !searchContainerRef.current.contains(e.target as Node)) {
        setSearchDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, []);

  useEffect(() => {
    let active = true;
    const loadSelectorData = async () => {
      setLoadingList(true);
      setError(null);
      try {
        if (isParent) {
          const children = await authService.getMyStudents();
          if (!active) return;
          setStudents(children);
          if (!selectedStudentId && children.length > 0) {
            setSelectedStudentId(activeStudent?.id ?? children[0].id);
          }
        } else {
          const [stuRes, fsRes, ayRes] = await Promise.all([
            studentsService.listStudents({ limit: 100 }),
            billingApi.listFeeStructures({ isActive: 'true' }),
            schoolService.listAcademicYears(),
          ]);
          if (!active) return;
          setStudents(stuRes.items);
          setFeeStructures(fsRes);
          setAcademicYears(ayRes);
          if (!selectedStudentId && stuRes.items.length > 0) {
            setSelectedStudentId(stuRes.items[0].id);
          }
        }
      } catch (err) {
        if (active) setError(getApiErrorMessage(err, 'Unable to load students for billing.'));
      } finally {
        if (active) setLoadingList(false);
      }
    };
    void loadSelectorData();
    return () => {
      active = false;
    };
  }, [isParent, activeStudent?.id]);

  const loadStudentDetails = useCallback(async (stuId: string) => {
    if (!stuId) {
      setDetails(null);
      return;
    }
    setLoadingDetails(true);
    setError(null);
    try {
      const res = await billingApi.getStudentFeeDetails(stuId);
      setDetails(res);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load student fee details.'));
      setDetails(null);
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    const paramId = searchParams.get('studentId');
    if (paramId && paramId !== selectedStudentId) {
      setSelectedStudentId(paramId);
      setSelectedFeeRecordIds([]);
      setPaidTermsSummary(null);
    }
  }, [searchParams, selectedStudentId]);

  useEffect(() => {
    if (selectedStudentId) {
      void loadStudentDetails(selectedStudentId);
    }
  }, [selectedStudentId, loadStudentDetails]);

  const handleSelectStudent = (stuId: string) => {
    setSelectedStudentId(stuId);
    setSelectedFeeRecordIds([]);
    setPaidTermsSummary(null);
    if (stuId) {
      setSearchParams({ studentId: stuId }, { replace: true });
    }
  };

  const handleCreateFee = async (payload: CreateFeeRecordPayload) => {
    await billingApi.createFeeRecord(payload);
    showToast('success', 'Student fee record added.');
    setFeeModalOpen(false);
    await loadStudentDetails(selectedStudentId);
  };

  const handleUpdateFee = async (id: string, payload: UpdateFeeRecordPayload) => {
    await billingApi.updateFeeRecord(id, payload);
    showToast('success', 'Student fee record updated.');
    setEditingFeeRecord(null);
    setFeeModalOpen(false);
    await loadStudentDetails(selectedStudentId);
  };

  const handleRecordPayment = async (payload: RecordPaymentPayload) => {
    const res = await billingApi.recordPayment(payload);
    const termName = res.feeRecord.feeCategory;
    showToast('success', `Paid ${termName} (${res.payment.receiptNumber}).`);
    setCollectingRecords([]);
    setSelectedFeeRecordIds([]);
    setPaidTermsSummary([
      {
        term: termName,
        amountPaid: res.payment.amountPaid,
        receiptId: res.payment.id,
        receiptNumber: res.payment.receiptNumber,
      },
    ]);
    await loadStudentDetails(selectedStudentId);
    const fullReceipt = await billingApi.getReceipt(res.payment.id);
    setReceiptItems([fullReceipt]);
  };

  const handleRecordBatchPayments = async (
    records: FeeRecordItem[],
    paymentInfo: { paymentMethod: PaymentMethod; referenceNumber?: string; remarks?: string },
  ) => {
    const paidResults: Array<{ term: string; amountPaid: number; receiptId: string; receiptNumber: string }> = [];
    for (const rec of records) {
      if (rec.balanceAmount <= 0) continue;
      const res = await billingApi.recordPayment({
        feeRecordId: rec.id,
        amountPaid: rec.balanceAmount,
        paymentMethod: paymentInfo.paymentMethod,
        referenceNumber: paymentInfo.referenceNumber,
        remarks: paymentInfo.remarks,
      });
      paidResults.push({
        term: rec.feeCategory,
        amountPaid: res.payment.amountPaid,
        receiptId: res.payment.id,
        receiptNumber: res.payment.receiptNumber,
      });
    }
    showToast('success', `Recorded payment for ${paidResults.map((p) => p.term).join(', ')}.`);
    setCollectingRecords([]);
    setSelectedFeeRecordIds([]);
    setPaidTermsSummary(paidResults);
    await loadStudentDetails(selectedStudentId);
    if (paidResults.length > 0) {
      const allReceipts = await Promise.all(paidResults.map((p) => billingApi.getReceipt(p.receiptId)));
      setReceiptItems(allReceipts);
    }
  };

  const handleUpdatePayment = async (paymentId: string, payload: UpdatePaymentPayload) => {
    await billingApi.updatePayment(paymentId, payload);
    showToast('success', 'Payment adjusted with audit trail preserved.');
    setEditingPayment(null);
    await loadStudentDetails(selectedStudentId);
  };

  const handleViewReceipt = async (payment: PaymentRecordItem) => {
    try {
      const fullReceipt = await billingApi.getReceipt(payment.id);
      setReceiptItems([fullReceipt]);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleViewAudit = async (payment: PaymentRecordItem) => {
    try {
      const res = await billingApi.getPaymentAuditHistory(payment.id);
      setAuditModalData({ receiptNumber: res.payment.receiptNumber, auditRecords: res.auditRecords });
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title={isParent ? 'Child Fee Details & Payments' : 'Student Fee Details'}
        subtitle={
          isParent
            ? 'View your linked child fee summary, installment balances, and payment receipts'
            : 'Complete fee ledger, installment payments, and adjustment audit trail per student'
        }
        actions={
          !isParent && canManage && selectedStudentId ? (
            <Button
              type="button"
              variant="primary"
              onClick={() => {
                setEditingFeeRecord(null);
                setFeeModalOpen(true);
              }}
            >
              <Plus size={16} /> Add Student Fee
            </Button>
          ) : undefined
        }
      />

      {(!isParent || students.length > 1) && (
        <div
          ref={searchContainerRef}
          className="card no-print"
          style={{ marginBottom: 16, padding: 16, position: 'relative' }}
        >
          <label style={{ display: 'block', fontSize: '0.8rem', fontWeight: 600, marginBottom: 6, color: 'var(--text-secondary)' }}>
            {isParent ? 'Search Linked Child' : 'Search Student'}
          </label>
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
              style={{ paddingLeft: 32, paddingRight: studentSearch ? 32 : undefined }}
              placeholder="Search by name, class, or section..."
              aria-label="Search student by name, class, or section"
              value={studentSearch}
              disabled={loadingList}
              onFocus={() => setSearchDropdownOpen(true)}
              onChange={(e) => {
                const nextVal = e.target.value;
                setStudentSearch(nextVal);
                setSearchDropdownOpen(true);
                if (nextVal.trim()) {
                  const matches = filterAndRankBySearch(students, nextVal, (stu) => [
                    stu.fullName,
                    stu.admissionNo,
                    stu.rollNo,
                    ...buildClassSectionSearchTokens(stu.section?.schoolClass?.name, stu.section?.name),
                  ]);
                  if (matches.length > 0 && !matches.some((m) => m.id === selectedStudentId)) {
                    handleSelectStudent(matches[0].id);
                  }
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  setSearchDropdownOpen(false);
                } else if (e.key === 'Enter') {
                  const matches = filterAndRankBySearch(students, studentSearch, (stu) => [
                    stu.fullName,
                    stu.admissionNo,
                    stu.rollNo,
                    ...buildClassSectionSearchTokens(stu.section?.schoolClass?.name, stu.section?.name),
                  ]);
                  if (matches[0]) {
                    handleSelectStudent(matches[0].id);
                    setSearchDropdownOpen(false);
                  }
                }
              }}
            />
            {studentSearch && (
              <button
                type="button"
                aria-label="Clear student search"
                onClick={() => setStudentSearch('')}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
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
            )}
          </div>

          {searchDropdownOpen && (
            <div
              className="card hide-scrollbar"
              style={{
                position: 'absolute',
                top: 'calc(100% + 6px)',
                left: 0,
                right: 0,
                maxHeight: 300,
                overflowY: 'auto',
                padding: 8,
                zIndex: 40,
                boxShadow: '0 10px 28px rgba(15, 41, 74, 0.14)',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
              }}
            >
              {(() => {
                const visibleStudents = filterAndRankBySearch(students, studentSearch, (stu) => [
                  stu.fullName,
                  stu.admissionNo,
                  stu.rollNo,
                  ...buildClassSectionSearchTokens(stu.section?.schoolClass?.name, stu.section?.name),
                ]);
                if (visibleStudents.length === 0) {
                  return (
                    <div style={{ padding: '8px 10px', fontSize: '0.84rem', color: 'var(--text-muted)' }}>
                      No matching students found.
                    </div>
                  );
                }
                return visibleStudents.map((stu) => {
                  const isActive = stu.id === selectedStudentId;
                  const classLabel = [stu.section?.schoolClass?.name, stu.section?.name].filter(Boolean).join(' ');
                  return (
                    <button
                      key={stu.id}
                      type="button"
                      onClick={() => {
                        handleSelectStudent(stu.id);
                        setSearchDropdownOpen(false);
                      }}
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        padding: '8px 12px',
                        border: `1px solid ${isActive ? 'var(--brand-accent)' : 'var(--border-color)'}`,
                        borderRadius: 8,
                        background: isActive ? 'var(--bg-muted)' : '#ffffff',
                        cursor: 'pointer',
                        textAlign: 'left',
                      }}
                    >
                      <span style={{ fontSize: '0.88rem', color: 'var(--text-secondary)' }}>
                        <strong style={{ color: 'var(--brand-primary)' }}>{stu.fullName}</strong>
                        {classLabel ? ` • ${classLabel}` : ''}
                        {` • Adm: ${stu.admissionNo}`}
                      </span>
                    </button>
                  );
                });
              })()}
            </div>
          )}
        </div>
      )}

      {loadingList || loadingDetails ? (
        <LoadingState message="Loading student fee details..." />
      ) : error ? (
        <ErrorState message={error} onRetry={() => loadStudentDetails(selectedStudentId)} />
      ) : !details ? (
        <EmptyState
          title="No student selected"
          description="Select an authorized student above to inspect fee balances and payment history."
        />
      ) : (
        <>
          <div className="card" style={{ marginBottom: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 10,
                    background: 'var(--brand-primary-soft)',
                    color: 'var(--brand-primary)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <UserCheck size={22} />
                </div>
                <div>
                  <h2 style={{ margin: 0, fontSize: '1.15rem', color: 'var(--brand-primary)' }}>
                    {details.student.fullName}
                  </h2>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                    Adm No: <strong>{details.student.admissionNo}</strong> • {details.student.section.schoolClass.name}{' '}
                    - {details.student.section.name} • {details.student.academicYear.name}
                  </div>
                </div>
              </div>
              {(() => {
                const simpleStatus =
                  details.feeRecords.length > 0 && details.summary.balanceAmount <= 0 ? 'PAID' : 'PENDING';
                const paidTerms = Array.from(
                  new Set(
                    details.feeRecords
                      .filter((rec) => Number(rec.amountPaid) > 0)
                      .map((rec) => rec.feeCategory?.trim())
                      .filter((cat): cat is string => Boolean(cat)),
                  ),
                );
                return (
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
                    <PaymentStatusBadge status={simpleStatus} />
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      Term Paid: <strong>{paidTerms.length > 0 ? paidTerms.join(', ') : 'None'}</strong>
                    </div>
                  </div>
                );
              })()}
            </div>
          </div>

          <BillingSummary
            totalFinalFees={details.summary.finalFeeAmount}
            totalCollected={details.summary.amountPaid}
            totalPendingBalance={Math.max(0, details.summary.balanceAmount)}
            overpaidAmount={details.summary.balanceAmount < 0 ? Math.abs(details.summary.balanceAmount) : 0}
            totalRecords={details.summary.totalFeeRecords}
            paymentCount={details.summary.totalPaymentsCount}
          />

          {(() => {
            const unpaidRecords = details.feeRecords.filter((r) => r.balanceAmount > 0);
            const selectedPayRecords = unpaidRecords.filter((r) => selectedFeeRecordIds.includes(r.id));
            const selectedPayTotal = selectedPayRecords.reduce((sum, r) => sum + Number(r.balanceAmount ?? 0), 0);

            return (
              <>
                {paidTermsSummary && paidTermsSummary.length > 0 && (
                  <div
                    className="card"
                    style={{
                      marginBottom: 14,
                      borderLeft: '4px solid var(--brand-accent)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>Terms Paid:</strong>
                      {paidTermsSummary.map((item) => (
                        <Badge key={item.receiptId} variant="success">
                          {item.term} ({formatCurrency(item.amountPaid)})
                        </Badge>
                      ))}
                    </div>
                    <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={async () => {
                          try {
                            const allReceipts = await Promise.all(
                              paidTermsSummary.map((item) => billingApi.getReceipt(item.receiptId)),
                            );
                            setReceiptItems(allReceipts);
                          } catch (err) {
                            showToast('error', getApiErrorMessage(err));
                          }
                        }}
                      >
                        Print Bill Receipt
                      </Button>
                      <Button type="button" size="sm" variant="outline" onClick={() => setPaidTermsSummary(null)}>
                        Dismiss
                      </Button>
                    </div>
                  </div>
                )}

                <h3 style={{ margin: '0 0 10px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
                  Fee Records Breakdown
                </h3>
                <div style={{ marginBottom: 24 }}>
                  <StudentFeeTable
                    rows={details.feeRecords}
                    canManage={canManage}
                    selectable={canManage}
                    selectedIds={selectedFeeRecordIds}
                    hideRowPayButton
                    onToggleSelect={(rec, checked) =>
                      setSelectedFeeRecordIds((prev) =>
                        checked ? (prev.includes(rec.id) ? prev : [...prev, rec.id]) : prev.filter((id) => id !== rec.id),
                      )
                    }
                    onEditRecord={(rec) => {
                      setEditingFeeRecord(rec);
                      setFeeModalOpen(true);
                    }}
                  />
                  {canManage && details.feeRecords.length > 0 && (
                    <div style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 12 }}>
                      <Button
                        type="button"
                        variant="accent"
                        disabled={selectedPayRecords.length === 0}
                        onClick={() => setCollectingRecords(selectedPayRecords)}
                      >
                        <CreditCard size={16} />{' '}
                        {selectedPayRecords.length > 0
                          ? `Pay (${selectedPayRecords.map((r) => r.feeCategory).join(', ')} • ${formatCurrency(selectedPayTotal)})`
                          : 'Pay'}
                      </Button>
                    </div>
                  )}
                </div>
              </>
            );
          })()}

          <h3 style={{ margin: '0 0 10px', color: 'var(--brand-primary)', fontSize: '1rem' }}>
            Student Payment History (IST)
          </h3>
          <PaymentHistoryTable
            rows={details.payments}
            canManage={canManage}
            showAuditAction={!isParent}
            studentFallback={{
              fullName: details.student.fullName,
              admissionNo: details.student.admissionNo,
              className: details.student.section.schoolClass.name,
              sectionName: details.student.section.name,
            }}
            onViewReceipt={handleViewReceipt}
            onEditPayment={canManage ? (p) => setEditingPayment(p) : undefined}
            onViewAudit={!isParent ? handleViewAudit : undefined}
          />
        </>
      )}

      <Modal
        open={feeModalOpen}
        title={editingFeeRecord ? 'Edit Student Fee Record' : 'Create Student Fee Record'}
        onClose={() => {
          setFeeModalOpen(false);
          setEditingFeeRecord(null);
        }}
      >
        <FeeRecordForm
          existingRecord={editingFeeRecord}
          students={students}
          feeStructures={feeStructures}
          academicYears={academicYears}
          defaultStudentId={selectedStudentId}
          onSubmitCreate={handleCreateFee}
          onSubmitUpdate={handleUpdateFee}
          onCancel={() => {
            setFeeModalOpen(false);
            setEditingFeeRecord(null);
          }}
        />
      </Modal>

      <Modal
        open={collectingRecords.length > 0}
        title="Record Payment"
        onClose={() => setCollectingRecords([])}
      >
        {collectingRecords.length > 0 && (
          <PaymentRecordForm
            feeRecords={collectingRecords}
            onRecordPayment={handleRecordPayment}
            onRecordBatchPayments={handleRecordBatchPayments}
            onCancel={() => setCollectingRecords([])}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(editingPayment)}
        title="Modify / Adjust Payment Entry"
        onClose={() => setEditingPayment(null)}
      >
        {editingPayment && (
          <PaymentRecordForm
            existingPayment={editingPayment}
            onUpdatePayment={handleUpdatePayment}
            onCancel={() => setEditingPayment(null)}
          />
        )}
      </Modal>

      <Modal
        open={receiptItems.length > 0}
        title={
          receiptItems.length > 1
            ? `Fee Receipt — ${receiptItems[0].receiptNumber} (${receiptItems.length} Terms)`
            : receiptItems[0]
              ? `Fee Receipt — ${receiptItems[0].receiptNumber}`
              : 'Fee Receipt'
        }
        onClose={() => setReceiptItems([])}
        maxWidth={720}
      >
        {receiptItems.length > 0 && (
          <FeeReceipt
            receipt={receiptItems[0]}
            receipts={receiptItems}
            onClose={() => setReceiptItems([])}
          />
        )}
      </Modal>

      <Modal
        open={Boolean(auditModalData)}
        title={auditModalData ? `Audit History — ${auditModalData.receiptNumber}` : 'Payment Audit History'}
        onClose={() => setAuditModalData(null)}
        maxWidth={680}
      >
        {auditModalData && (
          auditModalData.auditRecords.length === 0 ? (
            <EmptyState
              title="No modifications recorded"
              description="This payment matches its original manual counter entry."
            />
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {auditModalData.auditRecords.map((a) => (
                <div
                  key={a.id}
                  style={{
                    padding: 12,
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    fontSize: '0.86rem',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, flexWrap: 'wrap', gap: 8 }}>
                    <strong>Modified by {a.modifiedBy?.fullName ?? 'Staff'}</strong>
                    <PaymentDateTime
                      timestamp={a.modifiedAt}
                      storedDate={a.modificationDate}
                      storedTime={a.modificationTime}
                      inline
                      showZoneLabel
                    />
                  </div>
                  <div>
                    Amount: <strong>{formatCurrency(a.previousAmount)}</strong> →{' '}
                    <strong>{formatCurrency(a.updatedAmount)}</strong>
                  </div>
                  <div>
                    Method: <strong>{PAYMENT_METHOD_LABELS[a.previousPaymentMethod]}</strong> →{' '}
                    <strong>{PAYMENT_METHOD_LABELS[a.updatedPaymentMethod]}</strong>
                  </div>
                  <div style={{ marginTop: 4, color: 'var(--text-secondary)' }}>
                    Reason: <em>{a.reason}</em>
                  </div>
                </div>
              ))}
            </div>
          )
        )}
      </Modal>
    </div>
  );
};
