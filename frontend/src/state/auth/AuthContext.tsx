import React, { createContext, useCallback, useEffect, useMemo, useState } from 'react';
import { authService, AuthSessionResponse } from '@/services/auth.service';
import { AUTH_EXPIRED_EVENT, clearApiGetCache } from '@/services/api';
import { schoolService } from '@/services/school.service';
import { clearStaffCache } from '@/services/staff.service';
import { clearStudentsCache } from '@/services/students.service';
import {
  LoginPayload,
  OtpVerifyPayload,
  RegisterSchoolPayload,
  RegisterUserPayload,
  SchoolConfig,
  StudentRecord,
  UserSession,
} from '@/types';
import { applySchoolTheme, clearOfflineCaches, tokenStorage } from '@/utils';

export interface AuthContextValue {
  user: UserSession | null;
  school: SchoolConfig | null;
  schoolsList: SchoolConfig[];
  activeSuperAdminSchoolId: string | null;
  students: StudentRecord[];
  activeStudent: StudentRecord | null;
  loading: boolean;
  isAuthenticated: boolean;
  setActiveStudentId: (studentId: string) => void;
  setActiveSuperAdminSchoolId: (schoolId: string) => void;
  refreshSuperAdminSchools: () => Promise<void>;
  loginWithPin: (payload: LoginPayload) => Promise<AuthSessionResponse>;
  verifyOtp: (payload: OtpVerifyPayload) => Promise<AuthSessionResponse>;
  signupUser: (payload: RegisterUserPayload) => Promise<AuthSessionResponse>;
  signupSchool: (payload: RegisterSchoolPayload) => Promise<AuthSessionResponse>;
  logout: () => Promise<void>;
  refreshSession: () => Promise<void>;
  setSchoolConfig: (school: SchoolConfig) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<UserSession | null>(null);
  const [school, setSchool] = useState<SchoolConfig | null>(null);
  const [schoolsList, setSchoolsList] = useState<SchoolConfig[]>([]);
  const [activeSuperAdminSchoolId, setActiveSuperAdminSchoolIdState] = useState<string | null>(
    tokenStorage.getSuperAdminSchoolId(),
  );
  const [students, setStudents] = useState<StudentRecord[]>([]);
  const [activeStudentId, setActiveStudentIdState] = useState<string | null>(tokenStorage.getActiveStudentId());
  const [loading, setLoading] = useState<boolean>(true);

  const syncSuperAdminSchools = useCallback(async () => {
    try {
      const list = await schoolService.listSchools();
      setSchoolsList(list);
      const storedId = tokenStorage.getSuperAdminSchoolId();
      const matched = list.find((s) => s.id === storedId) ?? list.find((s) => s.isActive) ?? list[0] ?? null;
      if (matched) {
        tokenStorage.setSuperAdminSchoolId(matched.id);
        setActiveSuperAdminSchoolIdState(matched.id);
        setSchool(matched);
        applySchoolTheme(matched.primaryColor, matched.accentColor);
      } else {
        tokenStorage.setSuperAdminSchoolId(null);
        setActiveSuperAdminSchoolIdState(null);
      }
    } catch {
      // Keep default branding if schools list cannot be loaded yet
    }
  }, []);

  const applySessionPayload = useCallback(
    async (payload: { user: UserSession; school: SchoolConfig | null; students: StudentRecord[] }) => {
      if (payload.user.role === 'SUPER_ADMIN') {
        await syncSuperAdminSchools();
      } else {
        tokenStorage.setSuperAdminSchoolId(null);
        setActiveSuperAdminSchoolIdState(null);
        setSchoolsList([]);
        setSchool(payload.school);
        applySchoolTheme(payload.school?.primaryColor, payload.school?.accentColor);
      }

      setUser(payload.user);
      setStudents(payload.students);

      const stored = tokenStorage.getActiveStudentId();
      const matched = payload.students.find((s) => s.id === stored) ?? payload.students[0] ?? null;
      if (matched) {
        setActiveStudentIdState(matched.id);
        tokenStorage.setActiveStudentId(matched.id);
      } else {
        setActiveStudentIdState(null);
      }
    },
    [syncSuperAdminSchools],
  );

  const clearLocalSession = useCallback(() => {
    tokenStorage.clearTokens();
    clearApiGetCache();
    clearStaffCache();
    clearStudentsCache();
    clearOfflineCaches();
    setUser(null);
    setSchool(null);
    setSchoolsList([]);
    setActiveSuperAdminSchoolIdState(null);
    setStudents([]);
    setActiveStudentIdState(null);
    applySchoolTheme('#0F294A', '#D97706');
  }, []);

  const refreshSession = useCallback(async () => {
    const token = tokenStorage.getAccessToken();
    if (!token) {
      applySchoolTheme('#0F294A', '#D97706');
      setLoading(false);
      return;
    }
    try {
      const me = await authService.getMe();
      await applySessionPayload(me);
    } catch {
      clearLocalSession();
    } finally {
      setLoading(false);
    }
  }, [applySessionPayload, clearLocalSession]);

  useEffect(() => {
    void refreshSession();
  }, [refreshSession]);

  useEffect(() => {
    const handleAuthExpired = () => {
      clearLocalSession();
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, handleAuthExpired);
  }, [clearLocalSession]);

  const setActiveStudentId = useCallback((studentId: string) => {
    setActiveStudentIdState(studentId);
    tokenStorage.setActiveStudentId(studentId);
  }, []);

  const setActiveSuperAdminSchoolId = useCallback(
    (schoolId: string) => {
      const matched = schoolsList.find((s) => s.id === schoolId) ?? null;
      tokenStorage.setSuperAdminSchoolId(schoolId);
      setActiveSuperAdminSchoolIdState(schoolId);
      clearApiGetCache();
      clearStaffCache();
      clearStudentsCache();
      clearOfflineCaches();
      if (matched) {
        setSchool(matched);
        applySchoolTheme(matched.primaryColor, matched.accentColor);
      }
    },
    [schoolsList],
  );

  const refreshSuperAdminSchools = useCallback(async () => {
    if (user?.role !== 'SUPER_ADMIN') return;
    await syncSuperAdminSchools();
  }, [syncSuperAdminSchools, user?.role]);

  const loginWithPin = useCallback(
    async (payload: LoginPayload) => {
      const res = await authService.loginWithPin(payload);
      clearOfflineCaches();
      clearApiGetCache();
      tokenStorage.setTokens(res.accessToken, res.refreshToken);
      await applySessionPayload(res);
      return res;
    },
    [applySessionPayload],
  );

  const verifyOtp = useCallback(
    async (payload: OtpVerifyPayload) => {
      const res = await authService.verifyOtp(payload);
      clearOfflineCaches();
      clearApiGetCache();
      tokenStorage.setTokens(res.accessToken, res.refreshToken);
      await applySessionPayload(res);
      return res;
    },
    [applySessionPayload],
  );

  const signupUser = useCallback(
    async (payload: RegisterUserPayload) => {
      const res = await authService.signupUser(payload);
      clearOfflineCaches();
      clearApiGetCache();
      tokenStorage.setTokens(res.accessToken, res.refreshToken);
      await applySessionPayload(res);
      return res;
    },
    [applySessionPayload],
  );

  const signupSchool = useCallback(
    async (payload: RegisterSchoolPayload) => {
      const res = await authService.signupSchool(payload);
      clearOfflineCaches();
      clearApiGetCache();
      tokenStorage.setTokens(res.accessToken, res.refreshToken);
      await applySessionPayload(res);
      return res;
    },
    [applySessionPayload],
  );

  const logout = useCallback(async () => {
    try {
      if (tokenStorage.getAccessToken()) {
        await authService.logout();
      }
    } catch {
      // Clear local session regardless of network errors
    } finally {
      clearLocalSession();
    }
  }, [clearLocalSession]);

  const setSchoolConfig = useCallback((updated: SchoolConfig) => {
    setSchool(updated);
    setSchoolsList((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
    applySchoolTheme(updated.primaryColor, updated.accentColor);
  }, []);

  const activeStudent = useMemo(
    () => students.find((s) => s.id === activeStudentId) ?? students[0] ?? null,
    [students, activeStudentId],
  );

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      school,
      schoolsList,
      activeSuperAdminSchoolId,
      students,
      activeStudent,
      loading,
      isAuthenticated: Boolean(user),
      setActiveStudentId,
      setActiveSuperAdminSchoolId,
      refreshSuperAdminSchools,
      loginWithPin,
      verifyOtp,
      signupUser,
      signupSchool,
      logout,
      refreshSession,
      setSchoolConfig,
    }),
    [
      user,
      school,
      schoolsList,
      activeSuperAdminSchoolId,
      students,
      activeStudent,
      loading,
      setActiveStudentId,
      setActiveSuperAdminSchoolId,
      refreshSuperAdminSchools,
      loginWithPin,
      verifyOtp,
      signupUser,
      signupSchool,
      logout,
      refreshSession,
      setSchoolConfig,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};
