import React, { useCallback, useEffect, useState } from 'react';
import { Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { communicationService } from '@/services/communication.service';
import { studentsService } from '@/services/students.service';
import { ClassSection, ClassUpdateItem } from '@/types';
import { formatDateTime } from '@/utils';

export const ClassUpdatesPage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canPublish = hasPermission('CLASS_UPDATE_PUBLISH');

  const canModifyUpdate = (u: ClassUpdateItem) =>
    canPublish && (user?.role !== 'TEACHER' || u.teacher?.user.id === user.id);

  const [items, setItems] = useState<ClassUpdateItem[]>([]);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<ClassUpdateItem | null>(null);
  const [sectionId, setSectionId] = useState('');
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, secRes] = await Promise.all([
        communicationService.listClassUpdates({ studentId: activeStudent?.id }),
        studentsService.listSections().catch(() => []),
      ]);
      setItems(res.items);
      setSections(secRes);
      if (!sectionId && secRes[0]) setSectionId(secRes[0].id);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeStudent?.id]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingUpdate(null);
    setSectionId(sections[0]?.id ?? '');
    setTitle('');
    setContent('');
    setModalOpen(true);
  };

  const openEditModal = (u: ClassUpdateItem) => {
    setEditingUpdate(u);
    setSectionId(u.section?.id ?? u.sectionId ?? sections[0]?.id ?? '');
    setTitle(u.title);
    setContent(u.content);
    setModalOpen(true);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUpdate) {
        await communicationService.updateClassUpdate(editingUpdate.id, { sectionId, title, content });
        showToast('success', 'Class update saved.');
      } else {
        await communicationService.createClassUpdate({ sectionId, title, content });
        showToast('success', 'Class update posted.');
      }
      setModalOpen(false);
      setEditingUpdate(null);
      setTitle('');
      setContent('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (u: ClassUpdateItem) => {
    if (!window.confirm(`Delete class update "${u.title}"?`)) return;
    try {
      await communicationService.deleteClassUpdate(u.id);
      showToast('success', 'Class update deleted.');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Class Updates"
        subtitle="Daily classroom updates, activity notes, and teacher reminders"
        actions={
          canPublish && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Post Class Update
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : items.length === 0 ? (
        <EmptyState title="No class updates yet" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {items.map((u) => (
            <div key={u.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Sparkles size={17} color="var(--brand-accent)" />
                  <strong>{u.title}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  {u.section && (
                    <Badge variant="primary">
                      {u.section.schoolClass?.name} {u.section.name}
                    </Badge>
                  )}
                  {canModifyUpdate(u) && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        title="Edit Class Update"
                        aria-label={`Edit ${u.title}`}
                        onClick={() => openEditModal(u)}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        title="Delete Class Update"
                        aria-label={`Delete ${u.title}`}
                        onClick={() => handleDelete(u)}
                      >
                        <Trash2 size={14} color="#dc2626" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <p style={{ margin: '10px 0 6px', whiteSpace: 'pre-wrap' }}>{u.content}</p>
              <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                {u.teacher?.user.fullName ?? 'Class Teacher'} • {formatDateTime(u.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingUpdate ? 'Edit Class Update' : 'Post Class Update'}
        onClose={() => {
          setModalOpen(false);
          setEditingUpdate(null);
        }}
      >
        <form onSubmit={handlePublish}>
          <FormField label="Class & Section" required>
            <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)} required>
              {sections.map((sec) => (
                <option key={sec.id} value={sec.id}>
                  {sec.schoolClass?.name} - {sec.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Headline" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </FormField>
          <FormField label="Details / Reminder" required>
            <textarea className="textarea" rows={4} value={content} onChange={(e) => setContent(e.target.value)} required />
          </FormField>
          <Button type="submit" variant="accent">
            {editingUpdate ? 'Save Changes' : 'Post Update'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
