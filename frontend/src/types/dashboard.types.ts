import { AnnouncementItem, ClassUpdateItem, EventItem, HomeworkItem } from './communication.types';
import { AssessmentItem, ExamMarkItem } from './academics.types';
import { SchoolConfig } from './school.types';
import { AuditLogEntry } from './staff.types';
import { SchoolClass, StudentRecord } from './students.types';

export interface SecretaryOverviewItem {
  id: string;
  userId: string;
  employeeCode: string;
  fullName: string;
  phone?: string;
  designation: string;
  assignedClasses: Array<{ id: string; name: string; studentCount: number }>;
  studentCount: number;
}

export interface DashboardSummaryResponse {
  role: string;
  scopeLabel?: string;
  platformMetrics?: {
    totalSchools: number;
    activeSchools: number;
    totalUsers: number;
    totalStudents: number;
  };
  schools?: SchoolConfig[];
  counts?: {
    studentCount: number;
    parentCount?: number;
    teacherCount: number;
    staffCount?: number;
    classCount: number;
    sectionCount: number;
    unreadNotificationsCount: number;
  };
  attendanceOverview?: {
    date: string;
    present: number;
    absent: number;
    late: number;
    leave: number;
    total: number;
    percentage: number;
  };
  classes?: SchoolClass[];
  hierarchyOverview?: {
    principal?: {
      id: string;
      userId: string;
      employeeCode: string;
      fullName: string;
      phone?: string;
      email?: string | null;
      designation: string;
      qualification?: string | null;
      scopeLabel: string;
    } | null;
    vicePrincipal?: {
      id: string;
      userId: string;
      employeeCode: string;
      fullName: string;
      phone?: string;
      email?: string | null;
      designation: string;
      qualification?: string | null;
      reportsToName?: string | null;
      scopeLabel: string;
    } | null;
    secretaries: SecretaryOverviewItem[];
  };
  assignedTeachers?: Array<{
    id: string;
    employeeCode: string;
    fullName: string;
    phone?: string;
    designation: string;
    assignments: Array<{ sectionLabel: string; subjectName: string; isClassTeacher: boolean }>;
  }>;
  recentStudents?: StudentRecord[];
  academicsSummary?: {
    marksCount: number;
    averagePercentage: number;
    recentAssessments: AssessmentItem[];
  };
  recentAuditLogs?: AuditLogEntry[];
  assignedClasses?: Array<{ sectionId: string; label: string; studentCount: number; isClassTeacher: boolean }>;
  assignedSubjects?: Array<{ subjectId: string; name: string; code: string }>;
  dailyAttendance?: {
    date: string;
    present: number;
    absent: number;
    late: number;
    leave: number;
    total: number;
    percentage?: number;
  };
  recentHomework?: HomeworkItem[];
  recentClassUpdates?: ClassUpdateItem[];
  student?: StudentRecord | null;
  siblings?: StudentRecord[];
  recentAnnouncements?: AnnouncementItem[];
  homeworkSummary?: HomeworkItem[];
  upcomingEvents?: EventItem[];
  attendanceSummary?: {
    present: number;
    absent: number;
    late: number;
    leave: number;
    totalMarked: number;
    percentage: number;
  };
  academicPerformance?: {
    averagePercentage: number;
    latestMarks: ExamMarkItem[];
  };
  recentAcademicUpdates?: Array<{ id: string; title: string; summary: string; createdAt: string }>;
  unreadNotificationsCount?: number;
  unreadMessagesCount?: number;
}
