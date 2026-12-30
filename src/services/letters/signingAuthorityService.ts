import { supabase, isSupabaseEnabled } from '../../lib/supabase';
import { LetterTemplateType } from './letterTemplateService';

export interface SigningAuthority {
  id: string;
  organization_id: string;
  employee_id?: string | null;
  user_profile_id?: string | null;
  display_name: string;
  designation: string;
  signature_storage_path?: string | null;
  consent_recorded_by?: string | null;
  consent_recorded_at?: string | null;
  allowed_letter_types: LetterTemplateType[];
  default_for_types: LetterTemplateType[];
  valid_from?: string | null;
  valid_to?: string | null;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

export function isAuthorityValid(
  authority: SigningAuthority,
  onDateIso = new Date().toISOString().split('T')[0]
): boolean {
  if (!authority.is_active) return false;
  if (authority.valid_from && onDateIso < authority.valid_from) return false;
  if (authority.valid_to && onDateIso > authority.valid_to) return false;
  return true;
}

export function getDefaultAuthorityForType(
  authorities: SigningAuthority[],
  letterType: LetterTemplateType
): SigningAuthority | null {
  const valid = authorities.filter(
    (a) => isAuthorityValid(a) && a.allowed_letter_types.includes(letterType)
  );
  return (
    valid.find((a) => a.default_for_types.includes(letterType)) ||
    valid[0] ||
    null
  );
}

const localKey = (orgId: string) => `joy_ls_authorities_${orgId}`;

function readLocal(orgId: string): SigningAuthority[] {
  try {
    const raw = localStorage.getItem(localKey(orgId));
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function writeLocal(orgId: string, rows: SigningAuthority[]) {
  try {
    localStorage.setItem(localKey(orgId), JSON.stringify(rows));
  } catch {}
}

class SigningAuthorityService {
  public async fetchAll(orgId: string): Promise<{ authorities: SigningAuthority[]; fromDb: boolean }> {
    if (isSupabaseEnabled && orgId) {
      try {
        const { data, error } = await supabase
          .from('letter_signing_authorities')
          .select('*')
          .eq('organization_id', orgId)
          .order('is_active', { ascending: false })
          .order('display_name', { ascending: true });
        if (!error && Array.isArray(data)) {
          return { authorities: data as SigningAuthority[], fromDb: true };
        }
      } catch {}
    }
    return { authorities: readLocal(orgId), fromDb: false };
  }

  public async save(input: Partial<SigningAuthority> & {
    organization_id: string;
    display_name: string;
    designation: string;
    allowed_letter_types: LetterTemplateType[];
    default_for_types: LetterTemplateType[];
  }): Promise<{ saved: SigningAuthority; savedToDb: boolean; error?: string }> {
    const now = new Date().toISOString();
    const isExisting = Boolean(input.id && !input.id.startsWith('local-'));
    const payload = {
      organization_id: input.organization_id,
      employee_id: input.employee_id || null,
      user_profile_id: input.user_profile_id || null,
      display_name: input.display_name.trim(),
      designation: input.designation.trim(),
      signature_storage_path: input.signature_storage_path || null,
      consent_recorded_by: input.consent_recorded_by || null,
      consent_recorded_at: input.consent_recorded_at || null,
      allowed_letter_types: input.allowed_letter_types,
      default_for_types: input.default_for_types,
      valid_from: input.valid_from || null,
      valid_to: input.valid_to || null,
      is_active: input.is_active ?? true,
      updated_at: now,
    };

    if (isSupabaseEnabled) {
      try {
        if (isExisting) {
          const { data, error } = await supabase
            .from('letter_signing_authorities')
            .update(payload)
            .eq('id', input.id!)
            .eq('organization_id', input.organization_id)
            .select()
            .single();
          if (!error && data) return { saved: data as SigningAuthority, savedToDb: true };
          return { saved: { ...(payload as SigningAuthority), id: input.id! }, savedToDb: false, error: error?.message };
        } else {
          const { data, error } = await supabase
            .from('letter_signing_authorities')
            .insert({ ...payload, created_at: now })
            .select()
            .single();
          if (!error && data) return { saved: data as SigningAuthority, savedToDb: true };
          return { saved: { ...(payload as SigningAuthority), id: `local-${Date.now()}` }, savedToDb: false, error: error?.message };
        }
      } catch (e: any) {
        return { saved: { ...(payload as SigningAuthority), id: input.id || `local-${Date.now()}` }, savedToDb: false, error: e?.message };
      }
    }

    const list = readLocal(input.organization_id);
    const saved: SigningAuthority = { ...(payload as SigningAuthority), id: input.id || `local-${Date.now()}` };
    const idx = list.findIndex((a) => a.id === saved.id);
    if (idx >= 0) list[idx] = saved;
    else list.push(saved);
    writeLocal(input.organization_id, list);
    return { saved, savedToDb: false };
  }

  public async toggleActive(id: string, orgId: string, isActive: boolean): Promise<boolean> {
    if (isSupabaseEnabled && !id.startsWith('local-')) {
      const { error } = await supabase
        .from('letter_signing_authorities')
        .update({ is_active: isActive, updated_at: new Date().toISOString() })
        .eq('id', id)
        .eq('organization_id', orgId);
      if (!error) return true;
    }
    const list = readLocal(orgId).map((a) => (a.id === id ? { ...a, is_active: isActive } : a));
    writeLocal(orgId, list);
    return true;
  }
}

export const signingAuthorityService = new SigningAuthorityService();
