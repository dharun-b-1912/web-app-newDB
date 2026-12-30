// src/features/documents/components/LetterStudioModal.tsx
// ============================================================================
// Joy PeopleHR — Enterprise A4 HR Letter Studio
// Integrates all 9 standard letter types (Offer, Appointment, Incentive,
// Increment, Promotion, Experience, Relieving, Warning, Custom) with:
//   • Live Supabase Employee Auto-Fill (strictly organization_id isolated)
//   • Editable Company Letterhead, Logo, Signature & Stamp (saved in Supabase)
//   • Rich-text Template Wording Editor + {{field}} Insertion
//   • Auto-calculated Annexure A Salary Structure Table
//   • Clean Repeating-Header Print / Save as PDF
// ============================================================================

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';
import { LetterTemplateType } from '../../../services/letters/letterTemplateService';
import {
  ALL_STUDIO_FIELDS,
  COMPANY_KEYS,
  CompanyLetterSettings,
  LONG_KEYS,
  MONEY_KEYS,
  STANDARD_STUDIO_LETTERS,
  STUDIO_LETTER_ORDER,
  clearLocalStudioWording,
  defaultCompanyLetterSettings,
  escHtml,
  fetchAllLetterheads,
  fetchCompanyLetterSettings,
  fetchStudioWordings,
  fillStudioTemplate,
  formatRegisteredAddress,
  inputFieldsForHtml,
  saveCompanyLetterSettings,
  saveStudioWording,
  shrinkImageFile,
  studioFieldLabel,
  uploadLetterAssetToBucket,
  resolveLetterAssetUrl,
  DEFAULT_HEADER_VISIBILITY,
  DEFAULT_FOOTER_VISIBILITY,
  findUnknownPlaceholders,
  sanitizeLetterHtml,
} from '../../../services/letters/hrLetterStudioEngine';
import { LetterheadSettingsPanel } from './LetterheadSettingsPanel';
import { SigningAuthoritiesPanel } from './SigningAuthoritiesPanel';
import { IssuedLettersPanel } from './IssuedLettersPanel';
import { LetterWorkflowSettingsPanel } from './LetterWorkflowSettingsPanel';
import { issuedLettersService } from '../../../services/letters/issuedLettersService';
import { ShieldCheck, FileCheck2, Send, Settings } from 'lucide-react';
import {
  X,
  Printer,
  Building2,
  Save,
  RotateCcw,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  ScrollText,
} from 'lucide-react';
import './letterStudio.css';

interface LetterStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialType?: LetterTemplateType;
  embedded?: boolean;
}

interface OrgEmployeeRow {
  id: string;
  employee_code: string;
  display_name: string;
  department: string;
  designation: string;
  doj: string;
  manager_name: string;
  address: string;
}

const todayIso = () => new Date().toLocaleDateString('en-CA');

export const LetterStudioModal: React.FC<LetterStudioModalProps> = ({
  isOpen,
  onClose,
  initialType = 'OFFER',
  embedded = false,
}) => {
  const { showToast } = useToast();
  const orgId = useMemo(() => getActiveOrgId(), [isOpen]);
  const [letterType, setLetterType] = useState<LetterTemplateType>(initialType);
  const [editing, setEditing] = useState(false);
  const [showCompanyModal, setShowCompanyModal] = useState(false);
  const [showAuthoritiesModal, setShowAuthoritiesModal] = useState(false);
  const [showIssuedModal, setShowIssuedModal] = useState(false);
  const [showWorkflowModal, setShowWorkflowModal] = useState(false);
  const [isIssuingSnapshot, setIsIssuingSnapshot] = useState(false);
  const [isSavingWording, setIsSavingWording] = useState(false);
  const [isSavingCompany, setIsSavingCompany] = useState(false);

  const [company, setCompany] = useState<CompanyLetterSettings>(() =>
    defaultCompanyLetterSettings(orgId, 'Your Organization')
  );
  const [letterheads, setLetterheads] = useState<CompanyLetterSettings[]>([]);
  const [orgDisplayName, setOrgDisplayName] = useState<string>('Your Organization');
  const [resolvedAssets, setResolvedAssets] = useState<{
    logo: string | null;
    signature: string | null;
    stamp: string | null;
  }>({ logo: null, signature: null, stamp: null });
  const [wordings, setWordings] = useState<Partial<Record<LetterTemplateType, string>>>({});
  const [values, setValues] = useState<Record<string, string>>({ letter_date: todayIso() });
  const [employees, setEmployees] = useState<OrgEmployeeRow[]>([]);
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [sheetZoom, setSheetZoom] = useState<number>(0.85);

  const stageRef = useRef<HTMLDivElement>(null);
  const letterRef = useRef<HTMLDivElement>(null);
  const savedRangeRef = useRef<Range | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setLetterType(initialType);
    (async () => {
      let orgName = 'Your Organization';
      if (isSupabaseEnabled && orgId) {
        try {
          const { data: org } = await supabase
            .from('organizations')
            .select('display_name, legal_name, name')
            .eq('id', orgId)
            .maybeSingle();
          orgName = org?.display_name || org?.legal_name || org?.name || orgName;

          const [{ data: emps }, { data: depts }, { data: desigs }] = await Promise.all([
            supabase
              .from('employees')
              .select('id, employee_code, display_name, first_name, last_name, department_id, designation_id, doj, reporting_manager_id')
              .eq('organization_id', orgId)
              .is('deleted_at', null)
              .order('employee_code', { ascending: true }),
            supabase.from('departments').select('id, name').eq('organization_id', orgId),
            supabase.from('designations').select('id, name').eq('organization_id', orgId),
          ]);

          const deptMap = new Map((depts || []).map((d: any) => [d.id, d.name]));
          const desigMap = new Map((desigs || []).map((d: any) => [d.id, d.name]));
          const nameMap = new Map(
            (emps || []).map((e: any) => [e.id, e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim()])
          );

          setEmployees(
            (emps || []).map((e: any) => ({
              id: e.id,
              employee_code: e.employee_code || '',
              display_name: e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code,
              department: deptMap.get(e.department_id) || '',
              designation: desigMap.get(e.designation_id) || '',
              doj: e.doj || '',
              manager_name: (e.reporting_manager_id && nameMap.get(e.reporting_manager_id)) || '',
              address: '',
            }))
          );
        } catch (err) {
          console.warn('[LetterStudio] data load notice:', err);
        }
      }

      setOrgDisplayName(orgName);
      const [allLh, wMap] = await Promise.all([
        fetchAllLetterheads(orgId, orgName),
        fetchStudioWordings(orgId),
      ]);
      const activeLh = allLh.find((x) => x.is_default) || allLh[0] || defaultCompanyLetterSettings(orgId, orgName);
      setLetterheads(allLh.length ? allLh : [activeLh]);
      setCompany(activeLh);
      setWordings(wMap);
      const [logo, signature, stamp] = await Promise.all([
        resolveLetterAssetUrl(activeLh.logo_data_url),
        resolveLetterAssetUrl(activeLh.signature_data_url),
        resolveLetterAssetUrl(activeLh.stamp_data_url),
      ]);
      setResolvedAssets({ logo, signature, stamp });
    })();
  }, [isOpen, orgId, initialType]);

  // Fit A4 sheet cleanly inside stage
  useEffect(() => {
    if (!isOpen) return;
    const recalc = () => {
      if (!stageRef.current) return;
      setSheetZoom(Math.min(1, Math.max(0.45, (stageRef.current.clientWidth - 36) / 794)));
    };
    recalc();
    window.addEventListener('resize', recalc);
    return () => window.removeEventListener('resize', recalc);
  }, [isOpen]);

  const currentBodyHtml = wordings[letterType] ?? STANDARD_STUDIO_LETTERS[letterType].body;

  const allMergedValues = useMemo(() => {
    const prefix = company.ref_prefix || 'CO';
    const def = STANDARD_STUDIO_LETTERS[letterType];
    const v: Record<string, string | undefined> = { ...values };
    v.letter_date = v.letter_date || todayIso();
    v.ref_no = values[`ref_${letterType}`] || `${prefix}/HR/${def.code}/${new Date().getFullYear()}/001`;
    v.company_name = company.company_name;
    v.company_address = company.company_address;
    v.signatory_name = company.signatory_name;
    v.signatory_designation = company.signatory_designation;
    return v;
  }, [values, company, letterType]);

  const formFields = useMemo(() => {
    const keys = inputFieldsForHtml(currentBodyHtml);
    return Array.from(new Set(['ref_no', 'letter_date', ...keys]));
  }, [currentBodyHtml]);

  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;
    setValues((prev) => ({
      ...prev,
      employee_name: emp.display_name,
      employee_id: emp.employee_code,
      department: emp.department || prev.department || '',
      designation: emp.designation || prev.designation || '',
      joining_date: emp.doj || prev.joining_date || '',
      reporting_manager: emp.manager_name || prev.reporting_manager || '',
      work_location: prev.work_location || company.company_address?.split('\n')[0] || '',
    }));
  };

  const handleFieldChange = (key: string, val: string) => {
    setValues((prev) => ({
      ...prev,
      [key === 'ref_no' ? `ref_${letterType}` : key]: val,
    }));
  };

  const handleExecCmd = (cmd: string) => {
    document.execCommand(cmd);
    if (letterRef.current) {
      const updated = letterRef.current.innerHTML;
      setWordings((prev) => ({ ...prev, [letterType]: updated }));
    }
  };

  const handleInsertPlaceholder = (key: string) => {
    if (!key || !letterRef.current) return;
    letterRef.current.focus();
    const sel = window.getSelection();
    if (savedRangeRef.current && sel && letterRef.current.contains(savedRangeRef.current.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
    document.execCommand('insertText', false, `{{${key}}}`);
    setWordings((prev) => ({ ...prev, [letterType]: letterRef.current?.innerHTML || '' }));
  };

  const handleSaveWording = async () => {
    const rawHtml = editing && letterRef.current ? letterRef.current.innerHTML : currentBodyHtml;
    const unknown = findUnknownPlaceholders(rawHtml);
    if (unknown.length > 0) {
      showToast(`Unknown merge field(s): ${unknown.map((k) => `{{${k}}}`).join(', ')}. Fix before saving.`, 'error');
      return;
    }
    const html = sanitizeLetterHtml(rawHtml);
    setIsSavingWording(true);
    try {
      setWordings((prev) => ({ ...prev, [letterType]: html }));
      const res = await saveStudioWording(orgId, letterType, html, company);
      showToast(
        res.savedToDb
          ? `Saved ${STANDARD_STUDIO_LETTERS[letterType].name} template to database.`
          : `Saved ${STANDARD_STUDIO_LETTERS[letterType].name} locally (apply SQL migration to sync across all HR logins).`
      );
    } finally {
      setIsSavingWording(false);
    }
  };

  const handleRestoreDefault = () => {
    if (!window.confirm(`Restore standard wording for ${STANDARD_STUDIO_LETTERS[letterType].name}?`)) return;
    clearLocalStudioWording(orgId, letterType);
    setWordings((prev) => {
      const copy = { ...prev };
      delete copy[letterType];
      return copy;
    });
    showToast('Restored standard wording.');
  };

  const handleCompanyImage = async (field: 'logo_data_url' | 'signature_data_url' | 'stamp_data_url', file?: File) => {
    if (!file) return;
    const kind = field === 'logo_data_url' ? 'logo' : field === 'signature_data_url' ? 'signature' : 'stamp';
    try {
      if (isSupabaseEnabled && orgId) {
        const uploaded = await uploadLetterAssetToBucket(orgId, kind, file);
        setCompany((prev) => ({ ...prev, [field]: uploaded.storagePath }));
        setResolvedAssets((prev) => ({ ...prev, [kind]: uploaded.signedUrl }));
        showToast(`${kind.toUpperCase()} uploaded to private isolated bucket (company-letter-assets).`);
        return;
      }
      const dataUrl = await shrinkImageFile(file);
      setCompany((prev) => ({ ...prev, [field]: dataUrl }));
      setResolvedAssets((prev) => ({ ...prev, [kind]: dataUrl }));
    } catch (err: any) {
      try {
        const dataUrl = await shrinkImageFile(file);
        setCompany((prev) => ({ ...prev, [field]: dataUrl }));
        setResolvedAssets((prev) => ({ ...prev, [kind]: dataUrl }));
        showToast(`${kind.toUpperCase()} saved locally (apply SQL RLS policy for bucket upload).`);
      } catch {
        showToast(err?.message || 'Please upload a readable PNG or JPG image.', 'error');
      }
    }
  };

  const handleSaveCompany = async () => {
    setIsSavingCompany(true);
    try {
      const res = await saveCompanyLetterSettings(company);
      showToast(
        res.savedToDb
          ? 'Company letterhead branding saved to database.'
          : 'Letterhead saved locally (apply SQL migration to sync across all HR logins).'
      );
      setShowCompanyModal(false);
    } finally {
      setIsSavingCompany(false);
    }
  };

  const handlePrintPdf = () => {
    const filled = fillStudioTemplate(currentBodyHtml, allMergedValues, {
      signature: resolvedAssets.signature,
      stamp: resolvedAssets.stamp,
    });
    const blanks = (filled.match(/class="ls-blank"/g) || []).length;
    if (blanks > 0 && !window.confirm(`${blanks} field(s) are still blank. Print / Save PDF anyway?`)) {
      return;
    }

    const joinParts = (parts: (string | undefined)[]) =>
      parts.filter(Boolean).map((p) => escHtml(p)).join(' &nbsp;|&nbsp; ');

    const headHtml =
      (resolvedAssets.logo
        ? `<img class="ls-logo" src="${escHtml(resolvedAssets.logo)}" alt="Logo">`
        : '<span class="ls-logo-placeholder">Company Logo</span>') +
      `<div class="ls-head-text"><strong>${escHtml(company.company_name || 'Your Company')}</strong>` +
      `<p>${escHtml(company.company_address || '').replace(/\n/g, '<br>')}</p>` +
      `<p>${joinParts([company.phone, company.email, company.website])}</p></div>`;

    const ids = joinParts([company.cin && `CIN: ${company.cin}`, company.gstin && `GSTIN: ${company.gstin}`]);
    const footHtml =
      (ids ? `<p>${ids}</p>` : '') +
      `<p>${escHtml(company.footer_note || 'This letter is confidential and intended only for the addressee.')}</p>`;

    const popup = window.open('', '_blank', 'width=900,height=1000');
    if (!popup) {
      showToast('Please allow popups to print / save PDF.', 'error');
      return;
    }
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(STANDARD_STUDIO_LETTERS[letterType].name)}</title>
<style>
  @page { size: A4; margin: 12mm 16mm 14mm; }
  body { margin: 0; font: 10.5pt/1.52 Calibri, "Segoe UI", system-ui, sans-serif; color: #111; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  .ls-head { display:flex; justify-content:space-between; align-items:center; gap:16px; padding-bottom:8px; border-bottom:3px solid ${escHtml(company.accent || '#07563D')}; margin-bottom:14px; }
  .ls-head-text { text-align:right; font-size:9pt; line-height:1.4; }
  .ls-head-text strong { font-size:15pt; color:${escHtml(company.accent || '#07563D')}; display:block; }
  .ls-head-text p, .ls-foot p { margin:0; }
  .ls-logo { max-height:20mm; max-width:52mm; object-fit:contain; }
  .ls-logo-placeholder { border:1px dashed #94a3b8; padding:5mm 7mm; color:#64748b; font-size:8.5pt; }
  .ls-foot { border-top:1px solid ${escHtml(company.accent || '#07563D')}; padding-top:6px; text-align:center; font-size:8pt; color:#475569; margin-top:24px; }
  .ls-split { display:flex; justify-content:space-between; gap:12px; }
  .ls-title { text-align:center; font-weight:700; font-size:12.5pt; margin:14px 0; text-transform:uppercase; }
  .ls-subject { margin:12px 0 10px; }
  .ls-sign, .ls-accept, .ls-salary { break-inside:avoid; }
  .ls-sign { margin-top:18px; }
  .ls-accept { margin-top:22px; border-top:1px dashed #64748b; padding-top:10px; }
  .ls-signature { max-height:16mm; max-width:46mm; vertical-align:middle; }
  .ls-stamp { max-height:24mm; max-width:28mm; vertical-align:middle; margin-left:12px; }
  .ls-salary { width:100%; border-collapse:collapse; margin-top:6px; }
  .ls-salary th, .ls-salary td { border:1px solid #94a3b8; padding:4px 8px; text-align:right; font-size:9.5pt; }
  .ls-salary th:first-child, .ls-salary td:first-child { text-align:left; }
  .ls-salary th { background:#f1f5f9; }
  .ls-blank { background:none; }
  ol { margin:0 0 10px 18px; } li { margin-bottom:4px; } p { margin:0 0 9px; }
</style></head><body>
<div class="ls-head">${headHtml}</div>
<div class="ls-letter">${filled}</div>
<div class="ls-foot">${footHtml}</div>
<script>window.onload=function(){window.print();};</script>
</body></html>`);
    popup.document.close();
  };

  const handleIssueSnapshot = async () => {
    const filled = fillStudioTemplate(currentBodyHtml, allMergedValues, { signature: null, stamp: null });
    const blanks = (filled.match(/class="ls-blank"/g) || []).length;
    if (blanks > 0) {
      showToast(`Complete all ${blanks} blank field(s) before issuing an official letter.`, 'error');
      return;
    }
    setIsIssuingSnapshot(true);
    try {
      const res = await issuedLettersService.issueImmutableSnapshot({
        orgId,
        employeeId: selectedEmpId || null,
        employeeCode: String(allMergedValues.employee_id || ''),
        employeeName: String(allMergedValues.employee_name || ''),
        letterType,
        prefix: company.ref_prefix || 'CO',
        yearMode: 'CALENDAR',
        snapshotHtml: filled,
        snapshotValues: { ...values, ...allMergedValues },
        snapshotLetterhead: company,
      });
      if (!res.savedToDb) {
        showToast(res.error || 'Run Phase 3 SQL migration to issue immutable snapshots.', 'error');
        return;
      }
      showToast(`Issued immutable letter ${res.refNo}!`);
      setShowIssuedModal(true);
    } finally {
      setIsIssuingSnapshot(false);
    }
  };

  if (!isOpen && !embedded) return null;

  // Draft/preview security rule: signatures & company stamps appear ONLY after approval.
  const filledPreview = fillStudioTemplate(currentBodyHtml, allMergedValues, {
    signature: null,
    stamp: null,
  });

  const joinHead = (parts: (string | undefined)[]) =>
    parts.filter(Boolean).join('  |  ');

  const containerClass = embedded
    ? 'w-full h-[calc(100vh-140px)] min-h-[680px] rounded-2xl overflow-hidden border border-slate-200 shadow-sm flex flex-col bg-white'
    : 'fixed inset-0 z-[80] bg-slate-900/70 flex flex-col';

  return (
    <div className={containerClass}>
      {/* Top Bar */}
      <div className="h-12 bg-[#07563D] text-white px-4 flex items-center justify-between shrink-0 border-b border-emerald-900">
        <div className="flex items-center gap-2.5 text-sm font-extrabold">
          <ScrollText className="w-4 h-4 text-emerald-200" />
          <span>Letter Studio — {company.company_name}</span>
          <span className="text-[10px] font-semibold bg-emerald-800/80 px-2 py-0.5 rounded-full text-emerald-100">
            A4 • Org-Isolated
          </span>
        </div>
        <div className="flex items-center gap-2">
          {letterheads.length > 1 && (
            <select
              value={company.id || ''}
              onChange={async (e) => {
                const picked = letterheads.find((l) => l.id === e.target.value);
                if (!picked) return;
                setCompany(picked);
                const [logo, signature, stamp] = await Promise.all([
                  resolveLetterAssetUrl(picked.logo_data_url),
                  resolveLetterAssetUrl(picked.signature_data_url),
                  resolveLetterAssetUrl(picked.stamp_data_url),
                ]);
                setResolvedAssets({ logo, signature, stamp });
              }}
              className="bg-emerald-900/80 text-white text-xs font-semibold px-2 py-1.5 rounded-lg border border-emerald-700"
            >
              {letterheads.map((l) => (
                <option key={l.id || l.label} value={l.id || ''}>
                  {l.label || 'Head Office'} {l.is_default ? '★' : ''}
                </option>
              ))}
            </select>
          )}
          <button
            type="button"
            onClick={() => setShowIssuedModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <FileCheck2 className="w-3.5 h-3.5" />
            Issued Letters
          </button>
          <button
            type="button"
            onClick={handleIssueSnapshot}
            disabled={isIssuingSnapshot}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-white"
          >
            <Send className="w-3.5 h-3.5" />
            {isIssuingSnapshot ? 'Issuing...' : 'Issue Snapshot'}
          </button>
          <button
            type="button"
            onClick={() => setShowWorkflowModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <Settings className="w-3.5 h-3.5" />
            Workflow & Salary
          </button>
          <button
            type="button"
            onClick={() => setShowAuthoritiesModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Signing Authorities
          </button>
          <button
            type="button"
            onClick={() => setShowCompanyModal(true)}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20"
          >
            <Building2 className="w-3.5 h-3.5" />
            Letterhead Settings
          </button>
          <button
            type="button"
            onClick={handlePrintPdf}
            className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg bg-white text-[#07563D] hover:bg-emerald-50"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
          {!embedded && (
            <button type="button" onClick={onClose} className="p-1.5 hover:bg-white/15 rounded-lg" title="Close Studio">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {/* 3-Pane Studio */}
      <div className="flex-1 min-h-0 grid grid-cols-[190px_320px_1fr]">
        {/* Pane 1: Letter Type Rail */}
        <aside className="bg-[#064a34] text-white p-2.5 flex flex-col gap-1 overflow-y-auto">
          <div className="text-[10px] uppercase tracking-wider text-emerald-200/80 font-bold px-2.5 py-1">
            Letter Types (9)
          </div>
          {STUDIO_LETTER_ORDER.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                setLetterType(t);
                setEditing(false);
              }}
              className={`text-left text-xs px-3 py-2 rounded-lg font-semibold transition-colors ${
                letterType === t ? 'bg-white text-slate-900 font-bold shadow-sm' : 'text-emerald-50 hover:bg-white/15'
              }`}
            >
              {STANDARD_STUDIO_LETTERS[t].name}
            </button>
          ))}
        </aside>

        {/* Pane 2: Fill Details / Edit Wording */}
        <section className="bg-slate-50 border-r border-slate-200 p-3 flex flex-col gap-3 min-h-0 overflow-hidden">
          <div className="flex gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg border ${
                !editing ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Fill Details
            </button>
            <button
              type="button"
              onClick={() => setEditing(true)}
              className={`flex-1 py-1.5 text-xs font-bold rounded-lg border ${
                editing ? 'bg-slate-900 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-200'
              }`}
            >
              Edit Wording
            </button>
          </div>

          {!editing ? (
            <div className="flex-1 overflow-y-auto pr-1 space-y-2.5 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">Auto-Fill from Employee ({employees.length})</label>
                <select
                  value={selectedEmpId}
                  onChange={(e) => handleSelectEmployee(e.target.value)}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs font-medium"
                >
                  <option value="">— Select employee —</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.employee_code} — {e.display_name}
                    </option>
                  ))}
                </select>
              </div>

              {formFields.map((k) => {
                const val = allMergedValues[k] ?? '';
                const isDate = k.endsWith('_date');
                const isMoney = MONEY_KEYS.includes(k);
                return (
                  <div key={k}>
                    <label className="block font-semibold text-slate-700 mb-0.5">{studioFieldLabel(k)}</label>
                    {LONG_KEYS.includes(k) ? (
                      <textarea
                        rows={3}
                        value={val}
                        onChange={(e) => handleFieldChange(k, e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs"
                      />
                    ) : (
                      <input
                        type={isDate ? 'date' : 'text'}
                        inputMode={isMoney ? 'numeric' : undefined}
                        placeholder={isMoney ? 'Amount in ₹' : undefined}
                        value={val}
                        onChange={(e) => handleFieldChange(k, e.target.value)}
                        className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto space-y-3 text-xs">
              <div className="flex flex-wrap gap-1">
                {[
                  { cmd: 'bold', icon: Bold, title: 'Bold' },
                  { cmd: 'italic', icon: Italic, title: 'Italic' },
                  { cmd: 'underline', icon: Underline, title: 'Underline' },
                  { cmd: 'insertUnorderedList', icon: List, title: 'Bullet list' },
                  { cmd: 'insertOrderedList', icon: ListOrdered, title: 'Numbered list' },
                ].map((b) => (
                  <button
                    key={b.cmd}
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => handleExecCmd(b.cmd)}
                    title={b.title}
                    className="p-2 bg-white border border-slate-300 rounded-lg hover:bg-emerald-50"
                  >
                    <b.icon className="w-3.5 h-3.5" />
                  </button>
                ))}
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">Insert Field Placeholder</label>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    handleInsertPlaceholder(e.target.value);
                    e.target.value = '';
                  }}
                  className="w-full p-2 border border-slate-300 rounded-lg bg-white text-xs"
                >
                  <option value="">Choose placeholder…</option>
                  {ALL_STUDIO_FIELDS.filter((k) => !COMPANY_KEYS.includes(k) || k === 'company_name').map((k) => (
                    <option key={k} value={k}>
                      {studioFieldLabel(k)} (`{`{{${k}}}`}`)
                    </option>
                  ))}
                </select>
              </div>

              <p className="text-[11px] text-slate-500">
                Click directly on the A4 letter on the right to edit wording. Then click <strong>Save Template</strong> to persist for your organization.
              </p>
              <p className="text-[10.5px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2">
                Default wording is a starting point and should be reviewed by your company&apos;s HR or legal adviser.
              </p>

              <button
                type="button"
                onClick={handleSaveWording}
                disabled={isSavingWording}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-[#07563D] hover:bg-[#064a34] text-white font-bold"
              >
                <Save className="w-3.5 h-3.5" />
                {isSavingWording ? 'Saving...' : 'Save Template to Backend'}
              </button>

              <button
                type="button"
                onClick={handleRestoreDefault}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-700 font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Restore Standard Wording
              </button>
            </div>
          )}
        </section>

        {/* Pane 3: Live A4 Preview Stage */}
        <main ref={stageRef} className="bg-slate-300/80 overflow-auto p-4">
          <div
            className={`ls-sheet ${editing ? 'ls-editing' : ''}`}
            style={{
              ['--ls-accent' as any]: company.accent || '#07563D',
              zoom: sheetZoom,
            }}
          >
            <header className="ls-head">
              {resolvedAssets.logo ? (
                <img className="ls-logo" src={resolvedAssets.logo} alt="Company Logo" />
              ) : (
                <span className="ls-logo-placeholder">Your logo</span>
              )}
              <div className="ls-head-text">
                <strong>{company.company_name || 'Your company name'}</strong>
                {company.company_address && (
                  <p>
                    {company.company_address.split('\n').map((line, idx) => (
                      <React.Fragment key={idx}>
                        {line}
                        {idx < company.company_address.split('\n').length - 1 && <br />}
                      </React.Fragment>
                    ))}
                  </p>
                )}
                <p>{joinHead([company.phone, company.email, company.website])}</p>
              </div>
            </header>

            <div
              ref={letterRef}
              className="ls-letter"
              contentEditable={editing}
              suppressContentEditableWarning
              onInput={(e) => {
                if (editing) {
                  setWordings((prev) => ({
                    ...prev,
                    [letterType]: (e.currentTarget as HTMLDivElement).innerHTML,
                  }));
                }
              }}
              onMouseUp={() => {
                const s = window.getSelection();
                if (editing && s?.rangeCount) savedRangeRef.current = s.getRangeAt(0).cloneRange();
              }}
              dangerouslySetInnerHTML={{ __html: editing ? currentBodyHtml : filledPreview }}
            />

            <footer className="ls-foot">
              {(company.cin || company.gstin) && (
                <p>{joinHead([company.cin && `CIN: ${company.cin}`, company.gstin && `GSTIN: ${company.gstin}`])}</p>
              )}
              <p>{company.footer_note || 'This letter is confidential and intended only for the addressee.'}</p>
            </footer>
          </div>
        </main>
      </div>

      {/* Phase 1: Full Multi-Branch Letterhead Settings Panel */}
      {showCompanyModal && (
        <LetterheadSettingsPanel
          orgId={orgId}
          orgName={orgDisplayName}
          letterheads={letterheads.length ? letterheads : [company]}
          activeId={company.id}
          onChange={async (updatedList, newActive) => {
            setLetterheads(updatedList);
            setCompany(newActive);
            const [logo, signature, stamp] = await Promise.all([
              resolveLetterAssetUrl(newActive.logo_data_url),
              resolveLetterAssetUrl(newActive.signature_data_url),
              resolveLetterAssetUrl(newActive.stamp_data_url),
            ]);
            setResolvedAssets({ logo, signature, stamp });
          }}
          onClose={() => setShowCompanyModal(false)}
        />
      )}

      {/* Phase 2: Signing Authorities Panel */}
      {showAuthoritiesModal && (
        <SigningAuthoritiesPanel
          orgId={orgId}
          onClose={() => setShowAuthoritiesModal(false)}
        />
      )}

      {/* Phase 3: Issued Letters Register */}
      {showIssuedModal && (
        <IssuedLettersPanel
          orgId={orgId}
          onClose={() => setShowIssuedModal(false)}
        />
      )}

      {/* Phases 4 & 6: Workflow, Approvals, Numbering & Salary Settings */}
      {showWorkflowModal && (
        <LetterWorkflowSettingsPanel
          orgId={orgId}
          refPrefix={company.ref_prefix || 'CO'}
          onClose={() => setShowWorkflowModal(false)}
        />
      )}
    </div>
  );
};
