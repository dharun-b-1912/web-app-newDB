// Prints the SQL and token that register one terminal. Connects to nothing.
//   $env:FACEPOINT_ADMIN_PIN = '<6 digits>'
//   node scripts/provision-terminal.mjs --device <biometric_devices.id> --org <id> --location <id> [--assigned <employee id>]
import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';
import { hashPin, sha256Hex } from '../../supabase/functions/facepoint-roster/logic.ts';

const { values } = parseArgs({
  options: { device: { type: 'string' }, org: { type: 'string' }, location: { type: 'string' }, assigned: { type: 'string' } },
});
const pin = process.env.FACEPOINT_ADMIN_PIN ?? '';
if (!values.device || !values.org || !values.location || !/^\d{6}$/.test(pin)) {
  console.error('Need --device, --org, --location and a 6-digit FACEPOINT_ADMIN_PIN.');
  process.exit(1);
}
const quote = (v) => (v ? `'${v.replaceAll("'", "''")}'` : 'NULL');
const token = randomBytes(32).toString('base64url');

console.log(`INSERT INTO public.facepoint_terminals
  (biometric_device_id, organization_id, work_location_id, assigned_employee_id, token_hash, admin_pin_hash)
VALUES (${[values.device, values.org, values.location, values.assigned, await sha256Hex(token), await hashPin(pin)].map(quote).join(', ')});

FACEPOINT_DEVICE_TOKEN (shown once, keep it secret): ${token}`);
