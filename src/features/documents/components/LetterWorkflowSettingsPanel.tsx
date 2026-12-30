// src/features/documents/components/LetterWorkflowSettingsPanel.tsx
// ============================================================================
// Joy PeopleHR — Letter Studio Phases 4 & 6 Settings Panel:
//   • Approval Flows (ordered steps per letter type, self-approval block,
//     optional admin disable with recorded reason)
//   • Configurable Salary Structure (with total-exceeds-CTC validation)
//   • Reference Numbering Format (Calendar vs. April–March Financial Year)
// ============================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';
import { LETTER_TYPE_OPTIONS, LetterTemplateType } from '../../../services/letters/letterTemplateService';
import { X, Save, Plus, Trash2, GitMerge, Calculator, Hash, AlertTriangle } from 'lucide-react';

interface ApprovalStep {
  order: number;
  role: string;
}

interface ApprovalFlowRow {
  letter_type: LetterTemplateType;
  approval_enabled: boolean;
  steps: ApprovalStep[];
  disabled_reason?: string;
}

interface SalaryComponent {
  key: string;
  name: string;
  calc: 'PERCENT_OF_CTC' | 'PERCENT_OF_BASIC' | 'FIXED_MONTHLY' | 'BALANCE';
  value: number;
  monthly_cap?: number;
}

const DEFAULT_FLOWS: Record<LetterTemplateType, ApprovalStep[]> = {
  OFFER: [{ order: 1, role: 'HR Head' }],
  APPOINTMENT: [{ order: 1, role: 'HR Head' }, { order: 2, role: 'MD / Director' }],
  INCENTIVE: [{ order: 1, role: 'HR Head' }, { order: 2, role: 'MD' }],
  INCREMENT: [{ order: 1, role: 'HR Head' }, { order: 2, role: 'MD' }],
  PROMOTION: [{ order: 1, role: 'HR Head' }, { order: 2, role: 'MD' }],
  EXPERIENCE: [{ order: 1, role: 'HR Head' }],
  RELIEVING: [{ order: 1, role: 'HR Head' }],
  WARNING: [{ order: 1, role: 'HR Head' }],
  CUSTOM: [{ order: 1, role: 'HR Head' }],
};

const DEFAULT_COMPONENTS: SalaryComponent[] = [
  { key: 'basic', name: 'Basic Salary', calc: 'PERCENT_OF_CTC', value: 50 },
  { key: 'hra', name: 'House Rent Allowance', calc: 'PERCENT_OF_BASIC', value: 40 },
  { key: 'pf', name: 'Employer PF Contribution', calc: 'PERCENT_OF_BASIC', value: 12, monthly_cap: 1800 },
  { key: 'special', name: 'Special Allowance', calc: 'BALANCE', value: 0 },
];

interface Props {
  orgId: string;
  refPrefix: string;
  onClose: () => void;
}

export const LetterWorkflowSettingsPanel: React.FC<Props> = ({ orgId, refPrefix, onClose }) => {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'approvals' | 'salary' | 'numbering'>('approvals');
  const [flows, setFlows] = useState<ApprovalFlowRow[]>(() =>
    LETTER_TYPE_OPTIONS.map((o) => ({
      letter_type: o.value,
      approval_enabled: true,
      steps: DEFAULT_FLOWS[o.value],
      disabled_reason: '',
    }))
  );
  const [components, setComponents] = useState<SalaryComponent[]>(DEFAULT_COMPONENTS);
  const [sampleCtc, setSampleCtc] = useState(600000);
  const [yearMode, setYearMode] = useState<'CALENDAR' | 'FINANCIAL'>('CALENDAR');
  const [formatTpl, setFormatTpl] = useState('{PREFIX}/HR/{TYPE}/{YEAR}/{SEQ}');
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (!isSupabaseEnabled || !orgId) return;
    (async () => {
      try {
        const { data: fRows } = await supabase
          .from('letter_approval_flows')
          .select('*')
          .eq('organization_id', orgId);
        if (Array.isArray(fRows) && fRows.length > 0) {
          setFlows((prev) =>
            prev.map((row) => {
              const found = fRows.find((f: any) => f.letter_type === row.letter_type);
              return found
                ? {
                    letter_type: found.letter_type,
                    approval_enabled: Boolean(found.approval_enabled),
                    steps: Array.isArray(found.steps) ? found.steps : row.steps,
                    disabled_reason: found.disabled_reason || '',
                  }
                : row;
            })
          );
        }
        const { data: sRow } = await supabase
          .from('letter_salary_structures')
          .select('*')
          .eq('organization_id', orgId)
          .eq('is_default', true)
          .maybeSingle();
        if (sRow?.components && Array.isArray(sRow.components)) {
          setComponents(sRow.components);
        }
      } catch {}
    })();
  }, [orgId]);

  const previewBreakup = useMemo(() => {
    const monthlyCtc = Math.round(sampleCtc / 12);
    const basicRow = components.find((c) => c.key === 'basic');
    const basicMonthly = basicRow
      ? basicRow.calc === 'PERCENT_OF_CTC'
        ? Math.round((monthlyCtc * basicRow.value) / 100)
        : Math.round(basicRow.value)
      : Math.round(monthlyCtc * 0.5);

    let allocated = 0;
    const rows = components.map((c) => {
      let amt = 0;
      if (c.calc === 'PERCENT_OF_CTC') amt = Math.round((monthlyCtc * c.value) / 100);
      else if (c.calc === 'PERCENT_OF_BASIC') amt = Math.round((basicMonthly * c.value) / 100);
      else if (c.calc === 'FIXED_MONTHLY') amt = Math.round(c.value);
      if (c.monthly_cap && amt > c.monthly_cap) amt = c.monthly_cap;
      if (c.calc !== 'BALANCE') allocated += amt;
      return { ...c, monthly: amt };
    });

    const exceeds = allocated > monthlyCtc;
    const balance = monthlyCtc - allocated;
    return {
      rows: rows.map((r) => (r.calc === 'BALANCE' ? { ...r, monthly: Math.max(0, balance) } : r)),
      monthlyCtc,
      allocated,
      exceeds,
    };
  }, [components, sampleCtc]);

  const handleSaveApprovals = async () => {
    setIsSaving(true);
    try {
      for (const f of flows) {
        if (!f.approval_enabled && !f.disabled_reason?.trim()) {
          showToast(`Enter a reason before disabling approval for ${f.letter_type}.`, 'error');
          setIsSaving(false);
          return;
        }
      }
      if (isSupabaseEnabled) {
        const payloads = flows.map((f) => ({
          organization_id: orgId,
          letter_type: f.letter_type,
          approval_enabled: f.approval_enabled,
          steps: f.steps,
          disabled_reason: f.disabled_reason || null,
          updated_at: new Date().toISOString(),
        }));
        const { error } = await supabase
          .from('letter_approval_flows')
          .upsert(payloads, { onConflict: 'organization_id,letter_type' });
        if (error) {
          showToast(`Save notice: ${error.message} (run Phases 4-6 SQL migration)`, 'error');
          return;
        }
      }
      showToast('Approval flows saved for your organization.');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveSalary = async () => {
    if (previewBreakup.exceeds) {
      showToast('Total components exceed 100% of CTC. Reduce percentages/fixed amounts before saving.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      if (isSupabaseEnabled) {
        const { error } = await supabase.from('letter_salary_structures').upsert(
          {
            organization_id: orgId,
            name: 'Standard CTC Structure',
            components,
            is_default: true,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'organization_id,name' }
        );
        if (error) {
          showToast(`Save notice: ${error.message} (run Phases 4-6 SQL migration)`, 'error');
          return;
        }
      }
      showToast('Salary structure saved.');
    } finally {
      setIsSaving(false);
    }
  };

  const sampleRefPreview = formatTpl
    .replace('{PREFIX}', refPrefix || 'CO')
    .replace('{TYPE}', 'OFF')
    .replace('{YEAR}', yearMode === 'FINANCIAL' ? '2026-27' : String(new Date().getFullYear()))
    .replace('{SEQ}', '001');

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/70 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="h-12 bg-[#07563D] text-white px-4 flex items-center justify-between shrink-0">
          <span className="text-sm font-extrabold">Letter Workflow, Numbering & Salary Structure</span>
          <button type="button" onClick={onClose} className="p-1.5 hover:bg-white/15 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 p-3 border-b border-slate-200 bg-slate-50 shrink-0">
          {[
            { id: 'approvals', label: 'Approval Flows', icon: GitMerge },
            { id: 'salary', label: 'Salary Structure', icon: Calculator },
            { id: 'numbering', label: 'Numbering Format', icon: Hash },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id as any)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border ${
                tab === t.id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              <t.icon className="w-3.5 h-3.5" /> {t.label}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-3 text-xs">
          {tab === 'approvals' && (
            <>
              <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
                <strong>Policy:</strong> A person cannot approve a letter about themselves. Any edit after an approval restarts approval. If your org has only one admin, you may turn approval off with a recorded reason.
              </div>
              <div className="space-y-2">
                {flows.map((f, idx) => (
                  <div key={f.letter_type} className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-slate-900">{f.letter_type}</span>
                      <label className="inline-flex items-center gap-1.5 font-semibold text-slate-700">
                        <input
                          type="checkbox"
                          checked={f.approval_enabled}
                          onChange={(e) => {
                            const next = [...flows];
                            next[idx] = { ...f, approval_enabled: e.target.checked };
                            setFlows(next);
                          }}
                        />
                        Approval Required
                      </label>
                    </div>
                    {f.approval_enabled ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {f.steps.map((s, sIdx) => (
                          <span key={sIdx} className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 font-semibold">
                            {sIdx + 1}.
                            <input
                              value={s.role}
                              onChange={(e) => {
                                const next = [...flows];
                                const nextSteps = [...f.steps];
                                nextSteps[sIdx] = { ...s, role: e.target.value };
                                next[idx] = { ...f, steps: nextSteps };
                                setFlows(next);
                              }}
                              className="bg-transparent w-28 outline-none"
                            />
                            {f.steps.length > 1 && (
                              <button
                                type="button"
                                onClick={() => {
                                  const next = [...flows];
                                  next[idx] = { ...f, steps: f.steps.filter((_, i) => i !== sIdx).map((st, i) => ({ ...st, order: i + 1 })) };
                                  setFlows(next);
                                }}
                              >
                                <Trash2 className="w-3 h-3 text-red-500" />
                              </button>
                            )}
                          </span>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const next = [...flows];
                            next[idx] = { ...f, steps: [...f.steps, { order: f.steps.length + 1, role: 'Director' }] };
                            setFlows(next);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-dashed border-slate-300 text-slate-600 hover:bg-slate-50"
                        >
                          <Plus className="w-3 h-3" /> Step
                        </button>
                      </div>
                    ) : (
                      <input
                        value={f.disabled_reason || ''}
                        onChange={(e) => {
                          const next = [...flows];
                          next[idx] = { ...f, disabled_reason: e.target.value };
                          setFlows(next);
                        }}
                        placeholder="Mandatory reason for disabling approval (audited)..."
                        className="w-full p-2 border border-amber-300 bg-amber-50 rounded-lg"
                      />
                    )}
                  </div>
                ))}
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={handleSaveApprovals} disabled={isSaving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#07563D] text-white font-bold">
                  <Save className="w-3.5 h-3.5" /> {isSaving ? 'Saving...' : 'Save Approval Flows'}
                </button>
              </div>
            </>
          )}

          {tab === 'salary' && (
            <div className="space-y-3">
              {previewBreakup.exceeds && (
                <div className="p-2.5 rounded-xl bg-red-50 border border-red-200 text-red-800 flex items-center gap-2 font-semibold">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Total allocated components exceed monthly CTC (₹{previewBreakup.allocated.toLocaleString('en-IN')} &gt; ₹{previewBreakup.monthlyCtc.toLocaleString('en-IN')}).
                </div>
              )}
              <div className="space-y-2">
                {components.map((c, idx) => (
                  <div key={c.key} className="grid grid-cols-12 gap-2 items-center p-2.5 rounded-xl border border-slate-200 bg-white">
                    <input value={c.name} onChange={(e) => { const n = [...components]; n[idx] = { ...c, name: e.target.value }; setComponents(n); }} className="col-span-4 p-1.5 border border-slate-300 rounded-lg font-semibold" />
                    <select value={c.calc} onChange={(e) => { const n = [...components]; n[idx] = { ...c, calc: e.target.value as any }; setComponents(n); }} className="col-span-4 p-1.5 border border-slate-300 rounded-lg">
                      <option value="PERCENT_OF_CTC">% of CTC</option>
                      <option value="PERCENT_OF_BASIC">% of Basic</option>
                      <option value="FIXED_MONTHLY">Fixed Monthly (₹)</option>
                      <option value="BALANCE">Balance (Remainder)</option>
                    </select>
                    <input type="number" disabled={c.calc === 'BALANCE'} value={c.value} onChange={(e) => { const n = [...components]; n[idx] = { ...c, value: Number(e.target.value) || 0 }; setComponents(n); }} className="col-span-2 p-1.5 border border-slate-300 rounded-lg text-right" />
                    <input type="number" placeholder="Cap ₹" value={c.monthly_cap || ''} onChange={(e) => { const n = [...components]; n[idx] = { ...c, monthly_cap: Number(e.target.value) || undefined }; setComponents(n); }} className="col-span-2 p-1.5 border border-slate-300 rounded-lg text-right" />
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-800">Live Sample Breakup</span>
                  <input type="number" value={sampleCtc} onChange={(e) => setSampleCtc(Number(e.target.value) || 0)} className="w-32 p-1 border border-slate-300 rounded-lg text-right font-bold bg-white" />
                </div>
                {previewBreakup.rows.map((r) => (
                  <div key={r.key} className="flex justify-between text-[11px]">
                    <span>{r.name}</span>
                    <span className="font-mono font-bold">₹{r.monthly.toLocaleString('en-IN')}/mo · ₹{(r.monthly * 12).toLocaleString('en-IN')}/yr</span>
                  </div>
                ))}
              </div>

              <div className="flex justify-end">
                <button type="button" onClick={handleSaveSalary} disabled={isSaving} className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#07563D] text-white font-bold">
                  <Save className="w-3.5 h-3.5" /> {isSaving ? 'Saving...' : 'Save Salary Structure'}
                </button>
              </div>
            </div>
          )}

          {tab === 'numbering' && (
            <div className="space-y-3 max-w-lg">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Reference Number Format</label>
                <input value={formatTpl} onChange={(e) => setFormatTpl(e.target.value)} className="w-full p-2 border border-slate-300 rounded-lg font-mono" />
                <p className="text-[11px] text-slate-500 mt-1">Tokens: <code>{'{PREFIX}'}</code>, <code>{'{TYPE}'}</code>, <code>{'{YEAR}'}</code>, <code>{'{SEQ}'}</code> (assigned atomically by server at issue time).</p>
              </div>
              <div>
                <label className="block font-bold text-slate-700 mb-1">Year Reset Cycle</label>
                <select value={yearMode} onChange={(e) => setYearMode(e.target.value as any)} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                  <option value="CALENDAR">Calendar Year (Jan – Dec)</option>
                  <option value="FINANCIAL">Financial Year (Apr – Mar)</option>
                </select>
              </div>
              <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900">
                Sample generated reference: <strong className="font-mono">{sampleRefPreview}</strong>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
