import React, { useCallback, useEffect, useState } from 'react';
import { GraduationCap, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { studentsService } from '@/services/students.service';
import { AcademicUpdateItem, ExamTermItem, StudentRecord } from '@/types';
import { formatDateTime } from '@/utils';

export const AcademicUpdatesPage: React.FC = () => {
  const { activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canCreate = hasPermission('MARKS_ENTER');

  const [updates, setUpdates] = useState<AcademicUpdateItem[]>([]);
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [terms, setTerms] = useState<ExamTermItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingUpdate, setEditingUpdate] = useState<AcademicUpdateItem | null>(null);
  const [studentId, setStudentId] = useState('');
  const [examTermId, setExamTermId] = useState('');
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [remarks, setRemarks] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uList, tList] = await Promise.all([
        academicsService.listAcademicUpdates(activeStudent?.id),
        academicsService.listExamTerms().catch(() => []),
      ]);
      setUpdates(uList);
      setTerms(tList);
      if (canCreate) {
        const stuRes = await studentsService.listStudents({ limit: 100 });
        setStudents(stuRes.items);
        if (stuRes.items[0]) setStudentId(stuRes.items[0].id);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeStudent?.id, canCreate]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingUpdate(null);
    setStudentId(students[0]?.id ?? '');
    setExamTermId('');
    setTitle('');
    setSummary('');
    setRemarks('');
    setModalOpen(true);
  };

  const openEditModal = (u: AcademicUpdateItem) => {
    setEditingUpdate(u);
    setStudentId(u.student?.id ?? students[0]?.id ?? '');
    setExamTermId(u.examTerm?.id ?? '');
    setTitle(u.title);
    setSummary(u.summary);
    setRemarks(u.remarks ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      if (editingUpdate) {
        await academicsService.updateAcademicUpdate(editingUpdate.id, {
          examTermId: examTermId || null,
          title,
          summary,
          remarks,
        });
        showToast('success', 'Academic update saved.');
      } else {
        await academicsService.createAcademicUpdate({
          studentId,
          examTermId: examTermId || undefined,
          title,
          summary,
          remarks: remarks || undefined,
        });
        showToast('success', 'Academic update sent to student/parent.');
      }
      setModalOpen(false);
      setEditingUpdate(null);
      setTitle('');
      setSummary('');
      setRemarks('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (u: AcademicUpdateItem) => {
    if (!window.confirm(`Delete academic update "${u.title}"?`)) return;
    try {
      await academicsService.deleteAcademicUpdate(u.id);
      showToast('success', 'Academic update deleted.');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  return (
    <div>
      <PageHeader
        title="Academic Updates"
        subtitle="Qualitative teacher feedback and term progress notes"
        actions={
          canCreate && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Post Academic Update
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : updates.length === 0 ? (
        <EmptyState title="No academic updates yet" />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {updates.map((u) => (
            <div key={u.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <GraduationCap size={18} color="var(--brand-primary)" />
                  <strong>{u.title}</strong>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  {u.examTerm && <Badge variant="primary">{u.examTerm.name}</Badge>}
                  {canCreate && (
                    <>
                      <Button
                        size="sm"
                        variant="outline"
                        title="Edit Update"
                        aria-label={`Edit ${u.title}`}
                        onClick={() => openEditModal(u)}
                      >
                        <Pencil size={14} />
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        title="Delete Update"
                        aria-label={`Delete ${u.title}`}
                        onClick={() => handleDelete(u)}
                      >
                        <Trash2 size={14} color="#dc2626" />
                      </Button>
                    </>
                  )}
                </div>
              </div>
              <p style={{ margin: '10px 0 6px' }}>{u.summary}</p>
              {u.remarks && <div style={{ fontSize: '0.86rem', color: 'var(--text-secondary)' }}>Remarks: {u.remarks}</div>}
              <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', marginTop: 6 }}>
                Student: {u.student?.fullName} • By {u.teacher?.user.fullName ?? 'Teacher'} • {formatDateTime(u.createdAt)}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingUpdate ? 'Edit Academic Update' : 'Post Academic Update'}
        onClose={() => {
          setModalOpen(false);
          setEditingUpdate(null);
        }}
      >
        <form onSubmit={handleSave}>
          <FormField label="Student" required>
            <select
              className="select"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
              disabled={Boolean(editingUpdate)}
              required
            >
              {students.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.fullName} ({s.admissionNo})
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Exam Term (optional)">
            <select className="select" value={examTermId} onChange={(e) => setExamTermId(e.target.value)}>
              <option value="">General Progress</option>
              {terms.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          </FormField>
          <FormField label="Update Title" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </FormField>
          <FormField label="Progress Summary" required>
            <textarea className="textarea" rows={3} value={summary} onChange={(e) => setSummary(e.target.value)} required />
          </FormField>
          <FormField label="Teacher Remarks">
            <input className="input" value={remarks} onChange={(e) => setRemarks(e.target.value)} />
          </FormField>
          <Button type="submit" variant="accent">
            Publish Update
          </Button>
        </form>
      </Modal>
    </div>
  );
};
