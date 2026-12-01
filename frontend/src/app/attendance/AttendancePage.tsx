import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Clock, Download, FileBarChart } from 'lucide-react';
import { CalendarDayMarker, MonthCalendar } from '@/components/calendars/MonthCalendar';
import { StatCard } from '@/components/cards/StatCard';
import { EmptyState } from '@/components/cards/EmptyState';
import { ErrorState } from '@/components/cards/ErrorState';
import { LoadingState } from '@/components/cards/LoadingState';
import { Button } from '@/components/common/Button';
import { StatusPill } from '@/components/common/StatusPill';
import { PageHeader } from '@/components/navigation/PageHeader';
import { DataTable } from '@/components/tables/DataTable';
import { useAuth, useNotifications, usePermissions } from '@/hooks';
import { getApiErrorMessage } from '@/services/api';
import { attendanceService } from '@/services/attendance.service';
import { studentsService } from '@/services/students.service';
import { AttendanceRosterItem, AttendanceStatus, ClassSection, StudentAttendanceResponse } from '@/types';
import { currentMonthKey, todayIsoDate } from '@/utils';

function sanitizePdfText(value: string): string {
  return value
    .replace(/[^\x20-\x7E]/g, '-')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function truncateText(value: string, maxLen: number): string {
  return value.length > maxLen ? `${value.slice(0, maxLen - 3)}...` : value;
}

function buildAttendanceReportPdf(params: {
  schoolName: string;
  month: string;
  sectionLabel: string;
  overallPercentage: number;
  totals: { present: number; absent: number; late: number; leave: number; halfDay?: number; total: number };
  students: Array<{
    admissionNo: string;
    fullName: string;
    sectionName: string;
    present: number;
    absent: number;
    halfDay?: number;
    late: number;
    percentage: number;
  }>;
}): Uint8Array {
  const encoder = new TextEncoder();
  const pagesContent: string[] = [];

  const drawText = (x: number, y: number, font: 'F1' | 'F2', size: number, text: string) =>
    `BT /${font} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${sanitizePdfText(text)}) Tj ET\n`;

  const drawHeader = (ops: string[], pageNum: number) => {
    ops.push(drawText(40, 795, 'F2', 16, params.schoolName));
    ops.push(
      drawText(
        40,
        776,
        'F1',
        10.5,
        `Attendance Report | Month: ${params.month} | Section: ${params.sectionLabel} | Page ${pageNum}`,
      ),
    );
    ops.push(
      drawText(
        40,
        758,
        'F1',
        10,
        `Overall Attendance: ${params.overallPercentage}%  |  Present: ${params.totals.present}  |  Absent: ${params.totals.absent}  |  Half Day: ${params.totals.halfDay ?? 0}  |  Late/Leave: ${params.totals.late + params.totals.leave}`,
      ),
    );
    ops.push('0.8 w 40 746 m 555 746 l S\n');
    ops.push(drawText(40, 728, 'F2', 9.5, 'Adm #'));
    ops.push(drawText(118, 728, 'F2', 9.5, 'Student Name'));
    ops.push(drawText(270, 728, 'F2', 9.5, 'Section'));
    ops.push(drawText(364, 728, 'F2', 9.5, 'Present'));
    ops.push(drawText(414, 728, 'F2', 9.5, 'Absent'));
    ops.push(drawText(460, 728, 'F2', 9.5, 'HalfDay'));
    ops.push(drawText(512, 728, 'F2', 9.5, 'Rate'));
    ops.push('0.5 w 40 720 m 555 720 l S\n');
  };

  let pageNum = 1;
  let ops: string[] = [];
  drawHeader(ops, pageNum);
  let y = 702;

  if (params.students.length === 0) {
    ops.push(drawText(40, y, 'F1', 10, 'No attendance records found for this selection.'));
  } else {
    for (const s of params.students) {
      if (y < 60) {
        ops.push(drawText(40, 32, 'F1', 8, `Generated on ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`));
        pagesContent.push(ops.join(''));
        pageNum += 1;
        ops = [];
        drawHeader(ops, pageNum);
        y = 702;
      }

      ops.push(drawText(40, y, 'F1', 9.5, truncateText(s.admissionNo, 12)));
      ops.push(drawText(118, y, 'F1', 9.5, truncateText(s.fullName, 24)));
      ops.push(drawText(270, y, 'F1', 9.5, truncateText(s.sectionName, 15)));
      ops.push(drawText(370, y, 'F1', 9.5, String(s.present)));
      ops.push(drawText(420, y, 'F1', 9.5, String(s.absent)));
      ops.push(drawText(468, y, 'F1', 9.5, String(s.halfDay ?? 0)));
      ops.push(drawText(512, y, 'F2', 9.5, `${s.percentage}%`));
      ops.push(`0.2 w 40 ${y - 5} m 555 ${y - 5} l S\n`);
      y -= 18;
    }
  }

  ops.push(drawText(40, 32, 'F1', 8, `Generated on ${new Date().toISOString().slice(0, 16).replace('T', ' ')}`));
  pagesContent.push(ops.join(''));

  const pageIds = pagesContent.map((_, idx) => 5 + idx * 2);
  const objects: Array<{ id: number; body: string }> = [
    { id: 1, body: '<< /Type /Catalog /Pages 2 0 R >>' },
    { id: 2, body: `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>` },
    { id: 3, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>' },
    { id: 4, body: '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>' },
  ];

  pagesContent.forEach((streamStr, idx) => {
    const pageObjId = 5 + idx * 2;
    const contentObjId = 6 + idx * 2;
    const streamBytes = encoder.encode(streamStr);
    objects.push({
      id: pageObjId,
      body: `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`,
    });
    objects.push({
      id: contentObjId,
      body: `<< /Length ${streamBytes.length} >>\nstream\n${streamStr}\nendstream`,
    });
  });

  const chunks: Uint8Array[] = [];
  let byteLength = 0;
  const pushStr = (str: string) => {
    const bytes = encoder.encode(str);
    chunks.push(bytes);
    byteLength += bytes.length;
  };

  pushStr('%PDF-1.4\n');
  const offsets: number[] = new Array(objects.length + 1).fill(0);
  for (const obj of objects) {
    offsets[obj.id] = byteLength;
    pushStr(`${obj.id} 0 obj\n${obj.body}\nendobj\n`);
  }

  const xrefOffset = byteLength;
  pushStr(`xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`);
  for (let i = 1; i <= objects.length; i += 1) {
    pushStr(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  }
  pushStr(`trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`);

  const merged = new Uint8Array(byteLength);
  let pos = 0;
  for (const c of chunks) {
    merged.set(c, pos);
    pos += c.length;
  }
  return merged;
}

export const AttendancePage: React.FC = () => {
  const { user, school, activeStudent } = useAuth();
  const { hasPermission } = usePermissions();
  const { showToast } = useNotifications();
  const canMark = hasPermission('ATTENDANCE_MARK');

  const [tab, setTab] = useState<'MARK' | 'HALFDAY' | 'REPORT' | 'CALENDAR'>(canMark ? 'MARK' : 'CALENDAR');
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [month, setMonth] = useState(currentMonthKey());
  const [reportMode, setReportMode] = useState<'DAILY' | 'MONTHLY'>('MONTHLY');
  const [reportDate, setReportDate] = useState(todayIsoDate());

  const [roster, setRoster] = useState<AttendanceRosterItem[]>([]);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [studentAttendance, setStudentAttendance] = useState<StudentAttendanceResponse | null>(null);
  const [report, setReport] = useState<{
    month: string;
    date?: string;
    overallPercentage: number;
    totals: { present: number; absent: number; late: number; leave: number; halfDay?: number; total: number };
    students: Array<{
      studentId: string;
      fullName: string;
      admissionNo: string;
      sectionName: string;
      present: number;
      absent: number;
      late: number;
      leave: number;
      halfDay?: number;
      total: number;
      percentage: number;
      absentDates?: string[];
      halfDayDates?: string[];
    }>;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const currentRosterKeyRef = React.useRef<string>('');

  useEffect(() => {
    if (canMark) {
      studentsService
        .listSections()
        .then((list) => {
          setSections(list);
          if (list[0]) setSectionId((prev) => prev || list[0].id);
        })
        .catch(() => {});
    }
  }, [canMark]);

  const loadTabData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      if ((tab === 'MARK' || tab === 'HALFDAY') && canMark) {
        if (!sectionId) {
          setRoster([]);
          setLoading(false);
          return;
        }

        const rosterKey = `${sectionId}_${date}`;
        // Preserve local roster edits when switching between Daily Marking and Half Day Leave tabs
        if (currentRosterKeyRef.current === rosterKey && roster.length > 0) {
          setLoading(false);
          return;
        }

        const res = await attendanceService.getRoster(sectionId, date);
        setRoster(res.students);
        setAlreadySubmitted(res.alreadySubmitted);
        currentRosterKeyRef.current = rosterKey;
      } else if (tab === 'REPORT' && canMark) {
        const queryParams =
          reportMode === 'DAILY'
            ? { sectionId: sectionId || undefined, date: reportDate }
            : { sectionId: sectionId || undefined, month };
        const res = await attendanceService.getReport(queryParams);

        // Normalize half day leaves so any leave is recognized as Half Day Leave
        const normalizedStudents = res.students.map((s) => {
          const halfDay = s.halfDay !== undefined && s.halfDay > 0 ? s.halfDay : s.leave || 0;
          const leave = s.halfDay !== undefined && s.halfDay > 0 ? s.leave || 0 : 0;
          const attended = s.present + s.late + halfDay * 0.5;
          const percentage = s.total > 0 ? Number(((attended / s.total) * 100).toFixed(1)) : 100;
          return {
            ...s,
            halfDay,
            leave,
            percentage,
          };
        });

        const halfDayTotal =
          res.totals.halfDay !== undefined && res.totals.halfDay > 0
            ? res.totals.halfDay
            : normalizedStudents.reduce((acc, curr) => acc + (curr.halfDay || 0), 0);
        const leaveTotal =
          res.totals.halfDay !== undefined && res.totals.halfDay > 0
            ? res.totals.leave
            : normalizedStudents.reduce((acc, curr) => acc + (curr.leave || 0), 0);
        const overallAttended = res.totals.present + res.totals.late + halfDayTotal * 0.5;
        const overallPercentage =
          res.totals.total > 0 ? Number(((overallAttended / res.totals.total) * 100).toFixed(1)) : 100;

        setReport({
          ...res,
          overallPercentage,
          totals: {
            ...res.totals,
            halfDay: halfDayTotal,
            leave: leaveTotal,
          },
          students: normalizedStudents,
        });
      } else if (activeStudent?.id) {
        const res = await attendanceService.getStudentAttendance(activeStudent.id, month);
        const halfDay =
          res.overallSummary.halfDay !== undefined && res.overallSummary.halfDay > 0
            ? res.overallSummary.halfDay
            : res.overallSummary.leave || 0;
        const leave =
          res.overallSummary.halfDay !== undefined && res.overallSummary.halfDay > 0
            ? res.overallSummary.leave
            : 0;
        const attended = res.overallSummary.present + res.overallSummary.late + halfDay * 0.5;
        const percentage =
          res.overallSummary.totalMarked > 0
            ? Number(((attended / res.overallSummary.totalMarked) * 100).toFixed(1))
            : 100;
        setStudentAttendance({
          ...res,
          overallSummary: {
            ...res.overallSummary,
            halfDay,
            leave,
            percentage,
          },
        });
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tab, canMark, sectionId, date, month, reportMode, reportDate, activeStudent?.id, roster.length]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  // Helper to detect if a student has half day leave set and which session
  const getHalfDaySession = (remarks?: string | null, status?: AttendanceStatus): 'FN' | 'AN' | null => {
    const text = (remarks || '').toLowerCase();
    if (text.includes('12:30 to 4:30') || text.includes('afternoon') || text.includes('an') || text.includes('4:30')) return 'AN';
    if (text.includes('9:30') || text.includes('morning') || text.includes('fn')) return 'FN';
    if (text.includes('half_day') || text.includes('half day')) return 'FN';
    if (status === 'LEAVE') return 'FN';
    return null;
  };

  const updateStudentStatus = (studentId: string, status: AttendanceStatus) => {
    const nextRoster = roster.map((r) =>
      r.studentId === studentId ? { ...r, status, remarks: status === 'LEAVE' ? r.remarks : '' } : r,
    );
    setRoster(nextRoster);

    // Auto-save in background
    if (sectionId && date) {
      void attendanceService
        .markBulk({
          sectionId,
          date,
          records: nextRoster.map((r) => ({
            studentId: r.studentId,
            status: r.status,
            remarks: r.remarks || undefined,
          })),
        })
        .catch(() => {});
    }
  };

  const toggleHalfDay = (studentId: string, sessionTime: '9:30 to 12:30' | '12:30 to 4:30') => {
    const targetCode = sessionTime === '9:30 to 12:30' ? 'FN' : 'AN';
    const nextRoster = roster.map((stu) => {
      if (stu.studentId !== studentId) return stu;
      const currentSession = getHalfDaySession(stu.remarks, stu.status);

      if (currentSession === targetCode) {
        // Unselect half day leave -> reset to PRESENT
        return { ...stu, status: 'PRESENT' as AttendanceStatus, remarks: '' };
      } else {
        // Select half day leave
        return {
          ...stu,
          status: 'LEAVE' as AttendanceStatus,
          remarks: `HALF_DAY: ${sessionTime}`,
        };
      }
    });

    setRoster(nextRoster);

    // Auto-save in background to keep backend and daily marking in sync
    if (sectionId && date) {
      void attendanceService
        .markBulk({
          sectionId,
          date,
          records: nextRoster.map((r) => ({
            studentId: r.studentId,
            status: r.status,
            remarks: r.remarks || undefined,
          })),
        })
        .then(() => {
          setAlreadySubmitted(true);
        })
        .catch(() => {});
    }
  };

  const handleSubmitBulk = async () => {
    if (!sectionId) return;
    setSubmitting(true);
    try {
      const res = await attendanceService.markBulk({
        sectionId,
        date,
        records: roster.map((r) => ({ studentId: r.studentId, status: r.status, remarks: r.remarks || undefined })),
      });
      showToast(
        'success',
        `Attendance saved for ${res.savedCount} students. ${res.absenceAlertsSent} absence alert(s) sent.`,
      );
      setAlreadySubmitted(true);
    } catch (err) {
      showToast('error', getApiErrorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadPdf = () => {
    if (!report) return;
    const selectedSection = sections.find((s) => s.id === sectionId);
    const sectionLabel = selectedSection
      ? `${selectedSection.schoolClass?.name ?? ''} - ${selectedSection.name}`
      : 'All Sections';
    const periodLabel = reportMode === 'DAILY' ? reportDate : month;

    const pdfBytes = buildAttendanceReportPdf({
      schoolName: school?.name ?? 'School Communication',
      month: periodLabel,
      sectionLabel,
      overallPercentage: report.overallPercentage,
      totals: report.totals,
      students: report.students,
    });

    const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-report-${periodLabel}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast('success', `Downloaded attendance-report-${periodLabel}.pdf`);
  };

  const calendarMarkers: CalendarDayMarker[] = [
    ...(studentAttendance?.records.map((r) => {
      const isHalfDay = r.remarks?.includes('HALF_DAY') || (r.status === 'LEAVE' && r.remarks?.includes('12:30'));
      const sessionText = r.remarks?.includes('9:30') ? '9:30-12:30' : r.remarks?.includes('12:30') ? '12:30-4:30' : '';
      return {
        dateIso: r.date.slice(0, 10),
        label: isHalfDay ? `Half Day (${sessionText || 'Leave'})` : r.status,
        tone: (isHalfDay
          ? 'warning'
          : r.status === 'PRESENT'
            ? 'success'
            : r.status === 'ABSENT'
              ? 'danger'
              : r.status === 'LATE'
                ? 'warning'
                : 'info') as CalendarDayMarker['tone'],
      };
    }) ?? []),
    ...(studentAttendance?.holidays.map((h) => ({
      dateIso: h.eventDate.slice(0, 10),
      label: `Holiday: ${h.title}`,
      tone: 'info' as const,
    })) ?? []),
  ];

  return (
    <div>
      <PageHeader
        title="Attendance"
        subtitle={
          canMark
            ? 'Fast daily marking (defaults to Present), half day leave tracking, and comprehensive attendance reports'
            : 'Monthly attendance calendar and overall attendance percentage'
        }
        actions={
          canMark && (
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <Button
                variant={tab === 'MARK' ? 'primary' : 'outline'}
                onClick={() => {
                  if (!sectionId && sections[0]) setSectionId(sections[0].id);
                  setTab('MARK');
                }}
              >
                <CheckSquare size={16} /> Daily Marking
              </Button>
              <Button
                variant={tab === 'HALFDAY' ? 'primary' : 'outline'}
                onClick={() => {
                  if (!sectionId && sections[0]) setSectionId(sections[0].id);
                  setTab('HALFDAY');
                }}
              >
                <Clock size={16} /> Half Day Leave
              </Button>
              <Button variant={tab === 'REPORT' ? 'primary' : 'outline'} onClick={() => setTab('REPORT')}>
                <FileBarChart size={16} /> Attendance Reports
              </Button>
            </div>
          )
        }
      />

      {canMark && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center' }}>
          <select className="select" style={{ width: 'auto', minWidth: 200 }} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
            {tab === 'REPORT' && <option value="">All Sections</option>}
            {sections.map((sec) => (
              <option key={sec.id} value={sec.id}>
                {sec.schoolClass?.name} - {sec.name}
              </option>
            ))}
          </select>
          {tab === 'MARK' || tab === 'HALFDAY' ? (
            <input type="date" className="input" style={{ width: 'auto' }} value={date} onChange={(e) => setDate(e.target.value)} />
          ) : (
            <>
              <div style={{ display: 'inline-flex', borderRadius: 6, border: '1px solid var(--border-color)', overflow: 'hidden' }}>
                <button
                  type="button"
                  style={{
                    padding: '6px 12px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: reportMode === 'DAILY' ? 'var(--primary-color, #1e3a8a)' : '#f8fafc',
                    color: reportMode === 'DAILY' ? '#ffffff' : '#475569',
                    border: 'none',
                    transition: 'all 0.15s ease',
                  }}
                  onClick={() => setReportMode('DAILY')}
                >
                  Daily (By Date)
                </button>
                <button
                  type="button"
                  style={{
                    padding: '6px 12px',
                    fontSize: '0.82rem',
                    fontWeight: 600,
                    cursor: 'pointer',
                    background: reportMode === 'MONTHLY' ? 'var(--primary-color, #1e3a8a)' : '#f8fafc',
                    color: reportMode === 'MONTHLY' ? '#ffffff' : '#475569',
                    border: 'none',
                    borderLeft: '1px solid var(--border-color)',
                    transition: 'all 0.15s ease',
                  }}
                  onClick={() => setReportMode('MONTHLY')}
                >
                  Monthly Summary
                </button>
              </div>

              {reportMode === 'DAILY' ? (
                <input
                  type="date"
                  className="input"
                  style={{ width: 'auto' }}
                  value={reportDate}
                  onChange={(e) => setReportDate(e.target.value)}
                />
              ) : (
                <input
                  type="month"
                  className="input"
                  style={{ width: 'auto' }}
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              )}

              <Button
                variant="accent"
                style={{ marginLeft: 'auto' }}
                onClick={handleDownloadPdf}
                disabled={loading || !report}
              >
                <Download size={16} /> Download PDF
              </Button>
            </>
          )}
        </div>
      )}

      {!canMark && (
        <div className="card" style={{ marginBottom: 16, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
          <input type="month" className="input" style={{ width: 'auto' }} value={month} onChange={(e) => setMonth(e.target.value)} />
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <StatusPill status="PRESENT" />
            <StatusPill status="ABSENT" />
            <StatusPill status="LATE" />
            <StatusPill status="LEAVE" />
            <StatusPill status="HOLIDAY" />
          </div>
        </div>
      )}

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={loadTabData} />
      ) : tab === 'MARK' && canMark ? (
        roster.length === 0 ? (
          <EmptyState title="No students in selected section" />
        ) : (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>{roster.length} Students</strong>{' '}
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  • {alreadySubmitted ? 'Already submitted (tap emoji to update)' : 'Defaulted to Present — tap the yellow smiley emoji to mark Absent'}
                </span>
              </div>
              <Button variant="accent" onClick={handleSubmitBulk} disabled={submitting}>
                {submitting ? 'Submitting...' : 'Submit Attendance'}
              </Button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {roster.map((stu) => {
                const halfDaySession = getHalfDaySession(stu.remarks, stu.status);
                const isHalfDay = halfDaySession !== null;
                const isAbsent = stu.status === 'ABSENT';

                return (
                  <div
                    key={stu.studentId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: isHalfDay ? '#e2e8f0' : isAbsent ? '#fef2f2' : 'var(--bg-muted)',
                      border: isHalfDay ? '2px solid #94a3b8' : isAbsent ? '1px solid #fecaca' : '1px solid transparent',
                      boxShadow: isHalfDay ? '0 1px 3px rgba(0, 0, 0, 0.08)' : 'none',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong style={{ color: isHalfDay ? '#0f172a' : 'inherit' }}>{stu.fullName}</strong>
                        {isHalfDay && (
                          <span
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              background: '#cbd5e1',
                              color: '#0f172a',
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: '0.76rem',
                              fontWeight: 700,
                              border: '1px solid #94a3b8',
                            }}
                          >
                            🕒 Half Day Leave ({halfDaySession === 'FN' ? '9:30 to 12:30' : '12:30 to 4:30'})
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: isHalfDay ? '#334155' : 'var(--text-muted)' }}>
                        Roll #{stu.rollNo || '—'} • Adm #{stu.admissionNo}
                      </div>
                    </div>

                    {isHalfDay ? (
                      /* Half day leave: normal attendance turns grey */
                      <button
                        type="button"
                        onClick={() => {
                          updateStudentStatus(stu.studentId, 'PRESENT');
                          showToast('info', `Half-day leave cleared for ${stu.fullName}. Normal attendance restored.`);
                        }}
                        aria-label={`${stu.fullName} has Half Day Leave (${halfDaySession === 'FN' ? '9:30 to 12:30' : '12:30 to 4:30'}). Normal attendance is turned grey. Click to clear.`}
                        title={`Half Day Leave (${halfDaySession === 'FN' ? '9:30 to 12:30' : '12:30 to 4:30'}) active. Click to clear.`}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 44,
                          height: 44,
                          borderRadius: '50%',
                          border: '2px solid #64748b',
                          background: '#cbd5e1',
                          cursor: 'pointer',
                          padding: 0,
                          boxShadow: '0 0 0 3px rgba(100, 116, 139, 0.25)',
                          transition: 'transform 0.12s ease, background 0.15s ease',
                        }}
                      >
                        <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                          <circle cx="18" cy="18" r="16" fill="#64748B" />
                          <circle cx="12.5" cy="14" r="2.1" fill="#FFFFFF" />
                          <circle cx="23.5" cy="14" r="2.1" fill="#FFFFFF" />
                          <path
                            d="M11.5 22C13.2 24.5 22.8 24.5 24.5 22"
                            stroke="#FFFFFF"
                            strokeWidth="2.6"
                            strokeLinecap="round"
                          />
                        </svg>
                      </button>
                    ) : (
                      /* Normal Present / Absent button */
                      <button
                        type="button"
                        onClick={() => updateStudentStatus(stu.studentId, isAbsent ? 'PRESENT' : 'ABSENT')}
                        aria-label={isAbsent ? `${stu.fullName} is Absent — click to mark Present` : `${stu.fullName} is Present — click to mark Absent`}
                        title={isAbsent ? 'Absent (click to mark Present)' : 'Present (click to mark Absent)'}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          width: 44,
                          height: 44,
                          borderRadius: '50%',
                          border: isAbsent ? '2px solid #dc2626' : '2px solid #eab308',
                          background: isAbsent ? '#fee2e2' : '#fef9c3',
                          cursor: 'pointer',
                          padding: 0,
                          transition: 'transform 0.12s ease, background 0.15s ease',
                        }}
                      >
                        {isAbsent ? (
                          <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                            <circle cx="18" cy="18" r="16" fill="#EF4444" />
                            <circle cx="12.5" cy="14" r="2.1" fill="#FFFFFF" />
                            <circle cx="23.5" cy="14" r="2.1" fill="#FFFFFF" />
                            <path
                              d="M11.5 25C13.2 21.8 22.8 21.8 24.5 25"
                              stroke="#FFFFFF"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                            />
                          </svg>
                        ) : (
                          <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                            <circle cx="18" cy="18" r="16" fill="#FACC15" />
                            <circle cx="12.5" cy="14" r="2.1" fill="#713F12" />
                            <circle cx="23.5" cy="14" r="2.1" fill="#713F12" />
                            <path
                              d="M11.5 21.5C13.2 25.5 22.8 25.5 24.5 21.5"
                              stroke="#713F12"
                              strokeWidth="2.6"
                              strokeLinecap="round"
                            />
                          </svg>
                        )}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : tab === 'HALFDAY' && canMark ? (
        roster.length === 0 ? (
          <EmptyState title="No students in selected section" />
        ) : (
          <div className="card">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
              <div>
                <strong>{roster.length} Students</strong>{' '}
                <span style={{ fontSize: '0.84rem', color: 'var(--text-secondary)' }}>
                  • Select smiley for morning (9:30 to 12:30) or afternoon (12:30 to 4:30) half day leave
                </span>
              </div>
              <Button variant="accent" onClick={handleSubmitBulk} disabled={submitting}>
                {submitting ? 'Saving...' : 'Save Half Day Leaves'}
              </Button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {roster.map((stu) => {
                const session = getHalfDaySession(stu.remarks, stu.status);
                const isSession1 = session === 'FN';
                const isSession2 = session === 'AN';

                return (
                  <div
                    key={stu.studentId}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: session ? '#fef2f2' : 'var(--bg-muted)',
                      border: session ? '1px solid #fecaca' : '1px solid transparent',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <strong>{stu.fullName}</strong>
                        {session && (
                          <span
                            style={{
                              background: '#fee2e2',
                              color: '#b91c1c',
                              border: '1px solid #fecaca',
                              padding: '2px 8px',
                              borderRadius: 4,
                              fontSize: '0.74rem',
                              fontWeight: 600,
                            }}
                          >
                            Half Day Leave: {isSession1 ? '9:30 to 12:30' : '12:30 to 4:30'}
                          </span>
                        )}
                      </div>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Roll #{stu.rollNo || '—'} • Adm #{stu.admissionNo}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
                      {/* Slot 1: 9:30 to 12:30 */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: isSession1 ? '#dc2626' : '#854d0e',
                            background: isSession1 ? '#fee2e2' : '#fef9c3',
                            padding: '1px 6px',
                            borderRadius: 4,
                            border: isSession1 ? '1px solid #fca5a5' : '1px solid #fde047',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          9:30 to 12:30
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleHalfDay(stu.studentId, '9:30 to 12:30')}
                          aria-label={
                            isSession1
                              ? `${stu.fullName} has half-day leave for 9:30 to 12:30. Click to mark present.`
                              : `Mark half-day leave 9:30 to 12:30 for ${stu.fullName}`
                          }
                          title={
                            isSession1
                              ? 'Half day leave 9:30 to 12:30 (click to restore to present)'
                              : 'Present for 9:30 to 12:30 (click to mark half day leave)'
                          }
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 44,
                            height: 44,
                            borderRadius: '50%',
                            border: isSession1 ? '2px solid #dc2626' : '2px solid #eab308',
                            background: isSession1 ? '#fee2e2' : '#fef9c3',
                            cursor: 'pointer',
                            padding: 0,
                            boxShadow: isSession1 ? '0 0 0 3px rgba(239, 68, 68, 0.25)' : 'none',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {isSession1 ? (
                            /* Red Sad Emoji when clicked (leave) */
                            <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                              <circle cx="18" cy="18" r="16" fill="#EF4444" />
                              <circle cx="12.5" cy="14" r="2.1" fill="#FFFFFF" />
                              <circle cx="23.5" cy="14" r="2.1" fill="#FFFFFF" />
                              <path
                                d="M11.5 25C13.2 21.8 22.8 21.8 24.5 25"
                                stroke="#FFFFFF"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                              />
                            </svg>
                          ) : (
                            /* Default: Yellow Happy Smiley Emoji (present) */
                            <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                              <circle cx="18" cy="18" r="16" fill="#FACC15" />
                              <circle cx="12.5" cy="14" r="2.1" fill="#713F12" />
                              <circle cx="23.5" cy="14" r="2.1" fill="#713F12" />
                              <path
                                d="M11.5 21.5C13.2 25.5 22.8 25.5 24.5 21.5"
                                stroke="#713F12"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                        </button>
                      </div>

                      {/* Slot 2: 12:30 to 4:30 */}
                      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                        <span
                          style={{
                            fontSize: '0.72rem',
                            fontWeight: 700,
                            color: isSession2 ? '#dc2626' : '#854d0e',
                            background: isSession2 ? '#fee2e2' : '#fef9c3',
                            padding: '1px 6px',
                            borderRadius: 4,
                            border: isSession2 ? '1px solid #fca5a5' : '1px solid #fde047',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          12:30 to 4:30
                        </span>
                        <button
                          type="button"
                          onClick={() => toggleHalfDay(stu.studentId, '12:30 to 4:30')}
                          aria-label={
                            isSession2
                              ? `${stu.fullName} has half-day leave for 12:30 to 4:30. Click to mark present.`
                              : `Mark half-day leave 12:30 to 4:30 for ${stu.fullName}`
                          }
                          title={
                            isSession2
                              ? 'Half day leave 12:30 to 4:30 (click to restore to present)'
                              : 'Present for 12:30 to 4:30 (click to mark half day leave)'
                          }
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            width: 44,
                            height: 44,
                            borderRadius: '50%',
                            border: isSession2 ? '2px solid #dc2626' : '2px solid #eab308',
                            background: isSession2 ? '#fee2e2' : '#fef9c3',
                            cursor: 'pointer',
                            padding: 0,
                            boxShadow: isSession2 ? '0 0 0 3px rgba(239, 68, 68, 0.25)' : 'none',
                            transition: 'all 0.15s ease',
                          }}
                        >
                          {isSession2 ? (
                            /* Red Sad Emoji when clicked (leave) */
                            <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                              <circle cx="18" cy="18" r="16" fill="#EF4444" />
                              <circle cx="12.5" cy="14" r="2.1" fill="#FFFFFF" />
                              <circle cx="23.5" cy="14" r="2.1" fill="#FFFFFF" />
                              <path
                                d="M11.5 25C13.2 21.8 22.8 21.8 24.5 25"
                                stroke="#FFFFFF"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                              />
                            </svg>
                          ) : (
                            /* Default: Yellow Happy Smiley Emoji (present) */
                            <svg width="28" height="28" viewBox="0 0 36 36" fill="none" aria-hidden="true">
                              <circle cx="18" cy="18" r="16" fill="#FACC15" />
                              <circle cx="12.5" cy="14" r="2.1" fill="#713F12" />
                              <circle cx="23.5" cy="14" r="2.1" fill="#713F12" />
                              <path
                                d="M11.5 21.5C13.2 25.5 22.8 25.5 24.5 21.5"
                                stroke="#713F12"
                                strokeWidth="2.6"
                                strokeLinecap="round"
                              />
                            </svg>
                          )}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : tab === 'REPORT' && report ? (
        <>
          <div
            style={{
              fontSize: '0.84rem',
              color: reportMode === 'DAILY' ? '#1e3a8a' : '#0369a1',
              background: reportMode === 'DAILY' ? '#eff6ff' : '#f0f9ff',
              border: reportMode === 'DAILY' ? '1px solid #bfdbfe' : '1px solid #bae6fd',
              padding: '8px 14px',
              borderRadius: 6,
              marginBottom: 14,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span>📅</span>
            <span>
              {reportMode === 'DAILY' ? (
                <>
                  <strong>Single-Day Attendance ({reportDate})</strong> — Showing attendance for this date only (strictly 1 entry per student per day).
                </>
              ) : (
                <>
                  <strong>Monthly Cumulative Attendance ({month})</strong> — Sum of all marked dates this month. Switch to &ldquo;Daily (By Date)&rdquo; above to inspect single-day counts.
                </>
              )}
            </span>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 14,
              marginBottom: 16,
            }}
          >
            <StatCard label="Overall Attendance" value={`${report.overallPercentage}%`} accent />
            <StatCard label="Present Entries" value={report.totals.present} />
            <StatCard label="Absent Entries" value={report.totals.absent} />
            <StatCard label="Half Day Leaves" value={report.totals.halfDay ?? 0} />
            <StatCard label="Late / Full Leave" value={report.totals.late + report.totals.leave} />
          </div>
          <DataTable
            rows={report.students}
            rowKey={(s) => s.studentId}
            columns={[
              { key: 'adm', header: 'Admission #', render: (s) => s.admissionNo },
              { key: 'name', header: 'Student', render: (s) => <strong>{s.fullName}</strong> },
              { key: 'sec', header: 'Section', render: (s) => s.sectionName },
              { key: 'p', header: 'Present', render: (s) => s.present },
              {
                key: 'a',
                header: 'Absent',
                render: (s) => (
                  <div>
                    <span style={{ fontWeight: s.absent > 0 ? 600 : 400, color: s.absent > 0 ? '#dc2626' : 'inherit' }}>
                      {s.absent}
                    </span>
                    {reportMode === 'MONTHLY' && s.absentDates && s.absentDates.length > 0 && (
                      <div style={{ fontSize: '0.72rem', color: '#dc2626', fontWeight: 500 }}>
                        {s.absentDates.map((d) => d.slice(5)).join(', ')}
                      </div>
                    )}
                  </div>
                ),
              },
              {
                key: 'hd',
                header: 'Half Day',
                render: (s) => (
                  <div>
                    <span style={{ fontWeight: (s.halfDay ?? 0) > 0 ? 600 : 400, color: (s.halfDay ?? 0) > 0 ? '#b45309' : 'inherit' }}>
                      {s.halfDay ?? 0}
                    </span>
                    {reportMode === 'MONTHLY' && s.halfDayDates && s.halfDayDates.length > 0 && (
                      <div style={{ fontSize: '0.72rem', color: '#b45309', fontWeight: 500 }}>
                        {s.halfDayDates.map((d) => d.slice(5)).join(', ')}
                      </div>
                    )}
                  </div>
                ),
              },
              { key: 'l', header: 'Late / Full Leave', render: (s) => s.late + s.leave },
              { key: 'pct', header: 'Attendance %', render: (s) => <strong>{s.percentage}%</strong> },
            ]}
          />
        </>
      ) : studentAttendance ? (
        <>
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 14,
              marginBottom: 16,
            }}
          >
            <StatCard label="Overall Attendance" value={`${studentAttendance.overallSummary.percentage}%`} accent />
            <StatCard label="Present Days" value={studentAttendance.overallSummary.present} />
            <StatCard label="Absent Days" value={studentAttendance.overallSummary.absent} />
            <StatCard label="Half Day Leaves" value={studentAttendance.overallSummary.halfDay ?? 0} />
            <StatCard label="Late / Full Leave" value={studentAttendance.overallSummary.late + studentAttendance.overallSummary.leave} />
          </div>
          <MonthCalendar month={month} markers={calendarMarkers} />
        </>
      ) : (
        <EmptyState title="Select a student to view attendance" description={user?.role === 'PARENT' ? 'Choose a child from the top bar.' : undefined} />
      )}
    </div>
  );
};
