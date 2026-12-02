import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, ExternalLink, Pencil, Plus, Trash2, WifiOff } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FileUploader } from '@/components/forms/FileUploader';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { UI_STRINGS } from '@/constants';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { academicsService } from '@/services/academics.service';
import { getApiErrorMessage } from '@/services/api';
import { filesService } from '@/services/files.service';
import { homeworkService } from '@/services/homework.service';
import { studentsService } from '@/services/students.service';
import { ClassSection, FileMeta, HomeworkItem, SubjectItem } from '@/types';
import { formatDate, todayIsoDate } from '@/utils';

export const HomeworkPage: React.FC = () => {
  const { user, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canPublish = hasPermission('HOMEWORK_PUBLISH');
  const isStudentOrParent = user?.role === 'PARENT' || user?.role === 'STUDENT';

  const canModifyHw = (hw: HomeworkItem) =>
    canPublish && (user?.role !== 'TEACHER' || hw.teacher?.user.id === user.id);

  const [items, setItems] = useState<HomeworkItem[]>([]);
  const [fromCache, setFromCache] = useState(false);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [subjects, setSubjects] = useState<SubjectItem[]>([]);
  const [subjectFilter, setSubjectFilter] = useState('');
  const [dateFilter, setDateFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingHw, setEditingHw] = useState<HomeworkItem | null>(null);
  const [sectionId, setSectionId] = useState('');
  const [subjectId, setSubjectId] = useState('');
  const [title, setTitle] = useState('');
  const [instructions, setInstructions] = useState('');
  const [dueDate, setDueDate] = useState(todayIsoDate());
  const [attachments, setAttachments] = useState<FileMeta[]>([]);
  const [linkLabel, setLinkLabel] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    if (isStudentOrParent && !activeStudent) {
      setItems([]);
      setFromCache(false);
      setSections([]);
      setLoading(false);
      return;
    }
    try {
      const [hwRes, secRes, subjRes] = await Promise.all([
        homeworkService.list(
          {
            studentId: activeStudent?.id,
            subjectId: subjectFilter || undefined,
            date: dateFilter || undefined,
          },
          { scopeKey: user?.id },
        ),
        isStudentOrParent ? Promise.resolve([]) : studentsService.listSections().catch(() => []),
        academicsService.listSubjects().catch(() => []),
      ]);
      const scopedItems =
        isStudentOrParent && activeStudent
          ? hwRes.data.items.filter((hw) => hw.section?.id === activeStudent.sectionId)
          : hwRes.data.items;
      setItems(scopedItems);
      setFromCache(hwRes.fromOfflineCache);
      setSections(secRes);
      setSubjects(subjRes);
      if (!sectionId && secRes[0]) setSectionId(secRes[0].id);
      if (!subjectId && subjRes[0]) setSubjectId(subjRes[0].id);
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [isStudentOrParent, user?.id, activeStudent?.id, activeStudent?.sectionId, subjectFilter, dateFilter]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openCreateModal = () => {
    setEditingHw(null);
    setSectionId(sections[0]?.id ?? '');
    setSubjectId(subjects[0]?.id ?? '');
    setTitle('');
    setInstructions('');
    setDueDate(todayIsoDate());
    setAttachments([]);
    setLinkLabel('');
    setLinkUrl('');
    setModalOpen(true);
  };

  const openEditModal = (hw: HomeworkItem) => {
    setEditingHw(hw);
    setSectionId(hw.section?.id ?? sections[0]?.id ?? '');
    setSubjectId(hw.subject?.id ?? subjects[0]?.id ?? '');
    setTitle(hw.title);
    setInstructions(hw.instructions);
    setDueDate(hw.dueDate.slice(0, 10));
    setAttachments((hw.attachments ?? []).map((a) => a.file));
    setLinkLabel(hw.externalLinks?.[0]?.label ?? '');
    setLinkUrl(hw.externalLinks?.[0]?.url ?? '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const externalLinks = linkUrl.trim() ? [{ label: linkLabel.trim() || 'Study Resource', url: linkUrl.trim() }] : [];
      if (editingHw) {
        await homeworkService.update(editingHw.id, {
          sectionId,
          subjectId,
          title,
          instructions,
          dueDate,
          attachmentFileIds: attachments.map((a) => a.id),
          externalLinks,
        });
        showToast('success', 'Homework updated.');
      } else {
        await homeworkService.create({
          sectionId,
          subjectId,
          title,
          instructions,
          dueDate,
          attachmentFileIds: attachments.map((a) => a.id),
          externalLinks,
        });
        showToast('success', 'Homework shared with class & parents.');
      }
      setModalOpen(false);
      setEditingHw(null);
      setTitle('');
      setInstructions('');
      setAttachments([]);
      setLinkLabel('');
      setLinkUrl('');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleDelete = async (hw: HomeworkItem) => {
    if (!window.confirm(`Delete homework "${hw.title}"?`)) return;
    try {
      await homeworkService.remove(hw.id);
      showToast('success', 'Homework deleted.');
      await loadData();
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    }
  };

  // Group homework by assignedDate
  const grouped = items.reduce<Record<string, HomeworkItem[]>>((acc, hw) => {
    const key = hw.assignedDate.slice(0, 10);
    acc[key] = acc[key] ?? [];
    acc[key].push(hw);
    return acc;
  }, {});

  return (
    <div>
      <PageHeader
        title="Homework & Learning Materials"
        subtitle="Daily homework feed grouped by date with compressed attachments and study links"
        actions={
          canPublish && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Share Homework
            </Button>
          )
        }
      />

      {fromCache && (
        <div
          className="card"
          style={{
            background: 'var(--warning-bg)',
            color: 'var(--warning-text)',
            marginBottom: 14,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
          }}
        >
          <WifiOff size={18} />
          <span>{UI_STRINGS.en.offlineBanner}</span>
        </div>
      )}

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap' }}>
        <select
          className="select"
          style={{ width: 'auto', minWidth: 190 }}
          value={subjectFilter}
          onChange={(e) => setSubjectFilter(e.target.value)}
        >
          <option value="">All Subjects</option>
          {subjects.map((sub) => (
            <option key={sub.id} value={sub.id}>
              {sub.name}
            </option>
          ))}
        </select>
        <input
          type="date"
          className="input"
          style={{ width: 'auto' }}
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
        />
        {(subjectFilter || dateFilter) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSubjectFilter('');
              setDateFilter('');
            }}
          >
            Clear Filters
          </Button>
        )}
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadData} />
      ) : items.length === 0 ? (
        <EmptyState
          title="No homework assigned"
          description={
            isStudentOrParent && !activeStudent
              ? 'No student is assigned to your account yet.'
              : 'Check back later or clear active filters.'
          }
        />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {Object.entries(grouped).map(([dateKey, list]) => (
            <div key={dateKey}>
              <h3 style={{ margin: '0 0 10px', fontSize: '0.96rem', color: 'var(--brand-primary)' }}>
                Assigned on {formatDate(dateKey)}
              </h3>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {list.map((hw) => (
                  <div key={hw.id} className="card">
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10, flexWrap: 'wrap' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <BookOpen size={17} color="var(--brand-primary)" />
                        <strong style={{ fontSize: '1.02rem' }}>{hw.title}</strong>
                        <Badge variant="primary">{hw.subject?.name}</Badge>
                        {hw.section && (
                          <Badge>
                            {hw.section.schoolClass?.name} {hw.section.name}
                          </Badge>
                        )}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Badge variant="accent">Due: {formatDate(hw.dueDate)}</Badge>
                        {canModifyHw(hw) && (
                          <>
                            <Button
                              size="sm"
                              variant="outline"
                              title="Edit Homework"
                              aria-label={`Edit ${hw.title}`}
                              onClick={() => openEditModal(hw)}
                            >
                              <Pencil size={14} />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              title="Delete Homework"
                              aria-label={`Delete ${hw.title}`}
                              onClick={() => handleDelete(hw)}
                            >
                              <Trash2 size={14} color="#dc2626" />
                            </Button>
                          </>
                        )}
                      </div>
                    </div>
                    <p style={{ margin: '10px 0 8px', whiteSpace: 'pre-wrap', color: 'var(--text-primary)' }}>
                      {hw.instructions}
                    </p>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      Assigned by {hw.teacher?.user.fullName ?? 'Teacher'}
                    </div>

                    {(hw.attachments?.length || hw.externalLinks?.length) ? (
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
                        {hw.attachments?.map((att) => (
                          <Button
                            key={att.id}
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              const url = await filesService.getDownloadBlobUrl(att.file.id);
                              window.open(url, '_blank', 'noopener,noreferrer');
                            }}
                          >
                            {att.file.originalName}
                          </Button>
                        ))}
                        {hw.externalLinks?.map((lnk, idx) => (
                          <a
                            key={idx}
                            href={lnk.url}
                            target="_blank"
                            rel="noreferrer"
                            className="btn btn-outline"
                            style={{ padding: '6px 12px', fontSize: '0.82rem' }}
                          >
                            <ExternalLink size={14} /> {lnk.label}
                          </a>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingHw ? 'Edit Homework' : 'Share Daily Homework'}
        onClose={() => {
          setModalOpen(false);
          setEditingHw(null);
        }}
      >
        <form onSubmit={handleSave}>
          <div className="grid-2">
            <FormField label="Class & Section" required>
              <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)} required>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.schoolClass?.name} - {sec.name}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Subject" required>
              <select className="select" value={subjectId} onChange={(e) => setSubjectId(e.target.value)} required>
                {subjects.map((sub) => (
                  <option key={sub.id} value={sub.id}>
                    {sub.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <FormField label="Homework Title" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </FormField>
          <FormField label="Instructions" required>
            <textarea className="textarea" rows={4} value={instructions} onChange={(e) => setInstructions(e.target.value)} required />
          </FormField>
          <FormField label="Due Date" required>
            <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} required />
          </FormField>
          <div className="grid-2">
            <FormField label="External Study Link Label">
              <input className="input" value={linkLabel} onChange={(e) => setLinkLabel(e.target.value)} placeholder="e.g. Video Lesson" />
            </FormField>
            <FormField label="External Study URL">
              <input className="input" type="url" value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://..." />
            </FormField>
          </div>
          <FormField label="Attachments (PDF or Images)">
            <FileUploader
              category="HOMEWORK"
              onUploaded={(file) => setAttachments((prev) => [...prev, file])}
            />
            {attachments.length > 0 && (
              <div style={{ fontSize: '0.82rem', marginTop: 6 }}>
                Uploaded: {attachments.map((a) => a.originalName).join(', ')}
              </div>
            )}
          </FormField>
          <Button type="submit" variant="accent">
            Publish Homework
          </Button>
        </form>
      </Modal>
    </div>
  );
};
