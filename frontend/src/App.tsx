import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { ToastContainer } from '@/components/common/ToastContainer';
import { AppLayout } from '@/components/layout/AppLayout';
import { RoleGuard } from '@/components/navigation/RoleGuard';
import { ADMIN_ROLES, BILLING_ACCESS_ROLES, MANAGEMENT_ROLES, ROUTES, STAFF_OR_ADMIN_ROLES } from '@/constants';
import { AcademicsProvider } from '@/state/academics/AcademicsContext';
import { AttendanceProvider } from '@/state/attendance/AttendanceContext';
import { AuthProvider } from '@/state/auth/AuthContext';
import { CommunicationProvider } from '@/state/communication/CommunicationContext';
import { NotificationsProvider } from '@/state/notifications/NotificationsContext';

import { AcademicUpdatesPage } from './app/academics/academic-updates/AcademicUpdatesPage';
import { AssessmentsPage } from './app/academics/assessments/AssessmentsPage';
import { ExamsPage } from './app/academics/exams/ExamsPage';
import { GradesPage } from './app/academics/grades/GradesPage';
import { MarksPage } from './app/academics/marks/MarksPage';
import { PerformancePage } from './app/academics/performance/PerformancePage';
import { ReportCardsPage } from './app/academics/report-cards/ReportCardsPage';
import { SubjectsPage } from './app/academics/subjects/SubjectsPage';
import { AttendancePerformancePage } from './app/analytics/attendance-performance/AttendancePerformancePage';
import { ClassPerformancePage } from './app/analytics/class-performance/ClassPerformancePage';
import { StudentPerformancePage } from './app/analytics/student-performance/StudentPerformancePage';
import { AttendancePage } from './app/attendance/AttendancePage';
import { AuditLogsPage } from './app/audit-logs/AuditLogsPage';
import { ClassesPage } from './app/classes/ClassesPage';
import { AlertsPage } from './app/communication/alerts/AlertsPage';
import { AnnouncementsPage } from './app/communication/announcements/AnnouncementsPage';
import { CircularsPage } from './app/communication/circulars/CircularsPage';
import { ClassUpdatesPage } from './app/communication/class-updates/ClassUpdatesPage';
import { EventsPage } from './app/communication/events/EventsPage';
import { HomeworkPage } from './app/communication/homework/HomeworkPage';
import { NotificationsPage } from './app/communication/notifications/NotificationsPage';
import { ParentCommunicationPage } from './app/communication/parent-communication/ParentCommunicationPage';
import { PhotosPage } from './app/communication/photos/PhotosPage';
import { DashboardPage } from './app/dashboard/DashboardPage';
import { LoginPage } from './app/login/LoginPage';
import { ParentsPage } from './app/parents/ParentsPage';
import { ProfilePage } from './app/profile/ProfilePage';
import { RolesPermissionsPage } from './app/roles-permissions/RolesPermissionsPage';
import { SignUpPage } from './app/signup/SignUpPage';
import { StaffPage } from './app/staff/StaffPage';
import { StudentsPage } from './app/students/StudentsPage';
import { TimetablePage } from './app/timetable/TimetablePage';
import {
  BillingDashboard,
  FeeCollection,
  FeeReports,
  FeeStructure,
  OutstandingFees,
  PaymentHistory,
  StudentFeeDetails,
  StudentFeeStatusPage,
} from './modules/billing';

export const App: React.FC = () => (
  <BrowserRouter>
    <AuthProvider>
      <NotificationsProvider>
        <CommunicationProvider>
          <AttendanceProvider>
            <AcademicsProvider>
              <Routes>
                <Route path={ROUTES.LOGIN} element={<LoginPage />} />
                <Route path={ROUTES.SIGNUP} element={<SignUpPage />} />
                <Route
                  element={
                    <RoleGuard>
                      <AppLayout />
                    </RoleGuard>
                  }
                >
                  <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
                  <Route
                    path={ROUTES.CLASSES}
                    element={
                      <RoleGuard allowedRoles={MANAGEMENT_ROLES}>
                        <ClassesPage />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.PARENTS}
                    element={
                      <RoleGuard allowedRoles={MANAGEMENT_ROLES}>
                        <ParentsPage />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.AUDIT_LOGS}
                    element={
                      <RoleGuard allowedRoles={[...ADMIN_ROLES, 'VICE_PRINCIPAL']}>
                        <AuditLogsPage />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.ROLES_PERMISSIONS}
                    element={
                      <RoleGuard allowedRoles={ADMIN_ROLES}>
                        <RolesPermissionsPage />
                      </RoleGuard>
                    }
                  />
                  <Route path={ROUTES.ANNOUNCEMENTS} element={<AnnouncementsPage />} />
                  <Route path={ROUTES.ALERTS} element={<AlertsPage />} />
                  <Route path={ROUTES.HOMEWORK} element={<HomeworkPage />} />
                  <Route path={ROUTES.EVENTS} element={<EventsPage />} />
                  <Route path={ROUTES.NOTIFICATIONS} element={<NotificationsPage />} />
                  <Route path={ROUTES.CLASS_UPDATES} element={<ClassUpdatesPage />} />
                  <Route path={ROUTES.CIRCULARS} element={<CircularsPage />} />
                  <Route path={ROUTES.PHOTOS} element={<PhotosPage />} />
                  <Route path={ROUTES.PARENT_COMMUNICATION} element={<ParentCommunicationPage />} />
                  <Route path={ROUTES.ATTENDANCE} element={<AttendancePage />} />
                  <Route path={ROUTES.TIMETABLE} element={<TimetablePage />} />
                  <Route path={ROUTES.SUBJECTS} element={<SubjectsPage />} />
                  <Route path={ROUTES.EXAMS} element={<ExamsPage />} />
                  <Route path={ROUTES.ASSESSMENTS} element={<AssessmentsPage />} />
                  <Route path={ROUTES.MARKS} element={<MarksPage />} />
                  <Route path={ROUTES.GRADES} element={<GradesPage />} />
                  <Route path={ROUTES.ACADEMIC_UPDATES} element={<AcademicUpdatesPage />} />
                  <Route path={ROUTES.REPORT_CARDS} element={<ReportCardsPage />} />
                  <Route path={ROUTES.PERFORMANCE} element={<PerformancePage />} />
                  <Route path={ROUTES.ANALYTICS_STUDENT} element={<StudentPerformancePage />} />
                  <Route path={ROUTES.ANALYTICS_CLASS} element={<ClassPerformancePage />} />
                  <Route path={ROUTES.ANALYTICS_ATTENDANCE} element={<AttendancePerformancePage />} />
                  <Route
                    path={ROUTES.STUDENTS}
                    element={
                      <RoleGuard allowedRoles={STAFF_OR_ADMIN_ROLES}>
                        <StudentsPage />
                      </RoleGuard>
                    }
                  />
                  <Route path={ROUTES.STAFF} element={<StaffPage />} />
                  <Route path={ROUTES.PROFILE} element={<ProfilePage />} />
                  <Route
                    path={ROUTES.BILLING_DASHBOARD}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <BillingDashboard />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_FEE_STRUCTURE}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <FeeStructure />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_COLLECTION}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <FeeCollection />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_STUDENT_FEES}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <StudentFeeDetails />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_STUDENT_FEE_STATUS}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <StudentFeeStatusPage />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_PAYMENT_HISTORY}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <PaymentHistory />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_OUTSTANDING}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <OutstandingFees />
                      </RoleGuard>
                    }
                  />
                  <Route
                    path={ROUTES.BILLING_REPORTS}
                    element={
                      <RoleGuard allowedRoles={BILLING_ACCESS_ROLES}>
                        <FeeReports />
                      </RoleGuard>
                    }
                  />
                </Route>
                <Route path="*" element={<Navigate to={ROUTES.DASHBOARD} replace />} />
              </Routes>
              <ToastContainer />
            </AcademicsProvider>
          </AttendanceProvider>
        </CommunicationProvider>
      </NotificationsProvider>
    </AuthProvider>
  </BrowserRouter>
);

export default App;
