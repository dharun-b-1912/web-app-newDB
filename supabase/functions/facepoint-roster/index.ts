// JOY FacePoint terminal roster: the only path to face templates.
// Auth is the per-terminal token in x-device-token, so verify_jwt is off.
import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { checkRateLimit } from '../_shared/rateLimiter.ts';
import { handle, type Repo } from './handler.ts';
import { importKey, isActive } from './logic.ts';

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

// A failed query must never read as "no rows": that would widen or unlock things.
async function run(query: PromiseLike<{ data: any; error: { message: string } | null }>): Promise<any> {
  const { data, error } = await query;
  if (error) throw new Error(error.message);
  return data;
}

async function all(page: (from: number, to: number) => any): Promise<any[]> {
  const out: any[] = [];
  for (let from = 0; ; from += 1000) {
    const rows = await run(page(from, from + 999));
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

function supabaseRepo(db: any): Repo {
  return {
    async terminalByTokenHash(hash) {
      const t = await run(db.from('facepoint_terminals').select('*').eq('token_hash', hash).maybeSingle());
      if (!t) return null;
      const device = await run(db.from('biometric_devices').select('serial_number, organization_id').eq('id', t.biometric_device_id).maybeSingle());
      // A terminal row pointing at another organization's device is a provisioning mistake: refuse it.
      if (!device || String(device.organization_id) !== t.organization_id) return null;
      const org = await run(db.from('organizations').select('name').eq('id', t.organization_id).maybeSingle());
      const location = await run(db.from('work_locations').select('*').eq('id', t.work_location_id).maybeSingle());
      if (!location || String(location.organization_id) !== t.organization_id) return null;
      return {
        id: t.id,
        serialNumber: device.serial_number,
        organizationId: t.organization_id,
        organizationName: org?.name ?? '',
        workLocationId: t.work_location_id,
        workLocationName: location.name,
        workLocation: {
          code: location.code,
          type: location.location_type,
          address: location.address,
          city: location.city,
          state: location.state,
          postalCode: location.postal_code,
          country: location.country,
          latitude: location.latitude,
          longitude: location.longitude,
          geofenceRadiusMeters: location.geofence_radius_meters,
          isActive: location.is_active,
          timezone: location.timezone,
        },
        biometricDeviceId: t.biometric_device_id,
        assignedEmployeeId: t.assigned_employee_id,
        adminPinHash: t.admin_pin_hash,
        revoked: t.revoked_at !== null,
      };
    },
    async claimPinAttempt(terminalId) {
      return await run(db.rpc('facepoint_claim_pin_attempt', { p_terminal: terminalId })) === true;
    },
    async resetPinAttempts(terminalId) {
      await run(db.from('facepoint_terminals').update({ failed_pin_count: 0 }).eq('id', terminalId));
    },
    async assignedEmployees(organizationId, workLocationId, date) {
      const rows = await all((from, to) => db.from('employee_work_location_assignments')
        .select('effective_from, effective_to, employees(id, organization_id, employment_status, employee_code, display_name, first_name, last_name)')
        .eq('work_location_id', workLocationId).eq('is_active', true).order('employee_id').range(from, to));
      return rows
        .filter((r) => r.employees && String(r.employees.organization_id) === organizationId && isActive(r.employees.employment_status) &&
          r.effective_from <= date && (!r.effective_to || r.effective_to >= date))
        .map((r) => ({
          id: r.employees.id,
          code: r.employees.employee_code,
          name: r.employees.display_name || `${r.employees.first_name ?? ''} ${r.employees.last_name ?? ''}`.trim(),
        }));
    },
    async activeTemplates(organizationId) {
      const rows = await all((from, to) => db.from('facepoint_templates')
        .select('employee_id, embeddings_encrypted, model_version, consent_at')
        .eq('organization_id', organizationId).is('revoked_at', null).order('id').range(from, to));
      return rows.map((r) => ({ employeeId: r.employee_id, embeddingsEncrypted: r.embeddings_encrypted, modelVersion: r.model_version, consentAt: r.consent_at }));
    },
    async withdrawnConsent(organizationId) {
      const rows = await all((from, to) => db.from('faceattend_consents')
        .select('employee_id, status').eq('organization_id', organizationId)
        .order('granted_at', { ascending: false }).range(from, to));
      const latest = new Map<string, string>();
      for (const r of rows) if (!latest.has(r.employee_id)) latest.set(r.employee_id, r.status);
      return [...latest].filter(([, status]) => status === 'WITHDRAWN').map(([id]) => id);
    },
    async shifts(employeeIds, date) {
      if (employeeIds.length === 0) return {};
      const rows = await run(db.from('shift_rosters')
        .select('*')
        .in('employee_id', employeeIds).eq('roster_date', date));
      return Object.fromEntries(rows.map((r: any) => [r.employee_id, {
        name: r.shift_name || r.shift_code || 'Rostered shift',
        timing: r.start_time && r.end_time ? `${r.start_time} - ${r.end_time}` : '',
      }]));
    },
    async activePolicies(organizationId, date) {
      const rows = await run(db.from('attendance_policies').select('*')
        .eq('organization_id', organizationId).eq('status', 'ACTIVE').order('policy_name'));
      return rows.filter((r: any) => (!r.effective_from || r.effective_from <= date) && (!r.effective_to || r.effective_to >= date));
    },
    async employeeProfile(organizationId, employeeId) {
      // select('*'): a column this project lacks must only leave its field empty.
      const e = await run(db.from('employees').select('*')
        .eq('id', employeeId).eq('organization_id', organizationId).maybeSingle());
      return {
        department: e?.department_name ?? null,
        designation: e?.designation_title ?? null,
        employmentStatus: e?.employment_status ?? null,
      };
    },
    async punchPins(organizationId) {
      const rows = await all((from, to) => db.from('biometric_device_users')
        .select('device_user_id, mapped_employee_id').eq('organization_id', organizationId).order('id').range(from, to));
      return rows.map((r) => ({ pin: r.device_user_id, employeeId: r.mapped_employee_id }));
    },
    async addPunchPin(terminal, pin, employee) {
      await run(db.from('biometric_device_users').insert({
        id: crypto.randomUUID(),
        tenant_id: terminal.organizationId,
        organization_id: terminal.organizationId,
        device_id: terminal.biometricDeviceId,
        device_user_id: pin,
        name: employee.name,
        mapped_employee_id: employee.id,
      }));
    },
    async replaceTemplate(row) {
      await this.revokeTemplate(row.organizationId, row.employeeId);
      await run(db.from('facepoint_templates').insert({
        organization_id: row.organizationId,
        employee_id: row.employeeId,
        embeddings_encrypted: row.embeddingsEncrypted,
        model_version: row.modelVersion,
        consent_at: new Date().toISOString(),
        consent_notice_hash: row.consentNoticeHash,
        enrolled_terminal_id: row.terminalId,
      }));
    },
    async revokeTemplate(organizationId, employeeId) {
      await run(db.from('facepoint_templates').update({ revoked_at: new Date().toISOString() })
        .eq('organization_id', organizationId).eq('employee_id', employeeId).is('revoked_at', null));
    },
  };
}

serve(async (req: Request) => {
  if (req.method !== 'POST') return json(405, { error: 'POST only' });
  const limit = await checkRateLimit(req, { profile: 'FACEPOINT_ROSTER', maxRequests: 60, windowSeconds: 60 });
  if (!limit.allowed && limit.response) return limit.response;
  try {
    const url = Deno.env.get('SUPABASE_URL');
    const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    const templateKey = Deno.env.get('FACEPOINT_TEMPLATE_KEY');
    if (!url || !serviceKey || !templateKey) return json(500, { error: 'Server is not configured' });
    const reply = await handle(await req.json(), req.headers.get('x-device-token'),
      supabaseRepo(createClient(url, serviceKey)), await importKey(templateKey));
    return json(reply.status, reply.body);
  } catch (e) {
    console.error('[facepoint-roster]', e);
    return json(500, { error: 'Internal error' });
  }
});
