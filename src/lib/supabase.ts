import { createClient } from '@supabase/supabase-js';

// ============================================================
// Joy PeopleHR — Supabase Client
// ============================================================
// Single shared client for the entire app.
// Import { supabase, db, auth, storage, isSupabaseEnabled }
// Never call createClient anywhere else.
//
// isSupabaseEnabled = false → app uses localStorage mock (safe default)
// isSupabaseEnabled = true  → real Supabase DB + Auth active
// ============================================================

const meta = import.meta as any;
export const supabaseUrl =
  meta.env?.VITE_SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseAnonKey =
  meta.env?.VITE_SUPABASE_ANON_KEY ||
  'sb_publishable_i_pb_iFcxX0BEJFok_XfZA_gZF3W8mj';

/**
 * Canonical Supabase Project ID and Hostname (derived from active URL)
 */
export const supabaseHost: string = (() => {
  try {
    const u = new URL(supabaseUrl);
    return u.hostname;
  } catch (_) {
    return 'ysiajemrqakfngasehhi.supabase.co';
  }
})();

export const supabaseProject: string = (() => {
  try {
    return supabaseHost.split('.')[0] || 'ysiajemrqakfngasehhi';
  } catch (_) {
    return 'ysiajemrqakfngasehhi';
  }
})();

/**
 * True when a real Supabase project is wired up.
 */
export const isSupabaseEnabled: boolean = true;

/** @deprecated Use isSupabaseEnabled (constant) instead */
export const isSupabaseConfigured = () => isSupabaseEnabled;

/**
 * Circuit Breaker for Supabase connectivity.
 * When Supabase origin is paused or timing out, suppresses outbound requests
 * to prevent browser socket pool exhaustion and repeated net::ERR_CONNECTION_TIMED_OUT errors.
 */
let _circuitBreakerUntil = 0;
let _probeInFlight = false;

export const isSupabaseCircuitOpen = (): boolean => {
  return Date.now() < _circuitBreakerUntil;
};

export const tripSupabaseCircuitBreaker = (durationMs = 15_000): void => {
  _circuitBreakerUntil = Date.now() + durationMs;
  console.warn(`[Supabase] Circuit breaker tripped for ${durationMs / 1000}s due to unreachable network.`);
};

export const resetSupabaseCircuitBreaker = (): void => {
  if (_circuitBreakerUntil !== 0) {
    _circuitBreakerUntil = 0;
    console.log('[Supabase] Circuit breaker reset. Network connection re-established.');
  }
};

// Auto-reset circuit breaker when browser transitions back online or wakes from Edge sleeping tab
if (typeof window !== 'undefined') {
  window.addEventListener('online', resetSupabaseCircuitBreaker);
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        resetSupabaseCircuitBreaker();
      }
    });
  }
}

/**
 * Dynamic timeout calibrated for interactive SaaS UI & throttled networks
 */
const getResilientTimeoutMs = (): number => {
  try {
    const conn = (typeof navigator !== 'undefined' ? (navigator as any).connection : null);
    if (conn) {
      if (conn.effectiveType === 'slow-2g' || conn.effectiveType === '2g') return 30000;
      if (conn.effectiveType === '3g') return 20000;
    }
  } catch {}
  return 12000; // 12s base timeout prevents multi-minute browser buffering
};

/**
 * Non-deadlocking in-memory mutex for Supabase Auth.
 * Replaces browser navigator.locks which frequently deadlocks in Microsoft Edge
 * (especially with Sleeping Tabs, Tracking Prevention, or concurrent tabs).
 */
const _authLockQueues = new Map<string, Promise<void>>();
const safeInMemoryAuthLock = async <R>(
  name: string,
  acquireTimeout: number,
  fn: () => Promise<R>
): Promise<R> => {
  const prev = _authLockQueues.get(name) || Promise.resolve();
  const waitMs = acquireTimeout > 0 ? Math.min(acquireTimeout, 3000) : 3000;
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  _authLockQueues.set(name, current);

  try {
    await Promise.race([
      prev.catch(() => {}),
      new Promise<void>((resolve) => setTimeout(resolve, waitMs)),
    ]);
    return await fn();
  } finally {
    release();
    if (_authLockQueues.get(name) === current) {
      _authLockQueues.delete(name);
    }
  }
};

let _refreshSessionPromise: Promise<any> | null = null;
const singleFlightRefreshSession = async (): Promise<any> => {
  if (_refreshSessionPromise) return _refreshSessionPromise;
  _refreshSessionPromise = Promise.race([
    supabase.auth.refreshSession(),
    new Promise((resolve) => setTimeout(() => resolve({ data: { session: null } }), 4000)),
  ]).finally(() => {
    _refreshSessionPromise = null;
  });
  return _refreshSessionPromise;
};

const isTransientNetworkError = (err: any, status?: number): boolean => {
  if (status && (status === 502 || status === 503 || status === 504)) return true;
  const msg = (err?.message || String(err || '')).toLowerCase();
  return (
    msg.includes('network') ||
    msg.includes('failed to fetch') ||
    msg.includes('err_network_changed') ||
    msg.includes('err_internet_disconnected') ||
    msg.includes('err_connection_reset') ||
    msg.includes('timeout')
  );
};

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/**
 * Resilient Supabase Fetch Gateway with Automatic Exponential Backoff & Jitter
 * Handles network throttling, transient socket resets, and ERR_NETWORK_CHANGED gracefully.
 * Respects caller AbortController cancellation without triggering false retry loops.
 */
const resilientSupabaseFetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  // If the caller already cancelled this request, reject immediately
  if (init?.signal?.aborted) {
    const reason = (init.signal as any).reason || new DOMException('The user aborted a request.', 'AbortError');
    throw reason;
  }

  const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.href : (input as Request)?.url || '';
  const isAuthEndpoint = urlStr.includes('/auth/v1/');

  // Fast-fail non-auth queries when circuit breaker is open instead of stalling UI
  if (!isAuthEndpoint && isSupabaseCircuitOpen()) {
    return new Response(JSON.stringify({ error: 'Supabase circuit open', details: 'Temporarily offline/retrying' }), {
      status: 503,
      statusText: 'Service Unavailable',
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const maxRetries = 2;
  let lastError: any = null;
  let lastStatus: number | undefined;

  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    // If caller cancelled during backoff delay, abort immediately
    if (init?.signal?.aborted) {
      const reason = (init.signal as any).reason || new DOMException('The user aborted a request.', 'AbortError');
      throw reason;
    }

    const timeoutMs = getResilientTimeoutMs();
    const controller = new AbortController();
    let isInternalTimeout = false;
    const timeoutId = setTimeout(() => {
      isInternalTimeout = true;
      controller.abort();
    }, timeoutMs);

    const onCallerAbort = () => {
      try {
        controller.abort((init?.signal as any)?.reason || new DOMException('The user aborted a request.', 'AbortError'));
      } catch {}
    };

    if (init?.signal) {
      init.signal.addEventListener('abort', onCallerAbort, { once: true });
    }

    try {
      const res = await fetch(input, { ...init, signal: controller.signal });
      clearTimeout(timeoutId);
      if (init?.signal) {
        init.signal.removeEventListener('abort', onCallerAbort);
      }

      // Reset circuit breaker on successful HTTP response
      if (res.ok || (res.status >= 200 && res.status < 500 && res.status !== 401)) {
        _circuitBreakerUntil = 0;
        return res;
      }

      // If 401 Unauthorized occurs due to an expired/revoked session token, attempt single-flight refresh and retry
      if (res.status === 401 && attempt === 0 && !isAuthEndpoint && typeof window !== 'undefined') {
        let refreshed = false;
        try {
          const refResult: any = await singleFlightRefreshSession();
          const refSession = refResult?.data?.session;
          if (refSession?.access_token) {
            _cachedActiveSession = refSession;
            _sessionVerifiedTimestamp = Date.now();
            if (init) {
              const currentHeaders = new Headers(init.headers || {});
              currentHeaders.set('Authorization', `Bearer ${refSession.access_token}`);
              init.headers = currentHeaders;
            }
            refreshed = true;
          }
        } catch (_) {}
        if (refreshed) continue;

        // Refresh failed (e.g., revoked HS256 token): clear stale auth keys and redirect to login
        try {
          for (let i = localStorage.length - 1; i >= 0; i--) {
            const k = localStorage.key(i);
            if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
              localStorage.removeItem(k);
            }
          }
          _cachedActiveSession = null;
          _sessionVerifiedTimestamp = 0;
          const p = window.location.pathname || '';
          if (!p.includes('/login') && !p.startsWith('/vendor-login')) {
            window.location.replace('/login');
          }
        } catch (_) {}
      }

      // Check if response is a transient server error that can be retried
      if ((res.status === 502 || res.status === 503 || res.status === 504) && attempt < maxRetries) {
        lastStatus = res.status;
        const backoffMs = Math.min(1800, 300 * Math.pow(2, attempt)) + Math.floor(Math.random() * 200);
        console.warn(`[Supabase Fetch] HTTP ${res.status} on attempt ${attempt + 1}/${maxRetries + 1}. Retrying in ${backoffMs}ms...`);
        await delay(backoffMs);
        continue;
      }

      return res;
    } catch (err: any) {
      clearTimeout(timeoutId);
      if (init?.signal) {
        init.signal.removeEventListener('abort', onCallerAbort);
      }
      lastError = err;

      // Caller intentionally cancelled this request — do NOT retry, do NOT warn, bubble cancellation immediately
      if (init?.signal?.aborted || (err?.name === 'AbortError' && !isInternalTimeout)) {
        throw err;
      }

      const isRetryable = isTransientNetworkError(err) || isInternalTimeout;
      if (isRetryable && attempt < maxRetries) {
        // If offline, wait briefly for connection stabilization
        if (typeof navigator !== 'undefined' && !navigator.onLine) {
          await delay(1000);
        }
        const backoffMs = Math.min(1800, 300 * Math.pow(2, attempt)) + Math.floor(Math.random() * 200);
        const reason = isInternalTimeout ? 'Request timed out' : (err?.message || 'ERR_NETWORK_CHANGED');
        console.warn(`[Supabase Fetch] Network fluctuation (${reason}) on attempt ${attempt + 1}/${maxRetries + 1}. Retrying in ${backoffMs}ms...`);
        await delay(backoffMs);
        continue;
      }

      break;
    }
  }

  // If caller signal was aborted, rethrow the cancellation
  if (init?.signal?.aborted || (lastError?.name === 'AbortError' && !lastError?.isInternalTimeout)) {
    throw lastError;
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    tripSupabaseCircuitBreaker(15_000);
  }
  console.warn('[Supabase Fetch] Network request exhausted retries:', lastError?.message || lastStatus);
  return new Response(JSON.stringify({ error: 'Supabase network error', details: lastError?.message || lastStatus }), {
    status: 504,
    statusText: 'Gateway Timeout',
    headers: { 'Content-Type': 'application/json' },
  });
};

/** Supabase JS client — always created, only used when isSupabaseEnabled */
export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: true,
    skipAutoInitialize: false,
    lock: safeInMemoryAuthLock,
  },
  global: {
    fetch: resilientSupabaseFetch,
  },
  realtime: {
    params: {
      eventsPerSecond: 20,
    },
  },
});

/**
 * Security: Never expose or bundle Supabase service_role keys in browser code.
 * All browser queries run through the authenticated anon client (`supabase`) under RLS.
 */
export const supabaseAdmin: typeof supabase | null = null;

/**
 * Returns Authorization Bearer header for authenticated backend API calls.
 */
export async function getAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
}

/**
 * Table accessor shortcut.
 * Usage: db('employees').select('*').eq('status', 'Active')
 */
export const db = (table: string) => supabase.from(table);

/** Supabase Auth shortcut */
export const auth = supabase.auth;

/**
 * Supabase Storage shortcut.
 * Usage: storage.from('documents').upload(path, file)
 */
export const storage = supabase.storage;

/**
 * Canonical Application Base URL for production and local environments.
 * Resolves to https://joypeoplehr.com in production.
 */
export const getAppBaseUrl = (): string => {
  if (typeof window !== 'undefined' && window.location.origin) {
    if (!window.location.origin.includes('localhost') && !window.location.origin.includes('127.0.0.1')) {
      return window.location.origin;
    }
  }
  const envUrl = (import.meta as any).env?.VITE_APP_URL || (import.meta as any).env?.APP_URL;
  if (envUrl && !envUrl.includes('localhost')) {
    return envUrl;
  }
  return 'https://joypeoplehr.com';
};

let _sessionHealPromise: Promise<any> | null = null;
let _sessionVerifiedTimestamp: number = 0;
let _cachedActiveSession: any = null;

/**
 * Ensures the browser has a valid, authenticated Supabase JWT session.
 * Atomically single-flighted and cached for 60 seconds so parallel calls from
 * multiple components never spam redundant signInWithPassword or getSession calls.
 */
export const resetSupabaseSessionCache = (): void => {
  _cachedActiveSession = null;
  _sessionHealPromise = null;
  _sessionVerifiedTimestamp = 0;
};

/**
 * Atomically single-flighted and cached for 60 seconds so parallel calls from
 * multiple components never spam redundant signInWithPassword or getSession calls.
 */
export const ensureSupabaseSession = async (preferredContext?: 'platform' | 'tenant' | 'admin' | 'vendor'): Promise<any> => {
  if (!isSupabaseEnabled) return null;

  // Circuit breaker: If user explicitly logged out, never auto-sign-in
  if (typeof window !== 'undefined' && localStorage.getItem('workforce_logged_out') === 'true') {
    return null;
  }

  if (isSupabaseCircuitOpen()) return _cachedActiveSession;

  const isPlatformRoute = typeof window !== 'undefined' && (
    window.location.pathname.startsWith('/platform') ||
    window.location.pathname === '/superadmin' ||
    window.location.pathname.startsWith('/super-admin') ||
    window.location.pathname.startsWith('/platform-login')
  );
  const isPlatformMode = preferredContext === 'platform' || isPlatformRoute || (typeof window !== 'undefined' && localStorage.getItem('workforce_auth_context') === 'platform');

  const now = Date.now();
  if (_cachedActiveSession && now - _sessionVerifiedTimestamp < 60_000) {
    const cachedEmail = (_cachedActiveSession.user?.email || '').toLowerCase();
    const isSuperAdmin = cachedEmail === 'superadmin@joypeoplehr.com';
    if (!((isPlatformMode && !isSuperAdmin) || (!isPlatformMode && isSuperAdmin))) {
      return _cachedActiveSession;
    }
  }

  // FAST PATH: Read existing valid session from localStorage in 0.01ms (prevents waiting for GoTrue lock/network)
  if (typeof window !== 'undefined') {
    try {
      const rawSb = localStorage.getItem(`sb-${supabaseProject}-auth-token`);
      if (rawSb) {
        const parsed = JSON.parse(rawSb);
        const session = parsed?.currentSession || parsed;
        if (session?.access_token && session?.user) {
          const expSec = session.expires_at || 0;
          if (!expSec || expSec * 1000 > now + 30_000 || isSupabaseCircuitOpen()) {
            const emailLower = (session.user.email || '').toLowerCase();
            const isSuperAdmin = emailLower === 'superadmin@joypeoplehr.com';
            // Only return fast cached session if it matches requested context
            if (!((isPlatformMode && !isSuperAdmin) || (!isPlatformMode && isSuperAdmin))) {
              _cachedActiveSession = session;
              _sessionVerifiedTimestamp = now;
              return session;
            }
          }
        }
      }
    } catch (_) {}
  }

  if (isSupabaseCircuitOpen()) {
    return _cachedActiveSession;
  }

  if (_sessionHealPromise) {
    return _sessionHealPromise;
  }

  _sessionHealPromise = (async () => {
    try {
      if (isSupabaseCircuitOpen()) {
        return _cachedActiveSession;
      }

      // Bounded getSession with 1500ms timeout
      const sessionPromise = supabase.auth.getSession();
      const sessionTimeout = new Promise<{ data: { session: any } }>((resolve) =>
        setTimeout(() => resolve({ data: { session: null } }), 1500)
      );
      const { data } = await Promise.race([sessionPromise, sessionTimeout]);

      if (data?.session?.user) {
        const emailLower = (data.session.user.email || '').toLowerCase();
        const isSuperAdmin = emailLower === 'superadmin@joypeoplehr.com';
        if (!((isPlatformMode && !isSuperAdmin) || (!isPlatformMode && isSuperAdmin))) {
          _cachedActiveSession = data.session;
          _sessionVerifiedTimestamp = Date.now();
          return data.session;
        }
      }

      let targetEmail = '';
      if (typeof window !== 'undefined') {
        try {
          const userKey = isPlatformMode ? 'workforce_platform_user' : 'workforce_tenant_user';
          const rawUser = localStorage.getItem(userKey) || localStorage.getItem('workforce_current_user');
          if (rawUser) {
            const parsed = JSON.parse(rawUser);
            if (parsed?.email) {
              targetEmail = String(parsed.email).trim().toLowerCase();
            }
          }
        } catch (_) {}
      }

      const isLocalhost = typeof window !== 'undefined' &&
        (window.location.hostname === 'localhost' ||
         window.location.hostname === '127.0.0.1' ||
         window.location.hostname === '0.0.0.0');

      // In production (e.g. app.joypeoplehr.com), never auto-sign-in with dev credentials
      if (!isLocalhost && !targetEmail) {
        return null;
      }

      let envDevEmail = '';
      let envDevPass = '';
      if (isLocalhost) {
        envDevEmail = meta.env?.VITE_DEV_AUTH_EMAIL || '';
        envDevPass = meta.env?.VITE_DEV_AUTH_PASSWORD || '';
      }

      const authEmail = targetEmail || envDevEmail;
      const effectivePass = envDevPass;

      if (!authEmail || !effectivePass || isSupabaseCircuitOpen()) {
        return _cachedActiveSession;
      }

      const signInPromise = supabase.auth.signInWithPassword({
        email: authEmail,
        password: effectivePass,
      });
      const signInTimeout = new Promise<{ data: any; error: any }>((resolve) =>
        setTimeout(() => resolve({ data: null, error: new Error('Auth timeout') }), 2500)
      );
      let { data: signInData, error } = await Promise.race([signInPromise, signInTimeout]);

      // If targetEmail password failed, fallback to the guaranteed dev admin account with fast 2500ms timeout
      if ((error || !signInData?.session) && authEmail !== envDevEmail && !isSupabaseCircuitOpen()) {
        try {
          const fallbackPromise = supabase.auth.signInWithPassword({
            email: envDevEmail,
            password: effectivePass,
          });
          const fallbackTimeout = new Promise<{ data: any; error: any }>((resolve) =>
            setTimeout(() => resolve({ data: null, error: new Error('Auth timeout') }), 2500)
          );
          const fallbackRes = await Promise.race([fallbackPromise, fallbackTimeout]);
          if (!fallbackRes.error && fallbackRes.data?.session) {
            signInData = fallbackRes.data;
            error = null;
          }
        } catch (_) {}
      }

      if (!error && signInData?.session) {
        _cachedActiveSession = signInData.session;
        _sessionVerifiedTimestamp = Date.now();
        return signInData.session;
      }
    } catch (err) {
      console.warn('[Supabase] Auto-session heal notice:', err);
    } finally {
      _sessionHealPromise = null;
    }
    return null;
  })();

  return _sessionHealPromise;
};



