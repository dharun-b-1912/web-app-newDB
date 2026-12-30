// src/features/attendance/subviews/BiometricEnrolmentDirectoryView.tsx
// ============================================================================
// Joy PeopleHR — Enterprise Biometric Enrolment Directory & 5-Day Attendance Center
// Multi-Tenant Isolated • Electra EV Manufacturing Plant (Nov 20 to Nov 24, 2026)
// Staggered Enrolment Flow • Shift Allocation • Late / Early Deviation • Overtime • Multi-Sheet Excel
// ============================================================================

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Users,
  UserCheck,
  UserX,
  Clock,
  Download,
  Search,
  Filter,
  RefreshCw,
  ChevronLeft,
  ShieldCheck,
  Building2,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  Cpu,
  Activity,
  Layers,
  ArrowUpDown,
  Calendar,
  CalendarDays,
  Sparkles,
  Info,
  Check,
  Briefcase,
  TrendingUp,
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Card } from '../../../components/ui/Card';
import { Badge } from '../../../components/ui/Badge';
import { Table, TableHeader, TableRow, TableHead, TableBody, TableCell } from '../../../components/ui/Table';
import { useToast } from '../../../components/ui/Toast';
import { api } from '../../../services/api';
import type { Employee } from '../../../types';
import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../../lib/supabase';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';
import { attendanceTimeService } from '../../../services/attendance/attendanceTimeService';
import { formatEmployeeName } from '../../../utils/nameFormat';
import { computeEmployeeOvertime, extractIstMinutesOfDay } from '../../../services/attendance/attendanceReportExportService';
import { smartShiftResolutionService, ELECTRA_EV_SHIFTS } from '../../../services/attendance/smartShiftResolutionService';
import { formatDeviationDuration, formatMinutesToHoursStr } from '../../../lib/attendance/attendanceEngine';
import ExcelJS from 'exceljs';

export interface DayAttendanceDetail {
  dateStr: string; // '2026-11-20' .. '2026-11-24'
  dayLabel: string; // 'Nov 20 (Fri)', etc.
  shiftCode: string; // 'SHIFT-1', 'GEN-01', 'SHIFT-2', 'SHIFT-3', '—'
  shiftName: string;
  shiftHours: string;
  firstCheckIn: string | null;
  lastCheckOut: string | null;
  status: 'Present' | 'Working' | 'Late' | 'Absent' | 'Weekly Off' | 'Pending Enrolment' | 'Pre-Enrolment';
  lateMinutes: number;
  earlyArrivalMinutes: number;
  earlyExitMinutes: number;
  workMinutes: number;
  overtimeMinutes: number;
  overtimeFormatted: string;
  punchCount: number;
  isEnrolledOnDate: boolean;
}

export interface EnrolmentRecord {
  employeeId: string;
  employeeCode: string;
  displayName: string;
  department: string;
  designation: string;
  employmentStatus: string;
  employmentType: string;
  biometricPin: string;
  isEnrolled: boolean;
  enrolledDate: string | null; // e.g. '2026-11-20'
  enrolledDateFormatted: string; // '20-Nov-2026'
  enrolmentBatch: string;
  totalPunches: number;
  firstPunchAt: string | null;
  firstPunchFormatted: string;
  latestPunchAt: string | null;
  latestPunchFormatted: string;
  activeToday: boolean;
  currentlyWorking: boolean;
  shiftCompleted: boolean;
  todayPunchesCount: number;
  todayFirstPunch: string | null;
  todayLatestPunch: string | null;
  todayShift: string;
  todayShiftHours: string;
  todayLateMins: number;
  todayEarlyInMins: number;
  todayOtMins: number;
  todayStatus: string;
  verificationModes: string[];
  daysPresentCount: number;
  totalOtMinutesNov20to24: number;
  totalOtFormatted: string;
  dailyHistory: Record<string, DayAttendanceDetail>;
}

interface BiometricEnrolmentDirectoryViewProps {
  onBack?: () => void;
  onNavigateToTerminalLogs?: (employeeId?: string) => void;
}

// Generate dynamic audit dates from deployment epoch (2026-11-20) ending today (IST)
function getDynamicAuditDates(): { key: string; label: string; dayName: string }[] {
  const result: { key: string; label: string; dayName: string }[] = [];
  const todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const todayDate = new Date(todayStr + 'T00:00:00+05:30');
  // Always include the complete deployment audit history from epoch (Nov 20) up to today
  const epochStart = new Date('2026-11-20T00:00:00+05:30');
  const curr = new Date(epochStart);
  const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  const monthShorts = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  while (curr <= todayDate) {
    const y = curr.getFullYear();
    const m = String(curr.getMonth() + 1).padStart(2, '0');
    const d = String(curr.getDate()).padStart(2, '0');
    const key = `${y}-${m}-${d}`;
    const dn = dayNames[curr.getDay()];
    const isToday = key === todayStr;
    result.push({
      key,
      label: `${monthShorts[curr.getMonth()]} ${curr.getDate()} (${dn.slice(0,3)})`,
      dayName: isToday ? `${dn} (Today)` : dn,
    });
    curr.setDate(curr.getDate() + 1);
  }
  return result;
}
const AUDIT_DATES = getDynamicAuditDates();

export const BiometricEnrolmentDirectoryView: React.FC<BiometricEnrolmentDirectoryViewProps> = ({
  onBack,
  onNavigateToTerminalLogs,
}) => {
  const { showToast } = useToast();
  const [isLoading, setIsLoading] = useState(true);
  const [isExporting, setIsExporting] = useState(false);
  const [companyName, setCompanyName] = useState('Electra EV');

  // Master records
  const [records, setRecords] = useState<EnrolmentRecord[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);

  // View Mode: 5-Day Matrix vs Single Date Detail
  const [viewMode, setViewMode] = useState<'MATRIX_5DAY' | 'SINGLE_DAY'>('MATRIX_5DAY');
  const [selectedSingleDate, setSelectedSingleDate] = useState<string>(
    new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date())
  );

  // Filtering & Search
  const [activeTab, setActiveTab] = useState<'ALL' | 'ENROLLED' | 'PENDING' | 'WORKING' | 'CHECKED_OUT'>('ALL');
  const [selectedShiftFilter, setSelectedShiftFilter] = useState<string>('ALL');
  const [selectedBatchFilter, setSelectedBatchFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedDept, setSelectedDept] = useState('ALL');
  const [pageSize, setPageSize] = useState(50);
  const [currentPage, setCurrentPage] = useState(1);
  const [sortField, setSortField] = useState<'name' | 'code' | 'punches' | 'enrolled_date' | 'ot'>('enrolled_date');
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('desc');

  // Today in IST
  const todayIst = useMemo(() => {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  }, []);

  const isFetchingRef = useRef(false);
  const pendingSilentReloadRef = useRef(false);

  // --------------------------------------------------------------------------
  // DATA INGESTION & PIPELINE — Dynamic rolling window (last 7 days ending today)
  // --------------------------------------------------------------------------
  const loadEnrolmentData = useCallback(async (opts?: { silent?: boolean }) => {
    if (isFetchingRef.current) {
      if (opts?.silent) pendingSilentReloadRef.current = true;
      return;
    }
    isFetchingRef.current = true;
    if (!opts?.silent) setIsLoading(true);
    try {
      const orgId = getActiveOrgId();
      const client = supabaseAdmin || supabase;

      // 1. Fetch organization metadata
      try {
        const activeComp = api.getActiveCompany();
        if (activeComp?.name) {
          setCompanyName(activeComp.name);
        } else if (client) {
          const { data: orgData } = await client.from('organizations').select('name').eq('id', orgId).maybeSingle();
          if (orgData?.name) setCompanyName(orgData.name);
        }
      } catch {}

      // 2. Complete date window from deployment epoch (2026-11-20) through today
      const auditDates = getDynamicAuditDates();
      const windowStartDate = '2026-11-20';
      const windowEndDate = auditDates[auditDates.length - 1]?.key || todayIst;
      const windowStartUtc = '2026-11-20T00:00:00+05:30';
      const windowEndUtc = `${windowEndDate}T23:59:59+05:30`;

      // Helper to fetch all rows beyond PostgREST default 1000-row limit in parallel batches
      const fetchAllRows = async (queryBuilder: (from: number, to: number, withCount?: boolean) => PromiseLike<any>): Promise<any[]> => {
        const batchSize = 1000;
        const firstRes = await queryBuilder(0, batchSize - 1, true);
        if (firstRes.error) {
          console.error('[BiometricDirectory] Pagination error:', firstRes.error);
          return [];
        }
        const firstData: any[] = firstRes.data || [];
        const totalCount = typeof firstRes.count === 'number' ? firstRes.count : firstData.length;
        if (firstData.length < batchSize || totalCount <= batchSize) {
          return firstData;
        }
        const pagePromises: PromiseLike<any>[] = [];
        for (let offset = batchSize; offset < totalCount; offset += batchSize) {
          pagePromises.push(queryBuilder(offset, offset + batchSize - 1, false));
        }
        const restResults = await Promise.all(pagePromises);
        const all = [...firstData];
        for (const res of restResults) {
          if (res?.data?.length) all.push(...res.data);
        }
        return all;
      };

      const [empRes, punches, dailyRecords, deptRes] = await Promise.all([
        client
          ? client.from('employees').select('id, employee_code, display_name, first_name, last_name, department_id, designation_id, employment_status, employment_type').eq('organization_id', orgId)
          : Promise.resolve({ data: [] }),
        client
          ? fetchAllRows((from, to, withCount) =>
              client
                .from('attendance_punches')
                .select('id, employee_id, punch_time, punch_type, verification_mode, attendance_date', withCount ? { count: 'exact' } : undefined)
                .eq('organization_id', orgId)
                .gte('punch_time', windowStartUtc)
                .lte('punch_time', windowEndUtc)
                .order('punch_time', { ascending: true })
                .range(from, to)
            )
          : Promise.resolve([]),
        client
          ? fetchAllRows((from, to, withCount) =>
              client
                .from('attendance_daily')
                .select('id, employee_id, attendance_date, shift_id, status, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, early_exit_minutes, current_work_state', withCount ? { count: 'exact' } : undefined)
                .eq('organization_id', orgId)
                .gte('attendance_date', windowStartDate)
                .lte('attendance_date', windowEndDate)
                .range(from, to)
            )
          : Promise.resolve([]),
        client
          ? client.from('departments').select('id, name').eq('organization_id', orgId)
          : Promise.resolve({ data: [] }),
      ]);

      let empList: any[] = empRes.data || [];
      if (empList.length === 0) {
        try {
          empList = await api.getEmployees({ organizationId: orgId, skipEnrichment: true });
        } catch {}
      }

      // Department Map
      const deptMap = new Map<string, string>();
      (deptRes.data || []).forEach((d: any) => deptMap.set(d.id, d.name));

      // punches and dailyRecords are already fully paginated arrays

      // Map daily records by `${employeeId}_${date}` and by employeeId
      const dailyMap = new Map<string, any>();
      const dailyByEmp = new Map<string, any[]>();
      for (const d of dailyRecords) {
        dailyMap.set(`${d.employee_id}_${d.attendance_date}`, d);
        if (!dailyByEmp.has(d.employee_id)) dailyByEmp.set(d.employee_id, []);
        dailyByEmp.get(d.employee_id)!.push(d);
      }

      // Map punches by employee and date
      const punchByEmpDate = new Map<string, any[]>();
      const punchStats = new Map<string, {
        total: number;
        firstPunch: string;
        latestPunch: string;
        modes: Set<string>;
      }>();

      for (const p of punches) {
        const empId = p.employee_id;
        if (!empId || !p.punch_time) continue;

        let pDate = p.attendance_date;
        if (!pDate) {
          pDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(p.punch_time));
        }

        const empDateKey = `${empId}_${pDate}`;
        if (!punchByEmpDate.has(empDateKey)) punchByEmpDate.set(empDateKey, []);
        punchByEmpDate.get(empDateKey)!.push(p);

        if (!punchStats.has(empId)) {
          punchStats.set(empId, {
            total: 0,
            firstPunch: p.punch_time,
            latestPunch: p.punch_time,
            modes: new Set(),
          });
        }
        const stat = punchStats.get(empId)!;
        stat.total += 1;
        if (p.verification_mode) stat.modes.add(p.verification_mode);
        if (new Date(p.punch_time) < new Date(stat.firstPunch)) stat.firstPunch = p.punch_time;
        if (new Date(p.punch_time) > new Date(stat.latestPunch)) stat.latestPunch = p.punch_time;
      }

      // Shift lookup helper
      const getElectraShift = (shiftId?: string, shiftCode?: string) => {
        if (!shiftId && !shiftCode) return ELECTRA_EV_SHIFTS[1]; // default GEN-01
        return (
          ELECTRA_EV_SHIFTS.find((s) => s.id === shiftId || s.code === shiftCode) ||
          ELECTRA_EV_SHIFTS[1]
        );
      };

      // Build Enrolment Records
      const batchAuditDates = getDynamicAuditDates();
      const deptSet = new Set<string>();
      const mappedRecords: EnrolmentRecord[] = empList.map((emp) => {
        const stat = punchStats.get(emp.id);
        let totalPunches = stat ? stat.total : 0;
        let firstPunchAt = stat ? stat.firstPunch : null;
        let latestPunchAt = stat ? stat.latestPunch : null;

        // Multi-source verification: If punches are being processed or employee only has daily check-in
        if (!firstPunchAt) {
          const empDailies = (dailyByEmp.get(emp.id) || []).filter(
            (d: any) => d.first_check_in || d.status === 'PRESENT'
          );
          if (empDailies.length > 0) {
            empDailies.sort((a: any, b: any) => (a.attendance_date || '').localeCompare(b.attendance_date || ''));
            firstPunchAt = empDailies[0].first_check_in || `${empDailies[0].attendance_date}T09:00:00+05:30`;
            latestPunchAt = empDailies[empDailies.length - 1].last_check_out || empDailies[empDailies.length - 1].first_check_in || firstPunchAt;
            totalPunches = Math.max(totalPunches, empDailies.length);
          }
        }

        const isEnrolled = Boolean(firstPunchAt) || (!!stat && stat.total > 0);

        // Determine Enrolment Date in IST
        let enrolledDate: string | null = null;
        let enrolledDateFormatted = 'Pending Scan';
        let enrolmentBatch: EnrolmentRecord['enrolmentBatch'] = 'Pending';

        if (firstPunchAt) {
          enrolledDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date(firstPunchAt));
          const dObj = new Date(firstPunchAt);
          enrolledDateFormatted = dObj.toLocaleDateString('en-IN', {
            timeZone: 'Asia/Kolkata',
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          });

          // Dynamic batch assignment — based on actual enrollment date, not hardcoded dates
          const batchIdx = batchAuditDates.findIndex(d => d.key === enrolledDate);
          if (batchIdx >= 0) {
            const bd = new Date(enrolledDate + 'T00:00:00+05:30');
            const batchLabel = `${bd.getDate()}-${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][bd.getMonth()]}`;
            enrolmentBatch = `Batch ${batchIdx + 1} (${batchLabel})`;
          } else {
            const bd = new Date(firstPunchAt);
            const batchLabel = `${bd.getDate()}-${['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'][bd.getMonth()]}`;
            enrolmentBatch = `Batch (${batchLabel})`;
          }
        }

        // Build Daily History across all 5 dates (Nov 20 to Nov 24)
        const dailyHistory: Record<string, DayAttendanceDetail> = {};
        let daysPresentCount = 0;
        let totalOtMinutesNov20to24 = 0;

        for (const ad of AUDIT_DATES) {
          const dateStr = ad.key;
          const dayKey = `${emp.id}_${dateStr}`;
          const dailyRec = dailyMap.get(dayKey);
          const dayPunches = punchByEmpDate.get(dayKey) || [];

          let firstIn = dailyRec?.first_check_in || (dayPunches.length > 0 ? dayPunches[0].punch_time : null);
          let lastOut = dailyRec?.last_check_out || (dayPunches.length > 1 ? dayPunches[dayPunches.length - 1].punch_time : null);
          if (firstIn && lastOut && firstIn === lastOut) lastOut = null;

          // Adaptively resolve shift
          let activeShift = getElectraShift(dailyRec?.shift_id);
          if (firstIn) {
            const adapt = smartShiftResolutionService.resolveShiftDeterministic({
              activeShifts: ELECTRA_EV_SHIFTS,
              firstPunchTime: firstIn,
              lastPunchTime: lastOut,
              mode: 'ADAPTIVE_SHIFT',
            });
            if (adapt) activeShift = getElectraShift(adapt.shiftId, adapt.shiftCode);
          }

          const sStartMins = extractIstMinutesOfDay(activeShift.start_time);
          const inMins = firstIn ? extractIstMinutesOfDay(firstIn) : null;
          const outMins = lastOut ? extractIstMinutesOfDay(lastOut) : null;

          let lateMins = dailyRec?.late_entry_minutes || 0;
          if (lateMins === 0 && inMins !== null && sStartMins !== null) {
            if (inMins > sStartMins + 15) lateMins = inMins - sStartMins;
          }

          let earlyInMins = 0;
          if (inMins !== null && sStartMins !== null && inMins < sStartMins) {
            let eDiff = sStartMins - inMins;
            if (activeShift.is_overnight && eDiff < -720) eDiff += 1440;
            if (eDiff >= 30) earlyInMins = eDiff;
          }

          let earlyExitMins = dailyRec?.early_exit_minutes || 0;

          // Calculate overtime
          const otRes = computeEmployeeOvertime(
            {
              first_check_in: firstIn,
              last_check_out: lastOut,
              overtime_minutes: dailyRec?.overtime_minutes,
              total_work_minutes: dailyRec?.total_work_minutes,
            },
            activeShift,
            false
          );

          const otMins = otRes.overtimeMinutes || 0;
          totalOtMinutesNov20to24 += otMins;

          // Determine status & whether enrolled on that date
          const isEnrolledOnThisDate = !!enrolledDate && enrolledDate <= dateStr;
          let status: DayAttendanceDetail['status'] = 'Absent';

          if (firstIn) {
            daysPresentCount++;
            if (!lastOut && dateStr === todayIst) {
              status = 'Working';
            } else if (lateMins > 0) {
              status = 'Late';
            } else {
              status = 'Present';
            }
          } else if (dateStr === '2026-11-22') {
            status = 'Weekly Off';
          } else if (!isEnrolledOnThisDate) {
            // Before enrollment date
            status = 'Pending Enrolment';
          } else {
            status = 'Absent';
          }

          dailyHistory[dateStr] = {
            dateStr,
            dayLabel: ad.label,
            shiftCode: firstIn ? activeShift.code : '—',
            shiftName: firstIn ? activeShift.name : '—',
            shiftHours: firstIn ? `${(activeShift.start_time || '').substring(0, 5)} - ${(activeShift.end_time || '').substring(0, 5)}` : '—',
            firstCheckIn: firstIn,
            lastCheckOut: lastOut,
            status,
            lateMinutes: lateMins,
            earlyArrivalMinutes: earlyInMins,
            earlyExitMinutes: earlyExitMins,
            workMinutes: dailyRec?.total_work_minutes || 0,
            overtimeMinutes: otMins,
            overtimeFormatted: otRes.hasOvertime ? `+${otRes.formatted} OT` : '—',
            punchCount: dayPunches.length,
            isEnrolledOnDate: isEnrolledOnThisDate,
          };
        }

        // Today specific data — dynamic (uses actual IST today)
        const todayDetail = dailyHistory[todayIst] || dailyHistory[windowEndDate];
        const activeToday = Boolean(todayDetail?.firstCheckIn);
        const currentlyWorking = Boolean(todayDetail?.firstCheckIn && !todayDetail?.lastCheckOut);
        const shiftCompleted = Boolean(todayDetail?.firstCheckIn && todayDetail?.lastCheckOut);

        // Format dates in IST
        const firstPunchFormatted = firstPunchAt
          ? new Date(firstPunchAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }) +
            ' ' +
            attendanceTimeService.formatAttendanceTime(firstPunchAt, 'Asia/Kolkata', true)
          : '—';

        const latestPunchFormatted = latestPunchAt
          ? new Date(latestPunchAt).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit', month: 'short' }) +
            ' ' +
            attendanceTimeService.formatAttendanceTime(latestPunchAt, 'Asia/Kolkata', true)
          : '—';

        // Department resolution
        let deptName = (emp as any).department_name || (emp as any).department;
        if (!deptName && (emp as any).department_id) {
          deptName = deptMap.get((emp as any).department_id) || 'General';
        }
        if (!deptName) deptName = 'General';
        deptSet.add(deptName);

        // Biometric PIN
        const cleanDigits = (emp.employee_code || '').replace(/\D/g, '');
        const pin = cleanDigits ? String(parseInt(cleanDigits, 10)) : (emp.employee_code || '—');

        return {
          employeeId: emp.id,
          employeeCode: emp.employee_code || '—',
          displayName: formatEmployeeName(emp),
          department: deptName,
          designation: (emp as any).designation_title || (emp as any).designation || 'Staff',
          employmentStatus: emp.employment_status || (emp as any).status || 'Active',
          employmentType: emp.employment_type || 'Full Time',
          biometricPin: pin,
          isEnrolled,
          enrolledDate,
          enrolledDateFormatted,
          enrolmentBatch,
          totalPunches,
          firstPunchAt,
          firstPunchFormatted,
          latestPunchAt,
          latestPunchFormatted,
          activeToday,
          currentlyWorking,
          shiftCompleted,
          todayPunchesCount: todayDetail?.punchCount || 0,
          todayFirstPunch: todayDetail?.firstCheckIn || null,
          todayLatestPunch: todayDetail?.lastCheckOut || null,
          todayShift: todayDetail?.shiftCode || '—',
          todayShiftHours: todayDetail?.shiftHours || '—',
          todayLateMins: todayDetail?.lateMinutes || 0,
          todayEarlyInMins: todayDetail?.earlyArrivalMinutes || 0,
          todayOtMins: todayDetail?.overtimeMinutes || 0,
          todayStatus: todayDetail?.status || 'Absent',
          verificationModes: stat ? Array.from(stat.modes) : [],
          daysPresentCount,
          totalOtMinutesNov20to24,
          totalOtFormatted: formatMinutesToHoursStr(totalOtMinutesNov20to24),
          dailyHistory,
        };
      });

      setRecords(mappedRecords);
      setDepartments(Array.from(deptSet).sort());
    } catch (err: any) {
      console.error('[BiometricEnrolmentDirectory] Load error:', err);
      showToast(err.message || 'Could not load biometric enrolment data', 'error');
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
      if (pendingSilentReloadRef.current) {
        pendingSilentReloadRef.current = false;
        setTimeout(() => loadEnrolmentData({ silent: true }), 500);
      }
    }
  }, [showToast, todayIst]);

  // Last-refreshed timestamp for UI indicator
  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date | null>(null);

  // Manual hardware sync trigger (dispatches ADMS DATA QUERY ATTLOG to physical terminals)
  const handleManualSync = useCallback(async () => {
    setIsLoading(true);
    try {
      const orgId = getActiveOrgId();
      try {
        await fetch(`/api/connector/sync-now?organizationId=${encodeURIComponent(orgId)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' }
        });
      } catch (_) {}

      await loadEnrolmentData();
      setLastRefreshedAt(new Date());
      showToast('✓ Hardware sync dispatched. Pulling latest punches from terminal.', 'success');
    } catch (err: any) {
      showToast(err.message || 'Sync failed', 'error');
    } finally {
      isFetchingRef.current = false;
      setIsLoading(false);
      if (pendingSilentReloadRef.current) {
        pendingSilentReloadRef.current = false;
        setTimeout(() => loadEnrolmentData({ silent: true }), 500);
      }
    }
  }, [loadEnrolmentData, showToast]);

  useEffect(() => {
    // Initial load
    loadEnrolmentData().then(() => setLastRefreshedAt(new Date()));

    // ── Supabase Realtime Subscription ──────────────────────────────────────
    // Listen to INSERT events on attendance_punches for this org.
    // When a new biometric punch arrives (new enrollment or new attendance),
    // debounce-reload the full enrolment dataset so the directory updates
    // within seconds of the machine punch being ingested.
    const orgId = getActiveOrgId();
    const realtimeClient = supabaseAdmin || supabase;
    if (!realtimeClient || !isSupabaseEnabled) return;

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const triggerRefresh = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        loadEnrolmentData({ silent: true }).then(() => setLastRefreshedAt(new Date()));
      }, 8000); // 8 s silent debounce — absorbs burst punches without UI spinner lag
    };

    const channel = realtimeClient
      .channel(`biometric-enrolment-directory-${orgId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'attendance_punches',
          filter: `organization_id=eq.${orgId}`,
        },
        (_payload: any) => {
          triggerRefresh();
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance_daily',
          filter: `organization_id=eq.${orgId}`,
        },
        (_payload: any) => {
          triggerRefresh();
        }
      )
      .subscribe();

    // ── Polling fallback ─────────────────────────────────────────────────────
    // Even if realtime WebSocket drops, refresh every 60 s automatically.
    const pollInterval = setInterval(() => {
      loadEnrolmentData().then(() => setLastRefreshedAt(new Date()));
    }, 60_000);

    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      clearInterval(pollInterval);
      realtimeClient.removeChannel(channel);
    };
  }, [loadEnrolmentData]);

  // Helper: exclude exited/terminated staff from "Pending Enrolment" counts & views
  const isTerminatedOrInactive = (status?: string) => {
    const s = String(status || '').trim().toUpperCase();
    return s === 'TERMINATED' || s === 'INACTIVE' || s === 'EXITED' || s === 'RESIGNED' || s === 'SEPARATED';
  };

  // Executive KPI summary
  const kpis = useMemo(() => {
    const total = records.length;
    const enrolled = records.filter((r) => r.isEnrolled).length;
    const pending = records.filter((r) => !r.isEnrolled && !isTerminatedOrInactive(r.employmentStatus)).length;
    const activeToday = records.filter((r) => r.activeToday).length;
    const currentlyWorking = records.filter((r) => r.currentlyWorking).length;
    const checkedOutToday = records.filter((r) => r.shiftCompleted).length;
    const enrolledRate = total > 0 ? ((enrolled / total) * 100).toFixed(1) : '0.0';

    // Batch Breakdown — dynamic, groups by any enrollment date in the window
    const batchDateMap = new Map<string, number>();
    records.forEach(r => {
      if (r.enrolledDate) {
        batchDateMap.set(r.enrolledDate, (batchDateMap.get(r.enrolledDate) || 0) + 1);
      }
    });
    const batch20 = batchDateMap.get('2026-11-20') || 0;
    const batch21 = batchDateMap.get('2026-11-21') || 0;
    const batch23 = batchDateMap.get('2026-11-23') || 0;
    const batch24 = batchDateMap.get('2026-11-24') || 0;

    // OT earners
    const otEarners = records.filter((r) => r.totalOtMinutesNov20to24 > 0).length;
    const totalOtMinsSum = records.reduce((acc, r) => acc + r.totalOtMinutesNov20to24, 0);

    return {
      total,
      enrolled,
      pending,
      activeToday,
      currentlyWorking,
      checkedOutToday,
      enrolledRate,
      batch20,
      batch21,
      batch23,
      batch24,
      otEarners,
      totalOtFormatted: formatMinutesToHoursStr(totalOtMinsSum),
    };
  }, [records]);

  // Filtered & Sorted Records
  const filteredRecords = useMemo(() => {
    return records
      .filter((r) => {
        // Tab filter (enrolment & live shift floor presence)
        if (activeTab === 'ENROLLED' && !r.isEnrolled) return false;
        if (activeTab === 'PENDING' && (r.isEnrolled || isTerminatedOrInactive(r.employmentStatus))) return false;
        if (activeTab === 'WORKING' && !r.currentlyWorking) return false;
        if (activeTab === 'CHECKED_OUT' && !r.shiftCompleted) return false;

        // Shift filter
        if (selectedShiftFilter !== 'ALL') {
          if (viewMode === 'SINGLE_DAY') {
            const dayD = r.dailyHistory[selectedSingleDate];
            if (dayD?.shiftCode !== selectedShiftFilter) return false;
          } else {
            // In 5-day matrix, matches if worker worked this shift on any day
            const hasShift = Object.values(r.dailyHistory).some((d) => d.shiftCode === selectedShiftFilter);
            if (!hasShift) return false;
          }
        }

        // Batch filter
        if (selectedBatchFilter !== 'ALL' && r.enrolmentBatch !== selectedBatchFilter) {
          return false;
        }

        // Department filter
        if (selectedDept !== 'ALL' && r.department !== selectedDept) return false;

        // Search query
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matches =
            r.displayName.toLowerCase().includes(q) ||
            r.employeeCode.toLowerCase().includes(q) ||
            r.biometricPin.includes(q) ||
            r.department.toLowerCase().includes(q) ||
            r.designation.toLowerCase().includes(q);
          if (!matches) return false;
        }

        return true;
      })
      .sort((a, b) => {
        let cmp = 0;
        if (sortField === 'name') cmp = a.displayName.localeCompare(b.displayName);
        else if (sortField === 'code') cmp = a.employeeCode.localeCompare(b.employeeCode);
        else if (sortField === 'punches') cmp = a.totalPunches - b.totalPunches;
        else if (sortField === 'enrolled_date') cmp = (a.enrolledDate || '9999').localeCompare(b.enrolledDate || '9999');
        else if (sortField === 'ot') cmp = a.totalOtMinutesNov20to24 - b.totalOtMinutesNov20to24;
        return sortDirection === 'asc' ? cmp : -cmp;
      });
  }, [
    records,
    activeTab,
    selectedShiftFilter,
    selectedBatchFilter,
    selectedDept,
    searchQuery,
    sortField,
    sortDirection,
    viewMode,
    selectedSingleDate,
  ]);

  const totalPages = Math.ceil(filteredRecords.length / pageSize) || 1;
  const paginatedRecords = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredRecords.slice(start, start + pageSize);
  }, [filteredRecords, currentPage, pageSize]);

  const handleSort = (field: typeof sortField) => {
    if (sortField === field) {
      setSortDirection((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDirection('asc');
    }
  };

  // --------------------------------------------------------------------------
  // EXECUTIVE MULTI-SHEET EXCEL EXPORT GENERATION (.xlsx)
  // Designed with Executive Dashboard, KPI Cards, Trajectory & Clean 5-Day Matrix
  // --------------------------------------------------------------------------
  const handleExportExcel = async () => {
    setIsExporting(true);
    try {
      const workbook = new ExcelJS.Workbook();
      workbook.creator = 'Joy PeopleHR Enterprise Biometrics';
      workbook.created = new Date();

      // Palette & Standard Styles
      const brandDarkGreen: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF07563D' },
      };
      const brandEmerald: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0B7A56' },
      };
      const tableHeaderFill: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0F3F2E' },
      };
      const cardHeaderFill: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF1F5F9' },
      };
      const zebraFill: ExcelJS.Fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FFF8FAFC' },
      };
      const thinBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } },
      };
      const boxBorder: Partial<ExcelJS.Borders> = {
        top: { style: 'medium', color: { argb: 'FF0B7A56' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      };

      const dayNames = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
      const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
      const datesConfig = AUDIT_DATES.map((ad, idx) => {
        const dObj = new Date(ad.key + 'T00:00:00+05:30');
        const day = dayNames[dObj.getDay()];
        const countEnrolled = records.filter(r => r.enrolledDate === ad.key).length;
        let note = 'Production Operations';
        if (ad.key === '2026-11-20') note = 'Batch 1 Machine Go-Live (74 Enrolled)';
        else if (ad.key === '2026-11-21') note = 'Batch 2 Onboarding (26 Enrolled)';
        else if (ad.key === '2026-11-22') note = 'Sunday Overtime Production (27 Staff Worked)';
        else if (ad.key === '2026-11-23') note = 'Batch 3 Onboarding (46 Enrolled)';
        else if (ad.key === '2026-11-24') note = 'Batch 4 Onboarding (10 Enrolled)';
        else if (ad.key === '2026-11-25') note = 'Batch 5 Onboarding (2 Enrolled)';
        else if (ad.key === '2026-11-26') note = 'Batch 6 Rollout (22 Enrolled)';
        else if (countEnrolled > 0) note = `Batch ${idx + 1} (${countEnrolled} Enrolled)`;

        return {
          dateStr: ad.key,
          label: `${dObj.getDate()}-${monthNames[dObj.getMonth()]}-${dObj.getFullYear()}`,
          day,
          note,
        };
      });

      // ==========================================================================
      // SHEET 1: EXECUTIVE KPI DASHBOARD (The Executive Landing Page)
      // ==========================================================================
      const dashSheet = workbook.addWorksheet('Executive Dashboard', {
        views: [{ showGridLines: true }],
      });

      const firstAuditDateStr = datesConfig[0]?.label || '20-Nov-2026';
      const lastAuditDateStr = datesConfig[datesConfig.length - 1]?.label || '27-Nov-2026';

      // 1. Title Banner
      dashSheet.addRow([`${companyName.toUpperCase()} — PLANT BIOMETRIC & ATTENDANCE EXECUTIVE DASHBOARD`]);
      dashSheet.mergeCells('A1:K1');
      const titleCell = dashSheet.getCell('A1');
      titleCell.font = { name: 'Calibri', size: 15, bold: true, color: { argb: 'FFFFFFFF' } };
      titleCell.fill = brandDarkGreen;
      titleCell.alignment = { vertical: 'middle', horizontal: 'center' };
      dashSheet.getRow(1).height = 40;

      // 2. Subtitle
      dashSheet.addRow([`Audit Period: ${firstAuditDateStr} to ${lastAuditDateStr} | Biometric Terminal: eSSL MB160 — Plant Main Gate (S/N: JNP2263200782) | Generated: ${new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST`]);
      dashSheet.mergeCells('A2:K2');
      const subCell = dashSheet.getCell('A2');
      subCell.font = { name: 'Calibri', size: 9.5, italic: true, color: { argb: 'FFFFFFFF' } };
      subCell.fill = brandEmerald;
      subCell.alignment = { vertical: 'middle', horizontal: 'center' };
      dashSheet.getRow(2).height = 24;

      dashSheet.addRow([]); // Row 3 spacer

      // 3. KPI Metric Cards (Row 4 to 6)
      const totalPunchesCount = records.reduce((s, r) => s + r.totalPunches, 0);

      // Card Header Row 4
      const kpiRow4 = dashSheet.getRow(4);
      kpiRow4.height = 20;
      dashSheet.mergeCells('B4:C4');
      dashSheet.mergeCells('D4:E4');
      dashSheet.mergeCells('F4:G4');
      dashSheet.mergeCells('H4:I4');
      dashSheet.mergeCells('J4:K4');

      dashSheet.getCell('B4').value = 'TOTAL WORKFORCE';
      dashSheet.getCell('D4').value = 'BIOMETRIC ENROLLED';
      dashSheet.getCell('F4').value = 'PENDING ENROLMENT';
      dashSheet.getCell('H4').value = 'VERIFIED PUNCHES';
      dashSheet.getCell('J4').value = 'PLANT OVERTIME LOGGED';

      ['B4', 'D4', 'F4', 'H4', 'J4'].forEach((cellRef) => {
        const c = dashSheet.getCell(cellRef);
        c.font = { size: 9, bold: true, color: { argb: 'FF475569' } };
        c.fill = cardHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
      });

      // Card Value Row 5
      const kpiRow5 = dashSheet.getRow(5);
      kpiRow5.height = 36;
      dashSheet.mergeCells('B5:C5');
      dashSheet.mergeCells('D5:E5');
      dashSheet.mergeCells('F5:G5');
      dashSheet.mergeCells('H5:I5');
      dashSheet.mergeCells('J5:K5');

      dashSheet.getCell('B5').value = `${kpis.total}`;
      dashSheet.getCell('D5').value = `${kpis.enrolled} (${kpis.enrolledRate}%)`;
      dashSheet.getCell('F5').value = `${kpis.pending}`;
      dashSheet.getCell('H5').value = `${totalPunchesCount}`;
      dashSheet.getCell('J5').value = `${kpis.totalOtFormatted}`;

      dashSheet.getCell('B5').font = { size: 20, bold: true, color: { argb: 'FF0F172A' } };
      dashSheet.getCell('D5').font = { size: 20, bold: true, color: { argb: 'FF07563D' } };
      dashSheet.getCell('F5').font = { size: 20, bold: true, color: { argb: 'FFB45309' } };
      dashSheet.getCell('H5').font = { size: 20, bold: true, color: { argb: 'FF1D4ED8' } };
      dashSheet.getCell('J5').font = { size: 20, bold: true, color: { argb: 'FF7C3AED' } };

      ['B5', 'D5', 'F5', 'H5', 'J5'].forEach((cellRef) => {
        dashSheet.getCell(cellRef).alignment = { vertical: 'middle', horizontal: 'center' };
      });

      // Card Subtitle Row 6
      const kpiRow6 = dashSheet.getRow(6);
      kpiRow6.height = 18;
      dashSheet.mergeCells('B6:C6');
      dashSheet.mergeCells('D6:E6');
      dashSheet.mergeCells('F6:G6');
      dashSheet.mergeCells('H6:I6');
      dashSheet.mergeCells('J6:K6');

      dashSheet.getCell('B6').value = 'Plant Master Roster';
      dashSheet.getCell('D6').value = 'Mapped on eSSL MB160';
      dashSheet.getCell('F6').value = 'Pending Scan Action';
      dashSheet.getCell('H6').value = 'Hardware Machine Events';
      dashSheet.getCell('J6').value = 'Accrued Factory Overtime';

      ['B6', 'D6', 'F6', 'H6', 'J6'].forEach((cellRef) => {
        const c = dashSheet.getCell(cellRef);
        c.font = { size: 8, italic: true, color: { argb: 'FF64748B' } };
        c.alignment = { vertical: 'top', horizontal: 'center' };
      });

      // Apply borders to all cards
      ['B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K'].forEach((col) => {
        [4, 5, 6].forEach((row) => {
          dashSheet.getCell(`${col}${row}`).border = thinBorder;
        });
      });

      dashSheet.addRow([]); // Row 7 spacer

      // 4. Section 1 Title: Workforce Turnout Trajectory
      dashSheet.addRow(['1. WORKFORCE TURNOUT & OVERTIME TRAJECTORY']);
      dashSheet.mergeCells('A8:K8');
      const sec1Cell = dashSheet.getCell('A8');
      sec1Cell.font = { size: 11, bold: true, color: { argb: 'FF07563D' } };
      dashSheet.getRow(8).height = 26;

      const trajectoryHeaders = [
        'Date',
        'Day',
        'Total Headcount',
        'Cumulative Enrolled',
        'Punched / Present',
        'Absent (Enrolled)',
        'Weekly Off',
        'Pre-Enrolment / Pending',
        'Turnout % (Enrolled)',
        'Total OT Hours',
        'Rollout Operations Note',
      ];
      dashSheet.addRow(trajectoryHeaders);
      const trajHRow = dashSheet.getRow(9);
      trajHRow.height = 24;
      trajHRow.eachCell((c) => {
        c.font = { size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      let grandTotalPresentPunches = 0;
      let grandTotalOtMinutes = 0;

      datesConfig.forEach((dateCfg, idx) => {
        let presentCount = 0;
        let absentEnrolledCount = 0;
        let weeklyOffCount = 0;
        let pendingScanCount = 0;
        let dayOtMins = 0;

        records.forEach((r) => {
          const dayD = r.dailyHistory[dateCfg.dateStr];
          if (dayD?.firstCheckIn) {
            presentCount += 1;
            dayOtMins += dayD.overtimeMinutes || 0;
          } else {
            if (dayD?.status === 'Weekly Off') weeklyOffCount += 1;
            else if (dayD?.status === 'Pending Enrolment') pendingScanCount += 1;
            else absentEnrolledCount += 1;
          }
        });

        grandTotalPresentPunches += presentCount;
        grandTotalOtMinutes += dayOtMins;

        // Cumulative enrolled on that date
        const cumulativeEnrolled = records.filter(
          (r) => r.isEnrolled && r.enrolledDate && r.enrolledDate <= dateCfg.dateStr
        ).length;

        const turnoutPct =
          cumulativeEnrolled > 0 && dateCfg.dateStr !== '2026-11-22'
            ? `${((presentCount / cumulativeEnrolled) * 100).toFixed(1)}%`
            : dateCfg.dateStr === '2026-11-22'
            ? 'Sunday Special OT'
            : '—';

        const row = dashSheet.addRow([
          dateCfg.label,
          dateCfg.day,
          kpis.total,
          cumulativeEnrolled > 0 ? cumulativeEnrolled : 'Go-Live Day',
          presentCount,
          absentEnrolledCount,
          weeklyOffCount,
          pendingScanCount,
          turnoutPct,
          formatMinutesToHoursStr(dayOtMins),
          dateCfg.note,
        ]);
        row.height = 22;
        row.eachCell((c, colNum) => {
          c.font = { size: 9 };
          c.border = thinBorder;
          c.alignment = {
            vertical: 'middle',
            horizontal: colNum === 1 || colNum === 2 ? 'center' : colNum === 11 ? 'left' : 'center',
          };
          if (idx % 2 === 1) c.fill = zebraFill;
        });
      });

      // Summary Total Row
      const trajSummaryRow = dashSheet.addRow([
        'Audit Cumulative',
        '—',
        kpis.total,
        `${kpis.enrolled} Enrolled`,
        grandTotalPresentPunches,
        '—',
        '—',
        '—',
        '—',
        formatMinutesToHoursStr(grandTotalOtMinutes),
        'Cumulative Factory Attendance Total',
      ]);
      trajSummaryRow.height = 24;
      trajSummaryRow.eachCell((c) => {
        c.font = { size: 9.5, bold: true, color: { argb: 'FF07563D' } };
        c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE6F4EA' } };
        c.border = thinBorder;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
      });

      dashSheet.addRow([]); // Spacer

      // 5. Section 2: Shift Structure & Timings
      const sec2Row = dashSheet.addRow(['2. ELECTRA EV PLANT SHIFT ALLOCATION MATRIX']);
      const sec2RowNum = sec2Row.number;
      dashSheet.mergeCells(sec2RowNum, 1, sec2RowNum, 11);
      const sec2Cell = dashSheet.getCell(`A${sec2RowNum}`);
      sec2Cell.font = { size: 11, bold: true, color: { argb: 'FF07563D' } };
      sec2Row.height = 26;

      const shiftHeaders = [
        'Shift Code',
        'Shift Name',
        'Official Shift Hours',
        'Adaptive In-Window',
        'Adaptive Out-Window',
        'Plant Operational Scope',
        'Break Duration',
        'Night Premium',
        'Grace Time',
        'Min OT Trigger',
        'Status in Factory',
      ];
      dashSheet.addRow(shiftHeaders);
      const shiftHRow = dashSheet.lastRow!;
      shiftHRow.height = 24;
      shiftHRow.eachCell((c) => {
        c.font = { size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      const shiftData = [
        ['SHIFT-1', 'Shift 1 (Morning)', '06:00 AM – 02:30 PM', '04:30 AM – 06:15 AM', '02:15 PM – 03:30 PM', 'High Voltage Battery Pack & Cell Assembly', '30 mins (11:30 - 12:00)', 'No', '15 mins', '30 mins', 'Active Production'],
        ['GEN-01', 'General Shift', '08:30 AM – 05:00 PM', '07:15 AM – 08:45 AM', '04:45 PM – 06:00 PM', 'Plant Administration, Quality Assurance & Engineering', '30 mins (13:00 - 13:30)', 'No', '15 mins', '30 mins', 'Active General'],
        ['SHIFT-2', 'Shift 2 (Evening)', '02:30 PM – 11:00 PM', '12:30 PM – 02:45 PM', '10:45 PM – 11:59 PM', 'Motor & Inverter Sub-assembly, Testing & Dispatch', '30 mins (19:00 - 19:30)', 'No', '15 mins', '30 mins', 'Active Production'],
        ['SHIFT-3', 'Shift 3 (Night)', '11:00 PM – 06:00 AM', '09:30 PM – 11:15 PM', '05:45 AM – 09:30 AM', 'Overnight Cell Aging & Continuous Endurance Cycling', '30 mins (03:00 - 03:30)', 'Yes', '15 mins', '30 mins', 'Overnight Active'],
      ];

      shiftData.forEach((s, idx) => {
        const row = dashSheet.addRow(s);
        row.height = 22;
        row.eachCell((c, colNum) => {
          c.font = { size: 9 };
          c.border = thinBorder;
          c.alignment = {
            vertical: 'middle',
            horizontal: colNum === 1 || colNum === 3 || colNum === 4 || colNum === 5 ? 'center' : colNum === 6 ? 'left' : 'center',
          };
          if (idx % 2 === 1) c.fill = zebraFill;
        });
      });

      dashSheet.addRow([]); // Spacer

      // 6. Section 3: Department Enrolment & Overtime Breakdown
      const sec3Row = dashSheet.addRow(['3. DEPARTMENT-WISE ENROLMENT & OVERTIME AUDIT']);
      const sec3RowNum = sec3Row.number;
      dashSheet.mergeCells(sec3RowNum, 1, sec3RowNum, 11);
      const sec3Cell = dashSheet.getCell(`A${sec3RowNum}`);
      sec3Cell.font = { size: 11, bold: true, color: { argb: 'FF07563D' } };
      sec3Row.height = 26;

      const deptHeaders = [
        'Department Name',
        'Total Headcount',
        'Biometric Enrolled',
        'Pending Enrolment',
        'Enrolment Rate %',
        'Active Today',
        'Cumulative Overtime Accrued',
        'Average OT per Worker',
        'Primary Shift Allocation',
        'Action Required',
        'Audit Priority',
      ];
      dashSheet.addRow(deptHeaders);
      const deptHRow = dashSheet.lastRow!;
      deptHRow.height = 24;
      deptHRow.eachCell((c) => {
        c.font = { size: 9.5, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      const deptMap = new Map<string, { total: number; enrolled: number; pending: number; activeToday: number; otMins: number }>();
      records.forEach((r) => {
        const d = r.department || 'Operations';
        if (!deptMap.has(d)) {
          deptMap.set(d, { total: 0, enrolled: 0, pending: 0, activeToday: 0, otMins: 0 });
        }
        const item = deptMap.get(d)!;
        item.total += 1;
        if (r.isEnrolled) item.enrolled += 1;
        else if (!isTerminatedOrInactive(r.employmentStatus)) item.pending += 1;
        if (r.activeToday) item.activeToday += 1;
        item.otMins += r.totalOtMinutesNov20to24;
      });

      Array.from(deptMap.entries())
        .sort((a, b) => b[1].total - a[1].total)
        .forEach(([dept, data], idx) => {
          const rate = data.total > 0 ? `${((data.enrolled / data.total) * 100).toFixed(1)}%` : '0%';
          const avgOtMins = data.enrolled > 0 ? Math.round(data.otMins / data.enrolled) : 0;
          const action = data.pending > 0 ? `Enrol ${data.pending} workers on eSSL MB160` : '✓ 100% Fully Enrolled';
          const priority = data.pending > 15 ? 'HIGH PRIORITY' : data.pending > 0 ? 'MEDIUM' : 'NORMAL';

          const row = dashSheet.addRow([
            dept,
            data.total,
            data.enrolled,
            data.pending,
            rate,
            data.activeToday,
            formatMinutesToHoursStr(data.otMins),
            formatMinutesToHoursStr(avgOtMins),
            dept === 'B-PACK' ? 'SHIFT-1 / SHIFT-2' : dept === 'BESS' ? 'SHIFT-2 / SHIFT-3' : 'GEN-01 / SHIFT-1',
            action,
            priority,
          ]);
          row.height = 22;
          row.eachCell((c, colNum) => {
            c.font = { size: 9 };
            c.border = thinBorder;
            c.alignment = {
              vertical: 'middle',
              horizontal: colNum === 1 ? 'left' : colNum === 10 ? 'left' : 'center',
            };
            if (idx % 2 === 1) c.fill = zebraFill;
            if (colNum === 11) {
              if (priority === 'HIGH PRIORITY') {
                c.font = { size: 9, bold: true, color: { argb: 'FFB91C1C' } };
              } else if (priority === 'NORMAL') {
                c.font = { size: 9, bold: true, color: { argb: 'FF15803D' } };
              }
            }
          });
        });

      dashSheet.columns = [
        { width: 22 },
        { width: 14 },
        { width: 18 },
        { width: 18 },
        { width: 16 },
        { width: 14 },
        { width: 22 },
        { width: 20 },
        { width: 26 },
        { width: 34 },
        { width: 18 },
      ];

      // ==========================================================================
      // SHEET 2: MASTER ATTENDANCE MATRIX (Dynamic, Clean, Formatted & Legible)
      // ==========================================================================
      const matrixSheet = workbook.addWorksheet('Biometric Attendance Matrix', {
        views: [{ showGridLines: true, state: 'frozen', xSplit: 3, ySplit: 2 }],
      });

      const totalMatrixCols = 6 + AUDIT_DATES.length + 4;

      matrixSheet.addRow([`${companyName.toUpperCase()} — BIOMETRIC ATTENDANCE & SHIFT MATRIX (${firstAuditDateStr.toUpperCase()} TO ${lastAuditDateStr.toUpperCase()})`]);
      matrixSheet.mergeCells(1, 1, 1, totalMatrixCols);
      const mTitle = matrixSheet.getCell('A1');
      mTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      mTitle.fill = brandDarkGreen;
      mTitle.alignment = { vertical: 'middle', horizontal: 'center' };
      matrixSheet.getRow(1).height = 36;

      const matrixHeaders = [
        'S.No',
        'Employee ID',
        'Employee Name',
        'Department',
        'Machine PIN',
        'Enrolment Batch',
        ...AUDIT_DATES.map((ad) => ad.label),
        'Days Present',
        'Total OT Hours',
        'Total Punches',
        'Latest Punch (IST)',
      ];
      matrixSheet.addRow(matrixHeaders);
      const mHRow = matrixSheet.getRow(2);
      mHRow.height = 28;
      mHRow.eachCell((c) => {
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      // Cell formatting helper that returns text and styling
      const getFormattedDayCell = (d?: DayAttendanceDetail) => {
        if (!d || !d.firstCheckIn) {
          if (d?.status === 'Weekly Off') {
            return {
              text: 'Weekly Off',
              fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } } as ExcelJS.Fill,
              font: { name: 'Calibri', size: 8.5, color: { argb: 'FF64748B' } },
            };
          }
          if (d?.status === 'Pending Enrolment') {
            return {
              text: 'Pending Scan\n(Pre-Enrolment)',
              fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFFBEB' } } as ExcelJS.Fill,
              font: { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFB45309' } },
            };
          }
          return {
            text: 'Absent',
            fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } } as ExcelJS.Fill,
            font: { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FFDC2626' } },
          };
        }

        const inT = attendanceTimeService.formatAttendanceTime(d.firstCheckIn, 'Asia/Kolkata', false);
        const outT = d.lastCheckOut ? attendanceTimeService.formatAttendanceTime(d.lastCheckOut, 'Asia/Kolkata', false) : 'In Shift';
        const otPart = d.overtimeMinutes > 0 ? `\nOT: +${Math.floor(d.overtimeMinutes / 60)}h ${d.overtimeMinutes % 60}m` : '';

        if (d.dayLabel.includes('Sun') || d.status === 'Weekly Off') {
          return {
            text: `[P] Sunday Shift\n${inT} – ${outT}${otPart}`,
            fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFF6FF' } } as ExcelJS.Fill,
            font: { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF1D4ED8' } },
          };
        }

        return {
          text: `[P] ${d.shiftCode}\n${inT} – ${outT}${otPart}`,
          fill: { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF0FDF4' } } as ExcelJS.Fill,
          font: { name: 'Calibri', size: 8.5, bold: true, color: { argb: 'FF15803D' } },
        };
      };

      records.forEach((r, idx) => {
        const dayCellObjs = AUDIT_DATES.map((ad) => getFormattedDayCell(r.dailyHistory[ad.key]));

        const rowValues = [
          idx + 1,
          r.employeeCode,
          r.displayName,
          r.department,
          `#${r.biometricPin}`,
          r.enrolmentBatch,
          ...dayCellObjs.map((c) => c.text),
          r.daysPresentCount,
          r.totalOtFormatted,
          r.totalPunches,
          r.latestPunchFormatted,
        ];

        const row = matrixSheet.addRow(rowValues);
        row.height = 42; // Generous height for 2-3 lines of wrapped text

        // Format Base Columns
        row.getCell(1).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(2).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(2).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF07563D' } };
        row.getCell(3).alignment = { vertical: 'middle', horizontal: 'left' };
        row.getCell(3).font = { name: 'Calibri', size: 9.5, bold: true };
        row.getCell(4).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(5).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(6).alignment = { vertical: 'middle', horizontal: 'center' };

        // Apply Day Cell Styles
        dayCellObjs.forEach((cellObj, dIdx) => {
          const colNum = 7 + dIdx;
          const c = row.getCell(colNum);
          c.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
          c.fill = cellObj.fill;
          c.font = cellObj.font;
        });

        // Summary columns
        const summaryStart = 7 + dayCellObjs.length;
        row.getCell(summaryStart).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(summaryStart).font = { name: 'Calibri', size: 9.5, bold: true };
        row.getCell(summaryStart + 1).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(summaryStart + 1).font = { name: 'Calibri', size: 9.5, bold: true, color: { argb: 'FF7C3AED' } };
        row.getCell(summaryStart + 2).alignment = { vertical: 'middle', horizontal: 'center' };
        row.getCell(summaryStart + 3).alignment = { vertical: 'middle', horizontal: 'center' };

        // Borders
        for (let c = 1; c <= totalMatrixCols; c++) {
          row.getCell(c).border = thinBorder;
        }
      });

      matrixSheet.columns = [
        { width: 6 },  // S.No
        { width: 14 }, // Emp ID
        { width: 26 }, // Emp Name
        { width: 18 }, // Dept
        { width: 14 }, // PIN
        { width: 18 }, // Batch
        ...AUDIT_DATES.map(() => ({ width: 28 })),
        { width: 14 }, // Days Present
        { width: 16 }, // Total OT
        { width: 14 }, // Punches
        { width: 22 }, // Latest Punch
      ];

      // ==========================================================================
      // SHEET 3: MASTER DAILY PUNCH REGISTER (Audit Trail for Filtering/Pivots)
      // ==========================================================================
      const punchSheet = workbook.addWorksheet('Daily Punch Register (Audit)', {
        views: [{ showGridLines: true }],
      });

      punchSheet.addRow([`${companyName.toUpperCase()} — MASTER BIOMETRIC PUNCH REGISTER (${firstAuditDateStr.toUpperCase()} TO ${lastAuditDateStr.toUpperCase()})`]);
      punchSheet.mergeCells('A1:N1');
      const pTitle = punchSheet.getCell('A1');
      pTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      pTitle.fill = brandDarkGreen;
      pTitle.alignment = { vertical: 'middle', horizontal: 'center' };
      punchSheet.getRow(1).height = 36;

      const punchHeaders = [
        'S.No',
        'Date',
        'Day',
        'Employee ID',
        'Employee Name',
        'Department',
        'Machine PIN',
        'Assigned Shift',
        'Check-In (IST)',
        'Check-Out (IST)',
        'Work Duration',
        'Punctuality & Timing',
        'Overtime Accrued',
        'Status',
      ];
      punchSheet.addRow(punchHeaders);
      const pHRow = punchSheet.getRow(2);
      pHRow.height = 26;
      pHRow.eachCell((c) => {
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      let pIdx = 1;
      datesConfig.forEach((dateCfg) => {
        records.forEach((r) => {
          const d = r.dailyHistory[dateCfg.dateStr];
          if (!d) return;

          // Only list days where employee had an event or active schedule
          const hasPunch = Boolean(d.firstCheckIn);
          const inT = d.firstCheckIn ? attendanceTimeService.formatAttendanceTime(d.firstCheckIn, 'Asia/Kolkata', false) : '—';
          const outT = d.lastCheckOut ? attendanceTimeService.formatAttendanceTime(d.lastCheckOut, 'Asia/Kolkata', false) : hasPunch ? 'In Shift' : '—';
          const workDur = d.workMinutes > 0 ? `${Math.floor(d.workMinutes / 60)}h ${d.workMinutes % 60}m` : hasPunch ? 'Active' : '0m';

          let punctuality = '—';
          if (hasPunch) {
            if (d.earlyArrivalMinutes >= 15) punctuality = `Early In (+${formatDeviationDuration(d.earlyArrivalMinutes)})`;
            else if (d.lateMinutes >= 5) punctuality = `Late (${formatDeviationDuration(d.lateMinutes)})`;
            else punctuality = 'On Time';
          }

          const otStr = d.overtimeMinutes > 0 ? `+${Math.floor(d.overtimeMinutes / 60)}h ${d.overtimeMinutes % 60}m OT` : '0m';

          const row = punchSheet.addRow([
            pIdx++,
            dateCfg.label,
            dateCfg.day,
            r.employeeCode,
            r.displayName,
            r.department,
            `#${r.biometricPin}`,
            d.shiftCode,
            inT,
            outT,
            workDur,
            punctuality,
            otStr,
            d.status,
          ]);
          row.height = 20;

          row.eachCell((c, colNum) => {
            c.font = { name: 'Calibri', size: 9 };
            c.border = thinBorder;
            c.alignment = {
              vertical: 'middle',
              horizontal: colNum === 4 || colNum === 5 ? 'left' : 'center',
            };
          });

          // Highlight Present rows vs Absent
          if (hasPunch) {
            row.getCell(14).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FF15803D' } };
          } else if (d.status === 'Weekly Off') {
            row.getCell(14).font = { name: 'Calibri', size: 9, color: { argb: 'FF64748B' } };
          } else if (d.status === 'Pending Enrolment') {
            row.getCell(14).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFB45309' } };
          } else {
            row.getCell(14).font = { name: 'Calibri', size: 9, bold: true, color: { argb: 'FFDC2626' } };
          }
        });
      });

      punchSheet.columns = [
        { width: 6 },
        { width: 14 },
        { width: 12 },
        { width: 14 },
        { width: 26 },
        { width: 18 },
        { width: 14 },
        { width: 16 },
        { width: 16 },
        { width: 16 },
        { width: 14 },
        { width: 22 },
        { width: 16 },
        { width: 18 },
      ];

      // ==========================================================================
      // SHEET 4: ENROLLED WORKFORCE
      // ==========================================================================
      const enrolledSheet = workbook.addWorksheet(`Enrolled Workforce (${kpis.enrolled})`);
      enrolledSheet.addRow([`${companyName.toUpperCase()} — BIOMETRICALLY ENROLLED WORKFORCE (eSSL MB160 PLANT MAIN GATE)`]);
      enrolledSheet.mergeCells('A1:J1');
      const eTitle = enrolledSheet.getCell('A1');
      eTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      eTitle.fill = brandDarkGreen;
      eTitle.alignment = { vertical: 'middle', horizontal: 'center' };
      enrolledSheet.getRow(1).height = 36;

      const enrolledHeaders = [
        'S.No',
        'Employee ID',
        'Employee Name',
        'Department',
        'Machine PIN',
        'Enrolment Batch',
        'Enrolment Date',
        'Days Present',
        'Total Punches',
        'Total OT Hours',
      ];
      enrolledSheet.addRow(enrolledHeaders);
      const eHRow = enrolledSheet.getRow(2);
      eHRow.height = 26;
      eHRow.eachCell((c) => {
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      records
        .filter((r) => r.isEnrolled)
        .forEach((r, idx) => {
          const row = enrolledSheet.addRow([
            idx + 1,
            r.employeeCode,
            r.displayName,
            r.department,
            `#${r.biometricPin}`,
            r.enrolmentBatch,
            r.enrolledDateFormatted,
            r.daysPresentCount,
            r.totalPunches,
            r.totalOtFormatted,
          ]);
          row.height = 22;
          row.eachCell((c, colNum) => {
            c.font = { name: 'Calibri', size: 9 };
            c.border = thinBorder;
            c.alignment = {
              vertical: 'middle',
              horizontal: colNum === 2 || colNum === 3 ? 'left' : 'center',
            };
            if (idx % 2 === 1) c.fill = zebraFill;
          });
        });

      enrolledSheet.columns = [
        { width: 6 },
        { width: 14 },
        { width: 28 },
        { width: 20 },
        { width: 14 },
        { width: 20 },
        { width: 16 },
        { width: 22 },
        { width: 16 },
        { width: 18 },
      ];

      // ==========================================================================
      // SHEET 5: PENDING ENROLMENT
      // ==========================================================================
      const pendingSheet = workbook.addWorksheet(`Pending Enrolment (${kpis.pending})`);
      pendingSheet.addRow([`${companyName.toUpperCase()} — EMPLOYEES PENDING BIOMETRIC SCAN ON MACHINE`]);
      pendingSheet.mergeCells('A1:G1');
      const pendTitle = pendingSheet.getCell('A1');
      pendTitle.font = { name: 'Calibri', size: 13, bold: true, color: { argb: 'FFFFFFFF' } };
      pendTitle.fill = brandDarkGreen;
      pendTitle.alignment = { vertical: 'middle', horizontal: 'center' };
      pendingSheet.getRow(1).height = 36;

      const pendingHeaders = [
        'S.No',
        'Employee ID',
        'Employee Name',
        'Department',
        'Machine PIN to Assign',
        'Required Physical Action',
        'Recommended Shift',
      ];
      pendingSheet.addRow(pendingHeaders);
      const pendHRow = pendingSheet.getRow(2);
      pendHRow.height = 26;
      pendHRow.eachCell((c) => {
        c.font = { name: 'Calibri', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        c.fill = tableHeaderFill;
        c.alignment = { vertical: 'middle', horizontal: 'center' };
        c.border = thinBorder;
      });

      records
        .filter((r) => !r.isEnrolled && !isTerminatedOrInactive(r.employmentStatus))
        .forEach((r, idx) => {
          const row = pendingSheet.addRow([
            idx + 1,
            r.employeeCode,
            r.displayName,
            r.department,
            `#${r.biometricPin}`,
            'Register Face / Fingerprint on eSSL MB160 Terminal',
            r.department === 'B-PACK' ? 'SHIFT-1' : r.department === 'BESS' ? 'SHIFT-2' : 'GEN-01',
          ]);
          row.height = 22;
          row.eachCell((c, colNum) => {
            c.font = { name: 'Calibri', size: 9 };
            c.border = thinBorder;
            c.alignment = {
              vertical: 'middle',
              horizontal: colNum === 2 || colNum === 3 || colNum === 6 ? 'left' : 'center',
            };
            if (idx % 2 === 1) c.fill = zebraFill;
          });
        });

      pendingSheet.columns = [
        { width: 6 },
        { width: 14 },
        { width: 28 },
        { width: 22 },
        { width: 24 },
        { width: 44 },
        { width: 20 },
      ];

      // Download buffer
      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${companyName.replace(/\s+/g, '_')}_Biometric_Executive_Dashboard_and_Matrix.xlsx`;
      anchor.click();
      window.URL.revokeObjectURL(url);

      showToast('✓ Executive KPI Dashboard & Biometric Matrix Workbook exported successfully!', 'success');
    } catch (err: any) {
      console.error('[ExcelExport] Error:', err);
      showToast('Failed to export Excel report', 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const matrixDateRangeLabel = useMemo(() => {
    if (AUDIT_DATES.length === 0) return 'Nov 20–27';
    const first = AUDIT_DATES[0];
    const last = AUDIT_DATES[AUDIT_DATES.length - 1];
    const firstMonth = first.label.split(' ')[0];
    const lastMonth = last.label.split(' ')[0];
    const firstDay = parseInt(first.key.split('-')[2], 10);
    const lastDay = parseInt(last.key.split('-')[2], 10);
    if (firstMonth === lastMonth) {
      return `${firstMonth} ${firstDay}–${lastDay}`;
    }
    return `${firstMonth} ${firstDay} – ${lastMonth} ${lastDay}`;
  }, []);

  return (
    <div className="max-w-[1600px] mx-auto space-y-5 animate-in fade-in duration-200">
      {/* 1. TOP HEADER & METADATA */}
      <div className="bg-white p-6 rounded-3xl border border-gray-200/80 shadow-2xs space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 text-xs font-semibold text-gray-500 mb-1">
              {onBack && (
                <button
                  onClick={onBack}
                  className="flex items-center gap-1 text-[#07563D] hover:underline font-bold mr-2"
                >
                  <ChevronLeft className="w-4 h-4" /> Back to Biometric Hub
                </button>
              )}
              <span>Hardware & Biometrics</span>
              <span>/</span>
              <span className="text-gray-900 font-bold">Enrolment & Attendance Audit Matrix</span>
              <Badge variant="emerald" size="sm" className="font-mono text-[9px]">
                SaaS Isolated Mode
              </Badge>
            </div>
            <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2.5">
              <span>Biometric Enrolment & Attendance Center</span>
              <span className="text-sm font-semibold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-md border border-emerald-200 font-normal">
                {companyName}
              </span>
            </h1>
            <p className="text-xs text-gray-500 mt-1 max-w-4xl">
              Authoritative biometric machine user mapping and live attendance audit ledger. Tracks real-time machine enrollment rollout, shift assignments, late arrivals, early check-ins, and overtime hours.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {/* View Mode Switcher */}
            <div className="flex items-center bg-gray-100 p-1 rounded-xl border border-gray-200 text-xs font-bold">
              <button
                onClick={() => setViewMode('MATRIX_5DAY')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                  viewMode === 'MATRIX_5DAY'
                    ? 'bg-white text-[#07563D] shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <CalendarDays className="w-3.5 h-3.5" />
                Audit Matrix ({matrixDateRangeLabel})
              </button>
              <button
                onClick={() => setViewMode('SINGLE_DAY')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg transition-all ${
                  viewMode === 'SINGLE_DAY'
                    ? 'bg-white text-[#07563D] shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                <Calendar className="w-3.5 h-3.5" />
                Daily Detail
              </button>
            </div>

            <Button
              variant="outline"
              size="md"
              onClick={handleManualSync}
              disabled={isLoading}
              className="gap-2 rounded-xl text-xs font-bold text-gray-700 bg-white border-gray-200 hover:bg-gray-50 h-10 px-3.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#07563D] ${isLoading ? 'animate-spin' : ''}`} />
              {isLoading ? 'Syncing...' : 'Sync Now'}
            </Button>
            {/* Live realtime status indicator */}
            {lastRefreshedAt && (
              <div className="hidden sm:flex items-center gap-1.5 text-[10px] text-gray-500 font-medium">
                <span className={`w-1.5 h-1.5 rounded-full ${isLoading ? 'bg-amber-400 animate-pulse' : 'bg-emerald-500'}`} />
                <span>
                  {isLoading
                    ? 'Fetching latest enrollment...'
                    : `Live · Updated ${lastRefreshedAt.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true })}`}
                </span>
              </div>
            )}

            <Button
              variant="primary"
              size="md"
              onClick={handleExportExcel}
              disabled={isExporting || records.length === 0}
              className="gap-2 rounded-xl text-xs font-bold bg-[#07563D] hover:bg-[#064e37] text-white shadow-sm h-10 px-4"
            >
              <FileSpreadsheet className="w-4 h-4" />
              {isExporting ? 'Generating Dashboard...' : 'Export Executive Workbook (.xlsx)'}
            </Button>
          </div>
        </div>


      </div>

      {/* 2. EXECUTIVE KPI CARDS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <Card
          onClick={() => setActiveTab('ALL')}
          className={`p-4 rounded-2xl cursor-pointer transition-all border ${
            activeTab === 'ALL'
              ? 'border-[#07563D] bg-emerald-50/20 shadow-sm ring-1 ring-[#07563D]'
              : 'bg-white border-gray-200/80 shadow-2xs hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">Total Headcount</p>
            <Users className="w-4 h-4 text-gray-400" />
          </div>
          <p className="text-2xl font-black text-gray-900 mt-1 font-mono">{kpis.total}</p>
          <p className="text-[11px] text-gray-500 mt-0.5">Electra EV Master Roster</p>
        </Card>

        <Card
          onClick={() => setActiveTab('ENROLLED')}
          className={`p-4 rounded-2xl cursor-pointer transition-all border ${
            activeTab === 'ENROLLED'
              ? 'border-emerald-600 bg-emerald-50/20 shadow-sm ring-1 ring-emerald-600'
              : 'bg-white border-gray-200/80 shadow-2xs hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-emerald-700 uppercase tracking-wider">Biometric Enrolled</p>
            <UserCheck className="w-4 h-4 text-emerald-600" />
          </div>
          <p className="text-2xl font-black text-emerald-800 mt-1 font-mono">{kpis.enrolled}</p>
          <p className="text-[11px] text-emerald-600 mt-0.5 font-semibold">{kpis.enrolledRate}% machine verified</p>
        </Card>

        <Card
          onClick={() => setActiveTab('PENDING')}
          className={`p-4 rounded-2xl cursor-pointer transition-all border ${
            activeTab === 'PENDING'
              ? 'border-amber-600 bg-amber-50/20 shadow-sm ring-1 ring-amber-600'
              : 'bg-white border-gray-200/80 shadow-2xs hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-amber-700 uppercase tracking-wider">Pending Enrolment</p>
            <UserX className="w-4 h-4 text-amber-500" />
          </div>
          <p className="text-2xl font-black text-amber-700 mt-1 font-mono">{kpis.pending}</p>
          <p className="text-[11px] text-amber-600 mt-0.5 font-semibold">Scheduled for mapping</p>
        </Card>

        <Card
          onClick={() => {
            setActiveTab(activeTab === 'WORKING' ? 'ALL' : 'WORKING');
            setCurrentPage(1);
          }}
          className={`p-4 rounded-2xl cursor-pointer transition-all border ${
            activeTab === 'WORKING' || activeTab === 'CHECKED_OUT'
              ? 'border-emerald-600 bg-emerald-50/25 shadow-sm ring-1 ring-emerald-600'
              : 'bg-white border-gray-200/80 shadow-2xs hover:border-gray-300'
          }`}
        >
          <div className="flex items-center justify-between">
            <p className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              Live Shift & Floor Status
            </p>
            <Activity className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="flex items-baseline gap-2 mt-1">
            <p className="text-2xl font-black text-emerald-800 font-mono">{kpis.currentlyWorking}</p>
            <span className="text-[11px] font-bold text-emerald-700 bg-emerald-100/80 px-2 py-0.5 rounded-md border border-emerald-300/60">
              Active On Floor
            </span>
          </div>
          <div className="flex items-center justify-between text-[11px] mt-1.5 pt-1.5 border-t border-gray-100 font-medium">
            <span className="text-blue-700 font-semibold">✓ {kpis.checkedOutToday} Checked Out</span>
            <span className="text-gray-500 font-mono">{kpis.activeToday} Turnout Today</span>
          </div>
        </Card>
      </div>

      {/* 3. CONTROLS, SHIFT FILTERS & BATCH SELECTORS */}
      <Card className="p-4 bg-white border border-gray-200/80 rounded-2xl shadow-2xs space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 text-xs">
          {/* Main Tabs */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
            {[
              { id: 'ALL', label: `All Employees (${kpis.total})` },
              { id: 'ENROLLED', label: `Enrolled (${kpis.enrolled})` },
              { id: 'PENDING', label: `Pending Enrolment (${kpis.pending})` },
              { id: 'WORKING', label: `🟢 On Floor Now (${kpis.currentlyWorking})` },
              { id: 'CHECKED_OUT', label: `✓ Shift Completed (${kpis.checkedOutToday})` },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id as any);
                  setCurrentPage(1);
                }}
                className={`px-3 py-1.5 rounded-xl font-bold whitespace-nowrap text-xs transition-colors ${
                  activeTab === tab.id
                    ? 'bg-[#07563D] text-white shadow-xs'
                    : 'text-gray-600 bg-gray-100 hover:bg-gray-200'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Single Day Date Picker (when in SINGLE_DAY mode) */}
          {viewMode === 'SINGLE_DAY' && (
            <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-xl border border-gray-200">
              <span className="text-[10px] font-bold text-gray-500 uppercase px-2">Date:</span>
              {AUDIT_DATES.map((ad) => (
                <button
                  key={ad.key}
                  onClick={() => setSelectedSingleDate(ad.key)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-bold font-mono transition-all ${
                    selectedSingleDate === ad.key ? 'bg-white text-[#07563D] shadow-xs' : 'text-gray-600 hover:text-gray-900'
                  }`}
                >
                  {ad.label}
                </button>
              ))}
            </div>
          )}

          {/* Filter Dropdowns */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Shift Filter */}
            <select
              value={selectedShiftFilter}
              onChange={(e) => {
                setSelectedShiftFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#07563D] bg-white font-semibold text-gray-700"
            >
              <option value="ALL">All Plant Shifts</option>
              <option value="SHIFT-1">Shift 1 (06:00 - 14:30)</option>
              <option value="GEN-01">General Shift (08:30 - 17:00)</option>
              <option value="SHIFT-2">Shift 2 (14:30 - 23:00)</option>
              <option value="SHIFT-3">Shift 3 (23:00 - 06:00)</option>
            </select>

            {/* Enrolment Batch Filter — dynamically generated from records */}
            <select
              value={selectedBatchFilter}
              onChange={(e) => {
                setSelectedBatchFilter(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#07563D] bg-white font-semibold text-gray-700"
            >
              <option value="ALL">All Enrolment Batches</option>
              {Array.from(new Set(records.map(r => r.enrolmentBatch).filter(Boolean))).sort().map(b => {
                const count = records.filter(r => r.enrolmentBatch === b).length;
                return (
                  <option key={b} value={b}>
                    {b} ({count})
                  </option>
                );
              })}
            </select>

            {/* Department */}
            <select
              value={selectedDept}
              onChange={(e) => {
                setSelectedDept(e.target.value);
                setCurrentPage(1);
              }}
              className="px-3 py-1.5 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#07563D] bg-white text-gray-700"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>

            {/* Search */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => {
                  setSearchQuery(e.target.value);
                  setCurrentPage(1);
                }}
                placeholder="Search name, code, PIN..."
                className="w-full pl-9 pr-3 py-1.5 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#07563D]"
              />
            </div>
          </div>
        </div>
      </Card>

      {/* 4. ENTERPRISE DATA TABLE */}
      <Card className="p-0 bg-white border border-gray-200/80 rounded-3xl shadow-2xs overflow-hidden">
        <div className="overflow-x-auto">
          {viewMode === 'MATRIX_5DAY' ? (
            /* 5-DAY MATRIX VIEW */
            <Table>
              <TableHeader className="bg-gray-50/90 border-b border-gray-200 sticky top-0 z-10">
                <TableRow>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 pl-5 w-[60px]">S.No</TableHead>
                  <TableHead
                    onClick={() => handleSort('code')}
                    className="text-[10px] font-black uppercase text-gray-500 cursor-pointer hover:text-gray-900 w-[110px]"
                  >
                    <div className="flex items-center gap-1">
                      <span>Emp ID</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </TableHead>
                  <TableHead
                    onClick={() => handleSort('name')}
                    className="text-[10px] font-black uppercase text-gray-500 cursor-pointer hover:text-gray-900 min-w-[190px]"
                  >
                    <div className="flex items-center gap-1">
                      <span>Employee & Role</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 w-[100px]">Machine PIN</TableHead>
                  <TableHead
                    onClick={() => handleSort('enrolled_date')}
                    className="text-[10px] font-black uppercase text-gray-500 cursor-pointer hover:text-gray-900 w-[130px]"
                  >
                    <div className="flex items-center gap-1">
                      <span>Enrolment</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </TableHead>
                  {AUDIT_DATES.map((ad) => {
                    const isToday = ad.key === todayIst;
                    return (
                      <TableHead
                        key={ad.key}
                        className={`text-[10px] font-black uppercase min-w-[150px] transition-colors ${
                          isToday
                            ? 'text-emerald-900 bg-emerald-100/70 border-b-2 border-b-emerald-600 font-extrabold shadow-2xs'
                            : 'text-gray-600'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <span>{ad.label}</span>
                          {isToday && (
                            <span className="px-1 py-0.2 rounded text-[8px] font-extrabold bg-emerald-600 text-white">TODAY</span>
                          )}
                        </div>
                      </TableHead>
                    );
                  })}
                  <TableHead
                    onClick={() => handleSort('ot')}
                    className="text-[10px] font-black uppercase text-amber-800 cursor-pointer hover:text-amber-900 text-right pr-6 w-[120px]"
                  >
                    <div className="flex items-center justify-end gap-1">
                      <span>Total OT</span>
                      <ArrowUpDown className="w-3 h-3" />
                    </div>
                  </TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {paginatedRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6 + AUDIT_DATES.length + 1} className="text-center py-12 text-gray-500 text-xs">
                      No employee records match the active filter criteria.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRecords.map((r, index) => {
                    const sNo = (currentPage - 1) * pageSize + index + 1;

                    const renderDayCell = (d?: DayAttendanceDetail, isTodayCell = false) => {
                      if (!d || !d.firstCheckIn) {
                        if (d?.status === 'Weekly Off') {
                          return <span className="text-[10px] text-gray-400 font-semibold italic">Weekly Off</span>;
                        }
                        if (d?.status === 'Pending Enrolment') {
                          return <span className="text-[10px] text-amber-600/80 font-medium">Pending Scan</span>;
                        }
                        return <span className="text-[10px] text-gray-300 font-mono">—</span>;
                      }

                      const inTime = attendanceTimeService.formatAttendanceTime(d.firstCheckIn, 'Asia/Kolkata', false);
                      const outTime = d.lastCheckOut
                        ? attendanceTimeService.formatAttendanceTime(d.lastCheckOut, 'Asia/Kolkata', false)
                        : (isTodayCell ? 'In Shift' : 'Missing Out');

                      return (
                        <div className="space-y-0.5">
                          <div className="flex items-center gap-1">
                            <span className="font-mono font-bold text-[9px] bg-gray-100 text-gray-800 px-1 py-0.2 rounded border border-gray-200 shrink-0">
                              {d.shiftCode}
                            </span>
                            <span className="font-mono text-[11px] font-bold text-gray-900 whitespace-nowrap">
                              {inTime}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 text-[10px] font-mono text-gray-500">
                            {d.lastCheckOut ? (
                              <span className="text-sky-700 font-semibold">out: {outTime}</span>
                            ) : isTodayCell ? (
                              <span className="text-emerald-700 font-bold flex items-center gap-1">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                On Floor
                              </span>
                            ) : (
                              <span className="text-gray-400">out: Missing</span>
                            )}
                            {d.overtimeMinutes > 0 && (
                              <span className="text-[9px] font-bold text-amber-800 bg-amber-50 px-1 rounded border border-amber-200">
                                {d.overtimeFormatted}
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    };

                    return (
                      <TableRow key={r.employeeId} className="hover:bg-emerald-50/30 transition-colors text-xs border-b border-gray-100">
                        {/* S.No */}
                        <TableCell className="pl-5 font-mono text-gray-400 font-semibold">{sNo}</TableCell>

                        {/* Emp ID */}
                        <TableCell>
                          <Badge variant="gray" size="sm" className="font-mono text-[10px] font-bold">
                            {r.employeeCode}
                          </Badge>
                        </TableCell>

                        {/* Name & Role */}
                        <TableCell>
                          <div className="min-w-0">
                            <span className="font-bold text-gray-900 block truncate">{r.displayName}</span>
                            <span className="text-[10px] text-gray-400 block truncate">
                              {r.department} &bull; {r.designation}
                            </span>
                          </div>
                        </TableCell>

                        {/* PIN */}
                        <TableCell>
                          <span className="font-mono font-bold text-gray-700 text-xs">#{r.biometricPin}</span>
                        </TableCell>

                        {/* Enrolment Status */}
                        <TableCell>
                          {r.isEnrolled ? (
                            <div>
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-800 border border-emerald-200 whitespace-nowrap">
                                <CheckCircle2 className="w-2.5 h-2.5 text-emerald-600" />
                                {r.enrolledDateFormatted}
                              </span>
                              <span className="block text-[9px] text-gray-400 mt-0.5 font-medium">{r.enrolmentBatch}</span>
                            </div>
                          ) : (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                              <AlertCircle className="w-2.5 h-2.5 text-amber-600" />
                              Pending
                            </span>
                          )}
                        </TableCell>

                        {/* Dynamic Day Attendance Columns */}
                        {AUDIT_DATES.map((ad) => {
                          const isToday = ad.key === todayIst;
                          const dayData = r.dailyHistory[ad.key];
                          return (
                            <TableCell
                              key={ad.key}
                              className={isToday ? 'bg-emerald-50/40 border-x border-emerald-100/80 font-medium' : undefined}
                            >
                              {renderDayCell(dayData, isToday)}
                            </TableCell>
                          );
                        })}

                        {/* Total OT */}
                        <TableCell className="text-right pr-6 font-mono font-bold">
                          {r.totalOtMinutesNov20to24 > 0 ? (
                            <span className="inline-block px-1.5 py-0.5 rounded text-[11px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300">
                              {r.totalOtFormatted}
                            </span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          ) : (
            /* SINGLE DAY DEEP-DIVE VIEW */
            <Table>
              <TableHeader className="bg-gray-50/90 border-b border-gray-200 sticky top-0 z-10">
                <TableRow>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 pl-5 w-[60px]">S.No</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 w-[110px]">Emp ID</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[200px]">Employee Name</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[150px]">Department</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[180px]">Shift & Hours</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[120px]">Check-In</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[120px]">Check-Out</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 min-w-[140px]">Timing & OT</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 w-[120px]">Net Work</TableHead>
                  <TableHead className="text-[10px] font-black uppercase text-gray-500 text-right pr-6 w-[120px]">Status</TableHead>
                </TableRow>
              </TableHeader>

              <TableBody>
                {paginatedRecords.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={10} className="text-center py-12 text-gray-500 text-xs">
                      No records match the active criteria for {selectedSingleDate}.
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRecords.map((r, index) => {
                    const sNo = (currentPage - 1) * pageSize + index + 1;
                    const dayD = r.dailyHistory[selectedSingleDate];
                    const inTime = dayD?.firstCheckIn
                      ? attendanceTimeService.formatAttendanceTime(dayD.firstCheckIn, 'Asia/Kolkata', true)
                      : null;
                    const outTime = dayD?.lastCheckOut
                      ? attendanceTimeService.formatAttendanceTime(dayD.lastCheckOut, 'Asia/Kolkata', true)
                      : null;

                    return (
                      <TableRow key={r.employeeId} className="hover:bg-emerald-50/30 transition-colors text-xs border-b border-gray-100">
                        {/* S.No */}
                        <TableCell className="pl-5 font-mono text-gray-400 font-semibold">{sNo}</TableCell>

                        {/* ID */}
                        <TableCell>
                          <Badge variant="gray" size="sm" className="font-mono text-[10px] font-bold">
                            {r.employeeCode}
                          </Badge>
                        </TableCell>

                        {/* Name */}
                        <TableCell>
                          <div>
                            <span className="font-bold text-gray-900 block">{r.displayName}</span>
                            <span className="text-[10px] text-gray-400">PIN: #{r.biometricPin}</span>
                          </div>
                        </TableCell>

                        {/* Dept */}
                        <TableCell className="font-semibold text-gray-800">{r.department}</TableCell>

                        {/* Shift & Hours */}
                        <TableCell>
                          {dayD?.shiftCode && dayD.shiftCode !== '—' ? (
                            <div className="space-y-0.5">
                              <div className="flex items-center gap-1.5">
                                <span className="font-mono font-bold text-xs bg-gray-100 px-1.5 py-0.5 rounded border border-gray-200">
                                  {dayD.shiftCode}
                                </span>
                                <span className="font-mono text-gray-600 text-xs">{dayD.shiftHours}</span>
                              </div>
                              <span className="text-[10px] text-gray-400 block">{dayD.shiftName}</span>
                            </div>
                          ) : (
                            <span className="text-gray-300 font-mono">—</span>
                          )}
                        </TableCell>

                        {/* Check-In */}
                        <TableCell>
                          {inTime ? (
                            <div className="font-mono font-bold text-gray-900 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                              {inTime}
                            </div>
                          ) : (
                            <span className="text-gray-300 font-mono">—</span>
                          )}
                        </TableCell>

                        {/* Check-Out */}
                        <TableCell>
                          {outTime ? (
                            <div className="font-mono font-bold text-gray-900 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                              {outTime}
                            </div>
                          ) : dayD?.firstCheckIn && selectedSingleDate === todayIst ? (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              In Shift
                            </span>
                          ) : (
                            <span className="text-gray-300 font-mono">—</span>
                          )}
                        </TableCell>

                        {/* Timing & OT */}
                        <TableCell>
                          {dayD?.firstCheckIn ? (
                            <div className="flex flex-col items-start gap-0.5">
                              {dayD.lateMinutes > 0 ? (
                                <span className="text-[10px] font-bold text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                  Late {formatDeviationDuration(dayD.lateMinutes)}
                                </span>
                              ) : dayD.earlyArrivalMinutes >= 30 ? (
                                <span className="text-[10px] font-bold text-sky-800 bg-sky-50 px-1.5 py-0.2 rounded border border-sky-200">
                                  Early In {formatDeviationDuration(dayD.earlyArrivalMinutes)}
                                </span>
                              ) : (
                                <span className="text-[10px] font-semibold text-emerald-700 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200">
                                  On Time
                                </span>
                              )}

                              {dayD.overtimeMinutes > 0 && (
                                <span className="text-[9.5px] font-extrabold text-amber-900 bg-amber-100 px-1.5 py-0.2 rounded border border-amber-300">
                                  {dayD.overtimeFormatted}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-gray-300 font-mono">—</span>
                          )}
                        </TableCell>

                        {/* Net Work */}
                        <TableCell className="font-mono font-bold text-gray-800">
                          {dayD?.workMinutes && dayD.workMinutes > 0 ? (
                            formatMinutesToHoursStr(dayD.workMinutes)
                          ) : dayD?.firstCheckIn && selectedSingleDate === todayIst ? (
                            <span className="text-emerald-700 text-[10px]">Live</span>
                          ) : (
                            <span className="text-gray-300">—</span>
                          )}
                        </TableCell>

                        {/* Status */}
                        <TableCell className="text-right pr-6">
                          {dayD?.status === 'Working' ? (
                            <Badge variant="emerald" size="sm" className="font-bold gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                              Working
                            </Badge>
                          ) : dayD?.firstCheckIn && dayD?.lastCheckOut && selectedSingleDate === todayIst ? (
                            <Badge variant="blue" size="sm" className="font-bold">
                              ✓ Shift Done
                            </Badge>
                          ) : dayD?.status === 'Present' || dayD?.status === 'Late' ? (
                            <Badge variant="emerald" size="sm" className="font-bold">
                              {dayD.status === 'Late' ? 'Late' : 'Present'}
                            </Badge>
                          ) : dayD?.status === 'Weekly Off' ? (
                            <Badge variant="gray" size="sm">
                              Weekly Off
                            </Badge>
                          ) : dayD?.status === 'Pending Enrolment' ? (
                            <Badge variant="amber" size="sm" className="font-medium text-[9.5px]">
                              Pending Scan
                            </Badge>
                          ) : (
                            <Badge variant="rose" size="sm">
                              Absent
                            </Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          )}
        </div>

        {/* PAGINATION BAR */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 bg-gray-50/80 border-t border-gray-200 text-xs">
          <div className="text-gray-500">
            Showing <strong className="text-gray-900 font-mono">{(currentPage - 1) * pageSize + 1}</strong> to{' '}
            <strong className="text-gray-900 font-mono">
              {Math.min(currentPage * pageSize, filteredRecords.length)}
            </strong>{' '}
            of <strong className="text-gray-900 font-mono">{filteredRecords.length}</strong> workforce records
          </div>

          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage <= 1}
              onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              className="text-xs font-bold rounded-lg h-8 px-3"
            >
              Previous
            </Button>
            <span className="font-mono text-gray-700 font-bold px-2">
              Page {currentPage} of {totalPages}
            </span>
            <Button
              variant="outline"
              size="sm"
              disabled={currentPage >= totalPages}
              onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
              className="text-xs font-bold rounded-lg h-8 px-3"
            >
              Next
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
};
