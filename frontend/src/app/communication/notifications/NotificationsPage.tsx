import React, { useCallback, useEffect, useState } from 'react';
import { Bell, CheckCheck, MessageSquarePlus, Reply, Send } from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { StatusPill } from '@/components/common/StatusPill';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { FormField } from '@/components/forms/FormField';
import { Modal } from '@/components/modals/Modal';
import { PageHeader } from '@/components/navigation/PageHeader';
import { Pagination } from '@/components/tables/Pagination';
import { useAuth, useNotifications } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { notificationsService, SentTeacherQueryItem } from '@/services/notifications.service';
import { NotificationItem, PriorityLevel } from '@/types';
import { formatDateTime } from '@/utils';

export const NotificationsPage: React.FC = () => {
  const { user } = useAuth();
  const { unreadCount, markRead, markAllRead, refreshUnreadCount, showToast } = useNotifications();
  const isTeacher = user?.role === 'TEACHER';
  const isAdminViewer =
    user?.role === 'PRINCIPAL' ||
    user?.role === 'SCHOOL_ADMIN' ||
    user?.role === 'VICE_PRINCIPAL' ||
    user?.role === 'SUPER_ADMIN';

  const [items, setItems] = useState<NotificationItem[]>([]);
  const [sentQueries, setSentQueries] = useState<SentTeacherQueryItem[]>([]);
  const [activeTab, setActiveTab] = useState<'INBOX' | 'SENT_QUERIES'>('INBOX');
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [queryModalOpen, setQueryModalOpen] = useState(false);
  const [querySubject, setQuerySubject] = useState('');
  const [queryMessage, setQueryMessage] = useState('');
  const [queryPriority, setQueryPriority] = useState<PriorityLevel>('NORMAL');
  const [queryTarget, setQueryTarget] = useState<'ADMIN' | 'VICE_PRINCIPAL' | 'ALL_ADMIN'>('ADMIN');
  const [sendingQuery, setSendingQuery] = useState(false);

  const [replyTarget, setReplyTarget] = useState<NotificationItem | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);

  const loadFeed = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if (isTeacher && activeTab === 'SENT_QUERIES') {
        const sent = await notificationsService.listSentTeacherQueries();
        setSentQueries(sent);
      } else {
        const res = await notificationsService.list({ unreadOnly: unreadOnly || undefined, page, limit: 20 });
        setItems(res.items);
        setTotalPages(res.meta.totalPages);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [activeTab, isTeacher, unreadOnly, page]);

  useEffect(() => {
    void loadFeed();
  }, [loadFeed]);

  const handleMarkOne = async (id: string) => {
    const target = items.find((n) => n.id === id);
    if (!target || target.isRead) return;

    setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
    try {
      await markRead(id);
    } catch (err) {
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: false } : n)));
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleMarkAll = async () => {
    const previousItems = items;
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
    try {
      await markAllRead();
      showToast('success', 'All notifications marked as read.');
    } catch (err) {
      setItems(previousItems);
      showToast('error', getApiErrorMessage(err));
    }
  };

  const handleSendQuery = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!querySubject.trim() || !queryMessage.trim()) return;
    setSendingQuery(true);
    try {
      const res = await notificationsService.sendTeacherQuery({
        subject: querySubject.trim(),
        message: queryMessage.trim(),
        priority: queryPriority,
        target: queryTarget,
      });
      setQueryModalOpen(false);
      setQuerySubject('');
      setQueryMessage('');
      setQueryPriority('NORMAL');
      showToast('success', `Query sent to ${res.recipients.map((r) => r.fullName).join(', ')}.`);
      setActiveTab('SENT_QUERIES');
      if (activeTab === 'SENT_QUERIES') {
        await loadFeed();
      }
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSendingQuery(false);
    }
  };

  const handleSendReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!replyTarget || !replyText.trim()) return;
    setSendingReply(true);
    try {
      const res = await notificationsService.replyToTeacherQuery(replyTarget.id, replyText.trim());
      const wasUnread = !replyTarget.isRead;
      setItems((prev) => prev.map((n) => (n.id === replyTarget.id ? { ...n, isRead: true } : n)));
      if (wasUnread) void refreshUnreadCount();
      setReplyTarget(null);
      setReplyText('');
      showToast('success', `Reply sent to ${res.repliedTo}.`);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSendingReply(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Notifications"
        subtitle={`Chronological alert history • ${unreadCount} unread`}
        actions={
          <>
            {isTeacher && (
              <Button variant="accent" onClick={() => setQueryModalOpen(true)}>
                <MessageSquarePlus size={16} /> Ask Admin / Send Query
              </Button>
            )}
            {activeTab === 'INBOX' && (
              <>
                <Button
                  variant={unreadOnly ? 'primary' : 'outline'}
                  onClick={() => {
                    setPage(1);
                    setUnreadOnly(!unreadOnly);
                  }}
                >
                  {unreadOnly ? 'Showing Unread Only' : 'Filter: Unread Only'}
                </Button>
                <Button variant="accent" onClick={handleMarkAll} disabled={unreadCount === 0}>
                  <CheckCheck size={16} /> Mark All Read
                </Button>
              </>
            )}
          </>
        }
      />

      {isTeacher && (
        <div style={{ display: 'flex', gap: 8, marginBottom: 14 }}>
          <Button
            size="sm"
            variant={activeTab === 'INBOX' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('INBOX')}
          >
            Inbox ({unreadCount} unread)
          </Button>
          <Button
            size="sm"
            variant={activeTab === 'SENT_QUERIES' ? 'primary' : 'outline'}
            onClick={() => setActiveTab('SENT_QUERIES')}
          >
            My Sent Queries to Admin
          </Button>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadFeed} />
      ) : isTeacher && activeTab === 'SENT_QUERIES' ? (
        sentQueries.length === 0 ? (
          <EmptyState
            title="No queries sent yet"
            description="Use 'Ask Admin / Send Query' to send a question or request directly to school administration."
          />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {sentQueries.map((q) => (
              <div key={q.id} className="card">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Send size={15} color="var(--brand-primary)" />
                      <strong>{q.title}</strong>
                      <StatusPill status={q.priority} />
                      <Badge variant={q.isRead ? 'success' : 'warning'}>
                        {q.isRead ? 'Read by Admin' : 'Sent / Unread'}
                      </Badge>
                    </div>
                    <p style={{ margin: '6px 0 4px', color: 'var(--text-secondary)', fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>
                      {q.body}
                    </p>
                    <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                      To: {q.recipients.map((r) => `${r.fullName} (${r.role})`).join(', ')} • {formatDateTime(q.createdAt)}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )
      ) : items.length === 0 ? (
        <EmptyState title="No notifications" description="You are completely caught up." />
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((n) => (
            <div
              key={n.id}
              className="card"
              style={{
                background: n.isRead ? 'var(--bg-surface)' : '#fffbeb',
                borderColor: n.isRead ? 'var(--border-color)' : 'var(--brand-accent)',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                gap: 12,
              }}
            >
              <div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <Bell size={16} color="var(--brand-primary)" />
                  <strong>{n.title}</strong>
                  <StatusPill status={n.priority} />
                  <Badge variant="primary">
                    {n.referenceType === 'TEACHER_QUERY'
                      ? 'TEACHER QUERY'
                      : n.referenceType === 'ADMIN_QUERY_REPLY'
                        ? 'ADMIN REPLY'
                        : n.category}
                  </Badge>
                </div>
                <p style={{ margin: '6px 0 4px', color: 'var(--text-secondary)', fontSize: '0.92rem', whiteSpace: 'pre-wrap' }}>
                  {n.body}
                </p>
                <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>{formatDateTime(n.createdAt)}</div>
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                {isAdminViewer && n.referenceType === 'TEACHER_QUERY' && n.referenceId && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      setReplyTarget(n);
                      setReplyText('');
                    }}
                  >
                    <Reply size={14} /> Reply
                  </Button>
                )}
                {!n.isRead && (
                  <Button size="sm" variant="outline" onClick={() => handleMarkOne(n.id)}>
                    Mark Read
                  </Button>
                )}
              </div>
            </div>
          ))}
          <Pagination page={page} totalPages={totalPages} onPageChange={setPage} />
        </div>
      )}

      <Modal
        open={queryModalOpen}
        title="Send Query / Question to Admin"
        onClose={() => !sendingQuery && setQueryModalOpen(false)}
      >
        <form onSubmit={handleSendQuery}>
          <div className="grid-2">
            <FormField label="Send To">
              <select
                className="select"
                value={queryTarget}
                onChange={(e) => setQueryTarget(e.target.value as 'ADMIN' | 'VICE_PRINCIPAL' | 'ALL_ADMIN')}
              >
                <option value="ADMIN">Principal / School Admin</option>
                <option value="VICE_PRINCIPAL">Vice Principal</option>
                <option value="ALL_ADMIN">Both Principal & Vice Principal</option>
              </select>
            </FormField>
            <FormField label="Priority">
              <select
                className="select"
                value={queryPriority}
                onChange={(e) => setQueryPriority(e.target.value as PriorityLevel)}
              >
                <option value="NORMAL">NORMAL</option>
                <option value="URGENT">URGENT</option>
              </select>
            </FormField>
          </div>
          <FormField label="Subject / Topic" required>
            <input
              className="input"
              placeholder="e.g., Timetable clarification, Leave request, Classroom supplies..."
              value={querySubject}
              onChange={(e) => setQuerySubject(e.target.value)}
              maxLength={150}
              required
            />
          </FormField>
          <FormField label="Query / Question Details" required>
            <textarea
              className="textarea"
              rows={4}
              placeholder="Write your question or message for the school admin..."
              value={queryMessage}
              onChange={(e) => setQueryMessage(e.target.value)}
              maxLength={2000}
              required
            />
          </FormField>
          <Button type="submit" variant="accent" disabled={sendingQuery}>
            <Send size={15} /> {sendingQuery ? 'Sending...' : 'Send Query to Admin'}
          </Button>
        </form>
      </Modal>

      <Modal
        open={Boolean(replyTarget)}
        title="Reply to Teacher Query"
        onClose={() => !sendingReply && setReplyTarget(null)}
      >
        <form onSubmit={handleSendReply}>
          {replyTarget && (
            <div
              style={{
                padding: '10px 12px',
                borderRadius: 8,
                background: 'var(--bg-muted)',
                border: '1px solid var(--border-color)',
                marginBottom: 14,
                fontSize: '0.86rem',
              }}
            >
              <strong style={{ display: 'block', marginBottom: 4 }}>{replyTarget.title}</strong>
              <div style={{ color: 'var(--text-secondary)', whiteSpace: 'pre-wrap' }}>{replyTarget.body}</div>
            </div>
          )}
          <FormField label="Admin Reply" required>
            <textarea
              className="textarea"
              rows={4}
              placeholder="Type your response to the teacher..."
              value={replyText}
              onChange={(e) => setReplyText(e.target.value)}
              maxLength={2000}
              required
            />
          </FormField>
          <Button type="submit" variant="accent" disabled={sendingReply}>
            <Reply size={15} /> {sendingReply ? 'Sending Reply...' : 'Send Reply'}
          </Button>
        </form>
      </Modal>
    </div>
  );
};
