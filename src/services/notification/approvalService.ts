// src/services/notification/approvalService.ts
// ============================================================
// Joy PeopleHR — Server-Authoritative Approval Execution Engine
// ============================================================

import { supabase, supabaseAdmin, isSupabaseEnabled, ensureSupabaseSession } from '../../lib/supabase';
import { ApprovalRequestItem, ApprovalStatus, WorkForceEvent } from '../../types/notification';
import { notificationService } from './notificationService';
import { platformAuditService } from '../platform/platformAuditService';
import { leaveApi } from '../leaveApi';
import { attendanceRegularizationService } from '../attendance/attendanceRegularizationService';

const STORAGE_KEY_APPROVALS = 'workforceos_approval_requests_v2';

const isValidUUID = (id?: string | null): boolean => {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
};

export function getActiveOrgId(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    const cached = localStorage.getItem('workforce_active_org_id') || localStorage.getItem('joy_active_tenant_id');
    if (cached && isValidUUID(cached)) return cached;
  } catch (_) {}
  return null;
}

function getLocalApprovals(tenantId = getActiveOrgId()): ApprovalRequestItem[] {
  if (typeof window === 'undefined' || !tenantId || tenantId === 'platform-root') return [];
  try {
    const key = `${STORAGE_KEY_APPROVALS}_${tenantId}`;
    const raw = localStorage.getItem(key);
    if (!raw && (tenantId === '0c621892-e938-4707-9957-13534ea32c19' || tenantId === 'org-joy-01')) {
      const legacyRaw = localStorage.getItem(STORAGE_KEY_APPROVALS);
      return legacyRaw ? JSON.parse(legacyRaw) : [];
    }
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function setLocalApprovals(data: ApprovalRequestItem[], tenantId = getActiveOrgId()): void {
  if (typeof window === 'undefined' || !tenantId || tenantId === 'platform-root') return;
  try {
    const key = `${STORAGE_KEY_APPROVALS}_${tenantId}`;
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore
  }
}

function generateSafeUUID(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'uuid_' + Math.random().toString(36).substring(2, 11) + Date.now().toString(36);
}

export const approvalService = {
  /**
   * Fetch pending or historical approval requests.
   */
  async getApprovalRequests(params?: {
    status?: ApprovalStatus | 'ALL';
    approverId?: string;
    organizationId?: string;
  }): Promise<ApprovalRequestItem[]> {
    let list: ApprovalRequestItem[] = [];
    const targetOrgId = params?.organizationId || getActiveOrgId();

    // Strict multi-tenant isolation: Never fetch cross-tenant data without explicit org ID or in platform root context
    if (!targetOrgId || targetOrgId === 'platform-root') {
      return [];
    }

    if (isSupabaseEnabled) {
      try {
        await ensureSupabaseSession();
        const db = supabaseAdmin || supabase;

        // 0. Build organization-scoped employee & department lookup so names/departments resolve reliably
        const empLookup = new Map<string, { name: string; email: string; avatar: string; department: string }>();
        const deptLookup = new Map<string, string>();
        try {
          const [{ data: deptRows }, { data: empRows }] = await Promise.all([
            db.from('departments').select('id, name').eq('organization_id', targetOrgId),
            db
              .from('employees')
              .select('id, employee_code, user_id, first_name, middle_name, last_name, display_name, work_email, avatar_url, department_id')
              .eq('organization_id', targetOrgId),
          ]);

          if (Array.isArray(deptRows)) {
            for (const d of deptRows as any[]) {
              if (d.id && d.name) deptLookup.set(d.id, d.name);
            }
          }

          if (Array.isArray(empRows)) {
            for (const e of empRows as any[]) {
              const partsName = [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim();
              const name = partsName || e.display_name || e.employee_code || 'Employee';
              const entry = {
                name,
                email: e.work_email || '',
                avatar: e.avatar_url || '',
                department: (e.department_id && deptLookup.get(e.department_id)) || '',
              };
              if (e.id) empLookup.set(e.id, entry);
              if (e.employee_code) empLookup.set(e.employee_code, entry);
              if (e.user_id) empLookup.set(e.user_id, entry);
            }
          }
        } catch (_) {}

        const resolveEmp = (joined: any, empId?: string, fallbackName?: string) => {
          const fromJoin = joined
            ? `${joined.first_name || ''} ${joined.last_name || ''}`.trim() || joined.display_name || ''
            : '';
          const fromMap = empId ? empLookup.get(empId) : undefined;
          return {
            name: fromJoin || fromMap?.name || fallbackName || 'Employee',
            email: joined?.work_email || fromMap?.email || '',
            avatar: joined?.avatar_url || fromMap?.avatar || '',
            department:
              joined?.departments?.name ||
              (joined?.department_id && deptLookup.get(joined.department_id)) ||
              fromMap?.department ||
              '',
          };
        };

        // 1. Fetch from approval_instances scoped to target organization
        let query = db
          .from('approval_instances')
          .select('*')
          .order('created_at', { ascending: false });

        if (targetOrgId !== 'platform-root') {
          query = query.eq('organization_id', targetOrgId);
        }

        if (params?.status && params.status !== 'ALL') {
          const canonicalStatus = params.status === 'Pending' ? 'IN_PROGRESS' : params.status === 'Approved' ? 'APPROVED' : 'REJECTED';
          query = query.eq('status', canonicalStatus);
        }

        const { data: instData } = await query;
        if (instData && instData.length > 0) {
          const instList: ApprovalRequestItem[] = instData.map((d: any) => {
            const empInfo = resolveEmp(null, d.requester_employee_id);
            return {
              id: d.id,
              organization_id: d.organization_id,
              type: d.target_entity_type || 'General',
              title: `Approval for ${d.target_entity_type || 'Request'}`,
              details: `Target ID: ${d.target_entity_id || d.id}`,
              amount_or_duration: '',
              status: d.status === 'APPROVED' ? 'Approved' : d.status === 'REJECTED' ? 'Rejected' : 'Pending',
              requested_by_id: d.requester_employee_id,
              requested_by_name: empInfo.name,
              requested_by_email: empInfo.email,
              requested_by_avatar: empInfo.avatar,
              department: empInfo.department,
              assigned_approver_id: undefined,
              assigned_approver_role: undefined,
              decision_comment: undefined,
              decided_at: d.status !== 'IN_PROGRESS' ? d.updated_at : undefined,
              decided_by_id: undefined,
              resource_type: d.target_entity_type || 'approval_instance',
              resource_id: d.target_entity_id,
              created_at: d.created_at,
              updated_at: d.updated_at,
            };
          });
          list.push(...instList);
        }

        // 2. Fetch live pending leave requests scoped to target organization
        let leaveQuery = db
          .from('leave_requests')
          .select(`
            id,
            organization_id,
            employee_id,
            start_date,
            end_date,
            total_days,
            reason,
            status,
            created_at,
            updated_at,
            employees:employee_id (
              first_name,
              last_name,
              work_email,
              avatar_url,
              employee_code,
              department_id,
              departments:department_id (name)
            )
          `)
          .order('created_at', { ascending: false });

        if (targetOrgId !== 'platform-root') {
          leaveQuery = leaveQuery.eq('organization_id', targetOrgId);
        }

        if (params?.status && params.status !== 'ALL') {
          leaveQuery = leaveQuery.eq('status', params.status.toUpperCase());
        }

        const { data: leaveData } = await leaveQuery;
        if (leaveData && leaveData.length > 0) {
          const leaveList: ApprovalRequestItem[] = leaveData.map((l: any) => {
            const empInfo = resolveEmp(l.employees, l.employee_id);
            const days = l.total_days || 1;
            return {
              id: l.id,
              organization_id: l.organization_id,
              type: 'leave',
              title: `Leave Application (${days} day${days > 1 ? 's' : ''})`,
              details: l.reason || 'Personal leave request',
              amount_or_duration: `${days} Day(s) • ${l.start_date} to ${l.end_date}`,
              status: l.status === 'APPROVED' ? 'Approved' : l.status === 'REJECTED' ? 'Rejected' : 'Pending',
              requested_by_id: l.employee_id,
              requested_by_name: empInfo.name,
              requested_by_email: empInfo.email,
              requested_by_avatar: empInfo.avatar,
              department: empInfo.department,
              decision_comment: undefined,
              decided_at: l.status !== 'PENDING' ? l.updated_at : undefined,
              resource_type: 'leave_request',
              resource_id: l.id,
              created_at: l.created_at,
              updated_at: l.updated_at,
            };
          });
          list.push(...leaveList);
        }

        // 3. Fetch live attendance regularization requests scoped to target organization
        let regQuery = db
          .from('attendance_regularizations')
          .select(`
            id,
            organization_id,
            employee_id,
            attendance_date,
            requested_check_in,
            requested_check_out,
            reason,
            status,
            created_at,
            updated_at,
            employees:employee_id (
              first_name,
              last_name,
              work_email,
              avatar_url,
              employee_code,
              department_id,
              departments:department_id (name)
            )
          `)
          .order('created_at', { ascending: false });

        if (targetOrgId !== 'platform-root') {
          regQuery = regQuery.eq('organization_id', targetOrgId);
        }

        if (params?.status && params.status !== 'ALL') {
          regQuery = regQuery.eq('status', params.status.toUpperCase());
        }

        const { data: regData } = await regQuery;
        if (regData && regData.length > 0) {
          const regList: ApprovalRequestItem[] = regData.map((r: any) => {
            const empInfo = resolveEmp(r.employees, r.employee_id);
            const isOnDuty = typeof r.reason === 'string' && r.reason.trim().startsWith('[ON_DUTY]');
            return {
              id: r.id,
              organization_id: r.organization_id,
              type: 'attendance',
              title: isOnDuty ? `On-Duty Request (${r.attendance_date})` : `Attendance Regularization (${r.attendance_date})`,
              details: r.reason || 'Punch regularization request',
              amount_or_duration: `Date: ${r.attendance_date}`,
              status: r.status === 'APPROVED' ? 'Approved' : r.status === 'REJECTED' ? 'Rejected' : 'Pending',
              requested_by_id: r.employee_id,
              requested_by_name: empInfo.name,
              requested_by_email: empInfo.email,
              requested_by_avatar: empInfo.avatar,
              department: empInfo.department,
              decision_comment: undefined,
              decided_at: r.status !== 'PENDING' ? r.updated_at : undefined,
              resource_type: 'attendance_regularization',
              resource_id: r.id,
              created_at: r.created_at,
              updated_at: r.updated_at,
            };
          });
          list.push(...regList);
        }
      } catch (err) {
        console.warn('[ApprovalService] Live request query notice:', err);
      }
    }

    if (list.length === 0) {
      const local = getLocalApprovals(targetOrgId);
      if (params?.status && params.status !== 'ALL') {
        list = local.filter((a) => a.status === params.status);
      } else {
        list = local.filter((a) => a.status === 'Pending');
      }
    }

    list.sort((a, b) => {
      const ta = new Date(a.created_at || a.updated_at || 0).getTime();
      const tb = new Date(b.created_at || b.updated_at || 0).getTime();
      return tb - ta;
    });

    return list;
  },

  /**
   * Execute an atomic server-authorized approval decision.
   */
  async executeApproval(params: {
    approvalId: string;
    decision: 'Approved' | 'Rejected';
    comment?: string;
    decidedByName?: string;
    organizationId?: string;
  }): Promise<ApprovalRequestItem> {
    const timestamp = new Date().toISOString();
    const targetOrgId = params.organizationId || getActiveOrgId();
    if (!targetOrgId || targetOrgId === 'platform-root') {
      throw new Error('Active organization context is required to process approvals.');
    }

    // 1. Fetch current approval item scoped strictly to targetOrgId
    let currentItem: ApprovalRequestItem | null = null;
    if (isSupabaseEnabled) {
      try {
        await ensureSupabaseSession();
        const db = supabaseAdmin || supabase;
        let instQ = db
          .from('approval_instances')
          .select('*')
          .eq('id', params.approvalId);
        if (isValidUUID(targetOrgId)) instQ = instQ.eq('organization_id', targetOrgId);
        const { data: inst } = await instQ.maybeSingle();

        if (inst) {
          currentItem = {
            id: inst.id,
            organization_id: inst.organization_id,
            type: inst.target_entity_type || 'General',
            title: `Approval for ${inst.target_entity_type || 'Request'}`,
            status: inst.status === 'APPROVED' ? 'Approved' : inst.status === 'REJECTED' ? 'Rejected' : 'Pending',
            requested_by_id: inst.requester_employee_id,
            requested_by_name: 'Employee',
            resource_type: inst.target_entity_type || 'approval_instance',
            resource_id: inst.target_entity_id,
            created_at: inst.created_at,
            updated_at: inst.updated_at,
          } as ApprovalRequestItem;
        }

        // Check leave_requests scoped to targetOrgId
        if (!currentItem) {
          let lvQ = db
            .from('leave_requests')
            .select('*')
            .eq('id', params.approvalId);
          if (isValidUUID(targetOrgId)) lvQ = lvQ.eq('organization_id', targetOrgId);
          const { data: lv } = await lvQ.maybeSingle();

          if (lv) {
            currentItem = {
              id: lv.id,
              organization_id: lv.organization_id,
              type: 'leave',
              title: `Leave Application`,
              status: lv.status === 'APPROVED' ? 'Approved' : lv.status === 'REJECTED' ? 'Rejected' : 'Pending',
              requested_by_id: lv.employee_id,
              requested_by_name: 'Employee',
              resource_type: 'leave_request',
              resource_id: lv.id,
              created_at: lv.created_at,
              updated_at: lv.updated_at,
            } as ApprovalRequestItem;
          }
        }

        // Check attendance_regularizations scoped to targetOrgId
        if (!currentItem) {
          let regQ = db
            .from('attendance_regularizations')
            .select('*')
            .eq('id', params.approvalId);
          if (isValidUUID(targetOrgId)) regQ = regQ.eq('organization_id', targetOrgId);
          const { data: reg } = await regQ.maybeSingle();

          if (reg) {
            currentItem = {
              id: reg.id,
              organization_id: reg.organization_id,
              type: 'attendance',
              title: `Attendance Regularization`,
              status: reg.status === 'APPROVED' ? 'Approved' : reg.status === 'REJECTED' ? 'Rejected' : 'Pending',
              requested_by_id: reg.employee_id,
              requested_by_name: 'Employee',
              resource_type: 'attendance_regularization',
              resource_id: reg.id,
              created_at: reg.created_at,
              updated_at: reg.updated_at,
            } as ApprovalRequestItem;
          }
        }
      } catch (err) {
        console.warn('[ApprovalService] Fetch for update notice:', err);
      }
    }

    if (!currentItem) {
      const local = getLocalApprovals(targetOrgId);
      currentItem = local.find((a) => a.id === params.approvalId) || null;
    }

    if (!currentItem) {
      throw new Error(`Approval record with ID ${params.approvalId} was not found in the active organization.`);
    }

    if (currentItem.status !== 'Pending') {
      throw new Error(`Approval request has already been ${currentItem.status.toLowerCase()}.`);
    }

    // 2. Perform Authoritative Domain Mutation (Leave / Regularization / Approval Instance)
    const updatedRecord: ApprovalRequestItem = {
      ...currentItem,
      status: params.decision,
      decision_comment: params.comment || `Administrative ${params.decision.toLowerCase()}`,
      decided_at: timestamp,
      updated_at: timestamp,
    };

    const actorName = params.decidedByName || 'Administrator';
    const effectiveOrgId = currentItem.organization_id || targetOrgId;

    if (currentItem.resource_type === 'leave_request') {
      if (params.decision === 'Approved') {
        await leaveApi.approveLeaveRequest(params.approvalId, actorName, params.comment, effectiveOrgId);
      } else {
        await leaveApi.rejectLeaveRequest(params.approvalId, actorName, params.comment || 'Rejected by HR', effectiveOrgId);
      }
    } else if (currentItem.resource_type === 'attendance_regularization') {
      if (params.decision === 'Approved') {
        await attendanceRegularizationService.approveRequest(
          params.approvalId,
          'hr-admin',
          actorName,
          params.comment || 'Approved after verification',
          effectiveOrgId
        );
      } else {
        await attendanceRegularizationService.rejectRequest(
          params.approvalId,
          'hr-admin',
          actorName,
          params.comment || 'Rejected by HR',
          effectiveOrgId
        );
      }
    } else if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      const canonicalStatus = params.decision === 'Approved' ? 'APPROVED' : 'REJECTED';
      let instUpd = db
        .from('approval_instances')
        .update({
          status: canonicalStatus,
          updated_at: timestamp,
        })
        .eq('id', params.approvalId);
      if (isValidUUID(effectiveOrgId)) instUpd = instUpd.eq('organization_id', effectiveOrgId);
      const { error: instErr } = await instUpd;
      if (instErr) {
        throw new Error(`Failed to update approval instance: ${instErr.message}`);
      }

      if (effectiveOrgId && isValidUUID(params.approvalId)) {
        await db.from('approval_actions').insert({
          organization_id: effectiveOrgId,
          approval_instance_id: params.approvalId,
          action: params.decision === 'Approved' ? 'APPROVE' : 'REJECT',
          comments: updatedRecord.decision_comment,
          action_at: timestamp,
        });
      }
    }

    // Update Local Storage scoped to effectiveOrgId
    const local = getLocalApprovals(effectiveOrgId);
    const idx = local.findIndex((a) => a.id === params.approvalId);
    if (idx !== -1) {
      local[idx] = updatedRecord;
      setLocalApprovals(local, effectiveOrgId);
    }

    // 3. Write Immutable Audit Event
    try {
      await platformAuditService.logEvent({
        action: `approval.${params.decision.toLowerCase()}`,
        category: 'Compliance',
        resource_type: currentItem.resource_type || 'approval_request',
        resource_id: currentItem.resource_id || currentItem.id,
        severity: 'Medium',
        reason: `${params.decidedByName || 'Approver'} marked ${currentItem.title} as ${params.decision}`,
      });
    } catch (_) {}

    // 4. Publish Outbox Notification Event for Requester
    const eventType = params.decision === 'Approved' ? 'leave.request.approved' : 'leave.request.rejected';
    const notifEvent: WorkForceEvent = {
      eventId: generateSafeUUID(),
      eventType,
      category: 'APPROVAL',
      severity: params.decision === 'Approved' ? 'SUCCESS' : 'WARNING',
      title: `${currentItem.type} ${params.decision}`,
      body: `Your ${currentItem.title.toLowerCase()} was ${params.decision.toLowerCase()} by ${params.decidedByName || 'Manager'}. ${params.comment ? `Comment: ${params.comment}` : ''}`,
      organizationId: currentItem.organization_id,
      recipientUserIds: [currentItem.requested_by_id],
      resourceType: currentItem.resource_type,
      resourceId: currentItem.resource_id,
      timestamp,
      metadata: {
        approval_id: currentItem.id,
        decision: params.decision,
      },
    };

    await notificationService.publishEvent(notifEvent);

    return updatedRecord;
  },

  /**
   * Seed or create a new approval request (used by leave/expense/document modules).
   */
  async createApprovalRequest(request: Omit<ApprovalRequestItem, 'id' | 'created_at' | 'updated_at' | 'status'>): Promise<ApprovalRequestItem> {
    const id = generateSafeUUID();
    const timestamp = new Date().toISOString();
    const newRecord: ApprovalRequestItem = {
      ...request,
      id,
      status: 'Pending',
      created_at: timestamp,
      updated_at: timestamp,
    };

    if (isSupabaseEnabled && request.organization_id && (request as any).workflow_id) {
      try {
        await supabase.from('approval_instances').insert({
          id,
          organization_id: request.organization_id,
          workflow_id: (request as any).workflow_id,
          target_entity_type: request.resource_type || request.type,
          target_entity_id: request.resource_id || id,
          requester_employee_id: request.requested_by_id,
          status: 'IN_PROGRESS',
        });
      } catch (err) {
        console.warn('[ApprovalService] Insert canonical approval_instances notice:', err);
      }
    }

    const local = getLocalApprovals();
    local.unshift(newRecord);
    setLocalApprovals(local);

    // Notify Approvers
    const notifEvent: WorkForceEvent = {
      eventId: generateSafeUUID(),
      eventType: 'leave.request.created',
      category: 'APPROVAL',
      severity: 'INFO',
      title: `${newRecord.type} Request: ${newRecord.requested_by_name}`,
      body: `${newRecord.requested_by_name} submitted a ${newRecord.type.toLowerCase()} request for ${newRecord.amount_or_duration || 'review'}.`,
      organizationId: newRecord.organization_id,
      recipientUserIds: newRecord.assigned_approver_id ? [newRecord.assigned_approver_id] : [],
      actorId: newRecord.requested_by_id,
      actorName: newRecord.requested_by_name,
      actorAvatar: newRecord.requested_by_avatar,
      resourceType: newRecord.resource_type,
      resourceId: newRecord.resource_id,
      actionUrl: `/approvals/${id}`,
      timestamp,
    };
    await notificationService.publishEvent(notifEvent);

    return newRecord;
  },
};
