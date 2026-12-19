// src/features/attendance/subviews/SundayLeaveRulesView.tsx
// ============================================================================
// Dedicated HR Policy Menu: Sunday Extra Pay (A/B/C), 26-Day Week, CL & LOP
// Real-time Supabase DB persistence (no hardcoded fallback or seed).
// ============================================================================

import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  CalendarCheck,
  Database,
  RefreshCw,
  Save,
  CheckCircle2,
  Users,
  Globe,
  Search,
  Sparkles,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';
import {
  SUNDAY_LEAVE_RULE_DEFINITIONS,
  SundayLeaveRuleRecord,
  SundayRuleCode,
  RuleScopeMode,
  sundayLeaveRulesService,
} from '../../../services/attendance/sundayLeaveRulesService';

interface SundayLeaveRulesViewProps {
  organizationId?: string;
}

interface RuleDraftState {
  is_active: boolean;
  scope_type: RuleScopeMode;
  selected_employee_codes: string[];
  persistedInDb: boolean;
  updated_at?: string;
}

export const SundayLeaveRulesView: React.FC<SundayLeaveRulesViewProps> = ({ organizationId }) => {
  const orgId = organizationId || getActiveOrgId();
  const [loading, setLoading] = useState(true);
  const [savingCode, setSavingCode] = useState<SundayRuleCode | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [employees, setEmployees] = useState<Array<{ id: string; employee_code: string; name: string }>>([]);
  const [empSearchByRule, setEmpSearchByRule] = useState<Record<string, string>>({});
  const [drafts, setDrafts] = useState<Record<SundayRuleCode, RuleDraftState>>(() => {
    const init = {} as Record<SundayRuleCode, RuleDraftState>;
    for (const def of SUNDAY_LEAVE_RULE_DEFINITIONS) {
      init[def.rule_code] = {
        is_active: false,
        scope_type: 'ORGANIZATION',
        selected_employee_codes: [],
        persistedInDb: false,
      };
    }
    return init;
  });

  const showToast = (msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 4000);
  };

  const loadFromDatabase = useCallback(async () => {
    if (!orgId) return;
    setLoading(true);
    setErrorMsg(null);
    try {
      const [dbRules, dbEmps] = await Promise.all([
        sundayLeaveRulesService.fetchRulesFromDb(orgId),
        sundayLeaveRulesService.fetchEmployeesForSelector(orgId),
      ]);
      setEmployees(dbEmps);

      const nextDrafts = {} as Record<SundayRuleCode, RuleDraftState>;
      for (const def of SUNDAY_LEAVE_RULE_DEFINITIONS) {
        const found = dbRules.find(r => r.rule_code === def.rule_code);
        nextDrafts[def.rule_code] = found
          ? {
              is_active: found.is_active,
              scope_type: found.scope_type,
              selected_employee_codes: found.selected_employee_codes,
              persistedInDb: true,
              updated_at: found.updated_at,
            }
          : {
              is_active: false,
              scope_type: 'ORGANIZATION',
              selected_employee_codes: [],
              persistedInDb: false,
            };
      }
      setDrafts(nextDrafts);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to load rules from database.');
    } finally {
      setLoading(false);
    }
  }, [orgId]);

  useEffect(() => {
    loadFromDatabase();
  }, [loadFromDatabase]);

  // Real-time Supabase subscription for attendance_rules
  useEffect(() => {
    if (!orgId) return;
    const channel = supabase
      .channel(`sunday-leave-rules-${orgId}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'attendance_rules', filter: `organization_id=eq.${orgId}` },
        () => {
          loadFromDatabase();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [orgId, loadFromDatabase]);

  const updateDraft = (code: SundayRuleCode, patch: Partial<RuleDraftState>) => {
    setDrafts(prev => ({
      ...prev,
      [code]: { ...prev[code], ...patch },
    }));
  };

  const toggleEmployeeForRule = (code: SundayRuleCode, empCode: string) => {
    const cur = drafts[code]?.selected_employee_codes || [];
    const exists = cur.includes(empCode);
    const next = exists ? cur.filter(c => c !== empCode) : [...cur, empCode];
    updateDraft(code, { selected_employee_codes: next });
  };

  const handleSaveRule = async (code: SundayRuleCode) => {
    const def = SUNDAY_LEAVE_RULE_DEFINITIONS.find(d => d.rule_code === code);
    const draft = drafts[code];
    if (!def || !draft || !orgId) return;

    if (draft.is_active && draft.scope_type === 'INDIVIDUAL_EMPLOYEE' && draft.selected_employee_codes.length === 0) {
      setErrorMsg(`Select at least one employee for "${def.title}" or switch scope to Overall.`);
      return;
    }

    setSavingCode(code);
    setErrorMsg(null);
    try {
      const saved = await sundayLeaveRulesService.saveRuleToDb({
        organization_id: orgId,
        rule_code: code,
        rule_name: def.title,
        description: def.summary,
        is_active: draft.is_active,
        scope_type: draft.scope_type,
        selected_employee_codes: draft.selected_employee_codes,
        configuration: def.defaultConfig,
      });
      updateDraft(code, {
        is_active: saved.is_active,
        scope_type: saved.scope_type,
        selected_employee_codes: saved.selected_employee_codes,
        persistedInDb: true,
        updated_at: saved.updated_at,
      });
      showToast(`Saved "${def.title}" to database.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to save rule.');
    } finally {
      setSavingCode(null);
    }
  };

  const handleRemoveRule = async (code: SundayRuleCode) => {
    if (!orgId) return;
    setSavingCode(code);
    setErrorMsg(null);
    try {
      await sundayLeaveRulesService.deleteRuleFromDb(orgId, code);
      updateDraft(code, {
        is_active: false,
        scope_type: 'ORGANIZATION',
        selected_employee_codes: [],
        persistedInDb: false,
        updated_at: undefined,
      });
      showToast(`Removed ${code} from database.`);
    } catch (err: any) {
      setErrorMsg(err?.message || 'Failed to remove rule.');
    } finally {
      setSavingCode(null);
    }
  };

  const activeCount = useMemo(
    () => Object.values(drafts).filter(d => d.is_active).length,
    [drafts]
  );

  return (
    <div className="space-y-6 p-4 sm:p-6 max-w-7xl mx-auto">
      {/* Header */}
      <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-3 rounded-2xl bg-emerald-50 text-[#07563D] border border-emerald-200">
            <CalendarCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-black text-slate-900 tracking-tight">
              Sunday, CL &amp; LOP Policy Rules
            </h1>
            <p className="text-xs text-slate-600 mt-0.5">
              Configure Options A, B, C, 26-Day Working Week, and Auto-CL independently — apply <strong>Overall</strong> or <strong>Selectively</strong> per employee.
            </p>
            <div className="flex flex-wrap items-center gap-2 mt-2">
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200">
                <Database className="w-3.5 h-3.5" />
                Live Database (No Fallback / No Seed)
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                Active Rules: {activeCount} / {SUNDAY_LEAVE_RULE_DEFINITIONS.length}
              </span>
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 border border-slate-200">
                Employees Loaded: {employees.length}
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={loadFromDatabase}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold hover:bg-slate-800 disabled:opacity-50 self-start md:self-center"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Reload from DB
        </button>
      </div>

      {toastMsg && (
        <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-300 text-emerald-900 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          {toastMsg}
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
          {errorMsg}
        </div>
      )}

      {/* Rules List */}
      <div className="space-y-5">
        {SUNDAY_LEAVE_RULE_DEFINITIONS.map(def => {
          const draft = drafts[def.rule_code];
          const searchTerm = (empSearchByRule[def.rule_code] || '').toLowerCase();
          const filteredEmployees = employees.filter(
            e =>
              e.employee_code.toLowerCase().includes(searchTerm) ||
              e.name.toLowerCase().includes(searchTerm)
          );
          const isSaving = savingCode === def.rule_code;

          return (
            <div
              key={def.rule_code}
              className={`bg-white rounded-2xl border transition-all shadow-xs overflow-hidden ${
                draft.is_active ? 'border-emerald-400 ring-1 ring-emerald-200' : 'border-slate-200'
              }`}
            >
              {/* Card Header */}
              <div className="p-4 sm:p-5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/60">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-slate-200 text-slate-800">
                      {def.rule_code}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200">
                      {def.badge}
                    </span>
                    {draft.persistedInDb ? (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                        Saved in DB
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">
                        Not Configured in DB
                      </span>
                    )}
                  </div>
                  <h2 className="text-base font-black text-slate-900 mt-1.5">{def.title}</h2>
                  <p className="text-xs text-slate-600 mt-0.5">{def.summary}</p>
                </div>

                {/* Enable/Disable Toggle */}
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none shrink-0 bg-white px-3.5 py-2 rounded-xl border border-slate-200">
                  <input
                    type="checkbox"
                    checked={draft.is_active}
                    onChange={e => updateDraft(def.rule_code, { is_active: e.target.checked })}
                    className="w-4 h-4 accent-[#07563D]"
                  />
                  <span className={`text-xs font-black ${draft.is_active ? 'text-emerald-700' : 'text-slate-500'}`}>
                    {draft.is_active ? 'ENABLED' : 'DISABLED'}
                  </span>
                </label>
              </div>

              <div className="p-4 sm:p-5 space-y-4">
                {/* Clear Example Scenario Box */}
                <div className="p-3.5 rounded-xl bg-amber-50/80 border border-amber-200">
                  <div className="flex items-center gap-1.5 text-[11px] font-black text-amber-900 uppercase tracking-wide">
                    <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                    {def.exampleTitle}
                  </div>
                  <p className="text-xs text-amber-950 font-medium mt-1 leading-relaxed">
                    {def.exampleText}
                  </p>
                </div>

                {/* Scope Selection: Overall vs Selective */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-slate-700 mr-1">Apply To:</span>
                    <button
                      type="button"
                      onClick={() => updateDraft(def.rule_code, { scope_type: 'ORGANIZATION' })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        draft.scope_type === 'ORGANIZATION'
                          ? 'bg-[#07563D] text-white border-[#07563D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Overall (All Employees)
                    </button>
                    <button
                      type="button"
                      onClick={() => updateDraft(def.rule_code, { scope_type: 'INDIVIDUAL_EMPLOYEE' })}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border ${
                        draft.scope_type === 'INDIVIDUAL_EMPLOYEE'
                          ? 'bg-[#07563D] text-white border-[#07563D]'
                          : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <Users className="w-3.5 h-3.5" />
                      Selective ({draft.selected_employee_codes.length} Selected)
                    </button>
                  </div>

                  <div className="flex items-center gap-2">
                    {draft.persistedInDb && (
                      <button
                        type="button"
                        onClick={() => handleRemoveRule(def.rule_code)}
                        disabled={isSaving}
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Reset
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleSaveRule(def.rule_code)}
                      disabled={isSaving}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      <Save className="w-3.5 h-3.5" />
                      {isSaving ? 'Saving...' : 'Save to Database'}
                    </button>
                  </div>
                </div>

                {/* Selective Employee Picker */}
                {draft.scope_type === 'INDIVIDUAL_EMPLOYEE' && (
                  <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 space-y-2.5">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div className="relative flex-1 max-w-xs">
                        <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          placeholder="Search code or name..."
                          value={empSearchByRule[def.rule_code] || ''}
                          onChange={e =>
                            setEmpSearchByRule(prev => ({ ...prev, [def.rule_code]: e.target.value }))
                          }
                          className="w-full pl-8 pr-3 py-1.5 text-xs bg-white border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div className="flex items-center gap-2 text-[11px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            updateDraft(def.rule_code, {
                              selected_employee_codes: employees.map(e => e.employee_code),
                            })
                          }
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                        >
                          Select All
                        </button>
                        <button
                          type="button"
                          onClick={() => updateDraft(def.rule_code, { selected_employee_codes: [] })}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-300 text-slate-700 hover:bg-slate-100"
                        >
                          Clear
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-48 overflow-y-auto pr-1">
                      {filteredEmployees.map(emp => {
                        const checked = draft.selected_employee_codes.includes(emp.employee_code);
                        return (
                          <label
                            key={emp.id}
                            className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs cursor-pointer ${
                              checked
                                ? 'bg-emerald-50 border-emerald-300 text-emerald-950 font-bold'
                                : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-100'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleEmployeeForRule(def.rule_code, emp.employee_code)}
                              className="w-3.5 h-3.5 accent-[#07563D]"
                            />
                            <span className="font-mono text-[11px] text-slate-500">{emp.employee_code}</span>
                            <span className="truncate">{emp.name}</span>
                          </label>
                        );
                      })}
                      {filteredEmployees.length === 0 && (
                        <div className="col-span-full text-xs text-slate-500 py-2 text-center">
                          No employees found in database.
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
};
