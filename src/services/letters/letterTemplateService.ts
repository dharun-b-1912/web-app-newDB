import { jsPDF } from 'jspdf';
import { supabase, isSupabaseEnabled } from '../../lib/supabase';
import { getActiveOrgId } from '../attendance/biometricCommandService';

export type LetterTemplateType =
  | 'OFFER'
  | 'APPOINTMENT'
  | 'INCENTIVE'
  | 'INCREMENT'
  | 'PROMOTION'
  | 'EXPERIENCE'
  | 'RELIEVING'
  | 'WARNING'
  | 'CUSTOM';

export const LETTER_TYPE_OPTIONS: { value: LetterTemplateType; label: string }[] = [
  { value: 'OFFER', label: 'Offer Letter' },
  { value: 'APPOINTMENT', label: 'Appointment Letter' },
  { value: 'INCENTIVE', label: 'Incentive Letter' },
  { value: 'INCREMENT', label: 'Increment / Revision Letter' },
  { value: 'PROMOTION', label: 'Promotion Letter' },
  { value: 'EXPERIENCE', label: 'Experience Certificate' },
  { value: 'RELIEVING', label: 'Relieving Letter' },
  { value: 'WARNING', label: 'Warning / Memo Letter' },
  { value: 'CUSTOM', label: 'Custom Company Letter' },
];

export const TEMPLATE_PLACEHOLDERS: { token: string; label: string }[] = [
  { token: '{{employee_name}}', label: 'Employee Name' },
  { token: '{{employee_code}}', label: 'Employee ID' },
  { token: '{{department}}', label: 'Department' },
  { token: '{{designation}}', label: 'Designation' },
  { token: '{{joining_date}}', label: 'Date of Joining' },
  { token: '{{effective_date}}', label: 'Effective / End Date' },
  { token: '{{salary}}', label: 'Salary / Incentive Amount' },
  { token: '{{company_name}}', label: 'Company Name' },
  { token: '{{issue_date}}', label: 'Issue Date' },
  { token: '{{signatory_name}}', label: 'Signatory Name' },
  { token: '{{signatory_title}}', label: 'Signatory Title' },
];

export interface LetterTemplate {
  id: string;
  organization_id: string;
  letter_type: LetterTemplateType;
  name: string;
  subject: string;
  body_template: string;
  signatory_name: string;
  signatory_title: string;
  footer_note: string;
  reference_pdf_bucket?: string | null;
  reference_pdf_path?: string | null;
  reference_pdf_name?: string | null;
  letterhead_bg_url?: string | null;
  is_active: boolean;
  version: number;
  updated_by?: string | null;
  created_at?: string;
  updated_at?: string;
}

export interface LetterMergeValues {
  employee_name: string;
  employee_code: string;
  department: string;
  designation: string;
  joining_date: string;
  effective_date: string;
  salary: string;
  company_name: string;
  issue_date: string;
  signatory_name: string;
  signatory_title: string;
}

const DEFAULT_STARTER_TEMPLATES = (orgId: string, companyName: string): LetterTemplate[] => [
  {
    id: `local-offer-${orgId}`,
    organization_id: orgId,
    letter_type: 'OFFER',
    name: 'Standard Offer Letter',
    subject: 'Offer of Employment — {{designation}}',
    body_template:
      `Dear {{employee_name}},\n\n` +
      `We are pleased to offer you the position of {{designation}} in the {{department}} department at {{company_name}}.\n\n` +
      `Your expected date of joining is {{joining_date}}. Your compensation and terms of employment will be governed by company policy, with an approved CTC / rate of {{salary}}.\n\n` +
      `Please bring copies of your Aadhaar, PAN, educational certificates, and bank passbook on your date of joining.\n\n` +
      `We look forward to welcoming you to {{company_name}}.\n\n` +
      `Sincerely,\n{{signatory_name}}\n{{signatory_title}}`,
    signatory_name: 'HR Head',
    signatory_title: `Human Resources — ${companyName}`,
    footer_note: `This is a computer-generated official document issued by {{company_name}}.`,
    is_active: true,
    version: 1,
  },
  {
    id: `local-incentive-${orgId}`,
    organization_id: orgId,
    letter_type: 'INCENTIVE',
    name: 'Performance Incentive Letter',
    subject: 'Performance Incentive Award — {{employee_code}}',
    body_template:
      `Dear {{employee_name}} ({{employee_code}}),\n\n` +
      `In recognition of your dedication and performance in the {{department}} department, {{company_name}} is pleased to award you an incentive of {{salary}}, effective {{effective_date}}.\n\n` +
      `Please note that this incentive is governed by company policy and confidentiality guidelines.\n\n` +
      `We appreciate your continued contribution to {{company_name}}.\n\n` +
      `Warm regards,\n{{signatory_name}}\n{{signatory_title}}`,
    signatory_name: 'HR Head',
    signatory_title: `Human Resources — ${companyName}`,
    footer_note: `This is a computer-generated official document issued by {{company_name}}.`,
    is_active: true,
    version: 1,
  },
  {
    id: `local-experience-${orgId}`,
    organization_id: orgId,
    letter_type: 'EXPERIENCE',
    name: 'Experience & Service Certificate',
    subject: 'To Whom It May Concern — Experience Certificate',
    body_template:
      `This is to certify that {{employee_name}} (Employee ID: {{employee_code}}) was employed with {{company_name}} in the {{department}} department as {{designation}} from {{joining_date}} to {{effective_date}}.\n\n` +
      `During the tenure with us, we found {{employee_name}} to be sincere, hardworking, and professional in carrying out assigned responsibilities.\n\n` +
      `We wish {{employee_name}} all the very best in future endeavors.\n\n` +
      `For {{company_name}},\n{{signatory_name}}\n{{signatory_title}}`,
    signatory_name: 'HR Head',
    signatory_title: `Human Resources — ${companyName}`,
    footer_note: `This is a computer-generated official document issued by {{company_name}}.`,
    is_active: true,
    version: 1,
  },
];

const LOCAL_KEY_PREFIX = 'joy_letter_templates_';

function readLocal(orgId: string): LetterTemplate[] {
  try {
    const raw = localStorage.getItem(`${LOCAL_KEY_PREFIX}${orgId}`);
    if (raw) return JSON.parse(raw);
  } catch (_) {}
  return [];
}

function writeLocal(orgId: string, rows: LetterTemplate[]) {
  try {
    localStorage.setItem(`${LOCAL_KEY_PREFIX}${orgId}`, JSON.stringify(rows));
  } catch (_) {}
}

export function applyLetterPlaceholders(text: string, values: Partial<LetterMergeValues>): string {
  return String(text || '').replace(/\{\{(\w+)\}\}/g, (_, key: keyof LetterMergeValues) => {
    const val = values[key];
    return val !== undefined && val !== null && String(val).trim() !== '' ? String(val) : `[${key}]`;
  });
}

export function generateLetterPdfBlob(params: {
  companyName: string;
  letterType: string;
  refNumber: string;
  subject: string;
  bodyText: string;
  footerNote?: string;
  issueDate: string;
}): Blob {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const W = doc.internal.pageSize.getWidth();
  const H = doc.internal.pageSize.getHeight();

  // Branded letterhead strip
  doc.setFillColor(7, 86, 61);
  doc.rect(0, 0, W, 28, 'F');
  doc.setFillColor(13, 148, 136);
  doc.rect(0, 28, W, 1.8, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text(String(params.companyName || 'Organization').toUpperCase(), 16, 13);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(209, 250, 229);
  doc.text(`Official HR Communication  •  ${params.letterType}`, 16, 20.5);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(255, 255, 255);
  doc.text(`Ref: ${params.refNumber}`, W - 16, 13, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.text(`Date: ${params.issueDate}`, W - 16, 20.5, { align: 'right' });

  // Subject
  let y = 44;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(15, 23, 42);
  const subjLines = doc.splitTextToSize(`Subject: ${params.subject}`, W - 32);
  doc.text(subjLines, 16, y);
  y += subjLines.length * 6 + 2;

  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.35);
  doc.line(16, y, W - 16, y);
  y += 10;

  // Body paragraphs
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(10.5);
  doc.setTextColor(30, 41, 59);
  const paragraphs = String(params.bodyText || '').split(/\n/);
  for (const para of paragraphs) {
    const trimmed = para.trim();
    if (!trimmed) {
      y += 4.5;
      continue;
    }
    const wrapped = doc.splitTextToSize(trimmed, W - 32);
    if (y + wrapped.length * 5.8 > H - 24) {
      doc.addPage();
      y = 22;
    }
    doc.text(wrapped, 16, y);
    y += wrapped.length * 5.8 + 1.5;
  }

  // Footer
  doc.setDrawColor(226, 232, 240);
  doc.line(16, H - 16, W - 16, H - 16);
  doc.setFont('helvetica', 'italic');
  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    params.footerNote || `This is a computer-generated official document issued by ${params.companyName}.`,
    W / 2,
    H - 10.5,
    { align: 'center' }
  );

  return doc.output('blob');
}

class LetterTemplateService {
  /** Strictly org-isolated fetch. Falls back to org-scoped local storage until SQL migration is applied. */
  public async fetchTemplates(
    orgId = getActiveOrgId(),
    companyName = 'Organization'
  ): Promise<{ templates: LetterTemplate[]; usingFallback: boolean }> {
    if (isSupabaseEnabled && orgId) {
      try {
        const { data, error } = await supabase
          .from('letter_templates')
          .select('*')
          .eq('organization_id', orgId)
          .eq('is_active', true)
          .order('letter_type', { ascending: true })
          .order('updated_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          if (data.length === 0) {
            // Return starter templates visually so HR can save & customize them with 1 click
            return { templates: DEFAULT_STARTER_TEMPLATES(orgId, companyName), usingFallback: false };
          }
          return { templates: data as LetterTemplate[], usingFallback: false };
        }
      } catch (_) {}
    }

    const cached = readLocal(orgId);
    if (cached.length > 0) return { templates: cached, usingFallback: true };
    const starters = DEFAULT_STARTER_TEMPLATES(orgId, companyName);
    writeLocal(orgId, starters);
    return { templates: starters, usingFallback: true };
  }

  public async uploadReferencePdf(orgId: string, file: File): Promise<{
    bucket: string;
    path: string;
    fileName: string;
  }> {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const storagePath = `tenants/${orgId}/letter-templates/${Date.now()}_${safeName}`;
    const bucket = 'employee-documents';

    const { error } = await supabase.storage
      .from(bucket)
      .upload(storagePath, file, { cacheControl: '3600', upsert: true, contentType: file.type || 'application/pdf' });

    if (error) {
      throw new Error(`PDF upload failed: ${error.message}`);
    }
    return { bucket, path: storagePath, fileName: file.name };
  }

  public async getReferencePdfUrl(bucket: string, path: string): Promise<string | null> {
    try {
      const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, 3600);
      if (!error && data?.signedUrl) return data.signedUrl;
    } catch (_) {}
    return null;
  }

  public async saveTemplate(input: Partial<LetterTemplate> & {
    organization_id: string;
    letter_type: LetterTemplateType;
    name: string;
    subject: string;
    body_template: string;
  }): Promise<{ template: LetterTemplate; savedToDb: boolean }> {
    const now = new Date().toISOString();
    const isExistingDbRow = Boolean(input.id && !input.id.startsWith('local-'));

    const payload = {
      organization_id: input.organization_id,
      letter_type: input.letter_type,
      name: input.name.trim(),
      subject: input.subject.trim(),
      body_template: input.body_template,
      signatory_name: (input.signatory_name || 'HR Head').trim(),
      signatory_title: (input.signatory_title || 'Human Resources').trim(),
      footer_note: (input.footer_note || '').trim(),
      reference_pdf_bucket: input.reference_pdf_bucket || null,
      reference_pdf_path: input.reference_pdf_path || null,
      reference_pdf_name: input.reference_pdf_name || null,
      is_active: true,
      version: (input.version || 0) + (isExistingDbRow ? 1 : 0) || 1,
      updated_by: input.updated_by || null,
      updated_at: now,
    };

    if (isSupabaseEnabled) {
      try {
        if (isExistingDbRow) {
          const { data, error } = await supabase
            .from('letter_templates')
            .update(payload)
            .eq('id', input.id!)
            .eq('organization_id', input.organization_id)
            .select()
            .single();
          if (!error && data) return { template: data as LetterTemplate, savedToDb: true };
        } else {
          const { data, error } = await supabase
            .from('letter_templates')
            .insert({ ...payload, created_at: now })
            .select()
            .single();
          if (!error && data) return { template: data as LetterTemplate, savedToDb: true };
        }
      } catch (_) {}
    }

    // Org-scoped local fallback if SQL migration hasn't been executed yet
    const list = readLocal(input.organization_id);
    const saved: LetterTemplate = {
      ...(payload as LetterTemplate),
      id: input.id || `local-${Date.now()}`,
      created_at: input.created_at || now,
    };
    const idx = list.findIndex((t) => t.id === saved.id);
    if (idx >= 0) list[idx] = saved;
    else list.unshift(saved);
    writeLocal(input.organization_id, list);
    return { template: saved, savedToDb: false };
  }

  public async deleteTemplate(id: string, orgId: string): Promise<void> {
    if (isSupabaseEnabled && !id.startsWith('local-')) {
      await supabase
        .from('letter_templates')
        .update({ is_active: false, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('organization_id', orgId);
    }
    const list = readLocal(orgId).filter((t) => t.id !== id);
    writeLocal(orgId, list);
  }
}

export const letterTemplateService = new LetterTemplateService();
