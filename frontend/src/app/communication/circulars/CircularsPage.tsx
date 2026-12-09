import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Eye, FileText, Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FileUploader } from '@/components/forms/FileUploader';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useDebounce, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { communicationService } from '@/services/communication.service';
import { filesService } from '@/services/files.service';
import { CircularItem, FileMeta } from '@/types';
import { formatDate, sortBySearchPrefix, todayIsoDate } from '@/utils';

export const CircularsPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canPublish = hasPermission('CIRCULAR_PUBLISH');

  const canModifyCircular = (c: CircularItem) =>
    canPublish && (user?.role !== 'TEACHER' || c.publishedBy?.id === user.id);

  const [items, setItems] = useState<CircularItem[]>([]);
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounce(search, 300);
  const [filterDate, setFilterDate] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingCircular, setEditingCircular] = useState<CircularItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [circularDate, setCircularDate] = useState(todayIsoDate());
  const [file, setFile] = useState<FileMeta | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [previewCircular, setPreviewCircular] = useState<CircularItem | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const previewUrlRef = useRef<string | null>(null);
  const openRequestIdRef = useRef(0);

  const loadCirculars = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await communicationService.listCirculars({
        search: debouncedSearch || undefined,
        fromDate: filterDate || undefined,
        toDate: filterDate || undefined,
      });
      setItems(sortBySearchPrefix(res.items, debouncedSearch, (c) => [c.title, c.description]));
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, filterDate]);

  useEffect(() => {
    void loadCirculars();
  }, [loadCirculars]);

  useEffect(() => {
    return () => {
      if (previewUrlRef.current) {
        URL.revokeObjectURL(previewUrlRef.current);
      }
    };
  }, []);

  const isImageCircular = (fileMeta?: FileMeta | null) =>
    Boolean(
      fileMeta &&
        (fileMeta.mimeType?.toLowerCase().startsWith('image/') ||
          /\.(png|jpe?g|gif|webp)$/i.test(fileMeta.originalName)),
    );

  const handleOpenCircular = async (c: CircularItem) => {
    const reqId = ++openRequestIdRef.current;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewCircular(c);
    setPreviewUrl(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const url = await filesService.getDownloadBlobUrl(c.file.id);
      if (openRequestIdRef.current !== reqId) {
        URL.revokeObjectURL(url);
        return;
      }
      previewUrlRef.current = url;
      setPreviewUrl(url);
    } catch (err) {
      if (openRequestIdRef.current !== reqId) return;
      setPreviewError(getApiErrorMessage(err));
    } finally {
      if (openRequestIdRef.current === reqId) {
        setPreviewLoading(false);
      }
    }
  };

  const closePreviewModal = () => {
    openRequestIdRef.current += 1;
    if (previewUrlRef.current) {
      URL.revokeObjectURL(previewUrlRef.current);
      previewUrlRef.current = null;
    }
    setPreviewCircular(null);
    setPreviewUrl(null);
    setPreviewError(null);
    setPreviewLoading(false);
  };

  const openCreateModal = () => {
    if (submittingRef.current) return;
    setEditingCircular(null);
    setTitle('');
    setDescription('');
    setCircularDate(todayIsoDate());
    setFile(null);
    setModalOpen(true);
  };

  const openEditModal = (c: CircularItem) => {
    if (submittingRef.current || c.id.startsWith('temp-')) return;
    setEditingCircular(c);
    setTitle(c.title);
    setDescription(c.description ?? '');
    setCircularDate(c.circularDate.slice(0, 10));
    setFile(c.file);
    setModalOpen(true);
  };

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;
    if (!file) {
      showToast('error', 'Please upload a PDF or image circular.');
      return;
    }

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      showToast('error', 'Please enter a circular title.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    const prevItems = items;
    const targetEditing = editingCircular;
    const draftDescription = description.trim();
    const draftDate = circularDate;
    const draftFile = file;

    setModalOpen(false);
    setEditingCircular(null);
    setTitle('');
    setDescription('');
    setFile(null);

    if (targetEditing) {
      const optimisticUpdated: CircularItem = {
        ...targetEditing,
        title: trimmedTitle,
        description: draftDescription || null,
        circularDate: draftDate,
        file: draftFile,
      };
      setItems((prev) => prev.map((c) => (c.id === targetEditing.id ? optimisticUpdated : c)));

      try {
        const updated = await communicationService.updateCircular(targetEditing.id, {
          title: trimmedTitle,
          description: draftDescription || '',
          circularDate: draftDate,
          fileId: draftFile.id,
        });
        setItems((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
        showToast('success', 'Circular updated.');
      } catch (err) {
        setItems(prevItems);
        setEditingCircular(targetEditing);
        setTitle(trimmedTitle);
        setDescription(draftDescription);
        setCircularDate(draftDate);
        setFile(draftFile);
        setModalOpen(true);
        showToast('error', getApiErrorMessage(err));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticCreated: CircularItem = {
      id: tempId,
      title: trimmedTitle,
      description: draftDescription || null,
      circularDate: draftDate,
      targetScope: 'ENTIRE_SCHOOL',
      sectionId: null,
      file: draftFile,
      publishedBy: user ? { id: user.id, fullName: user.fullName } : undefined,
    };

    setItems((prev) =>
      [optimisticCreated, ...prev].sort((a, b) =>
        b.circularDate.slice(0, 10).localeCompare(a.circularDate.slice(0, 10)),
      ),
    );

    try {
      const created = await communicationService.createCircular({
        title: trimmedTitle,
        description: draftDescription || undefined,
        circularDate: draftDate,
        fileId: draftFile.id,
      });
      setItems((prev) =>
        prev.map((c) => (c.id === tempId ? created : c)),
      );
      showToast('success', 'Circular published.');
    } catch (err) {
      setItems(prevItems);
      setEditingCircular(null);
      setTitle(trimmedTitle);
      setDescription(draftDescription);
      setCircularDate(draftDate);
      setFile(draftFile);
      setModalOpen(true);
      showToast('error', getApiErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDelete = async (c: CircularItem) => {
    if (c.id.startsWith('temp-') || deletingIdsRef.current.has(c.id)) return;
    if (!window.confirm(`Delete circular "${c.title}"?`)) return;
    deletingIdsRef.current.add(c.id);
    setDeletingId(c.id);
    const prevItems = items;
    setItems((prev) => prev.filter((item) => item.id !== c.id));
    try {
      await communicationService.deleteCircular(c.id);
      showToast('success', 'Circular deleted.');
    } catch (err) {
      setItems(prevItems);
      showToast('error', getApiErrorMessage(err));
    } finally {
      deletingIdsRef.current.delete(c.id);
      setDeletingId((curr) => (curr === c.id ? null : curr));
    }
  };

  return (
    <div>
      <PageHeader
        title="Official Circulars"
        subtitle="Official PDF and image circulars with search and date filters"
        actions={
          canPublish && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Upload Circular
            </Button>
          )
        }
      />

      <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ flex: '1 1 220px', position: 'relative' }}>
          <Search size={16} style={{ position: 'absolute', left: 12, top: 12, color: 'var(--text-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 36 }}
            placeholder="Search circulars..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <input
          type="date"
          aria-label="Filter by date"
          className="input"
          style={{ width: 'auto' }}
          value={filterDate}
          onChange={(e) => setFilterDate(e.target.value)}
        />
      </div>

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadCirculars} />
      ) : items.length === 0 ? (
        <EmptyState title="No circulars found" />
      ) : (
        <div className="grid-2">
          {items.map((c) => (
            <div key={c.id} className="card" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <FileText size={18} color="var(--brand-primary)" />
                  <strong>{c.title}</strong>
                </div>
                {c.description && <p style={{ margin: '6px 0', fontSize: '0.86rem', color: 'var(--text-secondary)' }}>{c.description}</p>}
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                  {formatDate(c.circularDate)} • {c.file.originalName}
                </div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                <Button
                  variant="primary"
                  size="sm"
                  onClick={() => void handleOpenCircular(c)}
                >
                  <Eye size={14} /> Open
                </Button>
                {canModifyCircular(c) && (
                  <>
                    <Button
                      size="sm"
                      variant="outline"
                      title="Edit Circular"
                      aria-label={`Edit ${c.title}`}
                      disabled={c.id.startsWith('temp-') || deletingId === c.id}
                      onClick={() => openEditModal(c)}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      title="Delete Circular"
                      aria-label={`Delete ${c.title}`}
                      disabled={c.id.startsWith('temp-') || deletingId === c.id}
                      onClick={() => handleDelete(c)}
                    >
                      <Trash2 size={14} color="#dc2626" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        title={editingCircular ? 'Edit Official Circular' : 'Upload Official Circular'}
        onClose={() => {
          setModalOpen(false);
          setEditingCircular(null);
        }}
      >
        <form onSubmit={handlePublish}>
          <FormField label="Circular Title" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </FormField>
          <FormField label="Date" required>
            <input className="input" type="date" value={circularDate} onChange={(e) => setCircularDate(e.target.value)} required />
          </FormField>
          <FormField label="Summary / Note">
            <textarea className="textarea" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <FormField label="Circular PDF / Image" required>
            <FileUploader category="CIRCULAR" onUploaded={setFile} />
            {file && <div style={{ fontSize: '0.82rem', marginTop: 6 }}>Attached: {file.originalName}</div>}
          </FormField>
          <Button type="submit" variant="accent" disabled={submitting}>
            {submitting
              ? editingCircular
                ? 'Saving...'
                : 'Publishing...'
              : editingCircular
                ? 'Save Changes'
                : 'Publish Circular'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(previewCircular)}
        title={previewCircular?.title ?? 'Official Circular'}
        onClose={closePreviewModal}
        maxWidth={860}
      >
        {previewCircular && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
              <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                {formatDate(previewCircular.circularDate)} • {previewCircular.file.originalName}
              </div>
              {previewUrl && (
                <a
                  href={previewUrl}
                  download={previewCircular.file.originalName}
                  style={{ textDecoration: 'none' }}
                >
                  <Button size="sm" variant="outline" type="button">
                    <Download size={14} /> Download
                  </Button>
                </a>
              )}
            </div>
            {previewCircular.description && (
              <p style={{ margin: 0, fontSize: '0.9rem', color: 'var(--text-primary)', whiteSpace: 'pre-wrap' }}>
                {previewCircular.description}
              </p>
            )}
            {previewLoading ? (
              <LoadingState message="Opening circular..." />
            ) : previewError ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <ErrorState message={previewError} onRetry={() => void handleOpenCircular(previewCircular)} />
                {canModifyCircular(previewCircular) && (
                  <div>
                    <Button
                      size="sm"
                      variant="accent"
                      onClick={() => {
                        const target = previewCircular;
                        closePreviewModal();
                        openEditModal(target);
                      }}
                    >
                      <Pencil size={14} /> Edit &amp; Re-upload File
                    </Button>
                  </div>
                )}
              </div>
            ) : previewUrl ? (
              isImageCircular(previewCircular.file) ? (
                <div
                  style={{
                    textAlign: 'center',
                    background: '#0f172a',
                    borderRadius: 10,
                    padding: 12,
                    maxHeight: '70vh',
                    overflow: 'auto',
                  }}
                >
                  <img
                    src={previewUrl}
                    alt={previewCircular.title}
                    style={{ maxWidth: '100%', maxHeight: '64vh', objectFit: 'contain', borderRadius: 6 }}
                  />
                </div>
              ) : (
                <iframe
                  src={previewUrl}
                  title={previewCircular.title}
                  style={{
                    width: '100%',
                    height: '70vh',
                    border: '1px solid var(--border-color)',
                    borderRadius: 8,
                    background: '#fff',
                  }}
                />
              )
            ) : null}
          </div>
        )}
      </Modal>
    </div>
  );
};
