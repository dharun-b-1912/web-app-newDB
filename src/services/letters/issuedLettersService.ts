import { supabase, isSupabaseEnabled } from '../../lib/supabase';
import { LetterTemplateType } from './letterTemplateService';
import { CompanyLetterSettings } from './hrLetterStudioEngine';

export type IssuedLetterStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'SENT_BACK'
  | 'APPROVED'
  | 'ISSUED'
  | 'ACCEPTED'
  | 'DECLINED'
  | 'ACKNOWLEDGED'
  | 'REVOKED';

export interface IssuedLetterRecord {
  id: string;
  organization_id: string;
  employee_id?: string | null;
  employee_code: string;
  employee_name: string;
  letter_type: LetterTemplateType;
  ref_no: string;
  status: IssuedLetterStatus;
  snapshot_html: string;
  snapshot_values: Record<string, any>;
  snapshot_letterhead: Partial<CompanyLetterSettings>;
  snapshot_signatories: any[];
  pdf_storage_path?: string | null;
  current_step: number;
  employee_response_note?: string | null;
  employee_responded_at?: string | null;
  revoked_reason?: string | null;
  revoked_at?: string | null;
  issued_at?: string | null;
  created_by?: string | null;
  created_at: string;
  updated_at: string;
}

export interface LetterAuditLogRow {
  id: string;
  organization_id: string;
  letter_id: string;
  actor_user_id?: string | null;
  actor_name: string;
  action: string;
  comment?: string | null;
  metadata: Record<string, any>;
  created_at: string;
}

class IssuedLettersService {
  /** Atomically generates the next unique server-assigned reference number */
  public async getNextRefNumber(params: {
    orgId: string;
    prefix: string;
    letterType: LetterTemplateType;
    yearMode?: 'CALENDAR' | 'FINANCIAL';
    format?: string;
  }): Promise<string> {
    if (isSupabaseEnabled) {
      const { data, error } = await supabase.rpc('fn_next_letter_ref', {
        p_org_id: params.orgId,
        p_prefix: params.prefix || 'CO',
        p_letter_type: params.letterType,
        p_year_mode: params.yearMode || 'CALENDAR',
        p_format: params.format || '{PREFIX}/HR/{TYPE}/{YEAR}/{SEQ}',
      });
      if (!error && data) return String(data);
    }
    const yr = new Date().getFullYear();
    return `${params.prefix || 'CO'}/HR/${params.letterType.slice(0, 3)}/${yr}/${String(Date.now()).slice(-3)}`;
  }

  public async issueImmutableSnapshot(params: {
    orgId: string;
    employeeId?: string | null;
    employeeCode: string;
    employeeName: string;
    letterType: LetterTemplateType;
    prefix: string;
    yearMode?: 'CALENDAR' | 'FINANCIAL';
    snapshotHtml: string;
    snapshotValues: Record<string, any>;
    snapshotLetterhead: CompanyLetterSettings;
    actorName?: string;
  }): Promise<{ record?: IssuedLetterRecord; refNo: string; savedToDb: boolean; error?: string }> {
    const refNo = await this.getNextRefNumber({
      orgId: params.orgId,
      prefix: params.prefix,
      letterType: params.letterType,
      yearMode: params.yearMode,
    });
    const now = new Date().toISOString();
    const finalHtml = params.snapshotHtml.replace(/\{\{ref_no\}\}|\[Reference number\]/g, refNo);

    if (isSupabaseEnabled) {
      const { data, error } = await supabase
        .from('issued_letters')
        .insert({
          organization_id: params.orgId,
          employee_id: params.employeeId || null,
          employee_code: params.employeeCode,
          employee_name: params.employeeName,
          letter_type: params.letterType,
          ref_no: refNo,
          status: 'ISSUED',
          snapshot_html: finalHtml,
          snapshot_values: { ...params.snapshotValues, ref_no: refNo },
          snapshot_letterhead: params.snapshotLetterhead,
          snapshot_signatories: [],
          issued_at: now,
          created_by: params.actorName || 'HR',
        })
        .select()
        .single();

      if (error || !data) {
        return { refNo, savedToDb: false, error: error?.message || 'Insert failed' };
      }

      await supabase.from('letter_audit_logs').insert({
        organization_id: params.orgId,
        letter_id: data.id,
        actor_name: params.actorName || 'HR',
        action: 'ISSUED',
        comment: `Issued immutable snapshot with Ref ${refNo}`,
        metadata: { ref_no: refNo, letter_type: params.letterType },
      });

      return { record: data as IssuedLetterRecord, refNo, savedToDb: true };
    }
    return { refNo, savedToDb: false, error: 'Supabase unavailable' };
  }

  public async fetchAll(orgId: string, filters?: {
    letterType?: string;
    status?: string;
    search?: string;
  }): Promise<{ rows: IssuedLetterRecord[]; fromDb: boolean }> {
    if (!isSupabaseEnabled || !orgId) return { rows: [], fromDb: false };
    try {
      let q = supabase
        .from('issued_letters')
        .select('*')
        .eq('organization_id', orgId)
        .order('created_at', { ascending: false });
      if (filters?.letterType && filters.letterType !== 'ALL') {
        q = q.eq('letter_type', filters.letterType);
      }
      if (filters?.status && filters.status !== 'ALL') {
        q = q.eq('status', filters.status);
      }
      const { data, error } = await q;
      if (error || !Array.isArray(data)) return { rows: [], fromDb: false };
      let rows = data as IssuedLetterRecord[];
      if (filters?.search?.trim()) {
        const s = filters.search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            r.ref_no.toLowerCase().includes(s) ||
            r.employee_name.toLowerCase().includes(s) ||
            r.employee_code.toLowerCase().includes(s)
        );
      }
      return { rows, fromDb: true };
    } catch {
      return { rows: [], fromDb: false };
    }
  }

  public async revoke(
    id: string,
    orgId: string,
    reason: string,
    actorName = 'HR'
  ): Promise<{ ok: boolean; error?: string }> {
    const cleanReason = reason.trim();
    if (!cleanReason) return { ok: false, error: 'Revocation reason is required.' };
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('issued_letters')
      .update({
        status: 'REVOKED',
        revoked_reason: cleanReason,
        revoked_at: now,
        updated_at: now,
      })
      .eq('id', id)
      .eq('organization_id', orgId);
    if (error) return { ok: false, error: error.message };

    await supabase.from('letter_audit_logs').insert({
      organization_id: orgId,
      letter_id: id,
      actor_name: actorName,
      action: 'REVOKED',
      comment: cleanReason,
      metadata: { revoked_at: now },
    });
    return { ok: true };
  }

  public async recordEmployeeResponse(
    id: string,
    orgId: string,
    action: 'ACCEPTED' | 'DECLINED' | 'ACKNOWLEDGED',
    note: string,
    actorName = 'Employee'
  ): Promise<{ ok: boolean; error?: string }> {
    const now = new Date().toISOString();
    const { error } = await supabase
      .from('issued_letters')
      .update({
        status: action,
        employee_response_note: note.trim() || null,
        employee_responded_at: now,
        updated_at: now,
      })
      .eq('id', id)
      .eq('organization_id', orgId);
    if (error) return { ok: false, error: error.message };

    await supabase.from('letter_audit_logs').insert({
      organization_id: orgId,
      letter_id: id,
      actor_name: actorName,
      action,
      comment: note.trim() || `Employee marked letter as ${action}`,
      metadata: { responded_at: now },
    });
    return { ok: true };
  }

  public async fetchAuditLogs(letterId: string, orgId: string): Promise<LetterAuditLogRow[]> {
    if (!isSupabaseEnabled) return [];
    const { data } = await supabase
      .from('letter_audit_logs')
      .select('*')
      .eq('organization_id', orgId)
      .eq('letter_id', letterId)
      .order('created_at', { ascending: false });
    return (data || []) as LetterAuditLogRow[];
  }
}

export const issuedLettersService = new IssuedLettersService();
