import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { ExamTermItem, ExamTermType } from '@/types';
import { formatDate, todayIsoDate } from '@/utils';

function inferTermType(name: string, fallback: ExamTermType = 'UNIT_TEST'): ExamTermType {
  const lower = name.toLowerCase();
  if (lower.includes('annual') || lower.includes('final')) return 'ANNUAL';
  if (lower.includes('half') || lower.includes('mid')) return 'HALF_YEARLY';
  if (lower.includes('quarter') || lower.includes('quater')) return 'QUARTERLY';
  if (lower.includes('unit')) return 'UNIT_TEST';
  return fallback;
}

export const ExamsPage: React.FC = () => {
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canManage = hasPermission('EXAM_MANAGE');

  const [terms, setTerms] = useState<ExamTermItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingTerm, setEditingTerm] = useState<ExamTermItem | null>(null);

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState(todayIsoDate());
  const [endDate, setEndDate] = useState(todayIsoDate());

  const loadTerms = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setTerms(await academicsService.listExamTerms());
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadTerms();
  }, [loadTerms]);

  const openCreateModal = () => {
    setEditingTerm(null);
    setName('');
    setStartDate(todayIsoDate());
    setEndDate(todayIsoDate());
    setModalOpen(true);
  };

  const openEditModal = (term: ExamTermItem) => {
    setEditingTerm(term);
    setName(term.name);
    setStartDate(term.startDate.slice(0, 10));
    setEndDate(term.endDate.slice(0, 10));
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const resolvedTermType = inferTermType(name, editingTerm?.termType ?? 'UNIT_TEST');
    try {
      if (editingTerm) {
        await academicsService.updateExamTerm(editingTerm.id, {
          name,
          termType: resolvedTermType,
          startDate,
          endDate,
        });
        showToast('success', 'Exam term updated.');
      } else {
        await academicsService.createExamTerm({
          name,
          termType: resolvedTermType,
          startDate,
          endDate,
        });
        showToast('success', 'Exam term created.');
      }
      setModalOpen(false);
      setEditingTerm(null);
      setName('');
      await loadTerms();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (term: ExamTermItem) => {
    if (!window.confirm(`Delete exam term "${term.name}"?`)) return;
    try {
      await academicsService.deleteExamTerm(term.id);
      showToast('success', 'Exam term deleted.');
      await loadTerms();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Examinations & Terms"
        subtitle="Manage Unit Test, Quarterly, Half-Yearly, and Annual exam terms"
        actions={
          canManage && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Add Exam Term
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadTerms} />
      ) : (
        <DataTable
          rows={terms}
          rowKey={(t) => t.id}
          columns={[
            { key: 'name', header: 'Exam Term', render: (t) => <strong>{t.name}</strong> },
            { key: 'start', header: 'Start Date', render: (t) => formatDate(t.startDate) },
            { key: 'end', header: 'End Date', render: (t) => formatDate(t.endDate) },
            ...(canManage
              ? [
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (t: ExamTermItem) => (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Edit Exam Term"
                          aria-label={`Edit ${t.name}`}
                          onClick={() => openEditModal(t)}
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Delete Exam Term"
                          aria-label={`Delete ${t.name}`}
                          onClick={() => handleDelete(t)}
                        >
                          <Trash2 size={14} color="#dc2626" />
                        </Button>
                      </div>
                    ),
                  },
                ]
              : []),
          ]}
        />
      )}

      <Modal
        open={modalOpen}
        title={editingTerm ? 'Edit Exam Term' : 'Add Exam Term'}
        onClose={() => {
          setModalOpen(false);
          setEditingTerm(null);
        }}
      >
        <form onSubmit={handleSave}>
          <FormField label="Term Name" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Quarterly Exam 2026" required />
          </FormField>
          <div className="grid-2">
            <FormField label="Start Date" required>
              <input className="input" type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} required />
            </FormField>
            <FormField label="End Date" required>
              <input className="input" type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} required />
            </FormField>
          </div>
          <Button type="submit" variant="accent">
            {editingTerm ? 'Save Changes' : 'Create Exam Term'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
