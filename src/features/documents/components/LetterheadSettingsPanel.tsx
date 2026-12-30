// src/features/documents/components/LetterheadSettingsPanel.tsx
// ============================================================================
// Joy PeopleHR — Letter Studio Phase 1: Multi-Branch Letterhead Settings
// Features:
//   • Legal/trade name, entity type, registered + corporate address, CIN/LLPIN,
//     GSTIN, PAN/TAN (hidden unless toggled on)
//   • Logo upload to private `company-letter-assets` bucket, position (L/C/R),
//     per-line show/hide, font, accent color, divider style
//   • Footer toggles incl. branch addresses, confidentiality note, Page 1 of 2
//   • Pre-printed letterhead mode (hide header/footer + custom mm margins)
//   • Multiple letterheads per org (branches), one marked default
//   • Companies Act, 2013 (Sec. 12) missing-field compliance warning
//   • Live side-by-side A4 preview
// ============================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { isSupabaseEnabled } from '../../../lib/supabase';
import {
  CompanyLetterSettings,
  DEFAULT_FOOTER_VISIBILITY,
  DEFAULT_HEADER_VISIBILITY,
  ENTITY_TYPE_OPTIONS,
  LETTER_FONT_OPTIONS,
  defaultCompanyLetterSettings,
  deleteLetterhead,
  formatRegisteredAddress,
  getSec12ComplianceWarnings,
  resolveLetterAssetUrl,
  saveCompanyLetterSettings,
  setDefaultLetterhead,
  shrinkImageFile,
  uploadLetterAssetToBucket,
} from '../../../services/letters/hrLetterStudioEngine';
import {
  X,
  Plus,
  Save,
  Star,
  Trash2,
  AlertTriangle,
  CheckCircle2,
  Upload,
} from 'lucide-react';

interface LetterheadSettingsPanelProps {
  orgId: string;
  orgName: string;
  letterheads: CompanyLetterSettings[];
  activeId?: string;
  onChange: (updatedList: CompanyLetterSettings[], newActive: CompanyLetterSettings) => void;
  onClose: () => void;
}

type SectionTab = 'company' | 'header' | 'footer' | 'preprinted';

export const LetterheadSettingsPanel: React.FC<LetterheadSettingsPanelProps> = ({
  orgId,
  orgName,
  letterheads,
  activeId,
  onChange,
  onClose,
}) => {
  const { showToast } = useToast();
  const [list, setList] = useState<CompanyLetterSettings[]>(letterheads);
  const [draft, setDraft] = useState<CompanyLetterSettings>(() => {
    const found = letterheads.find((l) => l.id && l.id === activeId) || letterheads[0];
    return found || defaultCompanyLetterSettings(orgId, orgName);
  });
  const [section, setSection] = useState<SectionTab>('company');
  const [isSaving, setIsSaving] = useState(false);
  const [logoPreview, setLogoPreview] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    resolveLetterAssetUrl(draft.logo_data_url).then((url) => {
      if (!cancelled) setLogoPreview(url);
    });
    return () => {
      cancelled = true;
    };
  }, [draft.logo_data_url]);

  const hv = draft.header_visibility || DEFAULT_HEADER_VISIBILITY;
  const fv = draft.footer_visibility || DEFAULT_FOOTER_VISIBILITY;
  const warnings = useMemo(() => getSec12ComplianceWarnings(draft), [draft]);

  const updateDraft = (patch: Partial<CompanyLetterSettings>) => {
    setDraft((prev) => ({ ...prev, ...patch }));
  };

  const toggleHeader = (k: keyof typeof DEFAULT_HEADER_VISIBILITY) => {
    updateDraft({ header_visibility: { ...hv, [k]: !hv[k] } });
  };

  const toggleFooter = (k: keyof typeof DEFAULT_FOOTER_VISIBILITY) => {
    updateDraft({ footer_visibility: { ...fv, [k]: !fv[k] } });
  };

  const handleAddBranch = () => {
    const fresh: CompanyLetterSettings = {
      ...defaultCompanyLetterSettings(orgId, orgName),
      id: `local-${Date.now()}`,
      label: `Branch ${list.length + 1}`,
      is_default: list.length === 0,
      company_name: draft.company_name || orgName,
      cin: draft.cin || '',
      gstin: draft.gstin || '',
      ref_prefix: draft.ref_prefix || 'CO',
      accent: draft.accent || '#07563D',
    };
    setList((prev) => [...prev, fresh]);
    setDraft(fresh);
  };

  const handleLogoUpload = async (file?: File) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/jpg', 'image/webp'].includes(file.type)) {
      showToast('Logo must be PNG, JPG, or WEBP.', 'error');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      showToast('Logo file size must be under 5 MB.', 'error');
      return;
    }
    try {
      if (isSupabaseEnabled && orgId) {
        const up = await uploadLetterAssetToBucket(orgId, 'logo', file);
        updateDraft({ logo_data_url: up.storagePath });
        setLogoPreview(up.signedUrl);
        showToast('Logo uploaded to private company-letter-assets bucket.');
        return;
      }
      const dataUrl = await shrinkImageFile(file);
      updateDraft({ logo_data_url: dataUrl });
      setLogoPreview(dataUrl);
    } catch {
      const dataUrl = await shrinkImageFile(file);
      updateDraft({ logo_data_url: dataUrl });
      setLogoPreview(dataUrl);
      showToast('Logo saved locally.');
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    try {
      const res = await saveCompanyLetterSettings(draft);
      const saved = res.saved || draft;
      const nextList = list.some((x) => x.id === draft.id)
        ? list.map((x) => (x.id === draft.id ? saved : x))
        : [...list, saved];
      setList(nextList);
      setDraft(saved);
      onChange(nextList, saved);
      showToast(
        res.savedToDb
          ? `Saved letterhead "${saved.label || 'Head Office'}" to database.`
          : `Saved locally (${res.error || 'run Phase 1 SQL migration for multi-branch sync'}).`
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleSetDefault = async () => {
    if (!draft.id || String(draft.id).startsWith('local-')) {
      showToast('Save this letterhead first before setting it as default.', 'error');
      return;
    }
    const ok = await setDefaultLetterhead(draft.id, orgId);
    if (!ok) {
      showToast('Could not update default letterhead (ensure Phase 1 SQL migration is applied).', 'error');
      return;
    }
    const nextList = list.map((x) => ({ ...x, is_default: x.id === draft.id }));
    const nextActive = { ...draft, is_default: true };
    setList(nextList);
    setDraft(nextActive);
    onChange(nextList, nextActive);
    showToast(`"${nextActive.label}" is now the default letterhead.`);
  };

  const handleDelete = async () => {
    if (list.length <= 1) {
      showToast('At least one letterhead is required per company.', 'error');
      return;
    }
    if (draft.is_default) {
      showToast('Set another letterhead as default before deleting this one.', 'error');
      return;
    }
    if (!window.confirm(`Delete letterhead "${draft.label}"?`)) return;
    if (draft.id && !String(draft.id).startsWith('local-')) {
      await deleteLetterhead(draft.id, orgId);
    }
    const nextList = list.filter((x) => x.id !== draft.id);
    setList(nextList);
    setDraft(nextList[0]);
    onChange(nextList, nextList[0]);
    showToast('Letterhead deleted.');
  };

  const dividerCss =
    draft.divider_style === 'none'
      ? 'none'
      : draft.divider_style === 'double'
      ? `4px double ${draft.accent || '#07563D'}`
      : draft.divider_style === 'dashed'
      ? `2px dashed ${draft.accent || '#07563D'}`
      : `3px solid ${draft.accent || '#07563D'}`;

  const regAddr = formatRegisteredAddress(draft);
  const contactLine = [
    hv.phone && draft.phone,
    hv.email && draft.email,
    hv.website && draft.website,
    draft.fax && `Fax: ${draft.fax}`,
  ]
    .filter(Boolean)
    .join('  |  ');

  const footIds = [
    fv.cin && draft.cin && `${draft.entity_type === 'LLP' ? 'LLPIN' : 'CIN'}: ${draft.cin}`,
    draft.gstin && `GSTIN: ${draft.gstin}`,
    draft.show_pan && draft.pan && `PAN: ${draft.pan}`,
    draft.show_tan && draft.tan && `TAN: ${draft.tan}`,
  ]
    .filter(Boolean)
    .join('  |  ');

  const footContact = [
    fv.phone && draft.phone,
    fv.email && draft.email,
    fv.website && draft.website,
  ]
    .filter(Boolean)
    .join('  |  ');

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/70 flex items-center justify-center p-3">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-[1280px] h-[92vh] flex flex-col overflow-hidden">
        {/* Top bar */}
        <div className="h-12 bg-[#07563D] text-white px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-3 text-sm font-extrabold">
            <span>Letterhead Settings</span>
            <select
              value={draft.id || ''}
              onChange={(e) => {
                const picked = list.find((l) => l.id === e.target.value);
                if (picked) setDraft(picked);
              }}
              className="bg-emerald-900/80 text-white text-xs font-semibold px-2.5 py-1 rounded-lg border border-emerald-700"
            >
              {list.map((l) => (
                <option key={l.id || l.label} value={l.id || ''}>
                  {l.label || 'Head Office'} {l.is_default ? '★ Default' : ''}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleAddBranch}
              className="inline-flex items-center gap-1 text-[11px] font-bold px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25"
            >
              <Plus className="w-3.5 h-3.5" /> Branch
            </button>
          </div>
          <div className="flex items-center gap-2">
            {!draft.is_default && (
              <button
                type="button"
                onClick={handleSetDefault}
                className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-1.5 rounded-lg bg-amber-500/90 hover:bg-amber-500 text-white"
              >
                <Star className="w-3.5 h-3.5" /> Set Default
              </button>
            )}
            <button
              type="button"
              onClick={handleDelete}
              className="p-1.5 rounded-lg bg-white/10 hover:bg-red-600"
              title="Delete letterhead"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={isSaving}
              className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white text-[#07563D] hover:bg-emerald-50"
            >
              <Save className="w-3.5 h-3.5" /> {isSaving ? 'Saving...' : 'Save Letterhead'}
            </button>
            <button type="button" onClick={onClose} className="p-1.5 hover:bg-white/15 rounded-lg">
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body: Left form | Right live A4 preview */}
        <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[490px_1fr]">
          {/* Left Form */}
          <div className="border-r border-slate-200 flex flex-col min-h-0 bg-slate-50">
            {/* Compliance Banner */}
            {warnings.length > 0 ? (
              <div className="m-3 mb-0 p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px] flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div>
                  <strong>Companies Act, 2013 (Sec. 12):</strong> Missing {warnings.join(', ')}. Add these for compliant Indian business letters.
                </div>
              </div>
            ) : (
              <div className="m-3 mb-0 p-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px] flex items-center gap-2 font-semibold">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                Sec. 12 required details complete.
              </div>
            )}

            {/* Section Tabs */}
            <div className="flex gap-1 p-3 pb-2 shrink-0">
              {(
                [
                  ['company', 'Company'],
                  ['header', 'Header'],
                  ['footer', 'Footer'],
                  ['preprinted', 'Pre-Printed'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setSection(id)}
                  className={`flex-1 py-1.5 text-xs font-bold rounded-lg border ${
                    section === id ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex-1 overflow-y-auto px-3 pb-4 space-y-3 text-xs">
              {section === 'company' && (
                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Letterhead Label</label>
                    <input value={draft.label || ''} onChange={(e) => updateDraft({ label: e.target.value })} placeholder="Head Office / Plant 2" className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Entity Type</label>
                    <select value={draft.entity_type || 'PRIVATE_LIMITED'} onChange={(e) => updateDraft({ entity_type: e.target.value as any })} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                      {ENTITY_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                    </select>
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold text-slate-700 mb-0.5">Legal Company Name *</label>
                    <input value={draft.company_name || ''} onChange={(e) => updateDraft({ company_name: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Trade Name</label>
                    <input value={draft.trade_name || ''} onChange={(e) => updateDraft({ trade_name: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Ref Prefix</label>
                    <input value={draft.ref_prefix || ''} onChange={(e) => updateDraft({ ref_prefix: e.target.value })} placeholder="e.g. JTC" className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold text-slate-700 mb-0.5">Registered Address Line 1 *</label>
                    <input value={draft.registered_address_line1 || ''} onChange={(e) => updateDraft({ registered_address_line1: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold text-slate-700 mb-0.5">Registered Address Line 2</label>
                    <input value={draft.registered_address_line2 || ''} onChange={(e) => updateDraft({ registered_address_line2: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">City</label>
                    <input value={draft.city || ''} onChange={(e) => updateDraft({ city: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">State</label>
                    <input value={draft.state || ''} onChange={(e) => updateDraft({ state: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">PIN Code</label>
                    <input value={draft.pin || ''} onChange={(e) => updateDraft({ pin: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Phone *</label>
                    <input value={draft.phone || ''} onChange={(e) => updateDraft({ phone: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">HR Email *</label>
                    <input value={draft.email || ''} onChange={(e) => updateDraft({ email: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Website</label>
                    <input value={draft.website || ''} onChange={(e) => updateDraft({ website: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Fax (optional)</label>
                    <input value={draft.fax || ''} onChange={(e) => updateDraft({ fax: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">{draft.entity_type === 'LLP' ? 'LLPIN *' : 'CIN *'}</label>
                    <input value={draft.cin || ''} onChange={(e) => updateDraft({ cin: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">GSTIN</label>
                    <input value={draft.gstin || ''} onChange={(e) => updateDraft({ gstin: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">PAN</label>
                    <input value={draft.pan || ''} onChange={(e) => updateDraft({ pan: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                    <label className="inline-flex items-center gap-1 mt-1 text-[10px] text-slate-600">
                      <input type="checkbox" checked={Boolean(draft.show_pan)} onChange={(e) => updateDraft({ show_pan: e.target.checked })} />
                      Show PAN on letters
                    </label>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">TAN</label>
                    <input value={draft.tan || ''} onChange={(e) => updateDraft({ tan: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                    <label className="inline-flex items-center gap-1 mt-1 text-[10px] text-slate-600">
                      <input type="checkbox" checked={Boolean(draft.show_tan)} onChange={(e) => updateDraft({ show_tan: e.target.checked })} />
                      Show TAN on letters
                    </label>
                  </div>
                  <div className="col-span-2">
                    <label className="block font-bold text-slate-700 mb-0.5">Corporate / Branch Address (optional)</label>
                    <textarea rows={2} value={draft.corporate_address || ''} onChange={(e) => updateDraft({ corporate_address: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Default Signatory Name</label>
                    <input value={draft.signatory_name || ''} onChange={(e) => updateDraft({ signatory_name: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Default Designation</label>
                    <input value={draft.signatory_designation || ''} onChange={(e) => updateDraft({ signatory_designation: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                </div>
              )}

              {section === 'header' && (
                <div className="space-y-3">
                  <div className="p-3 border border-dashed border-slate-300 rounded-xl bg-white flex items-center justify-between gap-2">
                    <div>
                      <div className="font-bold text-slate-800">Company Logo (PNG/JPG, max 5 MB)</div>
                      <div className="text-[11px] text-slate-500">Stored in private `company-letter-assets` bucket.</div>
                    </div>
                    <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 font-bold text-slate-800">
                      <Upload className="w-3.5 h-3.5" /> Upload
                      <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleLogoUpload(e.target.files?.[0])} />
                    </label>
                  </div>
                  {draft.logo_data_url && (
                    <button type="button" onClick={() => { updateDraft({ logo_data_url: null }); setLogoPreview(null); }} className="text-[11px] font-semibold text-red-600 hover:underline">
                      Remove logo
                    </button>
                  )}

                  <div>
                    <label className="block font-bold text-slate-700 mb-1">Logo Position</label>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(['left', 'center', 'right'] as const).map((pos) => (
                        <button
                          key={pos}
                          type="button"
                          onClick={() => updateDraft({ logo_position: pos })}
                          className={`py-1.5 rounded-lg font-bold capitalize border ${draft.logo_position === pos ? 'bg-[#07563D] text-white border-[#07563D]' : 'bg-white border-slate-300'}`}
                        >
                          {pos}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Tagline (optional)</label>
                    <input value={draft.tagline || ''} onChange={(e) => updateDraft({ tagline: e.target.value })} placeholder="Precision Engineering Since 2015" className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Accent Colour</label>
                      <input type="color" value={draft.accent || '#07563D'} onChange={(e) => updateDraft({ accent: e.target.value })} className="w-full h-9 p-1 border border-slate-300 rounded-lg bg-white" />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Divider Style</label>
                      <select value={draft.divider_style || 'solid'} onChange={(e) => updateDraft({ divider_style: e.target.value as any })} className="w-full h-9 px-2 border border-slate-300 rounded-lg bg-white">
                        <option value="solid">Solid Line</option>
                        <option value="double">Double Line</option>
                        <option value="dashed">Dashed Line</option>
                        <option value="none">No Divider</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Letter Font</label>
                    <select value={draft.font_family || LETTER_FONT_OPTIONS[0].value} onChange={(e) => updateDraft({ font_family: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white">
                      {LETTER_FONT_OPTIONS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
                    </select>
                  </div>

                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="font-bold text-slate-800 mb-1">Show / Hide Header Lines</div>
                    {(
                      [
                        ['logo', 'Logo'],
                        ['company_name', 'Company Legal Name'],
                        ['tagline', 'Tagline'],
                        ['address', 'Address Line'],
                        ['phone', 'Phone Number'],
                        ['email', 'Email Address'],
                        ['website', 'Website'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="flex items-center gap-2 text-slate-700">
                        <input type="checkbox" checked={hv[k]} onChange={() => toggleHeader(k)} />
                        {lbl}
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {section === 'footer' && (
                <div className="space-y-3">
                  <div className="p-3 bg-white rounded-xl border border-slate-200 space-y-1.5">
                    <div className="font-bold text-slate-800 mb-1">Show / Hide Footer Elements</div>
                    {(
                      [
                        ['registered_office', 'Registered Office Address'],
                        ['cin', 'CIN / LLPIN & Statutory IDs'],
                        ['phone', 'Phone'],
                        ['email', 'Email'],
                        ['website', 'Website'],
                        ['branches', 'Branch Addresses'],
                        ['confidentiality', 'Confidentiality Note'],
                        ['page_numbers', 'Page Numbers ("Page 1 of 2")'],
                      ] as const
                    ).map(([k, lbl]) => (
                      <label key={k} className="flex items-center gap-2 text-slate-700">
                        <input type="checkbox" checked={fv[k]} onChange={() => toggleFooter(k)} />
                        {lbl}
                      </label>
                    ))}
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Branch Addresses (shown when checked)</label>
                    <textarea rows={2} value={draft.branch_addresses || ''} onChange={(e) => updateDraft({ branch_addresses: e.target.value })} placeholder="Unit 2: Coimbatore | Unit 3: Chennai" className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>

                  <div>
                    <label className="block font-bold text-slate-700 mb-0.5">Confidentiality / Footer Note</label>
                    <textarea rows={2} value={draft.footer_note || ''} onChange={(e) => updateDraft({ footer_note: e.target.value })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                  </div>
                </div>
              )}

              {section === 'preprinted' && (
                <div className="space-y-3">
                  <label className="flex items-start gap-2.5 p-3 bg-white rounded-xl border border-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={Boolean(draft.pre_printed_mode)}
                      onChange={(e) => updateDraft({ pre_printed_mode: e.target.checked })}
                      className="mt-0.5"
                    />
                    <div>
                      <div className="font-bold text-slate-900">We print on pre-printed letterhead</div>
                      <div className="text-[11px] text-slate-500">
                        Hides digital header & footer and reserves top/bottom blank margins for your physical stationery.
                      </div>
                    </div>
                  </label>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Top Margin (mm)</label>
                      <input type="number" min={5} max={80} value={draft.top_margin_mm ?? 12} onChange={(e) => updateDraft({ top_margin_mm: Number(e.target.value) || 12 })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                    </div>
                    <div>
                      <label className="block font-bold text-slate-700 mb-0.5">Bottom Margin (mm)</label>
                      <input type="number" min={5} max={60} value={draft.bottom_margin_mm ?? 14} onChange={(e) => updateDraft({ bottom_margin_mm: Number(e.target.value) || 14 })} className="w-full p-2 border border-slate-300 rounded-lg bg-white" />
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Live A4 Preview */}
          <div className="bg-slate-300/80 overflow-auto p-5 flex justify-center">
            <div
              className="bg-white shadow-lg w-[210mm] min-h-[297mm] flex flex-col justify-between text-[#111]"
              style={{
                fontFamily: draft.font_family || LETTER_FONT_OPTIONS[0].value,
                paddingTop: `${draft.pre_printed_mode ? (draft.top_margin_mm ?? 30) : 10}mm`,
                paddingBottom: `${draft.pre_printed_mode ? (draft.bottom_margin_mm ?? 20) : 12}mm`,
                paddingLeft: '16mm',
                paddingRight: '16mm',
                zoom: 0.72,
              }}
            >
              <div>
                {/* Header */}
                {draft.pre_printed_mode ? (
                  <div className="border-b border-dashed border-amber-400 text-[9pt] text-amber-700 pb-1 mb-4 text-center">
                    Pre-printed letterhead space ({draft.top_margin_mm ?? 12} mm top margin)
                  </div>
                ) : (
                  <div
                    className={`pb-3 mb-5 flex gap-4 ${
                      draft.logo_position === 'center'
                        ? 'flex-col items-center text-center'
                        : draft.logo_position === 'right'
                        ? 'flex-row-reverse items-center justify-between text-left'
                        : 'items-center justify-between text-right'
                    }`}
                    style={{ borderBottom: dividerCss }}
                  >
                    {hv.logo && (
                      logoPreview ? (
                        <img src={logoPreview} alt="Logo" className="max-h-[20mm] max-w-[50mm] object-contain" />
                      ) : (
                        <div className="border border-dashed border-slate-400 px-5 py-3 text-[8.5pt] text-slate-500 rounded">
                          Your logo
                        </div>
                      )
                    )}
                    <div className="text-[9pt] leading-snug space-y-0.5">
                      {hv.company_name && (
                        <div className="text-[15pt] font-bold" style={{ color: draft.accent || '#07563D' }}>
                          {draft.company_name || 'Your Company Name'}
                        </div>
                      )}
                      {hv.tagline && draft.tagline && <div className="italic text-slate-600">{draft.tagline}</div>}
                      {hv.address && regAddr && <div className="whitespace-pre-line text-slate-700">{regAddr}</div>}
                      {contactLine && <div className="text-slate-600">{contactLine}</div>}
                    </div>
                  </div>
                )}

                {/* Sample Body */}
                <div className="text-[10.5pt] leading-relaxed space-y-3 text-slate-800">
                  <div className="flex justify-between text-[9.5pt]">
                    <span>Ref: {draft.ref_prefix || 'CO'}/HR/OFF/2026/001</span>
                    <span>Date: {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
                  </div>
                  <p><strong>Sample Employee Name</strong><br />Employee ID: EMP-001</p>
                  <p className="font-bold">Subject: Live Letterhead Preview</p>
                  <p>
                    This preview updates in real time as you adjust your company details, logo position, accent color, font, divider style, and footer visibility.
                  </p>
                  <p className="text-slate-500 text-[9.5pt]">
                    Approved signatures and stamps will appear only after formal approval — drafts keep the signature space blank.
                  </p>
                  <div className="pt-6">
                    <p>Yours sincerely,<br />For <strong>{draft.company_name || 'Your Company'}</strong></p>
                    <div className="h-10" />
                    <p><strong>{draft.signatory_name || 'HR Head'}</strong><br />{draft.signatory_designation || 'HR Manager'}</p>
                  </div>
                </div>
              </div>

              {/* Footer */}
              {draft.pre_printed_mode ? (
                <div className="border-t border-dashed border-amber-400 text-[8.5pt] text-amber-700 pt-1 text-center">
                  Pre-printed footer space ({draft.bottom_margin_mm ?? 14} mm bottom margin)
                </div>
              ) : (
                <div className="pt-2 text-[8pt] text-slate-600 text-center space-y-0.5" style={{ borderTop: `1px solid ${draft.accent || '#07563D'}` }}>
                  {fv.registered_office && regAddr && <div>Regd. Office: {regAddr.replace(/\n/g, ', ')}</div>}
                  {fv.branches && draft.branch_addresses && <div>Branches: {draft.branch_addresses}</div>}
                  {footIds && <div>{footIds}</div>}
                  {footContact && <div>{footContact}</div>}
                  {fv.confidentiality && draft.footer_note && <div>{draft.footer_note}</div>}
                  {fv.page_numbers && <div className="text-right text-[7.5pt] text-slate-500">Page 1 of 2</div>}
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
