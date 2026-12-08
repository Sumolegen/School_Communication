import React, { useEffect, useRef, useState } from 'react';
import { NavLink } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  Award,
  BarChart3,
  Bell,
  BookOpen,
  Calendar,
  CheckSquare,
  Clock,
  CreditCard,
  FileSpreadsheet,
  FileText,
  FolderKanban,
  GraduationCap,
  History,
  Home,
  Image,
  IndianRupee,
  Layers,
  Megaphone,
  MessageSquare,
  ShieldCheck,
  Sparkles,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import { ROUTES } from '@/constants';
import { useAuth, usePermissions } from '@/hooks';
import { RoleCode } from '@/types';

interface NavGroup {
  heading: string;
  items: Array<{ label: string; to: string; icon: React.ReactNode; roles?: RoleCode[]; permission?: string }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    heading: 'Overview',
    items: [{ label: 'Dashboard', to: ROUTES.DASHBOARD, icon: <Home size={18} /> }],
  },
  {
    heading: 'Administration & Directory',
    items: [
      {
        label: 'Classes & Promotion',
        to: ROUTES.CLASSES,
        icon: <FolderKanban size={18} />,
        roles: ['PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
      },
      {
        label: 'Students',
        to: ROUTES.STUDENTS,
        icon: <Users size={18} />,
        roles: ['PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY', 'TEACHER'],
      },
      {
        label: 'Parent Accounts',
        to: ROUTES.PARENTS,
        icon: <UserPlus size={18} />,
        roles: ['PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
      },
      {
        label: 'Staff & Hierarchy',
        to: ROUTES.STAFF,
        icon: <UserCheck size={18} />,
      },
      {
        label: 'Activity Audit Logs',
        to: ROUTES.AUDIT_LOGS,
        icon: <Activity size={18} />,
        roles: ['PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL'],
      },
      {
        label: 'Roles & Permissions',
        to: ROUTES.ROLES_PERMISSIONS,
        icon: <ShieldCheck size={18} />,
        roles: ['PRINCIPAL', 'SCHOOL_ADMIN'],
      },
    ],
  },
  {
    heading: 'Communication',
    items: [
      { label: 'Announcements', to: ROUTES.ANNOUNCEMENTS, icon: <Megaphone size={18} /> },
      { label: 'School Alerts', to: ROUTES.ALERTS, icon: <AlertTriangle size={18} /> },
      { label: 'Homework', to: ROUTES.HOMEWORK, icon: <BookOpen size={18} /> },
      { label: 'Class Updates', to: ROUTES.CLASS_UPDATES, icon: <Sparkles size={18} /> },
      { label: 'Events & Holidays', to: ROUTES.EVENTS, icon: <Calendar size={18} /> },
      { label: 'Circulars', to: ROUTES.CIRCULARS, icon: <FileText size={18} /> },
      { label: 'Photo Gallery', to: ROUTES.PHOTOS, icon: <Image size={18} /> },
      { label: 'Notifications', to: ROUTES.NOTIFICATIONS, icon: <Bell size={18} /> },
      {
        label: 'Parent Messages',
        to: ROUTES.PARENT_COMMUNICATION,
        icon: <MessageSquare size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY', 'TEACHER', 'PARENT'],
      },
    ],
  },
  {
    heading: 'Daily Operations',
    items: [
      { label: 'Attendance', to: ROUTES.ATTENDANCE, icon: <CheckSquare size={18} /> },
      { label: 'Timetable', to: ROUTES.TIMETABLE, icon: <Clock size={18} /> },
    ],
  },
  {
    heading: 'Academics',
    items: [
      { label: 'Marks & Results', to: ROUTES.MARKS, icon: <Award size={18} /> },
      { label: 'Academic Updates', to: ROUTES.ACADEMIC_UPDATES, icon: <GraduationCap size={18} /> },
      { label: 'Report Cards', to: ROUTES.REPORT_CARDS, icon: <FileText size={18} /> },
      { label: 'Term Progress', to: ROUTES.PERFORMANCE, icon: <BarChart3 size={18} /> },
      {
        label: 'Subjects',
        to: ROUTES.SUBJECTS,
        icon: <BookOpen size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'TEACHER'],
      },
      {
        label: 'Exams & Terms',
        to: ROUTES.EXAMS,
        icon: <Calendar size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'TEACHER'],
      },
      {
        label: 'Assessments',
        to: ROUTES.ASSESSMENTS,
        icon: <CheckSquare size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'TEACHER'],
      },
      {
        label: 'Grade Scales',
        to: ROUTES.GRADES,
        icon: <Award size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN'],
      },
    ],
  },
  {
    heading: 'Analytics',
    items: [
      { label: 'Student Analytics', to: ROUTES.ANALYTICS_STUDENT, icon: <BarChart3 size={18} /> },
      {
        label: 'Class Analytics',
        to: ROUTES.ANALYTICS_CLASS,
        icon: <BarChart3 size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY', 'TEACHER'],
      },
      { label: 'Attendance Analytics', to: ROUTES.ANALYTICS_ATTENDANCE, icon: <BarChart3 size={18} /> },
    ],
  },
  {
    heading: 'Billing & Fees',
    items: [
      {
        label: 'Billing Dashboard',
        to: ROUTES.BILLING_DASHBOARD,
        icon: <IndianRupee size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
        permission: 'BILLING_VIEW',
      },
      {
        label: 'Fee Structure',
        to: ROUTES.BILLING_FEE_STRUCTURE,
        icon: <Layers size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
        permission: 'BILLING_VIEW',
      },
      {
        label: 'Fee Collection',
        to: ROUTES.BILLING_COLLECTION,
        icon: <CreditCard size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
        permission: 'BILLING_MANAGE',
      },
      {
        label: 'Student Fee Details',
        to: ROUTES.BILLING_STUDENT_FEES,
        icon: <Users size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY', 'PARENT'],
        permission: 'BILLING_VIEW',
      },
      {
        label: 'Payment History',
        to: ROUTES.BILLING_PAYMENT_HISTORY,
        icon: <History size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY', 'PARENT'],
        permission: 'BILLING_VIEW',
      },
      {
        label: 'Outstanding Fees',
        to: ROUTES.BILLING_OUTSTANDING,
        icon: <AlertTriangle size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
        permission: 'BILLING_VIEW',
      },
      {
        label: 'Fee Reports',
        to: ROUTES.BILLING_REPORTS,
        icon: <FileSpreadsheet size={18} />,
        roles: ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN', 'VICE_PRINCIPAL', 'SECRETARY'],
        permission: 'BILLING_REPORT_VIEW',
      },
    ],
  },
];

export const Sidebar: React.FC = () => {
  const { user, school } = useAuth();
  const { hasPermission } = usePermissions();
  const [isScrolling, setIsScrolling] = useState(false);
  const scrollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) {
        window.clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  if (!user) return null;

  const handleNavScroll = () => {
    setIsScrolling(true);
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      setIsScrolling(false);
      scrollTimerRef.current = null;
    }, 650);
  };

  return (
    <aside className="sidebar">
      <div style={{ padding: '18px 18px 14px', borderBottom: '1px solid rgba(255,255,255,0.12)' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <img
            src={school?.logoUrl || '/default-school-logo.svg'}
            alt={school?.name ?? 'School'}
            style={{ width: 38, height: 38, borderRadius: 8, background: '#fff', objectFit: 'cover' }}
          />
          <div style={{ minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: '0.95rem', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {school?.name ?? 'School Communication'}
            </div>
            <div style={{ fontSize: '0.72rem', opacity: 0.78 }}>
              {school?.schoolCode ? `Code: ${school.schoolCode}` : 'Platform Console'}
            </div>
          </div>
        </div>
      </div>

      <nav
        className={isScrolling ? 'auto-hide-scroll is-scrolling' : 'auto-hide-scroll'}
        onScroll={handleNavScroll}
        style={{ flex: 1, overflowY: 'auto', padding: '12px 10px 24px' }}
      >
        {NAV_GROUPS.map((group) => {
          const visibleItems = group.items.filter(
            (item) =>
              (!item.roles || item.roles.includes(user.role)) &&
              (!item.permission || hasPermission(item.permission)),
          );
          if (visibleItems.length === 0) return null;
          if (user.role === 'SUPER_ADMIN' && group.heading !== 'Overview') {
            return null;
          }
          return (
            <div key={group.heading} style={{ marginBottom: 16 }}>
              <div
                style={{
                  fontSize: '0.7rem',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                  opacity: 0.6,
                  padding: '0 10px 6px',
                  fontWeight: 700,
                }}
              >
                {group.heading}
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                {visibleItems.map((item) => (
                  <NavLink
                    key={item.to}
                    to={item.to}
                    style={({ isActive }) => ({
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 12px',
                      borderRadius: 8,
                      fontSize: '0.88rem',
                      fontWeight: isActive ? 700 : 500,
                      background: isActive ? 'var(--brand-accent)' : 'transparent',
                      color: '#ffffff',
                      opacity: isActive ? 1 : 0.88,
                    })}
                  >
                    {item.icon}
                    <span>{item.label}</span>
                  </NavLink>
                ))}
              </div>
            </div>
          );
        })}
      </nav>
    </aside>
  );
};
