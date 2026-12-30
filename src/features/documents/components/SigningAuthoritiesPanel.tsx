// src/features/documents/components/SigningAuthoritiesPanel.tsx
// ============================================================================
// Joy PeopleHR — Letter Studio Phase 2: Signing Authorities Management
// Strictly org-isolated. Signature images are stored privately in
// `company-letter-assets` and NEVER rendered on draft/preview letters.
// ============================================================================

import React, { useEffect, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';
import { LetterTemplateType, LETTER_TYPE_OPTIONS } from '../../../services/letters/letterTemplateService';
import { uploadLetterAssetToBucket } from '../../../services/letters/hrLetterStudioEngine';
import {
  SigningAuthority,
  isAuthorityValid,
  signingAuthorityService,
} from '../../../services/letters/signingAuthorityService';
import { X, Plus, Save, Upload, ShieldCheck, Ban, CheckCircle2, Edit3 } from 'lucide-react';

interface SigningAuthoritiesPanelProps {
  orgId: string;
  onClose: () => void;
  onUpdated?: (authorities: SigningAuthority[]) => void;
}

interface EmpOption {
  id: string;
  employee_code: string;
  display_name: string;
  user_id?: string | null;
}

export const SigningAuthoritiesPanel: React.FC<SigningAuthoritiesPanelProps> = ({
  orgId,
  onClose,
  onUpdated,
}) => {
  const { showToast } = useToast();
  const [authorities, setAuthorities] = useState<SigningAuthority[]>([]);
  const [employees, setEmployees] = useState<EmpOption[]>([]);
  const [editing, setEditing] = useState<Partial<SigningAuthority> | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [fromDb, setFromDb] = useState(true);

  const load = async () => {
    const res = await signingAuthorityService.fetchAll(orgId);
    setAuthorities(res.authorities);
    setFromDb(res.fromDb);
    if (onUpdated) onUpdated(res.authorities);

    if (isSupabaseEnabled && orgId) {
      const { data } = await supabase
        .from('employees')
        .select('id, employee_code, display_name, user_id')
        .eq('organization_id', orgId)
        .is('deleted_at', null)
        .order('display_name', { ascending: true });
      setEmployees((data || []) as EmpOption[]);
    }
  };

  useEffect(() => {
    load();
  }, [orgId]);

  const handleNew = () => {
    setConsentChecked(false);
    setEditing({
      organization_id: orgId,
      display_name: '',
      designation: 'HR Head',
      allowed_letter_types: LETTER_TYPE_OPTIONS.map((o) => o.value),
      default_for_types: [],
      is_active: true,
    });
  };

  const toggleType = (field: 'allowed_letter_types' | 'default_for_types', t: LetterTemplateType) => {
    if (!editing) return;
    const curr = new Set(editing[field] || []);
    if (curr.has(t)) curr.delete(t);
    else curr.add(t);
    setEditing({ ...editing, [field]: Array.from(curr) });
  };

  const handleSigUpload = async (file?: File) => {
    if (!file || !editing) return;
    if (!consentChecked) {
      showToast('Please confirm recorded consent before uploading a signature image.', 'error');
      return;
    }
    setIsUploading(true);
    try {
      const up = await uploadLetterAssetToBucket(orgId, 'signature', file);
      setEditing({
        ...editing,
        signature_storage_path: up.storagePath,
        consent_recorded_by: 'Admin (UI Consent)',
        consent_recorded_at: new Date().toISOString(),
      });
      showToast('Signature uploaded privately to company-letter-assets.');
    } catch (err: any) {
      showToast(err.message || 'Signature upload failed.', 'error');
    } finally {
      setIsUploading(false);
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.display_name?.trim() || !editing.designation?.trim()) {
      showToast('Display name and designation are required.', 'error');
      return;
    }
    if (!editing.allowed_letter_types?.length) {
      showToast('Select at least one letter type this authority may sign.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const res = await signingAuthorityService.save({
        ...editing,
        organization_id: orgId,
        display_name: editing.display_name!,
        designation: editing.designation!,
        allowed_letter_types: editing.allowed_letter_types!,
        default_for_types: editing.default_for_types || [],
      });
      showToast(
        res.savedToDb
          ? `Saved signing authority "${res.saved.display_name}".`
          : `Saved locally (${res.error || 'run Phase 2 SQL migration'}).`
      );
      setEditing(null);
      await load();
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggle = async (a: SigningAuthority) => {
    await signingAuthorityService.toggleActive(a.id, orgId, !a.is_active);
    showToast(`${a.display_name} ${a.is_active ? 'deactivated' : 'activated'}.`);
    await load();
  };

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/70 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="h-12 bg-[#07563D] text-white px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <ShieldCheck className="w-4 h-4 text-emerald-200" />
            <span>Signing Authorities (Private Signatures)</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNew}
              className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg bg-white text-[#07563D] hover:bg-emerald-50"
            >
              <Plus className="w-3.5 h-3.5" /> Add Authority
            </button>
            <button type="button" onClick={onClose} className="p-1.5 hover:bg-white/15 rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3 text-xs">
          <div className="p-2.5 rounded-xl bg-blue-50 border border-blue-200 text-blue-900">
            <strong>Security rule:</strong> Signatures are stored privately in <code>company-letter-assets</code> and appear <strong>only after that person approves the letter</strong>. Drafts and previews always show a blank signature space.
          </div>

          {!fromDb && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              Run <code>supabase/migrations/20261230_letter_studio_phase2_signing_authorities.sql</code> in Supabase SQL Editor to persist across all HR logins.
            </div>
          )}

          {authorities.length === 0 ? (
            <div className="text-center py-10 text-slate-500">
              No signing authorities configured yet. Click <strong>Add Authority</strong> to add HR Head, Manager, or Director.
            </div>
          ) : (
            <div className="space-y-2">
              {authorities.map((a) => {
                const valid = isAuthorityValid(a);
                return (
                  <div key={a.id} className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-bold text-slate-900 text-sm">{a.display_name}</span>
                        <span className="text-slate-500 font-medium">— {a.designation}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${valid ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                          {!a.is_active ? 'INACTIVE' : valid ? 'VALID' : 'EXPIRED'}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 mt-1">
                        Can sign: <strong>{a.allowed_letter_types.join(', ')}</strong>
                        {a.signature_storage_path && <span className="ml-2 text-emerald-700 font-semibold">• Private signature on file</span>}
                        {(a.valid_from || a.valid_to) && <span className="ml-2">• Valid: {a.valid_from || '∞'} → {a.valid_to || '∞'}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => { setConsentChecked(Boolean(a.consent_recorded_at)); setEditing(a); }} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold">
                        <Edit3 className="w-3.5 h-3.5" /> Edit
                      </button>
                      <button type="button" onClick={() => handleToggle(a)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold">
                        {a.is_active ? <Ban className="w-3.5 h-3.5 text-red-600" /> : <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />}
                        {a.is_active ? 'Deactivate' : 'Activate'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {editing && (
            <div className="mt-4 p-4 rounded-2xl border-2 border-[#07563D]/30 bg-slate-50 space-y-3">
              <div className="font-extrabold text-sm text-slate-900">
                {editing.id ? 'Edit Signing Authority' : 'New Signing Authority'}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-0.5">Link Employee</label>
                  <select
                    value={editing.employee_id || ''}
                    onChange={(e) => {
                      const emp = employees.find((x) => x.id === e.target.value);
                      setEditing({
                        ...editing,
                        employee_id: e.target.value || null,
                        user_profile_id: emp?.user_id || null,
                        display_name: emp ? emp.display_name : editing.display_name,
                      });
                    }}
                    className="w-full p-2 border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">— Optional link —</option>
                    {employees.map((e) => (
                      <option key={e.id} value={e.id}>{e.employee_code} — {e.display_name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-0.5">Display Name *</label>
                  <input value={editing.display_name || ''} onChange={(e) => setEditing({ ...editing, display_name: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-0.5">Designation *</label>
                  <input value={editing.designation || ''} onChange={(e) => setEditing({ ...editing, designation: e.target.value })} placeholder="HR Head / Director / MD" className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-0.5">Valid From</label>
                  <input type="date" value={editing.valid_from || ''} onChange={(e) => setEditing({ ...editing, valid_from: e.target.value || null })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-0.5">Valid To</label>
                  <input type="date" value={editing.valid_to || ''} onChange={(e) => setEditing({ ...editing, valid_to: e.target.value || null })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                </div>
              </div>

              <div>
                <div className="font-bold text-slate-700 mb-1">Letter Types Allowed to Sign</div>
                <div className="flex flex-wrap gap-1.5">
                  {LETTER_TYPE_OPTIONS.map((o) => {
                    const active = editing.allowed_letter_types?.includes(o.value);
                    return (
                      <button
                        key={o.value}
                        type="button"
                        onClick={() => toggleType('allowed_letter_types', o.value)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-bold border ${active ? 'bg-[#07563D] text-white border-[#07563D]' : 'bg-white text-slate-600 border-slate-300'}`}
                      >
                        {o.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="p-3 rounded-xl border border-dashed border-slate-300 bg-white space-y-2">
                <label className="flex items-start gap-2 text-[11px] text-slate-700">
                  <input type="checkbox" checked={consentChecked} onChange={(e) => setConsentChecked(e.target.checked)} className="mt-0.5" />
                  <span>I confirm this person has provided recorded consent to store and apply their signature on approved letters only.</span>
                </label>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-500">
                    {editing.signature_storage_path ? 'Private signature uploaded.' : 'No signature uploaded yet (name + blank line shown).'}
                  </span>
                  <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-800">
                    <Upload className="w-3.5 h-3.5" /> {isUploading ? 'Uploading...' : 'Upload Signature'}
                    <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleSigUpload(e.target.files?.[0])} disabled={isUploading} />
                  </label>
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white font-semibold">Cancel</button>
                <button type="button" onClick={handleSave} disabled={isSaving} className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg bg-[#07563D] hover:bg-[#064a34] text-white font-bold">
                  <Save className="w-3.5 h-3.5" /> {isSaving ? 'Saving...' : 'Save Authority'}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
