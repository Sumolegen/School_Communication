import React, { useCallback, useEffect, useState } from 'react';
import { CheckSquare, Download, FileBarChart } from 'lucide-react';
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
  totals: { present: number; absent: number; late: number; leave: number; total: number };
  students: Array<{
    admissionNo: string;
    fullName: string;
    sectionName: string;
    present: number;
    absent: number;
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
        `Overall Attendance: ${params.overallPercentage}%  |  Present: ${params.totals.present}  |  Absent: ${params.totals.absent}  |  Late/Leave: ${params.totals.late + params.totals.leave}`,
      ),
    );
    ops.push('0.8 w 40 746 m 555 746 l S\n');
    ops.push(drawText(40, 728, 'F2', 9.5, 'Adm #'));
    ops.push(drawText(118, 728, 'F2', 9.5, 'Student Name'));
    ops.push(drawText(280, 728, 'F2', 9.5, 'Section'));
    ops.push(drawText(384, 728, 'F2', 9.5, 'Present'));
    ops.push(drawText(436, 728, 'F2', 9.5, 'Absent'));
    ops.push(drawText(482, 728, 'F2', 9.5, 'Late'));
    ops.push(drawText(518, 728, 'F2', 9.5, 'Rate'));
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

      ops.push(drawText(40, y, 'F1', 9.5, truncateText(s.admissionNo, 13)));
      ops.push(drawText(118, y, 'F1', 9.5, truncateText(s.fullName, 26)));
      ops.push(drawText(280, y, 'F1', 9.5, truncateText(s.sectionName, 17)));
      ops.push(drawText(392, y, 'F1', 9.5, String(s.present)));
      ops.push(drawText(444, y, 'F1', 9.5, String(s.absent)));
      ops.push(drawText(488, y, 'F1', 9.5, String(s.late)));
      ops.push(drawText(518, y, 'F2', 9.5, `${s.percentage}%`));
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

  const [tab, setTab] = useState<'MARK' | 'REPORT' | 'CALENDAR'>(canMark ? 'MARK' : 'CALENDAR');
  const [sections, setSections] = useState<ClassSection[]>([]);
  const [sectionId, setSectionId] = useState('');
  const [date, setDate] = useState(todayIsoDate());
  const [month, setMonth] = useState(currentMonthKey());

  const [roster, setRoster] = useState<AttendanceRosterItem[]>([]);
  const [alreadySubmitted, setAlreadySubmitted] = useState(false);
  const [studentAttendance, setStudentAttendance] = useState<StudentAttendanceResponse | null>(null);
  const [report, setReport] = useState<{
    overallPercentage: number;
    totals: { present: number; absent: number; late: number; leave: number; total: number };
    students: Array<{
      studentId: string;
      fullName: string;
      admissionNo: string;
      sectionName: string;
      present: number;
      absent: number;
      late: number;
      leave: number;
      total: number;
      percentage: number;
    }>;
  } | null>(null);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      if (tab === 'MARK' && canMark) {
        if (!sectionId) {
          setRoster([]);
          setLoading(false);
          return;
        }
        const res = await attendanceService.getRoster(sectionId, date);
        setRoster(res.students);
        setAlreadySubmitted(res.alreadySubmitted);
      } else if (tab === 'REPORT' && canMark) {
        const res = await attendanceService.getReport({ sectionId: sectionId || undefined, month });
        setReport(res);
      } else if (activeStudent?.id) {
        const res = await attendanceService.getStudentAttendance(activeStudent.id, month);
        setStudentAttendance(res);
      }
    } catch (err) {
      setError(getApiErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [tab, canMark, sectionId, date, month, activeStudent?.id]);

  useEffect(() => {
    void loadTabData();
  }, [loadTabData]);

  const updateStudentStatus = (studentId: string, status: AttendanceStatus) => {
    setRoster((prev) => prev.map((r) => (r.studentId === studentId ? { ...r, status } : r)));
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

    const pdfBytes = buildAttendanceReportPdf({
      schoolName: school?.name ?? 'School Communication',
      month,
      sectionLabel,
      overallPercentage: report.overallPercentage,
      totals: report.totals,
      students: report.students,
    });

    const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `attendance-report-${month}.pdf`;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
    showToast('success', `Downloaded attendance-report-${month}.pdf`);
  };

  const calendarMarkers: CalendarDayMarker[] = [
    ...(studentAttendance?.records.map((r) => ({
      dateIso: r.date.slice(0, 10),
      label: r.status,
      tone: (r.status === 'PRESENT'
        ? 'success'
        : r.status === 'ABSENT'
          ? 'danger'
          : r.status === 'LATE'
            ? 'warning'
            : 'info') as CalendarDayMarker['tone'],
    })) ?? []),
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
            ? 'Fast daily marking (defaults to Present) with automatic absence notifications'
            : 'Monthly attendance calendar and overall attendance percentage'
        }
        actions={
          canMark && (
            <>
              <Button
                variant={tab === 'MARK' ? 'primary' : 'outline'}
                onClick={() => {
                  if (!sectionId && sections[0]) setSectionId(sections[0].id);
                  setTab('MARK');
                }}
              >
                <CheckSquare size={16} /> Daily Marking
              </Button>
              <Button variant={tab === 'REPORT' ? 'primary' : 'outline'} onClick={() => setTab('REPORT')}>
                <FileBarChart size={16} /> Attendance Reports
              </Button>
            </>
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
          {tab === 'MARK' ? (
            <input type="date" className="input" style={{ width: 'auto' }} value={date} onChange={(e) => setDate(e.target.value)} />
          ) : (
            <>
              <input type="month" className="input" style={{ width: 'auto' }} value={month} onChange={(e) => setMonth(e.target.value)} />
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
                      background: isAbsent ? '#fef2f2' : 'var(--bg-muted)',
                      border: isAbsent ? '1px solid #fecaca' : '1px solid transparent',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <strong>{stu.fullName}</strong>
                      <div style={{ fontSize: '0.78rem', color: 'var(--text-muted)' }}>
                        Roll #{stu.rollNo || '—'} • Adm #{stu.admissionNo}
                      </div>
                    </div>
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
                  </div>
                );
              })}
            </div>
          </div>
        )
      ) : tab === 'REPORT' && report ? (
        <>
          <div className="grid-4" style={{ marginBottom: 16 }}>
            <StatCard label="Overall Attendance" value={`${report.overallPercentage}%`} accent />
            <StatCard label="Present Entries" value={report.totals.present} />
            <StatCard label="Absent Entries" value={report.totals.absent} />
            <StatCard label="Late / Leave" value={report.totals.late + report.totals.leave} />
          </div>
          <DataTable
            rows={report.students}
            rowKey={(s) => s.studentId}
            columns={[
              { key: 'adm', header: 'Admission #', render: (s) => s.admissionNo },
              { key: 'name', header: 'Student', render: (s) => <strong>{s.fullName}</strong> },
              { key: 'sec', header: 'Section', render: (s) => s.sectionName },
              { key: 'p', header: 'Present', render: (s) => s.present },
              { key: 'a', header: 'Absent', render: (s) => s.absent },
              { key: 'l', header: 'Late', render: (s) => s.late },
              { key: 'pct', header: 'Attendance %', render: (s) => <strong>{s.percentage}%</strong> },
            ]}
          />
        </>
      ) : studentAttendance ? (
        <>
          <div className="grid-4" style={{ marginBottom: 16 }}>
            <StatCard label="Overall Attendance" value={`${studentAttendance.overallSummary.percentage}%`} accent />
            <StatCard label="Present Days" value={studentAttendance.overallSummary.present} />
            <StatCard label="Absent Days" value={studentAttendance.overallSummary.absent} />
            <StatCard label="Late / Leave" value={studentAttendance.overallSummary.late + studentAttendance.overallSummary.leave} />
          </div>
          <MonthCalendar month={month} markers={calendarMarkers} />
        </>
      ) : (
        <EmptyState title="Select a student to view attendance" description={user?.role === 'PARENT' ? 'Choose a child from the top bar.' : undefined} />
      )}
    </div>
  );
};
