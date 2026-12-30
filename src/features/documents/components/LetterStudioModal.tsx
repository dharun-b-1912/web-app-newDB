// src/features/documents/components/LetterStudioModal.tsx
// ============================================================================
// Joy PeopleHR — Full-Screen Letter Studio (UI/UX Redesign)
// Zero nested page scrollbars • 56px single-line top bar • Grouped smart form
// Bidirectional A4 preview sync • Responsive mobile Details/Preview tabs
// All existing Supabase APIs, wording, merge fields & permissions unchanged.
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  fetchStudioWordings,
  fillStudioTemplate,
  findUnknownPlaceholders,
  formatRegisteredAddress,
  inputFieldsForHtml,
  resolveLetterAssetUrl,
  sanitizeLetterHtml,
  saveStudioWording,
  studioFieldLabel,
} from '../../../services/letters/hrLetterStudioEngine';
import { issuedLettersService } from '../../../services/letters/issuedLettersService';
import { LetterheadSettingsPanel } from './LetterheadSettingsPanel';
import { SigningAuthoritiesPanel } from './SigningAuthoritiesPanel';
import { IssuedLettersPanel } from './IssuedLettersPanel';
import { LetterWorkflowSettingsPanel } from './LetterWorkflowSettingsPanel';
import {
  ArrowLeft,
  ChevronDown,
  ChevronRight,
  Search,
  ZoomIn,
  ZoomOut,
  AlertCircle,
  Bold,
  Italic,
  Underline,
  List,
  ListOrdered,
  Save,
  RotateCcw,
  Check,
  X,
  Send,
  Printer,
  FileCheck2,
  Building2,
  ShieldCheck,
  Settings,
  UserCheck,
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

type GroupKey = 'letter_info' | 'employee' | 'job' | 'salary' | 'terms';

const GROUP_LABELS: Record<GroupKey, string> = {
  letter_info: 'Letter info',
  employee: 'Employee',
  job: 'Job and joining',
  salary: 'Salary',
  terms: 'Terms and details',
};

const FRIENDLY_LABELS: Record<string, string> = {
  ref_no: 'Reference number',
  letter_date: 'Letter date',
  employee_name: 'Full name',
  employee_id: 'Employee ID',
  employee_address: 'Address',
  designation: 'Designation',
  new_designation: 'New designation',
  department: 'Department',
  work_location: 'Work location',
  joining_date: 'Joining date',
  acceptance_date: 'Accept by date',
  last_working_date: 'Last working date',
  resignation_date: 'Resignation date',
  effective_date: 'Effective date',
  reporting_manager: 'Reporting manager',
  probation_months: 'Probation (months)',
  notice_days: 'Notice period (days)',
  jurisdiction_city: 'Jurisdiction city',
  annual_ctc: 'Annual CTC (₹)',
  previous_ctc: 'Previous CTC (₹)',
  incentive_amount: 'Incentive amount (₹)',
  incentive_reason: 'Reason for incentive',
  incentive_period: 'Incentive period',
  payout_month: 'Payout month',
  review_period: 'Review period',
  responsibilities: 'Key responsibilities',
  warning_subject: 'Warning subject',
  incident_date: 'Incident date',
  incident_details: 'Incident details',
  reply_days: 'Reply window (days)',
  subject: 'Subject',
  letter_body: 'Letter body',
};

function fieldDisplayLabel(key: string): string {
  return FRIENDLY_LABELS[key] || studioFieldLabel(key);
}

function groupForField(key: string): GroupKey {
  if (key === 'ref_no' || key === 'letter_date' || key === 'subject') return 'letter_info';
  if (['employee_name', 'employee_id', 'employee_address'].includes(key)) return 'employee';
  if (['designation', 'new_designation', 'department', 'work_location', 'joining_date', 'reporting_manager', 'acceptance_date', 'last_working_date', 'resignation_date', 'effective_date'].includes(key)) return 'job';
  if (['annual_ctc', 'previous_ctc', 'incentive_amount', 'incentive_period', 'payout_month', 'review_period'].includes(key)) return 'salary';
  return 'terms';
}

function formatIndianCurrencyInput(raw: string): string {
  const digits = String(raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('en-IN');
}

const todayIso = () => new Date().toLocaleDateString('en-CA');

export const LetterStudioModal: React.FC<LetterStudioModalProps> = ({
  isOpen,
  onClose,
  initialType = 'OFFER',
}) => {
  const { showToast } = useToast();
  const orgId = useMemo(() => getActiveOrgId(), [isOpen]);

  const [letterType, setLetterType] = useState<LetterTemplateType>(initialType);
  const [leftTab, setLeftTab] = useState<'fill' | 'edit'>('fill');
  const [mobileView, setMobileView] = useState<'details' | 'preview'>('details');
  const [saveStatus, setSaveStatus] = useState<'saved' | 'saving'>('saved');

  // Menus & Modals
  const [typeMenuOpen, setTypeMenuOpen] = useState(false);
  const [typeSearch, setTypeSearch] = useState('');
  const [setupMenuOpen, setSetupMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);
  const [showLetterhead, setShowLetterhead] = useState(false);
  const [showAuthorities, setShowAuthorities] = useState(false);
  const [showWorkflow, setShowWorkflow] = useState(false);
  const [showIssued, setShowIssued] = useState(false);
  const [showIssueConfirm, setShowIssueConfirm] = useState(false);
  const [isIssuing, setIsIssuing] = useState(false);

  // Data
  const [orgDisplayName, setOrgDisplayName] = useState('Your Company');
  const [company, setCompany] = useState<CompanyLetterSettings>(() =>
    defaultCompanyLetterSettings(orgId, 'Your Company')
  );
  const [letterheads, setLetterheads] = useState<CompanyLetterSettings[]>([]);
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [wordings, setWordings] = useState<Partial<Record<LetterTemplateType, string>>>({});
  const [values, setValues] = useState<Record<string, string>>({ letter_date: todayIso() });
  const [autoFilledKeys, setAutoFilledKeys] = useState<Set<string>>(new Set());
  const [employees, setEmployees] = useState<OrgEmployeeRow[]>([]);
  const [empSearch, setEmpSearch] = useState('');
  const [empDropdownOpen, setEmpDropdownOpen] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState('');

  // Form UX
  const [openGroups, setOpenGroups] = useState<Record<GroupKey, boolean>>({
    letter_info: true,
    employee: true,
    job: true,
    salary: true,
    terms: true,
  });
  const [activeField, setActiveField] = useState<string | null>(null);
  const [zoom, setZoom] = useState<number>(0.85);
  const [fitMode, setFitMode] = useState<boolean>(true);

  const stageRef = useRef<HTMLDivElement>(null);
  const editorRef = useRef<HTMLDivElement>(null);
  const fieldRefs = useRef<Record<string, HTMLInputElement | HTMLTextAreaElement | null>>({});
  const savedRangeRef = useRef<Range | null>(null);

  // Load org letterhead, wordings, employees
  useEffect(() => {
    if (!isOpen) return;
    setLetterType(initialType);
    (async () => {
      let orgName = 'Your Company';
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
            (emps || []).map((e: any) => [
              e.id,
              e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim(),
            ])
          );

          setEmployees(
            (emps || []).map((e: any) => ({
              id: e.id,
              employee_code: e.employee_code || '',
              display_name:
                e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code,
              department: deptMap.get(e.department_id) || '',
              designation: desigMap.get(e.designation_id) || '',
              doj: e.doj || '',
              manager_name: (e.reporting_manager_id && nameMap.get(e.reporting_manager_id)) || '',
              address: '',
            }))
          );
        } catch (err) {
          console.warn('[LetterStudio] load notice:', err);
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
      setLogoUrl(await resolveLetterAssetUrl(activeLh.logo_data_url));
    })();
  }, [isOpen, orgId, initialType]);

  // Fit A4 page cleanly to preview width
  const computeFitZoom = useCallback(() => {
    if (!stageRef.current) return;
    const avail = stageRef.current.clientWidth - 48;
    const next = Math.min(1.05, Math.max(0.42, avail / 794));
    setZoom(Number(next.toFixed(2)));
  }, []);

  useEffect(() => {
    if (!isOpen || !fitMode) return;
    computeFitZoom();
    window.addEventListener('resize', computeFitZoom);
    return () => window.removeEventListener('resize', computeFitZoom);
  }, [isOpen, fitMode, mobileView, computeFitZoom]);

  // Close menus on outside click
  useEffect(() => {
    const closeAll = () => {
      setTypeMenuOpen(false);
      setSetupMenuOpen(false);
      setMoreMenuOpen(false);
      setEmpDropdownOpen(false);
    };
    window.addEventListener('click', closeAll);
    return () => window.removeEventListener('click', closeAll);
  }, []);

  const currentBodyHtml = wordings[letterType] ?? STANDARD_STUDIO_LETTERS[letterType].body;
  const requiredFields = useMemo(() => inputFieldsForHtml(currentBodyHtml), [currentBodyHtml]);
  const allFormFields = useMemo(
    () => Array.from(new Set(['ref_no', 'letter_date', ...requiredFields])),
    [requiredFields]
  );

  const groupedFields = useMemo(() => {
    const map: Record<GroupKey, string[]> = {
      letter_info: [],
      employee: [],
      job: [],
      salary: [],
      terms: [],
    };
    for (const k of allFormFields) map[groupForField(k)].push(k);
    return map;
  }, [allFormFields]);

  const allMergedValues = useMemo(() => {
    const prefix = company.ref_prefix || 'CO';
    const def = STANDARD_STUDIO_LETTERS[letterType];
    const v: Record<string, string | undefined> = { ...values };
    v.letter_date = v.letter_date || todayIso();
    v.ref_no = `${prefix}/HR/${def.code}/${new Date().getFullYear()}/Auto`;
    v.company_name = company.company_name;
    v.company_address = formatRegisteredAddress(company) || company.company_address;
    v.signatory_name = company.signatory_name;
    v.signatory_designation = company.signatory_designation;
    return v;
  }, [values, company, letterType]);

  const emptyFields = useMemo(
    () =>
      requiredFields.filter((k) => {
        const val = allMergedValues[k];
        return !val || !String(val).trim();
      }),
    [requiredFields, allMergedValues]
  );

  const filledCount = requiredFields.length - emptyFields.length;
  const progressPct = requiredFields.length > 0 ? Math.round((filledCount / requiredFields.length) * 100) : 100;

  const focusField = useCallback((key: string) => {
    const grp = groupForField(key);
    setLeftTab('fill');
    setMobileView('details');
    setOpenGroups((prev) => ({ ...prev, [grp]: true }));
    setActiveField(key);
    setTimeout(() => {
      const el = fieldRefs.current[key];
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.focus();
      }
    }, 60);
  }, []);

  const handleNextEmpty = () => {
    if (emptyFields.length === 0) {
      showToast('All required fields are filled — ready to issue.');
      return;
    }
    focusField(emptyFields[0]);
  };

  const handleSelectEmployee = (emp: OrgEmployeeRow) => {
    setSelectedEmpId(emp.id);
    setEmpSearch(`${emp.employee_code} — ${emp.display_name}`);
    setEmpDropdownOpen(false);
    const filledKeys = new Set<string>(['employee_name', 'employee_id']);
    if (emp.department) filledKeys.add('department');
    if (emp.designation) filledKeys.add('designation');
    if (emp.doj) filledKeys.add('joining_date');
    if (emp.manager_name) filledKeys.add('reporting_manager');
    setAutoFilledKeys(filledKeys);

    setValues((prev) => ({
      ...prev,
      employee_name: emp.display_name,
      employee_id: emp.employee_code,
      department: emp.department || prev.department || '',
      designation: emp.designation || prev.designation || '',
      joining_date: emp.doj || prev.joining_date || '',
      reporting_manager: emp.manager_name || prev.reporting_manager || '',
      work_location: prev.work_location || company.city || '',
    }));
  };

  const handleFieldChange = (key: string, rawVal: string) => {
    const nextVal = MONEY_KEYS.includes(key) ? formatIndianCurrencyInput(rawVal) : rawVal;
    setValues((prev) => ({ ...prev, [key]: nextVal }));
    setAutoFilledKeys((prev) => {
      if (!prev.has(key)) return prev;
      const copy = new Set(prev);
      copy.delete(key);
      return copy;
    });
    setSaveStatus('saved');
  };

  // Interactive preview HTML: adds data-ls-field for click-to-focus & active highlight
  const previewBodyHtml = useMemo(() => {
    const raw = fillStudioTemplate(currentBodyHtml, allMergedValues, { signature: null, stamp: null });
    return raw.replace(
      /<mark class="ls-blank">\[([^\]]+)\]<\/mark>/g,
      (match, labelText) => {
        const matchedKey =
          requiredFields.find(
            (k) =>
              studioFieldLabel(k).toLowerCase() === String(labelText).toLowerCase() ||
              fieldDisplayLabel(k).toLowerCase() === String(labelText).toLowerCase()
          ) || '';
        const isActive = matchedKey && matchedKey === activeField;
        return `<mark class="ls-blank${isActive ? ' ls-field-active' : ''}" data-ls-field="${escHtml(matchedKey)}" title="Click to fill">[${escHtml(labelText)}]</mark>`;
      }
    );
  }, [currentBodyHtml, allMergedValues, requiredFields, activeField]);

  const handlePreviewClick = (e: React.MouseEvent<HTMLDivElement>) => {
    if (leftTab === 'edit') return;
    const target = (e.target as HTMLElement)?.closest('[data-ls-field]') as HTMLElement | null;
    const key = target?.getAttribute('data-ls-field');
    if (key) focusField(key);
  };

  const handleExecCmd = (cmd: string) => {
    document.execCommand(cmd);
    if (editorRef.current) {
      setWordings((prev) => ({ ...prev, [letterType]: editorRef.current?.innerHTML || '' }));
    }
  };

  const handleInsertField = (key: string) => {
    if (!key || !editorRef.current) return;
    editorRef.current.focus();
    const sel = window.getSelection();
    if (savedRangeRef.current && sel && editorRef.current.contains(savedRangeRef.current.startContainer)) {
      sel.removeAllRanges();
      sel.addRange(savedRangeRef.current);
    }
    document.execCommand('insertText', false, `{{${key}}}`);
    setWordings((prev) => ({ ...prev, [letterType]: editorRef.current?.innerHTML || '' }));
  };

  const handleSaveWording = async () => {
    const rawHtml = editorRef.current ? editorRef.current.innerHTML : currentBodyHtml;
    const unknown = findUnknownPlaceholders(rawHtml);
    if (unknown.length > 0) {
      showToast(`Unknown field(s): ${unknown.map((k) => `{{${k}}}`).join(', ')}. Please pick from Insert field.`, 'error');
      return;
    }
    setSaveStatus('saving');
    const clean = sanitizeLetterHtml(rawHtml);
    setWordings((prev) => ({ ...prev, [letterType]: clean }));
    await saveStudioWording(orgId, letterType, clean, company);
    setSaveStatus('saved');
    showToast(`${STANDARD_STUDIO_LETTERS[letterType].name} wording saved.`);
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

  const handlePrintPdf = (isDraft = true) => {
    const filled = fillStudioTemplate(currentBodyHtml, allMergedValues, { signature: null, stamp: null });
    const regAddr = formatRegisteredAddress(company);
    const joinParts = (parts: (string | undefined)[]) =>
      parts.filter(Boolean).map((p) => escHtml(p)).join(' &nbsp;|&nbsp; ');

    const headHtml = company.pre_printed_mode
      ? ''
      : `${logoUrl ? `<img class="ls-logo" src="${escHtml(logoUrl)}" alt="Logo">` : '<span></span>'}
         <div class="ls-head-text">
           <strong>${escHtml(company.company_name || '')}</strong>
           ${regAddr ? `<p>${escHtml(regAddr).replace(/\n/g, '<br>')}</p>` : ''}
           <p>${joinParts([company.phone, company.email, company.website])}</p>
         </div>`;

    const footHtml = company.pre_printed_mode
      ? ''
      : `${company.cin || company.gstin ? `<p>${joinParts([company.cin && `CIN: ${company.cin}`, company.gstin && `GSTIN: ${company.gstin}`])}</p>` : ''}
         <p>${escHtml(company.footer_note || '')}</p>`;

    const popup = window.open('', '_blank', 'width=900,height=1000');
    if (!popup) {
      showToast('Please allow popups to download or print PDF.', 'error');
      return;
    }
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(STANDARD_STUDIO_LETTERS[letterType].name)}</title>
<style>
  @page { size: A4; margin: ${company.pre_printed_mode ? `${company.top_margin_mm ?? 30}mm 16mm ${company.bottom_margin_mm ?? 20}mm` : '12mm 16mm 14mm'}; }
  body { margin:0; font:10.5pt/1.55 "Inter","Segoe UI",Calibri,sans-serif; color:#111; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .wm { position:fixed; inset:0; display:flex; align-items:center; justify-content:center; pointer-events:none; font-size:84pt; font-weight:800; color:rgba(15,23,42,0.06); transform:rotate(-32deg); letter-spacing:10px; }
  .ls-head { display:flex; justify-content:space-between; align-items:center; gap:16px; padding-bottom:10px; border-bottom:2.5px solid ${escHtml(company.accent || '#07563D')}; margin-bottom:14px; }
  .ls-head-text { text-align:right; font-size:9pt; line-height:1.4; }
  .ls-head-text strong { font-size:14.5pt; color:${escHtml(company.accent || '#07563D')}; display:block; }
  .ls-head-text p, .ls-foot p { margin:0; }
  .ls-logo { max-height:19mm; max-width:50mm; object-fit:contain; }
  .ls-foot { border-top:1px solid ${escHtml(company.accent || '#07563D')}; padding-top:7px; text-align:center; font-size:8pt; color:#475569; margin-top:24px; }
  .ls-split { display:flex; justify-content:space-between; }
  .ls-title { text-align:center; font-weight:700; font-size:12pt; margin:14px 0; text-transform:uppercase; }
  .ls-sign, .ls-accept, .ls-salary { break-inside:avoid; }
  .ls-sign { margin-top:20px; }
  .ls-accept { margin-top:22px; border-top:1px dashed #64748b; padding-top:10px; }
  .ls-salary { width:100%; border-collapse:collapse; margin-top:8px; }
  .ls-salary th, .ls-salary td { border:1px solid #94a3b8; padding:5px 9px; text-align:right; font-size:9.5pt; }
  .ls-salary th:first-child, .ls-salary td:first-child { text-align:left; }
  .ls-salary th { background:#f1f5f9; }
  .ls-blank { display:none; }
  ol { margin:0 0 11px 20px; } li { margin-bottom:5px; } p { margin:0 0 10px; }
</style></head><body>
${isDraft ? '<div class="wm">DRAFT</div>' : ''}
${headHtml ? `<div class="ls-head">${headHtml}</div>` : ''}
<div>${filled}</div>
${footHtml ? `<div class="ls-foot">${footHtml}</div>` : ''}
<script>window.onload=function(){window.print();};</script>
</body></html>`);
    popup.document.close();
  };

  const handleConfirmIssue = async () => {
    setIsIssuing(true);
    try {
      const filled = fillStudioTemplate(currentBodyHtml, allMergedValues, { signature: null, stamp: null });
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
        showToast(res.error || 'Could not issue letter right now.', 'error');
        return;
      }
      setShowIssueConfirm(false);
      showToast(`Letter issued with reference ${res.refNo}.`);
      setShowIssued(true);
    } finally {
      setIsIssuing(false);
    }
  };

  if (!isOpen) return null;

  const filteredTypes = STUDIO_LETTER_ORDER.filter((t) =>
    STANDARD_STUDIO_LETTERS[t].name.toLowerCase().includes(typeSearch.toLowerCase())
  );

  const filteredEmployees = employees.filter((e) => {
    const q = empSearch.trim().toLowerCase();
    if (!q) return true;
    return (
      e.display_name.toLowerCase().includes(q) ||
      e.employee_code.toLowerCase().includes(q) ||
      e.department.toLowerCase().includes(q)
    );
  });

  const regAddr = formatRegisteredAddress(company);
  const missingLetterhead = !company.pre_printed_mode && (!logoUrl || !regAddr);
  const annualCtcNum = Number(String(values.annual_ctc || '').replace(/[^\d]/g, ''));
  const monthlyGrossPreview = annualCtcNum > 0 ? Math.round(annualCtcNum / 12) : 0;

  return (
    <div className="fixed inset-0 z-[80] h-screen w-screen overflow-hidden flex flex-col bg-slate-100">
      {/* ==================== 56px SINGLE-LINE TOP BAR ==================== */}
      <header className="h-14 bg-[#07563D] text-white px-3 sm:px-4 flex items-center justify-between gap-2 shrink-0 shadow-sm z-20">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 h-10 px-2.5 rounded-lg hover:bg-white/15 text-xs font-semibold whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-4 h-4" />
            <span className="hidden sm:inline">Back</span>
          </button>

          <div className="h-5 w-px bg-white/20 shrink-0 hidden sm:block" />

          {/* Searchable Letter Type Dropdown */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setTypeMenuOpen((o) => !o);
                setSetupMenuOpen(false);
                setMoreMenuOpen(false);
              }}
              className="inline-flex items-center gap-2 h-10 px-3 rounded-lg bg-white/10 hover:bg-white/20 text-sm font-bold whitespace-nowrap"
            >
              <span>{STANDARD_STUDIO_LETTERS[letterType].name}</span>
              <ChevronDown className="w-4 h-4 opacity-80" />
            </button>

            {typeMenuOpen && (
              <div className="absolute left-0 top-12 w-64 bg-white text-slate-900 rounded-xl shadow-xl border border-slate-200 overflow-hidden z-50">
                <div className="p-2 border-b border-slate-100 relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-4 top-4.5" />
                  <input
                    autoFocus
                    value={typeSearch}
                    onChange={(e) => setTypeSearch(e.target.value)}
                    placeholder="Find a letter type..."
                    className="w-full pl-8 pr-2 py-1.5 text-xs border border-slate-200 rounded-lg outline-none focus:border-[#07563D]"
                  />
                </div>
                <div className="max-h-72 overflow-y-auto p-1">
                  {filteredTypes.map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => {
                        setLetterType(t);
                        setTypeMenuOpen(false);
                        setTypeSearch('');
                      }}
                      className={`w-full text-left px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between ${
                        letterType === t ? 'bg-emerald-50 text-[#07563D]' : 'hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <span>{STANDARD_STUDIO_LETTERS[t].name}</span>
                      {letterType === t && <Check className="w-3.5 h-3.5" />}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          <span className="hidden md:inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-900/60 text-emerald-100 text-[11px] font-medium whitespace-nowrap">
            Draft · {saveStatus === 'saving' ? 'Saving...' : 'Saved'}
          </span>
        </div>

        {/* Right Actions: Setup, More, 1 Primary Button */}
        <div className="flex items-center gap-1.5 shrink-0">
          {/* Setup menu */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setSetupMenuOpen((o) => !o);
                setMoreMenuOpen(false);
                setTypeMenuOpen(false);
              }}
              className="inline-flex items-center gap-1 h-10 px-3 rounded-lg hover:bg-white/15 text-xs font-semibold whitespace-nowrap"
            >
              <span>Setup</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {setupMenuOpen && (
              <div className="absolute right-0 top-12 w-56 bg-white text-slate-800 rounded-xl shadow-xl border border-slate-200 p-1 z-50 text-xs font-semibold">
                <button type="button" onClick={() => { setShowLetterhead(true); setSetupMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-[#07563D]" /> Letterhead
                </button>
                <button type="button" onClick={() => { setShowAuthorities(true); setSetupMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-[#07563D]" /> Signing authorities
                </button>
                <button type="button" onClick={() => { setShowWorkflow(true); setSetupMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 flex items-center gap-2">
                  <Settings className="w-4 h-4 text-[#07563D]" /> Approval flow & salary
                </button>
              </div>
            )}
          </div>

          {/* More menu */}
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen((o) => !o);
                setSetupMenuOpen(false);
                setTypeMenuOpen(false);
              }}
              className="inline-flex items-center gap-1 h-10 px-3 rounded-lg hover:bg-white/15 text-xs font-semibold whitespace-nowrap"
            >
              <span>More</span>
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
            {moreMenuOpen && (
              <div className="absolute right-0 top-12 w-52 bg-white text-slate-800 rounded-xl shadow-xl border border-slate-200 p-1 z-50 text-xs font-semibold">
                <button type="button" onClick={() => { setShowIssued(true); setMoreMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 flex items-center gap-2">
                  <FileCheck2 className="w-4 h-4 text-[#07563D]" /> Issued letters
                </button>
                <button type="button" onClick={() => { handlePrintPdf(true); setMoreMenuOpen(false); }} className="w-full text-left px-3 py-2.5 rounded-lg hover:bg-slate-50 flex items-center gap-2">
                  <Printer className="w-4 h-4 text-[#07563D]" /> Download draft PDF
                </button>
              </div>
            )}
          </div>

          {/* Single Primary CTA (Desktop) */}
          <button
            type="button"
            onClick={() => setShowIssueConfirm(true)}
            className="hidden lg:inline-flex items-center gap-1.5 h-10 px-4 rounded-lg bg-white text-[#07563D] hover:bg-emerald-50 text-xs font-extrabold whitespace-nowrap shadow-sm"
          >
            <Send className="w-3.5 h-3.5" />
            Issue letter
          </button>
        </div>
      </header>

      {/* Mobile Tab Switcher (<1024px) */}
      <div className="lg:hidden flex border-b border-slate-200 bg-white shrink-0">
        <button
          type="button"
          onClick={() => setMobileView('details')}
          className={`flex-1 h-11 text-xs font-bold border-b-2 ${mobileView === 'details' ? 'border-[#07563D] text-[#07563D]' : 'border-transparent text-slate-500'}`}
        >
          Details ({filledCount}/{requiredFields.length})
        </button>
        <button
          type="button"
          onClick={() => setMobileView('preview')}
          className={`flex-1 h-11 text-xs font-bold border-b-2 ${mobileView === 'preview' ? 'border-[#07563D] text-[#07563D]' : 'border-transparent text-slate-500'}`}
        >
          Preview
        </button>
      </div>

      {/* ==================== TWO-COLUMN WORKSPACE ==================== */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        {/* LEFT COLUMN (380px on desktop) — ONLY THIS SCROLLS */}
        <aside
          className={`${mobileView === 'details' ? 'flex' : 'hidden'} lg:flex flex-col w-full lg:w-[380px] shrink-0 bg-white border-r border-slate-200 min-h-0`}
        >
          {/* Segmented Tabs */}
          <div className="p-3 pb-2 border-b border-slate-100 shrink-0 space-y-2.5">
            <div className="grid grid-cols-2 p-1 rounded-xl bg-slate-100 gap-1">
              <button
                type="button"
                onClick={() => setLeftTab('fill')}
                className={`h-9 rounded-lg text-xs font-bold transition-colors ${leftTab === 'fill' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
              >
                Fill details
              </button>
              <button
                type="button"
                onClick={() => setLeftTab('edit')}
                className={`h-9 rounded-lg text-xs font-bold transition-colors ${leftTab === 'edit' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
              >
                Edit wording
              </button>
            </div>

            {leftTab === 'fill' && (
              <>
                {/* Employee Search First */}
                <div className="relative" onClick={(e) => e.stopPropagation()}>
                  <label className="block text-[11px] font-bold text-slate-600 mb-1">Employee</label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      value={empSearch}
                      onFocus={() => setEmpDropdownOpen(true)}
                      onChange={(e) => {
                        setEmpSearch(e.target.value);
                        setEmpDropdownOpen(true);
                      }}
                      placeholder={`Search ${employees.length} employees by name or ID...`}
                      className="w-full h-10 pl-9 pr-3 text-xs border border-slate-300 rounded-xl focus:border-[#07563D] focus:ring-2 focus:ring-emerald-100 outline-none"
                    />
                  </div>
                  {empDropdownOpen && (
                    <div className="absolute left-0 right-0 top-16 bg-white border border-slate-200 rounded-xl shadow-xl max-h-60 overflow-y-auto z-40 p-1">
                      {filteredEmployees.length === 0 ? (
                        <div className="p-3 text-xs text-slate-500 text-center">No matching employee found.</div>
                      ) : (
                        filteredEmployees.slice(0, 40).map((e) => (
                          <button
                            key={e.id}
                            type="button"
                            onClick={() => handleSelectEmployee(e)}
                            className="w-full text-left px-3 py-2 rounded-lg hover:bg-emerald-50 flex flex-col"
                          >
                            <span className="text-xs font-bold text-slate-900">{e.display_name}</span>
                            <span className="text-[11px] text-slate-500">{e.employee_code}{e.department ? ` · ${e.department}` : ''}</span>
                          </button>
                        ))
                      )}
                    </div>
                  )}
                </div>

                {/* Progress Bar + Next Empty */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-bold text-slate-700">
                      {filledCount} of {requiredFields.length} filled
                    </span>
                    <button
                      type="button"
                      onClick={handleNextEmpty}
                      className="font-bold text-[#07563D] hover:underline"
                    >
                      {emptyFields.length > 0 ? 'Next empty field →' : 'All complete ✓'}
                    </button>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-[#07563D] transition-all duration-300"
                      style={{ width: `${progressPct}%` }}
                    />
                  </div>
                </div>
              </>
            )}
          </div>

          {/* Scrollable Form Body */}
          <div className="flex-1 overflow-y-auto p-3 pb-24 lg:pb-6 space-y-2.5">
            {leftTab === 'fill' ? (
              (['letter_info', 'employee', 'job', 'salary', 'terms'] as GroupKey[]).map((gk) => {
                const keys = groupedFields[gk];
                if (!keys || keys.length === 0) return null;
                const open = openGroups[gk];
                const groupEmpty = keys.filter(
                  (k) => k !== 'ref_no' && (!allMergedValues[k] || !String(allMergedValues[k]).trim())
                ).length;

                return (
                  <div key={gk} className="border border-slate-200 rounded-xl overflow-hidden bg-white">
                    <button
                      type="button"
                      onClick={() => setOpenGroups((p) => ({ ...p, [gk]: !p[gk] }))}
                      className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-bold text-slate-800 hover:bg-slate-50"
                    >
                      <span className="flex items-center gap-1.5">
                        {open ? <ChevronDown className="w-3.5 h-3.5 text-slate-400" /> : <ChevronRight className="w-3.5 h-3.5 text-slate-400" />}
                        {GROUP_LABELS[gk]}
                      </span>
                      {groupEmpty > 0 ? (
                        <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-bold">
                          {groupEmpty} left
                        </span>
                      ) : (
                        <span className="text-emerald-600 text-[10px] font-bold">Done</span>
                      )}
                    </button>

                    {open && (
                      <div className="p-3 pt-1 border-t border-slate-100 grid grid-cols-2 gap-2.5">
                        {keys.map((k) => {
                          const isLong = LONG_KEYS.includes(k) || k === 'employee_name' || k === 'subject' || k === 'employee_address' || k === 'annual_ctc' || k === 'incentive_reason';
                          const isDate = k.endsWith('_date');
                          const isMoney = MONEY_KEYS.includes(k);
                          const isReadOnlyRef = k === 'ref_no';
                          const val = allMergedValues[k] ?? '';
                          const fromRecord = autoFilledKeys.has(k);

                          return (
                            <div key={k} className={isLong ? 'col-span-2' : 'col-span-2 sm:col-span-1'}>
                              <div className="flex items-center justify-between gap-1 mb-1">
                                <label htmlFor={`ls-f-${k}`} className="text-[11px] font-semibold text-slate-700">
                                  {fieldDisplayLabel(k)}
                                </label>
                                {fromRecord && (
                                  <span className="inline-flex items-center gap-0.5 text-[9.5px] font-semibold text-emerald-700">
                                    <UserCheck className="w-2.5 h-2.5" /> Record
                                  </span>
                                )}
                              </div>

                              {LONG_KEYS.includes(k) ? (
                                <textarea
                                  id={`ls-f-${k}`}
                                  ref={(el) => { fieldRefs.current[k] = el; }}
                                  rows={2}
                                  value={val}
                                  onFocus={() => setActiveField(k)}
                                  onBlur={() => setActiveField(null)}
                                  onChange={(e) => handleFieldChange(k, e.target.value)}
                                  className="w-full p-2 text-xs border border-slate-300 rounded-lg focus:border-[#07563D] focus:ring-2 focus:ring-emerald-100 outline-none"
                                />
                              ) : (
                                <input
                                  id={`ls-f-${k}`}
                                  ref={(el) => { fieldRefs.current[k] = el; }}
                                  type={isDate ? 'date' : 'text'}
                                  readOnly={isReadOnlyRef}
                                  inputMode={isMoney ? 'numeric' : undefined}
                                  placeholder={isMoney ? 'e.g. 4,50,000' : undefined}
                                  value={val}
                                  onFocus={() => setActiveField(k)}
                                  onBlur={() => setActiveField(null)}
                                  onChange={(e) => handleFieldChange(k, e.target.value)}
                                  className={`w-full h-10 px-2.5 text-xs border rounded-lg outline-none ${
                                    isReadOnlyRef
                                      ? 'bg-slate-50 border-slate-200 text-slate-500 cursor-not-allowed'
                                      : 'bg-white border-slate-300 focus:border-[#07563D] focus:ring-2 focus:ring-emerald-100'
                                  }`}
                                />
                              )}

                              {isReadOnlyRef && (
                                <p className="text-[10px] text-slate-500 mt-0.5">Assigned automatically when issued.</p>
                              )}
                              {k === 'annual_ctc' && monthlyGrossPreview > 0 && (
                                <p className="text-[10.5px] font-semibold text-emerald-700 mt-0.5">
                                  Monthly CTC: ₹{monthlyGrossPreview.toLocaleString('en-IN')} / month
                                </p>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })
            ) : (
              /* Edit Wording Controls */
              <div className="space-y-3 text-xs">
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
                      className="w-10 h-10 flex items-center justify-center rounded-lg border border-slate-200 bg-white hover:bg-emerald-50"
                    >
                      <b.icon className="w-4 h-4" />
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">Insert field</label>
                  <select
                    defaultValue=""
                    onChange={(e) => {
                      handleInsertField(e.target.value);
                      e.target.value = '';
                    }}
                    className="w-full h-10 px-2.5 border border-slate-300 rounded-lg bg-white text-xs"
                  >
                    <option value="">Choose a field to insert…</option>
                    {ALL_STUDIO_FIELDS.filter((k) => !COMPANY_KEYS.includes(k) || k === 'company_name').map((k) => (
                      <option key={k} value={k}>{fieldDisplayLabel(k)}</option>
                    ))}
                  </select>
                </div>

                <p className="text-[11px] text-slate-600 leading-relaxed">
                  Click anywhere on the A4 letter to edit wording directly. Changes save safely for your company only.
                </p>

                <button
                  type="button"
                  onClick={handleSaveWording}
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#07563D] hover:bg-[#064a34] text-white font-bold"
                >
                  <Save className="w-4 h-4" /> Save wording
                </button>

                <button
                  type="button"
                  onClick={handleRestoreDefault}
                  className="w-full h-10 inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-slate-700 font-semibold"
                >
                  <RotateCcw className="w-4 h-4" /> Restore standard wording
                </button>

                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                  Default wording is a starting point and should be reviewed by your company&apos;s HR or legal adviser.
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* RIGHT COLUMN — FLUID A4 PREVIEW (ONLY THIS SCROLLS) */}
        <section
          className={`${mobileView === 'preview' ? 'flex' : 'hidden'} lg:flex flex-1 flex-col min-w-0 min-h-0 bg-slate-200/80`}
        >
          {/* Preview Toolbar */}
          <div className="h-11 px-4 bg-white border-b border-slate-200 flex items-center justify-between gap-2 shrink-0 text-xs">
            <span className="font-semibold text-slate-600 truncate">
              {company.company_name} · A4 preview
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => { setFitMode(false); setZoom((z) => Math.max(0.4, Number((z - 0.1).toFixed(2)))); }}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"
                title="Zoom out"
              >
                <ZoomOut className="w-3.5 h-3.5" />
              </button>
              <span className="w-12 text-center font-bold text-slate-700">{Math.round(zoom * 100)}%</span>
              <button
                type="button"
                onClick={() => { setFitMode(false); setZoom((z) => Math.min(1.4, Number((z + 0.1).toFixed(2)))); }}
                className="w-8 h-8 flex items-center justify-center rounded-lg border border-slate-200 hover:bg-slate-50"
                title="Zoom in"
              >
                <ZoomIn className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => { setFitMode(true); computeFitZoom(); }}
                className={`px-2.5 h-8 rounded-lg font-semibold border ${fitMode ? 'bg-emerald-50 border-emerald-200 text-[#07563D]' : 'border-slate-200 hover:bg-slate-50'}`}
              >
                Fit width
              </button>
            </div>
          </div>

          {/* Scrollable Preview Stage */}
          <div ref={stageRef} className="flex-1 overflow-auto p-4 sm:p-6 pb-24 lg:pb-8 space-y-3">
            {missingLetterhead && (
              <div className="max-w-[210mm] mx-auto p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-2 font-semibold">
                  <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                  Add your company logo and address so this letter looks official.
                </span>
                <button
                  type="button"
                  onClick={() => setShowLetterhead(true)}
                  className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold"
                >
                  Letterhead settings
                </button>
              </div>
            )}

            <div
              className={`ls-sheet ${leftTab === 'edit' ? 'ls-editing' : ''}`}
              style={{ ['--ls-accent' as any]: company.accent || '#07563D', zoom }}
            >
              <div className="ls-draft-watermark">
                <span>DRAFT</span>
              </div>

              {!company.pre_printed_mode && (
                <header className="ls-head">
                  {logoUrl ? (
                    <img className="ls-logo" src={logoUrl} alt="Company logo" />
                  ) : (
                    <span
                      className="ls-logo-placeholder"
                      onClick={() => setShowLetterhead(true)}
                      title="Click to upload company logo"
                    >
                      Add logo
                    </span>
                  )}
                  <div className="ls-head-text">
                    <strong>{company.company_name}</strong>
                    {regAddr && (
                      <p>
                        {regAddr.split('\n').map((line, i, arr) => (
                          <React.Fragment key={i}>
                            {line}
                            {i < arr.length - 1 && <br />}
                          </React.Fragment>
                        ))}
                      </p>
                    )}
                    <p>{[company.phone, company.email, company.website].filter(Boolean).join('  |  ')}</p>
                  </div>
                </header>
              )}

              <div
                ref={editorRef}
                className="ls-letter"
                contentEditable={leftTab === 'edit'}
                suppressContentEditableWarning
                onClick={handlePreviewClick}
                onInput={(e) => {
                  if (leftTab === 'edit') {
                    setWordings((prev) => ({ ...prev, [letterType]: (e.currentTarget as HTMLDivElement).innerHTML }));
                  }
                }}
                onMouseUp={() => {
                  const s = window.getSelection();
                  if (leftTab === 'edit' && s?.rangeCount) savedRangeRef.current = s.getRangeAt(0).cloneRange();
                }}
                dangerouslySetInnerHTML={{ __html: leftTab === 'edit' ? currentBodyHtml : previewBodyHtml }}
              />

              {!company.pre_printed_mode && (
                <footer className="ls-foot">
                  {(company.cin || company.gstin) && (
                    <p>{[company.cin && `CIN: ${company.cin}`, company.gstin && `GSTIN: ${company.gstin}`].filter(Boolean).join('  |  ')}</p>
                  )}
                  <p>{company.footer_note || 'This letter is confidential and intended only for the addressee.'}</p>
                </footer>
              )}
            </div>
          </div>
        </section>
      </div>

      {/* Mobile Fixed Bottom Action Bar (<1024px) */}
      <div className="lg:hidden fixed bottom-0 left-0 right-0 p-3 bg-white border-t border-slate-200 z-30">
        <button
          type="button"
          onClick={() => setShowIssueConfirm(true)}
          className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-xl bg-[#07563D] text-white text-sm font-bold shadow-sm"
        >
          <Send className="w-4 h-4" />
          Issue letter
        </button>
      </div>

      {/* ==================== ISSUE CONFIRMATION MODAL ==================== */}
      {showIssueConfirm && (
        <div className="fixed inset-0 z-[95] bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl max-w-md w-full p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-extrabold text-slate-900">Issue letter</h3>
              <button type="button" onClick={() => setShowIssueConfirm(false)} className="p-1 text-slate-400 hover:text-slate-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            {emptyFields.length > 0 ? (
              <div className="space-y-3 text-xs">
                <p className="text-slate-700">
                  Please complete these <strong>{emptyFields.length}</strong> missing field(s) before issuing:
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {emptyFields.map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        setShowIssueConfirm(false);
                        focusField(k);
                      }}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 font-bold hover:bg-amber-100"
                    >
                      {fieldDisplayLabel(k)} →
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5">
                  <div className="flex justify-between"><span className="text-slate-500">Letter type</span><strong>{STANDARD_STUDIO_LETTERS[letterType].name}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">Employee</span><strong>{allMergedValues.employee_name || '-'} ({allMergedValues.employee_id || '-'})</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">Signatory</span><strong>{company.signatory_name || 'HR Head'}</strong></div>
                  <div className="flex justify-between"><span className="text-slate-500">Reference no.</span><span className="text-slate-600">Assigned on issue</span></div>
                </div>
                <p className="text-[11px] text-slate-500">
                  Once issued, this letter is permanently saved and cannot be edited (you can revoke it later with a reason).
                </p>
                <div className="flex justify-end gap-2 pt-1">
                  <button type="button" onClick={() => setShowIssueConfirm(false)} className="h-10 px-4 rounded-xl border border-slate-300 font-semibold">
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleConfirmIssue}
                    disabled={isIssuing}
                    className="h-10 px-5 rounded-xl bg-[#07563D] hover:bg-[#064a34] text-white font-bold"
                  >
                    {isIssuing ? 'Issuing...' : 'Confirm & issue'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Setup & Register Panels */}
      {showLetterhead && (
        <LetterheadSettingsPanel
          orgId={orgId}
          orgName={orgDisplayName}
          letterheads={letterheads.length ? letterheads : [company]}
          activeId={company.id}
          onChange={async (updatedList, newActive) => {
            setLetterheads(updatedList);
            setCompany(newActive);
            setLogoUrl(await resolveLetterAssetUrl(newActive.logo_data_url));
          }}
          onClose={() => setShowLetterhead(false)}
        />
      )}
      {showAuthorities && (
        <SigningAuthoritiesPanel orgId={orgId} onClose={() => setShowAuthorities(false)} />
      )}
      {showIssued && (
        <IssuedLettersPanel orgId={orgId} onClose={() => setShowIssued(false)} />
      )}
      {showWorkflow && (
        <LetterWorkflowSettingsPanel
          orgId={orgId}
          refPrefix={company.ref_prefix || 'CO'}
          onClose={() => setShowWorkflow(false)}
        />
      )}
    </div>
  );
};
