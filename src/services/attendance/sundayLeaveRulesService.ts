// src/services/attendance/sundayLeaveRulesService.ts
// ============================================================================
// Real-Time Database-Backed Sunday, CL & LOP Rules Service
// Reads & writes directly to `public.attendance_rules` in Supabase.
// Zero hardcoded fallback or seed overrides — HR controls everything live.
// ============================================================================

import { supabase } from '../../lib/supabase';

export type SundayRuleCode =
  | 'SUNDAY_RULE_A'
  | 'SUNDAY_RULE_B'
  | 'SUNDAY_RULE_C'
  | 'WEEK_26_WORKING'
  | 'AUTO_CL_OFFSET'
  | 'SHORT_HOUR_OT_OFFSET';

export type RuleScopeMode = 'ORGANIZATION' | 'INDIVIDUAL_EMPLOYEE';

export interface SundayLeaveRuleRecord {
  id?: string;
  organization_id: string;
  rule_code: SundayRuleCode;
  rule_name: string;
  description: string;
  is_active: boolean;
  scope_type: RuleScopeMode;
  selected_employee_codes: string[];
  configuration: {
    workingDaysDivisor?: number;
    excludeFromPfEsi?: boolean;
    monthlyClQuota?: number;
    compOffDaysPerSunday?: number;
  };
  updated_at?: string;
}

export interface RuleDefinitionMeta {
  rule_code: SundayRuleCode;
  title: string;
  badge: string;
  summary: string;
  exampleTitle: string;
  exampleText: string;
  defaultConfig: SundayLeaveRuleRecord['configuration'];
}

export const SUNDAY_LEAVE_RULE_DEFINITIONS: RuleDefinitionMeta[] = [
  {
    rule_code: 'SUNDAY_RULE_A',
    title: 'Option A — Auto-Pay Sunday Extra Duty (Gross / 26)',
    badge: 'Extra Cash Pay',
    summary:
      'Every Sunday punched is paid at Monthly Gross / 26 per day. Excluded from PF & ESI, but reflected on Gross, Net Pay, Payslip & Bank file.',
    exampleTitle: 'Example: M.JEEVA (Gross Rs. 31,050) works 2 Sundays',
    exampleText:
      '2 x (31,050 / 26) = +Rs. 2,388 extra. PF (Rs. 1,863) & ESI (Rs. 117) stay unchanged. Net Pay: Rs. 29,070 -> Rs. 31,458.',
    defaultConfig: { workingDaysDivisor: 26, excludeFromPfEsi: true },
  },
  {
    rule_code: 'SUNDAY_RULE_B',
    title: 'Option B — Split / Selective Sunday Pay (Gross / 26)',
    badge: 'Selective Pay',
    summary:
      'Selected staff (e.g., Supervisors / Floor Workers) receive Monthly Gross / 26 per Sunday worked (Excl. PF/ESI), while non-selected salaried staff remain on fixed monthly salary.',
    exampleTitle: 'Example: S.KIRUBAKARAN (Gross Rs. 20,160) works 2 Sundays',
    exampleText:
      'Selected for Rule B -> 2 x (20,160 / 26) = +Rs. 1,551 (Net: Rs. 18,689 -> Rs. 20,240). Non-selected senior staff get base salary only.',
    defaultConfig: { workingDaysDivisor: 26, excludeFromPfEsi: true },
  },
  {
    rule_code: 'SUNDAY_RULE_C',
    title: 'Option C — Credit Comp-Off Instead of Cash Pay',
    badge: 'Comp-Off Credit',
    summary:
      'Working on a Sunday credits +1 Comp-Off day to the employee leave balance instead of extra cash. Used to offset weekday absences without LOP.',
    exampleTitle: 'Example: S.RANJITHA (Gross Rs. 20,000) works 2 Sundays',
    exampleText:
      'Earns +2 Comp-Offs (no extra cash). If absent on 2 weekdays later, Comp-Off covers them -> 0 LOP, Net Pay stays Rs. 18,529.',
    defaultConfig: { compOffDaysPerSunday: 1 },
  },
  {
    rule_code: 'WEEK_26_WORKING',
    title: '26-Day Working Week (Mon–Sat Working, Sunday Weekly Off)',
    badge: '6-Day Week',
    summary:
      'Treats Monday through Saturday as scheduled working days (26 days/month) and only Sunday as Weekly Off. Unapproved Saturday absence triggers LOP.',
    exampleTitle: 'Example: Saturday Absence',
    exampleText:
      'If an employee skips Saturday without approved CL/Comp-Off, 1 LOP day (Gross / 26) is deducted instead of treating Saturday as Weekly Off.',
    defaultConfig: { workingDaysDivisor: 26 },
  },
  {
    rule_code: 'AUTO_CL_OFFSET',
    title: 'Auto-CL Offset Before LOP (2 CL / Month)',
    badge: 'Auto Leave',
    summary:
      'Automatically consumes available monthly Casual Leave (2 CL/month) when an employee is absent, before marking Loss of Pay (LOP).',
    exampleTitle: 'Example: 3 Absences in a Month with 2 CL Balance',
    exampleText:
      'First 2 absent days auto-consume 2 CL (Paid Leave, 0 LOP). Only the 3rd absent day is marked as 1 LOP.',
    defaultConfig: { monthlyClQuota: 2 },
  },
  {
    rule_code: 'SHORT_HOUR_OT_OFFSET',
    title: 'Short-Hour Rounding via OT / Extra Hours Offset',
    badge: 'Hours Tally',
    summary:
      'When an employee works 5h/6h/7h on a random working day (< 9h shift), missing hours are offset against extra OT hours worked on other days instead of marking Half Day (0.5 LOP).',
    exampleTitle: 'Example: C.PRAVEEN (10 Nov = 5h 43m, 54.23h OT)',
    exampleText:
      'Missing 3h 17m (3.28h) on 10 Nov is deducted from 54.23h OT -> 50.95h net OT, keeping 10 Nov as a Full Payable Day (0 Half-Day LOP).',
    defaultConfig: { workingDaysDivisor: 26 },
  },
];

const RULE_CODES: SundayRuleCode[] = SUNDAY_LEAVE_RULE_DEFINITIONS.map(d => d.rule_code);

class SundayLeaveRulesService {
  /**
   * Fetch all configured Sunday/CL/LOP rules directly from Supabase `attendance_rules`.
   * Returns only rows that actually exist in the DB (no fallback/seed).
   */
  async fetchRulesFromDb(organizationId: string): Promise<SundayLeaveRuleRecord[]> {
    if (!organizationId) return [];
    const { data, error } = await supabase
      .from('attendance_rules')
      .select('*')
      .eq('organization_id', organizationId)
      .in('rule_code', RULE_CODES)
      .order('rule_code', { ascending: true });

    if (error) {
      throw new Error(`Failed to load rules from database: ${error.message}`);
    }

    return (data || []).map((row: any) => ({
      id: row.id,
      organization_id: row.organization_id,
      rule_code: row.rule_code as SundayRuleCode,
      rule_name: row.rule_name,
      description: row.description || '',
      is_active: Boolean(row.is_active && row.status === 'ACTIVE'),
      scope_type: row.scope_type === 'INDIVIDUAL_EMPLOYEE' ? 'INDIVIDUAL_EMPLOYEE' : 'ORGANIZATION',
      selected_employee_codes: Array.isArray(row.scope_labels) ? row.scope_labels : [],
      configuration: row.configuration || {},
      updated_at: row.updated_at,
    }));
  }

  /**
   * Save (upsert) a rule directly into Supabase `attendance_rules`.
   */
  async saveRuleToDb(rule: SundayLeaveRuleRecord, updatedBy = 'HR Admin'): Promise<SundayLeaveRuleRecord> {
    const payload = {
      organization_id: rule.organization_id,
      rule_code: rule.rule_code,
      rule_name: rule.rule_name,
      description: rule.description,
      category: 'ADVANCED',
      rule_type: 'SUNDAY_LEAVE_POLICY',
      priority: 50,
      status: rule.is_active ? 'ACTIVE' : 'INACTIVE',
      scope_type: rule.scope_type,
      scope_target: rule.scope_type === 'ORGANIZATION' ? 'ALL' : 'SELECTED',
      scope_labels: rule.scope_type === 'INDIVIDUAL_EMPLOYEE' ? rule.selected_employee_codes : [],
      trigger_event: 'FIRST_PUNCH',
      conditions: [],
      actions: [],
      configuration: rule.configuration || {},
      is_active: rule.is_active,
      is_system_default: false,
      rule_version: 1,
      updated_by: updatedBy,
      updated_at: new Date().toISOString(),
    };

    const { data, error } = await supabase
      .from('attendance_rules')
      .upsert(payload, { onConflict: 'organization_id,rule_code,rule_version' })
      .select('*')
      .single();

    if (error) {
      throw new Error(`Failed to save rule ${rule.rule_code}: ${error.message}`);
    }

    return {
      id: data.id,
      organization_id: data.organization_id,
      rule_code: data.rule_code as SundayRuleCode,
      rule_name: data.rule_name,
      description: data.description || '',
      is_active: Boolean(data.is_active && data.status === 'ACTIVE'),
      scope_type: data.scope_type === 'INDIVIDUAL_EMPLOYEE' ? 'INDIVIDUAL_EMPLOYEE' : 'ORGANIZATION',
      selected_employee_codes: Array.isArray(data.scope_labels) ? data.scope_labels : [],
      configuration: data.configuration || {},
      updated_at: data.updated_at,
    };
  }

  /**
   * Delete a rule from Supabase `attendance_rules` (reset to unconfigured).
   */
  async deleteRuleFromDb(organizationId: string, ruleCode: SundayRuleCode): Promise<void> {
    const { error } = await supabase
      .from('attendance_rules')
      .delete()
      .eq('organization_id', organizationId)
      .eq('rule_code', ruleCode);

    if (error) {
      throw new Error(`Failed to delete rule ${ruleCode}: ${error.message}`);
    }
  }

  /**
   * Fetch active employees for the organization directly from Supabase `employees`.
   */
  async fetchEmployeesForSelector(organizationId: string): Promise<Array<{ id: string; employee_code: string; name: string; designation?: string }>> {
    if (!organizationId) return [];
    const { data, error } = await supabase
      .from('employees')
      .select('id, employee_code, display_name, first_name, last_name')
      .eq('organization_id', organizationId)
      .is('deleted_at', null)
      .order('employee_code', { ascending: true });

    if (error) {
      throw new Error(`Failed to load employees: ${error.message}`);
    }

    return (data || []).map((e: any) => ({
      id: e.id,
      employee_code: e.employee_code || e.id,
      name: e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code,
    }));
  }

  /**
   * Check whether a specific rule is currently active for an employee.
   */
  isRuleActiveForEmployee(
    rules: SundayLeaveRuleRecord[],
    ruleCode: SundayRuleCode,
    employeeCode: string
  ): boolean {
    const rule = rules.find(r => r.rule_code === ruleCode);
    if (!rule || !rule.is_active) return false;
    if (rule.scope_type === 'ORGANIZATION') return true;
    const upperCode = String(employeeCode || '').trim().toUpperCase();
    return rule.selected_employee_codes.some(c => String(c).trim().toUpperCase() === upperCode);
  }
}

export const sundayLeaveRulesService = new SundayLeaveRulesService();
