export type RoleCode =
  | 'SUPER_ADMIN'
  | 'PRINCIPAL'
  | 'SCHOOL_ADMIN'
  | 'VICE_PRINCIPAL'
  | 'SECRETARY'
  | 'BILLING_STAFF'
  | 'TEACHER'
  | 'PARENT'
  | 'STUDENT';

export interface UserSession {
  id: string;
  schoolId: string | null;
  phone: string;
  fullName: string;
  email?: string | null;
  avatarUrl?: string | null;
  role: RoleCode;
  permissions: string[];
  staffId?: string | null;
  studentId?: string | null;
  assignedClassIds?: string[];
  assignedSectionIds?: string[];
}

export interface LoginPayload {
  schoolCode?: string;
  phone: string;
  pinOrPassword: string;
}

export interface OtpRequestPayload {
  schoolCode?: string;
  phone: string;
}

export interface OtpVerifyPayload {
  schoolCode?: string;
  phone: string;
  otp: string;
}

export interface RegisterUserPayload {
  schoolCode: string;
  roleCode: RoleCode;
  phone: string;
  fullName: string;
  email?: string;
  pinOrPassword: string;
}

export interface RegisterSchoolPayload {
  schoolName: string;
  schoolCode: string;
  adminFullName: string;
  adminPhone: string;
  adminEmail?: string;
  adminPassword: string;
}
