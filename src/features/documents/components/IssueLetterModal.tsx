// src/features/documents/components/IssueLetterModal.tsx
// ============================================================================
// Joy PeopleHR — Issue & Generate Official Digital Letter Modal
// Strictly organization-isolated: loads live employees & company templates.
// Supports BOTH Template Auto-Fill PDF Generation AND Custom PDF Upload.
// ============================================================================

import React, { useEffect, useMemo, useState } from 'react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';
import { digitalLetterService } from '../../../services/letters/digitalLetterService';
import {
  LetterTemplate,
  LETTER_TYPE_OPTIONS,
  letterTemplateService,
  applyLetterPlaceholders,
  generateLetterPdfBlob,
} from '../../../services/letters/letterTemplateService';
import { hrEventBus } from '../../../services/hrEventBus';
import { FileCheck, Upload, Eye } from 'lucide-react';

export interface IssueLetterModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess?: () => void;
  initialTemplate?: LetterTemplate | null;
}

interface LiveEmployeeOption {
  id: string;
  employee_code: string;
  display_name: string;
  department: string;
  designation: string;
  doj: string;
}

export const IssueLetterModal: React.FC<IssueLetterModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialTemplate,
}) => {
  const { showToast } = useToast();
  const [companyName, setCompanyName] = useState('Organization');
  const [employees, setEmployees] = useState<LiveEmployeeOption[]>([]);
  const [templates, setTemplates] = useState<LetterTemplate[]>([]);

  const [mode, setMode] = useState<'TEMPLATE' | 'UPLOAD'>('TEMPLATE');
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>('');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [letterType, setLetterType] = useState<string>('OFFER');
  const [title, setTitle] = useState<string>('');
  const [salaryAmount, setSalaryAmount] = useState<string>('');
  const [effectiveDate, setEffectiveDate] = useState<string>(new Date().toISOString().split('T')[0]);
  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const orgId = getActiveOrgId();
    (async () => {
      let resolvedOrgName = 'Organization';
      if (isSupabaseEnabled && orgId) {
        try {
          const { data: orgData } = await supabase
            .from('organizations')
            .select('display_name, legal_name, name')
            .eq('id', orgId)
            .maybeSingle();
          resolvedOrgName = orgData?.display_name || orgData?.legal_name || orgData?.name || resolvedOrgName;

          const [{ data: empRows }, { data: deptRows }, { data: desigRows }] = await Promise.all([
            supabase
              .from('employees')
              .select('id, employee_code, display_name, first_name, last_name, department_id, designation_id, doj')
              .eq('organization_id', orgId)
              .is('deleted_at', null)
              .order('employee_code', { ascending: true }),
            supabase.from('departments').select('id, name').eq('organization_id', orgId),
            supabase.from('designations').select('id, name').eq('organization_id', orgId),
          ]);

          const deptMap = new Map((deptRows || []).map((d: any) => [d.id, d.name]));
          const desigMap = new Map((desigRows || []).map((d: any) => [d.id, d.name]));

          const mapped: LiveEmployeeOption[] = (empRows || []).map((e: any) => ({
            id: e.id,
            employee_code: e.employee_code || '-',
            display_name: e.display_name || `${e.first_name || ''} ${e.last_name || ''}`.trim() || e.employee_code,
            department: deptMap.get(e.department_id) || 'Operations',
            designation: desigMap.get(e.designation_id) || 'Employee',
            doj: e.doj || '',
          }));
          setEmployees(mapped);
          if (mapped.length > 0 && !selectedEmployeeId) {
            setSelectedEmployeeId(mapped[0].id);
          }
        } catch (err) {
          console.warn('[IssueLetterModal] employee fetch error:', err);
        }
      }
      setCompanyName(resolvedOrgName);

      const tplRes = await letterTemplateService.fetchTemplates(orgId, resolvedOrgName);
      setTemplates(tplRes.templates);

      const activeTpl = initialTemplate || tplRes.templates[0];
      if (activeTpl) {
        setSelectedTemplateId(activeTpl.id);
        setLetterType(activeTpl.letter_type);
        setTitle(activeTpl.name);
        setMode('TEMPLATE');
      }
    })();
  }, [isOpen, initialTemplate]);

  const selectedEmployee = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) || null,
    [employees, selectedEmployeeId]
  );

  const selectedTemplate = useMemo(
    () => templates.find((t) => t.id === selectedTemplateId) || null,
    [templates, selectedTemplateId]
  );

  const buildMergedPdf = () => {
    if (!selectedTemplate || !selectedEmployee) return null;
    const issueDate = new Date().toLocaleDateString('en-IN');
    const values = {
      employee_name: selectedEmployee.display_name,
      employee_code: selectedEmployee.employee_code,
      department: selectedEmployee.department,
      designation: selectedEmployee.designation,
      joining_date: selectedEmployee.doj || issueDate,
      effective_date: effectiveDate,
      salary: salaryAmount.trim() || 'As per company policy',
      company_name: companyName,
      issue_date: issueDate,
      signatory_name: selectedTemplate.signatory_name || 'HR Head',
      signatory_title: selectedTemplate.signatory_title || `Human Resources — ${companyName}`,
    };
    return generateLetterPdfBlob({
      companyName,
      letterType: selectedTemplate.letter_type,
      refNumber: `LET-${Date.now().toString().slice(-6)}`,
      subject: applyLetterPlaceholders(selectedTemplate.subject, values),
      bodyText: applyLetterPlaceholders(selectedTemplate.body_template, values),
      footerNote: applyLetterPlaceholders(selectedTemplate.footer_note || '', values),
      issueDate,
    });
  };

  const handlePreview = () => {
    const blob = buildMergedPdf();
    if (!blob) {
      showToast('Select both an employee and a template first.', 'error');
      return;
    }
    const url = URL.createObjectURL(blob);
    window.open(url, '_blank', 'noopener,noreferrer');
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  };

  const handlePublish = async () => {
    if (!selectedEmployee) {
      showToast('Please select an employee.', 'error');
      return;
    }
    if (!title.trim()) {
      showToast('Please enter a letter title.', 'error');
      return;
    }

    let fileToUpload: Blob | File | null = null;
    let fileName = `${selectedEmployee.employee_code}_${letterType}_${effectiveDate}.pdf`;

    if (mode === 'UPLOAD') {
      if (!uploadedFile) {
        showToast('Please select a PDF file to upload.', 'error');
        return;
      }
      fileToUpload = uploadedFile;
      fileName = uploadedFile.name;
    } else {
      fileToUpload = buildMergedPdf();
      if (!fileToUpload) {
        showToast('Please select a valid letter template.', 'error');
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const orgId = getActiveOrgId();
      await digitalLetterService.issueLetter({
        organizationId: orgId,
        employeeId: selectedEmployee.id,
        letterType,
        title: title.trim(),
        file: fileToUpload,
        fileName,
      });

      showToast(`Issued "${title}" to ${selectedEmployee.display_name} (${selectedEmployee.employee_code}).`);
      hrEventBus.publish('letter.published' as any, { employeeId: selectedEmployee.id });
      if (onSuccess) onSuccess();
      onClose();
    } catch (err: any) {
      showToast(err.message || 'Failed to publish digital letter', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={() => { if (!isSubmitting) onClose(); }}
      title={`Issue Official Letter — ${companyName}`}
      size="lg"
    >
      <div className="space-y-4 text-xs">
        <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-emerald-900 flex items-start gap-2">
          <FileCheck className="w-4 h-4 text-emerald-700 shrink-0 mt-0.5" />
          <p>
            Strictly isolated to <strong>{companyName}</strong>. Choose a reusable template to auto-generate a PDF with employee details, or upload your own signed PDF directly.
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('TEMPLATE')}
            className={`flex-1 py-2 rounded-xl font-bold border ${mode === 'TEMPLATE' ? 'bg-[#07563D] text-white border-[#07563D]' : 'bg-white text-gray-700 border-gray-200'}`}
          >
            Generate from Template
          </button>
          <button
            type="button"
            onClick={() => setMode('UPLOAD')}
            className={`flex-1 py-2 rounded-xl font-bold border ${mode === 'UPLOAD' ? 'bg-[#07563D] text-white border-[#07563D]' : 'bg-white text-gray-700 border-gray-200'}`}
          >
            Upload Custom PDF
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <label className="font-bold text-gray-700">Target Employee ({employees.length})</label>
            <select
              value={selectedEmployeeId}
              onChange={(e) => setSelectedEmployeeId(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-900"
            >
              {employees.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.employee_code} — {e.display_name} ({e.department})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <label className="font-bold text-gray-700">Letter Type</label>
            <select
              value={letterType}
              onChange={(e) => setLetterType(e.target.value)}
              className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-900"
            >
              {LETTER_TYPE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        {mode === 'TEMPLATE' && (
          <div className="space-y-1">
            <label className="font-bold text-gray-700">Select Company Template</label>
            <select
              value={selectedTemplateId}
              onChange={(e) => {
                setSelectedTemplateId(e.target.value);
                const t = templates.find((x) => x.id === e.target.value);
                if (t) {
                  setLetterType(t.letter_type);
                  setTitle(t.name);
                }
              }}
              className="w-full p-2 bg-gray-50 border border-gray-200 rounded-xl font-semibold text-gray-900"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  [{t.letter_type}] {t.name}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-1 sm:col-span-2">
            <label className="font-bold text-gray-700">Letter Title</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Offer Letter — Production Associate"
              className="w-full p-2 border border-gray-200 rounded-xl"
            />
          </div>
          <div className="space-y-1">
            <label className="font-bold text-gray-700">Effective / End Date</label>
            <input
              type="date"
              value={effectiveDate}
              onChange={(e) => setEffectiveDate(e.target.value)}
              className="w-full p-2 border border-gray-200 rounded-xl"
            />
          </div>
        </div>

        {mode === 'TEMPLATE' ? (
          <div className="space-y-1">
            <label className="font-bold text-gray-700">Salary / Incentive Amount (fills &#123;&#123;salary&#125;&#125;)</label>
            <input
              type="text"
              value={salaryAmount}
              onChange={(e) => setSalaryAmount(e.target.value)}
              placeholder="e.g., ₹2,500 Incentive or ₹18,000 / month"
              className="w-full p-2 border border-gray-200 rounded-xl"
            />
          </div>
        ) : (
          <div className="p-4 border border-dashed border-gray-300 rounded-xl bg-gray-50 flex items-center justify-between gap-2">
            <div className="text-gray-700 font-semibold">
              {uploadedFile ? uploadedFile.name : 'Choose a finished PDF letter to publish'}
            </div>
            <label className="cursor-pointer inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white border border-gray-300 hover:bg-gray-100 font-bold">
              <Upload className="w-3.5 h-3.5" />
              Select PDF
              <input
                type="file"
                accept="application/pdf"
                className="hidden"
                onChange={(e) => setUploadedFile(e.target.files?.[0] || null)}
              />
            </label>
          </div>
        )}

        <div className="flex items-center justify-between pt-3 border-t border-gray-100">
          {mode === 'TEMPLATE' ? (
            <Button size="sm" variant="outline" onClick={handlePreview} leftIcon={<Eye className="w-3.5 h-3.5" />}>
              Preview Generated PDF
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={onClose} disabled={isSubmitting}>Cancel</Button>
            <Button
              size="sm"
              onClick={handlePublish}
              disabled={isSubmitting}
              className="bg-[#07563D] hover:bg-[#064e37] text-white font-bold"
            >
              {isSubmitting ? 'Publishing...' : 'Publish & Send to Employee'}
            </Button>
          </div>
        </div>
      </div>
    </Modal>
  );
};
