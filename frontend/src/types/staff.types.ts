import { RoleCode } from './auth.types';

export interface StaffAssignment {
  id: string;
  staffId: string;
  sectionId: string;
  subjectId?: string | null;
  isClassTeacher: boolean;
  createdAt?: string;
  updatedAt?: string;
  section?: {
    id: string;
    name: string;
    classId?: string;
    schoolClass: { id: string; name: string; displayOrder?: number };
  };
  subject?: { id: string; name: string; code: string } | null;
}

export interface StaffMember {
  id: string;
  userId?: string;
  employeeCode: string;
  designation: string;
  qualification?: string | null;
  isTeacher: boolean;
  isActive: boolean;
  roleCode?: RoleCode;
  reportsToId?: string | null;
  reportsTo?: {
    id: string;
    employeeCode: string;
    designation: string;
    user: { id: string; fullName: string };
  } | null;
  assignedClasses?: Array<{ id: string; name: string; displayOrder?: number; isActive?: boolean }>;
  user: {
    id: string;
    fullName: string;
    phone?: string;
    email?: string | null;
    visiblePassword?: string | null;
    avatarUrl?: string | null;
    isActive: boolean;
    role?: { code: RoleCode; name: string };
  };
  staffAssignments?: StaffAssignment[];
  classTeacherSections?: Array<{
    id: string;
    name: string;
    classId?: string;
    schoolClass?: { id: string; name: string; displayOrder?: number };
  }>;
}

export interface StaffHierarchyResponse {
  principal: StaffMember | null;
  vicePrincipal: StaffMember | null;
  secretaries: StaffMember[];
  teachers: StaffMember[];
  principalDirectClasses: Array<{ id: string; name: string; displayOrder: number }>;
}

export interface AuditLogEntry {
  id: string;
  schoolId?: string | null;
  actorUserId: string;
  actorRole: RoleCode;
  action: string;
  entityType: string;
  entityId?: string | null;
  classId?: string | null;
  sectionId?: string | null;
  description: string;
  createdAt: string;
  actorUser?: {
    id: string;
    fullName: string;
    phone?: string;
    role?: { code: RoleCode; name: string };
  };
  schoolClass?: { id: string; name: string } | null;
}
