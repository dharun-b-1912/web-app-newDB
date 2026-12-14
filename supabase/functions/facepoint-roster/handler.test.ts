import { test } from 'node:test';
import assert from 'node:assert/strict';

import { handle, type Repo, type Terminal } from './handler.ts';
import { hashPin, importKey, isActive, sha256Hex } from './logic.ts';

const key = await importKey(Buffer.alloc(32, 7).toString('base64'));
const TOKEN = 'terminal-token';
const PIN = '482913';

// Unit vectors: a different axis is a different person.
const face = (axis: number) => Array.from({ length: 128 }, (_, i) => (i === axis ? 1 : 0));
const faces = (axis: number) => [face(axis), face(axis), face(axis)];

async function world() {
  const terminal: Terminal = {
    id: 't1', serialNumber: 'FP-1', organizationId: 'org1', organizationName: 'Org', workLocationId: 'loc1',
    workLocationName: 'Gate', biometricDeviceId: 'dev1', assignedEmployeeId: null,
    adminPinHash: await hashPin(PIN), revoked: false,
  };
  const tokens = new Map([[await sha256Hex(TOKEN), terminal]]);
  const state = {
    terminal,
    attempts: 0,
    staff: {
      'org1/loc1': [
        { id: 'e1', code: 'E1', name: 'One' },
        { id: 'e2', code: 'E2', name: 'Two' },
      ],
      'org1/loc2': [{ id: 'e9', code: 'E9', name: 'Nine' }],
    } as Record<string, { id: string; code: string; name: string }[]>,
    templates: [] as { organizationId: string; employeeId: string; embeddingsEncrypted: string; modelVersion: string; revoked: boolean }[],
    withdrawn: [] as string[],
    pins: [] as { pin: string; employeeId: string | null }[],
    shifts: {} as Record<string, { name: string; timing: string }>,
    policies: [] as Record<string, unknown>[],
  };
  const repo: Repo = {
    terminalByTokenHash: async (hash) => tokens.get(hash) ?? null,
    claimPinAttempt: async () => ++state.attempts <= 5,
    resetPinAttempts: async () => { state.attempts = 0; },
    assignedEmployees: async (org, location) => state.staff[`${org}/${location}`] ?? [],
    activeTemplates: async (org) => state.templates.filter((t) => t.organizationId === org && !t.revoked),
    withdrawnConsent: async () => state.withdrawn,
    shifts: async () => state.shifts,
    employeeProfile: async () => ({ department: 'Assembly', designation: 'Operator', employmentStatus: 'ACTIVE' }),
    activePolicies: async () => state.policies,
    punchPins: async () => state.pins,
    addPunchPin: async (_t, pin, employee) => { state.pins.push({ pin, employeeId: employee.id }); },
    replaceTemplate: async (row) => {
      for (const t of state.templates) if (t.employeeId === row.employeeId) t.revoked = true;
      state.templates.push({ ...row, revoked: false });
    },
    revokeTemplate: async (_org, id) => {
      for (const t of state.templates) if (t.employeeId === id) t.revoked = true;
    },
  };
  const call = (body: Record<string, unknown>, token: string | null = TOKEN) => handle(body, token, repo, key);
  const enroll = (employeeId: string, axis: number, more: Record<string, unknown> = {}) =>
    call({ action: 'enroll', adminPin: PIN, employeeId, embeddings: faces(axis), modelVersion: 'm1', consentNoticeHash: 'a'.repeat(64), ...more });
  const rosterIds = async () => ((await call({ action: 'roster' })).body.employees as { employeeId: string }[]).map((e) => e.employeeId);
  return { state, call, enroll, rosterIds };
}

test('a wrong, missing or revoked token is refused', async () => {
  const w = await world();
  assert.equal((await w.call({ action: 'roster' }, 'nope')).status, 401);
  assert.equal((await w.call({ action: 'roster' }, null)).status, 401);
  w.state.terminal.revoked = true;
  assert.equal((await w.call({ action: 'roster' })).status, 401);
});

test('the roster is limited to the terminal location, whatever the request says', async () => {
  const w = await world();
  await w.enroll('e1', 0);
  const r = await w.call({ action: 'roster', organizationId: 'org2', workLocationId: 'loc2' });
  assert.equal(r.status, 200);
  assert.equal(r.body.organizationId, 'org1');
  assert.deepEqual((r.body.assignable as { employeeId: string }[]).map((e) => e.employeeId), ['e1', 'e2']);
  assert.deepEqual(await w.rosterIds(), ['e1']);
  const [emp] = r.body.employees as Record<string, unknown>[];
  assert.equal(emp.punchPin, 'E1');
  assert.equal(emp.shiftName, 'Not rostered');
  assert.deepEqual(emp.embeddings, faces(0));
});

test('revoked templates and withdrawn consent leave the roster', async () => {
  const w = await world();
  await w.enroll('e1', 0);
  await w.enroll('e2', 1);
  assert.equal((await w.call({ action: 'revoke', adminPin: PIN, employeeId: 'e1' })).status, 200);
  w.state.withdrawn.push('e2');
  assert.deepEqual(await w.rosterIds(), []);
  assert.equal((await w.enroll('e2', 1)).status, 403);
});

test('five wrong PINs lock enrollment, even for the right PIN', async () => {
  const w = await world();
  for (let i = 0; i < 5; i++) assert.equal((await w.enroll('e1', 0, { adminPin: '000000' })).status, 403);
  assert.equal((await w.enroll('e1', 0)).status, 423);
});

test('an employee outside the location cannot be enrolled', async () => {
  const w = await world();
  assert.equal((await w.enroll('e9', 0)).status, 403);
});

test('the same face under another employee is refused', async () => {
  const w = await world();
  await w.enroll('e1', 0);
  assert.equal((await w.enroll('e2', 0)).status, 409);
});

test('a punch PIN held by someone else is refused, an existing one is reused', async () => {
  const w = await world();
  w.state.pins.push({ pin: 'E1', employeeId: 'other' }, { pin: '17', employeeId: 'e2' });
  assert.equal((await w.enroll('e1', 0)).status, 409);
  assert.equal(w.state.templates.length, 0);
  const r = await w.enroll('e2', 1);
  assert.equal(r.body.punchPin, '17');
  assert.equal(w.state.pins.length, 2);
});

test('malformed or non-unit templates are refused', async () => {
  const w = await world();
  for (const embeddings of [[face(0)], [face(0), face(0), [1, 0]], [face(0), face(0), face(0).map((n) => n * 3)], 'x']) {
    assert.equal((await w.enroll('e1', 0, { embeddings })).status, 422);
  }
  assert.equal((await w.enroll('e1', 0, { consentNoticeHash: '' })).status, 422);
});

test('enrolling twice leaves one active, unreadable row', async () => {
  const w = await world();
  await w.enroll('e1', 0);
  assert.equal((await w.enroll('e1', 0)).status, 200);
  const active = w.state.templates.filter((t) => !t.revoked);
  assert.equal(active.length, 1);
  assert.throws(() => JSON.parse(active[0].embeddingsEncrypted));
});

test('only current employees count as active', () => {
  for (const s of ['Active', 'ACTIVE', 'Probation', null]) assert.equal(isActive(s), true);
  for (const s of ['TERMINATED', 'Terminated', 'EXITED', 'Inactive', 'RESIGNED']) assert.equal(isActive(s), false);
});

test('a PIN shared with another employee is never used for punches', async () => {
  const w = await world();
  w.state.pins.push({ pin: '17', employeeId: 'e1' }, { pin: '17', employeeId: 'other' });
  assert.equal((await w.enroll('e1', 0)).status, 409);
  w.state.pins.push({ pin: '23', employeeId: 'e1' });
  assert.equal((await w.enroll('e1', 0)).body.punchPin, '23');
  const r = await w.call({ action: 'roster' });
  assert.equal((r.body.employees as { punchPin: string }[])[0].punchPin, '23');
});

test('roster describes only the work location of this terminal', async () => {
  const w = await world();
  w.state.terminal.workLocation = { code: 'PLANT-1', isActive: true };
  const reply = await w.call({ action: 'roster', workLocationId: 'loc2' });
  assert.deepEqual(reply.body.workLocation, { code: 'PLANT-1', isActive: true });
});

test('setup lists today shifts of this location and policies without pay rates', async () => {
  const w = await world();
  w.state.terminal.workLocation = { timezone: 'Asia/Kolkata' };
  w.state.shifts = { e1: { name: 'Night', timing: '22:00 - 06:00' }, e2: { name: 'Night', timing: '22:00 - 06:00' } };
  w.state.policies = [{
    policy_name: 'P', description: null, effective_from: '2026-01-01', applies_to: { type: 'ORGANIZATION', ids: ['x'] },
    check_in_rules: { grace_minutes: 10 },
    overtime_rules: { enabled: true, weekday_rate: 1.5, requires_approval: true },
    late_deduction_rules: { deduction_amount_days: 0.5 },
  }];
  const reply = await w.call({ action: 'setup' });
  assert.equal(reply.status, 200);
  assert.equal(reply.body.timezone, 'Asia/Kolkata');
  assert.equal(reply.body.staff, 2);
  assert.deepEqual(reply.body.shifts, [{ name: 'Night', timing: '22:00 - 06:00', employees: 2 }]);
  assert.deepEqual(reply.body.policies, [{
    name: 'P', description: null, effectiveFrom: '2026-01-01', appliesTo: 'ORGANIZATION',
    rules: { check_in_rules: { grace_minutes: 10 }, overtime_rules: { enabled: true, requires_approval: true } },
  }]);
  assert.equal((await w.call({ action: 'setup' }, 'nope')).status, 401);
});

test('eligibility checks the PIN, scope and consent without changing anything', async () => {
  const w = await world();
  const ok = await w.call({ action: 'eligibility', adminPin: PIN, employeeId: 'e1' });
  const { checkedAt, ...body } = ok.body;
  assert.equal(ok.status, 200);
  assert.deepEqual(body, {
    ok: true, enrolled: false, consentRecordedAt: null,
    department: 'Assembly', designation: 'Operator', employmentStatus: 'ACTIVE',
  });
  assert.ok(Date.parse(checkedAt as string));
  assert.equal((await w.call({ action: 'eligibility', adminPin: '000000', employeeId: 'e1' })).status, 403);
  assert.equal((await w.call({ action: 'eligibility', adminPin: PIN, employeeId: 'nobody' })).status, 403);
  w.state.withdrawn = ['e1'];
  assert.equal((await w.call({ action: 'eligibility', adminPin: PIN, employeeId: 'e1' })).status, 403);
  const listed = (await w.call({ action: 'roster' })).body.assignable as Record<string, unknown>[];
  assert.equal(listed.find((e) => e.employeeId === 'e1')!.consentWithdrawn, true);
  assert.equal(listed.find((e) => e.employeeId === 'e2')!.consentWithdrawn, false);
  assert.equal(w.state.templates.length, 0);
});

test('unlock checks only the PIN, under the same five-attempt lock', async () => {
  const w = await world();
  const unlock = (adminPin?: string) => w.call({ action: 'unlock', adminPin });
  assert.deepEqual((await unlock(PIN)).body, { ok: true });
  assert.equal((await w.call({ action: 'unlock', adminPin: PIN }, 'nope')).status, 401);
  assert.equal((await unlock()).status, 403);
  for (let i = 0; i < 4; i++) assert.equal((await unlock('000000')).status, 403);
  assert.equal((await unlock(PIN)).status, 423);
  assert.equal(w.state.templates.length, 0);
});
