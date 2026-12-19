import fs from 'fs';
import path from 'path';

const targetHtaccess = '/home/u917023645/domains/app.joypeoplehr.com/public_html/.htaccess';
const sourceHtaccess = path.resolve(process.cwd(), 'dist', '.htaccess');

try {
  if (!fs.existsSync(sourceHtaccess)) {
    console.log('[sync_hostinger_htaccess] dist/.htaccess not found, skipping.');
    process.exit(0);
  }
  if (!fs.existsSync(targetHtaccess)) {
    console.log('[sync_hostinger_htaccess] Hostinger public_html/.htaccess not present (local/non-Hostinger env), skipping.');
    process.exit(0);
  }

  const newRules = fs.readFileSync(sourceHtaccess, 'utf8').trimEnd();
  const current = fs.readFileSync(targetHtaccess, 'utf8');
  const passengerLines = current
    .split(/\r?\n/)
    .filter((l) => /^(Passenger|SetEnv)\b/.test(l.trim()));

  const merged = passengerLines.length > 0
    ? `${newRules}\n${passengerLines.join('\n')}\n`
    : `${newRules}\n`;

  fs.writeFileSync(targetHtaccess, merged, 'utf8');
  console.log('[sync_hostinger_htaccess] Updated public_html/.htaccess successfully (preserved', passengerLines.length, 'Passenger/SetEnv lines).');
} catch (err) {
  console.warn('[sync_hostinger_htaccess] Notice:', err?.message || err);
}
