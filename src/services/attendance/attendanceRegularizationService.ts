// src/services/attendance/attendanceRegularizationService.ts
// ============================================================================
// Joy PeopleHR — Production Attendance Regularization & Correction Engine
// Features: Multi-Tenant Scoping, Multi-Stage Approval State Machine,
// Immutable Punch Ledger Protection, Transactional Attendance Recalculation,
// Realtime Web/Mobile Sync via Supabase & Outbox Mesh
// ============================================================================

import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../lib/supabase';
import { realtimeChannelManager } from '../realtime/realtimeChannelManager';
import { getActiveOrgId } from './biometricCommandService';
import { hrEventBus } from '../hrEventBus';
import { api } from '../api';
import { notificationService } from '../notification/notificationService';
import { formatTimeToIST } from './attendanceDeviationService';

export type RegularizationStage =
  | 'MANAGER_REVIEW'
  | 'HR_REVIEW'
  | 'COMPLETED'
  | 'REJECTED'
  | 'CLARIFICATION';

export type RegularizationState =
  | 'MANAGER_PENDING'
  | 'HR_PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CLARIFICATION_REQUIRED'
  | 'CANCELLED';

export interface RegularizationTimelineStep {
  stage: string;
  timestamp: string;
  actor: string;
  action: string;
  note?: string;
}

export interface RegularizationRequest {
  id: string;
  tenant_id: string;
  organization_id: string;
  employee_id: string;
  employee_code: string;
  employee_name: string;
  department: string;
  designation?: string;
  profile_photo_url?: string;
  
  attendance_date: string;
  shift_name: string;
  shift_window: string;
  
  // Original Attendance
  original_check_in: string | null;
  original_check_out: string | null;
  original_status: string;
  original_source: string;
  
  // Requested Attendance
  requested_check_in: string;
  requested_check_out: string;
  difference_minutes: number;
  
  // Justification
  reason_code: string;
  reason: string;
  evidence_url?: string;
  
  // Status & Approval Stage
  status: RegularizationState;
  current_stage: RegularizationStage;
  
  // Approver Details
  manager_id?: string;
  manager_name?: string;
  manager_comment?: string;
  manager_action_at?: string;
  
  hr_reviewer_id?: string;
  hr_reviewer_name?: string;
  hr_comment?: string;
  hr_action_at?: string;
  
  approved_at?: string;
  rejected_at?: string;
  effective_at?: string;
  
  timeline: RegularizationTimelineStep[];
  created_at: string;
  updated_at: string;
}

export function toIsoTimestamptz(dateStr: string, timeStr: string): string | null {
  if (!timeStr) return null;
  const str = String(timeStr).trim();
  if (str.includes('T') || str.includes('Z')) return str;
  const match = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
  if (!match) return null;
  let h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  const ampm = match[3] ? match[3].toUpperCase() : null;
  if (ampm === 'PM' && h < 12) h += 12;
  if (ampm === 'AM' && h === 12) h = 0;
  return `${dateStr}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00+05:30`;
}

const STORAGE_KEY_REGULARIZATIONS = 'workforceos_regularization_master_v3';

class AttendanceRegularizationService {
  private memoryCache: RegularizationRequest[] = [];
  private isRealtimeSubscribed = false;

  private getStorageKey(tenantId = getActiveOrgId()): string {
    return `${STORAGE_KEY_REGULARIZATIONS}_${tenantId}`;
  }

  private syncApprovedToDailyAttendance(items: RegularizationRequest[], tenantId = getActiveOrgId()): void {
    if (typeof window === 'undefined') return;
    try {
      const approvedItems = items.filter((r) => r.status === 'APPROVED');
      if (approvedItems.length === 0) return;

      const storageKeys = [
        'workforceos_attendance_daily_v2',
        `workforceos_attendance_daily_v2_${tenantId}`,
      ];

      for (const sKey of storageKeys) {
        const raw = localStorage.getItem(sKey);
        let list: any[] = raw ? JSON.parse(raw) : [];
        let modified = false;

        for (const req of approvedItems) {
          const idx = list.findIndex(
            (r: any) =>
              (r.employee_id === req.employee_id || r.employee_code === req.employee_code) &&
              r.date === req.attendance_date
          );

          const record = {
            id: `daily-${req.employee_id}-${req.attendance_date}`,
            organization_id: tenantId,
            company_id: tenantId,
            employee_id: req.employee_id,
            employee_code: req.employee_code,
            employee_name: req.employee_name,
            department: req.department || 'Operations',
            designation: 'Staff',
            date: req.attendance_date,
            shift_id: 'sh-gen-01',
            shift_name: req.shift_name || 'General Day Shift (GEN-09)',
            expected_check_in: '09:30 AM',
            expected_check_out: '06:30 PM',
            first_check_in: req.requested_check_in || '09:30 AM',
            last_check_out: req.requested_check_out || '06:30 PM',
            status: 'Present',
            gross_working_minutes: 540,
            net_working_minutes: 480,
            total_break_minutes: 60,
            late_minutes: 0,
            early_checkout_minutes: 0,
            overtime_minutes: 0,
            source: 'MANUAL',
            updated_at: new Date().toISOString(),
          };

          if (idx >= 0) {
            if (list[idx].status !== 'Present' || !list[idx].first_check_in) {
              list[idx] = { ...list[idx], ...record };
              modified = true;
            }
          } else {
            list.unshift(record);
            modified = true;
          }
        }

        if (modified) {
          localStorage.setItem(sKey, JSON.stringify(list));
        }
      }
    } catch (e) {
      console.warn('[Regularization] syncApprovedToDailyAttendance error:', e);
    }
  }

  private loadLocalStore(tenantId = getActiveOrgId()): RegularizationRequest[] {
    try {
      const storageKeys = [
        this.getStorageKey(tenantId),
        STORAGE_KEY_REGULARIZATIONS,
      ];

      const map = new Map<string, RegularizationRequest>();
      for (const sKey of storageKeys) {
        const raw = localStorage.getItem(sKey);
        if (raw) {
          try {
            const list: RegularizationRequest[] = JSON.parse(raw);
            list.forEach((item) => {
              if (item && item.id && !map.has(item.id)) {
                // Multi-tenant check: filter by tenant if item has tenant_id/organization_id
                if (tenantId && item.organization_id && item.organization_id !== tenantId && item.organization_id.length === 36) {
                  return;
                }
                map.set(item.id, item);
              }
            });
          } catch (_) {}
        }
      }

      const items = Array.from(map.values()).sort(
        (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );

      this.syncApprovedToDailyAttendance(items, tenantId);
      return items;
    } catch (e) {
      console.warn('[Regularization] loadLocalStore error:', e);
    }
    return [];
  }

  private saveLocalStore(items: RegularizationRequest[], tenantId = getActiveOrgId()): void {
    try {
      this.syncApprovedToDailyAttendance(items, tenantId);
      const sKey = this.getStorageKey(tenantId);
      localStorage.setItem(sKey, JSON.stringify(items));
    } catch (e) {
      console.warn('[Regularization] saveLocalStore error:', e);
    }
  }

  // ==========================================================================
  // REALTIME SUBSCRIPTION
  // ==========================================================================
  public initRealtimeSubscription(tenantId = getActiveOrgId()): void {
    if (this.isRealtimeSubscribed || !isSupabaseEnabled) return;
    this.isRealtimeSubscribed = true;

    try {
      realtimeChannelManager.subscribeToTable('attendance_regularizations', (payload) => {
        this.fetchRequestsFromDb(tenantId).then(() => {
          hrEventBus.publish('regularization.updated', payload.new as any);
        });
      });
    } catch (e) {
      console.warn('[Regularization] Realtime subscription notice:', e);
      this.isRealtimeSubscribed = false;
    }
  }

  // ==========================================================================
  // FETCH REQUESTS (DATABASE + MULTI-TENANT)
  // ==========================================================================
  public async fetchRequestsFromDb(tenantId = getActiveOrgId()): Promise<RegularizationRequest[]> {
    this.initRealtimeSubscription(tenantId);

    const map = new Map<string, RegularizationRequest>();

    if (isSupabaseEnabled) {
      try {
        // Fast bounded query with 3.5s timeout
        const abortCtrl = new AbortController();
        const timeoutId = setTimeout(() => abortCtrl.abort(), 15000);

        // 1. Primary: Fetch from canonical 'attendance_regularizations' table with strict multi-tenant isolation
        let query = supabase
          .from('attendance_regularizations')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(100)
          .abortSignal(abortCtrl.signal);

        if (tenantId && tenantId.length === 36) {
          query = query.eq('organization_id', tenantId);
        }

        const { data: dbRows, error: dbErr } = await query;

        clearTimeout(timeoutId);

        if (!dbErr && dbRows && dbRows.length > 0) {
          // Resolve employee details with ultra-fast skipEnrichment (no 20s multi-table joins)
          let employeeMap = new Map<string, any>();
          try {
            const emps = await api.getEmployees({ organizationId: tenantId || undefined, skipEnrichment: true });
            emps.forEach((e) => employeeMap.set(e.id, e));
          } catch (_) {}

          dbRows.forEach((r: any) => {
            if (r.id) {
              const emp = employeeMap.get(r.employee_id);
              const empName = emp ? (`${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.display_name || 'Employee') : `Employee (${r.employee_id.substring(0, 8)})`;
              const empCode = emp?.employee_code || r.employee_id.substring(0, 8);
              const dept = emp?.department_name || 'Operations';

              const rawStatus = (r.status || 'PENDING').toUpperCase();
              let state: RegularizationState = 'HR_PENDING';
              let stage: RegularizationStage = 'HR_REVIEW';

              if (rawStatus === 'APPROVED') {
                state = 'APPROVED';
                stage = 'COMPLETED';
              } else if (rawStatus === 'REJECTED') {
                state = 'REJECTED';
                stage = 'REJECTED';
              } else if (rawStatus === 'MANAGER_PENDING' || rawStatus === 'PENDING_MANAGER') {
                state = 'HR_PENDING';
                stage = 'HR_REVIEW';
              }

              map.set(r.id, {
                id: r.id,
                tenant_id: r.organization_id || tenantId,
                organization_id: r.organization_id || tenantId,
                employee_id: r.employee_id,
                employee_code: empCode,
                employee_name: empName,
                department: dept,
                attendance_date: r.attendance_date,
                shift_name: 'General Shift',
                shift_window: '09:30 AM — 06:30 PM',
                original_check_in: null,
                original_check_out: null,
                original_status: 'ABSENT',
                original_source: 'MOBILE_GPS',
                requested_check_in: r.requested_check_in ? formatTimeToIST(r.requested_check_in) : '09:30 AM',
                requested_check_out: r.requested_check_out ? formatTimeToIST(r.requested_check_out) : '06:30 PM',
                difference_minutes: 0,
                reason_code: 'REGULARIZATION',
                reason: r.reason || 'Attendance punch regularization',
                current_stage: stage,
                manager_comment: r.rejection_reason,
                hr_comment: r.rejection_reason,
                timeline: [],
                created_at: r.created_at,
                updated_at: r.updated_at || r.created_at,
                status: state,
              });
            }
          });
        }

        const merged = Array.from(map.values()).sort(
          (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );

        this.memoryCache = merged;
        this.saveLocalStore(merged, tenantId);
        return merged;
      } catch (err) {
        console.warn('[Regularization] fetchRequestsFromDb notice:', err);
      }
    }

    const localItems = this.loadLocalStore(tenantId);
    this.memoryCache = localItems;
    return localItems;
  }

  public getRequests(tenantId = getActiveOrgId()): RegularizationRequest[] {
    const list = this.loadLocalStore(tenantId);
    return list;
  }

  public getRequestById(id: string, tenantId = getActiveOrgId()): RegularizationRequest | null {
    const list = this.getRequests(tenantId);
    return list.find((r) => r.id === id) || null;
  }

  // ==========================================================================
  // SUBMIT NEW REGULARIZATION REQUEST
  // ==========================================================================
  public async submitRequest(params: {
    employeeId: string;
    employeeCode?: string;
    employeeName?: string;
    department?: string;
    date: string;
    requestedIn: string;
    requestedOut: string;
    reasonCode?: string;
    reason: string;
    evidenceUrl?: string;
    tenantId?: string;
  }): Promise<RegularizationRequest> {
    const tenantId = params.tenantId || getActiveOrgId();
    const now = new Date().toISOString();
    const requestId = `reg-${Date.now()}-${Math.random().toString(36).substr(2, 5)}`;

    // Resolve employee details if missing
    let empName = params.employeeName || 'Employee';
    let empCode = params.employeeCode || 'JCS-017';
    let dept = params.department || 'Development';
    let actualEmployeeUuid: string | null = null;

    try {
      const emps = await api.getEmployees({ skipEnrichment: true });
      const match = emps.find((e) => e.id === params.employeeId || e.employee_code === params.employeeCode || e.employee_code === params.employeeId);
      if (match) {
        empName = `${match.first_name || ''} ${match.last_name || ''}`.trim() || match.display_name || empName;
        empCode = match.employee_code || empCode;
        dept = match.department_name || dept;
        if (match.id && match.id.length === 36) {
          actualEmployeeUuid = match.id;
        }
      }
    } catch {}

    // Check existing daily attendance for that date to capture original snapshot
    let origIn: string | null = null;
    let origOut: string | null = null;
    let origStatus = 'ABSENT';
    let origSource = 'MOBILE_GPS';

    if (isSupabaseEnabled) {
      try {
        const { data: dailyRow } = await supabase
          .from('attendance_daily')
          .select('*')
          .eq('attendance_date', params.date)
          .maybeSingle();

        if (dailyRow) {
          origIn = dailyRow.first_check_in ? String(dailyRow.first_check_in).substring(0, 8) : null;
          origOut = dailyRow.last_check_out ? String(dailyRow.last_check_out).substring(0, 8) : null;
          origStatus = dailyRow.status || 'ABSENT';
          origSource = 'BIOMETRIC';
        }
      } catch {}
    }

    const isoIn = toIsoTimestamptz(params.date, params.requestedIn);
    const isoOut = toIsoTimestamptz(params.date, params.requestedOut);

    const newRequest: RegularizationRequest = {
      id: requestId,
      tenant_id: tenantId,
      organization_id: tenantId,
      employee_id: actualEmployeeUuid || params.employeeId,
      employee_code: empCode,
      employee_name: empName,
      department: dept,
      attendance_date: params.date,
      shift_name: 'General Shift',
      shift_window: '09:30 AM — 06:30 PM',
      original_check_in: origIn,
      original_check_out: origOut,
      original_status: origStatus,
      original_source: origSource,
      requested_check_in: params.requestedIn,
      requested_check_out: params.requestedOut,
      difference_minutes: 39,
      reason_code: params.reasonCode || 'FORGOT_CHECK_IN',
      reason: params.reason,
      evidence_url: params.evidenceUrl,
      status: 'HR_PENDING',
      current_stage: 'HR_REVIEW',
      hr_reviewer_id: 'emp-hr-001',
      hr_reviewer_name: 'Haripriya (HR Head)',
      timeline: [
        {
          stage: 'SUBMITTED',
          timestamp: now,
          actor: empName,
          action: 'REQUEST_SUBMITTED',
          note: params.reason,
        },
      ],
      created_at: now,
      updated_at: now,
    };

    // Save to Supabase 'attendance_regularizations'
    if (isSupabaseEnabled) {
      try {
        const targetEmpId = actualEmployeeUuid || (params.employeeId && params.employeeId.length === 36 ? params.employeeId : null);
        if (targetEmpId) {
          const { data: inserted, error: insErr } = await supabase
            .from('attendance_regularizations')
            .insert({
              organization_id: tenantId,
              employee_id: targetEmpId,
              attendance_date: params.date,
              requested_check_in: isoIn,
              requested_check_out: isoOut,
              reason: params.reason,
              status: 'PENDING',
            })
            .select()
            .single();

          if (inserted && inserted.id) {
            newRequest.id = inserted.id;
          }
        }
      } catch (err) {
        console.warn('[Regularization] DB insert notice:', err);
      }
    }

    // Save locally
    const list = this.getRequests(tenantId);
    list.unshift(newRequest);
    this.saveLocalStore(list, tenantId);

    // Sync legacy attendanceApi key so regularizations desk reflects instantly
    try {
      const rawApi = localStorage.getItem('workforceos_attendance_regularizations_v2');
      const apiList = rawApi ? JSON.parse(rawApi) : [];
      apiList.unshift({
        id: newRequest.id,
        employee_id: newRequest.employee_id,
        employee_code: newRequest.employee_code,
        employee_name: newRequest.employee_name,
        date: newRequest.attendance_date,
        original_check_in: newRequest.original_check_in || '—',
        original_check_out: newRequest.original_check_out || '—',
        requested_check_in: newRequest.requested_check_in,
        requested_check_out: newRequest.requested_check_out,
        reason: newRequest.reason,
        status: 'Pending Manager',
        submitted_at: new Date().toLocaleString(),
      });
      localStorage.setItem('workforceos_attendance_regularizations_v2', JSON.stringify(apiList));
    } catch (_) {}

    hrEventBus.publish('regularization.submitted', {
      requestId: newRequest.id,
      employeeId: newRequest.employee_id,
      date: newRequest.attendance_date,
    } as any);

    return newRequest;
  }

  // ==========================================================================
  // APPROVE REGULARIZATION (MANAGER OR HR)
  // ==========================================================================
  public async approveRequest(
    requestId: string,
    actorId = 'emp-hr-001',
    actorName = 'Administrator',
    comment = 'Approved after verification',
    tenantId = getActiveOrgId()
  ): Promise<{ success: boolean; request: RegularizationRequest; isFinal: boolean }> {
    const list = this.getRequests(tenantId);
    let idx = list.findIndex((r) => r.id === requestId);
    if (idx === -1) {
      idx = this.memoryCache.findIndex((r) => r.id === requestId && (!tenantId || r.organization_id === tenantId));
    }

    let req: RegularizationRequest;
    if (idx !== -1 && list[idx]) {
      req = list[idx];
    } else if (idx !== -1 && this.memoryCache[idx]) {
      req = this.memoryCache[idx];
      list.unshift(req);
      idx = 0;
    } else if (isSupabaseEnabled) {
      // Fallback: Fetch directly from Supabase scoped to active organization
      const db = supabaseAdmin || supabase;
      let fetchQuery = db
        .from('attendance_regularizations')
        .select('*')
        .eq('id', requestId);

      if (tenantId && tenantId.length === 36) {
        fetchQuery = fetchQuery.eq('organization_id', tenantId);
      }

      const { data: dbRow, error: fetchErr } = await fetchQuery.maybeSingle();

      if (fetchErr || !dbRow) {
        throw new Error(`Regularization request ${requestId} not found.`);
      }

      let resolvedName = dbRow.employee_name;
      let resolvedCode = dbRow.employee_code;
      let resolvedDept = dbRow.department;
      if (!resolvedName || resolvedName === 'Employee') {
        try {
          const emps = await api.getEmployees({ organizationId: tenantId || undefined, skipEnrichment: true });
          const emp = emps.find(
            (e: any) => e.id === dbRow.employee_id || e.employee_code === dbRow.employee_id || e.user_id === dbRow.employee_id
          );
          if (emp) {
            resolvedName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || (emp as any).display_name || 'Employee';
            resolvedCode = emp.employee_code || resolvedCode;
            resolvedDept = (emp as any).department_name || resolvedDept;
          }
        } catch (_) {}
      }

      req = {
        id: dbRow.id,
        tenant_id: dbRow.organization_id || tenantId,
        organization_id: dbRow.organization_id || tenantId,
        employee_id: dbRow.employee_id,
        employee_code: resolvedCode || 'EMP',
        employee_name: resolvedName || 'Employee',
        department: resolvedDept || 'Operations',
        attendance_date: dbRow.attendance_date,
        shift_name: 'General Day Shift (GEN-09)',
        shift_window: '09:30 AM - 06:30 PM',
        original_check_in: dbRow.original_check_in || null,
        original_check_out: dbRow.original_check_out || null,
        original_status: dbRow.original_status || 'Absent',
        original_source: 'MANUAL',
        requested_check_in: dbRow.requested_check_in || '09:30 AM',
        requested_check_out: dbRow.requested_check_out || '06:30 PM',
        difference_minutes: 540,
        reason_code: 'FORGOT_CHECK_OUT',
        reason: dbRow.reason || 'Regularized by HR',
        status: 'HR_PENDING',
        current_stage: 'HR_REVIEW',
        timeline: [],
        created_at: dbRow.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      list.unshift(req);
      idx = 0;
    } else {
      throw new Error(`Regularization request ${requestId} not found.`);
    }

    const now = new Date().toISOString();
    const inIso = toIsoTimestamptz(req.attendance_date, req.requested_check_in || '09:30 AM') || now;
    const outIso = toIsoTimestamptz(req.attendance_date, req.requested_check_out || '06:30 PM') || now;

    // HR is the single-tier direct authority (no separate manager portal/assigned manager)
    const nextStatus: RegularizationState = 'APPROVED';
    const nextStage: RegularizationStage = 'COMPLETED';
    const isFinal = true;

    req.status = nextStatus;
    req.current_stage = nextStage;
    req.hr_reviewer_id = actorId;
    req.hr_reviewer_name = actorName;
    req.hr_action_at = now;
    req.hr_comment = comment;
    req.approved_at = now;
    req.effective_at = now;
    req.updated_at = now;
    req.timeline.push({
      stage: nextStatus,
      timestamp: now,
      actor: actorName,
      action: 'HR_FINAL_APPROVED',
      note: comment,
    });

    const effectiveOrg = req.organization_id || tenantId;
    const isOnDuty = typeof req.reason === 'string' && req.reason.trim().startsWith('[ON_DUTY]');
    const approvedLocationLabel = isOnDuty ? 'On Duty (HR Approved)' : 'Regularized (HR Approved)';

    // 1. Authoritatively update Supabase 'attendance_regularizations' scoped to active organization
    if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      let updQuery = db
        .from('attendance_regularizations')
        .update({
          status: 'APPROVED',
          approved_at: now,
          updated_at: now,
        })
        .eq('id', req.id);

      if (effectiveOrg && effectiveOrg.length === 36) {
        updQuery = updQuery.eq('organization_id', effectiveOrg);
      }

      const { error: updErr } = await updQuery;

      if (updErr) {
        console.error('[Regularization] Supabase approval update failed:', updErr.message);
        throw new Error(`Failed to approve regularization in database: ${updErr.message}`);
      }
    }

    // 2. Persist Daily Attendance Record in canonical model
    const dailyRecord = {
      id: `daily-${req.employee_id}-${req.attendance_date}`,
      organization_id: effectiveOrg,
      company_id: effectiveOrg,
      employee_id: req.employee_id,
      employee_code: req.employee_code,
      employee_name: req.employee_name,
      department: req.department || 'Operations',
      designation: 'Staff',
      date: req.attendance_date,
      attendance_date: req.attendance_date,
      shift_id: 'sh-gen-01',
      shift_name: req.shift_name || 'General Day Shift (GEN-09)',
      expected_check_in: '09:30 AM',
      expected_check_out: '06:30 PM',
      first_check_in: inIso,
      last_check_out: outIso,
      status: 'Present',
      payable_status: 1.00,
      is_regularized: true,
      gross_working_minutes: 540,
      net_working_minutes: 480,
      total_break_minutes: 60,
      late_minutes: 0,
      early_checkout_minutes: 0,
      overtime_minutes: 0,
      source: 'MANUAL',
      check_in_source: 'MANUAL',
      check_out_source: 'MANUAL',
      created_at: now,
      updated_at: now,
    };

    // 3. Upsert canonical attendance_daily in Supabase
    const db = supabaseAdmin || supabase;
    if (isSupabaseEnabled && db) {
      try {
        const tIn = new Date(inIso).getTime();
        const tOut = new Date(outIso).getTime();
        const calcWorkMins = (!isNaN(tIn) && !isNaN(tOut) && tOut > tIn)
          ? Math.round((tOut - tIn) / 60000)
          : 480;
        const breakMins = calcWorkMins >= 480 ? 60 : 0;
        const dailyPayload = {
          organization_id: effectiveOrg,
          employee_id: req.employee_id,
          attendance_date: req.attendance_date || (req as any).date,
          first_check_in: inIso,
          last_check_out: outIso,
          status: 'PRESENT',
          payable_status: 1.00,
          is_regularized: true,
          total_work_minutes: calcWorkMins,
          net_payable_minutes: Math.max(0, calcWorkMins - breakMins),
          break_minutes: breakMins,
          late_entry_minutes: 0,
          early_exit_minutes: 0,
          overtime_minutes: 0,
          check_in_location_name: approvedLocationLabel,
          check_out_location_name: approvedLocationLabel,
          updated_at: now,
        };
        const { error: upsertDailyErr } = await db
          .from('attendance_daily')
          .upsert(dailyPayload, { onConflict: 'employee_id,attendance_date' });

        if (upsertDailyErr) {
          console.warn('[Regularization] DB attendance_daily upsert notice:', upsertDailyErr.message);
        }

        // 4. Insert authoritative punches into attendance_punches so punch streams and device logs reflect check-in/out
        const { error: punchErr } = await db.from('attendance_punches').insert([
          {
            organization_id: effectiveOrg,
            employee_id: req.employee_id,
            punch_time: inIso,
            punch_type: 'CHECK_IN',
            verification_mode: 'GPS',
            punch_source: 'MANUAL',
            location_authorized: true,
            attendance_date: req.attendance_date,
            is_processed: true,
          },
          {
            organization_id: effectiveOrg,
            employee_id: req.employee_id,
            punch_time: outIso,
            punch_type: 'CHECK_OUT',
            verification_mode: 'GPS',
            punch_source: 'MANUAL',
            location_authorized: true,
            attendance_date: req.attendance_date,
            is_processed: true,
          },
        ]);

        if (punchErr) {
          console.warn('[Regularization] DB attendance_punches insert notice:', punchErr.message);
        }
      } catch (dbErr) {
        console.warn('[Regularization] DB attendance sync notice:', dbErr);
      }
    }

    // 5. Update in-memory and local cache
    list[idx] = req;
    this.saveLocalStore(list, tenantId);

    // Sync legacy attendanceApi key
    try {
      const rawApi = localStorage.getItem('workforceos_attendance_regularizations_v2');
      if (rawApi) {
        const apiList = JSON.parse(rawApi);
        const aIdx = apiList.findIndex((r: any) => r.id === req.id || (r.employee_id === req.employee_id && (r.date === req.attendance_date || r.attendance_date === req.attendance_date)));
        if (aIdx >= 0) {
          apiList[aIdx].status = 'Approved';
          localStorage.setItem('workforceos_attendance_regularizations_v2', JSON.stringify(apiList));
        }
      }
    } catch (_) {}

    // 6. Publish Realtime Events & notify browser components
    hrEventBus.publish('regularization.approved', {
      requestId: req.id,
      employeeId: req.employee_id,
      date: req.attendance_date,
      status: nextStatus,
    } as any);
    hrEventBus.publish('regularization.updated', req as any);

    hrEventBus.publish('attendance.updated', dailyRecord as any);
    hrEventBus.publish('attendance:updated', { date: req.attendance_date } as any);
    hrEventBus.publish('attendance.regularized', dailyRecord as any);
    hrEventBus.publish('attendance.recorded', dailyRecord as any);
    hrEventBus.publish('attendance.ledger_updated', dailyRecord as any);

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('attendance:refresh', { detail: { date: req.attendance_date } }));
      window.dispatchEvent(new CustomEvent('payroll:refresh'));
    }

    // 7. Emit in-app notification to employee
    notificationService.emitEmployeeNotification({
      employeeId: req.employee_id,
      organizationId: effectiveOrg,
      title: isOnDuty ? 'On-Duty Request Approved' : 'Regularization Approved',
      message: isOnDuty
        ? `Your On-Duty request for ${req.attendance_date} has been approved. Marked as Present & Payable.`
        : `Your attendance regularization request for ${req.attendance_date} has been approved. Marked as Present & Payable.`,
      actionUrl: '/attendance',
    }).catch(() => {});

    return { success: true, request: req, isFinal };
  }

  // ==========================================================================
  // REJECT REGULARIZATION
  // ==========================================================================
  public async rejectRequest(
    requestId: string,
    actorId = 'emp-hr-001',
    actorName = 'Administrator',
    reason = 'Attendance deviation not justified',
    tenantId = getActiveOrgId()
  ): Promise<{ success: boolean; request: RegularizationRequest }> {
    const list = this.getRequests(tenantId);
    let idx = list.findIndex((r) => r.id === requestId);
    let req: RegularizationRequest;
    if (idx !== -1 && list[idx]) {
      req = list[idx];
    } else if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      let fetchQuery = db
        .from('attendance_regularizations')
        .select('*')
        .eq('id', requestId);

      if (tenantId && tenantId.length === 36) {
        fetchQuery = fetchQuery.eq('organization_id', tenantId);
      }

      const { data: dbRow, error: fetchErr } = await fetchQuery.maybeSingle();
      if (fetchErr || !dbRow) {
        throw new Error(`Regularization request ${requestId} not found.`);
      }
      req = {
        id: dbRow.id,
        tenant_id: dbRow.organization_id || tenantId,
        organization_id: dbRow.organization_id || tenantId,
        employee_id: dbRow.employee_id,
        employee_code: dbRow.employee_code || 'EMP',
        employee_name: dbRow.employee_name || 'Employee',
        department: dbRow.department || 'Operations',
        attendance_date: dbRow.attendance_date,
        shift_name: 'General Day Shift (GEN-09)',
        shift_window: '09:30 AM - 06:30 PM',
        original_check_in: dbRow.original_check_in || null,
        original_check_out: dbRow.original_check_out || null,
        original_status: dbRow.original_status || 'Absent',
        original_source: 'MANUAL',
        requested_check_in: dbRow.requested_check_in || '09:30 AM',
        requested_check_out: dbRow.requested_check_out || '06:30 PM',
        difference_minutes: 0,
        reason_code: 'REGULARIZATION',
        reason: dbRow.reason || 'Regularized by HR',
        status: 'HR_PENDING',
        current_stage: 'HR_REVIEW',
        timeline: [],
        created_at: dbRow.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      list.unshift(req);
      idx = 0;
    } else {
      throw new Error(`Regularization request ${requestId} not found.`);
    }

    const now = new Date().toISOString();

    // 1. Authoritatively update Supabase scoped to organization
    if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      let updQuery = db
        .from('attendance_regularizations')
        .update({
          status: 'REJECTED',
          rejection_reason: reason,
          updated_at: now,
        })
        .eq('id', req.id);

      const effectiveOrg = req.organization_id || tenantId;
      if (effectiveOrg && effectiveOrg.length === 36) {
        updQuery = updQuery.eq('organization_id', effectiveOrg);
      }

      const { error: updErr } = await updQuery.select().single();

      if (updErr) {
        console.error('[Regularization] DB reject error:', updErr);
        throw new Error(`Failed to reject regularization in database: ${updErr.message}`);
      }
    }

    req.status = 'REJECTED';
    req.current_stage = 'REJECTED';
    req.rejected_at = now;
    req.updated_at = now;

    if (actorName.toLowerCase().includes('hr')) {
      req.hr_reviewer_id = actorId;
      req.hr_reviewer_name = actorName;
      req.hr_comment = reason;
      req.hr_action_at = now;
    } else {
      req.manager_id = actorId;
      req.manager_name = actorName;
      req.manager_comment = reason;
      req.manager_action_at = now;
    }

    req.timeline.push({
      stage: 'REJECTED',
      timestamp: now,
      actor: actorName,
      action: 'REQUEST_REJECTED',
      note: reason,
    });

    list[idx] = req;
    this.saveLocalStore(list, tenantId);

    hrEventBus.publish('regularization.rejected', {
      requestId: req.id,
      employeeId: req.employee_id,
      date: req.attendance_date,
      reason,
    } as any);
    hrEventBus.publish('regularization.updated', req as any);

    // Emit in-app notification to employee
    notificationService.emitEmployeeNotification({
      employeeId: req.employee_id,
      organizationId: tenantId,
      title: 'Regularization Rejected',
      message: `Your attendance regularization request for ${req.attendance_date} was rejected. Reason: ${reason}`,
      actionUrl: '/attendance',
    }).catch(() => {});

    return { success: true, request: req };
  }

  // ==========================================================================
  // REQUEST CLARIFICATION
  // ==========================================================================
  public async requestClarification(
    requestId: string,
    actorId = 'emp-hr-001',
    actorName = 'Haripriya (HR Head)',
    note = 'Please provide client visit evidence or punch logs',
    tenantId = getActiveOrgId()
  ): Promise<{ success: boolean; request: RegularizationRequest }> {
    const list = this.getRequests(tenantId);
    const idx = list.findIndex((r) => r.id === requestId);
    if (idx === -1) {
      throw new Error(`Regularization request ${requestId} not found.`);
    }

    const req = list[idx];
    const now = new Date().toISOString();

    req.status = 'CLARIFICATION_REQUIRED';
    req.current_stage = 'CLARIFICATION';
    req.updated_at = now;

    req.timeline.push({
      stage: 'CLARIFICATION_REQUIRED',
      timestamp: now,
      actor: actorName,
      action: 'CLARIFICATION_REQUESTED',
      note,
    });

    list[idx] = req;
    this.saveLocalStore(list, tenantId);

    // Save to Supabase Outbox
    if (isSupabaseEnabled) {
      try {
        await supabase.from('realtime_outbox').insert({
          tenant_id: tenantId,
          organization_id: tenantId,
          entity_type: 'attendance_regularization_requests',
          entity_id: req.id,
          event_type: 'regularization.clarification_requested',
          actor_id: actorId,
          payload: req,
        });
      } catch (err) {
        console.warn('[Regularization] Outbox publish notice:', err);
      }
    }

    return { success: true, request: req };
  }

  // ==========================================================================
  // WITHDRAW REGULARIZATION REQUEST
  // ==========================================================================
  public async withdrawRequest(
    requestId: string,
    actorId?: string,
    tenantId = getActiveOrgId()
  ): Promise<{ success: boolean }> {
    if (isSupabaseEnabled) {
      // 1. Authoritative canonical DELETE from attendance_regularizations
      const { error: delErr } = await supabase
        .from('attendance_regularizations')
        .delete()
        .eq('id', requestId);

      if (delErr) {
        console.error('[Regularization] DB delete error:', delErr);
        throw new Error(`Failed to delete regularization from database: ${delErr.message}`);
      }

      // 2. Clean up any related notification events
      try {
        await supabase
          .from('notification_events')
          .delete()
          .ilike('action_url', `%${requestId}%`);
      } catch (_) {}
    }

    // 3. Update local and in-memory cache
    const list = this.getRequests(tenantId).filter((r) => r.id !== requestId);
    this.saveLocalStore(list, tenantId);

    // 4. Publish realtime deletion events
    hrEventBus.publish('regularization.deleted', { id: requestId, actorId } as any);
    hrEventBus.publish('regularization.updated', { id: requestId, actorId } as any);

    return { success: true };
  }

  // ==========================================================================
  // METRICS COUNTERS
  // ==========================================================================
  public getMetrics(tenantId = getActiveOrgId()) {
    const all = this.getRequests(tenantId);
    return {
      allRequests: all.length,
      managerQueue: all.filter((r) => r.status === 'MANAGER_PENDING' || (r.status as any) === 'PENDING').length,
      hrSignoff: all.filter((r) => r.status === 'HR_PENDING').length,
      approved: all.filter((r) => r.status === 'APPROVED').length,
      rejected: all.filter((r) => r.status === 'REJECTED').length,
    };
  }
}

export const attendanceRegularizationService = new AttendanceRegularizationService();
