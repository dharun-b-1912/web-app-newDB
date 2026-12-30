import React, { useEffect, useState } from 'react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { useToast } from '../../../components/ui/Toast';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';
import {
  LetterTemplate,
  LetterTemplateType,
  LETTER_TYPE_OPTIONS,
  TEMPLATE_PLACEHOLDERS,
  letterTemplateService,
  applyLetterPlaceholders,
  generateLetterPdfBlob,
} from '../../../services/letters/letterTemplateService';
import {
  FileText,
  Plus,
  Edit3,
  Upload,
  Trash2,
  Eye,
  Send,
  Save,
  X,
  AlertCircle,
  ExternalLink,
  Sparkles,
} from 'lucide-react';
import { LetterStudioModal } from './LetterStudioModal';

interface LetterTemplatesManagerProps {
  onIssueFromTemplate?: (template: LetterTemplate) => void;
}

export const LetterTemplatesManager: React.FC<LetterTemplatesManagerProps> = ({
  onIssueFromTemplate,
}) => {
  const { showToast } = useToast();
  const [orgId, setOrgId] = useState<string>(() => getActiveOrgId());
  const [companyName, setCompanyName] = useState<string>('Your Organization');
  const [templates, setTemplates] = useState<LetterTemplate[]>([]);
  const [usingFallback, setUsingFallback] = useState(false);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<Partial<LetterTemplate> | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPdf, setIsUploadingPdf] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioType, setStudioType] = useState<LetterTemplateType>('OFFER');

  const loadAll = async () => {
    const activeOrg = getActiveOrgId();
    setOrgId(activeOrg);
    setLoading(true);
    let resolvedName = 'Your Organization';
    if (isSupabaseEnabled && activeOrg) {
      try {
        const { data } = await supabase
          .from('organizations')
          .select('display_name, legal_name, name')
          .eq('id', activeOrg)
          .maybeSingle();
        resolvedName = data?.display_name || data?.legal_name || data?.name || resolvedName;
      } catch (_) {}
    }
    setCompanyName(resolvedName);
    const res = await letterTemplateService.fetchTemplates(activeOrg, resolvedName);
    setTemplates(res.templates);
    setUsingFallback(res.usingFallback);
    setLoading(false);
  };

  useEffect(() => {
    loadAll();
  }, []);

  const handleNew = () => {
    setEditing({
      organization_id: orgId,
      letter_type: 'CUSTOM',
      name: '',
      subject: '',
      body_template: `Dear {{employee_name}},\n\n\n\nSincerely,\n{{signatory_name}}\n{{signatory_title}}`,
      signatory_name: 'HR Head',
      signatory_title: `Human Resources — ${companyName}`,
      footer_note: `This is a computer-generated official document issued by {{company_name}}.`,
      is_active: true,
      version: 1,
    });
  };

  const handleInsertToken = (token: string) => {
    if (!editing) return;
    setEditing({
      ...editing,
      body_template: `${editing.body_template || ''}${editing.body_template?.endsWith(' ') || !editing.body_template ? '' : ' '}${token}`,
    });
  };

  const handlePdfUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editing) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      showToast('Please upload a PDF file.', 'error');
      return;
    }
    setIsUploadingPdf(true);
    try {
      const uploaded = await letterTemplateService.uploadReferencePdf(orgId, file);
      setEditing({
        ...editing,
        reference_pdf_bucket: uploaded.bucket,
        reference_pdf_path: uploaded.path,
        reference_pdf_name: uploaded.fileName,
      });
      showToast(`Uploaded reference PDF: ${uploaded.fileName}`);
    } catch (err: any) {
      showToast(err.message || 'Failed to upload PDF template', 'error');
    } finally {
      setIsUploadingPdf(false);
      e.target.value = '';
    }
  };

  const handleSave = async () => {
    if (!editing) return;
    if (!editing.name?.trim() || !editing.subject?.trim() || !editing.body_template?.trim()) {
      showToast('Please fill Template Name, Subject, and Letter Body.', 'error');
      return;
    }
    setIsSaving(true);
    try {
      const res = await letterTemplateService.saveTemplate({
        ...editing,
        organization_id: orgId,
        letter_type: (editing.letter_type || 'CUSTOM') as LetterTemplateType,
        name: editing.name!,
        subject: editing.subject!,
        body_template: editing.body_template!,
      });
      showToast(
        res.savedToDb
          ? `Saved template "${res.template.name}" to database.`
          : `Saved template "${res.template.name}" (run SQL migration to sync across devices).`
      );
      setEditing(null);
      await loadAll();
    } catch (err: any) {
      showToast(err.message || 'Could not save template', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDelete = async (tpl: LetterTemplate) => {
    if (!window.confirm(`Archive template "${tpl.name}"?`)) return;
    await letterTemplateService.deleteTemplate(tpl.id, orgId);
    showToast(`Template "${tpl.name}" removed.`);
    await loadAll();
  };

  const handlePreviewSamplePdf = (tpl: LetterTemplate) => {
    const sample = {
      employee_name: 'Sample Employee',
      employee_code: 'EMP-001',
      department: 'Production',
      designation: 'Associate',
      joining_date: '01 Dec 2026',
      effective_date: new Date().toLocaleDateString('en-IN'),
      salary: '₹18,000 / month',
      company_name: companyName,
      issue_date: new Date().toLocaleDateString('en-IN'),
      signatory_name: tpl.signatory_name || 'HR Head',
      signatory_title: tpl.signatory_title || 'Human Resources',
    };
    const blob = generateLetterPdfBlob({
      companyName,
      letterType: tpl.letter_type,
      refNumber: `PREVIEW-${Date.now().toString().slice(-4)}`,
      subject: applyLetterPlaceholders(tpl.subject, sample),
      bodyText: applyLetterPlaceholders(tpl.body_template, sample),
      footerNote: applyLetterPlaceholders(tpl.footer_note || '', sample),
      issueDate: sample.issue_date,
    });
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const handleOpenRefPdf = async (tpl: LetterTemplate) => {
    if (!tpl.reference_pdf_bucket || !tpl.reference_pdf_path) return;
    const signed = await letterTemplateService.getReferencePdfUrl(tpl.reference_pdf_bucket, tpl.reference_pdf_path);
    if (signed) window.open(signed, '_blank', 'noopener,noreferrer');
    else showToast('Could not open reference PDF.', 'error');
  };

  return (
    <div className="space-y-4">
      <div className="bg-emerald-50 border border-emerald-200 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-extrabold text-emerald-950 flex items-center gap-2">
            <FileText className="w-4 h-4 text-emerald-700" />
            Company Letter Templates — {companyName}
          </h3>
          <p className="text-xs text-emerald-800 mt-0.5">
            Create, edit, or upload your own PDF templates (Offer Letter, Incentive Letter, Experience Certificate, Custom). Strictly isolated to your organization.
          </p>
        </div>
        <div className="flex flex-wrap gap-2 shrink-0">
          <Button
            size="sm"
            onClick={() => {
              setStudioType('OFFER');
              setStudioOpen(true);
            }}
            leftIcon={<Sparkles className="w-4 h-4" />}
            className="bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shrink-0"
          >
            Open A4 Letter Studio
          </Button>
          <Button
            size="sm"
            onClick={handleNew}
            leftIcon={<Plus className="w-4 h-4" />}
            className="bg-[#07563D] hover:bg-[#064e37] text-white text-xs font-bold shrink-0"
          >
            New Letter Template
          </Button>
        </div>
      </div>

      {usingFallback && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 text-xs text-amber-900 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
          <span>
            Showing org-scoped local templates until <code>supabase/migrations/20261230_letter_templates.sql</code> is applied in Supabase SQL Editor. Once applied, templates sync across all HR logins automatically.
          </span>
        </div>
      )}

      {loading ? (
        <Card className="p-8 text-center text-xs text-gray-500">Loading templates for {companyName}...</Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {templates.map((tpl) => (
            <Card key={tpl.id} className="p-4 border border-gray-200 bg-white flex flex-col justify-between gap-3">
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <Badge variant="default" className="text-[10px] font-bold bg-emerald-50 text-emerald-800 border-emerald-200">
                    {tpl.letter_type}
                  </Badge>
                  <span className="text-[10px] text-gray-400 font-semibold">v{tpl.version || 1}</span>
                </div>
                <h4 className="text-sm font-bold text-gray-900">{tpl.name}</h4>
                <p className="text-xs text-gray-600 line-clamp-2">{tpl.subject}</p>
                {tpl.reference_pdf_name && (
                  <button
                    type="button"
                    onClick={() => handleOpenRefPdf(tpl)}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-blue-700 hover:underline"
                  >
                    <ExternalLink className="w-3 h-3" />
                    {tpl.reference_pdf_name}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-gray-100">
                <Button size="sm" variant="outline" onClick={() => setEditing(tpl)} leftIcon={<Edit3 className="w-3.5 h-3.5" />} className="text-[11px]">
                  Edit
                </Button>
                <Button size="sm" variant="outline" onClick={() => handlePreviewSamplePdf(tpl)} leftIcon={<Eye className="w-3.5 h-3.5" />} className="text-[11px]">
                  Preview PDF
                </Button>
                {onIssueFromTemplate && (
                  <Button
                    size="sm"
                    onClick={() => onIssueFromTemplate(tpl)}
                    leftIcon={<Send className="w-3.5 h-3.5" />}
                    className="text-[11px] bg-[#07563D] hover:bg-[#064e37] text-white"
                  >
                    Issue
                  </Button>
                )}
                <button
                  type="button"
                  onClick={() => handleDelete(tpl)}
                  className="ml-auto p-1.5 text-gray-400 hover:text-red-600 rounded-lg hover:bg-red-50"
                  title="Remove template"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {editing && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <h4 className="text-sm font-extrabold text-gray-900">
                {editing.id ? `Edit Template — ${editing.name}` : 'Create New Letter Template'}
              </h4>
              <button type="button" onClick={() => setEditing(null)} className="p-1 text-gray-400 hover:text-gray-700">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-gray-700">Letter Type</label>
                <select
                  value={editing.letter_type || 'CUSTOM'}
                  onChange={(e) => setEditing({ ...editing, letter_type: e.target.value as LetterTemplateType })}
                  className="w-full p-2 border border-gray-200 rounded-xl bg-gray-50 font-semibold"
                >
                  {LETTER_TYPE_OPTIONS.map((o) => (
                    <option key={o.value} value={o.value}>{o.label}</option>
                  ))}
                </select>
              </div>
              <div className="space-y-1">
                <label className="font-bold text-gray-700">Template Name</label>
                <input
                  type="text"
                  value={editing.name || ''}
                  onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                  placeholder="e.g., Jawin Offer Letter 2026"
                  className="w-full p-2 border border-gray-200 rounded-xl"
                />
              </div>
            </div>

            <div className="space-y-1 text-xs">
              <label className="font-bold text-gray-700">Letter Subject</label>
              <input
                type="text"
                value={editing.subject || ''}
                onChange={(e) => setEditing({ ...editing, subject: e.target.value })}
                placeholder="e.g., Offer of Employment — {{designation}}"
                className="w-full p-2 border border-gray-200 rounded-xl"
              />
            </div>

            <div className="space-y-1.5 text-xs">
              <div className="flex items-center justify-between">
                <label className="font-bold text-gray-700">Letter Body (click placeholders to insert)</label>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {TEMPLATE_PLACEHOLDERS.map((ph) => (
                  <button
                    key={ph.token}
                    type="button"
                    onClick={() => handleInsertToken(ph.token)}
                    className="px-2 py-0.5 rounded-full bg-gray-100 hover:bg-emerald-100 text-gray-700 hover:text-emerald-900 border border-gray-200 text-[10px] font-mono"
                    title={ph.label}
                  >
                    {ph.token}
                  </button>
                ))}
              </div>
              <textarea
                rows={9}
                value={editing.body_template || ''}
                onChange={(e) => setEditing({ ...editing, body_template: e.target.value })}
                className="w-full p-3 border border-gray-200 rounded-xl font-mono text-xs leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="space-y-1">
                <label className="font-bold text-gray-700">Signatory Name</label>
                <input
                  type="text"
                  value={editing.signatory_name || ''}
                  onChange={(e) => setEditing({ ...editing, signatory_name: e.target.value })}
                  className="w-full p-2 border border-gray-200 rounded-xl"
                />
              </div>
              <div className="space-y-1">
                <label className="font-bold text-gray-700">Signatory Title</label>
                <input
                  type="text"
                  value={editing.signatory_title || ''}
                  onChange={(e) => setEditing({ ...editing, signatory_title: e.target.value })}
                  className="w-full p-2 border border-gray-200 rounded-xl"
                />
              </div>
            </div>

            <div className="p-3 rounded-xl border border-dashed border-gray-300 bg-gray-50 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <div className="font-bold text-gray-800">Upload / Replace Company PDF Template (Optional)</div>
                <div className="text-[11px] text-gray-500">
                  {editing.reference_pdf_name ? `Attached: ${editing.reference_pdf_name}` : 'Store your original Offer / Incentive / Experience PDF format for HR reference.'}
                </div>
              </div>
              <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold text-gray-700 shrink-0">
                <Upload className="w-3.5 h-3.5" />
                {isUploadingPdf ? 'Uploading...' : 'Upload PDF'}
                <input type="file" accept="application/pdf" className="hidden" onChange={handlePdfUpload} disabled={isUploadingPdf} />
              </label>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-gray-100">
              <Button size="sm" variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
              <Button
                size="sm"
                onClick={handleSave}
                disabled={isSaving}
                leftIcon={<Save className="w-3.5 h-3.5" />}
                className="bg-[#07563D] hover:bg-[#064e37] text-white"
              >
                {isSaving ? 'Saving...' : 'Save Template'}
              </Button>
            </div>
          </div>
        </div>
      )}
      <LetterStudioModal
        isOpen={studioOpen}
        onClose={() => {
          setStudioOpen(false);
          loadAll();
        }}
        initialType={studioType}
      />
    </div>
  );
};
