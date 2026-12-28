import { supabase, isSupabaseEnabled } from '../lib/supabase';
import {
  ErCase,
  CaseType,
  CaseStatus,
  CaseInternalNote,
  CommunicationUrgency,
  SurveyModel,
  PoshCommitteeMember,
  ComplianceRecord,
  HrCommunication,
  KnowledgeArticle,
  CaseTimelineEvent,
  SlaConfig,
} from '../types/employeeRelations';

class EmployeeRelationsService {
  private STORAGE_KEY_CASES = 'workforce_er_cases_v2';
  private STORAGE_KEY_SURVEYS = 'workforce_er_surveys_v2';
  private STORAGE_KEY_POSH_MEMBERS = 'workforce_er_posh_members_v2';
  private STORAGE_KEY_COMPLIANCE = 'workforce_er_compliance_v2';
  private STORAGE_KEY_COMMUNICATIONS = 'workforce_er_communications_v2';
  private STORAGE_KEY_KNOWLEDGE = 'workforce_er_knowledge_v2';

  constructor() {
    this.syncWithDatabase();
  }

  // ─── Case Management Engine ────────────────────────────────────────────────
  getCases(typeFilter?: CaseType): ErCase[] {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY_CASES);
      const list: ErCase[] = data ? JSON.parse(data) : [];
      if (typeFilter) {
        return list.filter(c => c.case_type === typeFilter);
      }
      return list;
    } catch {
      return [];
    }
  }

  saveCase(caseData: Omit<ErCase, 'id' | 'case_number' | 'created_at' | 'updated_at' | 'timeline' | 'sla'> & { id?: string; case_number?: string; sla?: SlaConfig }): ErCase {
    const all = this.getCases();
    const timestamp = new Date().toISOString();
    const prefix = caseData.case_type === 'GRIEVANCE'
      ? 'GRV'
      : caseData.case_type === 'DISCIPLINARY'
      ? 'DIS'
      : caseData.case_type === 'POSH'
      ? 'POSH'
      : caseData.case_type === 'HR_SUPPORT'
      ? 'HLP'
      : 'CAS';

    const caseNumber = caseData.case_number || `${prefix}-2026-${String(all.length + 101).padStart(6, '0')}`;
    const caseId = caseData.id || `case-${Date.now()}`;

    const existingIdx = all.findIndex(c => c.id === caseId || c.case_number === caseNumber);

    const initialTimeline: CaseTimelineEvent[] = existingIdx >= 0 ? all[existingIdx].timeline : [
      {
        id: `tl-${Date.now()}`,
        actor_name: caseData.created_by,
        actor_role: 'Submitter',
        timestamp,
        action: 'Case Created',
        note: `Case registered under category: ${caseData.category}`,
      },
    ];

    const record: ErCase = {
      ...caseData,
      id: caseId,
      case_number: caseNumber,
      created_at: existingIdx >= 0 ? all[existingIdx].created_at : timestamp,
      updated_at: timestamp,
      timeline: initialTimeline,
      attachments: caseData.attachments || [],
      internal_notes: caseData.internal_notes || [],
      tasks: caseData.tasks || [],
      sla: caseData.sla || {
        acknowledgement_hours: 4,
        first_response_hours: 24,
        resolution_hours: 120,
        consumed_pct: 15,
        is_overdue: false,
      },
    };

    if (existingIdx >= 0) {
      all[existingIdx] = record;
    } else {
      all.unshift(record);
    }

    localStorage.setItem(this.STORAGE_KEY_CASES, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:cases_updated'));
    return record;
  }

  addInternalNote(caseId: string, authorName: string, authorRole: string, note: string, visibility: 'INTERNAL' | 'EMPLOYEE_VISIBLE' = 'INTERNAL') {
    const all = this.getCases();
    const c = all.find(item => item.id === caseId);
    if (!c) return;

    const newNote: CaseInternalNote = {
      id: `note-${Date.now()}`,
      author_name: authorName,
      author_role: authorRole,
      note,
      created_at: new Date().toISOString(),
      visibility,
    };

    c.internal_notes.push(newNote);
    c.updated_at = new Date().toISOString();
    c.timeline.push({
      id: `tl-${Date.now()}`,
      actor_name: authorName,
      actor_role: authorRole,
      timestamp: new Date().toISOString(),
      action: visibility === 'INTERNAL' ? 'Added Internal Confidential Note' : 'Sent Response to Employee',
    });

    localStorage.setItem(this.STORAGE_KEY_CASES, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:cases_updated'));
  }

  updateCaseStatus(caseId: string, status: CaseStatus, actorName: string, notes?: string) {
    const all = this.getCases();
    const c = all.find(item => item.id === caseId);
    if (!c) return;

    c.status = status;
    c.updated_at = new Date().toISOString();
    if (status === 'RESOLVED' || status === 'CLOSED') {
      c.closed_at = new Date().toISOString();
      if (notes) c.resolution_notes = notes;
    }

    c.timeline.push({
      id: `tl-${Date.now()}`,
      actor_name: actorName,
      actor_role: 'HR Officer',
      timestamp: new Date().toISOString(),
      action: `Status changed to ${status}`,
      note: notes,
    });

    localStorage.setItem(this.STORAGE_KEY_CASES, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:cases_updated'));
  }

  // ─── Engagement & Surveys ─────────────────────────────────────────────────
  getSurveys(): SurveyModel[] {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY_SURVEYS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  saveSurvey(survey: Omit<SurveyModel, 'id' | 'created_at'> & { id?: string }): SurveyModel {
    const all = this.getSurveys();
    const id = survey.id || `srv-${Date.now()}`;
    const timestamp = new Date().toISOString();

    const record: SurveyModel = {
      ...survey,
      id,
      created_at: timestamp,
    };

    const existingIdx = all.findIndex(s => s.id === id);
    if (existingIdx >= 0) {
      all[existingIdx] = record;
    } else {
      all.unshift(record);
    }

    localStorage.setItem(this.STORAGE_KEY_SURVEYS, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:surveys_updated'));
    return record;
  }

  // ─── POSH Committee ───────────────────────────────────────────────────────
  getPoshCommitteeMembers(): PoshCommitteeMember[] {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY_POSH_MEMBERS);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  savePoshMember(member: Omit<PoshCommitteeMember, 'id'> & { id?: string }): PoshCommitteeMember {
    const all = this.getPoshCommitteeMembers();
    const id = member.id || `posh-mem-${Date.now()}`;
    const record: PoshCommitteeMember = { ...member, id };

    const idx = all.findIndex(m => m.id === id);
    if (idx >= 0) {
      all[idx] = record;
    } else {
      all.push(record);
    }

    localStorage.setItem(this.STORAGE_KEY_POSH_MEMBERS, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:posh_updated'));
    return record;
  }

  // ─── Statutory Compliance ─────────────────────────────────────────────────
  getComplianceRecords(): ComplianceRecord[] {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY_COMPLIANCE);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  saveComplianceRecord(record: Omit<ComplianceRecord, 'id'> & { id?: string }): ComplianceRecord {
    const all = this.getComplianceRecords();
    const id = record.id || `cmp-${Date.now()}`;
    const item: ComplianceRecord = { ...record, id };

    const idx = all.findIndex(c => c.id === id);
    if (idx >= 0) {
      all[idx] = item;
    } else {
      all.unshift(item);
    }

    localStorage.setItem(this.STORAGE_KEY_COMPLIANCE, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:compliance_updated'));
    return item;
  }

  // ─── HR Communications (Strictly Organization-Isolated) ───────────────────
  private getCommsStorageKey(organizationId?: string): string {
    return organizationId ? `${this.STORAGE_KEY_COMMUNICATIONS}_${organizationId}` : this.STORAGE_KEY_COMMUNICATIONS;
  }

  getCommunications(organizationId?: string): HrCommunication[] {
    try {
      const key = this.getCommsStorageKey(organizationId);
      const data = localStorage.getItem(key);
      const list: HrCommunication[] = data ? JSON.parse(data) : [];
      if (!organizationId) return list;
      return list.filter(c => !(c as any).organization_id || (c as any).organization_id === organizationId);
    } catch {
      return [];
    }
  }

  async syncWithDatabase(): Promise<void> {
    if (!isSupabaseEnabled) return;
    try {
      const localComms = this.getCommunications();
      if (localComms.length > 0) {
        localStorage.setItem(this.STORAGE_KEY_COMMUNICATIONS, JSON.stringify(localComms));
        window.dispatchEvent(new CustomEvent('er:communications_updated'));
      }
    } catch (err) {
      console.warn('[EmployeeRelationsService] Database sync notice:', err);
    }
  }

  publishCommunication(
    comm: Omit<HrCommunication, 'id' | 'published_at'> & { id?: string; organization_id?: string }
  ): HrCommunication {
    const orgId = comm.organization_id || '';
    const key = this.getCommsStorageKey(orgId || undefined);
    const all = this.getCommunications(orgId || undefined);
    const id = comm.id || `comm-${Date.now()}`;
    const publishedAt = new Date().toISOString();
    const item: HrCommunication = {
      ...comm,
      id,
      published_at: publishedAt,
    };

    const idx = all.findIndex(c => c.id === id);
    if (idx >= 0) {
      all[idx] = item;
    } else {
      all.unshift(item);
    }

    localStorage.setItem(key, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:communications_updated'));

    // Only write to Supabase notification_events when a real organization_id is provided
    if (isSupabaseEnabled && orgId) {
      try {
        supabase.from('notification_events').insert([
          {
            organization_id: orgId,
            channel: 'IN_APP',
            title: `Announcement: ${item.title}`,
            message: item.content.substring(0, 200),
            is_read: false,
          },
        ]).then(() => {});
      } catch (_) {}
    }

    return item;
  }

  async publishCommunicationWithPush(params: {
    organizationId: string;
    title: string;
    category: HrCommunication['category'];
    urgency: CommunicationUrgency;
    content: string;
    publishedBy: string;
    requiresAcknowledgement: boolean;
    targetScope: 'ALL' | 'DEPARTMENT' | 'SINGLE_EMPLOYEE';
    departmentId?: string;
    departmentName?: string;
    employeeId?: string;
    isTest?: boolean;
  }): Promise<{
    item: HrCommunication;
    targetCount: number;
    queuedPushCount: number;
    dispatched: number;
    delivered: number;
    skipped: number;
    failed: number;
  }> {
    if (!params.organizationId) {
      throw new Error('Missing organization_id: HR broadcasts must be scoped to a single organization.');
    }

    // 1. Resolve real ACTIVE recipients strictly inside params.organizationId
    let empQuery = supabase
      .from('employees')
      .select('id, user_id, employee_code, display_name, first_name, last_name, department_id')
      .eq('organization_id', params.organizationId)
      .eq('employment_status', 'ACTIVE');

    if (params.targetScope === 'DEPARTMENT' && params.departmentId) {
      empQuery = empQuery.eq('department_id', params.departmentId);
    } else if (params.targetScope === 'SINGLE_EMPLOYEE' && params.employeeId) {
      empQuery = empQuery.eq('id', params.employeeId);
    }

    const { data: recipients, error: empErr } = await empQuery;
    if (empErr) throw empErr;

    const targetList = recipients || [];
    const targetLabel =
      params.targetScope === 'ALL'
        ? `All Active Employees (${targetList.length})`
        : params.targetScope === 'DEPARTMENT'
          ? `Dept: ${params.departmentName || 'Selected'} (${targetList.length})`
          : targetList[0]
            ? `${targetList[0].display_name || targetList[0].first_name || 'Employee'} (${targetList[0].employee_code || ''})`
            : 'Single Employee';

    const commId = `comm-${Date.now()}`;
    const notifTitle = params.isTest ? `[TEST] ${params.title}` : params.title;
    const notifMessage = params.content.trim().slice(0, 300);

    // 2. Insert real org-isolated in-app notifications & push outbox rows per recipient
    let queuedPushCount = 0;
    let dispatched = 0;
    let delivered = 0;
    let skipped = 0;
    let failed = 0;

    if (isSupabaseEnabled && targetList.length > 0) {
      const inAppRows = targetList
        .filter((e: any) => Boolean(e.user_id))
        .map((e: any) => ({
          organization_id: params.organizationId,
          recipient_user_id: e.user_id,
          channel: 'IN_APP',
          title: `Announcement: ${notifTitle}`,
          message: notifMessage,
          action_url: '/ess/communication',
          is_read: false,
          is_sent: true,
          sent_at: new Date().toISOString(),
        }));

      if (inAppRows.length > 0) {
        await supabase.from('notification_events').insert(inAppRows);
      }

      const outboxRows = targetList
        .filter((e: any) => Boolean(e.user_id))
        .map((e: any) => ({
          organization_id: params.organizationId,
          idempotency_key: `hr_comm_${commId}_${e.id}`,
          event_type: 'HR_ANNOUNCEMENT',
          category: params.urgency === 'EMERGENCY' ? 'EMERGENCY' : 'ANNOUNCEMENT',
          recipient_user_id: e.user_id,
          employee_id: e.id,
          channel: 'PUSH',
          title: notifTitle,
          message: notifMessage,
          action_url: 'announcement',
          payload: {
            comm_id: commId,
            category: params.category,
            urgency: params.urgency,
            organization_id: params.organizationId,
            requires_acknowledgement: params.requiresAcknowledgement,
            is_test: Boolean(params.isTest),
          },
          delivery_status: 'PENDING',
          max_retries: 3,
        }));

      if (outboxRows.length > 0) {
        const { error: obErr } = await supabase.from('notification_outbox').insert(outboxRows);
        if (!obErr) {
          queuedPushCount = outboxRows.length;
        } else {
          console.warn('[EmployeeRelationsService] notification_outbox insert error:', obErr.message);
        }
      }

      // 3. Trigger org-scoped notification-dispatcher Edge Function immediately
      if (queuedPushCount > 0) {
        try {
          const { data: dispatchRes, error: dispatchErr } = await supabase.functions.invoke(
            'notification-dispatcher',
            {
              body: {
                organization_id: params.organizationId,
                limit: Math.min(50, queuedPushCount),
              },
            }
          );
          if (!dispatchErr && dispatchRes) {
            dispatched = Number(dispatchRes.processed || 0);
            delivered = Number(dispatchRes.delivered || 0);
            skipped = Number(dispatchRes.skipped || 0);
            failed = Number(dispatchRes.failed || 0);
          }
        } catch (err) {
          console.warn('[EmployeeRelationsService] notification-dispatcher invoke error:', err);
        }
      }
    }

    const item: HrCommunication & { organization_id?: string } = {
      id: commId,
      organization_id: params.organizationId,
      title: notifTitle,
      category: params.category,
      urgency: params.urgency,
      content: params.content,
      target_audience: targetLabel,
      published_by: params.publishedBy,
      published_at: new Date().toISOString(),
      requires_acknowledgement: params.requiresAcknowledgement,
      version: 1,
      stats: {
        target_count: targetList.length,
        delivered_count: delivered,
        read_count: 0,
        acknowledged_count: 0,
      },
      attachments: [],
    };

    const key = this.getCommsStorageKey(params.organizationId);
    const existing = this.getCommunications(params.organizationId);
    existing.unshift(item);
    localStorage.setItem(key, JSON.stringify(existing));
    window.dispatchEvent(new CustomEvent('er:communications_updated'));

    return { item, targetCount: targetList.length, queuedPushCount, dispatched, delivered, skipped, failed };
  }

  async deleteCommunication(id: string, _title?: string, organizationId?: string): Promise<boolean> {
    const key = this.getCommsStorageKey(organizationId);
    const all = this.getCommunications(organizationId);
    const updated = all.filter(c => c.id !== id);
    localStorage.setItem(key, JSON.stringify(updated));
    window.dispatchEvent(new CustomEvent('er:communications_updated'));
    return true;
  }

  async clearAllCommunications(organizationId?: string): Promise<boolean> {
    const key = this.getCommsStorageKey(organizationId);
    localStorage.setItem(key, JSON.stringify([]));
    window.dispatchEvent(new CustomEvent('er:communications_updated'));
    return true;
  }

  // ─── Knowledge Centre ─────────────────────────────────────────────────────
  getKnowledgeArticles(searchQuery?: string, category?: string): KnowledgeArticle[] {
    try {
      const data = localStorage.getItem(this.STORAGE_KEY_KNOWLEDGE);
      let list: KnowledgeArticle[] = data ? JSON.parse(data) : [];
      if (category && category !== 'ALL') {
        list = list.filter(a => a.category === category);
      }
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        list = list.filter(
          a =>
            a.title.toLowerCase().includes(q) ||
            a.summary.toLowerCase().includes(q) ||
            a.content.toLowerCase().includes(q) ||
            a.tags.some(t => t.toLowerCase().includes(q))
        );
      }
      return list;
    } catch {
      return [];
    }
  }

  voteKnowledgeArticle(articleId: string, isHelpful: boolean) {
    const all = this.getKnowledgeArticles();
    const article = all.find(a => a.id === articleId);
    if (!article) return;

    if (isHelpful) article.helpful_votes += 1;
    else article.unhelpful_votes += 1;

    localStorage.setItem(this.STORAGE_KEY_KNOWLEDGE, JSON.stringify(all));
    window.dispatchEvent(new CustomEvent('er:knowledge_updated'));
  }
}

export const employeeRelationsService = new EmployeeRelationsService();
