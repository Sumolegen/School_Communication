import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Award,
  Bell,
  BookOpen,
  Building2,
  CheckSquare,
  FileText,
  GraduationCap,
  ShieldCheck,
  UserCheck,
  Users,
} from 'lucide-react';
import { Badge } from '@/components/common/Badge';
import { Button } from '@/components/common/Button';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { StatCard } from '@/components/cards/StatCard';
import { StatusPill } from '@/components/common/StatusPill';
import { PageHeader } from '@/components/navigation/PageHeader';
import { isPrincipalOrAdmin, ROLE_LABELS, ROUTES } from '@/constants';
import { useAuth } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { dashboardService } from '@/services/dashboard.service';
import { schoolService } from '@/services/school.service';
import { AcademicYear, DashboardSummaryResponse } from '@/types';
import { formatDate } from '@/utils';
import { LeadershipManageModal, LeadershipSummary } from './LeadershipManageModal';
import { SuperAdminSchoolConsole } from './SuperAdminSchoolConsole';

export const DashboardPage: React.FC = () => {
  const { user, activeStudent, activeSuperAdminSchoolId, refreshSuperAdminSchools, school } = useAuth();
  const [data, setData] = useState<DashboardSummaryResponse | null>(null);
  const [currentAcademicYear, setCurrentAcademicYear] = useState<AcademicYear | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [leadershipModalRole, setLeadershipModalRole] = useState<'PRINCIPAL' | 'VICE_PRINCIPAL' | null>(null);
  const [createdLeaderPin, setCreatedLeaderPin] = useState<{ name: string; phone: string; pin: string } | null>(null);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, activeYear] = await Promise.all([
        dashboardService.getSummary(activeStudent?.id),
        user?.role
          ? schoolService.getCurrentAcademicYear().catch(() => null)
          : Promise.resolve(null),
      ]);
      setData(res);
      setCurrentAcademicYear(activeYear);
    } catch (err) {
      setError(getApiErrorMessage(err, 'Unable to load dashboard summary.'));
    } finally {
      setLoading(false);
    }
  }, [activeStudent?.id, activeSuperAdminSchoolId, user?.role]);

  const handleSuperAdminRefresh = useCallback(async () => {
    await refreshSuperAdminSchools();
    await loadDashboard();
  }, [loadDashboard, refreshSuperAdminSchools]);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard]);

  if (loading) return <LoadingState message="Loading your dashboard..." />;
  if (error) return <ErrorState message={error} onRetry={loadDashboard} />;
  if (!data || !user) return <EmptyState />;

  // Super Admin, Principal & Vice Principal Administrative Dashboards
  if (isPrincipalOrAdmin(user.role) || user.role === 'VICE_PRINCIPAL') {
    const isSuperAdmin = user.role === 'SUPER_ADMIN';
    const isVicePrincipal = user.role === 'VICE_PRINCIPAL';
    const principalInfo = data.hierarchyOverview?.principal ?? null;
    const vpInfo = data.hierarchyOverview?.vicePrincipal ?? null;
    const secretaries = data.hierarchyOverview?.secretaries ?? [];
    const pm = data.platformMetrics;

    const leadershipCards: Array<{
      role: 'PRINCIPAL' | 'VICE_PRINCIPAL';
      title: string;
      scopeText: string;
      info: LeadershipSummary | null;
      reportsToText?: string;
    }> = [
      {
        role: 'PRINCIPAL',
        title: 'Principal',
        scopeText: principalInfo?.scopeLabel ?? 'Entire School (LKG to Class 12)',
        info: principalInfo,
      },
      {
        role: 'VICE_PRINCIPAL',
        title: 'Vice Principal',
        scopeText: vpInfo?.scopeLabel ?? 'LKG to Class 8 Admin',
        info: vpInfo,
        reportsToText: vpInfo
          ? vpInfo.reportsToName
            ? `Reports to ${vpInfo.reportsToName}`
            : 'Reports to Principal'
          : undefined,
      },
    ];

    return (
      <div>
        <PageHeader
          title={`Welcome, ${user.fullName}`}
          subtitle={
            isSuperAdmin
              ? `Platform Super Admin Console — Full administrative & cross-school access (${school?.name ?? 'Active School'})`
              : isVicePrincipal
                ? 'Vice Principal Console — Administrative oversight for LKG to Class 8 (Reporting to Principal)'
                : `${ROLE_LABELS[user.role]} Console — Full access across LKG to Class 12, hierarchy, staff & reports`
          }
          actions={
            <>
              {currentAcademicYear && (
                <Badge variant="primary">Academic Year: {currentAcademicYear.name}</Badge>
              )}
              <Link to={ROUTES.CLASSES}>
                <Button size="sm" variant="outline">Manage Classes</Button>
              </Link>
              <Link to={ROUTES.STUDENTS}>
                <Button size="sm" variant="outline">Students</Button>
              </Link>
              <Link to={ROUTES.STAFF}>
                <Button size="sm" variant="accent">Staff & Hierarchy</Button>
              </Link>
            </>
          }
        />

        <div className="grid-4">
          <StatCard
            label={isVicePrincipal ? 'Students (LKG–Class 8)' : 'Total Students'}
            value={data.counts?.studentCount ?? 0}
            icon={<GraduationCap size={20} />}
          />
          <StatCard
            label={isVicePrincipal ? 'Parents (LKG–Class 8)' : 'Total Parents'}
            value={data.counts?.parentCount ?? 0}
            icon={<Users size={20} />}
          />
          <StatCard
            label={isVicePrincipal ? 'Teachers (LKG–Class 8)' : 'Teachers / Total Staff'}
            value={
              isVicePrincipal
                ? data.counts?.teacherCount ?? 0
                : `${data.counts?.teacherCount ?? 0} / ${data.counts?.staffCount ?? 0}`
            }
            icon={<UserCheck size={20} />}
          />
          <StatCard
            label={isVicePrincipal ? 'Classes (LKG–Class 8)' : 'Classes & Sections'}
            value={`${data.counts?.classCount ?? 0} / ${data.counts?.sectionCount ?? 0}`}
            subtext={`Attendance today: ${data.attendanceOverview?.percentage ?? 100}%`}
            accent
            icon={<CheckSquare size={20} />}
          />
        </div>

        {/* Staff Hierarchy & Secretary Monitoring Overview */}
        {createdLeaderPin && (
          <div
            className="card"
            style={{
              marginTop: 16,
              borderLeft: '4px solid var(--brand-accent)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div>
              <strong>Temporary Login PIN Generated for {createdLeaderPin.name}:</strong>{' '}
              <span>
                Mobile: <code>{createdLeaderPin.phone}</code> • Temporary PIN: <code>{createdLeaderPin.pin}</code>
              </span>
            </div>
            <Button size="sm" variant="outline" onClick={() => setCreatedLeaderPin(null)}>
              Dismiss
            </Button>
          </div>
        )}

        <div className="card" style={{ marginTop: 20 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <ShieldCheck size={18} color="var(--brand-primary)" />
              <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--brand-primary)' }}>
                {isVicePrincipal
                  ? 'Monitored Secretary Staff (1, 2 & 3)'
                  : 'Principal, Vice Principal & Secretary Staff Overview'}
              </h3>
            </div>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Link to={ROUTES.AUDIT_LOGS}>
                <Button size="sm" variant="outline">Activity Logs</Button>
              </Link>
              {!isVicePrincipal && (
                <Link to={ROUTES.ROLES_PERMISSIONS}>
                  <Button size="sm" variant="outline">Roles & Permissions</Button>
                </Link>
              )}
            </div>
          </div>

          {!isVicePrincipal && (
            <div className="grid-2" style={{ marginBottom: 14 }}>
              {leadershipCards.map((card) => (
                <div
                  key={card.role}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    background: 'var(--bg-muted)',
                    border: '1px solid var(--border-color)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <Badge variant={card.role === 'PRINCIPAL' ? 'accent' : 'primary'}>{card.title}</Badge>
                      <Badge variant="default">{card.scopeText}</Badge>
                    </div>
                    {isSuperAdmin && (
                      <Button
                        size="sm"
                        variant={card.info ? 'outline' : 'accent'}
                        onClick={() => setLeadershipModalRole(card.role)}
                      >
                        {card.info ? 'Manage / Assign' : `Assign ${card.title}`}
                      </Button>
                    )}
                  </div>

                  {card.info ? (
                    <div style={{ fontSize: '0.86rem', display: 'flex', flexDirection: 'column', gap: 3, marginTop: 2 }}>
                      <div>
                        <strong>{card.info.fullName}</strong>{' '}
                        <span style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                          ({card.info.employeeCode})
                        </span>
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        {card.info.designation}
                        {card.info.qualification ? ` • ${card.info.qualification}` : ''}
                        {card.reportsToText ? ` • ${card.reportsToText}` : ''}
                      </div>
                      <div style={{ color: 'var(--text-secondary)', fontSize: '0.8rem' }}>
                        Mobile: {card.info.phone ?? '—'}
                        {card.info.email ? ` • Email: ${card.info.email}` : ''}
                      </div>
                    </div>
                  ) : (
                    <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem', marginTop: 4 }}>
                      Not assigned yet
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="grid-2">
            {secretaries.length === 0 ? (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>
                No Secretary Staff assigned in your scope yet.
              </div>
            ) : (
              secretaries.map((sec) => (
                <div
                  key={sec.id}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: '1px solid var(--border-color)',
                    background: '#fff',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <div>
                      <strong>{sec.fullName}</strong>{' '}
                      <span style={{ fontSize: '0.78rem', color: 'var(--text-secondary)' }}>({sec.employeeCode})</span>
                    </div>
                    <Badge variant="primary">{sec.studentCount} students</Badge>
                  </div>
                  <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)', marginTop: 4 }}>{sec.designation}</div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 8 }}>
                    {sec.assignedClasses.map((c) => (
                      <Badge key={c.id} variant="default">
                        {c.name} ({c.studentCount})
                      </Badge>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Class-wise student statistics */}
        {data.classes && data.classes.length > 0 && (
          <div className="card" style={{ marginTop: 20 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <h3 style={{ margin: 0, fontSize: '1rem', color: 'var(--brand-primary)' }}>
                {isVicePrincipal ? 'Class-Wise Statistics (LKG to Class 8)' : 'Class-Wise Student Statistics (LKG to Class 12)'}
              </h3>
              <Link to={ROUTES.ANALYTICS_CLASS}>
                <Button size="sm" variant="outline">Detailed Class Reports</Button>
              </Link>
            </div>
            <div className="grid-4">
              {data.classes.map((cls) => (
                <div
                  key={cls.id}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    background: 'var(--bg-muted)',
                    border: '1px solid var(--border-color)',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>{cls.name}</strong>
                    <Badge variant="accent">{cls.studentCount ?? 0}</Badge>
                  </div>
                  <div style={{ fontSize: '0.76rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                    {(cls.sections ?? []).length} section(s) •{' '}
                    {cls.secretaryAssignment ? cls.secretaryAssignment.fullName : 'Principal Managed'}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Recent Audit Logs & Announcements/Events */}
        <div className="grid-2" style={{ marginTop: 20 }}>
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              {isVicePrincipal ? 'Recent Secretary Activity (1–3)' : 'Recent Staff Activities'}
            </h3>
            {data.recentAuditLogs?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.recentAuditLogs.slice(0, 6).map((log) => (
                  <div key={log.id} style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-color)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong style={{ fontSize: '0.88rem' }}>{log.actorUser?.fullName ?? 'Staff'}</strong>
                      <Badge variant="default">{log.action}</Badge>
                    </div>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 2 }}>{log.description}</div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No staff activities logged yet.</div>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              Upcoming Events & Recent Notices
            </h3>
            {data.upcomingEvents?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.upcomingEvents.map((ev) => (
                  <div key={ev.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{ev.title}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{formatDate(ev.eventDate)}</div>
                    </div>
                    <StatusPill status={ev.eventType} />
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No upcoming events scheduled.</div>
            )}
          </div>
        </div>

        {isSuperAdmin && (
          <div style={{ marginTop: 24 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: '1.15rem', color: 'var(--brand-primary)' }}>
              Platform-Wide Schools Overview
            </h2>
            <div className="grid-4">
              <StatCard label="Total Schools" value={pm?.totalSchools ?? 0} icon={<Building2 size={20} />} />
              <StatCard label="Active Subscriptions" value={pm?.activeSchools ?? 0} accent icon={<Award size={20} />} />
              <StatCard label="Total Users" value={pm?.totalUsers ?? 0} icon={<Users size={20} />} />
              <StatCard label="Total Students" value={pm?.totalStudents ?? 0} icon={<GraduationCap size={20} />} />
            </div>
            <SuperAdminSchoolConsole schools={data.schools ?? []} onRefresh={handleSuperAdminRefresh} />
          </div>
        )}

        {isSuperAdmin && leadershipModalRole && (
          <LeadershipManageModal
            open={Boolean(leadershipModalRole)}
            targetRole={leadershipModalRole}
            currentLeader={leadershipModalRole === 'PRINCIPAL' ? principalInfo : vpInfo}
            onClose={() => setLeadershipModalRole(null)}
            onSuccess={async (pinInfo) => {
              if (pinInfo) setCreatedLeaderPin(pinInfo);
              await loadDashboard();
            }}
          />
        )}
      </div>
    );
  }

  // Secretary Staff Dashboard
  if (user.role === 'SECRETARY') {
    const assignedClassNames = (data.classes ?? []).map((c) => c.name);
    return (
      <div>
        <PageHeader
          title={`Welcome, ${user.fullName}`}
          subtitle={
            assignedClassNames.length
              ? `Secretary Staff Dashboard — Assigned Classes: ${assignedClassNames.join(', ')}`
              : 'Secretary Staff Dashboard — No classes assigned yet'
          }
          actions={
            <>
              {currentAcademicYear && (
                <Badge variant="primary">Academic Year: {currentAcademicYear.name}</Badge>
              )}
              <Link to={ROUTES.STUDENTS}>
                <Button size="sm" variant="accent">Manage Students</Button>
              </Link>
              <Link to={ROUTES.PARENTS}>
                <Button size="sm" variant="outline">Parent Logins</Button>
              </Link>
            </>
          }
        />

        <div className="grid-4">
          <StatCard label="Assigned Classes" value={data.counts?.classCount ?? 0} icon={<BookOpen size={20} />} />
          <StatCard label="Students in Classes" value={data.counts?.studentCount ?? 0} accent icon={<GraduationCap size={20} />} />
          <StatCard label="Linked Parents" value={data.counts?.parentCount ?? 0} icon={<Users size={20} />} />
          <StatCard
            label="Today's Attendance"
            value={`${data.dailyAttendance?.percentage ?? 100}%`}
            subtext={`${data.counts?.teacherCount ?? 0} assigned teacher(s)`}
            icon={<CheckSquare size={20} />}
          />
        </div>

        <div className="grid-2" style={{ marginTop: 20 }}>
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              My Assigned Classes
            </h3>
            {data.classes?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.classes.map((cls) => (
                  <div
                    key={cls.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      background: 'var(--bg-muted)',
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div>
                      <strong>{cls.name}</strong>
                      <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                        Sections: {(cls.sections ?? []).map((s) => `${s.name} (${s._count?.students ?? 0})`).join(', ')}
                      </div>
                    </div>
                    <Badge variant="primary">{cls.studentCount ?? 0} students</Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No classes assigned yet.</div>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              Assigned Teachers
            </h3>
            {data.assignedTeachers?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.assignedTeachers.map((t) => (
                  <div key={t.id} style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-color)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                      <strong>{t.fullName}</strong>
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>{t.employeeCode}</span>
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 4 }}>
                      {t.assignments.map((a, idx) => (
                        <Badge key={idx} variant={a.isClassTeacher ? 'accent' : 'default'}>
                          {a.sectionLabel} • {a.subjectName}
                        </Badge>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No teachers assigned to your classes yet.</div>
            )}
          </div>
        </div>

        <div className="grid-2" style={{ marginTop: 20 }}>
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              Students in Assigned Classes
            </h3>
            {data.recentStudents?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.recentStudents.map((stu) => (
                  <div key={stu.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <div>
                      <strong>{stu.fullName}</strong>{' '}
                      <span style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>({stu.admissionNo})</span>
                    </div>
                    <Badge variant="default">
                      {stu.section?.schoolClass?.name} - {stu.section?.name}
                    </Badge>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No students enrolled in assigned classes yet.</div>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
              Academic & Attendance Overview
            </h3>
            <div style={{ display: 'flex', gap: 12, marginBottom: 12 }}>
              <Badge variant="primary">Marks Entries: {data.academicsSummary?.marksCount ?? 0}</Badge>
              <Badge variant="accent">Class Avg: {data.academicsSummary?.averagePercentage ?? 0}%</Badge>
            </div>
            {data.academicsSummary?.recentAssessments?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.academicsSummary.recentAssessments.map((assm) => (
                  <div key={assm.id} style={{ fontSize: '0.86rem' }}>
                    <strong>{assm.title}</strong> — {assm.section?.schoolClass?.name} {assm.section?.name}
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.86rem' }}>No recent assessments recorded yet.</div>
            )}
          </div>
        </div>

      </div>
    );
  }

  // Teacher / Staff Dashboard
  if (user.role === 'TEACHER') {
    return (
      <div>
        <PageHeader
          title={`Welcome, ${user.fullName}`}
          subtitle="Your assigned classes, subjects, daily attendance, and homework overview"
          actions={
            currentAcademicYear ? (
              <Badge variant="primary">Academic Year: {currentAcademicYear.name}</Badge>
            ) : undefined
          }
        />
        <div className="grid-4">
          <StatCard label="Assigned Classes" value={data.assignedClasses?.length ?? 0} icon={<Users size={20} />} />
          <StatCard label="Assigned Subjects" value={data.assignedSubjects?.length ?? 0} icon={<BookOpen size={20} />} />
          <StatCard
            label="Today Marked"
            value={data.dailyAttendance?.total ?? 0}
            subtext={`${data.dailyAttendance?.absent ?? 0} absent today`}
            accent
            icon={<CheckSquare size={20} />}
          />
          <StatCard
            label="Unread Messages"
            value={data.unreadMessagesCount ?? 0}
            subtext={`${data.unreadNotificationsCount ?? 0} unread alerts`}
            icon={<Bell size={20} />}
          />
        </div>

        <div className="grid-2" style={{ marginTop: 20 }}>
          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>My Assigned Classes</h3>
            {data.assignedClasses?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {data.assignedClasses.map((cls) => (
                  <div
                    key={cls.sectionId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      padding: '8px 12px',
                      background: 'var(--bg-muted)',
                      borderRadius: 8,
                    }}
                  >
                    <strong>{cls.label}</strong>
                    <span style={{ fontSize: '0.85rem', color: 'var(--text-secondary)' }}>
                      {cls.studentCount} students {cls.isClassTeacher ? '• Class Teacher' : ''}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No classes assigned yet.</div>
            )}
          </div>

          <div className="card">
            <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>Recent Homework Shared</h3>
            {data.recentHomework?.length ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {data.recentHomework.map((hw) => (
                  <div key={hw.id} style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-color)' }}>
                    <strong>{hw.title}</strong>
                    <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)' }}>
                      {hw.subject?.name} • {hw.section?.schoolClass?.name} {hw.section?.name} • Due {formatDate(hw.dueDate)}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No homework shared yet.</div>
            )}
          </div>
        </div>
      </div>
    );
  }

  // Parent & Student Dashboard
  const student = data.student;
  return (
    <div>
      <PageHeader
        title={student ? `${student.fullName}'s Dashboard` : `Welcome, ${user.fullName}`}
        subtitle={
          student
            ? `${student.section?.schoolClass?.name ?? ''} - ${student.section?.name ?? ''} • Admission No ${student.admissionNo}`
            : 'No student profile linked yet.'
        }
        actions={
          currentAcademicYear ? (
            <Badge variant="primary">Academic Year: {currentAcademicYear.name}</Badge>
          ) : undefined
        }
      />

      <div className="grid-4">
        <StatCard
          label="Attendance Rate"
          value={`${data.attendanceSummary?.percentage ?? 100}%`}
          subtext={`${data.attendanceSummary?.present ?? 0} Present • ${data.attendanceSummary?.absent ?? 0} Absent`}
          icon={<CheckSquare size={20} />}
        />
        <StatCard
          label="Academic Average"
          value={`${data.academicPerformance?.averagePercentage ?? 0}%`}
          subtext={`${data.academicPerformance?.latestMarks?.length ?? 0} recent subjects`}
          accent
          icon={<Award size={20} />}
        />
        <StatCard
          label="Recent Homework"
          value={data.homeworkSummary?.length ?? 0}
          subtext="Active assignments"
          icon={<BookOpen size={20} />}
        />
        <StatCard
          label="Unread Alerts"
          value={data.unreadNotificationsCount ?? 0}
          subtext={`${data.unreadMessagesCount ?? 0} unread messages`}
          icon={<Bell size={20} />}
        />
      </div>

      <div className="grid-2" style={{ marginTop: 20 }}>
        <div className="card">
          <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
            Latest Homework & Study Tasks
          </h3>
          {data.homeworkSummary?.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.homeworkSummary.map((hw) => (
                <div key={hw.id} style={{ paddingBottom: 8, borderBottom: '1px solid var(--border-color)' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                    <strong>{hw.title}</strong>
                    <StatusPill status={hw.subject?.code ?? 'HW'} />
                  </div>
                  <div style={{ fontSize: '0.84rem', color: 'var(--text-secondary)', marginTop: 2 }}>
                    {hw.subject?.name} • Due {formatDate(hw.dueDate)}
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No homework assigned yet.</div>
          )}
        </div>

        <div className="card">
          <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
            Recent Marks & Academic Updates
          </h3>
          {data.academicPerformance?.latestMarks?.length ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {data.academicPerformance.latestMarks.map((m) => (
                <div key={m.id} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div>
                    <strong>{m.assessment?.subject?.name}</strong>
                    <div style={{ fontSize: '0.8rem', color: 'var(--text-secondary)' }}>
                      {m.assessment?.examTerm?.name} • {m.marksObtained}/{m.assessment?.maxMarks}
                    </div>
                  </div>
                  <StatusPill status={m.isPassed ? m.grade : 'FAIL'} />
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: '0.88rem' }}>No marks published yet.</div>
          )}
        </div>
      </div>

      {data.upcomingEvents && data.upcomingEvents.length > 0 && (
        <div className="card" style={{ marginTop: 16 }}>
          <h3 style={{ margin: '0 0 12px', fontSize: '1rem', color: 'var(--brand-primary)' }}>
            <FileText size={16} style={{ verticalAlign: 'middle', marginRight: 6 }} />
            Upcoming Events & Holidays
          </h3>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12 }}>
            {data.upcomingEvents.map((ev) => (
              <div
                key={ev.id}
                style={{
                  padding: '10px 14px',
                  borderRadius: 10,
                  background: 'var(--bg-muted)',
                  minWidth: 220,
                  flex: '1 1 220px',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                  <strong>{ev.title}</strong>
                  <StatusPill status={ev.eventType} />
                </div>
                <div style={{ fontSize: '0.82rem', color: 'var(--text-secondary)', marginTop: 4 }}>
                  {formatDate(ev.eventDate)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};
