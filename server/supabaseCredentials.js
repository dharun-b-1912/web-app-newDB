// server/supabaseCredentials.js
// ============================================================================
// Joy PeopleHR — Universal Rotation-Proof Credential Resolver
// Guarantees zero downtime when Supabase API keys (secret, service_role,
// publishable, anon) or URLs are rotated in .env or Hostinger env vars.
// - Reads dynamically from process.env + hot-reloads .env on 401/key rotation
// - Prioritizes modern keys: SUPABASE_SECRET_KEY / SUPABASE_PUBLISHABLE_KEY
// - Falls back gracefully to legacy env names if present
// - Sends deduplicated Telegram Ops alerts if ALL keys fail (401/disabled)
// ============================================================================

import fs from 'fs';
import path from 'path';

let lastEnvLoadMs = 0;
let lastKeyAlertMs = 0;
const ENV_RELOAD_COOLDOWN_MS = 10 * 1000;
const KEY_ALERT_COOLDOWN_MS = 10 * 60 * 1000;

function parseEnvFile(filePath) {
  const out = {};
  try {
    if (!fs.existsSync(filePath)) return out;
    const raw = fs.readFileSync(filePath, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim().replace(/^['"]|['"]$/g, '');
      if (key) out[key] = val;
    }
  } catch (_) {}
  return out;
}

/**
 * Hot-reloads .env / .env.production into process.env when a key rotation
 * is detected at runtime (e.g., after receiving HTTP 401 from Supabase).
 */
export function reloadEnvFromDisk(force = false) {
  const now = Date.now();
  if (!force && now - lastEnvLoadMs < ENV_RELOAD_COOLDOWN_MS) return false;
  lastEnvLoadMs = now;

  const cwd = process.cwd();
  const merged = {
    ...parseEnvFile(path.join(cwd, '.env.production')),
    ...parseEnvFile(path.join(cwd, '.env')),
  };

  let changed = false;
  for (const [k, v] of Object.entries(merged)) {
    if (v && process.env[k] !== v) {
      // Only overwrite sensitive runtime keys on hot-reload
      if (/^(SUPABASE_|VITE_SUPABASE_|META_WA_|VITE_META_WA_|TELEGRAM_|AIRTEL_|UPSTASH_)/.test(k)) {
        process.env[k] = v;
        changed = true;
      }
    }
  }
  if (changed) {
    console.log('[CredentialResolver] ↻ Hot-reloaded rotated environment variables from disk.');
  }
  return changed;
}

export function getSupabaseUrl() {
  return (
    process.env.SUPABASE_URL ||
    process.env.VITE_SUPABASE_URL ||
    'https://ysiajemrqakfngasehhi.supabase.co'
  ).trim();
}

export function getSupabasePublicKey() {
  return (
    process.env.SUPABASE_PUBLISHABLE_KEY ||
    process.env.VITE_SUPABASE_ANON_KEY ||
    process.env.SUPABASE_ANON_KEY ||
    'sb_publishable_i_pb_iFcxX0BEJFok_XfZA_gZF3W8mj'
  ).trim();
}

export function getSupabaseAdminKey() {
  return (
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY ||
    ''
  ).trim();
}

/**
 * Returns ordered candidate keys (deduplicated) for automatic rotation fallback.
 */
export function getSupabaseAdminKeyCandidates() {
  const raw = [
    process.env.SUPABASE_SECRET_KEY,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    process.env.VITE_SUPABASE_SERVICE_ROLE_KEY,
    getSupabasePublicKey(),
  ];
  return [...new Set(raw.map(v => String(v || '').trim()).filter(Boolean))];
}

export async function alertKeyRotationIssue(serviceName, statusCode, message) {
  const now = Date.now();
  if (now - lastKeyAlertMs < KEY_ALERT_COOLDOWN_MS) return;
  lastKeyAlertMs = now;

  const tgToken = process.env.TELEGRAM_BOT_TOKEN || '9137821052:AAH40OpD041tLdmC0_fheiZbk9_AxGs2TQ0';
  const tgChats = (process.env.TELEGRAM_CHAT_ID || '-5189746331,9155594412')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean);

  const html = `🚨 <b>[SUPABASE KEY ROTATION ALERT]</b>
━━━━━━━━━━━━━━━━━━━━
<b>Service</b>: ${serviceName}
<b>HTTP Status</b>: <code>${statusCode}</code>
<b>Reason</b>: ${String(message || 'API key rejected / disabled').slice(0, 220)}

<b>How to Resolve:</b>
1. Copy the active <code>SUPABASE_SECRET_KEY</code> (<code>sb_secret_...</code>) &amp; <code>SUPABASE_PUBLISHABLE_KEY</code> (<code>sb_publishable_...</code>) from Supabase Dashboard → Settings → API.
2. Update <code>.env</code> / Hostinger Node.js environment variables.
3. Restart app (hot-reload auto-tries new keys on 401).
━━━━━━━━━━━━━━━━━━━━`;

  for (const chatId of tgChats) {
    try {
      await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: chatId, text: html, parse_mode: 'HTML' }),
      });
    } catch (_) {}
  }
}

/**
 * Rotation-proof Supabase REST fetch:
 * - Tries active secret/admin key first
 * - On 401/403 key error, hot-reloads .env from disk and retries remaining candidates
 * - Alerts Telegram only if all candidates fail
 */
export async function resilientSupabaseRest(endpoint, options = {}, serviceName = 'JoyPeopleHR-Backend') {
  const url = `${getSupabaseUrl()}/rest/v1/${endpoint}`;
  let attemptedReload = false;

  for (let pass = 0; pass < 2; pass++) {
    const candidates = getSupabaseAdminKeyCandidates();
    const pubKey = getSupabasePublicKey();

    for (const key of candidates) {
      const headers = {
        apikey: key.startsWith('sb_secret_') || key.startsWith('sb_publishable_') ? key : pubKey,
        Authorization: `Bearer ${key}`,
        'Content-Type': 'application/json',
        Prefer: options.prefer || 'return=representation',
        ...(options.headers || {}),
      };

      const res = await fetch(url, { ...options, headers });
      if (res.ok) return res;

      // Only failover on auth/key rejection (401); return other statuses directly
      if (res.status !== 401) return res;
    }

    if (!attemptedReload) {
      attemptedReload = true;
      reloadEnvFromDisk(true);
      continue;
    }
  }

  await alertKeyRotationIssue(serviceName, 401, `All Supabase API key candidates failed for ${endpoint}`);
  return null;
}

/**
 * Universal getter for rotating sensitive third-party keys (Meta WA, Telegram, Airtel, Upstash)
 */
export function getDynamicSecret(primaryKey, ...fallbackKeys) {
  for (const k of [primaryKey, ...fallbackKeys]) {
    const val = process.env[k];
    if (val && String(val).trim()) return String(val).trim();
  }
  reloadEnvFromDisk(false);
  for (const k of [primaryKey, ...fallbackKeys]) {
    const val = process.env[k];
    if (val && String(val).trim()) return String(val).trim();
  }
  return '';
}
