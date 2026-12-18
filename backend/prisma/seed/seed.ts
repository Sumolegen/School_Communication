import {
  AnnouncementKind,
  AttendanceStatus,
  DayOfWeek,
  EventType,
  ExamTermType,
  PriorityLevel,
  PrismaClient,
  RelationshipType,
  RoleCode,
  StudentStatus,
  TargetScope,
} from '@prisma/client';
import * as bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

const PERMISSIONS: Array<{ code: string; module: string; description: string }> = [
  { code: 'PLATFORM_SCHOOL_MANAGE', module: 'school', description: 'Onboard and manage schools across platform' },
  { code: 'SCHOOL_BRANDING_MANAGE', module: 'school', description: 'Configure school branding and messaging settings' },
  { code: 'ACADEMIC_YEAR_MANAGE', module: 'academic-years', description: 'Create and activate academic years' },
  { code: 'USER_MANAGE', module: 'users', description: 'Pre-register and manage school users and roles' },
  { code: 'PERMISSION_MANAGE', module: 'permissions', description: 'Configure school-level role permission overrides' },
  { code: 'STUDENT_MANAGE', module: 'students', description: 'Create and update student profiles and parent links' },
  { code: 'STUDENT_VIEW', module: 'students', description: 'View authorized student profiles' },
  { code: 'STUDENT_PROMOTE', module: 'students', description: 'Promote students to next academic year and class' },
  { code: 'PARENT_VIEW', module: 'students', description: 'View parent profiles linked to authorized classes' },
  { code: 'PARENT_MANAGE', module: 'students', description: 'Create and manage parent accounts for authorized classes' },
  { code: 'CLASS_MANAGE', module: 'students', description: 'Manage school classes and sections' },
  { code: 'STAFF_MANAGE', module: 'staff', description: 'Manage all staff profiles and directory' },
  { code: 'STAFF_HIERARCHY_MANAGE', module: 'staff', description: 'Manage Vice Principal, Secretary Staff, and class assignments' },
  { code: 'TEACHER_MANAGE', module: 'staff', description: 'Create and manage teacher accounts within authorized scope' },
  { code: 'STAFF_ASSIGN', module: 'staff', description: 'Assign teachers to classes and subjects' },
  { code: 'AUDIT_LOG_VIEW', module: 'audit-logs', description: 'View authorized staff activity audit logs' },
  { code: 'ANNOUNCEMENT_PUBLISH', module: 'communication', description: 'Publish school or class announcements' },
  { code: 'ALERT_PUBLISH', module: 'communication', description: 'Publish urgent or normal school alerts' },
  { code: 'CIRCULAR_PUBLISH', module: 'communication', description: 'Publish official school circulars' },
  { code: 'EVENT_MANAGE', module: 'communication', description: 'Create and manage events, holidays, PTMs, and exam schedules' },
  { code: 'HOMEWORK_PUBLISH', module: 'communication', description: 'Create and share daily homework' },
  { code: 'CLASS_UPDATE_PUBLISH', module: 'communication', description: 'Post section-specific class updates' },
  { code: 'PHOTO_UPLOAD', module: 'communication', description: 'Create albums and upload gallery photos' },
  { code: 'MESSAGE_SEND', module: 'communication', description: 'Participate in parent-teacher direct messaging' },
  { code: 'ATTENDANCE_MARK', module: 'attendance', description: 'Mark daily student attendance' },
  { code: 'ATTENDANCE_VIEW', module: 'attendance', description: 'View attendance records and reports' },
  { code: 'TIMETABLE_MANAGE', module: 'timetable', description: 'Create and update class timetables' },
  { code: 'TIMETABLE_VIEW', module: 'timetable', description: 'View class timetables' },
  { code: 'SUBJECT_MANAGE', module: 'academics', description: 'Manage school subjects' },
  { code: 'EXAM_MANAGE', module: 'academics', description: 'Manage exam terms, assessments, and grade scales' },
  { code: 'MARKS_ENTER', module: 'academics', description: 'Enter exam marks and academic updates' },
  { code: 'MARKS_VIEW', module: 'academics', description: 'View exam marks and report cards' },
  { code: 'ANALYTICS_VIEW', module: 'analytics', description: 'View authorized analytics dashboards and charts' },
  { code: 'BILLING_VIEW', module: 'billing', description: 'View authorized billing dashboards, student fees, and payment history' },
  { code: 'BILLING_MANAGE', module: 'billing', description: 'Manage fee structures, student fee records, and manual payment entries' },
  { code: 'BILLING_REPORT_VIEW', module: 'billing', description: 'View financial collection and outstanding fee reports' },
];

const BILLING_PERMISSION_CODES = ['BILLING_VIEW', 'BILLING_MANAGE', 'BILLING_REPORT_VIEW'];

const SCHOOL_PRINCIPAL_PERMISSIONS = PERMISSIONS.filter(
  (p) => p.code !== 'PLATFORM_SCHOOL_MANAGE' && !BILLING_PERMISSION_CODES.includes(p.code),
).map((p) => p.code);

const ROLE_DEFAULT_PERMISSIONS: Record<RoleCode, string[]> = {
  SUPER_ADMIN: PERMISSIONS.map((p) => p.code),
  PRINCIPAL: SCHOOL_PRINCIPAL_PERMISSIONS,
  SCHOOL_ADMIN: SCHOOL_PRINCIPAL_PERMISSIONS,
  VICE_PRINCIPAL: [
    'STUDENT_VIEW',
    'STUDENT_MANAGE',
    'STUDENT_PROMOTE',
    'PARENT_VIEW',
    'PARENT_MANAGE',
    'TEACHER_MANAGE',
    'STAFF_ASSIGN',
    'AUDIT_LOG_VIEW',
    'ANNOUNCEMENT_PUBLISH',
    'CIRCULAR_PUBLISH',
    'EVENT_MANAGE',
    'HOMEWORK_PUBLISH',
    'CLASS_UPDATE_PUBLISH',
    'PHOTO_UPLOAD',
    'MESSAGE_SEND',
    'ATTENDANCE_MARK',
    'ATTENDANCE_VIEW',
    'TIMETABLE_MANAGE',
    'TIMETABLE_VIEW',
    'SUBJECT_MANAGE',
    'EXAM_MANAGE',
    'MARKS_VIEW',
    'ANALYTICS_VIEW',
  ],
  SECRETARY: [
    'STUDENT_VIEW',
    'STUDENT_MANAGE',
    'PARENT_VIEW',
    'PARENT_MANAGE',
    'ATTENDANCE_VIEW',
    'TIMETABLE_VIEW',
    'MARKS_VIEW',
    'ANALYTICS_VIEW',
    'MESSAGE_SEND',
  ],
  BILLING_STAFF: [
    'BILLING_VIEW',
    'BILLING_MANAGE',
    'BILLING_REPORT_VIEW',
  ],
  TEACHER: [
    'STUDENT_VIEW',
    'ANNOUNCEMENT_PUBLISH',
    'ALERT_PUBLISH',
    'HOMEWORK_PUBLISH',
    'CLASS_UPDATE_PUBLISH',
    'PHOTO_UPLOAD',
    'MESSAGE_SEND',
    'ATTENDANCE_MARK',
    'ATTENDANCE_VIEW',
    'TIMETABLE_VIEW',
    'MARKS_ENTER',
    'MARKS_VIEW',
    'ANALYTICS_VIEW',
  ],
  PARENT: [
    'STUDENT_VIEW',
    'MESSAGE_SEND',
    'ATTENDANCE_VIEW',
    'TIMETABLE_VIEW',
    'MARKS_VIEW',
    'ANALYTICS_VIEW',
  ],
  STUDENT: [
    'STUDENT_VIEW',
    'ATTENDANCE_VIEW',
    'TIMETABLE_VIEW',
    'MARKS_VIEW',
    'ANALYTICS_VIEW',
  ],
};

const STANDARD_CLASSES = [
  { name: 'LKG', legacyName: null, displayOrder: 1 },
  { name: 'UKG', legacyName: null, displayOrder: 2 },
  { name: 'Class 1', legacyName: 'Grade 1', displayOrder: 3 },
  { name: 'Class 2', legacyName: 'Grade 2', displayOrder: 4 },
  { name: 'Class 3', legacyName: 'Grade 3', displayOrder: 5 },
  { name: 'Class 4', legacyName: 'Grade 4', displayOrder: 6 },
  { name: 'Class 5', legacyName: 'Grade 5', displayOrder: 7 },
  { name: 'Class 6', legacyName: 'Grade 6', displayOrder: 8 },
  { name: 'Class 7', legacyName: 'Grade 7', displayOrder: 9 },
  { name: 'Class 8', legacyName: 'Grade 8', displayOrder: 10 },
  { name: 'Class 9', legacyName: 'Grade 9', displayOrder: 11 },
  { name: 'Class 10', legacyName: 'Grade 10', displayOrder: 12 },
  { name: 'Class 11', legacyName: 'Grade 11', displayOrder: 13 },
  { name: 'Class 12', legacyName: 'Grade 12', displayOrder: 14 },
];

async function main() {
  console.log('Seeding School Communication database (Staff Hierarchy, RBAC & LKG-Class 12)...');

  const roleRecords: Record<RoleCode, string> = {} as Record<RoleCode, string>;
  const roleNames: Record<RoleCode, { name: string; description: string }> = {
    SUPER_ADMIN: { name: 'Platform Super Admin', description: 'Cross-tenant platform owner' },
    PRINCIPAL: { name: 'Principal', description: 'School Super Administrator with full school access (LKG-Class 12)' },
    SCHOOL_ADMIN: { name: 'School Administrator', description: 'Full school administrator role' },
    VICE_PRINCIPAL: { name: 'Vice Principal', description: 'Reports to Principal; manages LKG to Class 8 and monitors Secretaries 1-3' },
    SECRETARY: { name: 'Secretary Staff', description: 'Manages students, parents, and records within assigned classes' },
    BILLING_STAFF: { name: 'Billing Staff', description: 'Accesses only the Billing module for fee structures, collections, receipts, and reports' },
    TEACHER: { name: 'Teacher', description: 'Manages assigned sections, attendance, homework, and marks' },
    PARENT: { name: 'Parent', description: 'Views linked children profile, attendance, and academic progress' },
    STUDENT: { name: 'Student', description: 'Views own profile, timetable, homework, and marks' },
  };

  for (const code of Object.values(RoleCode)) {
    const role = await prisma.role.upsert({
      where: { code },
      update: { name: roleNames[code].name, description: roleNames[code].description },
      create: {
        code,
        name: roleNames[code].name,
        description: roleNames[code].description,
        isSystem: true,
      },
    });
    roleRecords[code] = role.id;
  }

  const permMap: Record<string, string> = {};
  for (const perm of PERMISSIONS) {
    const saved = await prisma.permission.upsert({
      where: { code: perm.code },
      update: { module: perm.module, description: perm.description },
      create: perm,
    });
    permMap[perm.code] = saved.id;
  }

  for (const [roleCode, codes] of Object.entries(ROLE_DEFAULT_PERMISSIONS) as Array<[RoleCode, string[]]>) {
    const roleId = roleRecords[roleCode];
    const desiredIds = codes.map((c) => permMap[c]);
    await prisma.rolePermission.deleteMany({
      where: { roleId, permissionId: { notIn: desiredIds } },
    });
    await prisma.rolePermission.createMany({
      data: desiredIds.map((permissionId) => ({ roleId, permissionId })),
      skipDuplicates: true,
    });
  }

  const defaultPinHash = await bcrypt.hash('1234', 10);
  const adminPasswordHash = await bcrypt.hash('Admin@123', 10);

  // Platform Super Admin
  const existingSuperAdmin = await prisma.user.findFirst({
    where: { schoolId: null, phone: '9999999999' },
  });
  if (!existingSuperAdmin) {
    await prisma.user.create({
      data: {
        schoolId: null,
        roleId: roleRecords.SUPER_ADMIN,
        phone: '9999999999',
        pinOrPasswordHash: adminPasswordHash,
        fullName: 'Platform Super Admin',
        email: 'superadmin@schoolcomm.local',
        isPreRegistered: true,
        isActive: true,
      },
    });
  }

  // Demo School
  const school = await prisma.school.upsert({
    where: { schoolCode: 'DEMO01' },
    update: {},
    create: {
      schoolCode: 'DEMO01',
      name: 'Green Valley Public School',
      primaryColor: '#0F294A',
      accentColor: '#D97706',
      contactPhone: '9940877778',
      contactEmail: 'office@greenvalley.edu.in',
      address: '42 Knowledge Park Road, Chennai 600001',
      subscriptionStatus: 'ACTIVE',
      subscriptionPlan: 'ANNUAL_5999',
      messagingBroadcastOnly: false,
      messagingStartHour: 7,
      messagingEndHour: 20,
      isActive: true,
    },
  });

  const academicYear = await prisma.academicYear.upsert({
    where: { schoolId_name: { schoolId: school.id, name: '2026-2027' } },
    update: { isCurrent: true },
    create: {
      schoolId: school.id,
      name: '2026-2027',
      startDate: new Date('2026-06-01'),
      endDate: new Date('2027-04-30'),
      isCurrent: true,
    },
  });

  // Grade Scales
  const defaultScales = [
    { gradeLabel: 'A+', minPercentage: 90, maxPercentage: 100, remarks: 'Outstanding' },
    { gradeLabel: 'A', minPercentage: 80, maxPercentage: 89.99, remarks: 'Excellent' },
    { gradeLabel: 'B+', minPercentage: 70, maxPercentage: 79.99, remarks: 'Very Good' },
    { gradeLabel: 'B', minPercentage: 60, maxPercentage: 69.99, remarks: 'Good' },
    { gradeLabel: 'C', minPercentage: 50, maxPercentage: 59.99, remarks: 'Satisfactory' },
    { gradeLabel: 'D', minPercentage: 35, maxPercentage: 49.99, remarks: 'Needs Improvement' },
    { gradeLabel: 'F', minPercentage: 0, maxPercentage: 34.99, remarks: 'Fail' },
  ];
  for (const scale of defaultScales) {
    await prisma.gradeScale.upsert({
      where: { schoolId_gradeLabel: { schoolId: school.id, gradeLabel: scale.gradeLabel } },
      update: scale,
      create: { schoolId: school.id, ...scale },
    });
  }

  // Principal (Dr. Sumathi) — upgrade role safely & create staff profile
  const principalUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543210' } },
    update: {
      roleId: roleRecords.PRINCIPAL,
      email: 'principal@greenvalley.edu.in',
      isActive: true,
      isPreRegistered: true,
    },
    create: {
      schoolId: school.id,
      roleId: roleRecords.PRINCIPAL,
      phone: '9876543210',
      pinOrPasswordHash: adminPasswordHash,
      fullName: 'Dr. Sumathi',
      email: 'principal@greenvalley.edu.in',
      isPreRegistered: true,
      isActive: true,
    },
  });

  const principalProfile = await prisma.staffProfile.upsert({
    where: { userId: principalUser.id },
    update: {
      designation: 'Principal',
      isTeacher: false,
      isActive: true,
    },
    create: {
      schoolId: school.id,
      userId: principalUser.id,
      employeeCode: 'PRIN-001',
      designation: 'Principal',
      qualification: 'Ph.D., M.Ed.',
      isTeacher: false,
      isActive: true,
    },
  });

  // Vice Principal reporting to Principal
  const vpUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543220' } },
    update: {
      roleId: roleRecords.VICE_PRINCIPAL,
      isActive: true,
      isPreRegistered: true,
    },
    create: {
      schoolId: school.id,
      roleId: roleRecords.VICE_PRINCIPAL,
      phone: '9876543220',
      pinOrPasswordHash: adminPasswordHash,
      fullName: 'Rajesh Menon',
      email: 'vp@greenvalley.edu.in',
      isPreRegistered: true,
      isActive: true,
    },
  });

  await prisma.staffProfile.upsert({
    where: { userId: vpUser.id },
    update: {
      reportsToId: principalProfile.id,
      isTeacher: false,
      isActive: true,
    },
    create: {
      schoolId: school.id,
      userId: vpUser.id,
      employeeCode: 'VP-001',
      designation: 'Vice Principal (LKG - Class 8)',
      qualification: 'M.Sc., M.Ed.',
      isTeacher: false,
      reportsToId: principalProfile.id,
      isActive: true,
    },
  });

  // Classes LKG to Class 12 — safely reconcile legacy "Grade X" names without duplicating or losing sections/students
  const classByName: Record<string, { id: string; name: string }> = {};
  for (const clsSpec of STANDARD_CLASSES) {
    const existingCanonical = await prisma.schoolClass.findUnique({
      where: { schoolId_name: { schoolId: school.id, name: clsSpec.name } },
    });

    if (existingCanonical) {
      const updated = await prisma.schoolClass.update({
        where: { id: existingCanonical.id },
        data: { displayOrder: clsSpec.displayOrder, isActive: true },
      });
      classByName[clsSpec.name] = updated;
    } else if (clsSpec.legacyName) {
      const existingLegacy = await prisma.schoolClass.findUnique({
        where: { schoolId_name: { schoolId: school.id, name: clsSpec.legacyName } },
      });
      if (existingLegacy) {
        const renamed = await prisma.schoolClass.update({
          where: { id: existingLegacy.id },
          data: { name: clsSpec.name, displayOrder: clsSpec.displayOrder, isActive: true },
        });
        classByName[clsSpec.name] = renamed;
      } else {
        const created = await prisma.schoolClass.create({
          data: {
            schoolId: school.id,
            name: clsSpec.name,
            displayOrder: clsSpec.displayOrder,
            isActive: true,
          },
        });
        classByName[clsSpec.name] = created;
      }
    } else {
      const created = await prisma.schoolClass.create({
        data: {
          schoolId: school.id,
          name: clsSpec.name,
          displayOrder: clsSpec.displayOrder,
          isActive: true,
        },
      });
      classByName[clsSpec.name] = created;
    }

    // Ensure every class has at least one section in the current academic year without modifying existing sections
    const existingSecCount = await prisma.section.count({
      where: { schoolId: school.id, classId: classByName[clsSpec.name].id, academicYearId: academicYear.id },
    });
    if (existingSecCount === 0) {
      await prisma.section.create({
        data: {
          schoolId: school.id,
          classId: classByName[clsSpec.name].id,
          academicYearId: academicYear.id,
          name: 'A',
        },
      });
    }
  }

  // Four Secretary Staff accounts with strict class ranges
  const secretaryConfigs = [
    {
      employeeCode: 'SEC-001',
      phone: '9876543221',
      fullName: 'Kavitha Nair',
      email: 'secretary1@greenvalley.edu.in',
      designation: 'Secretary Staff 1 (LKG - Class 1)',
      classNames: ['LKG', 'UKG', 'Class 1'],
    },
    {
      employeeCode: 'SEC-002',
      phone: '9876543222',
      fullName: 'Meenakshi Iyer',
      email: 'secretary2@greenvalley.edu.in',
      designation: 'Secretary Staff 2 (Classes 2 - 5)',
      classNames: ['Class 2', 'Class 3', 'Class 4', 'Class 5'],
    },
    {
      employeeCode: 'SEC-003',
      phone: '9876543223',
      fullName: 'Arun Kumar',
      email: 'secretary3@greenvalley.edu.in',
      designation: 'Secretary Staff 3 (Classes 6 - 8)',
      classNames: ['Class 6', 'Class 7', 'Class 8'],
    },
    {
      employeeCode: 'SEC-004',
      phone: '9876543224',
      fullName: 'Divya Krishnan',
      email: 'secretary4@greenvalley.edu.in',
      designation: 'Secretary Staff 4 (Classes 9 - 10)',
      classNames: ['Class 9', 'Class 10'],
    },
  ];

  for (const cfg of secretaryConfigs) {
    const secUser = await prisma.user.upsert({
      where: { schoolId_phone: { schoolId: school.id, phone: cfg.phone } },
      update: {
        roleId: roleRecords.SECRETARY,
        isActive: true,
        isPreRegistered: true,
      },
      create: {
        schoolId: school.id,
        roleId: roleRecords.SECRETARY,
        phone: cfg.phone,
        pinOrPasswordHash: adminPasswordHash,
        fullName: cfg.fullName,
        email: cfg.email,
        isPreRegistered: true,
        isActive: true,
      },
    });

    const secStaff = await prisma.staffProfile.upsert({
      where: { userId: secUser.id },
      update: {
        designation: cfg.designation,
        reportsToId: principalProfile.id,
        isTeacher: false,
        isActive: true,
      },
      create: {
        schoolId: school.id,
        userId: secUser.id,
        employeeCode: cfg.employeeCode,
        designation: cfg.designation,
        qualification: 'B.Com., Administration',
        isTeacher: false,
        reportsToId: principalProfile.id,
        isActive: true,
      },
    });

    for (const cName of cfg.classNames) {
      const targetClass = classByName[cName];
      if (targetClass) {
        await prisma.secretaryClassAssignment.upsert({
          where: { schoolId_classId: { schoolId: school.id, classId: targetClass.id } },
          update: { staffId: secStaff.id },
          create: {
            schoolId: school.id,
            staffId: secStaff.id,
            classId: targetClass.id,
          },
        });
      }
    }
  }

  // Billing Staff accounts (Sunil & Ram) — strict Billing-module-only access
  const billingStaffConfigs = [
    {
      phone: '9876543225',
      employeeCode: 'BILL-001',
      fullName: 'Sunil',
      email: 'sunil.billing@greenvalley.edu.in',
      designation: 'Billing Staff',
    },
    {
      phone: '9876543226',
      employeeCode: 'BILL-002',
      fullName: 'Ram',
      email: 'ram.billing@greenvalley.edu.in',
      designation: 'Billing Staff',
    },
  ];

  for (const cfg of billingStaffConfigs) {
    const billingUser = await prisma.user.upsert({
      where: { schoolId_phone: { schoolId: school.id, phone: cfg.phone } },
      update: {
        roleId: roleRecords.BILLING_STAFF,
        fullName: cfg.fullName,
        email: cfg.email,
        isActive: true,
        isPreRegistered: true,
      },
      create: {
        schoolId: school.id,
        roleId: roleRecords.BILLING_STAFF,
        phone: cfg.phone,
        pinOrPasswordHash: defaultPinHash,
        fullName: cfg.fullName,
        email: cfg.email,
        isPreRegistered: true,
        isActive: true,
      },
    });

    await prisma.staffProfile.upsert({
      where: { userId: billingUser.id },
      update: {
        employeeCode: cfg.employeeCode,
        designation: cfg.designation,
        reportsToId: principalProfile.id,
        isTeacher: false,
        isActive: true,
      },
      create: {
        schoolId: school.id,
        userId: billingUser.id,
        employeeCode: cfg.employeeCode,
        designation: cfg.designation,
        qualification: 'B.Com., Accounts',
        isTeacher: false,
        reportsToId: principalProfile.id,
        isActive: true,
      },
    });
  }

  // Reconcile any existing staff profiles without a manager to report to Principal
  await prisma.staffProfile.updateMany({
    where: {
      schoolId: school.id,
      id: { not: principalProfile.id },
      reportsToId: null,
    },
    data: { reportsToId: principalProfile.id },
  });

  // Subjects
  const math = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'MATH' } },
    update: { name: 'Mathematics', isActive: true },
    create: { schoolId: school.id, name: 'Mathematics', code: 'MATH' },
  });
  const science = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'SCI' } },
    update: { name: 'Science', isActive: true },
    create: { schoolId: school.id, name: 'Science', code: 'SCI' },
  });
  const english = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'ENG' } },
    update: { name: 'English', isActive: true },
    create: { schoolId: school.id, name: 'English', code: 'ENG' },
  });
  const tamil = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'TAMIL' } },
    update: { name: 'Tamil', isActive: true },
    create: { schoolId: school.id, name: 'Tamil', code: 'TAMIL' },
  });
  const social = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'SS' } },
    update: { name: 'Social Science', isActive: true },
    create: { schoolId: school.id, name: 'Social Science', code: 'SS' },
  });

  // Ensure all Teacher logins & staff profiles exist and report cleanly to Principal
  const teacherConfigs = [
    {
      phone: '9876543211',
      fullName: 'Anitha Krishnan',
      email: 'anitha.k@greenvalley.edu.in',
      employeeCode: 'TCH-001',
      designation: 'Senior Mathematics Teacher',
      qualification: 'M.Sc., B.Ed.',
    },
    {
      phone: '4567921265',
      fullName: 'Anu',
      email: 'anu.teacher@greenvalley.edu.in',
      employeeCode: 'EMP-921265',
      designation: 'Language & Class Teacher',
      qualification: 'M.A., B.Ed.',
    },
    {
      phone: '6789548123',
      fullName: 'Revathi M',
      email: 'revathi.m@greenvalley.edu.in',
      employeeCode: 'TCH-002',
      designation: 'Science Teacher',
      qualification: 'M.Sc., B.Ed.',
    },
    {
      phone: '8900435168',
      fullName: 'Meranda R',
      email: 'meranda.r@greenvalley.edu.in',
      employeeCode: 'TCH-003',
      designation: 'English & Senior Teacher',
      qualification: 'M.A., B.Ed.',
    },
    {
      phone: '9965137608',
      fullName: 'Pooja S',
      email: 'pooja.s@greenvalley.edu.in',
      employeeCode: 'TCH-004',
      designation: 'Subject & Foundation Teacher',
      qualification: 'B.Sc., B.Ed.',
    },
    {
      phone: '4567454569',
      fullName: 'Priya',
      email: 'priya.teacher@greenvalley.edu.in',
      employeeCode: 'TCH-005',
      designation: 'Social Science & Primary Teacher',
      qualification: 'M.A., B.Ed.',
    },
  ];

  const teacherUsersByPhone: Record<string, { id: string; fullName: string }> = {};
  const teacherProfilesByPhone: Record<string, { id: string; userId: string }> = {};

  for (const cfg of teacherConfigs) {
    const tUser = await prisma.user.upsert({
      where: { schoolId_phone: { schoolId: school.id, phone: cfg.phone } },
      update: {
        roleId: roleRecords.TEACHER,
        isActive: true,
        isPreRegistered: true,
      },
      create: {
        schoolId: school.id,
        roleId: roleRecords.TEACHER,
        phone: cfg.phone,
        pinOrPasswordHash: defaultPinHash,
        fullName: cfg.fullName,
        email: cfg.email,
        isPreRegistered: true,
        isActive: true,
      },
    });
    teacherUsersByPhone[cfg.phone] = tUser;

    const existingStaff = await prisma.staffProfile.findUnique({ where: { userId: tUser.id } });
    const tStaff = existingStaff
      ? await prisma.staffProfile.update({
          where: { id: existingStaff.id },
          data: {
            isTeacher: true,
            isActive: true,
            reportsToId: existingStaff.reportsToId ?? principalProfile.id,
          },
        })
      : await prisma.staffProfile.create({
          data: {
            schoolId: school.id,
            userId: tUser.id,
            employeeCode: cfg.employeeCode,
            designation: cfg.designation,
            qualification: cfg.qualification,
            isTeacher: true,
            reportsToId: principalProfile.id,
            isActive: true,
          },
        });
    teacherProfilesByPhone[cfg.phone] = { id: tStaff.id, userId: tUser.id };
  }

  const anithaUser = teacherUsersByPhone['9876543211'];
  const anithaStaff = teacherProfilesByPhone['9876543211'];
  const anuStaff = teacherProfilesByPhone['4567921265'];
  const revathiStaff = teacherProfilesByPhone['6789548123'];
  const merandaStaff = teacherProfilesByPhone['8900435168'];
  const poojaStaff = teacherProfilesByPhone['9965137608'];
  const priyaStaff = teacherProfilesByPhone['4567454569'];

  // Resolve active sections for all classes LKG to Class 12
  const getOrCreateSection = async (className: string, sectionName: string, classTeacherId?: string) => {
    const cls = classByName[className];
    const existing = await prisma.section.findUnique({
      where: {
        schoolId_classId_academicYearId_name: {
          schoolId: school.id,
          classId: cls.id,
          academicYearId: academicYear.id,
          name: sectionName,
        },
      },
    });
    if (existing) {
      if (classTeacherId && !existing.classTeacherId) {
        return prisma.section.update({
          where: { id: existing.id },
          data: { classTeacherId },
        });
      }
      return existing;
    }
    return prisma.section.create({
      data: {
        schoolId: school.id,
        classId: cls.id,
        academicYearId: academicYear.id,
        name: sectionName,
        ...(classTeacherId ? { classTeacherId } : {}),
      },
    });
  };

  const sectionLkgA = await getOrCreateSection('LKG', 'A', poojaStaff.id);
  const sectionUkgA = await getOrCreateSection('UKG', 'A', merandaStaff.id);
  const section1A = await getOrCreateSection('Class 1', 'A', priyaStaff.id);
  const section2A = await getOrCreateSection('Class 2', 'A');
  const section3B = await getOrCreateSection('Class 3', 'B', anuStaff.id);
  const section4A = await getOrCreateSection('Class 4', 'A');
  const section5A = await getOrCreateSection('Class 5', 'A', anithaStaff.id);
  const section6A = await getOrCreateSection('Class 6', 'A');
  const section7A = await getOrCreateSection('Class 7', 'A');
  const section8A = await getOrCreateSection('Class 8', 'A');
  const section9A = await getOrCreateSection('Class 9', 'A', revathiStaff.id);
  const section10A = await getOrCreateSection('Class 10', 'A');
  const section11A = await getOrCreateSection('Class 11', 'A');
  const section12A = await getOrCreateSection('Class 12', 'A');

  // Clean up any stale null-subject assignments so every teacher assignment shows a proper subject
  await prisma.staffAssignment.deleteMany({
    where: { schoolId: school.id, subjectId: null },
  });

  // Enforce at most one Class Teacher section per seeded teacher (reconcile any existing duplicate sections)
  const primaryClassTeacherSectionByStaff: Array<[string, string]> = [
    [poojaStaff.id, sectionLkgA.id],
    [merandaStaff.id, sectionUkgA.id],
    [priyaStaff.id, section1A.id],
    [anuStaff.id, section3B.id],
    [anithaStaff.id, section5A.id],
    [revathiStaff.id, section9A.id],
  ];
  for (const [staffId, primarySectionId] of primaryClassTeacherSectionByStaff) {
    await prisma.section.updateMany({
      where: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        classTeacherId: staffId,
        id: { not: primarySectionId },
      },
      data: { classTeacherId: null },
    });
    await prisma.staffAssignment.updateMany({
      where: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        staffId,
        sectionId: { not: primarySectionId },
        isClassTeacher: true,
      },
      data: { isClassTeacher: false },
    });
  }

  // Align Anitha's Class 3-B flag with Section 3-B's actual class teacher (Anu)
  if (section3B.classTeacherId && section3B.classTeacherId !== anithaStaff.id) {
    await prisma.staffAssignment.updateMany({
      where: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        staffId: anithaStaff.id,
        sectionId: section3B.id,
        isClassTeacher: true,
      },
      data: { isClassTeacher: false },
    });
  }

  const upsertStaffAssignment = async (
    staffId: string,
    sectionId: string,
    subjectId: string,
    isClassTeacher: boolean,
  ) => {
    await prisma.staffAssignment.upsert({
      where: {
        academicYearId_staffId_sectionId_subjectId: {
          academicYearId: academicYear.id,
          staffId,
          sectionId,
          subjectId,
        },
      },
      update: { isClassTeacher },
      create: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        staffId,
        sectionId,
        subjectId,
        isClassTeacher,
      },
    });
  };

  // Connect all 6 teachers across LKG - Class 12 (each teacher is Class Teacher for at most 1 section)
  const assignmentMatrix: Array<[string, string, string, boolean]> = [
    [poojaStaff.id, sectionLkgA.id, english.id, true],
    [anithaStaff.id, sectionLkgA.id, math.id, false],
    [anuStaff.id, sectionLkgA.id, tamil.id, false],
    [merandaStaff.id, sectionUkgA.id, english.id, true],
    [poojaStaff.id, sectionUkgA.id, math.id, false],
    [priyaStaff.id, section1A.id, social.id, true],
    [poojaStaff.id, section1A.id, english.id, false],
    [priyaStaff.id, section2A.id, science.id, false],
    [merandaStaff.id, section2A.id, english.id, false],
    [anuStaff.id, section3B.id, tamil.id, true],
    [anithaStaff.id, section3B.id, math.id, false],
    [poojaStaff.id, section3B.id, math.id, false],
    [merandaStaff.id, section3B.id, english.id, false],
    [priyaStaff.id, section3B.id, english.id, false],
    [revathiStaff.id, section3B.id, science.id, false],
    [anuStaff.id, section4A.id, tamil.id, false],
    [revathiStaff.id, section4A.id, science.id, false],
    [anithaStaff.id, section5A.id, math.id, true],
    [revathiStaff.id, section5A.id, science.id, false],
    [merandaStaff.id, section5A.id, english.id, false],
    [anuStaff.id, section6A.id, tamil.id, false],
    [poojaStaff.id, section6A.id, math.id, false],
    [priyaStaff.id, section7A.id, english.id, false],
    [anithaStaff.id, section7A.id, math.id, false],
    [revathiStaff.id, section8A.id, science.id, false],
    [anithaStaff.id, section8A.id, math.id, false],
    [revathiStaff.id, section9A.id, science.id, true],
    [priyaStaff.id, section9A.id, social.id, false],
    [merandaStaff.id, section10A.id, math.id, false],
    [revathiStaff.id, section10A.id, science.id, false],
    [merandaStaff.id, section11A.id, english.id, false],
    [anithaStaff.id, section12A.id, math.id, false],
  ];
  for (const [stId, secId, subId, isCt] of assignmentMatrix) {
    await upsertStaffAssignment(stId, secId, subId, isCt);
  }

  // Ensure primary parent & student login exist cleanly
  const parentUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543212' } },
    update: { roleId: roleRecords.PARENT, isActive: true, isPreRegistered: true },
    create: {
      schoolId: school.id,
      roleId: roleRecords.PARENT,
      phone: '9876543212',
      pinOrPasswordHash: defaultPinHash,
      fullName: 'Ramesh Subramanian',
      email: 'ramesh.s@example.com',
      isPreRegistered: true,
      isActive: true,
    },
  });

  const studentUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543213' } },
    update: { roleId: roleRecords.STUDENT, isActive: true, isPreRegistered: true },
    create: {
      schoolId: school.id,
      roleId: roleRecords.STUDENT,
      phone: '9876543213',
      pinOrPasswordHash: defaultPinHash,
      fullName: 'Aarav Ramesh',
      isPreRegistered: true,
      isActive: true,
    },
  });

  const ensureStudent = async (spec: {
    admissionNo: string;
    fullName: string;
    rollNo: string;
    gender: string;
    bloodGroup: string;
    sectionId: string;
    guardianPhone: string;
    userId?: string;
  }) => {
    const existing = await prisma.studentProfile.findUnique({
      where: { schoolId_admissionNo: { schoolId: school.id, admissionNo: spec.admissionNo } },
    });
    if (existing) {
      return prisma.studentProfile.update({
        where: { id: existing.id },
        data: {
          guardianPhone: existing.guardianPhone || spec.guardianPhone,
          ...(spec.userId && !existing.userId ? { userId: spec.userId } : {}),
          isActive: true,
          status: StudentStatus.ACTIVE,
        },
      });
    }
    return prisma.studentProfile.create({
      data: {
        schoolId: school.id,
        userId: spec.userId ?? null,
        admissionNo: spec.admissionNo,
        fullName: spec.fullName,
        rollNo: spec.rollNo,
        gender: spec.gender,
        bloodGroup: spec.bloodGroup,
        sectionId: spec.sectionId,
        academicYearId: academicYear.id,
        guardianPhone: spec.guardianPhone,
        status: StudentStatus.ACTIVE,
      },
    });
  };

  const ensureParentAndLink = async (spec: {
    phone: string;
    fullName: string;
    studentId: string;
    relationship?: RelationshipType;
  }) => {
    const pUser = await prisma.user.upsert({
      where: { schoolId_phone: { schoolId: school.id, phone: spec.phone } },
      update: { roleId: roleRecords.PARENT, isActive: true, isPreRegistered: true },
      create: {
        schoolId: school.id,
        roleId: roleRecords.PARENT,
        phone: spec.phone,
        pinOrPasswordHash: defaultPinHash,
        fullName: spec.fullName,
        isPreRegistered: true,
        isActive: true,
      },
    });

    await prisma.parentStudentLink.upsert({
      where: { parentUserId_studentId: { parentUserId: pUser.id, studentId: spec.studentId } },
      update: {},
      create: {
        schoolId: school.id,
        parentUserId: pUser.id,
        studentId: spec.studentId,
        relationship: spec.relationship ?? RelationshipType.FATHER,
        isPrimary: true,
      },
    });

    return pUser;
  };

  // Siblings for Ramesh Subramanian (9876543212) + student login (9876543213)
  const student1 = await ensureStudent({
    admissionNo: 'GV2026-001',
    fullName: 'Aarav Ramesh',
    rollNo: '01',
    gender: 'Male',
    bloodGroup: 'O+',
    sectionId: section5A.id,
    guardianPhone: '9876543212',
    userId: studentUser.id,
  });
  const student2 = await ensureStudent({
    admissionNo: 'GV2026-002',
    fullName: 'Diya Ramesh',
    rollNo: '08',
    gender: 'Female',
    bloodGroup: 'A+',
    sectionId: section3B.id,
    guardianPhone: '9876543212',
  });
  for (const stu of [student1, student2]) {
    await prisma.parentStudentLink.upsert({
      where: { parentUserId_studentId: { parentUserId: parentUser.id, studentId: stu.id } },
      update: {},
      create: {
        schoolId: school.id,
        parentUserId: parentUser.id,
        studentId: stu.id,
        relationship: RelationshipType.FATHER,
        isPrimary: true,
      },
    });
  }

  // Ensure existing DB student GV2026-003 (Srileka R) has guardianPhone set cleanly if missing
  await prisma.studentProfile.updateMany({
    where: { schoolId: school.id, admissionNo: 'GV2026-003', guardianPhone: null },
    data: { guardianPhone: '7945612375' },
  });

  // LKG - A students (GV2026-005 .. GV2026-014) + connected Parent logins
  const lkgStudentsSpec = [
    { admissionNo: 'GV2026-005', fullName: 'Ananya Karthik', rollNo: '01', gender: 'Female', bloodGroup: 'O+', parentPhone: '9840100001', parentName: 'Karthik Rajan' },
    { admissionNo: 'GV2026-006', fullName: 'Vihaan Suresh', rollNo: '02', gender: 'Male', bloodGroup: 'A+', parentPhone: '9840100002', parentName: 'Suresh Kumar' },
    { admissionNo: 'GV2026-007', fullName: 'Meera Natarajan', rollNo: '03', gender: 'Female', bloodGroup: 'B+', parentPhone: '9840100003', parentName: 'Natarajan V' },
    { admissionNo: 'GV2026-008', fullName: 'Reyansh Balaji', rollNo: '04', gender: 'Male', bloodGroup: 'AB+', parentPhone: '9840100004', parentName: 'Balaji R' },
    { admissionNo: 'GV2026-009', fullName: 'Kavya Subramanian', rollNo: '05', gender: 'Female', bloodGroup: 'O+', parentPhone: '9840100005', parentName: 'Subramanian S' },
    { admissionNo: 'GV2026-010', fullName: 'Aditya Venkatesh', rollNo: '06', gender: 'Male', bloodGroup: 'A+', parentPhone: '9840100006', parentName: 'Venkatesh M' },
    { admissionNo: 'GV2026-011', fullName: 'Niharika Prakash', rollNo: '07', gender: 'Female', bloodGroup: 'B+', parentPhone: '9840100007', parentName: 'Prakash K' },
    { admissionNo: 'GV2026-012', fullName: 'Siddharth Mohan', rollNo: '08', gender: 'Male', bloodGroup: 'O+', parentPhone: '9840100008', parentName: 'Mohan D' },
    { admissionNo: 'GV2026-013', fullName: 'Tanvi Rajagopal', rollNo: '09', gender: 'Female', bloodGroup: 'A+', parentPhone: '9840100009', parentName: 'Rajagopal P' },
    { admissionNo: 'GV2026-014', fullName: 'Pranav Aravind', rollNo: '10', gender: 'Male', bloodGroup: 'B+', parentPhone: '9840100010', parentName: 'Aravind N' },
  ];

  const lkgStudents = [];
  for (const spec of lkgStudentsSpec) {
    const stu = await ensureStudent({
      admissionNo: spec.admissionNo,
      fullName: spec.fullName,
      rollNo: spec.rollNo,
      gender: spec.gender,
      bloodGroup: spec.bloodGroup,
      sectionId: sectionLkgA.id,
      guardianPhone: spec.parentPhone,
    });
    lkgStudents.push(stu);
    await ensureParentAndLink({
      phone: stu.guardianPhone ?? spec.parentPhone,
      fullName: spec.parentName,
      studentId: stu.id,
      relationship: RelationshipType.FATHER,
    });
  }

  // Ensure every class (UKG, 2, 4, 6, 7, 8, 9, 10, 11, 12) + existing orphan parent logins (1234567890, 4567912357) have linked students
  const extraClassStudentsSpec = [
    { admissionNo: 'GV2026-015', fullName: 'Harini Sumathi', rollNo: '01', gender: 'Female', bloodGroup: 'O+', sectionId: sectionUkgA.id, parentPhone: '1234567890', parentName: 'Sumathi', rel: RelationshipType.MOTHER },
    { admissionNo: 'GV2026-016', fullName: 'Rohan Kanakamani', rollNo: '01', gender: 'Male', bloodGroup: 'A+', sectionId: section2A.id, parentPhone: '4567912357', parentName: 'Kanakamani', rel: RelationshipType.MOTHER },
    { admissionNo: 'GV2026-017', fullName: 'Nandini Raghu', rollNo: '01', gender: 'Female', bloodGroup: 'B+', sectionId: section4A.id, parentPhone: '9840100011', parentName: 'Raghu V', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-018', fullName: 'Karthikeya Arun', rollNo: '01', gender: 'Male', bloodGroup: 'O+', sectionId: section6A.id, parentPhone: '9840100012', parentName: 'Shankar M', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-019', fullName: 'Ishani Deepa', rollNo: '01', gender: 'Female', bloodGroup: 'AB+', sectionId: section7A.id, parentPhone: '9840100013', parentName: 'Deepa N', rel: RelationshipType.MOTHER },
    { admissionNo: 'GV2026-020', fullName: 'Vikramaditya S', rollNo: '01', gender: 'Male', bloodGroup: 'B+', sectionId: section8A.id, parentPhone: '9840100014', parentName: 'Senthil R', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-021', fullName: 'Aishwarya K', rollNo: '01', gender: 'Female', bloodGroup: 'A+', sectionId: section9A.id, parentPhone: '9840100015', parentName: 'Kumaran T', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-022', fullName: 'Pradeepan G', rollNo: '01', gender: 'Male', bloodGroup: 'O+', sectionId: section10A.id, parentPhone: '9840100016', parentName: 'Ganesan B', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-023', fullName: 'Divyashri M', rollNo: '01', gender: 'Female', bloodGroup: 'B+', sectionId: section11A.id, parentPhone: '9840100017', parentName: 'Murali K', rel: RelationshipType.FATHER },
    { admissionNo: 'GV2026-024', fullName: 'Siddharth Rao', rollNo: '01', gender: 'Male', bloodGroup: 'O+', sectionId: section12A.id, parentPhone: '9840100018', parentName: 'Rao V', rel: RelationshipType.FATHER },
  ];

  const extraStudentsByAdmission: Record<string, { id: string; sectionId: string; fullName: string }> = {};
  for (const spec of extraClassStudentsSpec) {
    const stu = await ensureStudent({
      admissionNo: spec.admissionNo,
      fullName: spec.fullName,
      rollNo: spec.rollNo,
      gender: spec.gender,
      bloodGroup: spec.bloodGroup,
      sectionId: spec.sectionId,
      guardianPhone: spec.parentPhone,
    });
    extraStudentsByAdmission[spec.admissionNo] = stu;
    await ensureParentAndLink({
      phone: stu.guardianPhone ?? spec.parentPhone,
      fullName: spec.parentName,
      studentId: stu.id,
      relationship: spec.rel,
    });
  }

  // Sync any existing Timetable entries so matching StaffAssignments always exist
  const existingTimetable = await prisma.timetableEntry.findMany({ where: { schoolId: school.id } });
  for (const tt of existingTimetable) {
    if (tt.teacherStaffId && tt.subjectId) {
      await upsertStaffAssignment(tt.teacherStaffId, tt.sectionId, tt.subjectId, false);
    }
  }

  // Ensure sample Timetable entries exist across classes
  const timetableSamples = [
    { sectionId: sectionLkgA.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: english.id, teacherStaffId: poojaStaff.id },
    { sectionId: sectionLkgA.id, dayOfWeek: DayOfWeek.MON, periodNo: 2, startTime: '09:45', endTime: '10:30', subjectId: math.id, teacherStaffId: anithaStaff.id },
    { sectionId: sectionUkgA.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: english.id, teacherStaffId: merandaStaff.id },
    { sectionId: section1A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: social.id, teacherStaffId: priyaStaff.id },
    { sectionId: section2A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: science.id, teacherStaffId: priyaStaff.id },
    { sectionId: section5A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: math.id, teacherStaffId: anithaStaff.id },
    { sectionId: section5A.id, dayOfWeek: DayOfWeek.MON, periodNo: 2, startTime: '09:45', endTime: '10:30', subjectId: science.id, teacherStaffId: revathiStaff.id },
    { sectionId: section5A.id, dayOfWeek: DayOfWeek.TUE, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: english.id, teacherStaffId: merandaStaff.id },
    { sectionId: section8A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: science.id, teacherStaffId: revathiStaff.id },
    { sectionId: section9A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: science.id, teacherStaffId: revathiStaff.id },
    { sectionId: section10A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: math.id, teacherStaffId: merandaStaff.id },
    { sectionId: section11A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: english.id, teacherStaffId: merandaStaff.id },
    { sectionId: section12A.id, dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: math.id, teacherStaffId: anithaStaff.id },
  ];
  for (const tt of timetableSamples) {
    await prisma.timetableEntry.upsert({
      where: {
        academicYearId_sectionId_dayOfWeek_periodNo: {
          academicYearId: academicYear.id,
          sectionId: tt.sectionId,
          dayOfWeek: tt.dayOfWeek,
          periodNo: tt.periodNo,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        ...tt,
      },
    });
  }

  // Announcements & notifications
  const existingAnnouncements = await prisma.announcement.count({ where: { schoolId: school.id } });
  if (existingAnnouncements === 0) {
    const ann = await prisma.announcement.create({
      data: {
        schoolId: school.id,
        createdById: principalUser.id,
        title: 'Welcome to Academic Year 2026-2027',
        body: 'School reopens on June 1st. Uniform and book distribution schedules are posted in Circulars.',
        kind: AnnouncementKind.ANNOUNCEMENT,
        priority: PriorityLevel.NORMAL,
        targetScope: TargetScope.ENTIRE_SCHOOL,
      },
    });
    await prisma.notification.create({
      data: {
        schoolId: school.id,
        recipientUserId: parentUser.id,
        title: ann.title,
        body: ann.body,
        category: 'ANNOUNCEMENT',
        priority: PriorityLevel.NORMAL,
        referenceType: 'ANNOUNCEMENT',
        referenceId: ann.id,
      },
    });
  }

  const existingEvents = await prisma.event.count({ where: { schoolId: school.id } });
  if (existingEvents === 0) {
    await prisma.event.createMany({
      data: [
        {
          schoolId: school.id,
          academicYearId: academicYear.id,
          title: 'Parent-Teacher Meeting (Term 1)',
          description: 'Review first-unit academic progress and attendance.',
          eventType: EventType.PTM,
          eventDate: new Date(Date.now() + 7 * 86400000),
          targetScope: TargetScope.ENTIRE_SCHOOL,
          createdById: principalUser.id,
        },
        {
          schoolId: school.id,
          academicYearId: academicYear.id,
          title: 'Annual Science Exhibition',
          description: 'Interactive student science models in the Main Auditorium.',
          eventType: EventType.EVENT,
          eventDate: new Date(Date.now() + 14 * 86400000),
          targetScope: TargetScope.ENTIRE_SCHOOL,
          createdById: principalUser.id,
        },
      ],
    });
  }

  // Ensure each key section has at least one Homework item
  const homeworkSeeds = [
    { sectionId: sectionLkgA.id, subjectId: english.id, teacherId: poojaStaff.id, title: 'Alphabet Phonics Picture Matching', instructions: 'Circle pictures matching letters A to F in workbook page 4.' },
    { sectionId: section1A.id, subjectId: social.id, teacherId: priyaStaff.id, title: 'My Family & Neighbourhood Drawing', instructions: 'Draw and label 3 places in your neighbourhood.' },
    { sectionId: section2A.id, subjectId: science.id, teacherId: priyaStaff.id, title: 'Parts of a Plant Worksheet', instructions: 'Label root, stem, leaf, and flower neatly in your science notebook.' },
    { sectionId: section3B.id, subjectId: tamil.id, teacherId: anuStaff.id, title: 'Uyir Ezhuthukkal Reading Practice', instructions: 'Write and read 5 simple Tamil words twice.' },
    { sectionId: section5A.id, subjectId: math.id, teacherId: anithaStaff.id, title: 'Fractions & Decimals Practice Sheet', instructions: 'Complete exercises 3.1 and 3.2 in your math notebook.' },
    { sectionId: section6A.id, subjectId: math.id, teacherId: poojaStaff.id, title: 'Integers & Number Line Worksheet', instructions: 'Solve questions 1 to 10 on page 24.' },
    { sectionId: section9A.id, subjectId: science.id, teacherId: revathiStaff.id, title: 'Laws of Motion Numerical Problems', instructions: 'Solve end-of-chapter problems 1 to 5.' },
  ];
  for (const hw of homeworkSeeds) {
    const exists = await prisma.homework.count({ where: { schoolId: school.id, sectionId: hw.sectionId } });
    if (exists === 0) {
      await prisma.homework.create({
        data: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          sectionId: hw.sectionId,
          subjectId: hw.subjectId,
          teacherId: hw.teacherId,
          title: hw.title,
          instructions: hw.instructions,
          assignedDate: new Date(),
          dueDate: new Date(Date.now() + 2 * 86400000),
          externalLinks: [],
        },
      });
    }
  }

  // Ensure Class Updates exist across active sections
  const classUpdateSeeds = [
    { sectionId: sectionLkgA.id, teacherId: poojaStaff.id, title: 'LKG Storytelling & Rhyme Circle', content: 'Students enjoyed phonics songs and colouring activities today.' },
    { sectionId: section1A.id, teacherId: priyaStaff.id, title: 'Class 1 Show & Tell Activity', content: 'Reminder to bring one favourite picture book tomorrow.' },
    { sectionId: section3B.id, teacherId: anuStaff.id, title: 'Class 3-B Science Model Preparation', content: 'Group activity sheets distributed for Friday lab demonstration.' },
    { sectionId: section5A.id, teacherId: anithaStaff.id, title: 'Class 5-A Mathematics Revision', content: 'Unit Test 1 revision checklist covered in class today.' },
    { sectionId: section6A.id, teacherId: anuStaff.id, title: 'Class 6 Library & Project Slot', content: 'Students selected topics for next week’s Tamil & Math project.' },
    { sectionId: section9A.id, teacherId: revathiStaff.id, title: 'Class 9 Science Lab Schedule', content: 'Physics practical lab begins Monday at 10:30 AM.' },
  ];
  for (const cu of classUpdateSeeds) {
    const exists = await prisma.classUpdate.count({ where: { schoolId: school.id, sectionId: cu.sectionId } });
    if (exists === 0) {
      await prisma.classUpdate.create({
        data: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          sectionId: cu.sectionId,
          teacherId: cu.teacherId,
          title: cu.title,
          content: cu.content,
        },
      });
    }
  }

  // Ensure today's attendance is populated for all active students (without overwriting existing marks for today)
  const now = new Date();
  const todayUtc = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const allActiveStudents = await prisma.studentProfile.findMany({
    where: { schoolId: school.id, isActive: true },
    select: { id: true, sectionId: true, academicYearId: true },
  });
  await prisma.attendanceRecord.createMany({
    data: allActiveStudents.map((stu, idx) => ({
      schoolId: school.id,
      academicYearId: stu.academicYearId,
      sectionId: stu.sectionId,
      studentId: stu.id,
      date: todayUtc,
      status: idx % 10 === 9 ? AttendanceStatus.ABSENT : AttendanceStatus.PRESENT,
      markedById: anithaUser.id,
    })),
    skipDuplicates: true,
  });

  // Exam term, assessments & marks across classes
  const term = await prisma.examTerm.upsert({
    where: {
      schoolId_academicYearId_termType_name: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        termType: ExamTermType.UNIT_TEST,
        name: 'Unit Test 1',
      },
    },
    update: {},
    create: {
      schoolId: school.id,
      academicYearId: academicYear.id,
      name: 'Unit Test 1',
      termType: ExamTermType.UNIT_TEST,
      startDate: new Date('2026-07-15'),
      endDate: new Date('2026-07-22'),
    },
  });

  const ensureAssessmentAndMark = async (
    sectionId: string,
    subjectId: string,
    title: string,
    stuId: string,
    marksObtained: number,
    remarks: string,
  ) => {
    const assessment = await prisma.assessment.upsert({
      where: {
        examTermId_sectionId_subjectId_title: {
          examTermId: term.id,
          sectionId,
          subjectId,
          title,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        examTermId: term.id,
        sectionId,
        subjectId,
        title,
        maxMarks: 100,
        passMarks: 35,
        examDate: new Date('2026-07-16'),
      },
    });
    await prisma.examMark.upsert({
      where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: stuId } },
      update: {},
      create: {
        schoolId: school.id,
        assessmentId: assessment.id,
        studentId: stuId,
        marksObtained,
        percentage: marksObtained,
        grade: marksObtained >= 90 ? 'A+' : marksObtained >= 80 ? 'A' : 'B+',
        isPassed: marksObtained >= 35,
        remarks,
        enteredById: anithaUser.id,
      },
    });
  };

  await ensureAssessmentAndMark(section5A.id, math.id, 'Unit Test 1 - Mathematics', student1.id, 92, 'Consistent problem-solving skills.');
  await ensureAssessmentAndMark(section3B.id, math.id, 'Unit Test 1 - Mathematics', student2.id, 88, 'Very good analytical work.');
  if (lkgStudents[0]) {
    await ensureAssessmentAndMark(sectionLkgA.id, english.id, 'Unit Test 1 - English', lkgStudents[0].id, 94, 'Excellent phonics recognition.');
  }
  const stuSiva = await prisma.studentProfile.findFirst({ where: { schoolId: school.id, admissionNo: 'GV202601-003' } });
  if (stuSiva) {
    await ensureAssessmentAndMark(section1A.id, social.id, 'Unit Test 1 - Social Science', stuSiva.id, 85, 'Participates actively in class.');
  }
  const assessmentMatrix: Array<[string, string, string, number, string]> = [
    ['GV2026-015', english.id, 'Unit Test 1 - English', 90, 'Cheerful participation.'],
    ['GV2026-016', science.id, 'Unit Test 1 - Science', 84, 'Curious and attentive.'],
    ['GV2026-017', tamil.id, 'Unit Test 1 - Tamil', 87, 'Neat handwriting.'],
    ['GV2026-018', math.id, 'Unit Test 1 - Mathematics', 89, 'Strong conceptual grasp.'],
    ['GV2026-019', english.id, 'Unit Test 1 - English', 91, 'Very articulate writing.'],
    ['GV2026-020', science.id, 'Unit Test 1 - Science', 86, 'Great lab observation.'],
    ['GV2026-021', science.id, 'Unit Test 1 - Science', 93, 'Consistent top performer.'],
    ['GV2026-022', math.id, 'Unit Test 1 - Mathematics', 88, 'Strong problem solving.'],
  ];
  for (const [admNo, subId, title, score, remarks] of assessmentMatrix) {
    const stu = extraStudentsByAdmission[admNo];
    if (stu) {
      await ensureAssessmentAndMark(stu.sectionId, subId, title, stu.id, score, remarks);
    }
  }

  // Ensure Academic Updates exist for key students
  const academicUpdateSeeds = [
    { studentId: student1.id, teacherId: anithaStaff.id, title: 'Unit Test 1 Progress Summary', summary: 'Strong analytical progress in Mathematics and Science.' },
    { studentId: student2.id, teacherId: anuStaff.id, title: 'Unit Test 1 Progress Summary', summary: 'Consistent performance in Tamil, English, and Math.' },
    ...(lkgStudents[0]
      ? [{ studentId: lkgStudents[0].id, teacherId: poojaStaff.id, title: 'Foundation Term Progress', summary: 'Excellent participation in phonics and number activities.' }]
      : []),
    ...(stuSiva
      ? [{ studentId: stuSiva.id, teacherId: priyaStaff.id, title: 'Class 1 Term Progress', summary: 'Good reading fluency and attentive classwork.' }]
      : []),
    ...(extraStudentsByAdmission['GV2026-018']
      ? [{ studentId: extraStudentsByAdmission['GV2026-018'].id, teacherId: anuStaff.id, title: 'Middle School Assessment Summary', summary: 'Well-prepared across Mathematics and Tamil.' }]
      : []),
    ...(extraStudentsByAdmission['GV2026-021']
      ? [{ studentId: extraStudentsByAdmission['GV2026-021'].id, teacherId: revathiStaff.id, title: 'High School Assessment Summary', summary: 'Very strong performance in Science practicals.' }]
      : []),
  ];
  for (const au of academicUpdateSeeds) {
    const exists = await prisma.academicUpdate.count({ where: { schoolId: school.id, studentId: au.studentId } });
    if (exists === 0) {
      await prisma.academicUpdate.create({
        data: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          studentId: au.studentId,
          examTermId: term.id,
          teacherId: au.teacherId,
          title: au.title,
          summary: au.summary,
        },
      });
    }
  }

  // Ensure sample Direct Message threads connect teachers and parents
  const ensureMessageThread = async (
    studentId: string,
    parentUserId: string,
    teacherUserId: string,
    body: string,
  ) => {
    const existing = await prisma.messageThread.findUnique({
      where: {
        schoolId_studentId_parentUserId_teacherUserId: {
          schoolId: school.id,
          studentId,
          parentUserId,
          teacherUserId,
        },
      },
    });
    if (!existing) {
      await prisma.messageThread.create({
        data: {
          schoolId: school.id,
          studentId,
          parentUserId,
          teacherUserId,
          messages: {
            create: {
              schoolId: school.id,
              senderUserId: teacherUserId,
              receiverUserId: parentUserId,
              body,
            },
          },
        },
      });
    }
  };
  await ensureMessageThread(
    student1.id,
    parentUser.id,
    teacherUsersByPhone['9876543211'].id,
    'Hello Ramesh, Aarav is doing very well in Mathematics Unit Test preparation.',
  );
  if (lkgStudents[0]) {
    const lkgParent0 = await prisma.user.findUnique({
      where: { schoolId_phone: { schoolId: school.id, phone: '9840100001' } },
    });
    if (lkgParent0) {
      await ensureMessageThread(
        lkgStudents[0].id,
        lkgParent0.id,
        teacherUsersByPhone['9965137608'].id,
        'Welcome to LKG-A! Please let me know if you have any questions about class activities.',
      );
    }
  }

  // Ensure FeeStructures exist for LKG and backfill missing FeeRecords cleanly without modifying existing ones
  const lkgClass = classByName['LKG'];
  const defaultTerms = [
    { feeCategory: 'Term - I', amount: 20000, dueDate: new Date('2026-07-06') },
    { feeCategory: 'Term - II', amount: 10000, dueDate: new Date('2026-11-09') },
    { feeCategory: 'Term - III', amount: 10000, dueDate: new Date('2027-02-08') },
  ];
  for (const fsSpec of defaultTerms) {
    await prisma.feeStructure.upsert({
      where: {
        schoolId_academicYearId_classId_feeCategory: {
          schoolId: school.id,
          academicYearId: academicYear.id,
          classId: lkgClass.id,
          feeCategory: fsSpec.feeCategory,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        classId: lkgClass.id,
        feeCategory: fsSpec.feeCategory,
        amount: fsSpec.amount,
        dueDate: fsSpec.dueDate,
        isActive: true,
      },
    });
  }

  const activeStructures = await prisma.feeStructure.findMany({
    where: { schoolId: school.id, academicYearId: academicYear.id, isActive: true },
    include: { schoolClass: { select: { name: true } } },
  });
  for (const fs of activeStructures) {
    const classStudents = await prisma.studentProfile.findMany({
      where: {
        schoolId: school.id,
        isActive: true,
        academicYearId: academicYear.id,
        section: { classId: fs.classId },
      },
      include: { section: { select: { name: true } } },
    });
    for (const stu of classStudents) {
      const existingFee = await prisma.feeRecord.findFirst({
        where: {
          schoolId: school.id,
          studentId: stu.id,
          academicYearId: academicYear.id,
          feeCategory: fs.feeCategory,
        },
        select: { id: true },
      });
      if (!existingFee) {
        await prisma.feeRecord.create({
          data: {
            schoolId: school.id,
            studentId: stu.id,
            feeStructureId: fs.id,
            admissionNo: stu.admissionNo,
            studentName: stu.fullName,
            classId: fs.classId,
            className: fs.schoolClass.name,
            sectionId: stu.sectionId,
            sectionName: stu.section.name,
            academicYearId: academicYear.id,
            academicYearName: academicYear.name,
            feeCategory: fs.feeCategory,
            totalFeeAmount: fs.amount,
            discountAmount: 0,
            finalFeeAmount: fs.amount,
            amountPaid: 0,
            balanceAmount: fs.amount,
            dueDate: fs.dueDate,
            createdById: principalUser.id,
          },
        });
      }
    }
  }

  console.log('Seed completed cleanly: All logins (Super Admin, Principal, Vice Principal, 4 Secretaries, Billing Staff, Teachers, Parents, Students) connected.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
