import React from 'react';
import { LetterTemplate } from '../../../services/letters/letterTemplateService';
import { LetterStudioModal } from './LetterStudioModal';

interface LetterTemplatesManagerProps {
  onIssueFromTemplate?: (template: LetterTemplate) => void;
}

/** Clean embedded A4 Letter Studio (replaces legacy 3-card preview list) */
export const LetterTemplatesManager: React.FC<LetterTemplatesManagerProps> = () => {
  return <LetterStudioModal isOpen={true} onClose={() => {}} embedded={true} initialType="OFFER" />;
};
