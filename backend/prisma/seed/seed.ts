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
  { code: 'STAFF_HIERARCHY_MANAGE', module: 'staff', description: 'Manage Vice Principal, Coordinator, and class assignments' },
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
    VICE_PRINCIPAL: { name: 'Vice Principal', description: 'Reports to Principal; manages LKG to Class 8 and monitors Coordinators 1-3' },
    SECRETARY: { name: 'Coordinator', description: 'Manages students, parents, and records within assigned classes' },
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

  // Four Coordinator accounts with strict class ranges
  const secretaryConfigs = [
    {
      employeeCode: 'SEC-001',
      phone: '9876543221',
      fullName: 'Kavitha Nair',
      email: 'secretary1@greenvalley.edu.in',
      designation: 'Coordinator 1 (LKG - Class 1)',
      classNames: ['LKG', 'UKG', 'Class 1'],
    },
    {
      employeeCode: 'SEC-002',
      phone: '9876543222',
      fullName: 'Meenakshi Iyer',
      email: 'secretary2@greenvalley.edu.in',
      designation: 'Coordinator 2 (Classes 2 - 5)',
      classNames: ['Class 2', 'Class 3', 'Class 4', 'Class 5'],
    },
    {
      employeeCode: 'SEC-003',
      phone: '9876543223',
      fullName: 'Arun Kumar',
      email: 'secretary3@greenvalley.edu.in',
      designation: 'Coordinator 3 (Classes 6 - 8)',
      classNames: ['Class 6', 'Class 7', 'Class 8'],
    },
    {
      employeeCode: 'SEC-004',
      phone: '9876543224',
      fullName: 'Divya Krishnan',
      email: 'secretary4@greenvalley.edu.in',
      designation: 'Coordinator 4 (Classes 9 - 10)',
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

  // Ensure existing Teacher, Parent, Student sample records exist
  const teacherUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543211' } },
    update: {},
    create: {
      schoolId: school.id,
      roleId: roleRecords.TEACHER,
      phone: '9876543211',
      pinOrPasswordHash: defaultPinHash,
      fullName: 'Anitha Krishnan',
      email: 'anitha.k@greenvalley.edu.in',
      isPreRegistered: true,
      isActive: true,
    },
<<<<<<< Updated upstream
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
=======
  });

>>>>>>> Stashed changes
  const parentUser = await prisma.user.upsert({
    where: { schoolId_phone: { schoolId: school.id, phone: '9876543212' } },
    update: {},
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
    update: {},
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

  const teacherProfile = await prisma.staffProfile.upsert({
    where: { userId: teacherUser.id },
    update: {},
    create: {
      schoolId: school.id,
      userId: teacherUser.id,
      employeeCode: 'TCH-001',
      designation: 'Senior Mathematics Teacher',
      qualification: 'M.Sc., B.Ed.',
      isTeacher: true,
      reportsToId: principalProfile.id,
    },
  });

  const class5 = classByName['Class 5'];
  const class3 = classByName['Class 3'];

  const section5A = await prisma.section.upsert({
    where: {
      schoolId_classId_academicYearId_name: {
        schoolId: school.id,
        classId: class5.id,
        academicYearId: academicYear.id,
        name: 'A',
      },
    },
    update: {},
    create: {
      schoolId: school.id,
      classId: class5.id,
      academicYearId: academicYear.id,
      name: 'A',
      classTeacherId: teacherProfile.id,
    },
  });

  const section3B = await prisma.section.upsert({
    where: {
      schoolId_classId_academicYearId_name: {
        schoolId: school.id,
        classId: class3.id,
        academicYearId: academicYear.id,
        name: 'B',
      },
    },
    update: {},
    create: {
      schoolId: school.id,
      classId: class3.id,
      academicYearId: academicYear.id,
      name: 'B',
      classTeacherId: teacherProfile.id,
    },
  });

  // Subjects
  const math = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'MATH' } },
    update: {},
    create: { schoolId: school.id, name: 'Mathematics', code: 'MATH' },
  });
  const science = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'SCI' } },
    update: {},
    create: { schoolId: school.id, name: 'Science', code: 'SCI' },
  });
  const english = await prisma.subject.upsert({
    where: { schoolId_code: { schoolId: school.id, code: 'ENG' } },
    update: {},
    create: { schoolId: school.id, name: 'English', code: 'ENG' },
  });

  // Staff assignments
  for (const [sec, subj, isCt] of [
    [section5A.id, math.id, true],
    [section5A.id, science.id, false],
    [section3B.id, english.id, false],
  ] as const) {
    await prisma.staffAssignment.upsert({
      where: {
        academicYearId_staffId_sectionId_subjectId: {
          academicYearId: academicYear.id,
          staffId: teacherProfile.id,
          sectionId: sec,
          subjectId: subj,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        staffId: teacherProfile.id,
        sectionId: sec,
        subjectId: subj,
        isClassTeacher: isCt,
      },
    });
  }

  // Two siblings linked to the same parent
  const student1 = await prisma.studentProfile.upsert({
    where: { schoolId_admissionNo: { schoolId: school.id, admissionNo: 'GV2026-001' } },
    update: {},
    create: {
      schoolId: school.id,
      userId: studentUser.id,
      admissionNo: 'GV2026-001',
      fullName: 'Aarav Ramesh',
      rollNo: '01',
      gender: 'Male',
      bloodGroup: 'O+',
      sectionId: section5A.id,
      academicYearId: academicYear.id,
      guardianPhone: '9876543212',
      status: StudentStatus.ACTIVE,
    },
  });

  const student2 = await prisma.studentProfile.upsert({
    where: { schoolId_admissionNo: { schoolId: school.id, admissionNo: 'GV2026-002' } },
    update: {},
    create: {
      schoolId: school.id,
      admissionNo: 'GV2026-002',
      fullName: 'Diya Ramesh',
      rollNo: '08',
      gender: 'Female',
      bloodGroup: 'A+',
      sectionId: section3B.id,
      academicYearId: academicYear.id,
      guardianPhone: '9876543212',
      status: StudentStatus.ACTIVE,
    },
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

  // Timetable sample
  const timetableSeed = [
    { dayOfWeek: DayOfWeek.MON, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: math.id },
    { dayOfWeek: DayOfWeek.MON, periodNo: 2, startTime: '09:45', endTime: '10:30', subjectId: science.id },
    { dayOfWeek: DayOfWeek.TUE, periodNo: 1, startTime: '09:00', endTime: '09:45', subjectId: english.id },
  ];
  for (const tt of timetableSeed) {
    await prisma.timetableEntry.upsert({
      where: {
        academicYearId_sectionId_dayOfWeek_periodNo: {
          academicYearId: academicYear.id,
          sectionId: section5A.id,
          dayOfWeek: tt.dayOfWeek,
          periodNo: tt.periodNo,
        },
      },
      update: {},
      create: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        sectionId: section5A.id,
        teacherStaffId: teacherProfile.id,
        ...tt,
      },
    });
  }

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

  const existingHw = await prisma.homework.count({ where: { schoolId: school.id } });
  if (existingHw === 0) {
    await prisma.homework.create({
      data: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        sectionId: section5A.id,
        subjectId: math.id,
        teacherId: teacherProfile.id,
        title: 'Fractions & Decimals Practice Sheet',
        instructions: 'Complete exercises 3.1 and 3.2 in your math notebook.',
        assignedDate: new Date(),
        dueDate: new Date(Date.now() + 2 * 86400000),
        externalLinks: [{ label: 'Khan Academy Fractions', url: 'https://www.khanacademy.org/math/arithmetic/fraction-arithmetic' }],
      },
    });
  }

  const existingAtt = await prisma.attendanceRecord.count({ where: { schoolId: school.id } });
  if (existingAtt === 0) {
    await prisma.attendanceRecord.create({
      data: {
        schoolId: school.id,
        academicYearId: academicYear.id,
        sectionId: section5A.id,
        studentId: student1.id,
        date: new Date(),
        status: AttendanceStatus.PRESENT,
        markedById: teacherUser.id,
      },
    });
  }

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

  const assessment = await prisma.assessment.upsert({
    where: {
      examTermId_sectionId_subjectId_title: {
        examTermId: term.id,
        sectionId: section5A.id,
        subjectId: math.id,
        title: 'Unit Test 1 - Mathematics',
      },
    },
    update: {},
    create: {
      schoolId: school.id,
      examTermId: term.id,
      sectionId: section5A.id,
      subjectId: math.id,
      title: 'Unit Test 1 - Mathematics',
      maxMarks: 100,
      passMarks: 35,
      examDate: new Date('2026-07-16'),
    },
  });

<<<<<<< Updated upstream
  console.log('Seed completed cleanly: All logins (Super Admin, Principal, Vice Principal, 4 Coordinators, Billing Staff, Teachers, Parents, Students) connected.');
=======
  await prisma.examMark.upsert({
    where: { assessmentId_studentId: { assessmentId: assessment.id, studentId: student1.id } },
    update: {},
    create: {
      schoolId: school.id,
      assessmentId: assessment.id,
      studentId: student1.id,
      marksObtained: 92,
      percentage: 92,
      grade: 'A+',
      isPassed: true,
      remarks: 'Consistent problem-solving skills.',
      enteredById: teacherUser.id,
    },
  });

  console.log('Seed completed cleanly: Principal, Vice Principal, 4 Secretaries, Classes LKG-Class 12 initialized.');
>>>>>>> Stashed changes
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
