import { Injectable } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AttendanceStatus, RoleCode, TargetScope } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { isVicePrincipalAllowedClass, resolveEffectiveSchoolId, toDateOnly } from '@shared/utils';

@Injectable()
export class AdminDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(user: AuthUser) {
    const today = toDateOnly(new Date());

    if (user.role === RoleCode.SUPER_ADMIN) {
      const [totalSchools, activeSchools, totalUsers, totalStudents, schools] = await Promise.all([
        this.prisma.school.count(),
        this.prisma.school.count({ where: { isActive: true, subscriptionStatus: 'ACTIVE' } }),
        this.prisma.user.count({ where: { isActive: true } }),
        this.prisma.studentProfile.count({ where: { isActive: true } }),
        this.prisma.school.findMany({
          take: 8,
          orderBy: { createdAt: 'desc' },
          include: {
            _count: {
              select: {
                students: { where: { isActive: true } },
                users: { where: { isActive: true } },
                classes: true,
              },
            },
          },
        }),
      ]);

      const targetSchoolId = user.schoolId ?? schools[0]?.id;
      const schoolOverview = targetSchoolId
        ? await this.getSchoolAdminOverview(targetSchoolId, user.userId, today)
        : null;

      return {
        role: user.role,
        platformMetrics: {
          totalSchools,
          activeSchools,
          totalUsers,
          totalStudents,
        },
        schools,
        ...(schoolOverview ?? {}),
      };
    }

    const schoolId = resolveEffectiveSchoolId(user);
    const isVicePrincipal = user.role === RoleCode.VICE_PRINCIPAL;
    const allowedClassIds = isVicePrincipal ? (user.assignedClassIds ?? []) : null;
    const allowedSectionIds = isVicePrincipal ? user.assignedSectionIds : null;

    if (isVicePrincipal) {
      return this.getVicePrincipalSummary(schoolId, user, today, allowedClassIds ?? [], allowedSectionIds ?? []);
    }

    const schoolOverview = await this.getSchoolAdminOverview(schoolId, user.userId, today);

    return {
      role: user.role,
      ...schoolOverview,
    };
  }

  private async getSchoolAdminOverview(schoolId: string, userId: string, today: Date) {

    const [
      studentCount,
      parentCount,
      teacherCount,
      staffCount,
      classCount,
      sectionCount,
      todayAttendance,
      recentAnnouncements,
      upcomingEvents,
      unreadNotificationsCount,
      classes,
      principalStaff,
      vpStaff,
      secretaryStaffList,
      recentAuditLogs,
    ] = await Promise.all([
      this.prisma.studentProfile.count({ where: { schoolId, isActive: true } }),
      this.prisma.user.count({ where: { schoolId, isActive: true, role: { code: RoleCode.PARENT } } }),
      this.prisma.staffProfile.count({ where: { schoolId, isTeacher: true, isActive: true } }),
      this.prisma.staffProfile.count({ where: { schoolId, isActive: true } }),
      this.prisma.schoolClass.count({ where: { schoolId, isActive: true } }),
      this.prisma.section.count({ where: { schoolId, schoolClass: { isActive: true } } }),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId, date: today, student: { isActive: true } },
        select: { status: true },
      }),
      this.prisma.announcement.findMany({
        where: { schoolId },
        take: 5,
        orderBy: { publishedAt: 'desc' },
        include: { createdBy: { select: { fullName: true } } },
      }),
      this.prisma.event.findMany({
        where: { schoolId, eventDate: { gte: today } },
        take: 5,
        orderBy: { eventDate: 'asc' },
      }),
      this.prisma.notification.count({
        where: { schoolId, recipientUserId: userId, isRead: false },
      }),
      this.prisma.schoolClass.findMany({
        where: { schoolId, isActive: true },
        orderBy: { displayOrder: 'asc' },
        include: {
          secretaryAssignments: {
            include: {
              staff: {
                include: { user: { select: { id: true, fullName: true } } },
              },
            },
          },
          sections: {
            include: {
              classTeacher: { include: { user: { select: { id: true, fullName: true } } } },
              _count: { select: { students: { where: { isActive: true } } } },
            },
          },
        },
      }),
      this.prisma.staffProfile.findFirst({
        where: {
          schoolId,
          isActive: true,
          user: { isActive: true, role: { code: { in: [RoleCode.PRINCIPAL, RoleCode.SCHOOL_ADMIN] } } },
        },
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true } },
        },
      }),
      this.prisma.staffProfile.findFirst({
        where: { schoolId, isActive: true, user: { isActive: true, role: { code: RoleCode.VICE_PRINCIPAL } } },
        orderBy: { createdAt: 'asc' },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true } },
          reportsTo: { include: { user: { select: { fullName: true } } } },
        },
      }),
      this.prisma.staffProfile.findMany({
        where: { schoolId, isActive: true, user: { isActive: true, role: { code: RoleCode.SECRETARY } } },
        include: {
          user: { select: { id: true, fullName: true, phone: true, email: true } },
          secretaryClassAssignments: {
            include: {
              schoolClass: {
                select: {
                  id: true,
                  name: true,
                  displayOrder: true,
                  sections: {
                    select: {
                      _count: { select: { students: { where: { isActive: true } } } },
                    },
                  },
                },
              },
            },
            orderBy: { schoolClass: { displayOrder: 'asc' } },
          },
        },
        orderBy: { employeeCode: 'asc' },
      }),
      this.prisma.auditLog.findMany({
        where: { schoolId },
        take: 10,
        orderBy: { createdAt: 'desc' },
        include: {
          actorUser: { select: { id: true, fullName: true, role: { select: { code: true, name: true } } } },
          schoolClass: { select: { id: true, name: true } },
        },
      }),
    ]);

    const attCounts = this.computeAttendanceCounts(todayAttendance);
    const classStats = classes.map((cls) => {
      const stuCount = cls.sections.reduce((acc, s) => acc + s._count.students, 0);
      const secAssign = cls.secretaryAssignments[0];
      return {
        ...cls,
        studentCount: stuCount,
        assignedSecretary: secAssign
          ? {
              staffId: secAssign.staffId,
              employeeCode: secAssign.staff.employeeCode,
              fullName: secAssign.staff.user.fullName,
            }
          : null,
      };
    });

    return {
      counts: {
        studentCount,
        parentCount,
        teacherCount,
        staffCount,
        classCount,
        sectionCount,
        unreadNotificationsCount,
      },
      attendanceOverview: {
        date: today.toISOString().split('T')[0],
        ...attCounts,
        percentage:
          attCounts.total > 0
            ? Number((((attCounts.present + attCounts.late) / attCounts.total) * 100).toFixed(1))
            : 100,
      },
      classes: classStats,
      hierarchyOverview: {
        principal: principalStaff
          ? {
              id: principalStaff.id,
              userId: principalStaff.userId,
              employeeCode: principalStaff.employeeCode,
              fullName: principalStaff.user.fullName,
              phone: principalStaff.user.phone,
              email: principalStaff.user.email,
              designation: principalStaff.designation,
              qualification: principalStaff.qualification,
              scopeLabel: 'Entire School (LKG to Class 12)',
            }
          : null,
        vicePrincipal: vpStaff
          ? {
              id: vpStaff.id,
              userId: vpStaff.userId,
              employeeCode: vpStaff.employeeCode,
              fullName: vpStaff.user.fullName,
              phone: vpStaff.user.phone,
              email: vpStaff.user.email,
              designation: vpStaff.designation,
              qualification: vpStaff.qualification,
              reportsToName: vpStaff.reportsTo?.user?.fullName ?? null,
              scopeLabel: 'LKG to Class 8',
            }
          : null,
        secretaries: secretaryStaffList.map((sec) => {
          const assignedClasses = sec.secretaryClassAssignments.map((a) => ({
            id: a.schoolClass.id,
            name: a.schoolClass.name,
            studentCount: a.schoolClass.sections.reduce((sum, s) => sum + s._count.students, 0),
          }));
          return {
            id: sec.id,
            userId: sec.userId,
            employeeCode: sec.employeeCode,
            fullName: sec.user.fullName,
            phone: sec.user.phone,
            designation: sec.designation,
            assignedClasses,
            studentCount: assignedClasses.reduce((sum, c) => sum + c.studentCount, 0),
          };
        }),
      },
      recentAuditLogs,
      recentAnnouncements,
      upcomingEvents,
    };
  }

  private async getVicePrincipalSummary(
    schoolId: string,
    user: AuthUser,
    today: Date,
    allowedClassIds: string[],
    allowedSectionIds: string[],
  ) {
    const classIdFilter = allowedClassIds.length ? allowedClassIds : ['__none__'];
    const sectionIdFilter = allowedSectionIds.length ? allowedSectionIds : ['__none__'];

    const [
      studentCount,
      parentRows,
      teacherProfiles,
      classes,
      todayAttendance,
      recentAnnouncements,
      upcomingEvents,
      unreadNotificationsCount,
      secretaries,
    ] = await Promise.all([
      this.prisma.studentProfile.count({
        where: { schoolId, isActive: true, sectionId: { in: sectionIdFilter } },
      }),
      this.prisma.parentStudentLink.findMany({
        where: {
          schoolId,
          student: { isActive: true, sectionId: { in: sectionIdFilter } },
          parentUser: { isActive: true },
        },
        select: { parentUserId: true },
        distinct: ['parentUserId'],
      }),
      this.prisma.staffProfile.findMany({
        where: {
          schoolId,
          isActive: true,
          isTeacher: true,
          OR: [
            { staffAssignments: { some: { sectionId: { in: sectionIdFilter } } } },
            { classTeacherSections: { some: { id: { in: sectionIdFilter } } } },
          ],
        },
        select: { id: true },
      }),
      this.prisma.schoolClass.findMany({
        where: { schoolId, isActive: true, id: { in: classIdFilter } },
        orderBy: { displayOrder: 'asc' },
        include: {
          secretaryAssignments: {
            include: {
              staff: { include: { user: { select: { id: true, fullName: true } } } },
            },
          },
          sections: {
            include: {
              classTeacher: { include: { user: { select: { id: true, fullName: true } } } },
              _count: { select: { students: { where: { isActive: true } } } },
            },
          },
        },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId, date: today, sectionId: { in: sectionIdFilter }, student: { isActive: true } },
        select: { status: true },
      }),
      this.prisma.announcement.findMany({
        where: {
          schoolId,
          OR: [
            { targetScope: TargetScope.ENTIRE_SCHOOL },
            { targetScope: TargetScope.CLASS_SECTION, targets: { some: { sectionId: { in: sectionIdFilter } } } },
          ],
        },
        take: 5,
        orderBy: { publishedAt: 'desc' },
        include: { createdBy: { select: { fullName: true } } },
      }),
      this.prisma.event.findMany({
        where: {
          schoolId,
          eventDate: { gte: today },
          OR: [{ targetScope: TargetScope.ENTIRE_SCHOOL }, { sectionId: { in: sectionIdFilter } }],
        },
        take: 5,
        orderBy: { eventDate: 'asc' },
      }),
      this.prisma.notification.count({
        where: { schoolId, recipientUserId: user.userId, isRead: false },
      }),
      this.prisma.staffProfile.findMany({
        where: { schoolId, isActive: true, user: { isActive: true, role: { code: RoleCode.SECRETARY } } },
        include: {
          user: { select: { id: true, fullName: true, phone: true } },
          secretaryClassAssignments: {
            include: {
              schoolClass: {
                select: {
                  id: true,
                  name: true,
                  displayOrder: true,
                  sections: {
                    select: {
                      _count: { select: { students: { where: { isActive: true } } } },
                    },
                  },
                },
              },
            },
            orderBy: { schoolClass: { displayOrder: 'asc' } },
          },
        },
        orderBy: { employeeCode: 'asc' },
      }),
    ]);

    const monitoredSecretaries = secretaries.filter((sec) => {
      const assigned = sec.secretaryClassAssignments.map((a) => a.schoolClass);
      return assigned.length > 0 && assigned.every((c) => isVicePrincipalAllowedClass(c));
    });

    const monitoredSecretaryUserIds = monitoredSecretaries.map((s) => s.userId);
    const recentAuditLogs = monitoredSecretaryUserIds.length
      ? await this.prisma.auditLog.findMany({
          where: {
            schoolId,
            actorRole: RoleCode.SECRETARY,
            actorUserId: { in: monitoredSecretaryUserIds },
            OR: [{ classId: null }, { classId: { in: classIdFilter } }],
          },
          take: 10,
          orderBy: { createdAt: 'desc' },
          include: {
            actorUser: { select: { id: true, fullName: true, role: { select: { code: true, name: true } } } },
            schoolClass: { select: { id: true, name: true } },
          },
        })
      : [];

    const attCounts = this.computeAttendanceCounts(todayAttendance);
    const classStats = classes.map((cls) => {
      const stuCount = cls.sections.reduce((acc, s) => acc + s._count.students, 0);
      const secAssign = cls.secretaryAssignments[0];
      return {
        ...cls,
        studentCount: stuCount,
        assignedSecretary: secAssign
          ? {
              staffId: secAssign.staffId,
              employeeCode: secAssign.staff.employeeCode,
              fullName: secAssign.staff.user.fullName,
            }
          : null,
      };
    });

    return {
      role: user.role,
      scopeLabel: 'LKG to Class 8',
      counts: {
        studentCount,
        parentCount: parentRows.length,
        teacherCount: teacherProfiles.length,
        classCount: classes.length,
        sectionCount: classes.reduce((acc, c) => acc + c.sections.length, 0),
        unreadNotificationsCount,
      },
      attendanceOverview: {
        date: today.toISOString().split('T')[0],
        ...attCounts,
        percentage:
          attCounts.total > 0
            ? Number((((attCounts.present + attCounts.late) / attCounts.total) * 100).toFixed(1))
            : 100,
      },
      classes: classStats,
      hierarchyOverview: {
        secretaries: monitoredSecretaries.map((sec) => {
          const assignedClasses = sec.secretaryClassAssignments.map((a) => ({
            id: a.schoolClass.id,
            name: a.schoolClass.name,
            studentCount: a.schoolClass.sections.reduce((sum, s) => sum + s._count.students, 0),
          }));
          return {
            id: sec.id,
            userId: sec.userId,
            employeeCode: sec.employeeCode,
            fullName: sec.user.fullName,
            phone: sec.user.phone,
            designation: sec.designation,
            assignedClasses,
            studentCount: assignedClasses.reduce((sum, c) => sum + c.studentCount, 0),
          };
        }),
      },
      recentAuditLogs,
      recentAnnouncements,
      upcomingEvents,
    };
  }

  private computeAttendanceCounts(records: Array<{ status: string }>) {
    const attCounts = { present: 0, absent: 0, late: 0, leave: 0, total: records.length };
    for (const a of records) {
      if (a.status === AttendanceStatus.PRESENT) attCounts.present += 1;
      else if (a.status === AttendanceStatus.ABSENT) attCounts.absent += 1;
      else if (a.status === AttendanceStatus.LATE) attCounts.late += 1;
      else if (a.status === AttendanceStatus.LEAVE) attCounts.leave += 1;
    }
    return attCounts;
  }
}
