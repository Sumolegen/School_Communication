import { RoleCode } from '@/types';

export const ROLE_LABELS: Record<RoleCode, string> = {
  SUPER_ADMIN: 'Platform Super Admin',
  PRINCIPAL: 'Principal',
  SCHOOL_ADMIN: 'School Admin',
  VICE_PRINCIPAL: 'Vice Principal',
  SECRETARY: 'Secretary Staff',
  BILLING_STAFF: 'Billing Staff',
  TEACHER: 'Teacher',
  PARENT: 'Parent',
  STUDENT: 'Student',
};

export const ADMIN_ROLES: RoleCode[] = ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN'];
export const PRINCIPAL_ROLES: RoleCode[] = ['SUPER_ADMIN', 'PRINCIPAL', 'SCHOOL_ADMIN'];
export const BILLING_ACCESS_ROLES: RoleCode[] = ['SUPER_ADMIN', 'BILLING_STAFF'];
export const MANAGEMENT_ROLES: RoleCode[] = [
  'SUPER_ADMIN',
  'PRINCIPAL',
  'SCHOOL_ADMIN',
  'VICE_PRINCIPAL',
  'SECRETARY',
];
export const STAFF_OR_ADMIN_ROLES: RoleCode[] = [
  'SUPER_ADMIN',
  'PRINCIPAL',
  'SCHOOL_ADMIN',
  'VICE_PRINCIPAL',
  'SECRETARY',
  'TEACHER',
];
export const PARENT_OR_STUDENT_ROLES: RoleCode[] = ['PARENT', 'STUDENT'];

export function isPrincipalOrAdmin(role?: RoleCode | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'PRINCIPAL' || role === 'SCHOOL_ADMIN';
}
