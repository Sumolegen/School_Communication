import React, { useCallback, useEffect, useState } from 'react';
import { Edit3, Layers, Plus, Users } from 'lucide-react';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable, TableColumn } from '@/components/tables/DataTable';
import { useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { studentsService } from '@/services/students.service';
import { AcademicYear, SchoolClass } from '@/types';
import { FeeFilter } from '../components/FeeFilter';
import { billingApi } from '../services/billing.api';
import { BillingFilterParams, FeeStructureItem } from '../types/billing.types';
import { COMMON_FEE_CATEGORIES, FEE_STRUCTURE_TERMS, formatCurrency, formatIstDate } from '../utils/billing.utils';

const ALL_THREE_TERMS_OPTION = '__ALL_THREE_TERMS__';

export const FeeStructure: React.FC = () => {
  const { showToast } = useNotifications();
  const { hasPermission } = usePermissions();
  const canManage = hasPermission('BILLING_MANAGE');

  const [filter, setFilter] = useState<BillingFilterParams>({});
  const [classes, setClasses] = useState<SchoolClass[]>([]);
  const [academicYears, setAcademicYears] = useState<AcademicYear[]>([]);
  const [rows, setRows] = useState<FeeStructureItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [selectedTermFilter, setSelectedTermFilter] = useState<string>('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<FeeStructureItem | null>(null);
  const [classId, setClassId] = useState('');
  const [academicYearId, setAcademicYearId] = useState('');
  const [feeCategory, setFeeCategory] = useState<string>('Term - I');
  const [customCategory, setCustomCategory] = useState('');
  const [amount, setAmount] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [description, setDescription] = useState('');
  const [termBatchInputs, setTermBatchInputs] = useState<
    Record<(typeof FEE_STRUCTURE_TERMS)[number], { amount: string; dueDate: string }>
  >({
    'Term - I': { amount: '', dueDate: '' },
    'Term - II': { amount: '', dueDate: '' },
    'Term - III': { amount: '', dueDate: '' },
  });
  const [applyToExistingStudents, setApplyToExistingStudents] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [structuresRes, clsList, ayList] = await Promise.all([
        billingApi.listFeeStructures(filter),
        studentsService.listClasses(),
        schoolService.listAcademicYears(),
      ]);
      setRows(structuresRes);
      setClasses(clsList);
      setAcademicYears(ayList);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load class fee structures.'));
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = (presetCategory: string = 'Term - I') => {
    setEditingItem(null);
    setClassId(filter.classId || classes[0]?.id || '');
    setAcademicYearId(
      filter.academicYearId || academicYears.find((y) => y.isCurrent)?.id || academicYears[0]?.id || '',
    );
    setFeeCategory(presetCategory);
    setCustomCategory('');
    setAmount('');
    setDueDate('');
    setDescription('');
    setTermBatchInputs({
      'Term - I': { amount: '', dueDate: '' },
      'Term - II': { amount: '', dueDate: '' },
      'Term - III': { amount: '', dueDate: '' },
    });
    setApplyToExistingStudents(true);
    setModalOpen(true);
  };

  const openEditModal = (item: FeeStructureItem) => {
    setEditingItem(item);
    setClassId(item.classId);
    setAcademicYearId(item.academicYearId);
    if (COMMON_FEE_CATEGORIES.includes(item.feeCategory)) {
      setFeeCategory(item.feeCategory);
      setCustomCategory('');
    } else {
      setFeeCategory('Other');
      setCustomCategory(item.feeCategory);
    }
    setAmount(String(item.amount));
    setDueDate(item.dueDate ? item.dueDate.slice(0, 10) : '');
    setDescription(item.description ?? '');
    setApplyToExistingStudents(false);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    if (!classId && !editingItem) {
      showToast('error', 'Select a class.');
      return;
    }

    if (!editingItem && feeCategory === ALL_THREE_TERMS_OPTION) {
      const termEntries = FEE_STRUCTURE_TERMS.map((term) => ({
        term,
        amount: Number(termBatchInputs[term].amount),
        dueDate: termBatchInputs[term].dueDate,
      }));
      if (termEntries.some((t) => !Number.isFinite(t.amount) || t.amount < 0 || termBatchInputs[t.term].amount === '')) {
        showToast('error', 'Enter valid fee amounts for Term - I, Term - II, and Term - III.');
        return;
      }

      setSubmitting(true);
      try {
        const results = await Promise.all(
          termEntries.map((entry) =>
            billingApi.createFeeStructure({
              classId,
              academicYearId: academicYearId || undefined,
              feeCategory: entry.term,
              amount: entry.amount,
              dueDate: entry.dueDate || undefined,
              description: description.trim() || undefined,
              applyToExistingStudents,
            }),
          ),
        );
        const totalGenerated = results.reduce((sum, r) => sum + (r.generatedCount ?? 0), 0);
        showToast(
          'success',
          `Created Term - I, Term - II, and Term - III fee structures${totalGenerated > 0 ? ` and applied to ${totalGenerated} student record(s)` : ''}.`,
        );
        setModalOpen(false);
        await loadData();
      } catch (err) {
        showToast('error', getApiErrorMessage(err));
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const resolvedCategory = feeCategory === 'Other' && customCategory.trim() ? customCategory.trim() : feeCategory;
    const numericAmount = Number(amount);

    if (!Number.isFinite(numericAmount) || numericAmount < 0) {
      showToast('error', 'Enter a valid fee amount.');
      return;
    }

    setSubmitting(true);
    try {
      if (editingItem) {
        await billingApi.updateFeeStructure(editingItem.id, {
          feeCategory: resolvedCategory,
          amount: numericAmount,
          dueDate: dueDate || null,
          description: description.trim() || null,
        });
        showToast('success', 'Fee structure updated.');
      } else {
        const res = await billingApi.createFeeStructure({
          classId,
          academicYearId: academicYearId || undefined,
          feeCategory: resolvedCategory,
          amount: numericAmount,
          dueDate: dueDate || undefined,
          description: description.trim() || undefined,
          applyToExistingStudents,
        });
        showToast(
          'success',
          `Fee structure saved${res.generatedCount > 0 ? ` and applied to ${res.generatedCount} student(s)` : ''}.`,
        );
      }
      setModalOpen(false);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleGenerateStudents = async (item: FeeStructureItem) => {
    try {
      const res = await billingApi.generateFeeRecordsFromStructure(item.id, false);
      showToast(
        'success',
        `Generated ${res.createdCount} student fee record(s) (${res.skippedCount} already existed).`,
      );
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleToggleActive = async (item: FeeStructureItem) => {
    try {
      await billingApi.updateFeeStructure(item.id, { isActive: !item.isActive });
      showToast('success', `Fee structure ${item.isActive ? 'archived' : 'activated'}.`);
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const columns: TableColumn<FeeStructureItem>[] = [
    {
      key: 'class',
      header: 'Class',
      render: (r) => <span style={{ fontWeight: 600 }}>{r.schoolClass?.name ?? 'Class'}</span>,
    },
    {
      key: 'year',
      header: 'Academic Year',
      render: (r) => r.academicYear?.name ?? '—',
    },
    {
      key: 'category',
      header: 'Fee Structure / Term',
      render: (r) => (
        <div>
          <div style={{ fontWeight: 600 }}>{r.feeCategory}</div>
          {r.description && <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{r.description}</div>}
        </div>
      ),
    },
    {
      key: 'amount',
      header: 'Standard Amount',
      render: (r) => <span style={{ fontWeight: 700, color: 'var(--brand-primary)' }}>{formatCurrency(r.amount)}</span>,
    },
    {
      key: 'dueDate',
      header: 'Due Date',
      render: (r) => (r.dueDate ? formatIstDate(r.dueDate) : '—'),
    },
    {
      key: 'applied',
      header: 'Students Billed',
      render: (r) => `${r._count?.feeRecords ?? 0} record(s)`,
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <Badge variant={r.isActive ? 'success' : 'default'}>{r.isActive ? 'ACTIVE' : 'INACTIVE'}</Badge>,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage ? (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <Button type="button" size="sm" variant="accent" onClick={() => handleGenerateStudents(r)}>
              <Users size={14} /> Apply to Students
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              style={{ padding: '6px 9px' }}
              title="Edit Fee Structure"
              aria-label="Edit Fee Structure"
              onClick={() => openEditModal(r)}
            >
              <Edit3 size={15} />
            </Button>
            <Button type="button" size="sm" variant="outline" onClick={() => handleToggleActive(r)}>
              {r.isActive ? 'Disable' : 'Enable'}
            </Button>
          </div>
        ) : null,
    },
  ];

  const displayedRows = selectedTermFilter
    ? rows.filter((r) => r.feeCategory === selectedTermFilter)
    : rows;

  return (
    <div>
      <PageHeader
        title="Class-Wise Fee Structure"
        subtitle="Maintain Term - I, Term - II, and Term - III fee structures per class and academic year"
        actions={
          canManage ? (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button type="button" variant="outline" onClick={() => openCreateModal(ALL_THREE_TERMS_OPTION)}>
                <Layers size={16} /> Add All 3 Terms
              </Button>
              <Button type="button" variant="primary" onClick={() => openCreateModal('Term - I')}>
                <Plus size={16} /> Add Class Fee Structure
              </Button>
            </div>
          ) : undefined
        }
      />

      <div className="grid-3" style={{ marginBottom: 16 }}>
        {FEE_STRUCTURE_TERMS.map((term) => {
          const matching = rows.filter((r) => r.feeCategory === term);
          const isSelected = selectedTermFilter === term;
          return (
            <div
              key={term}
              className="card"
              style={{
                borderTop: isSelected ? '3px solid var(--brand-accent)' : '3px solid var(--brand-primary)',
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', fontWeight: 700, textTransform: 'uppercase' }}>
                    Fee Structure
                  </div>
                  <div style={{ fontSize: '1.15rem', fontWeight: 700, color: 'var(--brand-primary)' }}>{term}</div>
                </div>
                <Badge variant={matching.length > 0 ? 'success' : 'default'}>
                  {matching.length} class{matching.length === 1 ? '' : 'es'}
                </Badge>
              </div>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <Button
                  type="button"
                  size="sm"
                  variant={isSelected ? 'accent' : 'outline'}
                  onClick={() => setSelectedTermFilter((prev) => (prev === term ? '' : term))}
                >
                  {isSelected ? 'Show All Terms' : `Filter ${term}`}
                </Button>
                {canManage && (
                  <Button type="button" size="sm" variant="primary" onClick={() => openCreateModal(term)}>
                    <Plus size={14} /> Add {term}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      <FeeFilter
        value={filter}
        onChange={setFilter}
        onReset={() => {
          setFilter({});
          setSelectedTermFilter('');
        }}
        classes={classes}
        academicYears={academicYears}
        showSearch={false}
      />

      {loading ? (
        <LoadingState message="Loading class fee structures..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : (
        <DataTable
          columns={columns}
          rows={displayedRows}
          rowKey={(r) => r.id}
          emptyTitle="No fee structures configured"
          emptyDescription="Create Term - I, Term - II, or Term - III class-wise fee structures to start generating student fee records."
        />
      )}

      <Modal
        open={modalOpen}
        title={editingItem ? 'Edit Fee Structure' : 'Create Class Fee Structure'}
        onClose={() => setModalOpen(false)}
      >
        <form onSubmit={handleSave}>
          {!editingItem && (
            <div className="grid-2">
              <FormField label="Class" required>
                <select className="select" value={classId} onChange={(e) => setClassId(e.target.value)} required>
                  <option value="">Select Class</option>
                  {classes.map((cls) => (
                    <option key={cls.id} value={cls.id}>
                      {cls.name}
                    </option>
                  ))}
                </select>
              </FormField>

              <FormField label="Academic Year" required>
                <select
                  className="select"
                  value={academicYearId}
                  onChange={(e) => setAcademicYearId(e.target.value)}
                  required
                >
                  {academicYears.map((ay) => (
                    <option key={ay.id} value={ay.id}>
                      {ay.name} {ay.isCurrent ? '(Current)' : ''}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          )}

          <FormField label="Fee Structure / Term" required>
            <select className="select" value={feeCategory} onChange={(e) => setFeeCategory(e.target.value)}>
              {!editingItem && (
                <option value={ALL_THREE_TERMS_OPTION}>All 3 Terms (Term - I, Term - II, Term - III)</option>
              )}
              {FEE_STRUCTURE_TERMS.map((term) => (
                <option key={term} value={term}>
                  {term}
                </option>
              ))}
              {COMMON_FEE_CATEGORIES.filter((cat) => !(FEE_STRUCTURE_TERMS as readonly string[]).includes(cat)).map(
                (cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ),
              )}
            </select>
          </FormField>

          {!editingItem && feeCategory === ALL_THREE_TERMS_OPTION ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 14 }}>
              {FEE_STRUCTURE_TERMS.map((term) => (
                <div
                  key={term}
                  style={{
                    padding: 12,
                    border: '1px solid var(--border-color)',
                    borderRadius: 'var(--radius-sm)',
                    background: 'var(--bg-muted)',
                  }}
                >
                  <div style={{ fontWeight: 700, color: 'var(--brand-primary)', marginBottom: 8 }}>{term}</div>
                  <div className="grid-2">
                    <FormField label="Fee Amount (INR)" required>
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        className="input"
                        value={termBatchInputs[term].amount}
                        onChange={(e) =>
                          setTermBatchInputs((prev) => ({
                            ...prev,
                            [term]: { ...prev[term], amount: e.target.value },
                          }))
                        }
                        placeholder="e.g. 12000"
                        required
                      />
                    </FormField>
                    <FormField label="Due Date (Optional)">
                      <input
                        type="date"
                        className="input"
                        value={termBatchInputs[term].dueDate}
                        onChange={(e) =>
                          setTermBatchInputs((prev) => ({
                            ...prev,
                            [term]: { ...prev[term], dueDate: e.target.value },
                          }))
                        }
                      />
                    </FormField>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <>
              {feeCategory === 'Other' && (
                <FormField label="Custom Fee Structure Name" required>
                  <input
                    className="input"
                    value={customCategory}
                    onChange={(e) => setCustomCategory(e.target.value)}
                    placeholder="e.g. Computer Lab Fee"
                    required
                  />
                </FormField>
              )}

              <div className="grid-2">
                <FormField label="Fee Amount (INR)" required>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    className="input"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="e.g. 18000"
                    required
                  />
                </FormField>

                <FormField label="Due Date (Optional)">
                  <input type="date" className="input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </FormField>
              </div>
            </>
          )}

          <FormField label="Description / Breakdown (Optional)">
            <textarea
              className="textarea"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Optional description of fee components..."
            />
          </FormField>

          {!editingItem && (
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16, fontSize: '0.88rem', cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={applyToExistingStudents}
                onChange={(e) => setApplyToExistingStudents(e.target.checked)}
              />
              <Layers size={15} />
              <span>Automatically generate fee records for active students in this class</span>
            </label>
          )}

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
            <Button type="button" variant="outline" onClick={() => setModalOpen(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={submitting}>
              {submitting ? 'Saving...' : editingItem ? 'Update Structure' : 'Create Structure'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
