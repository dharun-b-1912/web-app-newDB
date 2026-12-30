// src/services/letters/hrLetterStudioEngine.ts
// ============================================================================
// Joy PeopleHR — Multi-Tenant HR Letter Studio Engine
// Integrates all 9 standard letter templates (Offer, Appointment, Incentive,
// Increment, Promotion, Experience, Relieving, Warning, Custom) with dynamic
// {{field}} merge, Annexure A Salary Structure calculator, and Supabase persistence.
// ============================================================================

import { supabase, isSupabaseEnabled } from '../../lib/supabase';
import { LetterTemplateType } from './letterTemplateService';

export interface StudioLetterDefinition {
  type: LetterTemplateType;
  name: string;
  code: string;
  body: string;
}

export type EntityType =
  | 'PRIVATE_LIMITED'
  | 'PUBLIC_LIMITED'
  | 'LLP'
  | 'PARTNERSHIP'
  | 'PROPRIETORSHIP'
  | 'TRUST'
  | 'OTHER';

export interface LetterHeaderVisibility {
  logo: boolean;
  company_name: boolean;
  tagline: boolean;
  address: boolean;
  phone: boolean;
  email: boolean;
  website: boolean;
}

export interface LetterFooterVisibility {
  registered_office: boolean;
  cin: boolean;
  phone: boolean;
  email: boolean;
  website: boolean;
  branches: boolean;
  confidentiality: boolean;
  page_numbers: boolean;
}

export interface CompanyLetterSettings {
  id?: string;
  organization_id: string;
  label?: string;
  is_default?: boolean;
  company_name: string;
  trade_name?: string;
  entity_type?: EntityType;
  company_address: string;
  registered_address_line1?: string;
  registered_address_line2?: string;
  city?: string;
  state?: string;
  pin?: string;
  corporate_address?: string;
  phone: string;
  fax?: string;
  email: string;
  website: string;
  cin: string;
  gstin: string;
  pan?: string;
  tan?: string;
  show_pan?: boolean;
  show_tan?: boolean;
  tagline?: string;
  logo_position?: 'left' | 'center' | 'right';
  font_family?: string;
  divider_style?: 'solid' | 'double' | 'dashed' | 'none';
  header_visibility?: LetterHeaderVisibility;
  footer_visibility?: LetterFooterVisibility;
  branch_addresses?: string;
  pre_printed_mode?: boolean;
  top_margin_mm?: number;
  bottom_margin_mm?: number;
  ref_prefix: string;
  signatory_name: string;
  signatory_designation: string;
  footer_note: string;
  accent: string;
  logo_data_url?: string | null;
  signature_data_url?: string | null;
  stamp_data_url?: string | null;
}

export const DEFAULT_HEADER_VISIBILITY: LetterHeaderVisibility = {
  logo: true,
  company_name: true,
  tagline: true,
  address: true,
  phone: true,
  email: true,
  website: true,
};

export const DEFAULT_FOOTER_VISIBILITY: LetterFooterVisibility = {
  registered_office: true,
  cin: true,
  phone: true,
  email: true,
  website: true,
  branches: false,
  confidentiality: true,
  page_numbers: true,
};

export const ENTITY_TYPE_OPTIONS: { value: EntityType; label: string }[] = [
  { value: 'PRIVATE_LIMITED', label: 'Private Limited' },
  { value: 'PUBLIC_LIMITED', label: 'Public Limited' },
  { value: 'LLP', label: 'LLP' },
  { value: 'PARTNERSHIP', label: 'Partnership' },
  { value: 'PROPRIETORSHIP', label: 'Proprietorship' },
  { value: 'TRUST', label: 'Trust' },
  { value: 'OTHER', label: 'Other' },
];

export const LETTER_FONT_OPTIONS: { value: string; label: string }[] = [
  { value: 'Calibri, "Segoe UI", system-ui, sans-serif', label: 'Calibri / Segoe UI (Modern)' },
  { value: 'Georgia, "Times New Roman", serif', label: 'Georgia / Serif (Formal)' },
  { value: 'Arial, Helvetica, sans-serif', label: 'Arial / Helvetica (Clean)' },
  { value: '"Noto Sans", "Segoe UI", system-ui, sans-serif', label: 'Noto Sans (Crisp ₹)' },
];

export function formatRegisteredAddress(c: CompanyLetterSettings): string {
  const parts = [
    c.registered_address_line1,
    c.registered_address_line2,
    [c.city, c.state, c.pin].filter(Boolean).join(', '),
  ].filter((x) => x && x.trim().length > 0);
  if (parts.length > 0) return parts.join('\n');
  return c.company_address || '';
}

/** Companies Act, 2013 (Sec. 12) missing-field check for Indian business letters */
export function getSec12ComplianceWarnings(c: CompanyLetterSettings): string[] {
  const warnings: string[] = [];
  if (!c.company_name?.trim()) warnings.push('Legal company name');
  if (!formatRegisteredAddress(c).trim()) warnings.push('Registered office address');
  const isCompanyOrLlp = !c.entity_type || ['PRIVATE_LIMITED', 'PUBLIC_LIMITED', 'LLP'].includes(c.entity_type);
  if (isCompanyOrLlp && !c.cin?.trim()) warnings.push(c.entity_type === 'LLP' ? 'LLPIN' : 'CIN');
  if (!c.phone?.trim()) warnings.push('Telephone number');
  if (!c.email?.trim()) warnings.push('HR / official email');
  return warnings;
}

const head = (subject: string, greet = 'Dear {{first_name}},') => `
<p class="ls-split"><span>Ref: {{ref_no}}</span><span>Date: {{letter_date}}</span></p>
<p><strong>{{employee_name}}</strong><br>Employee ID: {{employee_id}}<br>{{employee_address}}</p>
<p class="ls-subject"><strong>Subject: ${subject}</strong></p>
<p>${greet}</p>`;

const sign = `
<div class="ls-sign"><p>Yours sincerely,<br>For <strong>{{company_name}}</strong></p>
<p>{{signature}}{{stamp}}</p>
<p><strong>{{signatory_name}}</strong><br>{{signatory_designation}}</p></div>`;

const accept = (text: string) => `
<div class="ls-accept"><p><strong>Acceptance</strong><br>${text}</p>
<p class="ls-split"><span>Signature: ______________</span><span>Name: {{employee_name}}</span><span>Date: ______________</span></p></div>`;

const salaryHead = '<p class="ls-subject"><strong>Annexure A: Salary structure</strong></p>{{salary_table}}';

export const STANDARD_STUDIO_LETTERS: Record<LetterTemplateType, StudioLetterDefinition> = {
  OFFER: {
    type: 'OFFER',
    name: 'Offer Letter',
    code: 'OFF',
    body:
      head('Offer of employment for the position of {{designation}}') +
      `
<p>With reference to your application and the interviews that followed, we are pleased to offer you the position of <strong>{{designation}}</strong> in the {{department}} department of {{company_name}}, based at {{work_location}}.</p>
<ol>
<li><strong>Date of joining:</strong> {{joining_date}}. This offer lapses if you do not join by this date, unless we extend it in writing.</li>
<li><strong>Compensation:</strong> Your annual cost to company (CTC) will be {{annual_ctc}}, as set out in Annexure A.</li>
<li><strong>Reporting to:</strong> {{reporting_manager}}.</li>
<li><strong>Probation:</strong> {{probation_months}} months from the date of joining.</li>
<li><strong>Conditions:</strong> This offer depends on satisfactory verification of your documents, references and background.</li>
</ol>
<p>Please bring the following on your joining day: educational certificates, identity and address proof, PAN and Aadhaar, previous relieving letter, last three salary slips, bank details and two passport photographs.</p>
<p>Kindly sign and return a copy of this letter by {{acceptance_date}} to confirm your acceptance. A detailed appointment letter will be issued on joining.</p>` +
      sign +
      accept('I accept this offer on the terms stated above and will join on {{joining_date}}.') +
      salaryHead,
  },
  APPOINTMENT: {
    type: 'APPOINTMENT',
    name: 'Appointment Letter',
    code: 'APT',
    body:
      head('Letter of appointment') +
      `
<p>Further to your acceptance of our offer, we are pleased to appoint you as <strong>{{designation}}</strong> in the {{department}} department with effect from <strong>{{joining_date}}</strong>, on the following terms.</p>
<ol>
<li><strong>Place of work:</strong> {{work_location}}. You may be transferred to any office or unit of the company as business requires.</li>
<li><strong>Compensation:</strong> Your annual CTC is {{annual_ctc}} (Annexure A), subject to deductions required by law. Your salary is confidential.</li>
<li><strong>Probation and confirmation:</strong> You will be on probation for {{probation_months}} months. The period may be extended. Confirmation will be communicated in writing.</li>
<li><strong>Working hours and leave:</strong> As per company policy and applicable law.</li>
<li><strong>Notice period:</strong> Either side may end this employment by giving {{notice_days}} days' written notice or salary in lieu. During probation, the notice period is as per company policy.</li>
<li><strong>Exclusive service:</strong> You will not take up other employment or business without written permission.</li>
<li><strong>Confidentiality:</strong> You will not disclose company, client or employee information during or after your employment.</li>
<li><strong>Intellectual property:</strong> All work created in the course of your employment belongs to the company.</li>
<li><strong>Conduct:</strong> You will follow all company policies, including the code of conduct and the prevention of sexual harassment (POSH) policy.</li>
<li><strong>Termination:</strong> The company may end your employment without notice for proven misconduct, fraud or false information, after due process.</li>
<li><strong>Company property:</strong> You will return all company property and data when you leave.</li>
<li><strong>Jurisdiction:</strong> Disputes are subject to the courts at {{jurisdiction_city}}.</li>
</ol>
<p>We welcome you and wish you a successful career with us.</p>` +
      sign +
      accept('I have read and understood the above terms and accept this appointment.') +
      salaryHead,
  },
  INCENTIVE: {
    type: 'INCENTIVE',
    name: 'Incentive Letter',
    code: 'INC',
    body:
      head('Performance incentive') +
      `
<p>We are pleased to inform you that, in recognition of {{incentive_reason}}, you have been awarded an incentive of <strong>{{incentive_amount}}</strong> for the period {{incentive_period}}.</p>
<p>The amount will be paid with your salary for {{payout_month}}, subject to applicable taxes. This is a one-time payment. It does not form part of your fixed salary and does not create a right to future incentives.</p>
<p>Thank you for your contribution. We look forward to your continued good work.</p>` +
      sign,
  },
  INCREMENT: {
    type: 'INCREMENT',
    name: 'Increment Letter',
    code: 'REV',
    body:
      head('Revision of salary') +
      `
<p>Following the review of your performance for {{review_period}}, we are pleased to revise your annual CTC from {{previous_ctc}} to <strong>{{annual_ctc}}</strong>, with effect from <strong>{{effective_date}}</strong>.</p>
<p>The revised salary structure is given in Annexure A. All other terms of your employment remain unchanged. Please keep the details of this revision confidential.</p>
<p>We appreciate your efforts and look forward to your continued contribution.</p>` +
      sign +
      salaryHead,
  },
  PROMOTION: {
    type: 'PROMOTION',
    name: 'Promotion Letter',
    code: 'PRO',
    body:
      head('Promotion to {{new_designation}}') +
      `
<p>Congratulations. In recognition of your performance and contribution, we are pleased to promote you from {{designation}} to <strong>{{new_designation}}</strong> in the {{department}} department, with effect from <strong>{{effective_date}}</strong>.</p>
<p>In your new role you will report to {{reporting_manager}}. Your responsibilities will include:</p>
<p>{{responsibilities}}</p>
<p>Your revised annual CTC will be {{annual_ctc}}, as set out in Annexure A. All other terms of your employment remain unchanged.</p>
<p>We wish you every success in your new role.</p>` +
      sign +
      salaryHead,
  },
  EXPERIENCE: {
    type: 'EXPERIENCE',
    name: 'Experience Letter',
    code: 'EXP',
    body:
      `
<p class="ls-split"><span>Ref: {{ref_no}}</span><span>Date: {{letter_date}}</span></p>
<p class="ls-title">To whom it may concern</p>
<p class="ls-subject"><strong>Subject: Experience certificate</strong></p>
<p>This is to certify that <strong>{{employee_name}}</strong> (Employee ID: {{employee_id}}) was employed with {{company_name}} from <strong>{{joining_date}}</strong> to <strong>{{last_working_date}}</strong>. At the time of leaving, their designation was <strong>{{designation}}</strong> in the {{department}} department.</p>
<p>During this period, we found them to be sincere and hardworking, and their conduct was satisfactory.</p>
<p>We wish them success in their future endeavours.</p>` +
      sign,
  },
  RELIEVING: {
    type: 'RELIEVING',
    name: 'Relieving Letter',
    code: 'REL',
    body:
      head('Relieving letter') +
      `
<p>This refers to your resignation dated {{resignation_date}}. We confirm that your resignation has been accepted and that you are relieved from your duties as <strong>{{designation}}</strong> at the close of business on <strong>{{last_working_date}}</strong>.</p>
<p>You were employed with us from {{joining_date}} to {{last_working_date}}. You have handed over your responsibilities and company property. Your full and final settlement will be processed as per company policy and applicable law.</p>
<p>Your obligations of confidentiality continue after your employment ends.</p>
<p>We thank you for your contribution and wish you the very best.</p>` +
      sign,
  },
  WARNING: {
    type: 'WARNING',
    name: 'Warning Letter',
    code: 'WRN',
    body:
      head('Warning regarding {{warning_subject}}') +
      `
<p>It has been brought to our notice that on {{incident_date}} the following occurred:</p>
<p>{{incident_details}}</p>
<p>This is a breach of company policy and of the standard of conduct expected from you. Please treat this letter as a written warning.</p>
<p>You may give your written explanation within {{reply_days}} days of receiving this letter. We expect immediate and sustained improvement. A repetition may lead to further disciplinary action as per company policy and applicable law.</p>` +
      sign +
      accept('I acknowledge receipt of this letter.'),
  },
  CUSTOM: {
    type: 'CUSTOM',
    name: 'Custom Letter',
    code: 'GEN',
    body: head('{{subject}}') + '\n<p>{{letter_body}}</p>' + sign,
  },
};

export const STUDIO_LETTER_ORDER: LetterTemplateType[] = [
  'OFFER',
  'APPOINTMENT',
  'INCENTIVE',
  'INCREMENT',
  'PROMOTION',
  'EXPERIENCE',
  'RELIEVING',
  'WARNING',
  'CUSTOM',
];

export const COMPANY_KEYS = [
  'company_name',
  'company_address',
  'signatory_name',
  'signatory_designation',
  'signature',
  'stamp',
];
export const AUTO_KEYS = ['first_name', 'salary_table'];
export const LONG_KEYS = ['employee_address', 'letter_body', 'incident_details', 'responsibilities'];
export const MONEY_KEYS = ['annual_ctc', 'previous_ctc', 'incentive_amount'];

export const ALL_STUDIO_FIELDS: string[] = Array.from(
  new Set(
    Object.values(STANDARD_STUDIO_LETTERS).flatMap((t) =>
      [...t.body.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])
    )
  )
);

export function studioFieldLabel(k: string): string {
  return (k[0].toUpperCase() + k.slice(1).replace(/_/g, ' '))
    .replace(/\bctc\b/i, 'CTC')
    .replace(/^Ref no$/, 'Reference number');
}

export function escHtml(s: unknown): string {
  return String(s ?? '').replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );
}

const rupees = (n: number) => '₹' + Math.round(n).toLocaleString('en-IN');
const parseAmount = (v: unknown) => Number(String(v ?? '').replace(/[,₹\s]/g, ''));

export function calculateSalarySplit(ctc: number) {
  const monthly = Math.round(ctc / 12);
  const basic = Math.round(monthly * 0.5);
  const hra = Math.round(basic * 0.4);
  const pf = Math.round(Math.min(basic, 15000) * 0.12);
  return { basic, hra, pf, special: monthly - basic - hra - pf, monthly };
}

export function buildSalaryTableHtml(ctc: number): string {
  const s = calculateSalarySplit(ctc);
  const row = (name: string, m: number, y = m * 12, tag = 'td') =>
    `<tr><${tag}>${name}</${tag}><${tag}>${rupees(m)}</${tag}><${tag}>${rupees(y)}</${tag}></tr>`;
  return (
    '<table class="ls-salary"><tr><th>Component</th><th>Monthly</th><th>Yearly</th></tr>' +
    row('Basic salary', s.basic) +
    row('House rent allowance', s.hra) +
    row('Special allowance', s.special) +
    row('Gross salary', s.monthly - s.pf, (s.monthly - s.pf) * 12, 'th') +
    row('Employer PF contribution', s.pf) +
    row('Cost to company', s.monthly, ctc, 'th') +
    '</table>'
  );
}

export function fieldsInHtml(html: string): string[] {
  return Array.from(new Set([...html.matchAll(/\{\{(\w+)\}\}/g)].map((m) => m[1])));
}

export function inputFieldsForHtml(html: string): string[] {
  const keys = fieldsInHtml(html).filter((k) => !COMPANY_KEYS.includes(k) && !AUTO_KEYS.includes(k));
  if (html.includes('{{first_name}}') && !keys.includes('employee_name')) keys.unshift('employee_name');
  if (html.includes('{{salary_table}}') && !keys.includes('annual_ctc')) keys.push('annual_ctc');
  return keys;
}

function formatStudioValue(key: string, v: string): string {
  if (key.endsWith('_date') && /^\d{4}-\d{2}-\d{2}$/.test(v)) {
    return new Date(v + 'T00:00:00').toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  if (MONEY_KEYS.includes(key) && parseAmount(v) > 0) return rupees(parseAmount(v));
  return escHtml(v).replace(/\n/g, '<br>');
}

export function fillStudioTemplate(
  html: string,
  values: Record<string, string | undefined>,
  images: { signature?: string | null; stamp?: string | null } = {}
): string {
  return String(html || '').replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    if (key === 'signature') {
      return images.signature ? `<img class="ls-signature" src="${escHtml(images.signature)}" alt="signature">` : '';
    }
    if (key === 'stamp') {
      return images.stamp ? `<img class="ls-stamp" src="${escHtml(images.stamp)}" alt="stamp">` : '';
    }
    let v = values[key];
    if (key === 'first_name') v = String(values.employee_name || '').trim().split(/\s+/)[0];
    if (key === 'salary_table' && parseAmount(values.annual_ctc) > 0) {
      return buildSalaryTableHtml(parseAmount(values.annual_ctc));
    }
    if (!String(v ?? '').trim()) {
      return `<mark class="ls-blank">[${studioFieldLabel(key === 'salary_table' ? 'annual_ctc' : key)}]</mark>`;
    }
    return formatStudioValue(key, String(v).trim());
  });
}

// Local org-scoped fallback keys
const lsCompanyKey = (orgId: string) => `joy_ls_company_${orgId}`;
const lsWordingKey = (orgId: string) => `joy_ls_wording_${orgId}`;

export function defaultCompanyLetterSettings(orgId: string, orgName: string): CompanyLetterSettings {
  return {
    organization_id: orgId,
    label: 'Head Office',
    is_default: true,
    company_name: orgName || 'Your Company',
    trade_name: '',
    entity_type: 'PRIVATE_LIMITED',
    company_address: '',
    registered_address_line1: '',
    registered_address_line2: '',
    city: '',
    state: '',
    pin: '',
    corporate_address: '',
    phone: '',
    fax: '',
    email: '',
    website: '',
    cin: '',
    gstin: '',
    pan: '',
    tan: '',
    show_pan: false,
    show_tan: false,
    tagline: '',
    logo_position: 'left',
    font_family: 'Calibri, "Segoe UI", system-ui, sans-serif',
    divider_style: 'solid',
    header_visibility: { ...DEFAULT_HEADER_VISIBILITY },
    footer_visibility: { ...DEFAULT_FOOTER_VISIBILITY },
    branch_addresses: '',
    pre_printed_mode: false,
    top_margin_mm: 12,
    bottom_margin_mm: 14,
    ref_prefix: (orgName || 'CO').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'CO',
    signatory_name: 'HR Head',
    signatory_designation: 'HR Manager',
    footer_note: 'This letter is confidential and intended only for the addressee.',
    accent: '#07563D',
    logo_data_url: null,
    signature_data_url: null,
    stamp_data_url: null,
  };
}

function hydrateLetterhead(row: any, orgId: string, orgName: string): CompanyLetterSettings {
  const base = defaultCompanyLetterSettings(orgId, orgName);
  return {
    ...base,
    ...row,
    header_visibility: { ...DEFAULT_HEADER_VISIBILITY, ...(row?.header_visibility || {}) },
    footer_visibility: { ...DEFAULT_FOOTER_VISIBILITY, ...(row?.footer_visibility || {}) },
  };
}

export async function fetchAllLetterheads(
  orgId: string,
  orgName: string
): Promise<CompanyLetterSettings[]> {
  if (isSupabaseEnabled && orgId) {
    try {
      const { data, error } = await supabase
        .from('letter_company_settings')
        .select('*')
        .eq('organization_id', orgId)
        .order('is_default', { ascending: false })
        .order('created_at', { ascending: true });
      if (!error && Array.isArray(data) && data.length > 0) {
        return data.map((r) => hydrateLetterhead(r, orgId, orgName));
      }
    } catch (_) {}
  }
  const single = await fetchCompanyLetterSettings(orgId, orgName);
  return [single];
}

export async function fetchCompanyLetterSettings(
  orgId: string,
  orgName: string
): Promise<CompanyLetterSettings> {
  if (isSupabaseEnabled && orgId) {
    try {
      const { data, error } = await supabase
        .from('letter_company_settings')
        .select('*')
        .eq('organization_id', orgId)
        .order('is_default', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (!error && data) return hydrateLetterhead(data, orgId, orgName);
    } catch (_) {}
  }
  try {
    const raw = localStorage.getItem(lsCompanyKey(orgId));
    if (raw) return hydrateLetterhead(JSON.parse(raw), orgId, orgName);
  } catch (_) {}
  return defaultCompanyLetterSettings(orgId, orgName);
}

export async function saveCompanyLetterSettings(
  settings: CompanyLetterSettings
): Promise<{ savedToDb: boolean; saved?: CompanyLetterSettings; error?: string }> {
  const normalized: CompanyLetterSettings = {
    ...settings,
    company_address: formatRegisteredAddress(settings) || settings.company_address || '',
  };
  try {
    localStorage.setItem(lsCompanyKey(normalized.organization_id), JSON.stringify(normalized));
  } catch (_) {}

  if (isSupabaseEnabled && normalized.organization_id) {
    try {
      const payload: any = {
        ...normalized,
        updated_at: new Date().toISOString(),
      };
      if (normalized.id && !String(normalized.id).startsWith('local-')) {
        const { data, error } = await supabase
          .from('letter_company_settings')
          .update(payload)
          .eq('id', normalized.id)
          .eq('organization_id', normalized.organization_id)
          .select()
          .single();
        if (!error && data) return { savedToDb: true, saved: hydrateLetterhead(data, normalized.organization_id, normalized.company_name) };
        if (error) return { savedToDb: false, error: error.message };
      } else {
        delete payload.id;
        // Try multi-branch insert first; fall back to legacy org-level upsert if Phase 1 SQL isn't applied yet
        const { data, error } = await supabase
          .from('letter_company_settings')
          .insert(payload)
          .select()
          .single();
        if (!error && data) return { savedToDb: true, saved: hydrateLetterhead(data, normalized.organization_id, normalized.company_name) };
        // Fallback for pre-Phase-1 schema
        const legacyPayload = {
          organization_id: normalized.organization_id,
          company_name: normalized.company_name,
          company_address: normalized.company_address,
          phone: normalized.phone,
          email: normalized.email,
          website: normalized.website,
          cin: normalized.cin,
          gstin: normalized.gstin,
          ref_prefix: normalized.ref_prefix,
          signatory_name: normalized.signatory_name,
          signatory_designation: normalized.signatory_designation,
          footer_note: normalized.footer_note,
          accent: normalized.accent,
          logo_data_url: normalized.logo_data_url ?? null,
          signature_data_url: normalized.signature_data_url ?? null,
          stamp_data_url: normalized.stamp_data_url ?? null,
          updated_at: new Date().toISOString(),
        };
        const { data: legacyData, error: legacyErr } = await supabase
          .from('letter_company_settings')
          .upsert(legacyPayload, { onConflict: 'organization_id' })
          .select()
          .single();
        if (!legacyErr && legacyData) {
          return { savedToDb: true, saved: hydrateLetterhead(legacyData, normalized.organization_id, normalized.company_name) };
        }
        return { savedToDb: false, error: error?.message || legacyErr?.message };
      }
    } catch (e: any) {
      return { savedToDb: false, error: e?.message };
    }
  }
  return { savedToDb: false };
}

export async function setDefaultLetterhead(id: string, orgId: string): Promise<boolean> {
  if (!isSupabaseEnabled || !id || !orgId) return false;
  try {
    await supabase.from('letter_company_settings').update({ is_default: false }).eq('organization_id', orgId);
    const { error } = await supabase
      .from('letter_company_settings')
      .update({ is_default: true, updated_at: new Date().toISOString() })
      .eq('id', id)
      .eq('organization_id', orgId);
    return !error;
  } catch {
    return false;
  }
}

export async function deleteLetterhead(id: string, orgId: string): Promise<boolean> {
  if (!isSupabaseEnabled || !id || !orgId) return false;
  try {
    const { error } = await supabase
      .from('letter_company_settings')
      .delete()
      .eq('id', id)
      .eq('organization_id', orgId);
    return !error;
  } catch {
    return false;
  }
}

export async function fetchStudioWordings(
  orgId: string
): Promise<Partial<Record<LetterTemplateType, string>>> {
  const result: Partial<Record<LetterTemplateType, string>> = {};
  try {
    const raw = localStorage.getItem(lsWordingKey(orgId));
    if (raw) Object.assign(result, JSON.parse(raw));
  } catch (_) {}

  if (isSupabaseEnabled && orgId) {
    try {
      const { data, error } = await supabase
        .from('letter_templates')
        .select('letter_type, body_template')
        .eq('organization_id', orgId)
        .eq('is_active', true);
      if (!error && Array.isArray(data)) {
        for (const row of data) {
          if (row.body_template && row.body_template.includes('<')) {
            result[row.letter_type as LetterTemplateType] = row.body_template;
          }
        }
      }
    } catch (_) {}
  }
  return result;
}

export async function saveStudioWording(
  orgId: string,
  letterType: LetterTemplateType,
  html: string,
  settings: CompanyLetterSettings
): Promise<{ savedToDb: boolean }> {
  // Always persist org-scoped cache
  try {
    const raw = localStorage.getItem(lsWordingKey(orgId));
    const map = raw ? JSON.parse(raw) : {};
    map[letterType] = html;
    localStorage.setItem(lsWordingKey(orgId), JSON.stringify(map));
  } catch (_) {}

  if (isSupabaseEnabled && orgId) {
    try {
      const def = STANDARD_STUDIO_LETTERS[letterType];
      const { data: existing } = await supabase
        .from('letter_templates')
        .select('id, version')
        .eq('organization_id', orgId)
        .eq('letter_type', letterType)
        .eq('is_active', true)
        .maybeSingle();

      const payload = {
        organization_id: orgId,
        letter_type: letterType,
        name: def.name,
        subject: def.name,
        body_template: html,
        signatory_name: settings.signatory_name || 'HR Head',
        signatory_title: settings.signatory_designation || 'HR Manager',
        footer_note: settings.footer_note || '',
        is_active: true,
        updated_at: new Date().toISOString(),
      };

      if (existing?.id) {
        const { error } = await supabase
          .from('letter_templates')
          .update({ ...payload, version: (existing.version || 1) + 1 })
          .eq('id', existing.id)
          .eq('organization_id', orgId);
        if (!error) return { savedToDb: true };
      } else {
        const { error } = await supabase.from('letter_templates').insert({ ...payload, version: 1 });
        if (!error) return { savedToDb: true };
      }
    } catch (_) {}
  }
  return { savedToDb: false };
}

export function findUnknownPlaceholders(html: string): string[] {
  const allowed = new Set([...ALL_STUDIO_FIELDS, ...COMPANY_KEYS, ...AUTO_KEYS]);
  return fieldsInHtml(html).filter((k) => !allowed.has(k));
}

/** Allow-list HTML sanitizer: removes scripts, event handlers, iframes & unsafe URLs */
export function sanitizeLetterHtml(html: string): string {
  const str = String(html || '');
  return str
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button)[^>]*\/?>/gi, '')
    .replace(/\son[a-z]+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(href|src)\s*=\s*(['"])\s*javascript:[^'"]*\2/gi, '$1="#"');
}

export function clearLocalStudioWording(orgId: string, letterType: LetterTemplateType) {
  try {
    const raw = localStorage.getItem(lsWordingKey(orgId));
    if (!raw) return;
    const map = JSON.parse(raw);
    delete map[letterType];
    localStorage.setItem(lsWordingKey(orgId), JSON.stringify(map));
  } catch (_) {}
}

export const LETTER_ASSETS_BUCKET = 'company-letter-assets';

/** Upload org-isolated logo, signature, or stamp into `company-letter-assets` under tenants/<orgId>/<kind>/ */
export async function uploadLetterAssetToBucket(
  orgId: string,
  kind: 'logo' | 'signature' | 'stamp',
  file: File
): Promise<{ storagePath: string; signedUrl: string }> {
  if (!orgId) throw new Error('Organization ID is required for isolated asset upload.');
  const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
  const storagePath = `tenants/${orgId}/${kind}/${Date.now()}_${kind}.${ext}`;

  const { error: upErr } = await supabase.storage
    .from(LETTER_ASSETS_BUCKET)
    .upload(storagePath, file, {
      contentType: file.type || 'image/png',
      cacheControl: '3600',
      upsert: true,
    });

  if (upErr) throw new Error(`Upload failed: ${upErr.message}`);

  const { data: signed, error: signErr } = await supabase.storage
    .from(LETTER_ASSETS_BUCKET)
    .createSignedUrl(storagePath, 3600);

  if (signErr || !signed?.signedUrl) {
    throw new Error('Uploaded, but could not generate preview URL.');
  }

  return { storagePath: `bucket:${storagePath}`, signedUrl: signed.signedUrl };
}

/** Resolve either a stored `bucket:tenants/...` path to a fresh signed URL or pass through data/http URLs */
export async function resolveLetterAssetUrl(raw?: string | null): Promise<string | null> {
  if (!raw) return null;
  if (!raw.startsWith('bucket:')) return raw;
  const path = raw.slice('bucket:'.length);
  try {
    const { data, error } = await supabase.storage
      .from(LETTER_ASSETS_BUCKET)
      .createSignedUrl(path, 3600);
    if (!error && data?.signedUrl) return data.signedUrl;
  } catch (_) {}
  return null;
}

export function shrinkImageFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, 600 / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = img.width * scale;
      canvas.height = img.height * scale;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Canvas unavailable'));
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = reject;
    img.src = URL.createObjectURL(file);
  });
}
