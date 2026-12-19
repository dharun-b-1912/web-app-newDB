import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Award,
  CheckCircle2,
  Edit3,
  Loader2,
  Percent,
  Plus,
  Radio,
  RefreshCw,
  Search,
  ShieldCheck,
  Sliders,
  Trash2,
  Wallet,
} from 'lucide-react';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { Modal } from '../../../components/ui/Modal';
import { useToast } from '../../../components/ui/Toast';
import { useTenant } from '../../../hooks/useTenant';
import { getActiveOrgId } from '../../../services/api';
import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../../lib/supabase';
import {
  computeIncentiveAmount,
  EmployeeIncentivePlan,
  IncentiveCalculationMode,
  incentiveService,
} from '../../../services/payroll/incentiveService';
import { cn } from '../../../lib/utils';

interface LiveEmployeeSalary {
  id: string;
  employeeCode: string;
  name: string;
  department: string;
  assignedGross: number;
}

const MODE_LABELS: Record<IncentiveCalculationMode, string> = {
  FIXED: 'Fixed Amount',
  PERCENTAGE: 'Percentage (%)',
  CUSTOM: 'Custom Amount',
};

export const IncentivesView: React.FC = () => {
  const { showToast } = useToast();
  const { organization } = useTenant();
  const orgId = organization?.id || getActiveOrgId();

  const [plans, setPlans] = useState<EmployeeIncentivePlan[]>([]);
  const [employees, setEmployees] = useState<LiveEmployeeSalary[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isSaving, setIsSaving] = useState<boolean>(false);
  const [realtimeStatus, setRealtimeStatus] = useState<'LIVE' | 'CONNECTING' | 'ERROR'>('CONNECTING');
  const [loadError, setLoadError] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [modeFilter, setModeFilter] = useState<'ALL' | IncentiveCalculationMode>('ALL');

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [mode, setMode] = useState<IncentiveCalculationMode>('FIXED');
  const [statutoryBaseGross, setStatutoryBaseGross] = useState<number>(0);
  const [fixedAmount, setFixedAmount] = useState<number>(0);
  const [percentageRate, setPercentageRate] = useState<number>(10);
  const [customLabel, setCustomLabel] = useState<string>('Monthly Incentive');
  const [excludeFromPfEsi, setExcludeFromPfEsi] = useState<boolean>(true);
  const [effectiveFrom, setEffectiveFrom] = useState<string>('2026-11-01');
  const [remarks, setRemarks] = useState<string>('');

  const loadRealtimeData = useCallback(async () => {
    if (!isSupabaseEnabled || !orgId) {
      setLoadError('Supabase connection or active organization is not configured.');
      setIsLoading(false);
      return;
    }

    const db = supabaseAdmin || supabase;
    setLoadError(null);

    try {
      const [empRes, deptRes, salRes] = await Promise.all([
        db
          .from('employees')
          .select('id, employee_code, first_name, last_name, display_name, department_id, employment_status')
          .eq('organization_id', orgId)
          .order('employee_code', { ascending: true }),
        db
          .from('departments')
          .select('id, name')
          .eq('organization_id', orgId),
        db
          .from('employee_salary_assignments')
          .select('employee_id, monthly_gross, is_active')
          .eq('organization_id', orgId)
          .eq('is_active', true),
      ]);

      if (empRes.error) throw new Error(empRes.error.message);
      if (salRes.error) throw new Error(salRes.error.message);

      const deptNameById = new Map<string, string>();
      for (const d of deptRes.data || []) {
        deptNameById.set(String(d.id), String(d.name || 'General'));
      }

      const grossByEmpId = new Map<string, number>();
      for (const s of salRes.data || []) {
        grossByEmpId.set(String(s.employee_id), Number(s.monthly_gross || 0));
      }

      const empLookup = new Map<string, { code: string; name: string; department: string; gross: number }>();
      const empList: LiveEmployeeSalary[] = (empRes.data || []).map((e: Record<string, unknown>) => {
        const id = String(e.id);
        const code = String(e.employee_code || '');
        const fullName = String(
          e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || code,
        );
        const dept = deptNameById.get(String(e.department_id || '')) || 'General';
        const gross = grossByEmpId.get(id) || 0;
        empLookup.set(id, { code, name: fullName, department: dept, gross });
        return { id, employeeCode: code, name: fullName, department: dept, assignedGross: gross };
      });

      setEmployees(empList);
      if (empList.length > 0 && !selectedEmpId) {
        setSelectedEmpId(empList[0].id);
      }

      const livePlans = await incentiveService.fetchPlansFromSupabase(orgId, empLookup);
      setPlans(livePlans);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to load realtime data from Supabase';
      setLoadError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [orgId, selectedEmpId]);

  useEffect(() => {
    setIsLoading(true);
    loadRealtimeData();

    if (!isSupabaseEnabled || !orgId) return;

    const channel = supabase
      .channel(`incentives-realtime-${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'payroll_adjustments', filter: `organization_id=eq.${orgId}` },
        () => {
          loadRealtimeData();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'employee_salary_assignments', filter: `organization_id=eq.${orgId}` },
        () => {
          loadRealtimeData();
        },
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'employees', filter: `organization_id=eq.${orgId}` },
        () => {
          loadRealtimeData();
        },
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') setRealtimeStatus('LIVE');
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setRealtimeStatus('ERROR');
        else setRealtimeStatus('CONNECTING');
      });

    return () => {
      supabase.removeChannel(channel);
    };
  }, [orgId, loadRealtimeData]);

  const empLookupMap = useMemo(() => {
    const map = new Map<string, { code: string; name: string; department: string; gross: number }>();
    for (const e of employees) {
      map.set(e.id, { code: e.employeeCode, name: e.name, department: e.department, gross: e.assignedGross });
    }
    return map;
  }, [employees]);

  const filteredPlans = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return plans.filter((p) => {
      if (modeFilter !== 'ALL' && p.mode !== modeFilter) return false;
      if (!q) return true;
      return (
        p.employeeName.toLowerCase().includes(q) ||
        p.employeeCode.toLowerCase().includes(q) ||
        (p.department || '').toLowerCase().includes(q) ||
        (p.customLabel || '').toLowerCase().includes(q)
      );
    });
  }, [plans, searchQuery, modeFilter]);

  const summary = useMemo(() => {
    const activePlans = plans.filter((p) => p.active);
    const totalIncentive = activePlans.reduce((acc, p) => acc + p.computedIncentive, 0);
    const totalStatGross = activePlans.reduce((acc, p) => acc + p.statutoryBaseGross, 0);
    const pfExcludedCount = activePlans.filter((p) => p.excludeFromPfEsi).length;
    return {
      activeCount: activePlans.length,
      totalIncentive,
      totalStatGross,
      pfExcludedCount,
    };
  }, [plans]);

  const previewIncentive = useMemo(
    () => computeIncentiveAmount(mode, statutoryBaseGross, fixedAmount, percentageRate),
    [mode, statutoryBaseGross, fixedAmount, percentageRate],
  );

  const openCreateModal = () => {
    if (employees.length === 0) {
      showToast('No employees found in Supabase for this organization.', 'error');
      return;
    }
    const firstEmp = employees[0];
    setEditingId(null);
    setSelectedEmpId(firstEmp.id);
    setMode('FIXED');
    setStatutoryBaseGross(firstEmp.assignedGross);
    setFixedAmount(0);
    setPercentageRate(10);
    setCustomLabel('Monthly Incentive');
    setExcludeFromPfEsi(true);
    setEffectiveFrom('2026-11-01');
    setRemarks('');
    setIsModalOpen(true);
  };

  const openEditModal = (plan: EmployeeIncentivePlan) => {
    setEditingId(plan.id);
    setSelectedEmpId(plan.employeeId);
    setMode(plan.mode);
    setStatutoryBaseGross(plan.statutoryBaseGross);
    setFixedAmount(plan.fixedAmount);
    setPercentageRate(plan.percentageRate);
    setCustomLabel(plan.customLabel || 'Monthly Incentive');
    setExcludeFromPfEsi(plan.excludeFromPfEsi);
    setEffectiveFrom(plan.effectiveFrom || '2026-11-01');
    setRemarks(plan.remarks || '');
    setIsModalOpen(true);
  };

  const handleEmployeeChange = (empId: string) => {
    setSelectedEmpId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (emp && !editingId) {
      setStatutoryBaseGross(emp.assignedGross);
    }
  };

  const handleSave = async () => {
    const emp = employees.find((e) => e.id === selectedEmpId);
    if (!emp) {
      showToast('Please select a valid employee.', 'error');
      return;
    }

    setIsSaving(true);
    try {
      const updated = await incentiveService.upsertPlan(
        orgId,
        {
          id: editingId || undefined,
          employeeId: emp.id,
          employeeCode: emp.employeeCode,
          employeeName: emp.name,
          department: emp.department,
          mode,
          fixedAmount: mode === 'PERCENTAGE' ? 0 : Number(fixedAmount) || 0,
          percentageRate: mode === 'PERCENTAGE' ? Number(percentageRate) || 0 : 0,
          customLabel: customLabel.trim() || MODE_LABELS[mode],
          statutoryBaseGross: Number(statutoryBaseGross) || 0,
          excludeFromPfEsi,
          active: true,
          effectiveFrom,
          remarks: remarks.trim(),
        },
        empLookupMap,
      );
      setPlans(updated);
      setIsModalOpen(false);
      showToast(`Incentive saved in Supabase for ${emp.name} (${emp.employeeCode}).`, 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to save incentive', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (plan: EmployeeIncentivePlan) => {
    try {
      const updated = await incentiveService.deletePlan(orgId, plan.id, empLookupMap);
      setPlans(updated);
      showToast(`Removed incentive rule for ${plan.employeeName}.`, 'info');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to delete incentive', 'error');
    }
  };

  const handleToggle = async (plan: EmployeeIncentivePlan) => {
    try {
      const updated = await incentiveService.togglePlanActive(orgId, plan, empLookupMap);
      setPlans(updated);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to update status', 'error');
    }
  };

  return (
    <div className="space-y-4">
      {/* Header Banner */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <Award className="w-5 h-5 text-[#07563D]" />
            <h2 className="text-lg font-black text-gray-900">Incentive & Commission Master</h2>
            <span
              className={cn(
                'inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold border',
                realtimeStatus === 'LIVE'
                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                  : realtimeStatus === 'ERROR'
                  ? 'bg-red-50 text-red-700 border-red-200'
                  : 'bg-amber-50 text-amber-800 border-amber-200',
              )}
            >
              <Radio className="w-3 h-3" />
              {realtimeStatus === 'LIVE' ? 'Supabase Realtime Live' : realtimeStatus}
            </span>
          </div>
          <p className="text-xs text-gray-500">
            Live employee-wise Fixed, Percentage (%), and Custom incentives synced directly with Supabase salary & payroll records. PF & ESI exclude incentives when enabled.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => loadRealtimeData()}
            className="font-semibold"
          >
            <RefreshCw className={cn('w-3.5 h-3.5 mr-1', isLoading && 'animate-spin')} />
            Refresh
          </Button>
          <Button
            size="sm"
            variant="primary"
            onClick={openCreateModal}
            className="bg-[#07563D] hover:bg-[#064e37] text-white font-bold"
          >
            <Plus className="w-4 h-4 mr-1.5" /> Add Employee Incentive
          </Button>
        </div>
      </div>

      {loadError && (
        <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-800 font-semibold">
          Supabase Sync Error: {loadError}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-gray-500 font-semibold">
            <span>Active Incentive Staff</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-gray-900">{summary.activeCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">{employees.length} total live employees</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-gray-500 font-semibold">
            <span>Total Monthly Incentives</span>
            <Wallet className="w-4 h-4 text-[#07563D]" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-[#07563D] font-mono">
            ₹ {summary.totalIncentive.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">Added to Gross & Net Payable</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-gray-500 font-semibold">
            <span>Statutory Base Gross</span>
            <Sliders className="w-4 h-4 text-blue-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-gray-900 font-mono">
            ₹ {summary.totalStatGross.toLocaleString('en-IN')}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">Used for PF & ESI Wage Base</div>
        </div>

        <div className="bg-white p-4 rounded-xl border border-gray-200/80 shadow-2xs">
          <div className="flex items-center justify-between text-xs text-gray-500 font-semibold">
            <span>PF & ESI Excluded</span>
            <ShieldCheck className="w-4 h-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-black text-amber-700">{summary.pfExcludedCount}</div>
          <div className="text-[11px] text-gray-400 mt-0.5">Incentive excluded from PF/ESI</div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white p-5 rounded-2xl border border-gray-200/80 shadow-2xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search employee name, code, or label..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-gray-50 border border-gray-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-emerald-500/30"
            />
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {(['ALL', 'FIXED', 'PERCENTAGE', 'CUSTOM'] as const).map((m) => (
              <button
                key={m}
                onClick={() => setModeFilter(m)}
                className={cn(
                  'px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer',
                  modeFilter === m
                    ? 'bg-[#07563D] text-white'
                    : 'bg-gray-100 text-gray-600 hover:bg-gray-200',
                )}
              >
                {m === 'ALL' ? 'All Modes' : MODE_LABELS[m]}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-gray-50 text-gray-600 font-semibold border-b border-gray-200">
              <tr>
                <th className="p-3">Employee</th>
                <th className="p-3">Calculation Mode</th>
                <th className="p-3">Statutory Base Gross</th>
                <th className="p-3">Incentive Amount</th>
                <th className="p-3">Total Package</th>
                <th className="p-3">PF / ESI Rule</th>
                <th className="p-3">Status</th>
                <th className="p-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {isLoading ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-gray-500">
                    <Loader2 className="w-5 h-5 animate-spin inline mr-2 text-[#07563D]" />
                    Loading live salary & incentive records from Supabase...
                  </td>
                </tr>
              ) : filteredPlans.length === 0 ? (
                <tr>
                  <td colSpan={8} className="p-8 text-center text-gray-400">
                    No incentive rules found in Supabase for this organization. Click <strong>Add Employee Incentive</strong> to create one.
                  </td>
                </tr>
              ) : (
                filteredPlans.map((plan) => (
                  <tr key={plan.id} className="hover:bg-gray-50/70">
                    <td className="p-3">
                      <div className="font-bold text-gray-900">{plan.employeeName}</div>
                      <div className="text-[11px] text-gray-500 font-mono">
                        {plan.employeeCode} • {plan.department || 'General'}
                      </div>
                    </td>
                    <td className="p-3">
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 font-semibold border border-blue-200/70">
                        {plan.mode === 'PERCENTAGE' && <Percent className="w-3 h-3" />}
                        {MODE_LABELS[plan.mode]}
                        {plan.mode === 'PERCENTAGE' ? ` (${plan.percentageRate}%)` : ''}
                      </span>
                      {plan.customLabel && (
                        <div className="text-[11px] text-gray-500 mt-0.5">{plan.customLabel}</div>
                      )}
                    </td>
                    <td className="p-3 font-mono font-semibold text-gray-800">
                      ₹ {plan.statutoryBaseGross.toLocaleString('en-IN')}
                    </td>
                    <td className="p-3 font-mono font-black text-[#07563D]">
                      + ₹ {plan.computedIncentive.toLocaleString('en-IN')}
                    </td>
                    <td className="p-3 font-mono font-bold text-gray-900">
                      ₹ {plan.totalPackageGross.toLocaleString('en-IN')}
                    </td>
                    <td className="p-3">
                      {plan.excludeFromPfEsi ? (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200">
                          Excl. from PF & ESI
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded text-[10px] font-bold bg-gray-100 text-gray-700 border border-gray-200">
                          Included in Wage Base
                        </span>
                      )}
                    </td>
                    <td className="p-3">
                      <button
                        onClick={() => handleToggle(plan)}
                        className="cursor-pointer"
                        title="Toggle Active/Paused"
                      >
                        <Badge variant={plan.active ? 'emerald' : 'gray'}>
                          {plan.active ? 'Active' : 'Paused'}
                        </Badge>
                      </button>
                    </td>
                    <td className="p-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => openEditModal(plan)}
                          className="p-1.5 rounded-lg text-gray-600 hover:bg-gray-100 hover:text-gray-900 cursor-pointer"
                          title="Edit Incentive"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleDelete(plan)}
                          className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 hover:text-red-700 cursor-pointer"
                          title="Delete Incentive"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Modal */}
      {isModalOpen && (
        <Modal
          isOpen={isModalOpen}
          onClose={() => setIsModalOpen(false)}
          title={editingId ? 'Edit Employee Incentive Rule' : 'Add Employee Incentive Rule'}
        >
          <div className="space-y-3.5 text-xs">
            <div>
              <label className="block text-gray-700 font-bold mb-1">Employee (Live from Supabase)</label>
              <select
                value={selectedEmpId}
                onChange={(e) => handleEmployeeChange(e.target.value)}
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold"
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.employeeCode} — {emp.department} • ₹{emp.assignedGross.toLocaleString('en-IN')})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-gray-700 font-bold mb-1">Incentive Calculation Type</label>
              <div className="grid grid-cols-3 gap-2">
                {(['FIXED', 'PERCENTAGE', 'CUSTOM'] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMode(m)}
                    className={cn(
                      'px-3 py-2 rounded-xl border font-bold text-center cursor-pointer transition-all',
                      mode === m
                        ? 'bg-[#07563D] text-white border-[#07563D]'
                        : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100',
                    )}
                  >
                    {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Statutory Base Gross (PF/ESI Base ₹)
                </label>
                <input
                  type="number"
                  min={0}
                  value={statutoryBaseGross}
                  onChange={(e) => setStatutoryBaseGross(Number(e.target.value) || 0)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                />
              </div>

              {mode === 'PERCENTAGE' ? (
                <div>
                  <label className="block text-gray-700 font-bold mb-1">Incentive Percentage (%)</label>
                  <input
                    type="number"
                    min={0}
                    step="0.5"
                    value={percentageRate}
                    onChange={(e) => setPercentageRate(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                  />
                </div>
              ) : (
                <div>
                  <label className="block text-gray-700 font-bold mb-1">
                    {mode === 'CUSTOM' ? 'Custom Incentive Amount (₹)' : 'Fixed Incentive Amount (₹)'}
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={fixedAmount}
                    onChange={(e) => setFixedAmount(Number(e.target.value) || 0)}
                    className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl font-mono font-bold"
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-gray-700 font-bold mb-1">Incentive Label</label>
                <input
                  type="text"
                  value={customLabel}
                  onChange={(e) => setCustomLabel(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
              <div>
                <label className="block text-gray-700 font-bold mb-1">Effective From</label>
                <input
                  type="date"
                  value={effectiveFrom}
                  onChange={(e) => setEffectiveFrom(e.target.value)}
                  className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
                />
              </div>
            </div>

            <label className="flex items-center gap-2.5 p-3 rounded-xl bg-amber-50/80 border border-amber-200 cursor-pointer">
              <input
                type="checkbox"
                checked={excludeFromPfEsi}
                onChange={(e) => setExcludeFromPfEsi(e.target.checked)}
                className="rounded border-amber-400 text-[#07563D]"
              />
              <div>
                <div className="font-bold text-amber-950">Exclude Incentive from PF & ESI Calculation</div>
                <div className="text-[11px] text-amber-800">
                  PF & ESI will be calculated only on Statutory Base Gross (₹ {statutoryBaseGross.toLocaleString('en-IN')}).
                </div>
              </div>
            </label>

            <div>
              <label className="block text-gray-700 font-bold mb-1">Remarks</label>
              <input
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional HR / Management note"
                className="w-full px-3 py-2 bg-gray-50 border border-gray-200 rounded-xl"
              />
            </div>

            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 flex items-center justify-between">
              <div>
                <div className="text-[11px] text-emerald-800 font-semibold">Live Package Preview</div>
                <div className="text-xs text-emerald-950 font-bold">
                  Base ₹ {statutoryBaseGross.toLocaleString('en-IN')} + Incentive ₹ {previewIncentive.toLocaleString('en-IN')}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[11px] text-emerald-800">Total Salary</div>
                <div className="text-base font-black text-[#07563D] font-mono">
                  ₹ {(statutoryBaseGross + previewIncentive).toLocaleString('en-IN')}
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="secondary" onClick={() => setIsModalOpen(false)}>
                Cancel
              </Button>
              <Button
                size="sm"
                variant="primary"
                disabled={isSaving}
                onClick={handleSave}
                className="bg-[#07563D] hover:bg-[#064e37] text-white font-bold"
              >
                {isSaving ? 'Saving...' : 'Save to Supabase'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
