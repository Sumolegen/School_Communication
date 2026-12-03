import { Injectable } from '@nestjs/common';
import { PrismaService } from '@config/prisma.service';
import { AttendanceStatus, RoleCode, TargetScope } from '@shared/enums';
import { AuthUser } from '@shared/interfaces';
import { calculatePercentage, resolveEffectiveSchoolId, toDateOnly } from '@shared/utils';

@Injectable()
export class StaffDashboardService {
  constructor(private readonly prisma: PrismaService) {}

  async getSummary(user: AuthUser) {
    const schoolId = resolveEffectiveSchoolId(user);
    const today = toDateOnly(new Date());

    if (user.role === RoleCode.SECRETARY) {
      return this.getSecretarySummary(schoolId, user, today);
    }

    const sectionIds = user.assignedSectionIds;

    const [
      assignments,
      classTeacherSecs,
      todayAttendance,
      recentHomework,
      recentClassUpdates,
      upcomingEvents,
      unreadNotifications,
      unreadMessages,
    ] = await Promise.all([
      user.staffId
        ? this.prisma.staffAssignment.findMany({
            where: { schoolId, staffId: user.staffId },
            include: {
              section: {
                include: {
                  schoolClass: true,
                  _count: { select: { students: { where: { isActive: true } } } },
                },
              },
              subject: true,
            },
          })
        : [],
      user.staffId
        ? this.prisma.section.findMany({
            where: { schoolId, classTeacherId: user.staffId, schoolClass: { isActive: true } },
            include: {
              schoolClass: true,
              _count: { select: { students: { where: { isActive: true } } } },
            },
          })
        : [],
      sectionIds.length
        ? this.prisma.attendanceRecord.findMany({
            where: { schoolId, sectionId: { in: sectionIds }, date: today },
            select: { status: true, sectionId: true },
          })
        : [],
      sectionIds.length
        ? this.prisma.homework.findMany({
            where: { schoolId, sectionId: { in: sectionIds } },
            take: 5,
            orderBy: { createdAt: 'desc' },
            include: {
              section: { include: { schoolClass: true } },
              subject: true,
            },
          })
        : [],
      sectionIds.length
        ? this.prisma.classUpdate.findMany({
            where: { schoolId, sectionId: { in: sectionIds } },
            take: 5,
            orderBy: { createdAt: 'desc' },
            include: {
              section: { include: { schoolClass: true } },
            },
          })
        : [],
      this.prisma.event.findMany({
        where: { schoolId, eventDate: { gte: today } },
        take: 5,
        orderBy: { eventDate: 'asc' },
      }),
      this.prisma.notification.count({
        where: { schoolId, recipientUserId: user.userId, isRead: false },
      }),
      this.prisma.message.count({
        where: { schoolId, receiverUserId: user.userId, isRead: false },
      }),
    ]);

    const assignedClassesMap = new Map<
      string,
      { sectionId: string; label: string; studentCount: number; isClassTeacher: boolean }
    >();
    const assignedSubjectsMap = new Map<string, { subjectId: string; name: string; code: string }>();

    for (const sec of classTeacherSecs) {
      assignedClassesMap.set(sec.id, {
        sectionId: sec.id,
        label: `${sec.schoolClass.name} - ${sec.name}`,
        studentCount: sec._count.students,
        isClassTeacher: true,
      });
    }

    for (const a of assignments) {
      const existing = assignedClassesMap.get(a.sectionId);
      assignedClassesMap.set(a.sectionId, {
        sectionId: a.sectionId,
        label: `${a.section.schoolClass.name} - ${a.section.name}`,
        studentCount: a.section._count.students,
        isClassTeacher: Boolean(existing?.isClassTeacher || a.isClassTeacher),
      });
      if (a.subject) {
        assignedSubjectsMap.set(a.subject.id, {
          subjectId: a.subject.id,
          name: a.subject.name,
          code: a.subject.code,
        });
      }
    }

    const attCounts = { present: 0, absent: 0, late: 0, leave: 0, total: todayAttendance.length };
    for (const r of todayAttendance) {
      if (r.status === AttendanceStatus.PRESENT) attCounts.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) attCounts.absent += 1;
      else if (r.status === AttendanceStatus.LATE) attCounts.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) attCounts.leave += 1;
    }

    return {
      role: user.role,
      assignedClasses: Array.from(assignedClassesMap.values()),
      assignedSubjects: Array.from(assignedSubjectsMap.values()),
      dailyAttendance: {
        date: today.toISOString().split('T')[0],
        ...attCounts,
      },
      recentHomework,
      recentClassUpdates,
      upcomingEvents,
      unreadNotificationsCount: unreadNotifications,
      unreadMessagesCount: unreadMessages,
    };
  }

  private async getSecretarySummary(schoolId: string, user: AuthUser, today: Date) {
    const allowedClassIds = user.assignedClassIds ?? [];
    const allowedSectionIds = user.assignedSectionIds;
    const classIdFilter = allowedClassIds.length ? allowedClassIds : ['__none__'];
    const sectionIdFilter = allowedSectionIds.length ? allowedSectionIds : ['__none__'];

    const [
      classes,
      studentCount,
      parentRows,
      teachers,
      recentStudents,
      todayAttendance,
      examMarks,
      recentAssessments,
      upcomingEvents,
      unreadNotificationsCount,
      unreadMessagesCount,
    ] = await Promise.all([
      this.prisma.schoolClass.findMany({
        where: { schoolId, isActive: true, id: { in: classIdFilter } },
        orderBy: { displayOrder: 'asc' },
        include: {
          sections: {
            include: {
              classTeacher: { include: { user: { select: { id: true, fullName: true } } } },
              _count: { select: { students: { where: { isActive: true } } } },
            },
          },
        },
      }),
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
          user: { isActive: true, role: { code: RoleCode.TEACHER } },
          OR: [
            { staffAssignments: { some: { sectionId: { in: sectionIdFilter } } } },
            { classTeacherSections: { some: { id: { in: sectionIdFilter } } } },
          ],
        },
        include: {
          user: { select: { id: true, fullName: true, phone: true } },
          staffAssignments: {
            where: { sectionId: { in: sectionIdFilter } },
            include: { section: { include: { schoolClass: true } }, subject: true },
          },
          classTeacherSections: {
            where: { id: { in: sectionIdFilter } },
            include: { schoolClass: true },
          },
        },
      }),
      this.prisma.studentProfile.findMany({
        where: { schoolId, isActive: true, sectionId: { in: sectionIdFilter } },
        take: 10,
        orderBy: [{ createdAt: 'desc' }],
        include: {
          section: { include: { schoolClass: true } },
          parentLinks: {
            include: { parentUser: { select: { id: true, fullName: true, phone: true } } },
          },
        },
      }),
      this.prisma.attendanceRecord.findMany({
        where: { schoolId, date: today, sectionId: { in: sectionIdFilter }, student: { isActive: true } },
        select: { status: true },
      }),
      this.prisma.examMark.findMany({
        where: {
          schoolId,
          student: { isActive: true, sectionId: { in: sectionIdFilter } },
        },
        select: { marksObtained: true, assessment: { select: { maxMarks: true } } },
      }),
      this.prisma.assessment.findMany({
        where: { schoolId, sectionId: { in: sectionIdFilter } },
        take: 5,
        orderBy: { examDate: 'desc' },
        include: {
          subject: true,
          examTerm: true,
          section: { include: { schoolClass: true } },
        },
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
      this.prisma.message.count({
        where: { schoolId, receiverUserId: user.userId, isRead: false },
      }),
    ]);

    const attCounts = { present: 0, absent: 0, late: 0, leave: 0, total: todayAttendance.length };
    for (const r of todayAttendance) {
      if (r.status === AttendanceStatus.PRESENT) attCounts.present += 1;
      else if (r.status === AttendanceStatus.ABSENT) attCounts.absent += 1;
      else if (r.status === AttendanceStatus.LATE) attCounts.late += 1;
      else if (r.status === AttendanceStatus.LEAVE) attCounts.leave += 1;
    }

    const totalObtained = examMarks.reduce((acc, m) => acc + m.marksObtained, 0);
    const totalMax = examMarks.reduce((acc, m) => acc + m.assessment.maxMarks, 0);

    return {
      role: user.role,
      counts: {
        studentCount,
        parentCount: parentRows.length,
        teacherCount: teachers.length,
        classCount: classes.length,
        sectionCount: classes.reduce((acc, c) => acc + c.sections.length, 0),
        unreadNotificationsCount,
      },
      classes: classes.map((cls) => ({
        ...cls,
        studentCount: cls.sections.reduce((acc, s) => acc + s._count.students, 0),
      })),
      assignedTeachers: teachers.map((t) => ({
        id: t.id,
        employeeCode: t.employeeCode,
        fullName: t.user.fullName,
        phone: t.user.phone,
        designation: t.designation,
        assignments: t.staffAssignments.map((a) => ({
          sectionLabel: `${a.section.schoolClass.name} - ${a.section.name}`,
          subjectName: a.subject?.name ?? (a.isClassTeacher ? 'Class Teacher' : 'General'),
          isClassTeacher: a.isClassTeacher,
        })),
      })),
      recentStudents,
      dailyAttendance: {
        date: today.toISOString().split('T')[0],
        ...attCounts,
        percentage:
          attCounts.total > 0
            ? Number((((attCounts.present + attCounts.late) / attCounts.total) * 100).toFixed(1))
            : 100,
      },
      academicsSummary: {
        marksCount: examMarks.length,
        averagePercentage: totalMax > 0 ? calculatePercentage(totalObtained, totalMax) : 0,
        recentAssessments,
      },
      upcomingEvents,
      unreadNotificationsCount,
      unreadMessagesCount,
    };
  }
}
