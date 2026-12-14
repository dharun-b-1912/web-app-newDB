// Who the function acts for must come from the verified session, never from the request body.
// Run: node --test supabase/functions/face-attend-verify/identity.test.ts
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// The real wrapper only exists on the edge runtime; this one hands over the handler and its options.
const stub = 'export const withSupabase = (options, handler) => (globalThis.__edge = { options, handler }).handler;';
registerHooks({
  resolve: (specifier, context, next) =>
    specifier.startsWith('npm:@supabase/server')
      ? { url: `data:text/javascript,${encodeURIComponent(stub)}`, shortCircuit: true }
      : next(specifier, context),
});

await import('./index.ts');
const edge = (globalThis as any).__edge as { options: { auth: unknown }; handler: (req: Request, ctx: any) => Promise<Response> };

/** A database that answers for any employee, and remembers which employee ids were looked up. */
function database(profile: Record<string, unknown> | null) {
  const lookedUp: string[] = [];
  const from = (table: string) => {
    const query: any = new Proxy(
      {},
      {
        get: (_, name: string) => {
          if (name === 'then') return (done: (r: unknown) => void) => done({ data: [], error: null });
          if (name === 'maybeSingle' || name === 'single') {
            return async () => ({
              data:
                table === 'user_profiles' ? profile
                : table === 'employees' ? { id: lookedUp.at(-1) ?? 'victim', organization_id: 'org1' }
                : null,
              error: null,
            });
          }
          return (column: unknown, value: unknown) => {
            if (table === 'employees' && name === 'eq' && column === 'id') lookedUp.push(String(value));
            return query;
          };
        },
      },
    );
    return query;
  };
  return { lookedUp, admin: { from, rpc: async () => ({ data: false, error: null }) } };
}

const call = (body: unknown, userId: string | null, db: ReturnType<typeof database>) =>
  edge.handler(new Request('http://local/face-attend-verify', { method: 'POST', body: JSON.stringify(body) }), {
    userClaims: userId ? { id: userId } : undefined,
    supabaseAdmin: db.admin,
    supabase: db.admin,
  });

const claims = { action: 'issue_challenge', employee_id: 'victim', user_id: 'victim', email: 'v@example.com' };

test('only signed-in users are accepted', () => {
  assert.equal(edge.options.auth, 'user');
});

test('without a session, naming an employee in the body is refused', async () => {
  const db = database(null);
  const res = await call(claims, null, db);
  assert.equal(res.status, 401);
  assert.deepEqual(db.lookedUp, []);
});

test('a session with no linked employee cannot borrow one from the body', async () => {
  const db = database(null);
  const res = await call(claims, 'auth-1', db);
  assert.equal(res.status, 401);
  assert.deepEqual(db.lookedUp, []);
});

test('a signed-in employee stays themselves whatever the body says', async () => {
  const db = database({ id: 'p1', employee_id: 'me', organization_id: 'org1' });
  await call(claims, 'auth-1', db);
  assert.deepEqual([...new Set(db.lookedUp)].filter((id) => id === 'victim'), []);
  assert.ok(db.lookedUp.includes('me'));
});
