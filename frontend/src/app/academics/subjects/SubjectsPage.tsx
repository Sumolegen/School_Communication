import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { StatusPill } from '@/components/common/StatusPill';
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
import { SubjectItem } from '@/types';

export const SubjectsPage: React.FC = () => {
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canManage = hasPermission('SUBJECT_MANAGE');

  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<SubjectItem | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');

  const loadSubjects = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setSubjects(await academicsService.listSubjects());
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSubjects();
  }, [loadSubjects]);

  const openCreateModal = () => {
    setEditingSubject(null);
    setName('');
    setCode('');
    setModalOpen(true);
  };

  const openEditModal = (subject: SubjectItem) => {
    setEditingSubject(subject);
    setName(subject.name);
    setCode(subject.code);
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingSubject) {
        await academicsService.updateSubject(editingSubject.id, { name });
        showToast('success', 'Subject updated.');
      } else {
        await academicsService.createSubject({ name, code });
        showToast('success', 'Subject created.');
      }
      setModalOpen(false);
      setEditingSubject(null);
      setName('');
      setCode('');
      await loadSubjects();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (subject: SubjectItem) => {
    if (!window.confirm(`Remove subject "${subject.name}"?`)) return;
    try {
      await academicsService.updateSubject(subject.id, { isActive: false });
      showToast('success', 'Subject removed.');
      await loadSubjects();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Subjects"
        subtitle="Manage curriculum subjects across your school"
        actions={
          canManage && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Add Subject
            </Button>
          )
        }
      />
      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadSubjects} />
      ) : (
        <DataTable
          rows={subjects}
          rowKey={(s) => s.id}
          columns={[
            { key: 'code', header: 'Code', render: (s) => <strong>{s.code}</strong> },
            { key: 'name', header: 'Subject Name', render: (s) => s.name },
            { key: 'status', header: 'Status', render: (s) => <StatusPill status={s.isActive ? 'ACTIVE' : 'SUSPENDED'} /> },
            ...(canManage
              ? [
                  {
                    key: 'actions',
                    header: 'Actions',
                    render: (s: SubjectItem) => (
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Edit Subject"
                          aria-label={`Edit ${s.name}`}
                          onClick={() => openEditModal(s)}
                        >
                          <Pencil size={14} />
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          title="Delete Subject"
                          aria-label={`Delete ${s.name}`}
                          onClick={() => handleDelete(s)}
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
        title={editingSubject ? 'Edit Subject' : 'Add Subject'}
        onClose={() => {
          setModalOpen(false);
          setEditingSubject(null);
        }}
      >
        <form onSubmit={handleSave}>
          <FormField label="Subject Name" required>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} required />
          </FormField>
          <FormField label="Subject Code" required>
            <input
              className="input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="e.g. MATH"
              disabled={Boolean(editingSubject)}
              required
            />
          </FormField>
          <Button type="submit" variant="accent">
            {editingSubject ? 'Save Changes' : 'Create Subject'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
