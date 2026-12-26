import { serve } from "https://deno.land/std@0.208.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.0";

interface FirebaseServiceAccount {
  project_id: string;
  client_email: string;
  private_key: string;
}

interface FCMTarget {
  token?: string;
  topic?: string;
  notification?: { title: string; body: string };
  data?: Record<string, string>;
  android?: {
    notification?: {
      channel_id: string;
      sound?: string;
      default_vibrate_timings?: boolean;
      notification_priority?: string;
      icon?: string;
      color?: string;
    };
    priority?: "HIGH" | "NORMAL";
  };
  apns?: {
    payload: {
      aps: {
        alert: { title: string; body: string };
        sound: string;
        badge: number;
      };
    };
  };
}

let accessToken: string | null = null;
let tokenExpiry = 0;

function toBase64Url(input: string | Uint8Array): string {
  const b64 =
    typeof input === "string"
      ? btoa(input)
      : btoa(String.fromCharCode(...input));
  return b64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getFirebaseAccessToken(): Promise<string> {
  if (accessToken && Date.now() < tokenExpiry) return accessToken;

  const saJson = Deno.env.get("FIREBASE_SERVICE_ACCOUNT");
  if (!saJson) throw new Error("FIREBASE_SERVICE_ACCOUNT secret not set");

  const sa: FirebaseServiceAccount = JSON.parse(saJson);
  const now = Math.floor(Date.now() / 1000);
  const expiry = now + 3600;

  // Proper RFC 7515 Base64URL encoding prevents intermittent Google OAuth invalid_grant errors
  const header = toBase64Url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claimSet = toBase64Url(
    JSON.stringify({
      iss: sa.client_email,
      scope: "https://www.googleapis.com/auth/firebase.messaging",
      aud: "https://oauth2.googleapis.com/token",
      exp: expiry,
      iat: now,
    })
  );

  const dataToSign = `${header}.${claimSet}`;

  const pemKey = sa.private_key.replace(/\\n/g, "\n");
  const keyData = pemKey
    .replace("-----BEGIN PRIVATE KEY-----", "")
    .replace("-----END PRIVATE KEY-----", "")
    .replace(/\s/g, "");

  const binaryDer = Uint8Array.from(atob(keyData), (c) => c.charCodeAt(0));

  const cryptoKey = await crypto.subtle.importKey(
    "pkcs8",
    binaryDer,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["sign"]
  );

  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    cryptoKey,
    new TextEncoder().encode(dataToSign)
  );

  const jwt = `${dataToSign}.${toBase64Url(new Uint8Array(signature))}`;

  const resp = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=${jwt}`,
  });

  const tokenData = await resp.json();
  if (!tokenData.access_token) {
    throw new Error(`Failed to get Firebase access token: ${JSON.stringify(tokenData)}`);
  }

  accessToken = tokenData.access_token;
  tokenExpiry = Date.now() + (tokenData.expires_in - 60) * 1000;
  return accessToken!;
}

async function sendFCMMessage(target: FCMTarget): Promise<{ success: boolean; messageId?: string; error?: string }> {
  try {
    const token = await getFirebaseAccessToken();
    const sa: FirebaseServiceAccount = JSON.parse(Deno.env.get("FIREBASE_SERVICE_ACCOUNT")!);
    const projectId = sa.project_id;

    const resp = await fetch(
      `https://fcm.googleapis.com/v1/projects/${projectId}/messages:send`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ message: target }),
      }
    );

    const result = await resp.json();
    if (resp.ok) {
      return { success: true, messageId: result.name };
    }
    return { success: false, error: result.error?.message || JSON.stringify(result) };
  } catch (e) {
    return { success: false, error: String(e) };
  }
}

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", {
      headers: corsHeaders,
    });
  }

  try {
    const body = await req.json();
    const {
      token,
      employee_id,
      auth_user_id,
      topic,
      title: inputTitle,
      body: inputMessageBody,
      route,
      data: extraData,
      silent: inputSilent,
    } = body;

    const isSilent = Boolean(
      inputSilent === true ||
      extraData?.silent === true ||
      extraData?.silent === "true" ||
      extraData?.action === "FETCH_LOCATION"
    );

    const title = inputTitle || (isSilent ? "JOY PeopleHR Background Wakeup" : "");
    const messageBody = inputMessageBody ?? (isSilent ? "" : "");

    if (!isSilent && (!title || !messageBody)) {
      return new Response(
        JSON.stringify({ error: "title and body are required for non-silent notifications" }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const supabaseServiceKey = Deno.env.get("SUPABASE_SECRET_KEY") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const supabase = createClient(supabaseUrl, supabaseServiceKey);

    // Developer Test Isolation Gate
    const isTestNotification = Boolean(
      body?.is_test === true ||
      extraData?.is_test === true ||
      extraData?.is_test === "true" ||
      extraData?.source === "DEV_TEST" ||
      title?.toLowerCase().includes("[test]") ||
      title?.toLowerCase().includes("test notification") ||
      messageBody?.toLowerCase().includes("test notification")
    );

    if (isTestNotification) {
      // Test notifications are STRICTLY sandboxed: require direct token or test user ID.
      // NEVER allow broadcast to 'all_employees', 'all', or organization topics!
      if (topic === "all_employees" || topic === "all" || (topic && topic.startsWith("org_"))) {
        console.warn(`[send-push] BLOCKED developer test notification from broadcasting to public topic: ${topic}`);
        return new Response(
          JSON.stringify({ success: false, message: "Developer test notifications are blocked from broadcasting to company topics." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    const dedupSource = extraData?.idempotencyKey ||
      extraData?.idempotency_key ||
      extraData?.punchId ||
      extraData?.punch_id ||
      extraData?.event_id ||
      extraData?.delivery_id ||
      `${route || 'alert'}_${title}_${messageBody}`.replace(/[^a-zA-Z0-9_]/g, '_').substring(0, 60);

    const notificationTag = `joy_${dedupSource}`;

    const targetOrgId = body?.organization_id || extraData?.organization_id || null;
    const stringData: Record<string, string> = {
      title: String(title),
      body: String(messageBody),
      message: String(messageBody),
      route: String(route || "home"),
      ...(targetOrgId ? { organization_id: String(targetOrgId) } : {}),
      dedup_key: notificationTag,
      timestamp: String(Date.now()),
      ...(extraData ? Object.fromEntries(
        Object.entries(extraData).map(([k, v]) => [k, String(v)])
      ) : {}),
    };

    const androidConfig = {
      priority: "HIGH" as const,
      notification: {
        channel_id: "joy_peoplehr_high_importance",
        sound: "default",
        default_vibrate_timings: true,
        notification_priority: "PRIORITY_MAX",
        icon: "ic_stat_notify",
        color: "#1A56DB",
        visibility: "PUBLIC",
        tag: notificationTag,
      },
    };

    const apnsConfig = {
      payload: {
        aps: {
          alert: { title, body: messageBody },
          sound: "default",
          badge: 1,
        },
      },
    };

    const results: any[] = [];

    // If explicit topic specified or broadcast
    if (topic) {
      const topicResult = await sendFCMMessage({
        topic: topic.replace(/^\/topics\//, ""),
        notification: { title, body: messageBody },
        data: stringData,
        android: androidConfig,
        apns: apnsConfig,
      });
      results.push({ target: `topic:${topic}`, ...topicResult });
    }

    // Lookup device tokens only if no topic was broadcast, or if direct user/employee targeted
    const tokens: string[] = [];

    // If direct FCM device token is provided, prioritize it
    if (token && typeof token === "string" && token.length > 10) {
      tokens.push(token);
    }

    if (employee_id) {
      let q1 = supabase
        .from("employee_device_tokens")
        .select("fcm_token, updated_at")
        .eq("employee_id", employee_id)
        .eq("token_status", "ACTIVE");
      if (targetOrgId) q1 = q1.eq("organization_id", targetOrgId);
      const { data: dt } = await q1.order("updated_at", { ascending: false });
      if (dt && dt.length > 0) {
        tokens.push(dt[0].fcm_token);
      }
    }

    if (auth_user_id) {
      let q2 = supabase
        .from("employee_device_tokens")
        .select("fcm_token, updated_at")
        .eq("auth_user_id", auth_user_id)
        .eq("token_status", "ACTIVE");
      if (targetOrgId) q2 = q2.eq("organization_id", targetOrgId);
      const { data: dt2 } = await q2.order("updated_at", { ascending: false });
      if (dt2 && dt2.length > 0) {
        tokens.push(dt2[0].fcm_token);
      }

      const { data: ps } = await supabase
        .from("push_subscriptions")
        .select("endpoint")
        .eq("user_id", auth_user_id);
      if (ps) {
        tokens.push(...ps.map((r: any) => r.endpoint).filter((e: string) => e && !e.startsWith("https://")));
      }
    }

    const uniqueTokens = [...new Set(tokens)].filter((t) => t && t.length > 10);

    // If an explicit topic was broadcast, do NOT duplicate send to the same individual tokens
    if (!topic || uniqueTokens.length > 0 && !topic.startsWith("all")) {
      for (const tok of uniqueTokens) {
        const fcmPayload: FCMTarget = {
          token: tok,
          data: stringData,
          android: {
            priority: "HIGH",
          },
        };

        if (!isSilent) {
          fcmPayload.notification = { title, body: messageBody };
          fcmPayload.android = androidConfig;
          fcmPayload.apns = apnsConfig;
        } else {
          // Silent background wake-up for iOS requires content-available: 1
          fcmPayload.apns = {
            payload: {
              aps: {
                alert: { title: "", body: "" },
                sound: "",
                badge: 0,
                // @ts-ignore iOS background push key
                "content-available": 1,
              },
            },
          };
        }

        const tokenResult = await sendFCMMessage(fcmPayload);
        results.push({ target: `token:${tok.substring(0, 15)}...`, ...tokenResult });
      }
    }

    // If no tokens found and no explicit topic: ONLY broadcast if this is an explicit company announcement
    // Attendance punch alerts must NEVER be broadcast to all_employees!
    if (uniqueTokens.length === 0 && !topic) {
      const isBroadcastType = route === "announcement" || route === "broadcast";
      if (isBroadcastType) {
        const allEmployeesResult = await sendFCMMessage({
          topic: "all_employees",
          notification: { title, body: messageBody },
          data: stringData,
          android: androidConfig,
          apns: apnsConfig,
        });
        results.push({ target: "fallback_topic:all_employees", ...allEmployeesResult });
      } else {
        console.warn(`[send-push] No active FCM tokens found for target employee ${employee_id || auth_user_id || "unspecified"}. Preserving privacy; not broadcasting.`);
      }
    }

    const successful = results.filter((r) => r.success).length;

    return new Response(
      JSON.stringify({
        success: successful > 0,
        sent: successful,
        total: results.length,
        results,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (e) {
    return new Response(
      JSON.stringify({ error: String(e) }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
