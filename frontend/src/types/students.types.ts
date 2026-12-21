export type StudentStatus = 'ACTIVE' | 'INACTIVE' | 'TRANSFERRED';

export interface SecretaryAssignmentSummary {
  id: string;
  staffId: string;
  employeeCode: string;
  fullName: string;
  userId?: string;
}

export interface SchoolClass {
  id: string;
  name: string;
  displayOrder: number;
  isActive?: boolean;
  studentCount?: number;
  secretaryAssignment?: SecretaryAssignmentSummary | null;
  assignedSecretary?: SecretaryAssignmentSummary | null;
  sections?: ClassSection[];
}

export interface ClassSection {
  id: string;
  classId: string;
  academicYearId: string;
  name: string;
  classTeacherId?: string | null;
  schoolClass?: SchoolClass;
  academicYear?: { id: string; name: string; isCurrent?: boolean };
  classTeacher?: {
    id: string;
    user: { id: string; fullName: string };
  } | null;
  _count?: { students: number };
}

export interface StudentRecord {
  id: string;
  admissionNo: string;
  fullName: string;
  rollNo?: string | null;
  gender?: string | null;
  bloodGroup?: string | null;
  dateOfBirth?: string | null;
  guardianPhone?: string | null;
  address?: string | null;
  sectionId: string;
  academicYearId: string;
  status?: StudentStatus;
  isActive: boolean;
  relationship?: string;
  isPrimary?: boolean;
  section?: ClassSection;
  academicYear?: { id: string; name: string };
  parentLinks?: Array<{
    id: string;
    relationship: string;
    parentUser: { id: string; fullName: string; phone: string; email?: string | null };
  }>;
}

export interface ParentAccountRecord {
  id: string;
  schoolId: string;
  phone: string;
  fullName: string;
  email?: string | null;
  visiblePassword?: string | null;
  isActive: boolean;
  lastLoginAt?: string | null;
  createdAt?: string;
  parentLinks: Array<{
    id: string;
    relationship: string;
    isPrimary: boolean;
    student: {
      id: string;
      admissionNo: string;
      fullName: string;
      rollNo?: string | null;
      status?: StudentStatus;
      isActive: boolean;
      sectionId: string;
      section: {
        id: string;
        name: string;
        classId: string;
        schoolClass: { id: string; name: string; displayOrder?: number };
      };
    };
  }>;
}
