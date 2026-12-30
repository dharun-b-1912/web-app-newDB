import React from 'react';
import { Button } from '../../../components/ui/Button';
import { ScrollText, ArrowRight, FileCheck2, Building2, ShieldCheck } from 'lucide-react';
import { LetterTemplate } from '../../../services/letters/letterTemplateService';

interface LetterTemplatesManagerProps {
  onIssueFromTemplate?: (template: LetterTemplate) => void;
  onOpenStudio?: () => void;
}

/** Clean launch card inside Documents & E-Sign -> opens full-screen /documents/letters */
export const LetterTemplatesManager: React.FC<LetterTemplatesManagerProps> = ({ onOpenStudio }) => {
  const handleOpen = () => {
    if (onOpenStudio) {
      onOpenStudio();
      return;
    }
    window.history.pushState({}, '', '/documents/letters');
    window.dispatchEvent(new PopStateEvent('popstate'));
  };

  return (
    <div className="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col items-center text-center space-y-4">
      <div className="w-14 h-14 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center justify-center text-[#07563D]">
        <ScrollText className="w-7 h-7" />
      </div>
      <div className="max-w-md space-y-1.5">
        <h3 className="text-lg font-extrabold text-slate-900">Letter Studio</h3>
        <p className="text-xs text-slate-600 leading-relaxed">
          Create Offer, Appointment, Incentive, Increment, Promotion, Experience, Relieving, Warning, and Custom letters on your company letterhead in a distraction-free full-screen editor.
        </p>
      </div>
      <div className="flex flex-wrap justify-center gap-3 text-[11px] font-semibold text-slate-600">
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200">
          <Building2 className="w-3.5 h-3.5 text-[#07563D]" /> Custom Letterhead
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200">
          <ShieldCheck className="w-3.5 h-3.5 text-[#07563D]" /> Signing Authorities
        </span>
        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-50 border border-slate-200">
          <FileCheck2 className="w-3.5 h-3.5 text-[#07563D]" /> 9 Standard Letters
        </span>
      </div>
      <Button
        onClick={handleOpen}
        rightIcon={<ArrowRight className="w-4 h-4" />}
        className="bg-[#07563D] hover:bg-[#064a34] text-white font-bold px-6 py-2.5 text-sm rounded-xl"
      >
        Open Letter Studio
      </Button>
    </div>
  );
};
