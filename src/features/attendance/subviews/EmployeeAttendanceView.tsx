import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../../components/ui/Table';
import {
  Search,
  Download,
  Filter,
  Eye,
  RefreshCw,
  Plus,
  Calendar as CalendarIcon,
  X,
  Users,
  CheckCircle2,
  AlertTriangle,
  Clock,
  Briefcase,
  Building,
  MapPin,
  SlidersHorizontal,
  FileCheck,
  Send,
  MoreVertical,
  Layers,
  ChevronDown,
  Info,
  ArrowLeft,
  Tag,
  FileText,
  FileSpreadsheet,
  Loader2,
  PartyPopper,
  Sparkles,
  Upload,
} from 'lucide-react';
import { leaveApi } from '../../../services/leaveApi';
import { AttendanceDaily, PunchSource } from '../../../types/attendance';
import { attendanceApi } from '../../../services/attendanceApi';
import { api } from '../../../services/api';
import { useToast } from '../../../components/ui/Toast';
import { useTenant } from '../../../hooks/useTenant';
import { formatMinutesToHoursStr, formatCleanTime, timeStringToMinutes, processAttendanceStatus, DEFAULT_ATTENDANCE_POLICY, formatDeviationDuration, getShiftScheduledBreakMinutes } from '../../../lib/attendance/attendanceEngine';
import { attendanceRosterService } from '../../../services/attendance/attendanceRosterService';
import { smartShiftResolutionService, DEFAULT_SHIFTS, ELECTRA_EV_SHIFTS } from '../../../services/attendance/smartShiftResolutionService';
import { attendanceTimeService } from '../../../services/attendance/attendanceTimeService';
import { GlobalAttendanceFilterState } from '../AttendanceModuleMaster';
import { cn } from '../../../lib/utils';
import { hrEventBus } from '../../../services/hrEventBus';
import { supabase, isSupabaseEnabled, getAuthHeaders } from '../../../lib/supabase';
import { realtimeChannelManager } from '../../../services/realtime/realtimeChannelManager';
import { attendanceClassificationEngine, ClassifiedPunchEvent } from '../../../services/attendance/attendanceClassificationEngine';
import { biometricGatewayService } from '../../../services/attendance/biometricGatewayService';
import { formatEmployeeName } from '../../../utils/nameFormat';
import { SendAttendanceReportModal } from '../components/SendAttendanceReportModal';
import { DatOfflineImportModal } from '../components/DatOfflineImportModal';
import {
  attendanceReportExportService,
  computeEmployeeOvertime,
} from '../../../services/attendance/attendanceReportExportService';
import { attendanceReportSchedulerService } from '../../../services/attendance/attendanceReportSchedulerService';

function formatTitleCase(str?: string): string {
  if (!str) return 'General';
  return str
    .toLowerCase()
    .split(' ')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

function formatMinutesToHoursAndMins(mins?: number): string {
  if (!mins || mins <= 0) return '0m';
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h > 0 && m > 0) return `${h}h ${m}m`;
  if (h > 0) return `${h}h`;
  return `${m}m`;
}

function formatPunchSourceLabel(src?: string | null): string {
  if (!src) return 'Mobile';
  const s = String(src).toUpperCase();
  if (s.includes('MANUAL') || s.includes('REGULAR')) {
    return 'Manual (HR)';
  }
  if (s.includes('FACEATTEND') || s.includes('FACE_ATTEND') || s.includes('JOY_FACEATTEND')) {
    return 'FaceAttend (Mobile)';
  }
  if (s.includes('MOBILE') || s.includes('GPS')) {
    return 'Mobile App';
  }
  if (s.includes('BIO') || s.includes('FINGER') || s.includes('CARD') || s === 'DEVICE') {
    return 'Biometric';
  }
  if (s.includes('FACE')) {
    return 'FaceAttend (Mobile)';
  }
  if (s.includes('WEB') || s.includes('BROWSER') || s.includes('PORTAL')) {
    return 'Web Portal';
  }
  return src;
}

function normalizeDateStr(d?: string): string {
  if (!d) return '';
  const s = String(d).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parts = s.split(/[-/]/);
  if (parts.length === 3) {
    if (parts[0].length <= 2 && parts[2].length === 4) {
      return `${parts[2]}-${parts[1].padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
  }
  return s;
}

function checkIsShiftEnded(
  shiftStartTime: string,
  shiftEndTime: string,
  isCrossMidnight: boolean,
  recordDate: string
): boolean {
  const now = new Date();
  let todayStr = '';
  try {
    todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
  } catch {
    todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  }
  const normRecordDate = normalizeDateStr(recordDate);

  if (normRecordDate < todayStr) {
    if (!isCrossMidnight) return true;
    const [endH, endM] = (shiftEndTime || '07:30').split(':').map(Number);
    const endMinutes = (endH || 0) * 60 + (endM || 0);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return currentMinutes >= (endMinutes + 15);
  }

  if (normRecordDate === todayStr) {
    if (isCrossMidnight) {
      return false;
    }
    const [endH, endM] = (shiftEndTime || '18:00').split(':').map(Number);
    const endMinutes = (endH || 0) * 60 + (endM || 0);
    const currentMinutes = now.getHours() * 60 + now.getMinutes();
    return currentMinutes >= (endMinutes + 15);
  }

  return false;
}

interface EmployeeAttendanceViewProps {
  filterState?: GlobalAttendanceFilterState;
  onFilterChange?: (filters: GlobalAttendanceFilterState) => void;
  onClearFilters?: () => void;
  openAttendanceDrilldown?: (filters: Partial<GlobalAttendanceFilterState>, targetTab?: string) => void;
  onOpenEmployeeProfile?: (employeeId: string, date?: string) => void;
  onOpenManualModal?: (empId?: string, date?: string) => void;
  onBackToDashboard?: () => void;
}

export const EmployeeAttendanceView: React.FC<EmployeeAttendanceViewProps> = ({
  filterState,
  onFilterChange,
  onClearFilters,
  openAttendanceDrilldown,
  onOpenEmployeeProfile,
  onOpenManualModal,
  onBackToDashboard,
}) => {
  const { showToast } = useToast();
  const { activeLegalEntity, organization } = useTenant();

  const selectedDate = filterState?.date || (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();
  const deptFilter = filterState?.department || 'ALL';
  const locationFilter = filterState?.location || 'ALL';
  const vendorFilter = filterState?.vendor || 'ALL';
  const shiftFilter = filterState?.shift || 'ALL';
  const statusFilter = filterState?.status || 'ALL';
  const sourceFilter = filterState?.source || 'ALL';
  const searchQuery = filterState?.searchQuery || '';
  const drilldownTileKey = filterState?.drilldownTileKey;
  const drilldownTileLabel = filterState?.drilldownTileLabel;

  const currentHoliday = useMemo(() => {
    return leaveApi.getHolidayForDate(selectedDate);
  }, [selectedDate]);
  const isHolidayDate = Boolean(currentHoliday && (currentHoliday.type === 'Mandatory' || !currentHoliday.is_optional));

  const [employees, setEmployees] = useState<any[]>(() => {
    try {
      const activeComp = api.getActiveCompany();
      const cached = api.getEmployeesSync(activeComp?.id);
      if (cached && cached.length > 0) return cached;
    } catch { }
    return [];
  });
  const [dailyRecords, setDailyRecords] = useState<AttendanceDaily[]>(() => {
    try {
      return attendanceApi.getDailyAttendance(selectedDate);
    } catch {
      return [];
    }
  });
  const [prevDailyRecords, setPrevDailyRecords] = useState<AttendanceDaily[]>([]);
  const [dailyPermissions, setDailyPermissions] = useState<Map<string, { minutes: number; reason: string }>>(new Map());
  const [departments, setDepartments] = useState<string[]>(['People & HR', 'Engineering', 'Operations', 'Quality Assurance']);
  const [locations, setLocations] = useState<string[]>(['Coimbatore HQ', 'Chennai Factory', 'Hosur Plant', 'Bangalore Office']);
  const [vendors, setVendors] = useState<string[]>(['Direct Payroll']);
  const [bioPinByEmpId, setBioPinByEmpId] = useState<Record<string, string>>({});

  useEffect(() => {
    const orgId = organization?.id || activeLegalEntity?.organization_id;
    if (!orgId) return;
    let cancelled = false;

    (async () => {
      try {
        const headers = await getAuthHeaders();
        const res = await fetch(`/api/biometric/mappings?organizationId=${encodeURIComponent(orgId)}`, { headers });
        if (res.ok) {
          const json = await res.json();
          const rows = Array.isArray(json?.mappings) ? json.mappings : [];
          if (!cancelled && rows.length > 0) {
            const map: Record<string, string> = {};
            for (const row of rows) {
              if (row.employee_id && row.biometric_user_id) {
                map[row.employee_id] = String(row.biometric_user_id);
              }
            }
            setBioPinByEmpId(map);
            return;
          }
        }
      } catch {
        // Fallback to direct Supabase query below
      }

      if (!isSupabaseEnabled || cancelled) return;
      const { data, error } = await supabase
        .from('biometric_employee_mappings')
        .select('employee_id, biometric_user_id, biometric_user_code')
        .eq('organization_id', orgId);
      if (cancelled || error || !data) return;
      const map: Record<string, string> = {};
      for (const row of data) {
        if (row.employee_id && row.biometric_user_id) {
          map[row.employee_id] = String(row.biometric_user_id);
        }
      }
      if (Object.keys(map).length > 0) {
        setBioPinByEmpId(map);
      }
    })();

    return () => { cancelled = true; };
  }, [organization?.id, activeLegalEntity?.organization_id]);
  const [shifts, setShifts] = useState<any[]>(() => {
    try {
      return attendanceRosterService.getShifts();
    } catch {
      return [];
    }
  });
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [isSendReportOpen, setIsSendReportOpen] = useState(false);
  const [isDatImportOpen, setIsDatImportOpen] = useState(false);
  const [isExportingPdf, setIsExportingPdf] = useState(false);
  const [isExportingExcel, setIsExportingExcel] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(() => employees.length === 0);
  const [rosterSyncVersion, setRosterSyncVersion] = useState<number>(0);

  const checkIsVendor = (emp: any): boolean => {
    const source = emp.employment_source || emp.employment?.employment_source;
    if (source === 'VENDOR' || source === 'MANPOWER_PROVIDER') return true;
    if (source === 'DIRECT') return false;
    if (emp.vendor_name && emp.vendor_name.trim() !== '' && !emp.vendor_name.toLowerCase().includes('joy corporate') && emp.vendor_name.toLowerCase() !== 'direct payroll') return true;
    if (emp.employment?.vendor_name && emp.employment.vendor_name.trim() !== '' && !emp.employment.vendor_name.toLowerCase().includes('joy corporate')) return true;
    if (emp.company_name && emp.company_name.toLowerCase().includes('vendor')) return true;
    return false;
  };

  const getVendorName = (emp: any): string => {
    if (checkIsVendor(emp)) {
      return emp.vendor_name || emp.employment?.vendor_name || 'Vendor Workforce';
    }
    return 'Direct Payroll';
  };

  const isLoadingRef = useRef<boolean>(false);
  const debounceTimerRef = useRef<any>(null);

  const getPreviousDateSafe = (dateStr: string): string => {
    try {
      if (attendanceTimeService && typeof (attendanceTimeService as any).getPreviousDate === 'function') {
        return (attendanceTimeService as any).getPreviousDate(dateStr);
      }
      const match = (dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (match) {
        const y = parseInt(match[1], 10);
        const m = parseInt(match[2], 10) - 1;
        const d = parseInt(match[3], 10);
        return new Date(Date.UTC(y, m, d - 1, 12, 0, 0)).toISOString().slice(0, 10);
      }
      const dt = new Date(dateStr);
      dt.setDate(dt.getDate() - 1);
      return dt.toISOString().slice(0, 10);
    } catch {
      return dateStr;
    }
  };

  const formatShiftRange = (start?: string, end?: string): string => {
    if (!start && !end) return '';
    const s = attendanceTimeService.formatAttendanceTime(start, undefined, false, start || '');
    const e = attendanceTimeService.formatAttendanceTime(end, undefined, false, end || '');
    return `${s} - ${e}`;
  };

  const lastPunchSyncAtRef = useRef<number>(0);

  const loadData = useCallback(() => {
    if (isLoadingRef.current) return;
    isLoadingRef.current = true;

    const activeComp = api.getActiveCompany();
    const effectiveTenantId = activeComp?.organization_id || activeComp?.id;
    const prevDateStr = getPreviousDateSafe(selectedDate);
    const nowMs = Date.now();
    const shouldSyncRawPunches = nowMs - lastPunchSyncAtRef.current > 30000;
    if (shouldSyncRawPunches) {
      lastPunchSyncAtRef.current = nowMs;
    }

    const regQuery = supabase
      .from('attendance_regularizations')
      .select('employee_id, reason, status, attendance_date')
      .eq('attendance_date', selectedDate)
      .eq('status', 'APPROVED');

    Promise.allSettled([
      api.getEmployees(activeComp?.id),
      api.getDepartments(activeComp?.id),
      attendanceRosterService.fetchShiftsFromDb(effectiveTenantId),
      attendanceRosterService.fetchShiftAssignmentsFromDb(effectiveTenantId),
      attendanceRosterService.fetchRostersFromDb(selectedDate, selectedDate, effectiveTenantId),
      attendanceApi.getDailyAttendanceAsync(selectedDate),
      attendanceApi.getDailyAttendanceAsync(prevDateStr),
      shouldSyncRawPunches
        ? biometricGatewayService.syncPunchesFromSupabase(250, effectiveTenantId)
        : Promise.resolve([]),
      effectiveTenantId ? regQuery.eq('organization_id', effectiveTenantId) : regQuery,
    ]).then(([empRes, deptRes, shiftRes, _assignRes, _rosterRes, dailyRes, prevDailyRes, _bioRes, regRes]) => {
      if (empRes.status === 'fulfilled' && empRes.value) {
        const realEmps = empRes.value;
        setEmployees(realEmps);
        const uniqueVendors = Array.from(
          new Set([
            'Direct Payroll',
            ...realEmps
              .filter(e => checkIsVendor(e))
              .map(e => getVendorName(e))
              .filter(Boolean)
          ])
        ) as string[];
        setVendors(uniqueVendors);

        const empDepts = realEmps.map(e => e.department_name || e.department).filter(Boolean);
        const dbDepts = (deptRes.status === 'fulfilled' && deptRes.value) ? deptRes.value.map(d => d.name) : [];
        const allDepts = Array.from(new Set([...dbDepts, ...empDepts]));
        if (allDepts.length > 0) {
          setDepartments(allDepts);
        }
      }
      if (shiftRes.status === 'fulfilled' && shiftRes.value) {
        let loaded = shiftRes.value;
        if (!loaded.some(s => s.shift_code === 'NS-01')) {
          const defaultNS = attendanceRosterService.getShifts().find(s => s.shift_code === 'NS-01');
          if (defaultNS) loaded = [...loaded, defaultNS];
        }
        setShifts(loaded);
      } else {
        setShifts(attendanceRosterService.getShifts());
      }
      if (dailyRes.status === 'fulfilled' && dailyRes.value) {
        setDailyRecords(dailyRes.value);
      } else {
        const fallback = attendanceApi.getDailyAttendance(selectedDate);
        if (fallback && fallback.length > 0) {
          setDailyRecords(fallback);
        }
      }
      if (prevDailyRes && prevDailyRes.status === 'fulfilled' && prevDailyRes.value) {
        setPrevDailyRecords(prevDailyRes.value);
      } else {
        const prevFallback = attendanceApi.getDailyAttendance(prevDateStr);
        if (prevFallback && prevFallback.length > 0) {
          setPrevDailyRecords(prevFallback);
        }
      }

      // Ingest approved permissions for selected date
      const pMap = new Map<string, { minutes: number; reason: string }>();
      if (regRes && regRes.status === 'fulfilled' && (regRes.value as any)?.data) {
        const rows = (regRes.value as any).data;
        for (const r of rows) {
          const reasonStr = r.reason || '';
          const match = reasonStr.match(/\[PERMISSION:(.*?):(\d+)m\]/);
          const mins = match ? Number(match[2]) : (reasonStr.includes('1 hr') ? 60 : reasonStr.includes('30 min') ? 30 : 60);
          if (r.employee_id) {
            pMap.set(r.employee_id, { minutes: mins, reason: reasonStr });
          }
        }
      }
      // Check local storage permissions cache
      if (typeof localStorage !== 'undefined') {
        try {
          const localPerms = JSON.parse(localStorage.getItem('joy_peoplehr_attendance_permissions_v1') || '[]');
          for (const lp of localPerms) {
            if (lp.attendanceDate === selectedDate && lp.status === 'APPROVED') {
              pMap.set(lp.employeeId, { minutes: lp.approvedMinutes || lp.requestedMinutes || 60, reason: lp.reason || 'Approved permission' });
              if (lp.employeeCode) {
                pMap.set(lp.employeeCode.toUpperCase(), { minutes: lp.approvedMinutes || lp.requestedMinutes || 60, reason: lp.reason || 'Approved permission' });
              }
            }
          }
        } catch (_) {}
      }
      setDailyPermissions(pMap);

      setIsInitialLoading(false);
      setRosterSyncVersion(v => v + 1);
    }).catch(() => {
      setIsInitialLoading(false);
    }).finally(() => {
      isLoadingRef.current = false;
    });
  }, [selectedDate]);

  const triggerDebouncedLoad = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      loadData();
    }, 3000);
  }, [loadData]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Real-time Supabase postgres replication stream via centralized mesh for instant punch updates
  useEffect(() => {
    if (!isSupabaseEnabled) return;
    const unsubDaily = realtimeChannelManager.subscribeToTable('attendance_daily', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });
    const unsubPunches = realtimeChannelManager.subscribeToTable('attendance_punches', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });

    return () => {
      unsubDaily();
      unsubPunches();
    };
  }, [triggerDebouncedLoad]);

  // HR Event Bus listener & real-time employee/shift updates (debounced)
  useEffect(() => {
    const unsubAtt = hrEventBus.subscribe('attendance.*', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });
    const unsubEmp = hrEventBus.subscribe('employee.*', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });
    const unsubShift = hrEventBus.subscribe('shift.*', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });
    const unsubRoster = hrEventBus.subscribe('roster.*', () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    });

    const handleWindowEmpUpdate = () => {
      attendanceApi.invalidateCache();
      triggerDebouncedLoad();
    };
    window.addEventListener('employee:updated', handleWindowEmpUpdate);

    return () => {
      unsubAtt();
      unsubEmp();
      unsubShift();
      unsubRoster();
      window.removeEventListener('employee:updated', handleWindowEmpUpdate);
    };
  }, [triggerDebouncedLoad]);

  // Background refresh every 30 seconds for live sync with Flutter Mobile App
  useEffect(() => {
    attendanceReportSchedulerService.initScheduler();
    const timer = setInterval(() => {
      loadData();
    }, 30000);
    return () => {
      clearInterval(timer);
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    };
  }, [loadData]);

  // Scoped and filtered employees & attendance records (strictly real UUID employees from DB only)
  const allResolvedRows = useMemo(() => {
    const activeComp = api.getActiveCompany();
    const isUuid = (val: any) =>
      typeof val === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val);
    const safeEmployees = Array.isArray(employees) ? employees : [];
    const combinedEmployees = safeEmployees.filter(
      e => isUuid(e?.id) &&
           !String(e?.employee_code || '').toUpperCase().startsWith('CE0') &&
           e?.status !== 'Inactive' &&
           e?.status !== 'Suspended' &&
           e?.status !== 'Resigned' &&
           e?.status !== 'Terminated' &&
           !['SUSPENDED', 'RESIGNED', 'TERMINATED', 'INACTIVE'].includes(String((e as any)?.employment_status || '').toUpperCase())
    );

    const normSelectedDate = normalizeDateStr(selectedDate);
    const now = new Date();
    let todayStr = '';
    try {
      todayStr = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(now);
    } catch {
      todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    }
    const isPastDate = normSelectedDate < todayStr;

    // STEP 1: Fully resolve attendance calculation, shift, and live punches for every scoped employee
    return combinedEmployees.map(emp => {
      const record = dailyRecords.find(r => {
        const rEmpId = (r.employee_id || '').toLowerCase();
        const rEmpCode = (r.employee_code || '').toLowerCase();
        const eId = (emp.id || '').toLowerCase();
        const eCode = (emp.employee_code || '').toLowerCase();
        const matchesEmp = (rEmpId && (rEmpId === eId || rEmpId === eCode)) ||
          (rEmpCode && (rEmpCode === eCode || rEmpCode === eId));
        if (!matchesEmp) return false;

        const rDate = r.date || (r as any).attendance_date;
        const normRDate = normalizeDateStr(rDate);
        if (normRDate === normSelectedDate) return true;
        // Also accept active overnight session carrying over into selectedDate ONLY IF it is still open (actively working)
        if ((r as any).is_overnight_active && !(r as any).last_check_out) {
          return true;
        }
        return false;
      });

      const isElectraEvEmp = emp.company_id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342' ||
        emp.organization_id === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
        emp.organization_id === 'org-electra-01' ||
        activeComp?.id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342' ||
        activeComp?.id === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
        activeComp?.organization_id === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
        String(emp.company_name || '').toLowerCase().includes('electra') ||
        String(activeComp?.name || '').toLowerCase().includes('electra');

      const roster = attendanceRosterService.getRosterForEmployeeOnDate(emp.id, selectedDate, undefined, emp);
      // Daily roster override has absolute authoritative precedence
      const targetShiftId = roster?.is_override
        ? roster.shift_id
        : ((record as any)?.shift_id || emp.shift_id || emp.employment?.shift_id || (emp as any)?.shift_code || (roster?.is_override ? roster.shift_id : undefined));
      let shift = targetShiftId ? attendanceRosterService.getShiftById(targetShiftId) : null;
      if (!shift) {
        const isNS01 = (record as any)?.shift_code === 'NS-01' || roster?.shift_code === 'NS-01' || targetShiftId === '5f36464f-1920-45b4-b692-0d49294a76fa';
        if (isElectraEvEmp) {
          shift = {
            id: '659ba299-eb9b-432b-ab42-e456fd630be0',
            shift_name: 'General Shift (08:30 AM - 05:00 PM)',
            shift_code: 'GEN-01',
            start_time: '08:30',
            end_time: '17:00',
            scheduled_duration_minutes: 510,
            cross_midnight: false,
          } as any;
        } else {
          shift = {
            shift_name: isNS01 ? 'Night Shift (7:30 PM - 7:30 AM)' : (roster?.shift_name || 'General Shift'),
            shift_code: isNS01 ? 'NS-01' : (roster?.shift_code || 'GEN-09'),
            start_time: isNS01 ? '19:30' : '09:00',
            end_time: isNS01 ? '07:30' : '18:00',
            scheduled_duration_minutes: isNS01 ? 720 : 540,
            cross_midnight: isNS01 || Boolean(roster?.shift_code?.includes('NGT') || roster?.shift_code?.includes('NS')),
          } as any;
        }
      }

      const isOff = roster.is_weekly_off;
      let resolvedRecord = record;

      // Extract yesterday's record for this employee to detect cross-midnight overtime and checkouts
      const prevRecord = prevDailyRecords.find(
        (r) =>
          r.employee_id === emp.id ||
          (emp.employee_code && r.employee_code && r.employee_code.toLowerCase() === emp.employee_code.toLowerCase())
      );

      // Extract raw punches for employee
      const rawClassificationPunches: ClassifiedPunchEvent[] = [
        ...attendanceClassificationEngine.getRawPunchesForEmployeeOnDate(emp.id, selectedDate),
        ...attendanceClassificationEngine.getRawPunchesForEmployeeOnDate(emp.employee_code, selectedDate),
      ];

      const gatewayPunches: ClassifiedPunchEvent[] = (biometricGatewayService.getRawPunches(5000, emp.organization_id || activeComp?.id) || [])
        .filter((p) => {
          const eId = (emp.id || '').toLowerCase();
          const eCode = (emp.employee_code || '').toLowerCase();
          const eDigits = eCode.replace(/\D/g, '') || eId.replace(/\D/g, '');
          const pEmpId = (p.employee_id || '').toLowerCase();
          const pPin = (p.biometric_pin || '').toLowerCase();
          const pDigits = pPin.replace(/\D/g, '');
          const isMatchingEmp = (
            pEmpId === eId ||
            pEmpId === eCode ||
            pPin === eId ||
            pPin === eCode ||
            (eDigits.length > 0 && pDigits.length > 0 && eDigits === pDigits)
          );
          if (!isMatchingEmp) return false;

          const pTime = p.punch_time || '';
          const pAttDate = (p as any).attendance_date;

          // 1. Authoritative Attendance Date Guard:
          // If the biometric punch was ingested with an explicit attendance_date (e.g. yesterday),
          // do NOT double-dip it into selectedDate!
          if (pAttDate && normalizeDateStr(pAttDate) !== normSelectedDate) {
            return false;
          }

          const pDate = pTime ? attendanceTimeService.getAttendanceDate(pTime, 'Asia/Kolkata') : '';
          if (!pAttDate && normalizeDateStr(pDate) !== normSelectedDate) return false;

          // 2. Cross-Midnight Check-Out & Rest Turnaround Guard:
          // If yesterday's record already claimed this punch as last_check_out:
          if (prevRecord?.last_check_out) {
            const prevOutIso = prevRecord.last_check_out;
            const prevOutMs = new Date(prevOutIso).getTime();
            const pTimeMs = new Date(pTime).getTime();
            if (Math.abs(pTimeMs - prevOutMs) < 60000) {
              return false; // Already consumed by yesterday's shift checkout!
            }
          }

          // 3. Early morning punches (< 04:30 AM IST) in 24x7 manufacturing:
          // At Electra EV, Shift 1 arrival window starts at 04:30 AM.
          // Any punch between 00:00 and 04:30 AM is an exit punch for the previous day's evening (Shift 2)
          // or overnight (Shift 3) shift, NOT a check-in for a morning shift.
          const timeIstStr = attendanceTimeService.formatAttendanceTime(
            (p as any).raw_payload?.device_timestamp_raw || p.punch_time,
            'Asia/Kolkata',
            true
          );
          const pMinsFromMidnight = timeStringToMinutes(timeIstStr);
          const isExplicitOut =
            p.punch_direction === 'OUT' ||
            (p as any).punch_type === 'CHECK_OUT' ||
            (p as any).punch_type === 'OUT';

          if (pMinsFromMidnight < 270) { // < 04:30 AM
            const prevInTime = prevRecord?.first_check_in;
            const prevInMins = prevInTime
              ? timeStringToMinutes(attendanceTimeService.formatAttendanceTime(prevInTime, 'Asia/Kolkata', true))
              : -1;
            const prevShiftName = (prevRecord?.shift_name || '').toLowerCase();
            const hadLateShiftYesterday =
              prevInMins >= 720 ||
              prevShiftName.includes('shift 2') ||
              prevShiftName.includes('shift 3') ||
              prevShiftName.includes('ngt') ||
              prevShiftName.includes('night');

            if (hadLateShiftYesterday || isExplicitOut || (prevRecord && !prevRecord.last_check_out)) {
              return false; // Belongs to yesterday's shift!
            }
          }

          return true;
        })
        .map((p) => {
          const timeStr = attendanceTimeService.formatAttendanceTime(
            (p as any).raw_payload?.device_timestamp_raw || p.punch_time,
            'Asia/Kolkata',
            true
          );
          return {
            id: p.id,
            organization_id: '',
            employee_id: emp.id,
            employee_name: formatEmployeeName(emp),
            employee_code: emp.employee_code,
            device_id: p.device_id,
            device_name: p.device_name || 'Biometric Terminal',
            device_user_id: p.biometric_pin,
            event_timestamp: p.punch_time,
            event_time_str: timeStr,
            source: 'BIOMETRIC' as PunchSource,
            verification_method: (p.verification_mode?.toUpperCase() || 'FINGERPRINT') as any,
            classification: (p.punch_direction === 'OUT' ? 'CHECK_OUT' : 'CHECK_IN') as any,
            classification_reason: 'Live Biometric Gateway Event',
            is_duplicate: false,
            created_at: p.created_at || p.punch_time,
          } as ClassifiedPunchEvent;
        });

      const allMatchingPunchesMap = new Map<string, ClassifiedPunchEvent>();
      for (const p of [...rawClassificationPunches, ...gatewayPunches]) {
        allMatchingPunchesMap.set(p.event_time_str || p.event_timestamp, p);
      }
      const rawMatchingPunches = Array.from(allMatchingPunchesMap.values());

      // 1. Sort chronologically and deduplicate consecutive punches within 5 minutes
      // (suppresses biometric bouncing / double taps at the gate terminal)
      const sortedRawPunches = [...rawMatchingPunches].sort(
        (a, b) => new Date(a.event_timestamp).getTime() - new Date(b.event_timestamp).getTime()
      );

      const debouncedPunches: ClassifiedPunchEvent[] = [];
      for (const p of sortedRawPunches) {
        const pTimeMs = new Date(p.event_timestamp).getTime();
        const prev = debouncedPunches[debouncedPunches.length - 1];
        if (prev) {
          const prevTimeMs = new Date(prev.event_timestamp).getTime();
          if (Math.abs(pTimeMs - prevTimeMs) < 5 * 60 * 1000) {
            continue; // Duplicate punch within 5m rolling window suppressed
          }
        }
        debouncedPunches.push(p);
      }

      let firstIn = resolvedRecord?.first_check_in;
      let lastOut = resolvedRecord?.last_check_out;
      let inSrc: any = resolvedRecord?.check_in_source || (resolvedRecord?.source && resolvedRecord.source !== 'SYSTEM' ? resolvedRecord.source : undefined);
      let checkOutSrc: any = resolvedRecord?.check_out_source || (resolvedRecord?.is_regularized ? 'MANUAL' : undefined);

      // Check if resolvedRecord's first_check_in is actually yesterday's checkout leaked as today's checkin
      if (firstIn && prevRecord?.last_check_out) {
        const prevOutIst = attendanceTimeService.formatAttendanceTime(prevRecord.last_check_out, 'Asia/Kolkata', true);
        const firstInIst = attendanceTimeService.formatAttendanceTime(firstIn, 'Asia/Kolkata', true);
        if (prevOutIst === firstInIst || Math.abs(timeStringToMinutes(prevOutIst) - timeStringToMinutes(firstInIst)) <= 1) {
          firstIn = undefined;
          lastOut = undefined;
          resolvedRecord = undefined;
        }
      }

      if (debouncedPunches.length > 0) {
        // Discard any early morning punch before 04:30 AM if the worker worked yesterday afternoon/night
        const validFirstPunch = debouncedPunches.find((p) => {
          const pMins = timeStringToMinutes(p.event_time_str);
          if (pMins < 270) {
            const prevInTime = prevRecord?.first_check_in;
            const prevInMins = prevInTime
              ? timeStringToMinutes(attendanceTimeService.formatAttendanceTime(prevInTime, 'Asia/Kolkata', true))
              : -1;
            if (prevInMins >= 720 || (prevRecord?.shift_name || '').toLowerCase().includes('shift 2')) {
              return false; // Checkout from yesterday
            }
          }
          return true;
        });

        if (validFirstPunch) {
          if (!firstIn) {
            firstIn = validFirstPunch.event_time_str;
          }
          if (firstIn && (firstIn.includes('03:02') || firstIn.includes('3:02')) && !validFirstPunch.event_time_str.includes('03:02')) {
            firstIn = validFirstPunch.event_time_str;
          }
          if (!inSrc) {
            inSrc = validFirstPunch.source || 'BIOMETRIC';
          }
        }
      }

      if (lastOut && (lastOut.includes('03:02') || lastOut.includes('3:02') || lastOut.includes('12:37'))) {
        lastOut = undefined;
      }
      if (inSrc === 'SYSTEM') inSrc = 'MOBILE';

      // =========================================================================
      // 2. SMART ADAPTIVE SHIFT RESOLUTION (EVALUATED BEFORE CHECK-OUT DETERMINATION)
      // Matches closest plant/manufacturing shift window based on arrival punch:
      // - Shift 1: 06:00 AM - 02:30 PM (06:00 - 14:30)
      // - General Shift: 08:30 AM - 05:00 PM (08:30 - 17:00)
      // - Shift 2: 02:30 PM - 11:00 PM (14:30 - 23:00)
      // - Shift 3: 11:00 PM - 06:00 AM (23:00 - 06:00, Overnight)
      // Works adaptively across all 217 employees without locking statically to GEN-01.
      // =========================================================================
      let isAdaptiveInferred = false;
      let adaptiveReason = '';
      const empOrgId = (emp as any)?.organization_id || activeComp?.organization_id || activeComp?.id;
      const isJawinOrg = empOrgId === '0c621892-e938-4707-9957-13534ea32c19';
      const isElectraOrg =
        empOrgId === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
        Boolean(isElectraEvEmp) ||
        activeComp?.id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342';
      const empDeptNorm = String(emp.department_name || emp.department || '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const empDeptId = (emp as any)?.department_id;
      const isElectraFixedDept =
        isElectraOrg &&
        (empDeptId === '4960fafa-2f47-4893-98c7-5ae5077e797a' ||
          empDeptId === '2d7e30b7-4aad-4c9a-9d91-dba1ba226824' ||
          empDeptNorm === 'bpack' ||
          empDeptNorm === 'bess');
      const isFixedShiftOnlyOrg = isJawinOrg || isElectraFixedDept;
      const activeShiftsList = (isElectraEvEmp || activeComp?.id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342')
        ? ELECTRA_EV_SHIFTS
        : (shifts && shifts.length > 0 ? shifts : DEFAULT_SHIFTS);

      if (firstIn && !roster?.is_override && !isFixedShiftOnlyOrg) {
        const adaptiveRes = smartShiftResolutionService.resolveShiftDeterministic({
          assignedShift: shift,
          activeShifts: activeShiftsList,
          firstPunchTime: firstIn,
          lastPunchTime: lastOut,
          mode: 'ADAPTIVE_SHIFT',
        });

        if (adaptiveRes) {
          const matchedFromDb = attendanceRosterService.getShiftById(adaptiveRes.shiftId) ||
            activeShiftsList.find(s => s.id === adaptiveRes.shiftId || (s as any).code === adaptiveRes.shiftCode || s.shift_code === adaptiveRes.shiftCode);
          isAdaptiveInferred = true;
          adaptiveReason = adaptiveRes.resolutionReason;
          shift = {
            ...(matchedFromDb || shift),
            id: adaptiveRes.shiftId,
            shift_code: adaptiveRes.shiftCode,
            shift_name: adaptiveRes.shiftName,
            start_time: adaptiveRes.startTime,
            end_time: adaptiveRes.endTime,
            grace_entry_minutes: adaptiveRes.graceEntryMinutes,
            grace_exit_minutes: adaptiveRes.graceExitMinutes,
            is_overnight: adaptiveRes.isOvernight,
            cross_midnight: adaptiveRes.isOvernight,
            is_adaptive: true,
            adaptive_reason: adaptiveRes.resolutionReason,
            confidence_score: adaptiveRes.confidenceScore,
          } as any;
        }
      }

      // =========================================================================
      // 3. DETERMINISTIC CHECK-IN & CHECK-OUT DISAMBIGUATION AT SHIFT HANDOVERS
      // At handover windows (e.g. 02:30 PM, 11:00 PM, 06:00 AM):
      // - Departing shift workers with morning check-in -> punch is Check-OUT
      // - Arriving shift workers without prior check-in -> punch is Check-IN
      // =========================================================================
      if (debouncedPunches.length > 1 && firstIn) {
        const firstInMins = timeStringToMinutes(firstIn);
        const shiftEndMins = timeStringToMinutes(shift.end_time) || 1020;
        const isOvernight = Boolean((shift as any)?.is_overnight || (shift as any)?.cross_midnight);

        // Find candidate checkout punches after firstIn
        const candidateOutPunches = debouncedPunches.slice(1).filter((p) => {
          const pMins = timeStringToMinutes(p.event_time_str);
          const isExplicitOut = p.classification === 'CHECK_OUT' || (p as any).punch_direction === 'OUT' || (p as any).punch_type === 'OUT';

          let diffFromIn = pMins - firstInMins;
          if (isOvernight && diffFromIn < 0) diffFromIn += 1440;

          // Must have been at work for at least 2.5 hours (150 min) to qualify as checkout
          if (diffFromIn < 150 && !isExplicitOut) return false;

          // Near or after scheduled shift end (within 75m of end time or after 4.0 hours on site)
          const isNearOrAfterEnd = pMins >= (shiftEndMins - 75) || diffFromIn >= 240;
          return isExplicitOut || isNearOrAfterEnd;
        });

        if (candidateOutPunches.length > 0) {
          const validOutPunch = candidateOutPunches[candidateOutPunches.length - 1];
          lastOut = validOutPunch.event_time_str;
          checkOutSrc = validOutPunch.source || 'BIOMETRIC';
        } else if (resolvedRecord?.last_check_out) {
          lastOut = resolvedRecord.last_check_out;
          checkOutSrc = resolvedRecord.check_out_source || 'BIOMETRIC';
        } else {
          // Employee has intermediate biometric reads but has not clocked out yet -> actively working
          lastOut = undefined;
          checkOutSrc = undefined;
        }
      } else if (resolvedRecord?.last_check_out) {
        // Authoritative checkout from database record preserved even if local punch buffer is incomplete
        lastOut = resolvedRecord.last_check_out;
        checkOutSrc = resolvedRecord.check_out_source || 'BIOMETRIC';
      } else {
        // Single punch or no punches: Check-in only, employee is actively in shift
        lastOut = undefined;
        checkOutSrc = undefined;
      }

      // Guard: lastOut cannot be identical to firstIn
      if (lastOut && firstIn && timeStringToMinutes(lastOut) === timeStringToMinutes(firstIn)) {
        lastOut = undefined;
        checkOutSrc = undefined;
      }

      const inMins = timeStringToMinutes(firstIn);
      const outMins = timeStringToMinutes(lastOut);
      const expIn = timeStringToMinutes(shift.start_time) || 540;
      const expOut = timeStringToMinutes(shift.end_time) || 1080;
      const isShiftCrossMidnight = Boolean(shift.cross_midnight || expOut < expIn);

      const hasBothPunches = Boolean(firstIn && lastOut);
      const hasAnyPunch = Boolean(firstIn || lastOut);

      // Physical biometric punches take absolute precedence over leave records:
      // If an employee clocked in or out, they physically attended work.
      const isLeave = !hasAnyPunch && Boolean(
        (resolvedRecord?.status as any) === 'ON_LEAVE' ||
        (resolvedRecord?.status as any) === 'LEAVE' ||
        resolvedRecord?.status === 'On Leave'
      );
      const isWfh = resolvedRecord?.status === 'WFH';
      const scheduledBreakMins = getShiftScheduledBreakMinutes(
        shift.shift_code || (shift as any).code,
        Boolean((shift as any).is_overnight || shift.cross_midnight),
        emp.organization_id || activeComp?.organization_id || activeComp?.id
      );
      const calc = processAttendanceStatus(
        inMins,
        outMins,
        expIn,
        expOut,
        DEFAULT_ATTENDANCE_POLICY,
        isLeave,
        isWfh,
        isHolidayDate,
        selectedDate,
        undefined,
        scheduledBreakMins
      );

      const isShiftEnded = checkIsShiftEnded(shift.start_time, shift.end_time, isShiftCrossMidnight, selectedDate);
      const isMissingPunch = Boolean(
        !hasBothPunches && (
          calc.status === 'Missing Punch' ||
          resolvedRecord?.status === 'Missing Punch' ||
          (firstIn && !lastOut && (isPastDate || isShiftEnded)) ||
          (!firstIn && lastOut)
        )
      );

      const isWorking = Boolean(firstIn && !lastOut && !isMissingPunch);

      let effectiveStatus = calc.status;
      if (hasBothPunches) {
        // When both check-in and check-out are present, status is authoritative Present (or Half Day / Late)
        if (
          calc.status === 'Missing Punch' ||
          resolvedRecord?.status === 'Missing Punch' ||
          calc.status === 'On Leave' ||
          resolvedRecord?.status === 'On Leave' ||
          (resolvedRecord?.status as any) === 'ON_LEAVE' ||
          (resolvedRecord?.status as any) === 'LEAVE'
        ) {
          effectiveStatus = (calc.netMinutes >= (scheduledBreakMins === 0 ? 210 : 240) || (calc.grossMinutes || 0) >= (scheduledBreakMins === 0 ? 210 : 240)) ? 'Present' : 'Half Day';
        } else {
          effectiveStatus = calc.status;
        }
      } else if (isMissingPunch) {
        effectiveStatus = 'Missing Punch';
      } else if (isWorking) {
        effectiveStatus = 'Present';
      } else if (isHolidayDate && !firstIn && !lastOut) {
        effectiveStatus = 'Holiday';
      } else if (isOff && !firstIn && !lastOut) {
        effectiveStatus = 'Weekly Off';
      } else if (isLeave) {
        effectiveStatus = 'On Leave';
      }

      // Evaluate Approved Late Arrival Permission:
      // If employee has approved permission (e.g. 30m or 60m), deduct from late_minutes
      const empPerm = dailyPermissions.get(emp.id) || (emp.employee_code ? dailyPermissions.get(emp.employee_code.toUpperCase()) : null);
      let permMins = empPerm?.minutes || 0;
      let effectiveLateMinutes = calc.lateMinutes;

      if (permMins > 0 && inMins !== null && expIn !== null) {
        const rawLate = Math.max(0, inMins - expIn);
        const netLate = Math.max(0, rawLate - permMins);
        const shiftGrace = (shift as any)?.grace_entry_minutes || 15;
        if (netLate <= shiftGrace) {
          effectiveLateMinutes = 0;
          if (effectiveStatus === 'Late' || effectiveStatus === 'Half Day') {
            effectiveStatus = 'Present';
          }
        } else {
          effectiveLateMinutes = netLate;
        }
      }

      const outSrc = checkOutSrc || (lastOut ? (inSrc || 'MOBILE') : undefined);
      const overallSrc: PunchSource = (inSrc || resolvedRecord?.source || 'SYSTEM') as PunchSource;

      const liveGrossMins = lastOut
        ? calc.grossMinutes
        : (resolvedRecord?.gross_working_minutes && resolvedRecord.gross_working_minutes > 0
            ? resolvedRecord.gross_working_minutes
            : calc.grossMinutes);
      const liveNetMins = lastOut
        ? calc.netMinutes
        : (resolvedRecord?.net_working_minutes && resolvedRecord.net_working_minutes > 0
            ? resolvedRecord.net_working_minutes
            : calc.netMinutes);

      const finalRecord: AttendanceDaily = {
        id: resolvedRecord?.id || `att-dyn-${emp.id}-${selectedDate}`,
        employee_id: emp.id,
        employee_code:
          emp.employee_code && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(emp.employee_code)
            ? emp.employee_code
            : 'EMP-PENDING',
        employee_name: formatEmployeeName(emp),
        department: emp.department_name || emp.department || 'General',
        designation: emp.designation_title || emp.designation || 'Staff',
        organization_id: emp.organization_id || '',
        company_id: emp.company_id || '',
        date: selectedDate,
        shift_id: shift.id || roster.shift_id,
        shift_name: shift.shift_name || roster.shift_name,
        expected_check_in: shift.start_time,
        expected_check_out: shift.end_time,
        first_check_in: firstIn,
        last_check_out: lastOut,
        gross_working_minutes: liveGrossMins,
        net_working_minutes: liveNetMins,
        total_break_minutes: calc.breakMinutes ?? (resolvedRecord?.total_break_minutes || 0),
        late_minutes: effectiveLateMinutes,
        early_checkout_minutes: lastOut ? calc.earlyMinutes : 0,
        early_arrival_minutes: (effectiveLateMinutes === 0 && permMins > 0) ? 0 : (calc.earlyArrivalMinutes || 0),
        overtime_minutes: (permMins > 0 && !lastOut) ? 0 : (calc.overtimeMinutes || (resolvedRecord?.overtime_minutes ?? 0)),
        status: effectiveStatus,
        source: overallSrc,
        check_in_source: inSrc as PunchSource,
        check_out_source: outSrc as PunchSource,
        created_at: resolvedRecord?.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };

      return {
        emp,
        record: finalRecord,
        roster,
        shift,
        isMissingPunch,
        isWorking,
        inSrc,
        checkOutSrc,
        isAdaptiveInferred,
        adaptiveReason,
        permissionMinutes: permMins,
      };
    });
  }, [employees, dailyRecords, prevDailyRecords, selectedDate, rosterSyncVersion, dailyPermissions]);

  // STEP 2: Scoped and filtered employees & attendance records
  const filteredData = useMemo(() => {
    const safeRows = Array.isArray(allResolvedRows) ? allResolvedRows : [];
    return safeRows.filter(row => {
      const { emp, record, roster, shift, isMissingPunch, isWorking, inSrc, checkOutSrc, isAdaptiveInferred, adaptiveReason } = row;
      const empDept = emp.department_name || emp.department || 'People & HR';
      const empLoc = emp.branch_name || emp.location || 'Coimbatore HQ';
      const empVendor = getVendorName(emp);
      const isVendor = checkIsVendor(emp);

      // 1. Department Filter
      const matchDept = deptFilter === 'ALL' || empDept.toLowerCase() === deptFilter.toLowerCase();

      // 2. Location Filter
      const matchLoc = locationFilter === 'ALL' || empLoc.toLowerCase() === locationFilter.toLowerCase();

      // 3. Workforce Vendor Filter (handles 'Direct Payroll', 'Direct Employee', 'DIRECT', and 3rd party vendors)
      const isDirectFilter = vendorFilter.toLowerCase().includes('direct');
      const matchVendor = vendorFilter === 'ALL' ||
        (isDirectFilter ? !isVendor : (isVendor && empVendor.toLowerCase() === vendorFilter.toLowerCase()));

      // 4. Shift Filter (Authoritative effective shift matching)
      const targetShiftFilter = shiftFilter.toLowerCase();
      const effectiveShiftCode = (shift?.shift_code || (shift as any)?.code || '').toLowerCase();
      const effectiveShiftId = (shift?.id || '').toLowerCase();
      const effectiveShiftName = (shift?.shift_name || '').toLowerCase();

      const matchShift = shiftFilter === 'ALL' || (
        effectiveShiftCode === targetShiftFilter ||
        effectiveShiftId === targetShiftFilter ||
        effectiveShiftName.includes(targetShiftFilter) ||
        (Boolean(roster?.is_override) && (
          String(roster.shift_code || '').toLowerCase() === targetShiftFilter ||
          String(roster.shift_id || '').toLowerCase() === targetShiftFilter
        ))
      );

      // 5. Status Filter
      let matchStatus = true;
      if (statusFilter !== 'ALL') {
        if (statusFilter === 'Missing Punch') {
          matchStatus = isMissingPunch || record.status === 'Missing Punch';
        } else if (statusFilter === 'Present') {
          matchStatus = record.status === 'Present' || record.status === 'Checked Out' || isWorking;
        } else if (statusFilter === 'Checked Out') {
          matchStatus = record.status === 'Checked Out' || (Boolean(record.first_check_in) && Boolean(record.last_check_out));
        } else if (statusFilter === 'Late') {
          matchStatus = Boolean(record.first_check_in) && ((record.late_minutes || 0) > 0 || record.status === 'Late');
        } else if (statusFilter === 'Early Checkout') {
          matchStatus = (record.early_checkout_minutes || 0) > 0 || record.status === 'Early Checkout';
        } else if (statusFilter === 'Half Day') {
          matchStatus = record.status === 'Half Day';
        } else if (statusFilter === 'Overtime') {
          matchStatus = (record.overtime_minutes || 0) > 0 || record.status === 'Overtime';
        } else if (statusFilter === 'Absent') {
          matchStatus = record.status === 'Absent' || record.status === 'Absent (Pending Finalization)';
        } else if (statusFilter === 'On Leave') {
          matchStatus = record.status === 'On Leave';
        } else if (statusFilter === 'Holiday') {
          matchStatus = record.status === 'Holiday' || (record.status as any) === 'HOLIDAY' || (isHolidayDate && !record.first_check_in);
        } else if (statusFilter === 'WFH') {
          matchStatus = record.status === 'WFH';
        } else if (statusFilter === 'Weekly Off') {
          matchStatus = record.status === 'Weekly Off' || roster.is_weekly_off;
        } else if (statusFilter === 'Not Checked In') {
          matchStatus = (!record.first_check_in && !isWorking && record.status !== 'Absent' && record.status !== 'On Leave' && record.status !== 'Weekly Off') || record.status === 'Not Checked In';
        } else if (statusFilter === 'Upcoming') {
          matchStatus = record.status === 'Upcoming';
        } else if (statusFilter === 'Absent (Pending Finalization)') {
          matchStatus = record.status === 'Absent (Pending Finalization)';
        } else if (statusFilter === 'Shift Not Assigned') {
          matchStatus = record.status === 'Shift Not Assigned';
        } else {
          matchStatus = record.status.toLowerCase() === statusFilter.toLowerCase();
        }
      }

      // 6. Source Filter
      const rowSources = [
        record.source,
        record.check_in_source,
        record.check_out_source,
        inSrc,
        checkOutSrc,
      ].filter(Boolean).map(s => String(s).toUpperCase());

      let matchSource = true;
      if (sourceFilter !== 'ALL') {
        if (sourceFilter === 'GPS' || sourceFilter === 'MOBILE') {
          matchSource = rowSources.some(s => s.includes('GPS') || s.includes('MOBILE'));
        } else if (sourceFilter === 'BIOMETRIC') {
          matchSource = rowSources.some(s => s.includes('BIO') || s.includes('DEVICE') || s.includes('FACE') || s.includes('FINGER') || s.includes('CARD'));
        } else if (sourceFilter === 'WEB') {
          matchSource = rowSources.some(s => s.includes('WEB') || s.includes('BROWSER') || s.includes('PORTAL'));
        } else if (sourceFilter === 'MANUAL') {
          matchSource = rowSources.some(s => s.includes('MANUAL')) || Boolean(record.is_regularized);
        } else if (sourceFilter === 'SYSTEM') {
          matchSource = rowSources.some(s => s.includes('SYSTEM'));
        } else {
          matchSource = rowSources.some(s => s.toLowerCase() === sourceFilter.toLowerCase());
        }
      }

      // 7. Search Query Filter
      const q = searchQuery.toLowerCase().trim();
      const matchQuery = !q ||
        formatEmployeeName(emp).toLowerCase().includes(q) ||
        (emp.employee_code || '').toLowerCase().includes(q) ||
        (bioPinByEmpId[emp.id] || '').toLowerCase().includes(q) ||
        empDept.toLowerCase().includes(q) ||
        (emp.designation_title || emp.designation || '').toLowerCase().includes(q) ||
        (shift.shift_code || '').toLowerCase().includes(q) ||
        (shift.shift_name || '').toLowerCase().includes(q) ||
        empVendor.toLowerCase().includes(q);

      // 8. Semantic Dashboard Tile Drilldown
      let matchTile = true;
      if (drilldownTileKey) {
        if (drilldownTileKey === 'total_headcount') {
          matchTile = true;
        } else if (drilldownTileKey === 'expected_today') {
          matchTile = !roster.is_weekly_off && record.status !== 'On Leave';
        } else if (drilldownTileKey === 'present') {
          matchTile = record.status === 'Present' || record.status === 'Checked Out' || isWorking;
        } else if (drilldownTileKey === 'absent') {
          matchTile = record.status === 'Absent' || record.status === 'Absent (Pending Finalization)';
        } else if (drilldownTileKey === 'on_leave') {
          matchTile = record.status === 'On Leave';
        } else if (drilldownTileKey === 'wfh_remote') {
          matchTile = record.status === 'WFH';
        } else if (drilldownTileKey === 'late_check_in') {
          matchTile = Boolean(record.first_check_in) && ((record.late_minutes || 0) > 0 || record.status === 'Late');
        } else if (drilldownTileKey === 'early_checkout') {
          matchTile = (record.early_checkout_minutes || 0) > 0 || record.status === 'Early Checkout';
        } else if (drilldownTileKey === 'half_day') {
          matchTile = record.status === 'Half Day';
        } else if (drilldownTileKey === 'missing_punch') {
          matchTile = isMissingPunch || record.status === 'Missing Punch';
        } else if (drilldownTileKey === 'overtime') {
          matchTile = (record.overtime_minutes || 0) > 0 || record.status === 'Overtime';
        } else if (drilldownTileKey === 'not_checked_in') {
          matchTile = (!record.first_check_in && !isWorking && record.status !== 'Absent' && record.status !== 'On Leave' && record.status !== 'Weekly Off') || record.status === 'Not Checked In';
        } else if (drilldownTileKey.startsWith('dept_')) {
          const targetDept = drilldownTileKey.replace('dept_', '').toLowerCase();
          matchTile = empDept.toLowerCase() === targetDept;
        } else if (drilldownTileKey.startsWith('vendor_')) {
          const targetVendor = drilldownTileKey.replace('vendor_', '').toLowerCase();
          matchTile = empVendor.toLowerCase() === targetVendor || (targetVendor.includes('direct') && !isVendor);
        }
      }

      return matchDept && matchLoc && matchVendor && matchShift && matchStatus && matchSource && matchQuery && matchTile;
    });
  }, [allResolvedRows, deptFilter, locationFilter, vendorFilter, shiftFilter, statusFilter, sourceFilter, searchQuery, drilldownTileKey]);

  // Aggregate stats for the active filtered set
  const safeFilteredData = Array.isArray(filteredData) ? filteredData : [];
  const totalInFilter = safeFilteredData.length;
  const isRowWorking = (d: any) => d?.isWorking ?? (d?.record?.first_check_in && !d?.record?.last_check_out && !d?.isMissingPunch && d?.record?.status !== 'Missing Punch');
  const presentCount = safeFilteredData.filter(
    d => d?.record?.status === 'Present' || d?.record?.status === 'Checked Out' || isRowWorking(d)
  ).length;
  const upcomingCount = safeFilteredData.filter(d => d?.record?.status === 'Upcoming').length;
  const absentPendingCount = safeFilteredData.filter(d => d?.record?.status === 'Absent (Pending Finalization)').length;
  const shiftNotAssignedCount = safeFilteredData.filter(d => d?.record?.status === 'Shift Not Assigned').length;
  const notCheckedInCount = safeFilteredData.filter(
    d => d?.record?.status === 'Not Checked In'
  ).length;
  const lateCount = safeFilteredData.filter(d => {
    const hasIn = Boolean(d?.record?.first_check_in);
    const st = String(d?.record?.status || '').toUpperCase();
    return hasIn && ((d?.record?.late_minutes || 0) > 0 || st === 'LATE' || st === 'LATE PRESENT' || st === 'LATE_PRESENT' || st === 'LATE (WORKING)');
  }).length;
  const halfDayCount = safeFilteredData.filter(d => {
    const st = String(d?.record?.status || '').toUpperCase();
    return st === 'HALF DAY' || st === 'HALF_DAY' || st === 'HD';
  }).length;
  const absentCount = safeFilteredData.filter(d => {
    const st = String(d?.record?.status || '').toUpperCase();
    return st === 'ABSENT' || st === 'ABSENT (PENDING FINALIZATION)';
  }).length;
  const onLeaveCount = safeFilteredData.filter(
    d => {
      const st = String(d?.record?.status || '').toUpperCase();
      return (st === 'ON LEAVE' || st === 'ON_LEAVE' || st === 'LEAVE') &&
             !d?.record?.first_check_in &&
             !d?.record?.last_check_out &&
             !isRowWorking(d);
    }
  ).length;
  const holidayCount = safeFilteredData.filter(
    d => {
      const st = String(d?.record?.status || '').toUpperCase();
      return st === 'HOLIDAY' || (isHolidayDate && !d?.record?.first_check_in);
    }
  ).length;
  const missingPunchCount = safeFilteredData.filter(d => {
    const st = String(d?.record?.status || '').toUpperCase();
    return Boolean(d?.isMissingPunch) || st === 'MISSING PUNCH' || st === 'MISSING_PUNCH' || st === 'MP';
  }).length;

  const hasActiveFilters =
    deptFilter !== 'ALL' ||
    locationFilter !== 'ALL' ||
    vendorFilter !== 'ALL' ||
    shiftFilter !== 'ALL' ||
    statusFilter !== 'ALL' ||
    sourceFilter !== 'ALL' ||
    searchQuery.trim() !== '' ||
    !!drilldownTileKey;

  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedIds(new Set(filteredData.map(d => d.emp.id)));
    } else {
      setSelectedIds(new Set());
    }
  };

  const toggleSelectOne = (id: string) => {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelectedIds(next);
  };

  const handleExportCsv = () => {
    try {
      const csvStr = attendanceReportExportService.generateCsvContent(filteredData);
      const safeComp = (api.getActiveCompany()?.name || 'Workforce_Attendance').replace(/[^a-zA-Z0-9]/g, '_');
      const filename = `${safeComp}_Daily_Attendance_${selectedDate}.csv`;
      attendanceReportExportService.downloadFile(csvStr, filename, 'text/csv;charset=utf-8;');
      showToast(`✓ Exported and downloaded ${filteredData.length} filtered employee attendance records to CSV.`, 'success');
    } catch (e: any) {
      showToast(`Export error: ${e.message}`, 'error');
    }
  };

  // Collect all verified punches across biometric gateway, mobile ESS app, and classification engine
  const allPunchesForModal = useMemo(() => {
    const list: any[] = [];
    const seen = new Set<string>();

    // 1. Biometric Gateway punches
    const gatewayPunches = (biometricGatewayService.getRawPunches(500) as any) || [];
    for (const gp of gatewayPunches) {
      const key = `${gp.employee_id || gp.biometric_pin}_${gp.punch_time}_${gp.punch_direction || 'IN'}`;
      if (!seen.has(key)) {
        seen.add(key);
        list.push(gp);
      }
    }

    // 2. Mobile GPS & Classification engine punches
    filteredData.forEach(({ emp, record }) => {
      if (!emp?.id) return;
      const classPunches = [
        ...attendanceClassificationEngine.getRawPunchesForEmployeeOnDate(emp.id, selectedDate),
        ...(emp.employee_code ? attendanceClassificationEngine.getRawPunchesForEmployeeOnDate(emp.employee_code, selectedDate) : []),
      ];
      for (const cp of classPunches) {
        const key = `${cp.employee_id || cp.employee_code}_${cp.event_time_str || cp.event_timestamp}_${cp.classification}`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push(cp);
        }
      }

      // 3. Ensure daily check-in / check-out punches from real-time database are included
      if (record?.first_check_in) {
        const key = `${emp.id}_${record.first_check_in}_CHECK_IN`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            id: `punch-in-${emp.id}-${selectedDate}`,
            organization_id: record.organization_id || '',
            employee_id: emp.id,
            employee_name: record.employee_name ? formatEmployeeName(record.employee_name) : formatEmployeeName(emp),
            employee_code: emp.employee_code || record.employee_code || 'EMP',
            device_id: 'DEV-01',
            device_name: record.check_in_source === 'BIOMETRIC' ? 'Biometric Terminal' : 'Web/Mobile Check-In',
            device_user_id: emp.employee_code || 'EMP',
            event_timestamp: `${selectedDate}T${record.first_check_in}:00+05:30`,
            event_time_str: record.first_check_in,
            source: record.check_in_source || record.source || 'BIOMETRIC',
            verification_method: record.check_in_source === 'BIOMETRIC' ? 'FINGERPRINT' : 'GPS',
            classification: 'CHECK_IN',
            classification_reason: 'Real-Time Punch Record',
            is_duplicate: false,
            created_at: `${selectedDate}T${record.first_check_in}:00+05:30`,
          } as ClassifiedPunchEvent);
        }
      }

      if (record?.last_check_out) {
        const key = `${emp.id}_${record.last_check_out}_CHECK_OUT`;
        if (!seen.has(key)) {
          seen.add(key);
          list.push({
            id: `punch-out-${emp.id}-${selectedDate}`,
            organization_id: record.organization_id || '',
            employee_id: emp.id,
            employee_name: record.employee_name ? formatEmployeeName(record.employee_name) : formatEmployeeName(emp),
            employee_code: emp.employee_code || record.employee_code || 'EMP',
            device_id: 'DEV-01',
            device_name: record.check_out_source === 'BIOMETRIC' ? 'Biometric Terminal' : 'Web/Mobile Check-Out',
            device_user_id: emp.employee_code || 'EMP',
            event_timestamp: `${selectedDate}T${record.last_check_out}:00+05:30`,
            event_time_str: record.last_check_out,
            source: record.check_out_source || record.source || 'BIOMETRIC',
            verification_method: record.check_out_source === 'BIOMETRIC' ? 'FINGERPRINT' : 'GPS',
            classification: 'CHECK_OUT',
            classification_reason: 'Real-Time Punch Record',
            is_duplicate: false,
            created_at: `${selectedDate}T${record.last_check_out}:00+05:30`,
          } as ClassifiedPunchEvent);
        }
      }
    });

    return list;
  }, [filteredData, selectedDate]);

  const handleClearTileFilterOnly = () => {
    if (onFilterChange && filterState) {
      onFilterChange({
        ...filterState,
        status: 'ALL',
        drilldownTileKey: undefined,
        drilldownTileLabel: undefined,
      });
    }
  };

  const handleExportPdf = async () => {
    try {
      setIsExportingPdf(true);
      const safeComp = activeLegalEntity?.legal_name || organization?.name || api.getActiveCompany()?.legal_name || 'Electra EV';
      const res = await attendanceReportExportService.generatePdfDocument(filteredData, allPunchesForModal, {
        companyName: safeComp,
        reportDate: selectedDate,
        includePunches: true,
        reportType: 'EVENING_FINAL',
      });
      attendanceReportExportService.downloadFile(res.buffer, res.filename, 'application/pdf');
      showToast(`✓ Downloaded ${res.filename}`, 'success');
    } catch (e: any) {
      showToast(`Export PDF error: ${e.message}`, 'error');
    } finally {
      setIsExportingPdf(false);
    }
  };

  const handleExportExcel = async () => {
    try {
      setIsExportingExcel(true);
      showToast('Generating Dynamic Attendance Excel (.xlsx) workbook...', 'info');
      const safeComp = activeLegalEntity?.legal_name || organization?.name || api.getActiveCompany()?.legal_name || 'Electra EV';
      const res = await attendanceReportExportService.generateExcelWorkbook(filteredData, allPunchesForModal, {
        companyName: safeComp,
        reportDate: selectedDate,
        includePunches: true,
        reportType: 'EVENING_FINAL',
      });
      attendanceReportExportService.downloadFile(
        res.buffer,
        res.filename,
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      );
      showToast(`✓ Downloaded ${res.filename}`, 'success');
    } catch (e: any) {
      showToast(`Export Excel error: ${e.message}`, 'error');
    } finally {
      setIsExportingExcel(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* 1. TOP CONTEXT HEADER BAR WITH RETURN TO DASHBOARD */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-gray-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-3">
            {onBackToDashboard && (
              <Button
                variant="outline"
                size="xs"
                onClick={onBackToDashboard}
                leftIcon={<ArrowLeft className="w-3.5 h-3.5" />}
                className="text-xs font-bold text-gray-700 hover:text-[#07563D] hover:bg-emerald-50 border-gray-200"
              >
                ← Dashboard
              </Button>
            )}
            <h2 className="text-xl font-bold text-gray-900 tracking-tight">Employee Attendance Workspace</h2>
            <Badge variant="gray" size="sm" className="font-mono text-[10px]">
              Payroll: {new Date(selectedDate + 'T00:00:00').toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}
            </Badge>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Monitor verified punches, working duration breakdown, attendance source, and regularization exceptions
          </p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsSendReportOpen(true)}
            leftIcon={<Send className="w-3.5 h-3.5 text-emerald-600" />}
            className="text-xs font-bold border-emerald-300 text-emerald-950 bg-emerald-50/70 hover:bg-emerald-100 hover:border-emerald-400 shadow-2xs"
          >
            Send Report to HR
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportPdf}
            disabled={isExportingPdf}
            leftIcon={isExportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-700" /> : <FileText className="w-3.5 h-3.5 text-rose-700" />}
            className="text-xs font-bold border-rose-200 hover:bg-rose-50/70 text-rose-800 shadow-2xs"
          >
            {isExportingPdf ? 'Exporting PDF...' : 'Export PDF'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportExcel}
            disabled={isExportingExcel}
            leftIcon={isExportingExcel ? <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" /> : <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />}
            className="text-xs font-bold border-emerald-200 hover:bg-emerald-50/70 text-emerald-900 shadow-2xs"
          >
            {isExportingExcel ? 'Exporting Excel...' : 'Export Excel'}
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={handleExportCsv}
            leftIcon={<Download className="w-3.5 h-3.5" />}
            className="text-xs font-semibold"
          >
            Export CSV
          </Button>

          <Button
            variant="outline"
            size="sm"
            onClick={() => setIsDatImportOpen(true)}
            leftIcon={<Upload className="w-3.5 h-3.5 text-emerald-700" />}
            className="text-xs font-bold border-emerald-200 hover:bg-emerald-50/70 text-emerald-900 shadow-2xs"
          >
            Import .DAT (Offline)
          </Button>

          <Button
            size="sm"
            onClick={() => {
              const singleEmpId = filteredData.length === 1 ? filteredData[0].emp.id : undefined;
              onOpenManualModal?.(singleEmpId, selectedDate);
            }}
            leftIcon={<Plus className="w-3.5 h-3.5" />}
            className="text-xs font-bold bg-[#07563D] hover:bg-[#064e37]"
          >
            Manual Punch Record
          </Button>
        </div>
      </div>

      {/* 2. SEMANTIC DRILLDOWN CHIP & EXPLANATION BANNER */}
      {hasActiveFilters && (
        <div className="bg-emerald-50/70 border border-emerald-200 rounded-2xl p-4 space-y-2 text-xs">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="font-bold text-emerald-950 flex items-center gap-1.5">
                <Tag className="w-3.5 h-3.5 text-emerald-700" />
                Showing {totalInFilter} {totalInFilter === 1 ? 'employee' : 'employees'} because:
              </span>

              {/* Primary Drilldown Tile Filter Chip */}
              {drilldownTileLabel && (
                <span className="inline-flex items-center gap-1.5 bg-[#07563D] text-white px-2.5 py-1 rounded-lg font-extrabold shadow-2xs">
                  <span>{drilldownTileLabel}</span>
                  <X className="w-3.5 h-3.5 cursor-pointer hover:text-rose-200" onClick={handleClearTileFilterOnly} />
                </span>
              )}

              {statusFilter !== 'ALL' && !drilldownTileLabel && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Status: {statusFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, status: 'ALL' })} />
                </span>
              )}

              {deptFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Dept: {deptFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, department: 'ALL' })} />
                </span>
              )}

              {vendorFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Vendor: {vendorFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, vendor: 'ALL' })} />
                </span>
              )}

              {locationFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Location: {locationFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, location: 'ALL' })} />
                </span>
              )}

              {shiftFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Shift: {shiftFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, shift: 'ALL' })} />
                </span>
              )}

              {sourceFilter !== 'ALL' && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Source: {sourceFilter}
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, source: 'ALL' })} />
                </span>
              )}

              {searchQuery && (
                <span className="inline-flex items-center gap-1 bg-white border border-emerald-300 text-emerald-900 px-2 py-0.5 rounded-md font-bold">
                  Query: "{searchQuery}"
                  <X className="w-3 h-3 cursor-pointer hover:text-rose-600" onClick={() => onFilterChange?.({ ...filterState!, searchQuery: '' })} />
                </span>
              )}

              <span className="text-emerald-800 font-mono font-semibold bg-emerald-100/60 px-2 py-0.5 rounded">
                Date: {selectedDate}
              </span>
            </div>

            <div className="flex items-center gap-3 shrink-0">
              {drilldownTileLabel && (
                <button
                  onClick={handleClearTileFilterOnly}
                  className="text-xs text-emerald-800 font-bold hover:underline cursor-pointer"
                >
                  Clear Tile Filter
                </button>
              )}
              <button
                onClick={onClearFilters}
                className="text-xs text-rose-700 font-bold hover:underline cursor-pointer"
              >
                Reset All Filters
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 3. WORKSPACE FILTER TOOLBAR */}
      <Card className="p-4 bg-white rounded-2xl border border-gray-200/80 shadow-xs space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            {/* Date Selector */}
            <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-2.5 py-1.5 rounded-xl text-xs font-semibold text-gray-700">
              <CalendarIcon className="w-3.5 h-3.5 text-[#07563D]" />
              <input
                type="date"
                value={selectedDate}
                onChange={e => onFilterChange ? onFilterChange({ ...filterState!, date: e.target.value }) : null}
                className="bg-transparent focus:outline-none cursor-pointer text-xs font-bold"
              />
            </div>

            {/* Department Dropdown */}
            <select
              value={deptFilter}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, department: e.target.value }) : null}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#07563D]"
            >
              <option value="ALL">All Departments</option>
              {departments.map(d => (
                <option key={d} value={d}>{d}</option>
              ))}
            </select>

            {/* Workforce Vendor Dropdown */}
            <select
              value={vendorFilter}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, vendor: e.target.value }) : null}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#07563D]"
            >
              <option value="ALL">All Workforce Vendors</option>
              {vendors.map(v => (
                <option key={v} value={v}>{v}</option>
              ))}
            </select>

            {/* Status Dropdown */}
            <select
              value={statusFilter}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, status: e.target.value, drilldownTileKey: undefined, drilldownTileLabel: undefined }) : null}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#07563D]"
            >
              <option value="ALL">All Statuses</option>
              <option value="Present">Present</option>
              <option value="Checked Out">Checked Out</option>
              <option value="Late">Late Check-In</option>
              <option value="Early Checkout">Early Checkout</option>
              <option value="Half Day">Half Day</option>
              <option value="Absent">Absent</option>
              <option value="On Leave">On Leave</option>
              <option value="Holiday">Holiday</option>
              <option value="WFH">WFH Remote</option>
              <option value="Missing Punch">Missing Punch</option>
              <option value="Overtime">Overtime</option>
              <option value="Weekly Off">Weekly Off</option>
              <option value="Not Checked In">Not Checked In</option>
            </select>

            {/* Shift Dropdown */}
            <select
              value={shiftFilter}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, shift: e.target.value }) : null}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#07563D]"
            >
              <option value="ALL">All Shifts</option>
              {shifts.map(s => (
                <option key={s.id} value={s.shift_code}>{s.shift_code} ({formatShiftRange(s.start_time, s.end_time)})</option>
              ))}
            </select>

            {/* Punch Source Dropdown */}
            <select
              value={sourceFilter}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, source: e.target.value }) : null}
              className="px-2.5 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 focus:outline-none focus:ring-1 focus:ring-[#07563D]"
            >
              <option value="ALL">All Punch Sources</option>
              <option value="BIOMETRIC">Biometric Terminal</option>
              <option value="WEB">Web Portal</option>
              <option value="GPS">Mobile GPS</option>
              <option value="MANUAL">Manual Record</option>
              <option value="SYSTEM">System Auto</option>
            </select>
          </div>

          {/* Search Input */}
          <div className="relative">
            <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input
              type="text"
              placeholder="Search employee / code..."
              value={searchQuery}
              onChange={e => onFilterChange ? onFilterChange({ ...filterState!, searchQuery: e.target.value }) : null}
              className="pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs focus:outline-none focus:ring-1 focus:ring-[#07563D] w-56"
            />
          </div>
        </div>

        {/* Filter Summary Metric Bar */}
        <div className="flex items-center justify-between text-xs text-gray-500 pt-2 border-t border-gray-100 flex-wrap gap-2">
          <div className="flex items-center gap-3.5 flex-wrap">
            <span>Matching: <strong className="text-gray-900">{totalInFilter}</strong> Employees</span>
            <span>•</span>
            <span>Present: <strong className="text-emerald-700">{presentCount}</strong></span>
            {upcomingCount > 0 && (
              <>
                <span>•</span>
                <span>Upcoming: <strong className="text-indigo-700">{upcomingCount}</strong></span>
              </>
            )}
            <span>•</span>
            <span>Not Checked In: <strong className="text-gray-700 font-bold">{notCheckedInCount}</strong></span>
            <span>•</span>
            <span>Late: <strong className="text-amber-700">{lateCount}</strong></span>
            <span>•</span>
            <span>Half Day: <strong className="text-amber-900 font-bold">{halfDayCount}</strong></span>
            <span>•</span>
            <span>Absent: <strong className="text-rose-700">{absentCount}</strong></span>
            {absentPendingCount > 0 && (
              <>
                <span>•</span>
                <span>Pending Finalization: <strong className="text-orange-700 font-bold">{absentPendingCount}</strong></span>
              </>
            )}
            <span>•</span>
            <span>Leave: <strong className="text-purple-700">{onLeaveCount}</strong></span>
            {(holidayCount > 0 || isHolidayDate) && (
              <>
                <span>•</span>
                <span>Holiday: <strong className="text-purple-700 font-bold">{holidayCount}</strong></span>
              </>
            )}
            <span>•</span>
            <span>Missing: <strong className="text-rose-700">{missingPunchCount}</strong></span>
            {shiftNotAssignedCount > 0 && (
              <>
                <span>•</span>
                <span>No Shift: <strong className="text-gray-500 font-bold">{shiftNotAssignedCount}</strong></span>
              </>
            )}
          </div>

          {selectedIds.size > 0 && (
            <div className="flex items-center gap-2 bg-emerald-50 px-2.5 py-1 rounded-lg border border-emerald-200 text-emerald-900">
              <span className="font-bold">{selectedIds.size} Selected</span>
              <Button size="xs" variant="outline" className="text-[10px] h-6 bg-white" onClick={() => showToast(`Sent punch reminders to ${selectedIds.size} employees.`)}>
                <Send className="w-3 h-3 mr-1" /> Reminder
              </Button>
              <Button size="xs" variant="outline" className="text-[10px] h-6 bg-white" onClick={() => showToast(`Requested regularization for ${selectedIds.size} records.`)}>
                <FileCheck className="w-3 h-3 mr-1" /> Regularize
              </Button>
            </div>
          )}
        </div>
      </Card>

      {/* FESTIVE CORPORATE HOLIDAY BANNER */}
      {isHolidayDate && currentHoliday && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 bg-gradient-to-r from-purple-50 via-purple-100/70 to-indigo-50 border border-purple-200 rounded-2xl shadow-xs animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-600 text-white shadow-xs shrink-0">
              <PartyPopper className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 flex-wrap">
                <h4 className="text-sm font-black text-purple-950">
                  Corporate Holiday: {currentHoliday.name}
                </h4>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-200 text-purple-900 border border-purple-300">
                  {currentHoliday.category || 'National Gazetted'}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-white text-purple-800 border border-purple-200">
                  {currentHoliday.type || 'Public / Mandatory'}
                </span>
              </div>
              <p className="text-xs text-purple-800/90 mt-0.5">
                {currentHoliday.description || 'Statutory paid holiday for Coimbatore & Chennai branches. Offices are closed; all employees receive 1.0 paid day credit.'} Any check-ins logged today qualify for holiday overtime (2.0x multiplier).
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <span className="px-3 py-1.5 rounded-xl text-xs font-bold bg-white text-purple-950 border border-purple-200 shadow-2xs flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
              <span>Full Pay Credit (1.0d)</span>
            </span>
          </div>
        </div>
      )}

      {/* 4. ENTERPRISE EMPLOYEE ATTENDANCE TABLE (FLUID ADAPTIVE - ZERO HORIZONTAL SCROLL) */}
      <div className="bg-white rounded-2xl border border-gray-200/90 shadow-xs overflow-hidden">
        {/* Desktop Fluid 7-Column Table (lg+) */}
        <div className="hidden lg:block w-full max-h-[calc(100vh-230px)] overflow-y-auto overflow-x-hidden">
          <table className="w-full text-left border-separate border-spacing-0 table-fixed">
            <thead>
              <tr className="bg-gray-100">
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 w-[4%] py-3.5 px-2 text-center select-none">
                  <input
                    type="checkbox"
                    checked={selectedIds.size === filteredData.length && filteredData.length > 0}
                    onChange={handleSelectAll}
                    className="rounded text-[#07563D] focus:ring-[#07563D] cursor-pointer"
                  />
                </th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 px-3 w-[22%] text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Employee</th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 px-3 w-[19%] text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Dept & Shift</th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 px-3 w-[20%] text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Check-In / Out</th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 px-3 w-[11%] text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Net Work</th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 px-3 w-[13%] text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Timing & OT</th>
                <th className="sticky top-0 z-20 bg-gray-100 border-b border-gray-200 py-3.5 pl-2 pr-4 w-[11%] text-right text-gray-700 text-[11px] font-bold uppercase tracking-wider select-none">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 text-xs">
              {isInitialLoading && filteredData.length === 0 ? (
                Array.from({ length: 5 }).map((_, sIdx) => (
                  <tr key={`skeleton-${sIdx}`} className="animate-pulse">
                    <td className="py-3 px-2 text-center border-b border-gray-100"><div className="w-4 h-4 bg-gray-200 rounded mx-auto" /></td>
                    <td className="py-3 px-3 border-b border-gray-100">
                      <div className="h-3.5 bg-gray-200 rounded w-28 mb-1.5" />
                      <div className="h-2.5 bg-gray-100 rounded w-20" />
                    </td>
                    <td className="py-3 px-3 border-b border-gray-100"><div className="h-3 bg-gray-200 rounded w-24" /></td>
                    <td className="py-3 px-3 border-b border-gray-100"><div className="h-3 bg-gray-200 rounded w-24" /></td>
                    <td className="py-3 px-3 border-b border-gray-100"><div className="h-3 bg-gray-100 rounded w-14" /></td>
                    <td className="py-3 px-3 border-b border-gray-100"><div className="h-3 bg-gray-100 rounded w-16" /></td>
                    <td className="py-3 pl-2 pr-4 text-right border-b border-gray-100"><div className="h-5 bg-gray-200 rounded-full w-16 ml-auto" /></td>
                  </tr>
                ))
              ) : filteredData.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-16 text-gray-400">
                    <AlertTriangle className="w-10 h-10 text-amber-400 mx-auto mb-2.5 opacity-80" />
                    <p className="text-sm font-bold text-gray-700">
                      {drilldownTileLabel ? `No ${drilldownTileLabel} records found` : 'No attendance records match your filters'}
                    </p>
                    <p className="text-xs text-gray-400 mt-1 max-w-md mx-auto">
                      There are no employee attendance records matching {drilldownTileLabel || statusFilter} for {selectedDate}
                      {deptFilter !== 'ALL' ? ` in ${deptFilter}` : ''}
                      {vendorFilter !== 'ALL' ? ` (${vendorFilter})` : ''}.
                    </p>
                    <div className="flex items-center justify-center gap-2 mt-4">
                      {drilldownTileLabel && (
                        <Button variant="outline" size="sm" onClick={handleClearTileFilterOnly} className="text-xs">
                           Clear Tile Filter
                        </Button>
                      )}
                      <Button variant="outline" size="sm" onClick={onClearFilters} className="text-xs">
                        Reset All Filters
                      </Button>
                      {onBackToDashboard && (
                        <Button size="sm" onClick={onBackToDashboard} className="text-xs bg-[#07563D] hover:bg-[#064e37]">
                          Back to Dashboard
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                filteredData.map(({ emp, record, roster, shift, isWorking: rowIsWorking, isMissingPunch: rowIsMissingPunch, isAdaptiveInferred, adaptiveReason, permissionMinutes }) => {
                  const empName = formatEmployeeName(emp);
                  const empCode = emp.employee_code || `WF-${emp.id}`;
                  const dept = formatTitleCase(emp.department_name || emp.department || 'General');
                  const designation = emp.designation_title || emp.designation || 'Staff';
                  const rawBranch = String(emp.branch_name || emp.location || 'Coimbatore HQ');
                  const cleanBranch = rawBranch
                    .replace(/Campus\s*\(\s*HQ\s*\)/gi, 'HQ')
                    .replace(/\(\s*HQ\s*\)/gi, 'HQ')
                    .replace(/\s*Campus/gi, '')
                    .replace(/\s+/g, ' ')
                    .trim();
                  const rawShiftName = String(shift.shift_name || 'General Day Shift');
                  const cleanShiftName = rawShiftName
                    .replace(/\s*\(\s*Corporate\s*\)/gi, ' (Corporate)')
                    .replace(/\s*\(\s*Corp\s*\)/gi, ' (Corporate)')
                    .replace(/\(\s+/g, '(')
                    .replace(/\s+\)/g, ')')
                    .replace(/\s+/g, ' ')
                    .trim();
                  const isNight = shift.cross_midnight || shift.shift_code.includes('NGT');
                  const isSelected = selectedIds.has(emp.id);
                  const ot = computeEmployeeOvertime(record, shift);

                  // Extract employee initials for avatar circle
                  const initials = empName
                    .split(' ')
                    .filter(Boolean)
                    .slice(0, 2)
                    .map((w: string) => w[0].toUpperCase())
                    .join('') || 'EM';

                  // Format check-in and check-out clean 12-hr
                  const checkInTime = record.first_check_in
                    ? attendanceTimeService.formatAttendanceTime(record.first_check_in, 'Asia/Kolkata', true)
                    : null;
                  const checkOutTime = record.last_check_out
                    ? attendanceTimeService.formatAttendanceTime(record.last_check_out, 'Asia/Kolkata', true)
                    : null;

                  const checkInSource = record.check_in_source
                    || (record.source && record.source !== 'MANUAL' ? record.source : undefined)
                    || (String((record as any)?.check_in_source || (record as any)?.punch_source).toUpperCase().includes('MANUAL') ? 'MANUAL' : 'MOBILE');
                  const checkOutSource = record.check_out_source
                    || (record.is_regularized ? 'MANUAL' : (record.last_check_out ? (record.source || 'MOBILE') : undefined));
                  const isWorking = rowIsWorking ?? (record.first_check_in && !record.last_check_out && record.status !== 'Missing Punch');
                  const isMissingPunch = rowIsMissingPunch || record.status === 'Missing Punch';

                  return (
                    <tr
                      key={emp.id}
                      className={cn(
                        "hover:bg-emerald-50/20 transition-colors text-xs border-b border-gray-100 last:border-b-0",
                        isSelected && "bg-emerald-50/40"
                      )}
                    >
                      <td className="py-2.5 px-2 text-center align-middle border-b border-gray-100">
                        <input
                          type="checkbox"
                          checked={isSelected}
                          onChange={() => toggleSelectOne(emp.id)}
                          className="rounded text-[#07563D] focus:ring-[#07563D] cursor-pointer"
                        />
                      </td>

                      {/* Employee Info + Avatar */}
                      <td className="py-2.5 px-3 align-middle border-b border-gray-100">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className="w-7 h-7 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-200 flex items-center justify-center font-bold text-[10px] shrink-0">
                            {initials}
                          </div>
                          <div className="min-w-0 flex-1">
                            <div
                              onClick={() => onOpenEmployeeProfile?.(emp.id, selectedDate)}
                              className="font-bold text-gray-900 hover:text-[#07563D] cursor-pointer truncate text-xs"
                              title={empName}
                            >
                              {empName}
                            </div>
                            <div className="text-[10px] text-gray-500 font-mono truncate flex items-center gap-1.5 flex-wrap">
                              <span>{empCode} &bull; {designation}</span>
                              {bioPinByEmpId[emp.id] ? (
                                <span
                                  className="inline-flex items-center px-1.5 py-0 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[9.5px] font-semibold"
                                  title={`Mapped Biometric PIN: ${bioPinByEmpId[emp.id]}`}
                                >
                                  PIN: {bioPinByEmpId[emp.id]}
                                </span>
                              ) : (
                                <span
                                  className="inline-flex items-center px-1.5 py-0 rounded bg-amber-50 text-amber-700 border border-amber-200 font-mono text-[9.5px] font-medium"
                                  title="No biometric PIN mapped"
                                >
                                  No Bio PIN
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                      </td>

                      {/* Dept & Shift (Unified Compact Column) */}
                      <td className="py-2.5 px-3 align-middle border-b border-gray-100 overflow-hidden">
                        <div className="font-semibold text-gray-800 text-xs truncate" title={`${dept} • ${cleanBranch}`}>
                          {dept}
                        </div>
                        <div className="flex items-center gap-1.5 mt-1 min-w-0">
                          <span className="font-mono font-bold text-gray-800 text-[10px] bg-gray-100 px-1.5 py-0.5 rounded border border-gray-200 shrink-0">
                            {shift.shift_code}
                          </span>
                          <span className="text-gray-500 font-mono text-[10.5px] truncate">
                            {formatShiftRange(shift.start_time, shift.end_time)}
                          </span>
                          {isNight && (
                            <span className="text-[9px] bg-indigo-50 text-indigo-700 px-1 py-0.5 rounded font-bold shrink-0">
                              NGT
                            </span>
                          )}
                          {isAdaptiveInferred && (
                            <span
                              className="text-[9px] bg-emerald-50 text-emerald-700 px-1 py-0.2 rounded font-semibold border border-emerald-200 shrink-0 cursor-help"
                              title={adaptiveReason || 'Smart Adaptive Shift match based on check-in arrival'}
                            >
                              Adaptive
                            </span>
                          )}
                        </div>
                      </td>

                      {/* Unified Check-In & Check-Out */}
                      <td className="py-2.5 px-3 align-middle border-b border-gray-100">
                        <div className="flex flex-col gap-1">
                          {/* Check-In */}
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[9.5px] font-bold text-gray-400 w-6 shrink-0">IN</span>
                            {checkInTime ? (
                              <>
                                <span className={cn(
                                  "w-1.5 h-1.5 rounded-full shrink-0",
                                  String(checkInSource).toUpperCase().includes('MANUAL') ? "bg-amber-500" : "bg-emerald-600"
                                )} />
                                <span className="font-mono font-bold text-gray-900 text-[11.5px] whitespace-nowrap">{checkInTime}</span>
                                <span className={cn(
                                  "text-[9.5px] font-semibold truncate",
                                  String(checkInSource).toUpperCase().includes('MANUAL') ? "text-amber-700" : "text-emerald-700"
                                )}>
                                  • {formatPunchSourceLabel(checkInSource)}
                                </span>
                              </>
                            ) : (
                              <span className="text-gray-400 font-mono text-xs">—</span>
                            )}
                          </div>

                          {/* Check-Out */}
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="text-[9.5px] font-bold text-gray-400 w-6 shrink-0">OUT</span>
                            {checkOutTime ? (
                              <>
                                <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                                <span className="font-mono font-bold text-gray-900 text-[11.5px] whitespace-nowrap">{checkOutTime}</span>
                                <span className="text-[9.5px] font-semibold text-blue-700 truncate">• {formatPunchSourceLabel(checkOutSource)}</span>
                              </>
                            ) : isWorking ? (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.2 rounded border border-emerald-200 whitespace-nowrap">
                                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                                In Shift
                              </span>
                            ) : isMissingPunch ? (
                              <span
                                onClick={() => onOpenManualModal?.(emp.id, selectedDate)}
                                className="inline-flex items-center gap-1 text-[10px] font-bold text-rose-800 bg-rose-50 px-1.5 py-0.2 rounded border border-rose-200 whitespace-nowrap cursor-pointer hover:bg-rose-100 transition-colors"
                                title="Click to resolve missing punch via Manual Punch"
                              >
                                Missing Out
                              </span>
                            ) : (
                              <span className="text-gray-400 font-mono text-xs">—</span>
                            )}
                          </div>
                        </div>
                      </td>

                      {/* Net Working Hours */}
                      <td className="py-2.5 px-3 align-middle border-b border-gray-100">
                        <div
                          onClick={() => onOpenEmployeeProfile?.(emp.id, selectedDate)}
                          className="cursor-pointer"
                          title="Click to view calculation trace"
                        >
                          {isWorking ? (
                            <div className="flex flex-col">
                              <div className="font-mono font-bold text-emerald-800 text-xs flex items-center gap-1 whitespace-nowrap">
                                <span>{formatMinutesToHoursStr(record.net_working_minutes)}</span>
                                <span className="text-[9px] font-semibold text-emerald-700 bg-emerald-100/80 px-1 py-0.2 rounded border border-emerald-200">Live</span>
                              </div>
                              <div className="text-[10px] text-gray-400 font-mono mt-0.5">
                                {record.total_break_minutes ? `${record.total_break_minutes}m break` : '0m break'}
                              </div>
                            </div>
                          ) : record.net_working_minutes > 0 ? (
                            <div className="flex flex-col">
                              <div className="font-mono font-bold text-gray-900 text-xs whitespace-nowrap">
                                {formatMinutesToHoursStr(record.net_working_minutes)}
                              </div>
                              <div className="text-[10px] text-gray-400 font-mono mt-0.5">
                                {record.total_break_minutes ? `${record.total_break_minutes}m break` : '0m break'}
                              </div>
                            </div>
                          ) : (
                            <span className="text-gray-400 font-mono text-xs">—</span>
                          )}
                        </div>
                      </td>

                      {/* Punctuality & Overtime */}
                      <td className="py-2.5 px-3 align-middle border-b border-gray-100">
                        {!record.first_check_in ? (
                          <span className="text-gray-400 font-mono text-xs">—</span>
                        ) : (
                          <div className="flex flex-col items-start gap-1">
                            {permissionMinutes > 0 ? (
                              <div className="flex flex-col items-start gap-1">
                                <span
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold bg-teal-50 text-teal-800 border border-teal-200/90 shadow-2xs whitespace-nowrap"
                                  title={`Approved permission: ${permissionMinutes >= 60 ? `${permissionMinutes / 60} hr` : `${permissionMinutes} mins`}`}
                                >
                                  <Clock className="w-2.5 h-2.5 text-teal-600" />
                                  {permissionMinutes >= 60 ? `${permissionMinutes / 60}h` : `${permissionMinutes}m`} Permission
                                </span>
                                {record.late_minutes === 0 ? (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 whitespace-nowrap">
                                    On Time
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 whitespace-nowrap">
                                    Late {formatDeviationDuration(record.late_minutes, { showBoth: record.late_minutes >= 60 })}
                                  </span>
                                )}
                              </div>
                            ) : record.late_minutes > 0 ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200/80 whitespace-nowrap">
                                Late {formatDeviationDuration(record.late_minutes, { showBoth: record.late_minutes >= 60 })}
                              </span>
                            ) : (record as any)?.early_arrival_minutes >= 30 ? (
                              <span
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-sky-50 text-sky-800 border border-sky-200/80 whitespace-nowrap"
                                title={`Checked in ${formatDeviationDuration((record as any).early_arrival_minutes)} early before shift start`}
                              >
                                Early In {formatDeviationDuration((record as any).early_arrival_minutes, { showBoth: (record as any).early_arrival_minutes >= 60 })}
                              </span>
                            ) : record.early_checkout_minutes > 0 ? (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold bg-orange-50 text-orange-800 border border-orange-200/80 whitespace-nowrap">
                                Early {formatDeviationDuration(record.early_checkout_minutes, { showBoth: record.early_checkout_minutes >= 60 })}
                              </span>
                            ) : (
                              <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200/70 whitespace-nowrap">
                                On Time
                              </span>
                            )}

                            {ot.hasOvertime && !permissionMinutes && (
                              <span
                                title={`Overtime: ${ot.verbose}`}
                                className="inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-extrabold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs whitespace-nowrap"
                              >
                                +{ot.formatted} OT
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      {/* Attendance Status */}
                      <td className="py-2.5 pl-2 pr-4 align-middle text-right border-b border-gray-100">
                        {isWorking ? (
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-600 animate-pulse" />
                            Working
                          </span>
                        ) : record.status === 'Holiday' || (record.status as any) === 'HOLIDAY' || (isHolidayDate && !record.first_check_in) ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black bg-purple-100 text-purple-900 border border-purple-300 shadow-2xs whitespace-nowrap" title={`${currentHoliday?.name || 'Statutory Holiday'} (${currentHoliday?.category || 'National Gazetted'})`}>
                              🎉 Holiday
                            </span>
                            {currentHoliday && (
                              <span className="text-[9px] font-bold text-purple-700 max-w-[120px] truncate" title={currentHoliday.name}>
                                {currentHoliday.name}
                              </span>
                            )}
                          </div>
                        ) : record.status === 'Present' || record.status === 'Checked Out' ? (
                          <div className="flex flex-col items-center gap-0.5">
                            <span className={cn(
                              "inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold whitespace-nowrap",
                              isHolidayDate
                                ? "bg-emerald-100 text-emerald-900 border border-emerald-300 font-bold"
                                : "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            )}>
                              {isHolidayDate ? 'Present (Holiday Work)' : 'Present'}
                            </span>
                            {isHolidayDate && (
                              <span className="text-[9px] font-black text-amber-800 bg-amber-50 px-1.5 py-0.2 rounded border border-amber-200">
                                2.0x Holiday OT
                              </span>
                            )}
                          </div>
                        ) : record.status === 'Late' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-amber-50 text-amber-800 border border-amber-200 whitespace-nowrap">
                            Late
                          </span>
                        ) : record.status === 'Early Checkout' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10.5px] font-bold bg-orange-50 text-orange-800 border border-orange-200 whitespace-nowrap">
                            Early Checkout
                          </span>
                        ) : record.status === 'Half Day' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300 shadow-2xs whitespace-nowrap">
                            Half Day
                          </span>
                        ) : isMissingPunch || record.status === 'Missing Punch' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300 shadow-2xs whitespace-nowrap">
                            Missing Punch
                          </span>
                        ) : record.status === 'On Leave' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200 whitespace-nowrap">
                            On Leave
                          </span>
                        ) : record.status === 'Not Checked In' ? (
                          <span className="inline-block px-2 py-0.5 rounded-full text-[9.5px] font-bold bg-slate-100 text-slate-700 border border-slate-300 whitespace-nowrap">
                            Not Checked In
                          </span>
                        ) : record.status === 'Weekly Off' ? (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-medium bg-slate-100 text-slate-600 border border-slate-200 whitespace-nowrap">
                            Weekly Off
                          </span>
                        ) : (
                          <span className="inline-block px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 whitespace-nowrap">
                            {record.status || 'Absent'}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Mobile & Tablet Responsive Card View (< lg, zero horizontal scroll) */}
        <div className="lg:hidden divide-y divide-gray-100">
          {filteredData.length === 0 ? (
            <div className="text-center py-12 px-4 text-xs text-gray-400">
              No attendance records match your filters for {selectedDate}.
            </div>
          ) : (
            filteredData.map(({ emp, record, shift, isWorking: rowIsWorking, isMissingPunch: rowIsMissingPunch }) => {
              const empName = formatEmployeeName(emp);
              const empCode = emp.employee_code || `WF-${emp.id}`;
              const dept = formatTitleCase(emp.department_name || emp.department || 'General');
              const checkInTime = record.first_check_in
                ? attendanceTimeService.formatAttendanceTime(record.first_check_in, 'Asia/Kolkata', true)
                : '—';
              const checkOutTime = record.last_check_out
                ? attendanceTimeService.formatAttendanceTime(record.last_check_out, 'Asia/Kolkata', true)
                : null;
              const isWorking = rowIsWorking ?? (record.first_check_in && !record.last_check_out && record.status !== 'Missing Punch');
              const isMissingPunch = rowIsMissingPunch || record.status === 'Missing Punch';
              const ot = computeEmployeeOvertime(record, shift);

              return (
                <div key={`card-${emp.id}`} className="p-3.5 space-y-2.5 hover:bg-emerald-50/20">
                  <div className="flex items-start justify-between gap-2">
                    <div
                      onClick={() => onOpenEmployeeProfile?.(emp.id, selectedDate)}
                      className="min-w-0 cursor-pointer"
                    >
                      <div className="font-bold text-gray-900 text-xs truncate">{empName}</div>
                      <div className="text-[10.5px] text-gray-500 font-mono truncate flex items-center gap-1.5 flex-wrap">
                        <span>{empCode} &bull; {dept} &bull; {shift.shift_code}</span>
                        {bioPinByEmpId[emp.id] ? (
                          <span className="inline-flex items-center px-1.5 py-0 rounded bg-emerald-50 text-emerald-700 border border-emerald-200 font-mono text-[9.5px] font-semibold">
                            PIN: {bioPinByEmpId[emp.id]}
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-1.5 py-0 rounded bg-amber-50 text-amber-700 border border-amber-200 font-mono text-[9.5px] font-medium">
                            No Bio PIN
                          </span>
                        )}
                      </div>
                    </div>
                    <span className={cn(
                      "px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 border",
                      isWorking
                        ? "bg-emerald-100 text-emerald-800 border-emerald-300"
                        : isMissingPunch
                        ? "bg-rose-100 text-rose-800 border-rose-300"
                        : record.status === 'Half Day' || record.status === 'Late'
                        ? "bg-amber-50 text-amber-800 border-amber-200"
                        : "bg-slate-100 text-slate-700 border-slate-200"
                    )}>
                      {isWorking ? 'Working' : record.status || 'Absent'}
                    </span>
                  </div>
                  <div className="grid grid-cols-3 gap-2 text-[11px] bg-slate-50 rounded-xl p-2.5 border border-slate-100">
                    <div>
                      <div className="text-[9.5px] font-bold text-gray-400 uppercase">In</div>
                      <div className="font-mono font-bold text-gray-900">{checkInTime}</div>
                    </div>
                    <div>
                      <div className="text-[9.5px] font-bold text-gray-400 uppercase">Out</div>
                      <div className="font-mono font-bold text-gray-900">
                        {checkOutTime || (isWorking ? 'In Shift' : isMissingPunch ? 'Missing' : '—')}
                      </div>
                    </div>
                    <div>
                      <div className="text-[9.5px] font-bold text-gray-400 uppercase">Work / OT</div>
                      <div className="font-mono font-bold text-emerald-800">
                        {record.net_working_minutes > 0 ? formatMinutesToHoursStr(record.net_working_minutes) : '—'}
                        {ot.hasOvertime ? ` (+${ot.formatted})` : ''}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* 4. SEND ATTENDANCE & PUNCH REPORT MODAL */}
      {isSendReportOpen && (
        <SendAttendanceReportModal
          isOpen={isSendReportOpen}
          onClose={() => setIsSendReportOpen(false)}
          filteredRows={filteredData}
          allRows={allResolvedRows}
          selectedIds={selectedIds}
          reportDate={selectedDate}
          companyName={activeLegalEntity?.legal_name || organization?.name || api.getActiveCompany()?.legal_name || 'Electra EV'}
          organizationId={organization?.id || api.getActiveCompany()?.organization_id || 'c5ab6b03-adde-47cc-a033-064f4c39b21e'}
          punches={allPunchesForModal}
        />
      )}

      {/* 5. UNIVERSAL BIOMETRIC .DAT OFFLINE BACKUP IMPORT MODAL */}
      {isDatImportOpen && (
        <DatOfflineImportModal
          isOpen={isDatImportOpen}
          onClose={() => setIsDatImportOpen(false)}
          organizationId={organization?.id || api.getActiveCompany()?.organization_id || ''}
          employees={employees}
          defaultShiftId={shifts?.[0]?.id}
          onImportSuccess={() => {
            setRosterSyncVersion((v) => v + 1);
            hrEventBus.emit('attendance.updated', { date: selectedDate });
            showToast('Offline .DAT attendance punches synced successfully.', 'success');
          }}
        />
      )}
    </div>
  );
};
