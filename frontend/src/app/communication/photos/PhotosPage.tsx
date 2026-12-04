import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Image, Pencil, Plus, Trash2 } from 'lucide-react';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FileUploader } from '@/components/forms/FileUploader';
import { FormField } from '@/components/forms/FormField';
import { ImagePreviewModal } from '@/components/modals/ImagePreviewModal';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { communicationService } from '@/services/communication.service';
import { filesService } from '@/services/files.service';
import { studentsService } from '@/services/students.service';
import { ClassSection, FileMeta, PhotoAlbumItem } from '@/types';
import { formatDate, todayIsoDate } from '@/utils';

export const PhotosPage: React.FC = () => {
  const { user } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canUpload = hasPermission('PHOTO_UPLOAD');

  const canModifyAlbum = (album: PhotoAlbumItem) =>
    canUpload && (user?.role !== 'TEACHER' || album.createdBy?.id === user.id);

  const [albums, setAlbums] = useState<PhotoAlbumItem[]>([]);
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [failedIds, setFailedIds] = useState<Record<string, boolean>>({});
  const [previewItem, setPreviewItem] = useState<{ url: string; caption?: string | null } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingAlbum, setEditingAlbum] = useState<PhotoAlbumItem | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [eventDate, setEventDate] = useState(todayIsoDate());
  const [sectionId, setSectionId] = useState('');
  const [uploadedPhotos, setUploadedPhotos] = useState<FileMeta[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const submittingRef = useRef(false);
  const deletingIdsRef = useRef<Set<string>>(new Set());
  const resolvedUrlsRef = useRef<Record<string, string>>({});
  const inFlightUrlIdsRef = useRef<Set<string>>(new Set());
  const failedUrlIdsRef = useRef<Set<string>>(new Set());
  const isMountedRef = useRef(true);
  const mountGenerationRef = useRef(0);

  const resolvePhotoUrls = useCallback(async (fileIds: string[], force = false) => {
    const activeGen = mountGenerationRef.current;
    const uniqueIds = Array.from(new Set(fileIds)).filter(Boolean);
    if (uniqueIds.length === 0) return;

    if (!force) {
      const immediateHits: Record<string, string> = {};
      for (const id of uniqueIds) {
        if (!resolvedUrlsRef.current[id]) {
          const cached = filesService.getCachedBlobUrl(id);
          if (cached) immediateHits[id] = cached;
        }
      }
      if (Object.keys(immediateHits).length > 0 && isMountedRef.current && mountGenerationRef.current === activeGen) {
        resolvedUrlsRef.current = { ...resolvedUrlsRef.current, ...immediateHits };
        setResolvedUrls((prev) => ({ ...prev, ...immediateHits }));
      }
    }

    const missing = uniqueIds.filter((id) => {
      if (inFlightUrlIdsRef.current.has(id)) return false;
      return force || !resolvedUrlsRef.current[id];
    });
    if (missing.length === 0) return;

    missing.forEach((id) => inFlightUrlIdsRef.current.add(id));

    try {
      const entries = await Promise.all(
        missing.map(async (id) => {
          try {
            return [id, await filesService.getDownloadBlobUrl(id, force)] as const;
          } catch {
            return [id, ''] as const;
          }
        }),
      );

      if (!isMountedRef.current || mountGenerationRef.current !== activeGen) {
        return;
      }

      const nextEntries = Object.fromEntries(entries.filter(([, url]) => Boolean(url)));
      const nextFailedIds = entries.filter(([, url]) => !url).map(([id]) => id);

      if (Object.keys(nextEntries).length > 0) {
        resolvedUrlsRef.current = { ...resolvedUrlsRef.current, ...nextEntries };
        setResolvedUrls((prev) => ({ ...prev, ...nextEntries }));
        setFailedIds((prev) => {
          const next = { ...prev };
          Object.keys(nextEntries).forEach((id) => {
            delete next[id];
          });
          return next;
        });
      }

      if (nextFailedIds.length > 0) {
        setFailedIds((prev) => {
          const next = { ...prev };
          nextFailedIds.forEach((id) => {
            next[id] = true;
          });
          return next;
        });
      }
    } finally {
      if (mountGenerationRef.current === activeGen) {
        missing.forEach((id) => inFlightUrlIdsRef.current.delete(id));
      }
    }
  }, []);

  const loadAlbums = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const albumsPromise = communicationService.listPhotoAlbums().then((data) => {
        if (isMountedRef.current) {
          setAlbums(data);
          setLoading(false);
          const fileIds = data.flatMap((a) => a.photos.map((p) => p.file.id));
          void resolvePhotoUrls(fileIds);
        }
        return data;
      });

      const [secRes] = await Promise.all([
        studentsService.listSections().catch(() => []),
        albumsPromise,
      ]);
      if (isMountedRef.current) {
        setSections(secRes);
      }
    } catch (err) {
      if (!isMountedRef.current) return;
      setError(getApiErrorMessage(err));
      setLoading(false);
    }
  }, [resolvePhotoUrls]);

  useEffect(() => {
    isMountedRef.current = true;
    mountGenerationRef.current += 1;
    void loadAlbums();
    return () => {
      isMountedRef.current = false;
      mountGenerationRef.current += 1;
      resolvedUrlsRef.current = {};
      inFlightUrlIdsRef.current.clear();
      failedUrlIdsRef.current.clear();
    };
  }, [loadAlbums]);

  const openCreateModal = () => {
    if (submittingRef.current) return;
    setEditingAlbum(null);
    setTitle('');
    setDescription('');
    setEventDate(todayIsoDate());
    setSectionId('');
    setUploadedPhotos([]);
    setModalOpen(true);
  };

  const openEditModal = (album: PhotoAlbumItem) => {
    if (submittingRef.current || album.id.startsWith('temp-')) return;
    setEditingAlbum(album);
    setTitle(album.title);
    setDescription(album.description ?? '');
    setEventDate(album.eventDate.slice(0, 10));
    setSectionId(album.section?.id ?? album.sectionId ?? '');
    setUploadedPhotos(album.photos.map((p) => p.file));
    setModalOpen(true);
  };

  const handleSaveAlbum = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submittingRef.current) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      showToast('error', 'Please enter an album title.');
      return;
    }

    submittingRef.current = true;
    setSubmitting(true);

    const prevAlbums = albums;
    const targetEditing = editingAlbum;
    const draftDescription = description.trim();
    const draftEventDate = eventDate;
    const draftSectionId = sectionId;
    const draftPhotos = uploadedPhotos;
    const matchedSection = draftSectionId ? sections.find((s) => s.id === draftSectionId) ?? null : null;

    setModalOpen(false);
    setEditingAlbum(null);
    setTitle('');
    setDescription('');
    setUploadedPhotos([]);

    void resolvePhotoUrls(draftPhotos.map((f) => f.id));

    if (targetEditing) {
      const optimisticUpdated: PhotoAlbumItem = {
        ...targetEditing,
        title: trimmedTitle,
        description: draftDescription || null,
        eventDate: draftEventDate,
        sectionId: draftSectionId || null,
        section: matchedSection ? { id: matchedSection.id, name: matchedSection.name, schoolClass: matchedSection.schoolClass } : null,
        photos: draftPhotos.map((f, idx) => ({ id: `${targetEditing.id}-p-${idx}`, caption: null, file: f })),
      };
      setAlbums((prev) =>
        prev
          .map((a) => (a.id === targetEditing.id ? optimisticUpdated : a))
          .sort((a, b) => b.eventDate.slice(0, 10).localeCompare(a.eventDate.slice(0, 10))),
      );

      try {
        const updated = await communicationService.updatePhotoAlbum(targetEditing.id, {
          title: trimmedTitle,
          description: draftDescription || '',
          eventDate: draftEventDate,
          sectionId: draftSectionId || null,
          photos: draftPhotos.map((f) => ({ fileId: f.id })),
        });
        setAlbums((prev) =>
          prev
            .map((a) => (a.id === updated.id ? updated : a))
            .sort((a, b) => b.eventDate.slice(0, 10).localeCompare(a.eventDate.slice(0, 10))),
        );
        showToast('success', 'Photo album updated.');
      } catch (err) {
        setAlbums(prevAlbums);
        setEditingAlbum(targetEditing);
        setTitle(trimmedTitle);
        setDescription(draftDescription);
        setEventDate(draftEventDate);
        setSectionId(draftSectionId);
        setUploadedPhotos(draftPhotos);
        setModalOpen(true);
        showToast('error', getApiErrorMessage(err));
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    const optimisticCreated: PhotoAlbumItem = {
      id: tempId,
      title: trimmedTitle,
      description: draftDescription || null,
      eventDate: draftEventDate,
      sectionId: draftSectionId || null,
      section: matchedSection ? { id: matchedSection.id, name: matchedSection.name, schoolClass: matchedSection.schoolClass } : null,
      createdBy: user ? { id: user.id, fullName: user.fullName } : undefined,
      photos: draftPhotos.map((f, idx) => ({ id: `${tempId}-p-${idx}`, caption: null, file: f })),
    };

    setAlbums((prev) =>
      [optimisticCreated, ...prev].sort((a, b) =>
        b.eventDate.slice(0, 10).localeCompare(a.eventDate.slice(0, 10)),
      ),
    );

    try {
      const created = await communicationService.createPhotoAlbum({
        title: trimmedTitle,
        description: draftDescription || undefined,
        eventDate: draftEventDate,
        sectionId: draftSectionId || undefined,
        photos: draftPhotos.map((f) => ({ fileId: f.id })),
      });
      setAlbums((prev) =>
        prev
          .map((a) => (a.id === tempId ? created : a))
          .sort((a, b) => b.eventDate.slice(0, 10).localeCompare(a.eventDate.slice(0, 10))),
      );
      showToast('success', 'Photo album published.');
    } catch (err) {
      setAlbums(prevAlbums);
      setEditingAlbum(null);
      setTitle(trimmedTitle);
      setDescription(draftDescription);
      setEventDate(draftEventDate);
      setSectionId(draftSectionId);
      setUploadedPhotos(draftPhotos);
      setModalOpen(true);
      showToast('error', getApiErrorMessage(err));
    } finally {
      submittingRef.current = false;
      setSubmitting(false);
    }
  };

  const handleDeleteAlbum = async (album: PhotoAlbumItem) => {
    if (album.id.startsWith('temp-') || deletingIdsRef.current.has(album.id)) return;
    if (!window.confirm(`Delete photo album "${album.title}"?`)) return;
    deletingIdsRef.current.add(album.id);
    setDeletingId(album.id);
    const prevAlbums = albums;
    setAlbums((prev) => prev.filter((a) => a.id !== album.id));
    try {
      await communicationService.deletePhotoAlbum(album.id);
      showToast('success', 'Photo album deleted.');
    } catch (err) {
      setAlbums(prevAlbums);
      showToast('error', getApiErrorMessage(err));
    } finally {
      deletingIdsRef.current.delete(album.id);
      setDeletingId((curr) => (curr === album.id ? null : curr));
    }
  };

  return (
    <div>
      <PageHeader
        title="School & Class Photo Gallery"
        subtitle="Event albums, annual days, and classroom activity photos with zoom preview"
        actions={
          canUpload && (
            <Button variant="accent" onClick={openCreateModal}>
              <Plus size={16} /> Create Photo Album
            </Button>
          )
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAlbums} />
      ) : albums.length === 0 ? (
        <EmptyState title="No photo albums yet" description="School event and classroom photo albums will appear here." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {albums.map((album) => (
            <div key={album.id} className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
                <div>
                  <h3 style={{ margin: 0, color: 'var(--brand-primary)', display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Image size={18} /> {album.title}
                  </h3>
                  <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {formatDate(album.eventDate)} {album.section ? `• ${album.section.schoolClass?.name} ${album.section.name}` : '• School-wide'}
                  </div>
                </div>
                {canModifyAlbum(album) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Button
                      size="sm"
                      variant="outline"
                      title="Edit Album"
                      aria-label={`Edit ${album.title}`}
                      disabled={album.id.startsWith('temp-') || deletingId === album.id}
                      onClick={() => openEditModal(album)}
                    >
                      <Pencil size={14} />
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      title="Delete Album"
                      aria-label={`Delete ${album.title}`}
                      disabled={album.id.startsWith('temp-') || deletingId === album.id}
                      onClick={() => handleDeleteAlbum(album)}
                    >
                      <Trash2 size={14} color="#dc2626" />
                    </Button>
                  </div>
                )}
              </div>
              {album.description && <p style={{ margin: '0 0 12px', fontSize: '0.9rem' }}>{album.description}</p>}

              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(160px, 1fr))', gap: 12 }}>
                {album.photos.map((photo) => {
                  const url = resolvedUrls[photo.file.id];
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      onClick={() => url && setPreviewItem({ url, caption: photo.caption || album.title })}
                      style={{
                        border: '1px solid var(--border-color)',
                        borderRadius: 10,
                        padding: 0,
                        overflow: 'hidden',
                        cursor: 'pointer',
                        background: 'var(--bg-muted)',
                        height: 130,
                      }}
                    >
                      {url ? (
                        <img
                          src={url}
                          alt={photo.caption || album.title}
                          style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                          onError={() => {
                            if (failedUrlIdsRef.current.has(photo.file.id)) return;
                            failedUrlIdsRef.current.add(photo.file.id);
                            delete resolvedUrlsRef.current[photo.file.id];
                            setResolvedUrls((prev) => {
                              const next = { ...prev };
                              delete next[photo.file.id];
                              return next;
                            });
                            void resolvePhotoUrls([photo.file.id], true);
                          }}
                        />
                      ) : failedIds[photo.file.id] ? (
                        <div style={{ padding: 12, fontSize: '0.78rem', color: 'var(--text-muted)' }}>Preview unavailable</div>
                      ) : (
                        <div style={{ padding: 12, fontSize: '0.78rem', color: 'var(--text-muted)' }}>Loading image...</div>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <ImagePreviewModal
        open={Boolean(previewItem)}
        imageUrl={previewItem?.url ?? null}
        caption={previewItem?.caption}
        onClose={() => setPreviewItem(null)}
      />

      <Modal
        open={modalOpen}
        title={editingAlbum ? 'Edit Photo Album' : 'Create Photo Album'}
        onClose={() => {
          setModalOpen(false);
          setEditingAlbum(null);
        }}
      >
        <form onSubmit={handleSaveAlbum}>
          <FormField label="Album Title" required>
            <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </FormField>
          <div className="grid-2">
            <FormField label="Event Date" required>
              <input className="input" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} required />
            </FormField>
            <FormField label="Class Scope (optional)">
              <select className="select" value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                <option value="">Entire School</option>
                {sections.map((sec) => (
                  <option key={sec.id} value={sec.id}>
                    {sec.schoolClass?.name} - {sec.name}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <FormField label="Description">
            <textarea className="textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
          </FormField>
          <FormField label="Upload Photos (auto-compressed)">
            <FileUploader
              category="PHOTO"
              accept="image/jpeg,image/png,image/webp"
              label="Add Photo"
              onUploaded={(file) => {
                setUploadedPhotos((prev) => [...prev, file]);
                void resolvePhotoUrls([file.id]);
              }}
            />
            {uploadedPhotos.length > 0 && (
              <div style={{ fontSize: '0.82rem', marginTop: 6 }}>{uploadedPhotos.length} photo(s) uploaded.</div>
            )}
          </FormField>
          <Button type="submit" variant="accent" disabled={submitting}>
            {submitting
              ? editingAlbum
                ? 'Saving...'
                : 'Publishing...'
              : editingAlbum
                ? 'Save Changes'
                : 'Publish Album'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
