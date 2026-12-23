// src/services/location/fleetTrackService.ts
// ============================================================================
// Joy PeopleHR — FleetTrack GPS ID Card Telemetry Service
// Connects to /api/gps-id-cards/live (proxied to app.gpstrack.in) and
// computes device power, SIM/GSM connectivity, offline duration, and expiry.
// ============================================================================

export interface FleetTrackRawDevice {
  latitude: number;
  longitude: number;
  speed: number;
  date: number; // Last GPS ping epoch ms
  isoDate: string;
  odoDistance: number;
  ignitionStatus: string; // 'ON' | 'OFF'
  status: string; // 'ON' | 'OFF'
  vehicleStatus: string; // 'MOVING' | 'IDLE' | 'PARKED' | 'NODATA' | ...
  address: string;
  regNo: string; // e.g. 'EMPLOYEE 1'
  vehicleType: string; // e.g. 'TAG'
  vehicleId: string;
  deviceId: string; // IMEI / Device ID e.g. '017028904450'
  expiryDate?: string; // 'YYYY-MM-DD'
  onboardDate?: string; // 'YYYY-MM-DD'
  fuelLitre?: number;
  bearing?: number;
  serverTime?: number;
  insideGeoFence?: string; // 'Y' | 'N'
  triggeredGeoFences?: any[];
  rowId?: number;
}

export type GpsCardCategory = 'MOVING' | 'IDLE' | 'PARKED' | 'NODATA';
export type SignalHealth = 'ONLINE' | 'STALE' | 'OFFLINE';

export interface GpsCardTelemetry extends FleetTrackRawDevice {
  category: GpsCardCategory;
  signalHealth: SignalHealth;
  signalAgeMs: number;
  signalAgeMinutes: number;
  offlineDurationText: string;
  diagnosticTitle: string;
  diagnosticDetail: string;
  daysUntilExpiry: number | null;
  lastPingDubai: string;
  lastPingIndia: string;
}

export interface GpsCardAssignment {
  deviceId: string;
  employeeId?: string;
  employeeCode: string;
  employeeName: string;
  designation?: string;
  locationLabel?: string;
  notes?: string;
}

export interface FleetTrackApiConfig {
  baseUrl: string;
  email: string;
  token: string;
}

const ASSIGNMENTS_STORAGE_KEY = 'joy_gps_id_card_assignments_v1';
const CONFIG_STORAGE_KEY = 'joy_gps_id_card_config_v1';

// Default pre-mapped device for Irfan (JCS-031)
const DEFAULT_ASSIGNMENTS: Record<string, GpsCardAssignment> = {
  '017028904450': {
    deviceId: '017028904450',
    employeeId: 'a70f366c-d9d1-42a8-9686-76c7e768b9a5',
    employeeCode: 'JCS-031',
    employeeName: 'Irfan',
    designation: 'Dubai Coordinator',
    locationLabel: 'Dubai Field Operations',
    notes: 'FleetTrack GPS ID Card (EMPLOYEE 1 TAG)',
  },
};

export function loadGpsCardAssignments(): Record<string, GpsCardAssignment> {
  try {
    const raw = localStorage.getItem(ASSIGNMENTS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_ASSIGNMENTS };
    const parsed = JSON.parse(raw);
    return { ...DEFAULT_ASSIGNMENTS, ...parsed };
  } catch {
    return { ...DEFAULT_ASSIGNMENTS };
  }
}

export function saveGpsCardAssignment(assignment: GpsCardAssignment): Record<string, GpsCardAssignment> {
  const current = loadGpsCardAssignments();
  current[assignment.deviceId] = assignment;
  try {
    localStorage.setItem(ASSIGNMENTS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore storage quota errors
  }
  return current;
}

export function removeGpsCardAssignment(deviceId: string): Record<string, GpsCardAssignment> {
  const current = loadGpsCardAssignments();
  delete current[deviceId];
  try {
    localStorage.setItem(ASSIGNMENTS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // ignore
  }
  return current;
}

export function loadFleetTrackConfig(): Partial<FleetTrackApiConfig> {
  try {
    const raw = localStorage.getItem(CONFIG_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function saveFleetTrackConfig(config: Partial<FleetTrackApiConfig>): void {
  try {
    localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(config));
  } catch {
    // ignore
  }
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return '0s';
  const totalSec = Math.floor(ms / 1000);
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (mins > 0) parts.push(`${mins}m`);
  if (days === 0 && hours === 0 && secs > 0) parts.push(`${secs}s`);
  return parts.length > 0 ? parts.join(' ') : 'Just now';
}

function formatInTimezone(epochMs: number, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      timeZone,
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    }).format(new Date(epochMs));
  } catch {
    return new Date(epochMs).toISOString();
  }
}

function computeDaysUntilExpiry(expiryDate?: string): number | null {
  if (!expiryDate) return null;
  const target = new Date(`${expiryDate}T23:59:59Z`).getTime();
  if (Number.isNaN(target)) return null;
  return Math.ceil((target - Date.now()) / 86400000);
}

export function enrichDeviceTelemetry(raw: FleetTrackRawDevice): GpsCardTelemetry {
  const referenceNow = raw.serverTime && raw.serverTime > raw.date ? raw.serverTime : Date.now();
  const signalAgeMs = Math.max(0, referenceNow - (raw.date || referenceNow));
  const signalAgeMinutes = Math.floor(signalAgeMs / 60000);

  const upperVehicle = (raw.vehicleStatus || '').toUpperCase();
  const upperStatus = (raw.status || '').toUpperCase();
  const upperIgn = (raw.ignitionStatus || '').toUpperCase();

  let category: GpsCardCategory = 'NODATA';
  let signalHealth: SignalHealth = 'OFFLINE';

  if (upperVehicle === 'NODATA' || signalAgeMinutes > 60) {
    category = 'NODATA';
    signalHealth = 'OFFLINE';
  } else if (upperVehicle === 'MOVING' || (raw.speed || 0) > 2) {
    category = 'MOVING';
    signalHealth = signalAgeMinutes <= 15 ? 'ONLINE' : 'STALE';
  } else if (upperVehicle === 'IDLE' || upperIgn === 'ON') {
    category = 'IDLE';
    signalHealth = signalAgeMinutes <= 15 ? 'ONLINE' : 'STALE';
  } else {
    category = 'PARKED';
    signalHealth = signalAgeMinutes <= 15 ? 'ONLINE' : 'STALE';
  }

  let diagnosticTitle = 'Live Signal Active';
  let diagnosticDetail = 'GPS ID card is powered ON and actively transmitting via SIM data.';

  if (category === 'NODATA') {
    if (upperStatus === 'OFF' && upperIgn === 'OFF') {
      diagnosticTitle = 'Device OFF or No SIM Data';
      diagnosticDetail =
        'No telemetry received for ' +
        formatDuration(signalAgeMs) +
        '. The GPS ID card is either switched OFF, battery drained, or the SIM has lost GSM/roaming data.';
    } else {
      diagnosticTitle = 'SIM / Network Signal Lost';
      diagnosticDetail =
        'Last packet was received ' +
        formatDuration(signalAgeMs) +
        ' ago. Device may be on without mobile data, indoors, or roaming not active.';
    }
  } else if (signalHealth === 'STALE') {
    diagnosticTitle = 'Delayed Signal (Weak SIM)';
    diagnosticDetail =
      'Last ping was ' + formatDuration(signalAgeMs) + ' ago. Check cellular/roaming coverage.';
  } else if (category === 'IDLE') {
    diagnosticTitle = 'Online — Stationary / Idle';
    diagnosticDetail = 'Device is ON and connected via SIM, currently stationary (0–2 km/h).';
  } else if (category === 'PARKED') {
    diagnosticTitle = 'Online — Parked / Standby';
    diagnosticDetail = 'Device is reachable and reporting location in standby mode.';
  }

  return {
    ...raw,
    category,
    signalHealth,
    signalAgeMs,
    signalAgeMinutes,
    offlineDurationText: signalAgeMs < 10_000 ? 'Just now' : `${formatDuration(signalAgeMs)} ago`,
    diagnosticTitle,
    diagnosticDetail,
    daysUntilExpiry: computeDaysUntilExpiry(raw.expiryDate),
    lastPingDubai: raw.date ? formatInTimezone(raw.date, 'Asia/Dubai') : '—',
    lastPingIndia: raw.date ? formatInTimezone(raw.date, 'Asia/Kolkata') : '—',
  };
}

export async function fetchLiveGpsIdCards(
  overrideConfig?: Partial<FleetTrackApiConfig>
): Promise<{
  devices: GpsCardTelemetry[];
  fetchedAt: number;
  provider: string;
}> {
  const saved = loadFleetTrackConfig();
  const cfg = { ...saved, ...overrideConfig };
  const params = new URLSearchParams();
  if (cfg.baseUrl?.trim()) params.set('baseUrl', cfg.baseUrl.trim());
  if (cfg.email?.trim()) params.set('email', cfg.email.trim());
  if (cfg.token?.trim()) params.set('token', cfg.token.trim());

  const query = params.toString();
  const url = `/api/gps-id-cards/live${query ? `?${query}` : ''}`;

  const res = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  if (!res.ok) {
    const errPayload = await res.json().catch(() => ({}));
    throw new Error(errPayload?.error || `Failed to fetch GPS ID cards (HTTP ${res.status})`);
  }

  const data = await res.json();
  const rawList: FleetTrackRawDevice[] = Array.isArray(data?.devices) ? data.devices : [];
  return {
    devices: rawList.map(enrichDeviceTelemetry),
    fetchedAt: data?.fetchedAt || Date.now(),
    provider: data?.provider || 'FleetTrack',
  };
}
