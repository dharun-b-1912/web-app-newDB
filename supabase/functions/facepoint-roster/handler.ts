import { cosine, decrypt, encrypt, isTemplateSet, sha256Hex, verifyPin } from './logic.ts';

const SAME_PERSON = 0.363;

export interface Terminal {
  id: string;
  serialNumber: string;
  organizationId: string;
  organizationName: string;
  workLocationId: string;
  workLocationName: string;
  /** Read-only details of that one location, for the setup screens. */
  workLocation?: Record<string, unknown>;
  biometricDeviceId: string;
  assignedEmployeeId: string | null;
  adminPinHash: string;
  revoked: boolean;
}
export interface Employee { id: string; code: string; name: string }
export interface StoredTemplate { employeeId: string; embeddingsEncrypted: string; modelVersion: string; consentAt?: string }
export interface NewTemplate extends StoredTemplate {
  organizationId: string;
  consentNoticeHash: string;
  terminalId: string;
}
export interface Profile { department: string | null; designation: string | null; employmentStatus: string | null }
export interface Repo {
  /** Shown to the administrator to tell people apart; never contact or identity numbers. */
  employeeProfile(organizationId: string, employeeId: string): Promise<Profile>;
  terminalByTokenHash(hash: string): Promise<Terminal | null>;
  /** Atomically counts one attempt; false once 5 have failed. */
  claimPinAttempt(terminalId: string): Promise<boolean>;
  resetPinAttempts(terminalId: string): Promise<void>;
  assignedEmployees(organizationId: string, workLocationId: string, date: string): Promise<Employee[]>;
  activeTemplates(organizationId: string): Promise<StoredTemplate[]>;
  withdrawnConsent(organizationId: string): Promise<string[]>;
  shifts(employeeIds: string[], date: string): Promise<Record<string, { name: string; timing: string }>>;
  /** Rows of attendance_policies in force on this date. */
  activePolicies(organizationId: string, date: string): Promise<Record<string, unknown>[]>;
  punchPins(organizationId: string): Promise<{ pin: string; employeeId: string | null }[]>;
  addPunchPin(terminal: Terminal, pin: string, employee: Employee): Promise<void>;
  replaceTemplate(row: NewTemplate): Promise<void>;
  revokeTemplate(organizationId: string, employeeId: string): Promise<void>;
}

type Reply = { status: number; body: Record<string, unknown> };
const fail = (status: number, error: string): Reply => ({ status, body: { error } });
const ok = (body: Record<string, unknown>): Reply => ({ status: 200, body });

// Organization and location come only from the terminal row, never from the request.
export async function handle(body: Record<string, unknown>, token: string | null, repo: Repo, key: CryptoKey): Promise<Reply> {
  const terminal = token ? await repo.terminalByTokenHash(await sha256Hex(token)) : null;
  if (!terminal || terminal.revoked) return fail(401, 'Terminal token rejected');

  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const inScope = async () => {
    const staff = await repo.assignedEmployees(terminal.organizationId, terminal.workLocationId, today);
    return terminal.assignedEmployeeId ? staff.filter((e) => e.id === terminal.assignedEmployeeId) : staff;
  };

  if (body.action === 'roster') return ok(await roster(terminal, await inScope(), today, repo, key));
  if (body.action === 'setup') return ok(await setup(terminal, await inScope(), today, repo));
  if (!['unlock', 'eligibility', 'enroll', 'revoke'].includes(body.action as string)) return fail(400, 'Unknown action');

  if (!(await repo.claimPinAttempt(terminal.id))) return fail(423, 'Enrollment is locked after 5 wrong PINs');
  if (typeof body.adminPin !== 'string' || !(await verifyPin(body.adminPin, terminal.adminPinHash))) {
    return fail(403, 'Wrong admin PIN');
  }
  await repo.resetPinAttempts(terminal.id);

  // Opens the terminal's admin tools.
  if (body.action === 'unlock') return ok({ ok: true });

  const employee = (await inScope()).find((e) => e.id === body.employeeId);
  if (!employee) return fail(403, 'Employee is not assigned to this terminal');

  // Changes nothing: lets the enrollment list stop early, before a face is captured.
  if (body.action === 'eligibility') {
    if ((await repo.withdrawnConsent(terminal.organizationId)).includes(employee.id)) {
      return fail(403, 'This employee withdrew face consent');
    }
    const template = (await repo.activeTemplates(terminal.organizationId)).find((t) => t.employeeId === employee.id);
    return ok({
      ok: true,
      enrolled: template !== undefined,
      consentRecordedAt: template?.consentAt ?? null,
      ...(await repo.employeeProfile(terminal.organizationId, employee.id)),
      checkedAt: new Date().toISOString(),
    });
  }

  if (body.action === 'revoke') {
    await repo.revokeTemplate(terminal.organizationId, employee.id);
    return ok({ ok: true });
  }

  const { embeddings, modelVersion, consentNoticeHash } = body;
  if (!isTemplateSet(embeddings) || typeof modelVersion !== 'string' || !modelVersion ||
      typeof consentNoticeHash !== 'string' || !/^[0-9a-f]{64}$/.test(consentNoticeHash)) {
    return fail(422, 'Bad templates, model version or consent');
  }
  if ((await repo.withdrawnConsent(terminal.organizationId)).includes(employee.id)) {
    return fail(403, 'This employee withdrew face consent');
  }
  for (const other of await repo.activeTemplates(terminal.organizationId)) {
    if (other.employeeId === employee.id || other.modelVersion !== modelVersion) continue;
    const stored = await decrypt(key, other.embeddingsEncrypted);
    if (stored.some((a) => embeddings.some((b) => cosine(a, b) >= SAME_PERSON))) {
      return fail(409, 'This face is already enrolled for another employee');
    }
  }

  const pins = await repo.punchPins(terminal.organizationId);
  let punchPin = ownPin(pins, employee.id);
  if (!punchPin) {
    if (pins.some((p) => p.employeeId === employee.id)) {
      return fail(409, 'The punch PIN of this employee is shared with someone else');
    }
    if (pins.some((p) => p.pin === employee.code)) return fail(409, `Punch PIN ${employee.code} is held by someone else`);
    punchPin = employee.code;
    await repo.addPunchPin(terminal, punchPin, employee);
  }

  await repo.replaceTemplate({
    organizationId: terminal.organizationId,
    employeeId: employee.id,
    embeddingsEncrypted: await encrypt(key, embeddings),
    modelVersion,
    consentNoticeHash,
    terminalId: terminal.id,
  });
  return ok({ ok: true, punchPin });
}

/** A PIN of this employee that nobody else holds: the punch function looks PINs up organization-wide. */
function ownPin(pins: { pin: string; employeeId: string | null }[], employeeId: string): string | undefined {
  return pins.find((p) => p.employeeId === employeeId &&
    !pins.some((other) => other.pin === p.pin && other.employeeId !== employeeId))?.pin;
}

async function roster(terminal: Terminal, staff: Employee[], today: string, repo: Repo, key: CryptoKey) {
  const templates = new Map((await repo.activeTemplates(terminal.organizationId)).map((t) => [t.employeeId, t]));
  const withdrawn = new Set(await repo.withdrawnConsent(terminal.organizationId));
  const enrolled = staff.filter((e) => templates.has(e.id) && !withdrawn.has(e.id));
  const shifts = await repo.shifts(enrolled.map((e) => e.id), today);
  const pins = await repo.punchPins(terminal.organizationId);

  return {
    organizationId: terminal.organizationId,
    organizationName: terminal.organizationName,
    terminalId: terminal.id,
    serialNumber: terminal.serialNumber,
    workLocationName: terminal.workLocationName,
    workLocation: terminal.workLocation ?? null,
    assignedEmployeeId: terminal.assignedEmployeeId,
    employees: await Promise.all(enrolled.map(async (e) => ({
      employeeId: e.id,
      employeeCode: e.code,
      displayName: e.name,
      punchPin: ownPin(pins, e.id) ?? e.code,
      shiftName: shifts[e.id]?.name ?? 'Not rostered',
      shiftTiming: shifts[e.id]?.timing ?? '',
      modelVersion: templates.get(e.id)!.modelVersion,
      embeddings: await decrypt(key, templates.get(e.id)!.embeddingsEncrypted),
    }))),
    assignable: staff.map((e) => ({
      employeeId: e.id,
      employeeCode: e.code,
      displayName: e.name,
      enrolledAt: templates.get(e.id)?.consentAt ?? null,
      consentWithdrawn: withdrawn.has(e.id),
    })),
  };
}

// Pay rates and late deductions stay on the server: anyone can walk up to a kiosk.
const RULES = ['general_rules', 'check_in_rules', 'check_out_rules', 'break_rules', 'overtime_rules', 'missing_punch_rules'];
const OVERTIME = ['enabled', 'min_threshold_minutes', 'max_daily_minutes', 'requires_approval'];

function publicPolicy(row: any) {
  const rules: Record<string, unknown> = {};
  for (const group of RULES) {
    if (!row[group]) continue;
    rules[group] = group === 'overtime_rules'
      ? Object.fromEntries(Object.entries(row[group]).filter(([k]) => OVERTIME.includes(k)))
      : row[group];
  }
  return {
    name: row.policy_name,
    description: row.description ?? null,
    effectiveFrom: row.effective_from ?? null,
    appliesTo: row.applies_to?.type ?? null,
    rules,
  };
}

/** Today's rostered shifts at this location and the organization's policies. Changes nothing. */
async function setup(terminal: Terminal, staff: Employee[], today: string, repo: Repo) {
  const groups = new Map<string, { name: string; timing: string; employees: number }>();
  for (const shift of Object.values(await repo.shifts(staff.map((e) => e.id), today))) {
    const id = `${shift.name}|${shift.timing}`;
    const group = groups.get(id) ?? { ...shift, employees: 0 };
    group.employees++;
    groups.set(id, group);
  }
  return {
    timezone: terminal.workLocation?.timezone ?? null,
    date: today,
    staff: staff.length,
    shifts: [...groups.values()].sort((a, b) => a.name.localeCompare(b.name)),
    policies: (await repo.activePolicies(terminal.organizationId, today)).map(publicPolicy),
  };
}
