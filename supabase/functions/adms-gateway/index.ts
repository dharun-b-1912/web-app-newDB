// ============================================================================
// JOY PeopleHR — Multi-Tenant Biometric Cloud ADMS Gateway Edge Function
// ============================================================================
// Protocol: eSSL / ZKTeco Cloud Server / ADMS Protocol (Push Version 2.4.1 / 3.4.1)
// Architecture: Physical Biometric Terminal (Any Branch / Any Tenant) -> HTTPS -> Supabase Edge Function -> PostgreSQL
// Tenant Isolation: Devices are authenticated by Serial Number (SN) and bound to their organization_id.
// Authoritative Rules: Morning duplicate punch ignorance, exact punch time in SMS, 30m departure debouncing.
// ============================================================================

import { serve } from 'https://deno.land/std@0.168.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const DLT_CHECKIN_TEMPLATE_ID = '1077076930061928891';
const DLT_CHECKOUT_TEMPLATE_ID = '1077188040062422070';

// In-memory daily SMS sent set per instance (backed by Postgres attendance_daily / punches audit)
const smsSentTodayCache = new Set<string>();

function runBackground(task: Promise<unknown>): void {
  const safe = task.catch((err) => {
    console.warn('[ADMS-EDGE] background task notice:', err);
  });
  try {
    const edgeRuntime = (globalThis as any).EdgeRuntime;
    if (edgeRuntime && typeof edgeRuntime.waitUntil === 'function') {
      edgeRuntime.waitUntil(safe);
    }
  } catch (_) {}
}

function getAirtelCredentials() {
  return {
    customerId: Deno.env.get('AIRTEL_CUSTOMER_ID') || '07877a9b-e87e-488d-b48f-796813a9a920',
    username: Deno.env.get('AIRTEL_IQ_USERNAME') || 'fffd90ff_bb42_45ae_815f_b8a7c5f267b3',
    password: Deno.env.get('AIRTEL_IQ_PASSWORD') || 'VunePZVDJp',
    senderId: Deno.env.get('AIRTEL_DEFAULT_SENDER_ID') || 'JCSPRL',
    peId: Deno.env.get('AIRTEL_DLT_PE_ID') || '1001333025440167393',
  };
}

async function sendAirtelSms(recipientPhone: string, message: string, templateId: string) {
  let cleanPhone = String(recipientPhone || '').replace(/\D/g, '');
  if (cleanPhone.length === 10) cleanPhone = '91' + cleanPhone;
  if (!cleanPhone.startsWith('91') || cleanPhone.length !== 12) {
    console.warn(`[AIRTEL-SMS] Invalid phone format: ${recipientPhone}`);
    return { ok: false, error: `Invalid phone format: ${recipientPhone}`, messageRequestId: null };
  }

  const creds = getAirtelCredentials();
  const authHeader = 'Basic ' + btoa(`${creds.username}:${creds.password}`);

  try {
    const res = await fetch('https://iqsms.airtel.in/api/v1/send-prepaid-sms', {
      method: 'POST',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'Authorization': authHeader,
      },
      body: JSON.stringify({
        customerId: creds.customerId,
        destinationAddress: [cleanPhone],
        message: message,
        sourceAddress: creds.senderId,
        messageType: 'SERVICE_IMPLICIT',
        dltTemplateId: templateId,
        entityId: creds.peId,
      }),
      signal: AbortSignal.timeout(8000),
    });

    const payload = await res.json().catch(() => ({}));
    const messageRequestId =
      payload?.messageRequestId ||
      payload?.requestId ||
      payload?.messageId ||
      payload?.data?.messageId ||
      null;

    const succeeded =
      res.ok &&
      !payload?.errorCode &&
      payload?.status !== 400 &&
      payload?.status !== 'FAILED' &&
      payload?.status !== 'ERROR' &&
      Boolean(messageRequestId || res.status === 200);

    const errorMessage = succeeded
      ? null
      : (payload?.detail ||
         payload?.errorMessage ||
         payload?.displayMessage ||
         payload?.title ||
         payload?.message ||
         `Airtel error (${res.status})`);

    return {
      ok: succeeded,
      statusCode: res.status,
      messageRequestId,
      error: errorMessage,
      raw: payload,
    };
  } catch (err: any) {
    console.warn('[AIRTEL-SMS] Error sending SMS:', err?.message || err);
    return { ok: false, error: err?.message || 'Network error reaching Airtel IQ', messageRequestId: null };
  }
}

async function dispatchAndLogAirtelSms(
  supabase: any,
  emp: any,
  organizationId: string,
  message: string,
  templateId: string,
  templateKey: 'SMS_CHECK_IN' | 'SMS_CHECK_OUT'
) {
  if (!emp?.phone) return null;

  // Strict Tenant Policy: Disable Airtel IQ SMS dispatch specifically for Electra EV biometric attendance events
  // Deliveries for Electra EV are routed exclusively through Mobile Push (FCM) and In-App Notification Center
  if (
    organizationId === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
    organizationId === 'org-electra-01'
  ) {
    console.log(`[ADMS-EDGE] 🚫 Biometric SMS suppressed for Electra EV (${emp.first_name || emp.employee_code}). Delivered via In-App + Mobile Push only.`);
    return null;
  }

  // Authoritative Tenant Feature Gate: Check organization_addon_entitlements ('sms_gateway')
  try {
    const { data: smsEntitlement } = await supabase
      .from('organization_addon_entitlements')
      .select('is_enabled')
      .eq('organization_id', organizationId)
      .eq('addon_key', 'sms_gateway')
      .maybeSingle();

    if (smsEntitlement?.is_enabled !== true) {
      console.log(`[ADMS-EDGE] 🚫 Biometric SMS suppressed — 'sms_gateway' is disabled for organization ${organizationId} (${emp.first_name || emp.employee_code}).`);
      return null;
    }
  } catch (entErr: any) {
    console.warn('[ADMS-EDGE] Failed to verify sms_gateway entitlement, suppressing SMS safely:', entErr?.message || entErr);
    return null;
  }

  if (emp.sms_enabled === false || emp.communication_preference === 'BIOMETRIC_ONLY') {
    console.log(`[ADMS-EDGE] SMS suppressed by employee preference for ${emp.first_name || emp.employee_code}`);
    return null;
  }

  const cleanPhone = String(emp.phone).replace(/\D/g, '');
  const smsRes = await sendAirtelSms(emp.phone, message, templateId);
  const providerMessageId = smsRes?.messageRequestId || null;
  const succeeded = Boolean(smsRes?.ok);

  try {
    await supabase.from('communication_dispatch_logs').insert({
      organization_id: organizationId,
      employee_id: emp.id,
      channel: 'SMS',
      provider: 'AIRTEL_IQ',
      recipient_phone: cleanPhone,
      template_key: templateKey,
      message_content: message,
      dynamic_payload: {
        dltTemplateId: templateId,
        employeeCode: emp.employee_code,
        employeeName: emp.first_name ? `${emp.first_name} ${emp.last_name || ''}`.trim() : emp.employee_code,
        source: 'ADMS_BIOMETRIC_GATEWAY',
      },
      provider_message_id: providerMessageId,
      status: succeeded ? 'DELIVERED' : 'FAILED',
      error_message: succeeded ? null : (smsRes?.error || 'Airtel gateway rejected or unconfirmed'),
      cost_inr: succeeded ? 0.18 : 0.0,
    });

    if (!succeeded) {
      await notifyDevelopersOfAnomaly(
        'ERR_AIRTEL_DLT_REJECTED',
        'Airtel IQ Prepaid SMS Gateway',
        'supabase/functions/adms-gateway/index.ts:113',
        `Airtel SMS check-in/out confirmation failed for employee ${emp.first_name || emp.employee_code} (${cleanPhone}). Punch was recorded in DB, but employee received NO SMS receipt!`,
        `Error: ${smsRes?.error || 'Airtel unconfirmed'}\nDLT Template ID: ${templateId}\nEmployee: ${emp.employee_code} (${emp.first_name || ''})\nRecipient Phone: ${cleanPhone}`,
        `1. Check Airtel prepaid balance on Airtel IQ portal (https://airtel.in/business/b2b/airtel-iq/dashboard/#/sms/logs).\n2. Verify DLT template registration with TRAI for PE ID 1001333025440167393.`
      );
    }
  } catch (logErr: any) {
    console.warn('[ADMS-EDGE] SMS audit log insert notice:', logErr?.message || logErr);
  }

  return smsRes;
}

function normalizePersonName(name: string | null | undefined): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function getEmployeeDisplayName(emp: any): string {
  return (
    String(emp?.display_name || '').trim() ||
    `${emp?.first_name || ''} ${emp?.last_name || ''}`.trim() ||
    String(emp?.employee_code || '').trim()
  );
}

function isRealDeviceName(name: string | null | undefined, pin: string): boolean {
  const cleaned = String(name || '').trim();
  if (!cleaned || /^\d+$/.test(cleaned)) return false;
  const norm = normalizePersonName(cleaned);
  if (!norm || norm === 'user') return false;
  const pinNorm = normalizePersonName(pin);
  const pinDigits = String(pin || '').replace(/\D/g, '');
  const pinInt = pinDigits ? String(parseInt(pinDigits, 10)) : '';
  if (
    norm === `user ${pinNorm}` ||
    (pinDigits && norm === `user ${pinDigits}`) ||
    (pinInt && norm === `user ${pinInt}`)
  ) {
    return false;
  }
  return /[a-z]{2,}/.test(norm);
}

function namesCompatible(deviceName: string, emp: any): boolean {
  const devNorm = normalizePersonName(deviceName);
  if (!devNorm) return true;
  const candidates = [
    emp?.display_name,
    `${emp?.first_name || ''} ${emp?.last_name || ''}`,
    emp?.first_name,
    emp?.last_name,
  ]
    .map(normalizePersonName)
    .filter(Boolean);
  if (candidates.length === 0) return true;

  const devTokens = devNorm.split(' ').filter((t) => t.length >= 2);
  for (const cand of candidates) {
    if (cand === devNorm || cand.includes(devNorm) || devNorm.includes(cand)) {
      return true;
    }
    const candTokens = cand.split(' ').filter((t) => t.length >= 2);
    if (devTokens.some((t) => candTokens.includes(t))) {
      return true;
    }
  }
  return false;
}

/**
 * Non-blocking silent FCM wakeup push triggered on biometric CHECK_IN / CHECK_OUT.
 * Strictly gated on organization_addon_entitlements (addon_key = 'shift_tracking').
 * Never throws or delays the ADMS OK response to the biometric terminal.
 */
async function triggerSilentShiftTrackingPush(
  supabase: any,
  emp: { id: string },
  punchType: 'CHECK_IN' | 'CHECK_OUT',
  organizationId: string
): Promise<void> {
  try {
    const { data: ent } = await supabase
      .from('organization_addon_entitlements')
      .select('is_enabled')
      .eq('organization_id', organizationId)
      .eq('addon_key', 'shift_tracking')
      .maybeSingle();

    if (ent?.is_enabled !== true) return;

    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const adminKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    if (!supabaseUrl || !adminKey) return;

    const action = punchType === 'CHECK_IN' ? 'BIOMETRIC_PUNCH_IN' : 'BIOMETRIC_PUNCH_OUT';
    fetch(`${supabaseUrl}/functions/v1/send-push`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${adminKey}`,
        apikey: adminKey,
      },
      body: JSON.stringify({
        employee_id: emp.id,
        organization_id: organizationId,
        title: '',
        body: '',
        silent: true,
        data: {
          silent: 'true',
          action,
          type: action,
          employee_id: emp.id,
          organization_id: organizationId,
        },
      }),
    }).catch(() => {});
  } catch (_) {}
}

async function notifyReportingManager(
  supabase: any,
  emp: any,
  punchType: 'CHECK_IN' | 'CHECK_OUT',
  timeFormatted: string,
  organizationId: string
) {
  try {
    let managerId = emp.reporting_manager_id;
    if (!managerId && emp.department_id) {
      const { data: dept } = await supabase
        .from('departments')
        .select('head_employee_id')
        .eq('id', emp.department_id)
        .maybeSingle();
      if (dept?.head_employee_id && dept.head_employee_id !== emp.id) {
        managerId = dept.head_employee_id;
      }
    }

    if (!managerId) {
      console.log(`[ADMS-EDGE] No reporting manager for ${emp.first_name || emp.employee_code}`);
      return;
    }

    // Fetch manager details strictly within the same organization
    const { data: mgr } = await supabase
      .from('employees')
      .select('id, employee_code, first_name, last_name, display_name, phone, user_id')
      .eq('id', managerId)
      .eq('organization_id', organizationId)
      .maybeSingle();

    if (!mgr) return;

    // Resolve manager profile / auth ID strictly within the same organization
    let authUserId = mgr.user_id;
    let profileId = mgr.user_id;
    const { data: prof } = await supabase
      .from('user_profiles')
      .select('id, auth_user_id')
      .eq('organization_id', organizationId)
      .or(`employee_id.eq.${mgr.id},id.eq.${mgr.user_id || 'none'},auth_user_id.eq.${mgr.user_id || 'none'}`)
      .limit(1)
      .maybeSingle();
    if (prof) {
      if (prof.auth_user_id) authUserId = prof.auth_user_id;
      if (prof.id) profileId = prof.id;
    }

    const empName = (emp.display_name || `${emp.first_name || ''} ${emp.last_name || ''}`).trim();
    const isOut = punchType === 'CHECK_OUT';
    const title = isOut ? `👋 Employee Check-Out: ${empName}` : `🟢 Biometric Check-In: ${empName}`;
    const body = isOut
      ? `${empName} (${emp.employee_code || ''}) checked out at ${timeFormatted} via Biometric Terminal.`
      : `${empName} (${emp.employee_code || ''}) checked in at ${timeFormatted} via Biometric Terminal.`;

    const targetUserId = profileId || authUserId || mgr.id;
    const nowIso = new Date().toISOString();

    // Authoritative Notification Gateway (Migration 189):
    // Centralized hierarchical notification creation is managed by the PostgreSQL trigger
    // trg_fn_notify_daily_attendance on public.attendance_daily.
    // Direct notification_events write here is omitted to prevent duplicate alerts.
    /*
    // 1. Insert In-App Notification into notification_events for manager
    try {
      await supabase.from('notification_events').insert([{
        organization_id: organizationId,
        recipient_user_id: targetUserId,
        channel: 'IN_APP',
        title,
        message: body,
        action_url: `/attendance?emp=${emp.id}&date=${nowIso.split('T')[0]}`,
        is_read: false,
        is_sent: true,
        sent_at: nowIso,
        created_at: nowIso,
      }]);
    } catch (e: any) {
      console.warn('[ADMS-EDGE] In-app notification error:', e?.message || e);
    }
    */

    // 2. Trigger Authoritative Notification Dispatcher to flush outbox immediately
    try {
      const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
      const supabaseKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
      fetch(`${supabaseUrl}/functions/v1/notification-dispatcher`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${supabaseKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ organization_id: organizationId, limit: 10 }),
      }).catch((e: any) => console.warn('[ADMS-EDGE] Dispatcher async notice:', e?.message || e));
      console.log(`[ADMS-EDGE] ✓ Flushed notification dispatcher for ${empName} (${emp.employee_code})`);
    } catch (e: any) {
      console.warn('[ADMS-EDGE] Push notification trigger notice:', e?.message || e);
    }
  } catch (err: any) {
    console.warn('[ADMS-EDGE] Manager notification notice:', err?.message || err);
  }
}

// --------------------------------------------------------------------------
// SUPABASE CLIENT PROVIDER
// --------------------------------------------------------------------------
function getSupabaseAdmin() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
  const supabaseKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  return createClient(supabaseUrl, supabaseKey);
}

// --------------------------------------------------------------------------
// REALTIME DEVELOPER INCIDENT WATCHDOG (+91 9384125278, +91 9944399088)
// --------------------------------------------------------------------------
const DEV_ALERT_RECIPIENTS = ['919384125278', '919944399088'];
const devAlertDedupMap = new Map<string, number>();

async function notifyDevelopersOfAnomaly(
  errorCode: string,
  service: string,
  location: string,
  summary: string,
  details?: string,
  remediation?: string,
  supabaseClient?: any
) {
  const dedupKey = `${errorCode}_${location}`;
  const now = Date.now();
  const lastAlert = devAlertDedupMap.get(dedupKey);
  if (lastAlert && now - lastAlert < 5 * 60 * 1000) {
    console.log(`[ADMS-DEV-ALERT] Suppressed duplicate alert (${Math.round((now - lastAlert) / 1000)}s): ${dedupKey}`);
    return;
  }
  devAlertDedupMap.set(dedupKey, now);

  // Map to standardized Sentinel error codes & severities
  let sentinelCode = errorCode;
  let severity = 'P1';
  if (errorCode === 'ERR_AIRTEL_DLT_REJECTED') {
    sentinelCode = 'NOTIF-001';
    severity = 'P1';
  } else if (errorCode === 'ERR_ADMS_UNKNOWN_DEVICE') {
    sentinelCode = 'ATT-002';
    severity = 'P1';
  } else if (errorCode === 'ERR_ADMS_GATEWAY_CRASH') {
    sentinelCode = 'EDGE-001';
    severity = 'P0';
  }

  // 1. Ingest into JOY Sentinel Telemetry Vault (deduplicates & generates Incident ID)
  let incidentNumber = 'INC-PENDING';
  let occurrenceCount = 1;
  try {
    const sb = supabaseClient || getSupabaseAdmin();
    const { data: incRes, error: rpcErr } = await sb.rpc('fn_sentinel_ingest_event', {
      p_event_code: sentinelCode,
      p_severity: severity,
      p_service_name: service,
      p_message: summary,
      p_source_location: location,
      p_diagnostic_payload: { details: details || '', raw_code: errorCode },
      p_probable_cause: details || 'Pattern correlation in progress.',
      p_recommended_action: remediation || 'Inspect Edge Function logs.',
    });

    if (!rpcErr && incRes?.incident_number) {
      incidentNumber = incRes.incident_number;
      occurrenceCount = incRes.occurrence_count || 1;
      console.log(`[ADMS-SENTINEL] Ingested event ${sentinelCode} -> ${incidentNumber} (Count: ${occurrenceCount})`);
    } else if (rpcErr) {
      console.warn('[ADMS-SENTINEL] Sentinel RPC notice:', rpcErr.message);
    }
  } catch (ingestErr: any) {
    console.warn('[ADMS-SENTINEL] Telemetry ingest notice:', ingestErr?.message || ingestErr);
  }

  const timestamp = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    dateStyle: 'medium',
    timeStyle: 'medium',
  });

  // Developer / Sentinel alerts route strictly to Telegram Ops Watchdog (@joy_ops_alert_bot)
  // so customer/HR WhatsApp (JoypeopleHR) stays isolated from backend ops alerts.
  // ── Dispatch to Telegram Ops Watchdog (@joy_ops_alert_bot) ─────────────────
  const tgToken = Deno.env.get('TELEGRAM_BOT_TOKEN') || '';
  const tgChats = (Deno.env.get('TELEGRAM_CHAT_ID') || '-5189746331,9155594412').split(',').map(s => s.trim()).filter(Boolean);

  const tgHtml = `🚨 <b>[CRITICAL DEV ALERT] JOY SENTINEL</b>
━━━━━━━━━━━━━━━━━━━━
<b>Incident</b>: <code>${incidentNumber}</code> [${severity} · ${sentinelCode}]
<b>Service</b>: ${service}
<b>Occurrences</b>: <b>${occurrenceCount}</b>
<b>Location</b>: <code>${location}</code>
<b>Time</b>: ${timestamp}

<b>Summary</b>:
${summary}
${details ? `\n<b>Diagnostic Details</b>:\n<pre>${details.slice(0, 300)}</pre>` : ''}
${remediation ? `\n<b>Action Steps</b>:\n${remediation}` : ''}

👉 <i>Investigate</i>: <code>/investigate ${incidentNumber}</code>
👉 <i>Acknowledge</i>: <code>/ack ${incidentNumber}</code>
━━━━━━━━━━━━━━━━━━━━`;

  for (const chatId of tgChats) {
    try {
      await fetch(`https://api.telegram.org/bot${tgToken}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: tgHtml,
          parse_mode: 'HTML',
        }),
      });
      console.log(`[ADMS-DEV-ALERT] Dispatched alert to Telegram chat ${chatId}`);
    } catch (tgErr: any) {
      console.warn(`[ADMS-DEV-ALERT] Telegram dispatch notice (${chatId}):`, tgErr?.message || tgErr);
    }
  }
}

// --------------------------------------------------------------------------
// UPSTASH SERVERLESS REDIS CLIENT HELPERS (Command Queue & Synchronization)
// --------------------------------------------------------------------------
const UPSTASH_URL = Deno.env.get('UPSTASH_REDIS_REST_URL') || 'https://powerful-marmot-162532.upstash.io';
const UPSTASH_TOKEN = Deno.env.get('UPSTASH_REDIS_REST_TOKEN') || 'gQAAAAAAAnrkAAIgcDI0NjFkYzJlOWE5YWQ0ODVhOWYwYWNmYzFkNWJmM2FjZQ';

async function redisGet(key: string): Promise<string | null> {
  try {
    const res = await fetch(`${UPSTASH_URL}/get/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    });
    const json = await res.json();
    return json.result || null;
  } catch (_) {
    return null;
  }
}

async function redisSet(key: string, value: string, exSeconds?: number): Promise<void> {
  try {
    const url = exSeconds
      ? `${UPSTASH_URL}/set/${encodeURIComponent(key)}/${encodeURIComponent(value)}?EX=${exSeconds}`
      : `${UPSTASH_URL}/set/${encodeURIComponent(key)}/${encodeURIComponent(value)}`;
    await fetch(url, { headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` } });
  } catch (_) {}
}

async function redisSetPost(key: string, value: string, exSeconds?: number): Promise<void> {
  try {
    const url = exSeconds
      ? `${UPSTASH_URL}/set/${encodeURIComponent(key)}?EX=${exSeconds}`
      : `${UPSTASH_URL}/set/${encodeURIComponent(key)}`;
    await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${UPSTASH_TOKEN}`,
        'Content-Type': 'text/plain',
      },
      body: value,
    });
  } catch (_) {}
}

async function redisDel(key: string): Promise<void> {
  try {
    await fetch(`${UPSTASH_URL}/del/${encodeURIComponent(key)}`, {
      headers: { Authorization: `Bearer ${UPSTASH_TOKEN}` },
    });
  } catch (_) {}
}

function resolveVerificationMode(vCode: string): string {
  const code = String(vCode || '').trim();
  if (code === '15' || code === '16' || code === '255') return 'FACE';
  return 'BIOMETRIC';
}

async function resolveTenantAdaptiveShift(
  supabase: any,
  organizationId: string,
  eventIstHour: number,
  tenantShiftCache: Map<string, any[]>
): Promise<{ shiftId: string | null; shiftCode: string; lateMins: number; earlyOtMins: number }> {
  const graceMins = 15;

  // Preserve tuned Electra EV multi-shift adaptive resolution
  if (organizationId === 'c5ab6b03-adde-47cc-a033-064f4c39b21e') {
    let adaptiveShiftId = '03af7148-163b-4263-b080-df44cd9f564d';
    let adaptiveShiftCode = 'SHIFT-1';
    let adaptiveShiftStartHour = 6.0;

    if (eventIstHour >= 4.0 && eventIstHour < 7.75) {
      adaptiveShiftId = '03af7148-163b-4263-b080-df44cd9f564d';
      adaptiveShiftCode = 'SHIFT-1';
      adaptiveShiftStartHour = 6.0;
    } else if (eventIstHour >= 7.75 && eventIstHour < 9.25) {
      adaptiveShiftId = '659ba299-eb9b-432b-ab42-e456fd630be0';
      adaptiveShiftCode = 'GEN-01';
      adaptiveShiftStartHour = 8.5;
    } else if (eventIstHour >= 9.25 && eventIstHour < 18.0) {
      adaptiveShiftId = '98c0f403-5523-4e52-b044-c55b1f112c21';
      adaptiveShiftCode = 'SHIFT-2';
      adaptiveShiftStartHour = 14.5;
    } else {
      adaptiveShiftId = 'b6775e9f-31da-4df1-a423-1af07e0965c5';
      adaptiveShiftCode = 'SHIFT-3';
      adaptiveShiftStartHour = 23.0;
    }

    let lateMins = 0;
    let earlyOtMins = 0;
    if (eventIstHour > adaptiveShiftStartHour + graceMins / 60.0) {
      lateMins = Math.round((eventIstHour - adaptiveShiftStartHour) * 60);
    } else if (eventIstHour < adaptiveShiftStartHour) {
      const earlyDiff = Math.round((adaptiveShiftStartHour - eventIstHour) * 60);
      if (earlyDiff >= 30) earlyOtMins = earlyDiff;
    }
    return { shiftId: adaptiveShiftId, shiftCode: adaptiveShiftCode, lateMins, earlyOtMins };
  }

  // BAS J INDUSTRIES (44119fef-c892-481e-b2b8-bb76623c79ea): 3-shift Smart Adaptive
  // Shift 1: 08:00 AM - 04:30 PM | Shift 2: 04:30 PM - 12:30 AM | Shift 3: 12:30 AM - 08:00 AM
  if (organizationId === '44119fef-c892-481e-b2b8-bb76623c79ea') {
    let adaptiveShiftId = '2f6c1b71-97aa-4c41-856d-4e970c94aec7';
    let adaptiveShiftCode = 'SHIFT-1';
    let adaptiveShiftStartHour = 8.0;

    if (eventIstHour >= 5.5 && eventIstHour < 13.5) {
      adaptiveShiftId = '2f6c1b71-97aa-4c41-856d-4e970c94aec7';
      adaptiveShiftCode = 'SHIFT-1';
      adaptiveShiftStartHour = 8.0;
    } else if (eventIstHour >= 13.5 && eventIstHour < 22.0) {
      adaptiveShiftId = 'd7e854a8-085d-48f6-88cf-091bfa69f859';
      adaptiveShiftCode = 'SHIFT-2';
      adaptiveShiftStartHour = 16.5;
    } else {
      adaptiveShiftId = 'dc1c816e-2a78-4acd-a2fc-1c3a77b6b5b8';
      adaptiveShiftCode = 'SHIFT-3';
      adaptiveShiftStartHour = 0.5;
    }

    let lateMins = 0;
    let earlyOtMins = 0;
    const normalizedHour = (adaptiveShiftCode === 'SHIFT-3' && eventIstHour >= 22.0)
      ? eventIstHour - 24.0
      : eventIstHour;
    if (normalizedHour > adaptiveShiftStartHour + graceMins / 60.0) {
      lateMins = Math.round((normalizedHour - adaptiveShiftStartHour) * 60);
    } else if (normalizedHour < adaptiveShiftStartHour) {
      const earlyDiff = Math.round((adaptiveShiftStartHour - normalizedHour) * 60);
      if (earlyDiff >= 30) earlyOtMins = earlyDiff;
    }
    return { shiftId: adaptiveShiftId, shiftCode: adaptiveShiftCode, lateMins, earlyOtMins };
  }

  let orgShifts = tenantShiftCache.get(organizationId);
  if (!orgShifts) {
    const { data } = await supabase
      .from('shifts')
      .select('id, code, name, start_time')
      .eq('organization_id', organizationId)
      .order('created_at', { ascending: true });
    orgShifts = Array.isArray(data) ? data : [];
    tenantShiftCache.set(organizationId, orgShifts);
  }

  if (orgShifts.length === 0) {
    return { shiftId: null, shiftCode: 'GEN-01', lateMins: 0, earlyOtMins: 0 };
  }

  let bestShift = orgShifts[0];
  let bestDiff = 999;
  for (const s of orgShifts) {
    const parts = String(s.start_time || '09:00:00').split(':');
    const sh = (parseInt(parts[0], 10) || 9) + (parseInt(parts[1], 10) || 0) / 60;
    const diff = Math.abs(eventIstHour - sh);
    if (diff < bestDiff) {
      bestDiff = diff;
      bestShift = s;
    }
  }

  const sp = String(bestShift.start_time || '09:00:00').split(':');
  const startHour = (parseInt(sp[0], 10) || 9) + (parseInt(sp[1], 10) || 0) / 60;
  let lateMins = 0;
  let earlyOtMins = 0;
  if (eventIstHour > startHour + graceMins / 60.0) {
    lateMins = Math.round((eventIstHour - startHour) * 60);
  } else if (eventIstHour < startHour) {
    const earlyDiff = Math.round((startHour - eventIstHour) * 60);
    if (earlyDiff >= 30) earlyOtMins = earlyDiff;
  }

  return {
    shiftId: bestShift.id,
    shiftCode: bestShift.code || bestShift.name || 'GEN-01',
    lateMins,
    earlyOtMins,
  };
}

serve(async (req: Request) => {
  try {
    const url = new URL(req.url);
    const pathname = url.pathname;
    let jsonBody: any = null;
    if (req.method === 'POST' && req.headers.get('content-type')?.includes('application/json')) {
      try {
        jsonBody = await req.json();
      } catch (_) {}
    }

    const sn = (url.searchParams.get('SN') || url.searchParams.get('sn') || jsonBody?.sn || jsonBody?.SN || '').trim();

    if (sn === 'JNP2263200782') {
      const headersObj: Record<string, string> = {};
      req.headers.forEach((value, key) => {
        headersObj[key] = value;
      });
      await redisSet(`adms_debug_hit:${sn}`, JSON.stringify({
        timestamp: new Date().toISOString(),
        url: req.url,
        pathname,
        method: req.method,
        host: req.headers.get('host'),
        headers: headersObj,
      }), 86400);
    }

    // Create authoritative Supabase Admin Client
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const supabaseKey = Deno.env.get('SUPABASE_SECRET_KEY') || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, supabaseKey);

    // --------------------------------------------------------------------------
    // 0. ADMIN / MANUAL SYNC TRIGGER
    // e.g. GET /functions/v1/adms-gateway?sync=1&sn=TDBD253600550
    // e.g. POST /functions/v1/adms-gateway with { action: 'sync', sn: '...', raw_cmd: '...' }
    // --------------------------------------------------------------------------
    const isSync = url.searchParams.get('sync') === '1' || 
                   url.searchParams.get('action') === 'sync' || 
                   Boolean(url.searchParams.get('cmd')) || 
                   jsonBody?.action === 'sync' || 
                   Boolean(jsonBody?.cmd);

    if (isSync) {
      const targetSn = (url.searchParams.get('sn') || jsonBody?.sn || sn || 'JNP2263200782').trim();
      const commandText = url.searchParams.get('raw_cmd') || jsonBody?.raw_cmd || `C:1001:CHECK\nC:1002:DATA QUERY ATTLOG`;

      // 1. Primary durable queue: dedicated indexed Postgres table (zero Redis quota dependency)
      let queuedInDb = false;
      let queuedId: string | null = null;
      try {
        const { data: devRow } = await supabase
          .from('biometric_devices')
          .select('organization_id')
          .eq('serial_number', targetSn)
          .maybeSingle();

        const { data: inserted, error: insErr } = await supabase
          .from('adms_command_queue')
          .insert({
            organization_id: devRow?.organization_id || null,
            device_serial: targetSn,
            command_text: commandText,
            status: 'PENDING',
          })
          .select('id')
          .single();

        if (!insErr && inserted?.id) {
          queuedInDb = true;
          queuedId = inserted.id;
        } else if (insErr) {
          console.warn('[ADMS-EDGE] adms_command_queue insert notice:', insErr.message);
        }
      } catch (qErr) {
        console.warn('[ADMS-EDGE] adms_command_queue insert exception:', qErr);
      }

      // 2. Best-effort Upstash Redis mirror (only if DB queue didn't succeed or for legacy readers)
      if (!queuedInDb) {
        await redisSet(`adms_cmd_queue:${targetSn}`, commandText, 86400);
        await redisDel(`adms_auto_lock:${targetSn}`);
      }

      console.log(`[ADMS-EDGE] 📥 Command queued for terminal ${targetSn} (db=${queuedInDb}, len=${commandText.length})`);
      return new Response(JSON.stringify({
        success: true,
        sn: targetSn,
        queue: queuedInDb ? 'adms_command_queue' : 'redis_fallback',
        queue_id: queuedId,
        message: `Sync command successfully queued for biometric terminal ${targetSn}. It will be picked up on its next poll (<= 10 seconds).`,
        command: commandText.length > 500 ? `${commandText.slice(0, 500)}... (${commandText.split('\n').length} commands)` : commandText,
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

  // --------------------------------------------------------------------------
  // 1. TERMINAL INITIAL HANDSHAKE (GET /iclock/cdata.aspx?SN=...)
  // --------------------------------------------------------------------------
  if (req.method === 'GET' && (pathname.includes('cdata') || pathname.endsWith('/cdata.aspx'))) {
    const now = new Date();
    const pad = (n: number) => String(n).padStart(2, '0');
    const nowFormatted = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
    const pushVer = url.searchParams.get('pushver') || '2.4.1';

    // Update terminal health in database
    if (sn) {
      await supabase
        .from('biometric_devices')
        .update({
          last_heartbeat_at: new Date().toISOString(),
          is_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq('serial_number', sn);

      // Track last cdata hit in Redis
      await redisSet(`adms_last_cdata:${sn}`, new Date().toISOString(), 86400);

      // Auto Store-and-Forward Reconnect Recovery:
      // When terminal powers on or reconnects after an outage, clear auto-lock
      // so the immediate next getrequest loop orders a fresh DATA QUERY ATTLOG dump!
      await redisDel(`adms_auto_lock:${sn}`);
    }

    return new Response(
      `GET OPTION FROM: ${sn || 'ZK-DEFAULT'}\n` +
      `ATTLOGStamp=0\n` +
      `OPERLOGStamp=0\n` +
      `ATTPHOTOStamp=0\n` +
      `BIODATAStamp=0\n` +
      `Stamp=0\n` +
      `OpStamp=0\n` +
      `PhotoStamp=0\n` +
      `ErrorDelay=30\n` +
      `Delay=10\n` +
      `RequestDelay=10\n` +
      `TransTimes=00:00;14:00\n` +
      `TransInterval=1\n` +
      `TransFlag=1111000000\n` +
      `TimeZone=330\n` +
      `Realtime=1\n` +
      `ServerVer=3.4.1\n` +
      `PushOptionsFlag=1\n` +
      `PushVersion=${pushVer}\n` +
      `ServerName=JOY-HR-ADMS\n` +
      `ServerTime=${nowFormatted}\n` +
      `SyncTime=1\n` +
      `RegistryCode=OK\n`,
      {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Encoding': 'identity',
          'Cache-Control': 'no-transform, no-cache, no-store',
        }
      }
    );
  }

  // --------------------------------------------------------------------------
  // 2. REAL-TIME DATA PUSH FROM TERMINAL (POST /iclock/cdata.aspx or /iclock/devicecmd.aspx)
  // --------------------------------------------------------------------------
  if (req.method === 'POST' && (pathname.includes('cdata') || pathname.includes('devicecmd'))) {
    const table = (url.searchParams.get('table') || 'ATTLOG').toUpperCase();
    const bodyText = await req.text();

    if (!sn) {
      console.warn('[ADMS-EDGE] Request missing device serial number (SN)');
      return new Response('OK: 0\n', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    // A. Multi-Tenant Device Resolution: Query ALL device registrations matching this Serial Number
    const { data: devices, error: devErr } = await supabase
      .from('biometric_devices')
      .select('id, organization_id, branch_id, device_name, is_active')
      .eq('serial_number', sn);

    if (devErr || !devices || devices.length === 0) {
      console.warn(`[ADMS-EDGE] Unregistered device tried to connect: SN ${sn}`);
      await notifyDevelopersOfAnomaly(
        'ERR_ADMS_UNKNOWN_DEVICE',
        'ADMS Biometric Hardware Ingress',
        'supabase/functions/adms-gateway/index.ts:468',
        `Biometric terminal (SN: ${sn}) pushed punches, but this Serial Number is NOT registered in database. Punches dropped!`,
        `Device Serial: ${sn}\nTable: ${table}\nPunch sample: ${bodyText.slice(0, 150)}`,
        `Register serial '${sn}' in Biometric Devices settings tab on web app.`
      );
      return new Response('OK: 0\n', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    }

    // Collect all authorized tenant organizations bound to this hardware serial number
    const authorizedOrgIds = Array.from(new Set(devices.map((d: any) => d.organization_id).filter(Boolean)));
    const deviceMapByOrg = new Map<string, any>(devices.map((d: any) => [d.organization_id, d]));
    const defaultDevice = devices[0];

    // Update heartbeat across all tenant device registrations for this hardware
    const deviceIds = devices.map((d: any) => d.id);
    await supabase
      .from('biometric_devices')
      .update({
        last_heartbeat_at: new Date().toISOString(),
        is_active: true,
        updated_at: new Date().toISOString(),
      })
      .in('id', deviceIds);

    let parsedCount = 0;

    // Extract & persist enrolled hardware users when terminal uploads OPERLOG / USERINFO
    if ((table === 'OPERLOG' || table === 'USERINFO' || table === 'USER' || table === 'BIODATA') && bodyText.trim()) {
      runBackground((async () => {
        const lines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const existingRaw = await redisGet(`adms_device_users:${sn}`);
        const userMap: Record<string, any> = {};
        if (existingRaw) {
          try {
            const parsed = JSON.parse(existingRaw);
            if (Array.isArray(parsed)) {
              for (const u of parsed) {
                if (u?.pin) userMap[String(u.pin)] = u;
              }
            }
          } catch (_) {}
        }

        let touched = false;
        for (const line of lines) {
          if (line.startsWith('USER ')) {
            const kv: Record<string, string> = {};
            for (const token of line.slice(5).split('\t')) {
              const eqIdx = token.indexOf('=');
              if (eqIdx > 0) {
                kv[token.slice(0, eqIdx).trim()] = token.slice(eqIdx + 1).trim();
              }
            }
            const pin = kv['PIN'] || kv['Pin'] || kv['pin'];
            if (pin) {
              const prev = userMap[pin] || { pin, fingerprintCount: 0, faceEnrolled: false };
              userMap[pin] = {
                ...prev,
                pin,
                name: kv['Name'] || prev.name || `User ${pin}`,
                privilege: kv['Pri'] === '14' || kv['Pri'] === '6' ? 'ADMIN' : (prev.privilege || 'USER'),
                cardNumber: kv['Card'] && kv['Card'] !== '0' ? kv['Card'] : (prev.cardNumber || null),
                groupId: kv['Grp'] || prev.groupId || '1',
                updatedAt: new Date().toISOString(),
              };
              touched = true;
            }
          } else if (line.startsWith('FP ')) {
            const m = line.match(/PIN=([^\t\s]+)/i);
            if (m?.[1]) {
              const pin = m[1].trim();
              const prev = userMap[pin] || { pin, name: `User ${pin}`, privilege: 'USER', fingerprintCount: 0, faceEnrolled: false };
              prev.fingerprintCount = Math.max(1, Number(prev.fingerprintCount || 0));
              userMap[pin] = prev;
              touched = true;
            }
          } else if (line.startsWith('FACE ') || (line.startsWith('BIODATA ') && line.toUpperCase().includes('TYPE=9'))) {
            const m = line.match(/PIN=([^\t\s]+)/i);
            if (m?.[1]) {
              const pin = m[1].trim();
              const prev = userMap[pin] || { pin, name: `User ${pin}`, privilege: 'USER', fingerprintCount: 0, faceEnrolled: false };
              prev.faceEnrolled = true;
              userMap[pin] = prev;
              touched = true;
            }
          }
        }

        if (touched) {
          const usersList = Object.values(userMap);
          await redisSetPost(`adms_device_users:${sn}`, JSON.stringify(usersList), 2592000);
          try {
            const { data: devRow } = await supabase
              .from('biometric_devices')
              .select('id, organization_id')
              .eq('serial_number', sn)
              .maybeSingle();
            if (devRow?.organization_id) {
              await supabase.from('attendance_ingestion_audit_logs').insert({
                organization_id: devRow.organization_id,
                source: 'ADMS_USERINFO',
                punch_type: 'BIOMETRIC',
                verification_mode: 'FACE',
                device_id: sn,
                event_timestamp: new Date().toISOString(),
                received_at: new Date().toISOString(),
                accepted: true,
                outcome: 'DEVICE_USERINFO',
                reason: `Synced ${usersList.length} device users from ${sn}`,
                raw_payload: { users: usersList },
              });

              // Auto-map newly enrolled device PINs to unmapped employees in the same organization
              const [{ data: orgEmps }, { data: existingMaps }] = await Promise.all([
                supabase
                  .from('employees')
                  .select('id, employee_code, display_name, first_name, last_name')
                  .eq('organization_id', devRow.organization_id),
                supabase
                  .from('biometric_employee_mappings')
                  .select('employee_id, biometric_user_id')
                  .eq('organization_id', devRow.organization_id),
              ]);

              const mappedEmpIds = new Set((existingMaps || []).map((m: any) => m.employee_id).filter(Boolean));
              const mappedPins = new Set<string>();
              for (const m of existingMaps || []) {
                const p = String(m.biometric_user_id || '').trim();
                if (!p) continue;
                mappedPins.add(p.toLowerCase());
                const digits = p.replace(/\D/g, '');
                if (digits) {
                  mappedPins.add(digits);
                  mappedPins.add(String(parseInt(digits, 10)));
                }
              }

              const newMappings: any[] = [];
              for (const du of usersList as any[]) {
                const rawPin = String(du?.pin || '').trim();
                if (!rawPin) continue;
                const pinDigits = rawPin.replace(/\D/g, '');
                const pinInt = pinDigits ? String(parseInt(pinDigits, 10)) : '';
                if (
                  mappedPins.has(rawPin.toLowerCase()) ||
                  (pinDigits && mappedPins.has(pinDigits)) ||
                  (pinInt && mappedPins.has(pinInt))
                ) {
                  continue;
                }

                const hasRealName = isRealDeviceName(du?.name, rawPin);
                const pinMatches = (orgEmps || []).filter((e: any) => {
                  if (mappedEmpIds.has(e.id)) return false;
                  const code = String(e.employee_code || '').trim();
                  if (!code) return false;
                  if (code.toLowerCase() === rawPin.toLowerCase()) return true;
                  const codeDigits = code.replace(/\D/g, '');
                  const codeInt = codeDigits ? String(parseInt(codeDigits, 10)) : '';
                  return Boolean(pinInt && codeInt && pinInt === codeInt);
                });

                let matchedEmp: any = null;
                if (pinMatches.length === 1) {
                  if (hasRealName && !namesCompatible(du.name, pinMatches[0])) {
                    console.warn(
                      `[ADMS-EDGE] Skipped auto-map for PIN #${rawPin} (${du.name}): conflicts with employee ${pinMatches[0].employee_code} (${getEmployeeDisplayName(pinMatches[0])})`
                    );
                    continue;
                  }
                  matchedEmp = pinMatches[0];
                } else if (pinMatches.length > 1 && hasRealName) {
                  const narrowed = pinMatches.filter((e: any) => namesCompatible(du.name, e));
                  if (narrowed.length === 1) {
                    matchedEmp = narrowed[0];
                  }
                } else if (pinMatches.length === 0 && hasRealName) {
                  const devNameNorm = normalizePersonName(du.name);
                  const nameMatches = (orgEmps || []).filter((e: any) => {
                    if (mappedEmpIds.has(e.id)) return false;
                    const fullNorm = normalizePersonName(getEmployeeDisplayName(e));
                    const firstLastNorm = normalizePersonName(`${e.first_name || ''} ${e.last_name || ''}`);
                    return Boolean(devNameNorm && (fullNorm === devNameNorm || firstLastNorm === devNameNorm));
                  });
                  if (nameMatches.length === 1) {
                    matchedEmp = nameMatches[0];
                  }
                }

                if (matchedEmp) {
                  mappedEmpIds.add(matchedEmp.id);
                  mappedPins.add(rawPin.toLowerCase());
                  if (pinDigits) mappedPins.add(pinDigits);
                  if (pinInt) mappedPins.add(pinInt);
                  const empName = getEmployeeDisplayName(matchedEmp);
                  newMappings.push({
                    organization_id: devRow.organization_id,
                    employee_id: matchedEmp.id,
                    device_id: devRow.id,
                    biometric_user_id: rawPin,
                    biometric_user_code: matchedEmp.employee_code,
                    device_user_name: empName,
                    face_enrolled: Boolean(du.faceEnrolled),
                    fingerprint_enrolled: Number(du.fingerprintCount || 0) > 0,
                    sync_status: 'SYNCED',
                    last_synced_at: new Date().toISOString(),
                  });
                }
              }

              if (newMappings.length > 0) {
                const { error: mapInsErr } = await supabase
                  .from('biometric_employee_mappings')
                  .insert(newMappings);
                if (mapInsErr) {
                  console.warn('[ADMS-EDGE] Auto-mapping insert notice:', mapInsErr.message);
                } else {
                  console.log(`[ADMS-EDGE] ✓ Auto-mapped ${newMappings.length} new device PIN(s) for ${sn}`);
                }
              }
            }
          } catch (uErr) {
            console.warn('[ADMS-EDGE] Postgres userinfo save notice:', uErr);
          }
          console.log(`[ADMS-EDGE] 👥 Synced ${usersList.length} enrolled device users for terminal ${sn}`);
        }
      })());
    }

    // Process Attendance Punches asynchronously via EdgeRuntime.waitUntil
    // Returning OK\n immediately (<20ms) guarantees the terminal gets instant 200 OK
    // so live employee check-in / check-out is NEVER interrupted or delayed by DB queries!
    if (table === 'ATTLOG' && bodyText.trim()) {
      runBackground((async () => {
        const lines = bodyText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
        const currentIstToday = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

        // Load all employees and explicit biometric PIN mappings across the authorized tenants sharing this terminal
        const [{ data: emps }, { data: bioMappings }] = await Promise.all([
          supabase
            .from('employees')
            .select('id, employee_code, first_name, last_name, display_name, phone, organization_id, reporting_manager_id, department_id, sms_enabled, communication_preference')
            .in('organization_id', authorizedOrgIds),
          supabase
            .from('biometric_employee_mappings')
            .select('employee_id, biometric_user_id, biometric_user_code, organization_id')
            .in('organization_id', authorizedOrgIds),
        ]);

        const candidateEmployees = emps || [];
        const empByIdMap = new Map<string, any>();
        for (const ce of candidateEmployees) {
          empByIdMap.set(ce.id, ce);
        }
        const mappingByPin = new Map<string, any>();
        const mappedEmpIdsInAttlog = new Set<string>();
        const mappedPinsInAttlog = new Set<string>();
        for (const bm of (bioMappings || [])) {
          if (bm.employee_id) mappedEmpIdsInAttlog.add(bm.employee_id);
          const rawBmPin = String(bm.biometric_user_id || '').trim();
          if (rawBmPin) {
            mappedPinsInAttlog.add(rawBmPin.toLowerCase());
            const d = rawBmPin.replace(/\D/g, '');
            if (d) {
              mappedPinsInAttlog.add(d);
              mappedPinsInAttlog.add(String(parseInt(d, 10)));
            }
          }
          const mappedEmp = empByIdMap.get(bm.employee_id);
          if (mappedEmp) {
            if (bm.biometric_user_id) mappingByPin.set(String(bm.biometric_user_id).trim().toLowerCase(), mappedEmp);
            if (bm.biometric_user_code) mappingByPin.set(String(bm.biometric_user_code).trim().toLowerCase(), mappedEmp);
          }
        }
        const autoMappedAttlogRows: any[] = [];
        const historicalPunches: any[] = [];
        const tenantShiftCache = new Map<string, any[]>();

        for (const line of lines) {
        const parts = line.split('\t');
        if (parts.length < 2) continue;

        const pin = parts[0].trim();
        const timeStr = parts[1].trim(); // YYYY-MM-DD HH:MM:SS
        const vCode = parts[2] || '15';
        const verificationMode = resolveVerificationMode(vCode);
        const sCode = parts[3] || '0';

        // Fast-skip punches older than Dec 1, 2026 so old terminal buffers flush in milliseconds
        if (timeStr < '2026-12-01') {
          parsedCount++;
          continue;
        }

        // 1. Check explicit biometric_employee_mappings first, then match unique numeric PIN against unmapped employee_code
        const numericPin = pin.replace(/\D/g, '');
        const pinInt = numericPin ? String(parseInt(numericPin, 10)) : '';
        let emp =
          mappingByPin.get(pin.toLowerCase()) ||
          mappingByPin.get(numericPin.toLowerCase()) ||
          (pinInt ? mappingByPin.get(pinInt.toLowerCase()) : undefined);

        if (!emp) {
          const pinCandidates = candidateEmployees.filter((e: any) => {
            if (mappedEmpIdsInAttlog.has(e.id)) return false;
            const code = String(e.employee_code || '').trim();
            if (!code) return false;
            if (code.toLowerCase() === pin.toLowerCase()) return true;
            const codeNum = code.replace(/\D/g, '');
            const codeInt = codeNum ? String(parseInt(codeNum, 10)) : '';
            return Boolean(pinInt && codeInt && pinInt === codeInt);
          });
          if (pinCandidates.length === 1) {
            emp = pinCandidates[0];
            if (
              !mappedPinsInAttlog.has(pin.toLowerCase()) &&
              !(numericPin && mappedPinsInAttlog.has(numericPin)) &&
              !(pinInt && mappedPinsInAttlog.has(pinInt))
            ) {
              mappedEmpIdsInAttlog.add(emp.id);
              mappedPinsInAttlog.add(pin.toLowerCase());
              if (numericPin) mappedPinsInAttlog.add(numericPin);
              if (pinInt) mappedPinsInAttlog.add(pinInt);
              mappingByPin.set(pin.toLowerCase(), emp);
              const targetDevice = (devices || []).find((d: any) => d.organization_id === emp.organization_id) || defaultDevice;
              autoMappedAttlogRows.push({
                organization_id: emp.organization_id,
                employee_id: emp.id,
                device_id: targetDevice?.id || null,
                biometric_user_id: pin,
                biometric_user_code: emp.employee_code,
                device_user_name: getEmployeeDisplayName(emp),
                face_enrolled: verificationMode === 'FACE',
                fingerprint_enrolled: verificationMode === 'FINGERPRINT',
                sync_status: 'SYNCED',
                last_synced_at: new Date().toISOString(),
              });
            }
          }
        }

        if (!emp) {
          console.log(`[ADMS-EDGE] PIN #${pin} not matched across authorized tenants: ${authorizedOrgIds.join(', ')}`);
          // Persist unmapped punch telemetry directly in Postgres (never lost even if Redis quota is exceeded)
          try {
            const primaryOrgId = defaultDevice?.organization_id || authorizedOrgIds[0];
            if (primaryOrgId) {
              await supabase.from('attendance_ingestion_audit_logs').insert({
                organization_id: primaryOrgId,
                employee_id: null,
                source: 'ADMS_PUSH',
                punch_type: 'BIOMETRIC',
                verification_mode: verificationMode,
                device_id: sn || defaultDevice?.id || 'unknown',
                event_timestamp: new Date().toISOString(),
                received_at: new Date().toISOString(),
                accepted: false,
                outcome: 'UNMAPPED_PIN',
                reason: `Unmapped biometric PIN #${pin} from terminal ${sn || 'unknown'}`,
                raw_payload: {
                  pin,
                  time: timeStr,
                  serial_number: sn,
                  verify_code: vCode,
                  status_code: sCode,
                  communication_method: 'ADMS_PUSH',
                },
              });
            }
          } catch (_) {}
          // Best-effort Redis cache
          try {
            const unmappedKey = `adms_unmapped_punches:${sn || 'unknown'}:${pin}`;
            await redisSet(unmappedKey, JSON.stringify({
              pin,
              time: timeStr,
              serial_number: sn,
              communication_method: 'ADMS_PUSH',
              received_at: new Date().toISOString()
            }), 604800);
          } catch (_) {}
          parsedCount++;
          continue;
        }

        // Dynamically bind to the employee's true tenant organization & matching device instance
        const organizationId = emp.organization_id;
        const device = deviceMapByOrg.get(organizationId) || defaultDevice;

        // Convert IST device timestamp to canonical UTC ISO
        let eventUtcIso = new Date().toISOString();
        let punchDate = new Date();
        const timeMatch = timeStr.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{1,2}):(\d{2})(?::(\d{2}))?/);
        if (timeMatch) {
          const y = parseInt(timeMatch[1], 10);
          const mo = parseInt(timeMatch[2], 10) - 1;
          const da = parseInt(timeMatch[3], 10);
          const ho = parseInt(timeMatch[4], 10);
          const mi = parseInt(timeMatch[5], 10);
          const se = timeMatch[6] ? parseInt(timeMatch[6], 10) : 0;
          const utcEpochMs = Date.UTC(y, mo, da, ho, mi, se) - 330 * 60 * 1000;
          punchDate = new Date(utcEpochMs);
          eventUtcIso = punchDate.toISOString();
        } else {
          punchDate = new Date(timeStr);
          eventUtcIso = !isNaN(punchDate.getTime()) ? punchDate.toISOString() : new Date().toISOString();
        }

        const todayDate = punchDate.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // YYYY-MM-DD

        // Sanity Check: Discard corrupt/future timestamps or dates outside current operational year
        if (punchDate.getFullYear() < 2026 || punchDate.getTime() > Date.now() + 86400000) {
          parsedCount++;
          continue;
        }

        const isHistoricalBacklog = (todayDate !== currentIstToday);

        // FAST-PATH FOR HISTORICAL BACKLOG PUNCHES:
        // Replayed backlog punches from yesterday or older are collected for bulk insertion.
        // This avoids 500+ sequential roundtrips that trigger LiteSpeed/PHP gateway timeouts.
        if (isHistoricalBacklog) {
          historicalPunches.push({
            employee_id: emp.id,
            organization_id: organizationId,
            device_id: device.id,
            punch_time: eventUtcIso,
            punch_type: 'CHECK_IN',
            punch_source: 'BIOMETRIC',
            verification_mode: 'FACE',
            attendance_date: todayDate,
          });
          parsedCount++;
          continue;
        }

        const timeFormatted = punchDate.toLocaleTimeString('en-US', {
          timeZone: 'Asia/Kolkata',
          hour: '2-digit',
          minute: '2-digit',
          hour12: true,
        });
        const day = punchDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', day: '2-digit' });
        const month = punchDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', month: '2-digit' });
        const year = punchDate.toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata', year: 'numeric' });
        const dateFormatted = `${day}-${month}-${year}`;
        const empName = (emp.first_name || emp.display_name?.split(' ')[0] || 'Employee').trim();

        // Fetch today's daily record for this employee
        const { data: dailyRows } = await supabase
          .from('attendance_daily')
          .select('id, first_check_in, last_check_out')
          .eq('employee_id', emp.id)
          .eq('attendance_date', todayDate)
          .limit(1);

        const existingDaily = dailyRows && dailyRows.length > 0 ? dailyRows[0] : null;
        const hasFirstCheckIn = Boolean(existingDaily && existingDaily.first_check_in);
        const existingInMs = hasFirstCheckIn ? new Date(existingDaily.first_check_in).getTime() : 0;
        const currentPunchMs = punchDate.getTime();
        const diffHours = hasFirstCheckIn ? (currentPunchMs - existingInMs) / (1000 * 60 * 60) : 0;
        const eventIstHour = (punchDate.getUTCHours() + 5.5 + punchDate.getUTCMinutes() / 60) % 24;

        const checkInKey = `${emp.id}_${todayDate}_CHECK_IN`;
        const checkOutKey = `${emp.id}_${todayDate}_CHECK_OUT`;

        // =====================================================================
        // RULE 0: NIGHT SHIFT & MIDNIGHT EXTENDED CHECKOUT RECONCILER (00:00 to 11:00 IST)
        // Shift 2 (14:30 to 23:00) with overtime up to 04:30 AM next day
        // Shift 3 (23:00 to 06:00) with checkout up to 08:30 AM next day
        // If employee punches in early morning and yesterday has an unclosed check-in,
        // this is the completed CHECK-OUT of yesterday's shift, NOT a new check-in!
        // =====================================================================
        if (eventIstHour < 11.0) {
          const yDateObj = new Date(punchDate.getTime() - 24 * 60 * 60 * 1000);
          const yesterdayDate = yDateObj.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

          // If a checkout for yesterday was already recorded near this timestamp, this punch is already handled!
          const { data: existingYesterdayOut } = await supabase
            .from('attendance_punches')
            .select('id')
            .eq('employee_id', emp.id)
            .eq('attendance_date', yesterdayDate)
            .eq('punch_type', 'CHECK_OUT')
            .gte('punch_time', new Date(punchDate.getTime() - 300000).toISOString())
            .lte('punch_time', new Date(punchDate.getTime() + 300000).toISOString())
            .limit(1);

          if (existingYesterdayOut && existingYesterdayOut.length > 0) {
            console.log(`[ADMS-EDGE] 🌙 Shift checkout already recorded for ${emp.first_name} on ${yesterdayDate}. Suppressing duplicate today check-in.`);
            parsedCount++;
            continue;
          }

          const { data: yDailyRows } = await supabase
            .from('attendance_daily')
            .select('id, first_check_in, last_check_out')
            .eq('employee_id', emp.id)
            .eq('attendance_date', yesterdayDate)
            .limit(1);

          const yDaily = yDailyRows && yDailyRows.length > 0 ? yDailyRows[0] : null;
          if (yDaily && yDaily.first_check_in && !yDaily.last_check_out) {
            const yInMs = new Date(yDaily.first_check_in).getTime();
            const yInIstHour = (new Date(yDaily.first_check_in).getUTCHours() + 5.5 + new Date(yDaily.first_check_in).getUTCMinutes() / 60) % 24;
            const yTotalMins = Math.max(0, Math.floor((currentPunchMs - yInMs) / 60000));

            // Genuine Shift 2 Overtime Checkout: Checked in afternoon (12:00-18:00 IST), punched out 00:00-05:00 IST next morning
            const isShift2Overtime = yInIstHour >= 12.0 && yInIstHour < 18.0 && eventIstHour <= 5.0 && yTotalMins >= 300 && yTotalMins <= 960;

            // Genuine Shift 3 Night Checkout: Checked in night/early morning (>= 18:00 or < 05:00), punched out morning <= 11:00 IST
            // Supports extended 12h+ manufacturing night shifts (e.g., 8:30 PM -> 9:31 AM checkout next day)
            const isShift3Night = (yInIstHour >= 18.0 || yInIstHour < 5.0) && eventIstHour <= 11.0 && yTotalMins >= 180 && yTotalMins <= 960;

            if (isShift2Overtime || isShift3Night) {
              const yOvertimeMins = Math.max(0, yTotalMins - 480);
              const yHours = Math.floor(yTotalMins / 60);
              const yMins = yTotalMins % 60;
              const yCheckOutKey = `${emp.id}_${yesterdayDate}_CHECK_OUT`;

              await supabase
                .from('attendance_daily')
                .update({
                  last_check_out: eventUtcIso,
                  total_work_minutes: yTotalMins,
                  overtime_minutes: yOvertimeMins,
                  status: 'PRESENT',
                  payable_status: 1.0,
                  current_work_state: 'CHECKED_OUT',
                })
                .eq('id', yDaily.id);

              // Idempotently record CHECK_OUT punch for yesterday
              const { data: yPunchCheck } = await supabase
                .from('attendance_punches')
                .select('id')
                .eq('employee_id', emp.id)
                .eq('punch_time', eventUtcIso)
                .limit(1);

              if (!yPunchCheck || yPunchCheck.length === 0) {
                await supabase.from('attendance_punches').insert({
                  employee_id: emp.id,
                  organization_id: organizationId,
                  device_id: device.id,
                  punch_time: eventUtcIso,
                  punch_type: 'CHECK_OUT',
                  punch_source: 'BIOMETRIC',
                  verification_mode: 'FACE',
                  attendance_date: yesterdayDate,
                });
              }

              // Dispatch Airtel DLT Checkout SMS for shift completion
              if (emp.phone && !smsSentTodayCache.has(yCheckOutKey) && yTotalMins >= 180) {
                const totalDurationFormatted = `${yHours} hrs ${yMins} mins`;
                const msg = `Dear ${empName}, your check-out has been recorded at ${timeFormatted} today. Your total logged time is ${totalDurationFormatted}. Status: Present. - Joy PeopleHR.`;
                console.log(`[ADMS-EDGE] 🌙 Dispatching Airtel checkout SMS for shift completion to ${empName} (${emp.phone})`);
                await dispatchAndLogAirtelSms(supabase, emp, organizationId, msg, DLT_CHECKOUT_TEMPLATE_ID, 'SMS_CHECK_OUT');
                smsSentTodayCache.add(yCheckOutKey);
              }

              // Dispatch instant push & in-app alert to reporting manager
              await notifyReportingManager(supabase, emp, 'CHECK_OUT', timeFormatted, organizationId);
          await triggerSilentShiftTrackingPush(supabase, emp, 'CHECK_OUT', organizationId);

              console.log(`[ADMS-EDGE] 🌙 Shift checkout reconciled for ${emp.first_name} on shift ${yesterdayDate} at ${timeFormatted} (${yHours}h ${yMins}m worked, ${Math.floor(yOvertimeMins / 60)}h ${yOvertimeMins % 60}m OT).`);
              parsedCount++;
              continue;
            }
          }
        }

        // Check if this punch already exists anywhere in attendance_punches to prevent any duplicate creation
        const { data: generalPunchCheck } = await supabase
          .from('attendance_punches')
          .select('id')
          .eq('employee_id', emp.id)
          .eq('punch_time', eventUtcIso)
          .limit(1);

        if (generalPunchCheck && generalPunchCheck.length > 0) {
          console.log(`[ADMS-EDGE] 🛡️ Punch at ${eventUtcIso} already exists for ${emp.first_name}. Skipping duplicate insert.`);
          parsedCount++;
          continue;
        }

        // =====================================================================
        // RULE 1: MORNING ARRIVAL WINDOW (< 13:00 IST or < 3.5 hours worked)
        // Morning punches are strictly Check-Ins. Never Check-Outs.
        // =====================================================================
        if (eventIstHour < 13.0 || diffHours < 3.5) {
          if (hasFirstCheckIn) {
            // Case 1A: Punch is EARLIER than existing check-in (reconcile earlier biometric punch)
            if (currentPunchMs < existingInMs) {
              await supabase
                .from('attendance_daily')
                .update({ first_check_in: eventUtcIso })
                .eq('id', existingDaily.id);

              if (!isHistoricalBacklog && emp.phone && !smsSentTodayCache.has(checkInKey)) {
                const msg = `Dear ${empName}, your check-in has been recorded at ${timeFormatted} on ${dateFormatted}. Have a productive day! - Joy PeopleHR`;
                await dispatchAndLogAirtelSms(supabase, emp, organizationId, msg, DLT_CHECKIN_TEMPLATE_ID, 'SMS_CHECK_IN');
                smsSentTodayCache.add(checkInKey);
              }
            } else {
              // Case 1B: Morning duplicate scan -> Completely ignore!
              console.log(`[ADMS-EDGE] 🛡️ Ignored morning duplicate scan for ${emp.first_name} (PIN #${pin}) at ${timeFormatted}. Original check-in remains at ${existingDaily.first_check_in}.`);
            }
          } else {
            // Case 1C: First arrival of the day — resolve tenant-scoped shift cleanly
            const {
              shiftId: adaptiveShiftId,
              shiftCode: adaptiveShiftCode,
              lateMins: adaptiveLateMins,
              earlyOtMins: adaptiveEarlyOtMins,
            } = await resolveTenantAdaptiveShift(supabase, organizationId, eventIstHour, tenantShiftCache);

            await supabase.from('attendance_punches').insert({
              employee_id: emp.id,
              organization_id: organizationId,
              device_id: device.id,
              punch_time: eventUtcIso,
              punch_type: 'CHECK_IN',
              punch_source: 'BIOMETRIC',
              verification_mode: verificationMode,
              attendance_date: todayDate,
            });

            await supabase.from('attendance_daily').upsert({
              employee_id: emp.id,
              organization_id: organizationId,
              attendance_date: todayDate,
              shift_id: adaptiveShiftId,
              first_check_in: eventUtcIso,
              last_check_out: null,
              status: adaptiveLateMins > 0 ? 'LATE' : 'PRESENT',
              payable_status: 1.0,
              late_entry_minutes: adaptiveLateMins,
              overtime_minutes: adaptiveEarlyOtMins,
              current_work_state: 'WORKING',
            }, { onConflict: 'employee_id,attendance_date' });

            console.log(`[ADMS-EDGE] 🟢 Check-in accepted for ${emp.first_name} at ${timeFormatted} -> Adapted to ${adaptiveShiftCode} (Late: ${adaptiveLateMins}m, Early OT: ${adaptiveEarlyOtMins}m).`);

            if (!isHistoricalBacklog && emp.phone && !smsSentTodayCache.has(checkInKey)) {
              const msg = `Dear ${empName}, your check-in has been recorded at ${timeFormatted} on ${dateFormatted}. Have a productive day! - Joy PeopleHR`;
              await dispatchAndLogAirtelSms(supabase, emp, organizationId, msg, DLT_CHECKIN_TEMPLATE_ID, 'SMS_CHECK_IN');
              smsSentTodayCache.add(checkInKey);
            }

            // Dispatch instant push & in-app alert to reporting manager
            await notifyReportingManager(supabase, emp, 'CHECK_IN', timeFormatted, organizationId);
          await triggerSilentShiftTrackingPush(supabase, emp, 'CHECK_IN', organizationId);
          }
          parsedCount++;
          continue;
        }

        // =====================================================================
        // RULE 2: LATE AFTERNOON FIRST ARRIVAL (Shift started after 13:00 IST)
        // =====================================================================
        if (!hasFirstCheckIn) {
          const {
            shiftId: adaptiveShiftId,
            shiftCode: adaptiveShiftCode,
            lateMins: adaptiveLateMins,
            earlyOtMins: adaptiveEarlyOtMins,
          } = await resolveTenantAdaptiveShift(supabase, organizationId, eventIstHour, tenantShiftCache);

          await supabase.from('attendance_punches').insert({
            employee_id: emp.id,
            organization_id: organizationId,
            device_id: device.id,
            punch_time: eventUtcIso,
            punch_type: 'CHECK_IN',
            punch_source: 'BIOMETRIC',
            verification_mode: verificationMode,
            attendance_date: todayDate,
          });

          await supabase.from('attendance_daily').upsert({
            employee_id: emp.id,
            organization_id: organizationId,
            attendance_date: todayDate,
            shift_id: adaptiveShiftId,
            first_check_in: eventUtcIso,
            last_check_out: null,
            status: adaptiveLateMins > 0 ? 'LATE' : 'PRESENT',
            payable_status: 1.0,
            late_entry_minutes: adaptiveLateMins,
            overtime_minutes: adaptiveEarlyOtMins,
            current_work_state: 'WORKING',
          }, { onConflict: 'employee_id,attendance_date' });

          console.log(`[ADMS-EDGE] 🟢 Afternoon check-in accepted for ${emp.first_name} at ${timeFormatted} -> Adapted to ${adaptiveShiftCode} (Late: ${adaptiveLateMins}m).`);

          if (!isHistoricalBacklog && emp.phone && !smsSentTodayCache.has(checkInKey)) {
            const msg = `Dear ${empName}, your check-in has been recorded at ${timeFormatted} on ${dateFormatted}. Have a productive day! - Joy PeopleHR`;
            await dispatchAndLogAirtelSms(supabase, emp, organizationId, msg, DLT_CHECKIN_TEMPLATE_ID, 'SMS_CHECK_IN');
            smsSentTodayCache.add(checkInKey);
          }

          // Dispatch instant push & in-app alert to reporting manager
          await notifyReportingManager(supabase, emp, 'CHECK_IN', timeFormatted, organizationId);
          await triggerSilentShiftTrackingPush(supabase, emp, 'CHECK_IN', organizationId);
          parsedCount++;
          continue;
        }

        // =====================================================================
        // RULE 3: MID-DAY ROAMING SCAN SUPPRESSION (13:00 to 16:30 IST & < 6h)
        // Employees walking past terminal for lunch, water, meetings, etc.
        // MUST NEVER trigger premature Check-Out or send SMS!
        // =====================================================================
        if (eventIstHour < 16.5 && diffHours < 6.0) {
          console.log(`[ADMS-EDGE] 🚶 Mid-day roaming scan suppressed for ${emp.first_name} (PIN #${pin}) at ${timeFormatted} (${diffHours.toFixed(1)}h on shift). Premature check-out and SMS blocked.`);
          parsedCount++;
          continue;
        }

        // =====================================================================
        // RULE 4: EVENING DEPARTURE WINDOW (>= 16:30 IST OR >= 6.0 hours worked)
        // =====================================================================
        const inMs = new Date(existingDaily.first_check_in).getTime();
        const outMs = currentPunchMs;
        const totalMins = Math.max(0, Math.floor((outMs - inMs) / 60000));
        const hours = Math.floor(totalMins / 60);
        const mins = totalMins % 60;
        const overtimeMins = Math.max(0, totalMins - 480);
        const alreadyHadCheckout = Boolean(existingDaily && existingDaily.last_check_out);

        // Check against existing checkout time to avoid reverting to an earlier punch
        if (alreadyHadCheckout) {
          const prevOutMs = new Date(existingDaily.last_check_out).getTime();
          if (outMs <= prevOutMs) {
            // Machine has an earlier punch than current checkout (e.g. employee scanned face at 6:45 PM but did GPS out at 6:50 PM)
            // Log raw punch idempotently, but preserve the latest checkout
            const { data: existingPunch } = await supabase
              .from('attendance_punches')
              .select('id')
              .eq('employee_id', emp.id)
              .eq('punch_time', eventUtcIso)
              .limit(1);

            if (!existingPunch || existingPunch.length === 0) {
              await supabase.from('attendance_punches').insert({
                employee_id: emp.id,
                organization_id: organizationId,
                device_id: device.id,
                punch_time: eventUtcIso,
                punch_type: 'CHECK_OUT',
                punch_source: 'BIOMETRIC',
                verification_mode: 'FACE',
                attendance_date: todayDate,
              });
            }
            parsedCount++;
            continue;
          }

          // 30-minute departure debounce: multiple face scans on exit update time silently
          const outDiffMins = (outMs - prevOutMs) / 60000;
          if (outDiffMins < 30 && smsSentTodayCache.has(checkOutKey)) {
            await supabase
              .from('attendance_daily')
              .update({
                last_check_out: eventUtcIso,
                total_work_minutes: totalMins,
                overtime_minutes: overtimeMins,
                current_work_state: 'CHECKED_OUT',
              })
              .eq('id', existingDaily.id);

            parsedCount++;
            continue;
          }
        }

        // Idempotently insert punch into attendance_punches
        const { data: existingPunch } = await supabase
          .from('attendance_punches')
          .select('id')
          .eq('employee_id', emp.id)
          .eq('punch_time', eventUtcIso)
          .limit(1);

        if (!existingPunch || existingPunch.length === 0) {
          const { error: punchInsErr } = await supabase.from('attendance_punches').insert({
            employee_id: emp.id,
            organization_id: organizationId,
            device_id: device.id,
            punch_time: eventUtcIso,
            punch_type: 'CHECK_OUT',
            punch_source: 'BIOMETRIC',
            verification_mode: 'FACE',
            attendance_date: todayDate,
          });
          if (punchInsErr) {
            console.warn('[ADMS-EDGE] attendance_punches insert warning:', punchInsErr.message);
          }
        }

        // Authoritative update to attendance_daily
        await supabase.from('attendance_daily').upsert({
          employee_id: emp.id,
          organization_id: organizationId,
          attendance_date: todayDate,
          first_check_in: existingDaily.first_check_in,
          last_check_out: eventUtcIso,
          total_work_minutes: totalMins,
          overtime_minutes: overtimeMins,
          status: 'PRESENT',
          payable_status: 1.0,
          current_work_state: 'CHECKED_OUT',
        }, { onConflict: 'employee_id,attendance_date' });

        // Dispatch Airtel DLT Checkout SMS
        if (!isHistoricalBacklog && emp.phone && !alreadyHadCheckout && !smsSentTodayCache.has(checkOutKey) && totalMins >= 180) {
          const totalDurationFormatted = `${hours} hrs ${mins} mins`;
          const msg = `Dear ${empName}, your check-out has been recorded at ${timeFormatted} today. Your total logged time is ${totalDurationFormatted}. Status: Present. - Joy PeopleHR.`;
          console.log(`[ADMS-EDGE] 📤 Dispatching Airtel checkout SMS to ${empName} (${emp.phone})`);
          const smsRes = await dispatchAndLogAirtelSms(supabase, emp, organizationId, msg, DLT_CHECKOUT_TEMPLATE_ID, 'SMS_CHECK_OUT');
          console.log(`[ADMS-EDGE] Airtel SMS API response:`, smsRes);
          smsSentTodayCache.add(checkOutKey);
        }

        // Dispatch instant push & in-app alert to reporting manager
        if (!alreadyHadCheckout) {
          await notifyReportingManager(supabase, emp, 'CHECK_OUT', timeFormatted, organizationId);
          await triggerSilentShiftTrackingPush(supabase, emp, 'CHECK_OUT', organizationId);
        }

        parsedCount++;
      }

      if (historicalPunches.length > 0) {
        try {
          await supabase.from('attendance_punches').insert(historicalPunches);
          console.log(`[ADMS-EDGE] 📦 Ingested ${historicalPunches.length} historical backlog punches.`);
        } catch (hErr: any) {
          console.warn('[ADMS-EDGE] Historical backlog insert notice:', hErr?.message || hErr);
        }
      }

      if (autoMappedAttlogRows.length > 0) {
        try {
          await supabase.from('biometric_employee_mappings').insert(autoMappedAttlogRows);
          console.log(`[ADMS-EDGE] ✓ Auto-mapped ${autoMappedAttlogRows.length} PIN(s) from ATTLOG for ${sn}`);
        } catch (mErr: any) {
          console.warn('[ADMS-EDGE] ATTLOG auto-map insert notice:', mErr?.message || mErr);
        }
      }
      })());
    }

    // In ZKTeco Push SDK protocol:
    // Acknowledge plain OK\n so the embedded device clears its upload buffer and advances to getrequest
    return new Response('OK\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Encoding': 'identity',
        'Cache-Control': 'no-transform, no-cache, no-store',
      },
    });
  }

  // --------------------------------------------------------------------------
  // 3. COMMAND POLLING LOOP (GET /iclock/getrequest.aspx)
  // --------------------------------------------------------------------------
  if (pathname.includes('getrequest') || pathname.endsWith('/getrequest.aspx')) {
    if (sn) {
      await supabase
        .from('biometric_devices')
        .update({
          last_heartbeat_at: new Date().toISOString(),
          is_active: true,
          updated_at: new Date().toISOString(),
        })
        .eq('serial_number', sn);

      await redisSet(`adms_last_getrequest:${sn}`, new Date().toISOString(), 86400);
    }

    // A. Check dedicated indexed adms_command_queue table FIRST (O(log N), zero Redis dependency)
    const queueKey = `adms_cmd_queue:${sn}`;
    let queuedCmd: string | null = null;
    let dbCmdRowId: string | null = null;
    let dbCmdAttempts = 0;

    if (sn) {
      try {
        const { data: qRow } = await supabase
          .from('adms_command_queue')
          .select('id, command_text, attempts')
          .eq('device_serial', sn)
          .eq('status', 'PENDING')
          .order('created_at', { ascending: true })
          .limit(1)
          .maybeSingle();
        if (qRow?.command_text) {
          queuedCmd = String(qRow.command_text);
          dbCmdRowId = qRow.id;
          dbCmdAttempts = Number(qRow.attempts || 0);
        }
      } catch (_) {}
    }

    // Secondary legacy fallback: Upstash Redis (only if dedicated table is empty/not migrated yet)
    if (!queuedCmd && sn) {
      queuedCmd = await redisGet(queueKey);
    }

    if (queuedCmd) {
      const allLines = queuedCmd.split('\n').filter((l: string) => l.trim().length > 0);
      // Chunk max 12 commands per poll so eSSL embedded buffer never overflows (< 1000 bytes)
      const batchSize = 12;
      const currentBatch = allLines.slice(0, batchSize).join('\n');
      const remaining = allLines.slice(batchSize).join('\n');

      if (dbCmdRowId) {
        if (remaining.length > 0) {
          await supabase
            .from('adms_command_queue')
            .update({ command_text: remaining, attempts: dbCmdAttempts + 1 })
            .eq('id', dbCmdRowId);
        } else {
          await supabase
            .from('adms_command_queue')
            .update({
              status: 'DISPATCHED',
              attempts: dbCmdAttempts + 1,
              dispatched_at: new Date().toISOString(),
            })
            .eq('id', dbCmdRowId);
        }
      } else {
        if (remaining.length > 0) {
          await redisSet(queueKey, remaining, 604800);
        } else {
          await redisDel(queueKey);
        }
      }

      if (sn) {
        await redisSet(`adms_last_dispatched:${sn}`, JSON.stringify({
          timestamp: new Date().toISOString(),
          commands: currentBatch,
          remaining_count: Math.max(0, allLines.length - batchSize)
        }), 86400);
      }
      console.log(`[ADMS-EDGE] 🚀 Dispatching chunk (${Math.min(allLines.length, batchSize)}/${allLines.length}) to terminal ${sn}:\n${currentBatch}`);
      return new Response(`${currentBatch}\n`, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Content-Encoding': 'identity',
          'Cache-Control': 'no-transform, no-cache, no-store',
        },
      });
    }

    // B. Check automatic periodic log sync lock (every 30 mins, with in-memory fallback when Redis is over quota)
    const lockKey = `adms_auto_lock:${sn}`;
    const lock = sn ? await redisGet(lockKey) : '1';
    const memLockTs = sn ? (globalThis as any).__admsAutoLock?.[sn] || 0 : Date.now();
    const memLocked = Date.now() - memLockTs < 1800 * 1000;
    if (!lock && !memLocked) {
      (globalThis as any).__admsAutoLock = (globalThis as any).__admsAutoLock || {};
      if (sn) (globalThis as any).__admsAutoLock[sn] = Date.now();
      await redisSet(lockKey, '1', 1800); // 30-min cooldown
      const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const autoCmd = `C:1001:CHECK\nC:1002:DATA QUERY ATTLOG StartTime=${todayIst} 00:00:00`;
      console.log(`[ADMS-EDGE] 🔄 Periodic automatic punch sync triggered for terminal ${sn} (since ${todayIst})`);
      return new Response(`${autoCmd}\n`, {
        status: 200,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    // When no command pending, reply with standard OK\n
    return new Response('OK\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Encoding': 'identity',
        'Cache-Control': 'no-transform, no-cache, no-store',
      },
    });
  }

  // --------------------------------------------------------------------------
  // 4. REGISTRY & PING (GET /iclock/registry.aspx / /iclock/ping.aspx)
  // --------------------------------------------------------------------------
  if (pathname.includes('registry') || pathname.includes('ping')) {
    return new Response('RegistryCode=OK\n', {
      status: 200,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }

  // --------------------------------------------------------------------------
  // 5. DEVICE COMMAND ACKNOWLEDGEMENT (POST /iclock/devicecmd.aspx)
  // --------------------------------------------------------------------------
  if (pathname.includes('devicecmd') || pathname.endsWith('/devicecmd.aspx')) {
    const ackBody = await req.text();
    console.log(`[ADMS-EDGE] 📋 Device ${sn} command ack received:\n${ackBody}`);
    if (sn) {
      await redisSet(`adms_last_devicecmd:${sn}`, JSON.stringify({
        timestamp: new Date().toISOString(),
        ack: ackBody
      }), 86400);
    }

    return new Response('OK\n', {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Encoding': 'identity',
        'Cache-Control': 'no-transform, no-cache, no-store',
      },
    });
  }

  return new Response('OK\n', {
    status: 200,
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
  } catch (err: any) {
    console.error('[ADMS-EDGE] Unhandled Gateway Exception:', err);
    await notifyDevelopersOfAnomaly(
      'ERR_ADMS_GATEWAY_CRASH',
      'ADMS Gateway Edge Engine',
      'supabase/functions/adms-gateway/index.ts',
      `Unhandled runtime exception in ADMS biometric gateway: ${err?.message || err}`,
      err?.stack || String(err),
      'Inspect Supabase function logs on dashboard.'
    );
    return new Response(`ERROR: ${err?.message || 'Server error'}\n`, {
      status: 500,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
});
