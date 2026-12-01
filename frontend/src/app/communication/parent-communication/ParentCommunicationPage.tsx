import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock, MessageSquare, Pencil, Send, Trash2, X } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { PageHeader } from '@/components/navigation/PageHeader';
import { useAuth, useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { communicationService } from '@/services/communication.service';
import { DirectMessageItem, MessageThreadItem } from '@/types';
import { formatDateTime } from '@/utils';

export const ParentCommunicationPage: React.FC = () => {
  const { user, school, activeStudent } = useAuth();
  const { showToast } = useNotifications();

  const [threads, setThreads] = useState<MessageThreadItem[]>([]);
  const [contacts, setContacts] = useState<
    Array<{
      userId: string;
      fullName: string;
      designation?: string;
      subjects?: string[];
      studentId?: string;
      studentName?: string;
      className?: string;
    }>
  >([]);
  const [activeThreadId, setActiveThreadId] = useState<string>('');
  const [messages, setMessages] = useState<DirectMessageItem[]>([]);
  const [draft, setDraft] = useState('');
  const [editingMessage, setEditingMessage] = useState<DirectMessageItem | null>(null);
  const [selectedContactKey, setSelectedContactKey] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const skipNextLoadThreadIdRef = useRef<string | null>(null);
  const deletingIdsRef = useRef<Set<string>>(new Set());

  const syncThreadPreview = useCallback(
    (threadId: string, latest: { body: string; createdAt: string; senderUserId: string } | null, moveToTop = false) => {
      setThreads((prev) => {
        const updated = prev.map((t) =>
          t.id === threadId
            ? {
                ...t,
                lastMessage: latest,
                ...(latest ? { lastMessageAt: latest.createdAt } : {}),
              }
            : t,
        );
        if (!moveToTop) return updated;
        return [...updated].sort((a, b) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
      });
    },
    [],
  );

  const loadThreads = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSelectedContactKey('');
    setEditingMessage(null);
    setDraft('');
    try {
      const [threadList, contactList] = await Promise.all([
        communicationService.listThreads(activeStudent?.id),
        communicationService.getMessageContacts(activeStudent?.id),
      ]);
      setThreads(threadList);
      setContacts(contactList);
      setActiveThreadId(threadList[0]?.id ?? '');
      if (!threadList[0]) {
        setMessages([]);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeStudent?.id]);

  useEffect(() => {
    void loadThreads();
  }, [loadThreads]);

  const loadMessages = useCallback(
    async (threadId: string) => {
      if (!threadId) return;
      try {
        const res = await communicationService.getThreadMessages(threadId);
        setMessages(res.messages);
        setThreads((prev) => prev.map((t) => (t.id === threadId ? { ...t, unreadCount: 0 } : t)));
        void communicationService.markThreadRead(threadId).catch(() => {});
      } catch (err) {
        showToast('error', getApiErrorMessage(err));
      }
    },
    [showToast],
  );

  useEffect(() => {
    if (!activeThreadId) return;
    if (skipNextLoadThreadIdRef.current === activeThreadId) {
      skipNextLoadThreadIdRef.current = null;
      return;
    }
    void loadMessages(activeThreadId);
  }, [activeThreadId, loadMessages]);

  const handleSendInThread = async (e: React.FormEvent) => {
    e.preventDefault();
    if (sendingRef.current || submitting) return;
    const text = draft.trim();
    if (!text || !user) return;

    sendingRef.current = true;
    setSubmitting(true);

    if (editingMessage) {
      const targetMsg = editingMessage;
      const prevMessages = messages;
      const prevThreads = threads;
      const optimisticEdited: DirectMessageItem = { ...targetMsg, body: text };

      setEditingMessage(null);
      setDraft('');
      const nextMsgs = prevMessages.map((m) => (m.id === targetMsg.id ? optimisticEdited : m));
      setMessages(nextMsgs);
      const lastMsg = nextMsgs[nextMsgs.length - 1];
      if (activeThreadId && lastMsg?.id === targetMsg.id) {
        syncThreadPreview(activeThreadId, { body: text, createdAt: targetMsg.createdAt, senderUserId: targetMsg.senderUserId });
      }

      try {
        const updated = await communicationService.updateMessage(targetMsg.id, { body: text });
        setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
        if (activeThreadId && lastMsg?.id === targetMsg.id) {
          syncThreadPreview(activeThreadId, { body: updated.body, createdAt: updated.createdAt, senderUserId: updated.senderUserId });
        }
        showToast('success', 'Message updated.');
      } catch (err) {
        setMessages(prevMessages);
        setThreads(prevThreads);
        setEditingMessage(targetMsg);
        setDraft(text);
        showToast('error', getApiErrorMessage(err));
      } finally {
        sendingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (activeThreadId) {
      const targetThreadId = activeThreadId;
      const prevMessages = messages;
      const prevThreads = threads;
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: DirectMessageItem = {
        id: tempId,
        threadId: targetThreadId,
        senderUserId: user.id,
        receiverUserId: '',
        body: text,
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      setDraft('');
      setMessages((prev) => [...prev, optimisticMsg]);
      syncThreadPreview(
        targetThreadId,
        { body: text, createdAt: optimisticMsg.createdAt, senderUserId: user.id },
        true,
      );

      try {
        const saved = await communicationService.sendMessage({ threadId: targetThreadId, body: text });
        setMessages((prev) => prev.map((m) => (m.id === tempId ? saved : m)));
        syncThreadPreview(
          targetThreadId,
          { body: saved.body, createdAt: saved.createdAt, senderUserId: saved.senderUserId },
          true,
        );
      } catch (err) {
        setMessages(prevMessages);
        setThreads(prevThreads);
        setDraft(text);
        showToast('error', getApiErrorMessage(err));
      } finally {
        sendingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    if (selectedContactKey) {
      const contact = contacts.find((c) => `${c.userId}_${c.studentId ?? ''}` === selectedContactKey);
      if (!contact) {
        sendingRef.current = false;
        setSubmitting(false);
        return;
      }

      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      const optimisticMsg: DirectMessageItem = {
        id: tempId,
        threadId: '',
        senderUserId: user.id,
        receiverUserId: contact.userId,
        body: text,
        isRead: false,
        createdAt: new Date().toISOString(),
      };

      setDraft('');
      setMessages([optimisticMsg]);

      try {
        const saved = await communicationService.sendMessage({
          studentId: contact.studentId ?? activeStudent?.id,
          receiverUserId: contact.userId,
          body: text,
        });
        setMessages([saved]);
        skipNextLoadThreadIdRef.current = saved.threadId;
        setActiveThreadId(saved.threadId);
        setSelectedContactKey('');
        communicationService
          .listThreads(activeStudent?.id)
          .then(setThreads)
          .catch(() => {});
      } catch (err) {
        setMessages([]);
        setDraft(text);
        showToast('error', getApiErrorMessage(err));
      } finally {
        sendingRef.current = false;
        setSubmitting(false);
      }
      return;
    }

    sendingRef.current = false;
    setSubmitting(false);
  };

  const handleDeleteMessage = async (m: DirectMessageItem) => {
    if (deletingIdsRef.current.has(m.id) || m.id.startsWith('temp-')) return;
    if (!window.confirm('Delete this sent message?')) return;

    deletingIdsRef.current.add(m.id);
    const prevMessages = messages;
    const prevThreads = threads;
    const nextMessages = prevMessages.filter((item) => item.id !== m.id);
    const nextLast = nextMessages[nextMessages.length - 1] ?? null;

    if (editingMessage?.id === m.id) {
      setEditingMessage(null);
      setDraft('');
    }
    setMessages(nextMessages);
    if (activeThreadId) {
      syncThreadPreview(
        activeThreadId,
        nextLast ? { body: nextLast.body, createdAt: nextLast.createdAt, senderUserId: nextLast.senderUserId } : null,
      );
    }

    try {
      await communicationService.deleteMessage(m.id);
      showToast('success', 'Message deleted.');
    } catch (err) {
      setMessages(prevMessages);
      setThreads(prevThreads);
      showToast('error', getApiErrorMessage(err));
    } finally {
      deletingIdsRef.current.delete(m.id);
    }
  };

  const isParentBlockedByBroadcast = user?.role === 'PARENT' && school?.messagingBroadcastOnly;

  return (
    <div>
      <PageHeader
        title="Parent-Teacher Direct Messaging"
        subtitle="Privacy-protected teacher-parent threads (teacher mobile numbers remain private)"
      />

      {school && (school.messagingBroadcastOnly || school.messagingStartHour !== null) && (
        <div
          className="card"
          style={{
            marginBottom: 16,
            background: 'var(--brand-primary-soft)',
            color: 'var(--brand-primary)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            fontSize: '0.88rem',
          }}
        >
          <Lock size={16} />
          <span>
            {school.messagingBroadcastOnly
              ? 'One-way broadcast mode is active: parents can read teacher messages.'
              : `School messaging hours: ${school.messagingStartHour ?? 0}:00 – ${school.messagingEndHour ?? 23}:00.`}
          </span>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadThreads} />
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(260px, 340px) 1fr', gap: 16 }}>
          <div className="card" style={{ padding: 14 }}>
            <div style={{ marginBottom: 12 }}>
              <label style={{ display: 'block', fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 6 }}>
                Start New Conversation
              </label>
              <select
                className="select"
                value={selectedContactKey}
                onChange={(e) => {
                  setSelectedContactKey(e.target.value);
                  setActiveThreadId('');
                  setEditingMessage(null);
                  setDraft('');
                  setMessages([]);
                }}
              >
                <option value="">Select teacher / parent...</option>
                {contacts.map((c) => (
                  <option key={`${c.userId}_${c.studentId ?? ''}`} value={`${c.userId}_${c.studentId ?? ''}`}>
                    {c.fullName} {c.studentName ? `(${c.studentName})` : c.subjects?.length ? `(${c.subjects.join(', ')})` : ''}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--text-muted)', marginBottom: 8 }}>
              Conversation Threads
            </div>
            {threads.length === 0 ? (
              <div style={{ fontSize: '0.85rem', color: 'var(--text-muted)' }}>No conversations yet.</div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {threads.map((t) => {
                  const counterpart = user?.role === 'PARENT' ? t.teacherUser.fullName : t.parentUser.fullName;
                  const active = t.id === activeThreadId;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setSelectedContactKey('');
                        setEditingMessage(null);
                        setDraft('');
                        setActiveThreadId(t.id);
                      }}
                      style={{
                        textAlign: 'left',
                        padding: '10px 12px',
                        borderRadius: 8,
                        border: '1px solid var(--border-color)',
                        background: active ? 'var(--brand-primary-soft)' : 'var(--bg-surface)',
                        cursor: 'pointer',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <strong style={{ fontSize: '0.9rem', color: 'var(--brand-primary)' }}>{counterpart}</strong>
                        {t.unreadCount > 0 && <Badge variant="accent">{t.unreadCount}</Badge>}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>
                        Student: {t.student.fullName}
                      </div>
                      {t.lastMessage && (
                        <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          {t.lastMessage.body}
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="card" style={{ display: 'flex', flexDirection: 'column', minHeight: 420 }}>
            {!activeThreadId && !selectedContactKey ? (
              <EmptyState title="Select a conversation" description="Choose an existing thread or select a teacher/parent to begin." />
            ) : (
              <>
                <div style={{ flex: 1, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 10, paddingBottom: 12 }}>
                  {messages.length === 0 ? (
                    <div style={{ color: 'var(--text-muted)', textAlign: 'center', marginTop: 40 }}>
                      <MessageSquare size={26} />
                      <div>Send the first message below.</div>
                    </div>
                  ) : (
                    messages.map((m) => {
                      const isMine = m.senderUserId === user?.id;
                      const isPending = m.id.startsWith('temp-');
                      return (
                        <div
                          key={m.id}
                          style={{
                            alignSelf: isMine ? 'flex-end' : 'flex-start',
                            maxWidth: '75%',
                            padding: '10px 14px',
                            borderRadius: 12,
                            background: isMine ? 'var(--brand-primary)' : 'var(--bg-muted)',
                            color: isMine ? '#ffffff' : 'var(--text-primary)',
                            opacity: isPending ? 0.85 : 1,
                          }}
                        >
                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 10 }}>
                            <div style={{ fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>{m.body}</div>
                            {isMine && !isParentBlockedByBroadcast && !isPending && (
                              <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4, flexShrink: 0 }}>
                                <button
                                  type="button"
                                  title="Edit message"
                                  aria-label="Edit message"
                                  onClick={() => {
                                    setEditingMessage(m);
                                    setDraft(m.body);
                                  }}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#ffffff',
                                    opacity: 0.82,
                                    cursor: 'pointer',
                                    padding: 2,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Pencil size={13} />
                                </button>
                                <button
                                  type="button"
                                  title="Delete message"
                                  aria-label="Delete message"
                                  onClick={() => handleDeleteMessage(m)}
                                  style={{
                                    background: 'transparent',
                                    border: 'none',
                                    color: '#fca5a5',
                                    opacity: 0.9,
                                    cursor: 'pointer',
                                    padding: 2,
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                  }}
                                >
                                  <Trash2 size={13} />
                                </button>
                              </div>
                            )}
                          </div>
                          <div style={{ fontSize: '0.7rem', opacity: 0.78, marginTop: 4 }}>
                            {isPending ? 'Sending...' : formatDateTime(m.createdAt)} {isMine && m.isRead ? '• Read' : ''}
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>

                {editingMessage && (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '6px 10px',
                      marginBottom: 8,
                      borderRadius: 8,
                      background: 'var(--brand-primary-soft)',
                      color: 'var(--brand-primary)',
                      fontSize: '0.82rem',
                    }}
                  >
                    <span>Editing sent message</span>
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMessage(null);
                        setDraft('');
                      }}
                      aria-label="Cancel editing"
                      style={{
                        background: 'transparent',
                        border: 'none',
                        color: 'inherit',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontWeight: 600,
                      }}
                    >
                      <X size={14} /> Cancel
                    </button>
                  </div>
                )}

                <form
                  onSubmit={handleSendInThread}
                  style={{ display: 'flex', gap: 10, paddingTop: 12, borderTop: '1px solid var(--border-color)' }}
                >
                  <input
                    className="input"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={
                      isParentBlockedByBroadcast
                        ? 'Broadcast mode active (replies disabled)'
                        : editingMessage
                          ? 'Edit your message...'
                          : 'Type your message...'
                    }
                    disabled={Boolean(isParentBlockedByBroadcast)}
                  />
                  <Button type="submit" variant="accent" disabled={Boolean(isParentBlockedByBroadcast) || submitting || !draft.trim()}>
                    <Send size={15} /> {editingMessage ? 'Save' : 'Send'}
                  </Button>
                </form>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
