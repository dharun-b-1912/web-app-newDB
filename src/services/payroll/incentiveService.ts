import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../lib/supabase';

export type IncentiveCalculationMode = 'FIXED' | 'PERCENTAGE' | 'CUSTOM';

export interface EmployeeIncentivePlan {
  id: string;
  organizationId: string;
  employeeId: string;
  employeeCode: string;
  employeeName: string;
  department?: string;
  mode: IncentiveCalculationMode;
  fixedAmount: number;
  percentageRate: number;
  customLabel?: string;
  totalPackageGross: number;
  statutoryBaseGross: number;
  computedIncentive: number;
  excludeFromPfEsi: boolean;
  active: boolean;
  effectiveFrom: string;
  remarks?: string;
  updatedAt: string;
}

const INCENTIVE_PREFIX = '[INCENTIVE_PLAN]';
const plansCache = new Map<string, EmployeeIncentivePlan[]>();

function getDb() {
  return supabaseAdmin || supabase;
}

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function computeIncentiveAmount(
  mode: IncentiveCalculationMode,
  statutoryBaseGross: number,
  fixedAmount: number,
  percentageRate: number,
): number {
  if (mode === 'PERCENTAGE') {
    const pct = Math.max(0, Number(percentageRate) || 0);
    return Math.round((Math.max(0, statutoryBaseGross) * pct) / 100);
  }
  return Math.max(0, Math.round(Number(fixedAmount) || 0));
}

function parseAdjustmentRow(
  row: Record<string, unknown>,
  empLookup?: Map<string, { code: string; name: string; department: string; gross: number }>,
): EmployeeIncentivePlan | null {
  const rawReason = String(row.reason || '');
  if (!rawReason.startsWith(INCENTIVE_PREFIX)) return null;
  let meta: Record<string, unknown> = {};
  try {
    meta = JSON.parse(rawReason.slice(INCENTIVE_PREFIX.length));
  } catch {
    return null;
  }

  const empId = String(row.employee_id || '');
  const empInfo = empLookup?.get(empId);
  const mode = (String(meta.mode || 'FIXED').toUpperCase() as IncentiveCalculationMode) || 'FIXED';
  const statutoryBaseGross = Number(meta.statutoryBaseGross ?? empInfo?.gross ?? 0);
  const fixedAmount = Number(meta.fixedAmount ?? row.amount ?? 0);
  const percentageRate = Number(meta.percentageRate ?? 0);
  const computedIncentive = computeIncentiveAmount(mode, statutoryBaseGross, fixedAmount, percentageRate);

  return {
    id: String(row.id),
    organizationId: String(row.organization_id || ''),
    employeeId: empId,
    employeeCode: String(meta.employeeCode || empInfo?.code || empId),
    employeeName: String(meta.employeeName || empInfo?.name || empId),
    department: String(meta.department || empInfo?.department || 'General'),
    mode,
    fixedAmount,
    percentageRate,
    customLabel: String(meta.customLabel || 'Monthly Incentive'),
    statutoryBaseGross,
    computedIncentive,
    totalPackageGross: Math.round(statutoryBaseGross + computedIncentive),
    excludeFromPfEsi: meta.excludeFromPfEsi !== false,
    active: String(row.status || 'APPROVED').toUpperCase() === 'APPROVED',
    effectiveFrom: String(meta.effectiveFrom || '2026-11-01'),
    remarks: String(meta.remarks || ''),
    updatedAt: String(row.updated_at || row.created_at || new Date().toISOString()),
  };
}

export const incentiveService = {
  getPlans(orgId: string): EmployeeIncentivePlan[] {
    return plansCache.get(orgId) || [];
  },

  async fetchPlansFromSupabase(
    orgId: string,
    empLookup?: Map<string, { code: string; name: string; department: string; gross: number }>,
  ): Promise<EmployeeIncentivePlan[]> {
    if (!isSupabaseEnabled || !orgId) {
      plansCache.set(orgId, []);
      return [];
    }
    const db = getDb();
    const { data, error } = await db
      .from('payroll_adjustments')
      .select('id, organization_id, employee_id, adjustment_type, amount, reason, status, created_at, updated_at')
      .eq('organization_id', orgId)
      .eq('adjustment_type', 'BONUS_ADJUSTMENT')
      .like('reason', `${INCENTIVE_PREFIX}%`)
      .order('updated_at', { ascending: false });

    if (error) {
      throw new Error(error.message || 'Failed to load incentive plans from Supabase');
    }

    const parsed = (Array.isArray(data) ? data : [])
      .map((row) => parseAdjustmentRow(row as Record<string, unknown>, empLookup))
      .filter((p): p is EmployeeIncentivePlan => p !== null);

    plansCache.set(orgId, parsed);
    return parsed;
  },

  async upsertPlan(
    orgId: string,
    input: Omit<EmployeeIncentivePlan, 'id' | 'organizationId' | 'computedIncentive' | 'totalPackageGross' | 'updatedAt'> & {
      id?: string;
    },
    empLookup?: Map<string, { code: string; name: string; department: string; gross: number }>,
  ): Promise<EmployeeIncentivePlan[]> {
    if (!isSupabaseEnabled) {
      throw new Error('Supabase is not enabled.');
    }
    const db = getDb();
    const computedIncentive = computeIncentiveAmount(
      input.mode,
      input.statutoryBaseGross,
      input.fixedAmount,
      input.percentageRate,
    );
    const existing = this.getPlans(orgId).find(
      (p) => p.id === input.id || p.employeeId === input.employeeId || p.employeeCode.toUpperCase() === input.employeeCode.toUpperCase(),
    );
    const recordId = input.id || existing?.id || generateUuid();
    const now = new Date().toISOString();
    const reason = `${INCENTIVE_PREFIX}${JSON.stringify({
      employeeCode: input.employeeCode,
      employeeName: input.employeeName,
      department: input.department || 'General',
      mode: input.mode,
      fixedAmount: input.fixedAmount,
      percentageRate: input.percentageRate,
      customLabel: input.customLabel || 'Monthly Incentive',
      statutoryBaseGross: input.statutoryBaseGross,
      excludeFromPfEsi: input.excludeFromPfEsi,
      effectiveFrom: input.effectiveFrom,
      remarks: input.remarks || '',
    })}`;

    const { error } = await db
      .from('payroll_adjustments')
      .upsert(
        {
          id: recordId,
          organization_id: orgId,
          employee_id: input.employeeId,
          adjustment_type: 'BONUS_ADJUSTMENT',
          amount: computedIncentive,
          reason,
          status: input.active ? 'APPROVED' : 'CANCELLED',
          updated_at: now,
        },
        { onConflict: 'id' },
      );

    if (error) {
      throw new Error(error.message || 'Failed to save incentive plan to Supabase');
    }

    return this.fetchPlansFromSupabase(orgId, empLookup);
  },

  async deletePlan(
    orgId: string,
    id: string,
    empLookup?: Map<string, { code: string; name: string; department: string; gross: number }>,
  ): Promise<EmployeeIncentivePlan[]> {
    if (!isSupabaseEnabled) {
      throw new Error('Supabase is not enabled.');
    }
    const db = getDb();
    const { error } = await db.from('payroll_adjustments').delete().eq('id', id).eq('organization_id', orgId);
    if (error) {
      throw new Error(error.message || 'Failed to delete incentive plan');
    }
    return this.fetchPlansFromSupabase(orgId, empLookup);
  },

  async togglePlanActive(
    orgId: string,
    plan: EmployeeIncentivePlan,
    empLookup?: Map<string, { code: string; name: string; department: string; gross: number }>,
  ): Promise<EmployeeIncentivePlan[]> {
    if (!isSupabaseEnabled) {
      throw new Error('Supabase is not enabled.');
    }
    const db = getDb();
    const nextStatus = plan.active ? 'CANCELLED' : 'APPROVED';
    const { error } = await db
      .from('payroll_adjustments')
      .update({ status: nextStatus, updated_at: new Date().toISOString() })
      .eq('id', plan.id)
      .eq('organization_id', orgId);
    if (error) {
      throw new Error(error.message || 'Failed to update incentive status');
    }
    return this.fetchPlansFromSupabase(orgId, empLookup);
  },

  getEmployeeIncentiveForPayroll(
    orgId: string,
    employeeCode: string,
    fallbackGross = 0,
  ): {
    incentiveAmount: number;
    statutoryBaseGross: number;
    excludeFromPfEsi: boolean;
    plan: EmployeeIncentivePlan | null;
  } {
    const plan = this.getPlans(orgId).find(
      (p) => p.active && p.employeeCode.toUpperCase() === employeeCode.toUpperCase(),
    );
    if (!plan) {
      return {
        incentiveAmount: 0,
        statutoryBaseGross: fallbackGross,
        excludeFromPfEsi: true,
        plan: null,
      };
    }
    const base = plan.statutoryBaseGross > 0 ? plan.statutoryBaseGross : fallbackGross;
    const incentiveAmount = computeIncentiveAmount(
      plan.mode,
      base,
      plan.fixedAmount,
      plan.percentageRate,
    );
    return {
      incentiveAmount,
      statutoryBaseGross: base,
      excludeFromPfEsi: plan.excludeFromPfEsi,
      plan,
    };
  },
};
