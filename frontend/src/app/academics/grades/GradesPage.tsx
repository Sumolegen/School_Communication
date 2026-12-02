import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { GradeScaleItem } from '@/types';

export const GradesPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const isAdmin = user?.role === 'SCHOOL_ADMIN' || user?.role === 'SUPER_ADMIN';
  // Admins can view grade scales only; cannot modify grade rules
  const canManage = !isAdmin && hasPermission('EXAM_MANAGE');

  const [scales, setScales] = useState<GradeScaleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingScale, setEditingScale] = useState<GradeScaleItem | null>(null);

  const [gradeLabel, setGradeLabel] = useState('');
  const [minPercentage, setMinPercentage] = useState(0);
  const [maxPercentage, setMaxPercentage] = useState(100);
  const [remarks, setRemarks] = useState('');

  const loadScales = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setScales(await academicsService.listGradeScales());
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadScales();
  }, [loadScales]);

  const openCreateModal = () => {
    setEditingScale(null);
    setGradeLabel('');
    setMinPercentage(0);
    setMaxPercentage(100);
    setRemarks('');
    setModalOpen(true);
  };

  const openEditModal = (scale: GradeScaleItem) => {
    setEditingScale(scale);
    setGradeLabel(scale.gradeLabel);
    setMinPercentage(scale.minPercentage);
    setMaxPercentage(scale.maxPercentage);
    setRemarks(scale.remarks ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const nextLabel = gradeLabel.trim();
      if (editingScale && editingScale.gradeLabel !== nextLabel) {
        await academicsService.deleteGradeScale(editingScale.id);
      }
      await academicsService.saveGradeScale({
        gradeLabel: nextLabel,
        minPercentage,
        maxPercentage,
        remarks: remarks || undefined,
      });
      showToast('success', 'Grade scale saved and applied.');
      setModalOpen(false);
      setEditingScale(null);
      setGradeLabel('');
      setRemarks('');
      await loadScales();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (scale: GradeScaleItem) => {
    if (!window.confirm(`Delete grade "${scale.gradeLabel}"?`)) return;
    try {
      await academicsService.deleteGradeScale(scale.id);
      showToast('success', 'Grade scale removed.');
      await loadScales();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Grade Scales"
        subtitle={
          isAdmin
            ? 'View school-wide percentage-to-grade rules (read-only)'
            : 'Configure school-wide percentage-to-grade rules'
        }
        actions={
          canManage && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Add / Update Grade
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadScales} />
      ) : (
        <DataTable
          rows={scales}
          rowKey={(g) => g.id}
          columns={[
            { key: 'label', header: 'Grade', render: (g) => <strong>{g.gradeLabel}</strong> },
            { key: 'min', header: 'Min %', render: (g) => `${g.minPercentage}%` },
            { key: 'max', header: 'Max %', render: (g) => `${g.maxPercentage}%` },
            { key: 'remarks', header: 'Description', render: (g) => g.remarks ?? '—' },
            ...(canManage
              ? [
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (g: GradeScaleItem) => (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Edit Grade"
                          aria-label={`Edit grade ${g.gradeLabel}`}
                          onClick={() => openEditModal(g)}
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Delete Grade"
                          aria-label={`Delete grade ${g.gradeLabel}`}
                          onClick={() => handleDelete(g)}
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
        title={editingScale ? 'Edit Grade Scale' : 'Add / Update Grade Scale'}
        onClose={() => {
          setModalOpen(false);
          setEditingScale(null);
        }}
      >
        <form onSubmit={handleSave}>
          <FormField label="Grade Label" required>
            <input className="input" value={gradeLabel} onChange={(e) => setGradeLabel(e.target.value)} placeholder="e.g. A+" required />
          </FormField>
          <div className="grid-2">
            <FormField label="Min Percentage" required>
              <input className="input" type="number" step="0.01" value={minPercentage} onChange={(e) => setMinPercentage(Number(e.target.value))} required />
            </FormField>
            <FormField label="Max Percentage" required>
              <input className="input" type="number" step="0.01" value={maxPercentage} onChange={(e) => setMaxPercentage(Number(e.target.value))} required />
            </FormField>
          </div>
          <FormField label="Remarks">
            <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </FormField>
          <Button type="submit" variant="accent">
            Save Grade Rule
          </Button>
        </form>
      </Modal>
    </div>
  );
};
