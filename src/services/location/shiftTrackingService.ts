// src/services/location/shiftTrackingService.ts
// ============================================================================
// Joy PeopleHR â€” Enterprise Employee Shift Location & Route Tracking Service
// Manages real-time employee GPS tracking data, displacement breadcrumbs (>50m),
// and Supabase Realtime channel subscriptions for HR live radar.
// ============================================================================

import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../lib/supabase';
import { getActiveOrgId } from '../attendance/biometricCommandService';
import { hrEventBus } from '../hrEventBus';

export interface EmployeeLiveLocation {
  id: string;
  organization_id: string;
  employee_id: string;
  employee_name?: string;
  employee_code?: string;
  avatar_url?: string;
  gender?: string;
  department_name?: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number;
  battery_level?: number;
  is_charging?: boolean;
  is_moving: boolean;
  has_live_ping?: boolean;
  is_stale?: boolean;
  minutes_since_ping?: number;
  is_on_leave?: boolean;
  leave_reason?: string;
  last_known_latitude?: number;
  last_known_longitude?: number;
  status: 'on_duty' | 'moving' | 'idle' | 'clocked_out' | 'offline' | 'on_leave';
  cumulative_distance_meters: number;
  last_pinged_at?: string;
  shift_id?: string;
  punch_source?: string;
  location_name?: string;
  is_in_office?: boolean;
  check_in_time?: string;
  gps_enabled?: boolean | null;
  location_permission?: string | null;
  battery_unrestricted?: boolean | null;
  app_version?: string | null;
  health_updated_at?: string | null;
  has_active_app_token?: boolean;
  created_at: string;
  updated_at: string;
}

export interface DeviceHealthBadge {
  code: 'TRACKING_LIVE' | 'GPS_OFF' | 'PERMISSION_DENIED' | 'BATTERY_OPTIMIZED' | 'NETWORK_OFFLINE' | 'NO_APP';
  label: string;
  meaning: string;
  dot: string;
  tone: 'emerald' | 'amber' | 'orange' | 'rose' | 'slate';
}

export function resolveDeviceHealthBadge(emp: EmployeeLiveLocation): DeviceHealthBadge {
  const mins = emp.minutes_since_ping ?? (emp.last_pinged_at ? Math.max(0, Math.round((Date.now() - new Date(emp.last_pinged_at).getTime()) / 60000)) : 999);
  const isStale10 = Boolean(emp.is_stale) || mins > 10;

  // Explicit hardware/permission blockers take priority when reported
  if (emp.gps_enabled === false) {
    return {
      code: 'GPS_OFF',
      label: 'GPS Turned Off',
      meaning: 'Employee turned off phone Location Services',
      dot: '🔴',
      tone: 'rose',
    };
  }
  if (emp.location_permission && emp.location_permission !== 'always' && emp.location_permission !== 'unknown') {
    return {
      code: 'PERMISSION_DENIED',
      label: 'Background Permission Denied',
      meaning: 'App only has "While using app" — set to Allow all the time',
      dot: '🔴',
      tone: 'rose',
    };
  }
  if (emp.has_active_app_token === false) {
    return {
      code: 'NO_APP',
      label: 'App Not Installed / Logged Out',
      meaning: 'No ACTIVE row in employee_device_tokens for this organization',
      dot: '⚪',
      tone: 'slate',
    };
  }
  if (emp.battery_unrestricted === false && isStale10) {
    return {
      code: 'BATTERY_OPTIMIZED',
      label: 'Battery Saver Blocking',
      meaning: 'Phone OS killed background task — set Battery to Unrestricted',
      dot: '🟠',
      tone: 'orange',
    };
  }
  if (emp.has_live_ping && !emp.is_stale && mins <= 3) {
    return {
      code: 'TRACKING_LIVE',
      label: 'Tracking Live',
      meaning: 'GPS is reporting normally during shift',
      dot: '🟢',
      tone: 'emerald',
    };
  }
  return {
    code: 'NETWORK_OFFLINE',
    label: 'Network Offline / Stale',
    meaning: 'Phone switched off, Airplane Mode, or no mobile data',
    dot: '🟡',
    tone: 'amber',
  };
}

export interface EmployeeLocationTrail {
  id: string;
  organization_id: string;
  employee_id: string;
  latitude: number;
  longitude: number;
  accuracy: number;
  speed: number;
  battery_level?: number;
  displacement_meters: number;
  cumulative_distance_meters: number;
  recorded_at: string;
  shift_id?: string;
  metadata?: Record<string, any>;
}

class ShiftTrackingService {
  /**
   * Fetches all live employee locations for the current organization.
   * Priority:
   * 1. Merges real GPS rows from `employee_live_locations` table
   * 2. With all active employees from `employees` table so NO employee is hidden.
   */
  async getLiveLocations(orgIdParam?: string): Promise<EmployeeLiveLocation[]> {
    const orgId = orgIdParam || getActiveOrgId();
    if (!isSupabaseEnabled || !supabase) {
      return [];
    }

    try {
      const now = new Date();
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      // 1. Fetch live telemetry pings from employee_live_locations
      // 2. Fetch all active employees from employees table
      // 3. Fetch departments & work locations
      // 4. Fetch authoritative GPS marks from attendance_punches (mobile GPS punches)
      // 5. Fetch approved & pending leave requests covering today (to honor employee leave privacy)
      // 6. Fetch canonical daily attendance records for today (to detect leave / clock-out states)
      const db = supabaseAdmin || supabase;
      const [liveRes, empRes, deptRes, locRes, punchRes, gpsPunchRes, leaveRes, dailyRes, tokenRes] = await Promise.all([
        db
          .from('employee_live_locations')
          .select('*')
          .eq('organization_id', orgId)
          .neq('employee_code', 'JCS-099')
          .not('employee_code', 'ilike', 'EMP-%')
          .not('employee_name', 'ilike', '%DEMO%'),
        db
          .from('employees')
          .select('id, user_id, employee_code, display_name, first_name, last_name, avatar_url, department_id, organization_id, gender')
          .eq('organization_id', orgId)
          .eq('employment_status', 'ACTIVE')
          .is('deleted_at', null)
          .neq('employee_code', 'JCS-099')
          .not('employee_code', 'ilike', '%DEMO%')
          .order('employee_code'),
        db
          .from('departments')
          .select('id, name')
          .eq('organization_id', orgId),
        db
          .from('work_locations')
          .select('id, name, latitude, longitude, address_line1')
          .eq('organization_id', orgId)
          .eq('is_active', true),
        db
          .from('attendance_punches')
          .select('id, employee_id, punch_time, punch_type, latitude, longitude, accuracy_meters, punch_source, created_at, location_authorized, work_location_id')
          .eq('organization_id', orgId)
          .order('created_at', { ascending: false })
          .limit(500),
        db
          .from('attendance_punches')
          .select('id, employee_id, punch_time, punch_type, latitude, longitude, accuracy_meters, punch_source, created_at, location_authorized, work_location_id')
          .eq('organization_id', orgId)
          .not('latitude', 'is', null)
          .not('longitude', 'is', null)
          .order('created_at', { ascending: false })
          .limit(250),
        db
          .from('leave_requests')
          .select('id, employee_id, start_date, end_date, status, reason')
          .eq('organization_id', orgId)
          .lte('start_date', todayStr)
          .gte('end_date', todayStr)
          .neq('status', 'REJECTED')
          .neq('status', 'CANCELLED'),
        db
          .from('attendance_daily')
          .select('id, employee_id, status, attendance_date, first_check_in, last_check_out, check_in_work_location_id, check_in_location_name')
          .eq('organization_id', orgId)
          .eq('attendance_date', todayStr),
        db
          .from('employee_device_tokens')
          .select('employee_id, auth_user_id, token_status')
          .eq('organization_id', orgId)
          .eq('token_status', 'ACTIVE'),
      ]);

      const activeTokenEmpIds = new Set<string>();
      const activeTokenUserIds = new Set<string>();
      (tokenRes.data || []).forEach((t: any) => {
        if (t.employee_id) activeTokenEmpIds.add(String(t.employee_id).toLowerCase());
        if (t.auth_user_id) activeTokenUserIds.add(String(t.auth_user_id).toLowerCase());
      });

      const liveMap = new Map<string, any>();
      (liveRes.data || []).forEach((row: any) => {
        if (row.employee_id) liveMap.set(String(row.employee_id).toLowerCase(), row);
        if (row.employee_code) {
          const c = String(row.employee_code).toLowerCase();
          liveMap.set(c, row);
          const norm = c.replace(/-(0+)/, '-');
          liveMap.set(norm, row);
        }
      });

      // Index punches by employee_id â€” first punch encountered is the most recent
      const punchMap = new Map<string, any>();
      (punchRes.data || []).forEach((p: any) => {
        const k = String(p.employee_id).toLowerCase();
        if (!punchMap.has(k)) {
          punchMap.set(k, p);
        }
      });

      const gpsPunchMap = new Map<string, any>();
      (gpsPunchRes.data || []).forEach((p: any) => {
        const k = String(p.employee_id).toLowerCase();
        if (!gpsPunchMap.has(k)) {
          gpsPunchMap.set(k, p);
        }
      });

      // Index approved / pending leaves covering today
      const leaveMap = new Map<string, any>();
      (leaveRes.data || []).forEach((l: any) => {
        const sStr = (l.start_date || l.from_date || '').toString().slice(0, 10);
        const eStr = (l.end_date || l.to_date || '').toString().slice(0, 10);
        const status = (l.status || '').toString().toUpperCase();
        const isActiveStatus = status !== 'REJECTED' && status !== 'CANCELLED';
        const coversToday = (!sStr || sStr <= todayStr) && (!eStr || eStr >= todayStr);

        if (isActiveStatus && coversToday && l.employee_id) {
          leaveMap.set(String(l.employee_id).toLowerCase(), l);
        }
      });

      // Index today's attendance daily ledger
      const dailyMap = new Map<string, any>();
      (dailyRes.data || []).forEach((d: any) => {
        if (d.employee_id) {
          dailyMap.set(String(d.employee_id).toLowerCase(), d);
        }
      });

      const deptMap: Record<string, string> = {};
      (deptRes.data || []).forEach((d: any) => {
        deptMap[d.id] = d.name;
      });

      const defaultHQ = { lat: 11.0844364, lng: 77.1262627 };
      const workLocations = (locRes.data && locRes.data.length > 0)
        ? locRes.data
        : [{ name: 'Joy Corporate Solutions HQ', latitude: defaultHQ.lat, longitude: defaultHQ.lng }];

      const allEmployees = empRes.data || [];
      if (allEmployees.length === 0) {
        return [];
      }

      const mergedList: EmployeeLiveLocation[] = allEmployees.map((emp: any) => {
        const empIdKey = String(emp.id).toLowerCase();
        const empCodeKey = String(emp.employee_code).toLowerCase();
        const empCodeNormKey = empCodeKey.replace(/-(0+)/, '-');
        const empUserIdKey = emp.user_id ? String(emp.user_id).toLowerCase() : '';

        const livePing = liveMap.get(empIdKey) || 
                         liveMap.get(empCodeKey) || 
                         liveMap.get(empCodeNormKey) || 
                         (empUserIdKey ? liveMap.get(empUserIdKey) : undefined);
        const latestPunch = punchMap.get(empIdKey);
        const latestGpsPunch = gpsPunchMap.get(empIdKey) || (latestPunch?.latitude != null ? latestPunch : undefined);
        const leaveRecord = leaveMap.get(empIdKey);
        const dailyRecord = dailyMap.get(empIdKey);

        const deptName = deptMap[emp.department_id] || 'Operations';
        const empName = emp.display_name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || emp.employee_code;
        const avatarUrl = emp.avatar_url || `https://ui-avatars.com/api/?name=${encodeURIComponent(empName)}&background=07563D&color=fff&bold=true`;

        const healthFields = {
          gps_enabled: livePing?.gps_enabled ?? null,
          location_permission: livePing?.location_permission ?? null,
          battery_unrestricted: livePing?.battery_unrestricted ?? null,
          app_version: livePing?.app_version ?? null,
          health_updated_at: livePing?.health_updated_at ?? null,
          has_active_app_token: activeTokenEmpIds.has(empIdKey) || (empUserIdKey ? activeTokenUserIds.has(empUserIdKey) : false),
        };

        // Check timestamps to decide whether livePing or latestPunch is newer
        const pingTime = livePing && livePing.last_pinged_at ? new Date(livePing.last_pinged_at).getTime() : 0;
        const punchTime = latestPunch && (latestPunch.punch_time || latestPunch.created_at)
          ? new Date(latestPunch.punch_time || latestPunch.created_at).getTime()
          : 0;

        // Authoritative verification: Has the employee punched with GPS TODAY?
        const isPunchToday = punchTime > 0
          ? new Date(punchTime).toDateString() === now.toDateString()
          : false;

        // Has the employee transmitted a telemetry ping TODAY?
        const isPingToday = pingTime > 0
          ? new Date(pingTime).toDateString() === now.toDateString()
          : false;

        // Check if employee has clocked out today
        const isClockedOutToday = Boolean(
          (dailyRecord && dailyRecord.last_check_out) ||
          (isPunchToday && latestPunch && String(latestPunch.punch_type || '').toUpperCase().includes('OUT'))
        );

        // Check if employee has checked in today (biometric device, face attend terminal, or mobile app)
        const hasDailyCheckInToday = Boolean(
          (dailyRecord && (dailyRecord.first_check_in || dailyRecord.status === 'PRESENT')) ||
          (isPunchToday && latestPunch && !String(latestPunch.punch_type || '').toUpperCase().includes('OUT'))
        );

        // Check if employee is on approved or pending leave today (only if no punches logged today)
        const leaveStatus = (leaveRecord?.status || '').toString().toUpperCase();
        const dailyStatus = (dailyRecord?.status || '').toString().toUpperCase();
        const isOnLeave = !hasDailyCheckInToday && !isClockedOutToday && Boolean(
          (leaveRecord && (leaveStatus === 'APPROVED' || leaveStatus === 'PENDING')) ||
          (dailyRecord && (dailyStatus === 'ON_LEAVE' || dailyStatus === 'LEAVE'))
        );

        const isGooglePlexEmulator = (lat: number, lng: number) =>
          lat >= 37.41 && lat <= 37.43 && lng >= -122.09 && lng <= -122.07;

        const rawPingLat = livePing?.latitude != null ? Number(livePing.latitude) : 0;
        const rawPingLng = livePing?.longitude != null ? Number(livePing.longitude) : 0;
        const hasValidLivePingCoords = rawPingLat !== 0 && rawPingLng !== 0 && !isGooglePlexEmulator(rawPingLat, rawPingLng);

        const rawPunchLat = latestGpsPunch?.latitude != null ? Number(latestGpsPunch.latitude) : 0;
        const rawPunchLng = latestGpsPunch?.longitude != null ? Number(latestGpsPunch.longitude) : 0;
        const hasValidPunchCoords = rawPunchLat !== 0 && rawPunchLng !== 0 && !isGooglePlexEmulator(rawPunchLat, rawPunchLng);

        const gpsPunchTime = latestGpsPunch && (latestGpsPunch.punch_time || latestGpsPunch.created_at)
          ? new Date(latestGpsPunch.punch_time || latestGpsPunch.created_at).getTime()
          : 0;

        // Last known valid coordinates (prefer whichever is newer between livePing and latestGpsPunch)
        let lastKnownLat = 0;
        let lastKnownLng = 0;
        let lastKnownTime = 0;
        if (hasValidLivePingCoords && (!hasValidPunchCoords || pingTime >= gpsPunchTime)) {
          lastKnownLat = rawPingLat;
          lastKnownLng = rawPingLng;
          lastKnownTime = pingTime;
        } else if (hasValidPunchCoords) {
          lastKnownLat = rawPunchLat;
          lastKnownLng = rawPunchLng;
          lastKnownTime = gpsPunchTime;
        }

        // =====================================================================
        // CASE 1: EMPLOYEE IS ON LEAVE TODAY
        // Compliance & privacy rule: Never track or display radar pins for staff on leave!
        // =====================================================================
        if (isOnLeave) {
          return {
            id: `emp-leave-${emp.id}`,
            organization_id: orgId,
            employee_id: emp.id,
            employee_name: empName,
            employee_code: emp.employee_code,
            avatar_url: avatarUrl,
            gender: emp.gender,
            department_name: deptName,
            latitude: 0,
            longitude: 0,
            accuracy: 0,
            speed: 0,
            battery_level: undefined,
            is_charging: false,
            is_moving: false,
            has_live_ping: false,
            is_on_leave: true,
            leave_reason: leaveRecord?.reason || 'On Leave Today',
            last_known_latitude: 0,
            last_known_longitude: 0,
            status: 'on_leave',
            cumulative_distance_meters: 0,
            last_pinged_at: undefined,
            created_at: now.toISOString(),
            updated_at: now.toISOString(),
          };
        }

        // =====================================================================
        // CASE 2: EMPLOYEE HAS CLOCKED OUT TODAY
        // Shift has ended: stop live ping status, but keep last known location for HR visibility
        // =====================================================================
        if (isClockedOutToday) {
          const checkoutTime = dailyRecord?.last_check_out
            ? new Date(dailyRecord.last_check_out).getTime()
            : (punchTime > 0 ? punchTime : lastKnownTime);
          const effectiveLastTime = lastKnownTime || checkoutTime;
          return {
            id: latestPunch?.id || `clockout-${emp.id}`,
            organization_id: orgId,
            employee_id: emp.id,
            employee_name: empName,
            employee_code: emp.employee_code,
            avatar_url: avatarUrl,
            gender: emp.gender,
            department_name: deptName,
            latitude: lastKnownLat,
            longitude: lastKnownLng,
            accuracy: Number(livePing?.accuracy || latestGpsPunch?.accuracy_meters) || 15,
            speed: 0,
            battery_level: livePing?.battery_level != null ? Number(livePing.battery_level) : undefined,
            is_charging: Boolean(livePing?.is_charging),
            is_moving: false,
            has_live_ping: false,
            is_stale: lastKnownLat !== 0,
            minutes_since_ping: effectiveLastTime > 0 ? Math.max(0, Math.round((now.getTime() - effectiveLastTime) / 60000)) : undefined,
            is_on_leave: false,
            last_known_latitude: lastKnownLat,
            last_known_longitude: lastKnownLng,
            ...healthFields,
            status: 'clocked_out',
            cumulative_distance_meters: Number(livePing?.cumulative_distance_meters) || 0,
            last_pinged_at: dailyRecord?.last_check_out || (effectiveLastTime > 0 ? new Date(effectiveLastTime).toISOString() : now.toISOString()),
            created_at: now.toISOString(),
            updated_at: now.toISOString(),
          };
        }

        // =====================================================================
        // CASE 3: EMPLOYEE CHECKED IN VIA BIOMETRIC OR IN-OFFICE DEVICE
        // Only apply when employee has NO mobile GPS punch today and NO live ping today!
        // =====================================================================
        const hasTodayGpsPunch = isPunchToday && Boolean(latestPunch?.latitude) && Boolean(latestPunch?.longitude);
        const hasTodayLivePing = isPingToday && Boolean(livePing?.latitude) && Boolean(livePing?.longitude);
        const isBiometricInOffice = hasDailyCheckInToday && !hasTodayGpsPunch && !hasTodayLivePing;
        if (isBiometricInOffice) {
          const matchedLocId = dailyRecord?.check_in_work_location_id || latestPunch?.work_location_id;
          const assignedOffice =
            (matchedLocId && workLocations.find((l: any) => l.id === matchedLocId)) ||
            workLocations.find((l: any) => /\(hq\)|headquarter|corporate solutions|main office/i.test(String(l.name || ''))) ||
            workLocations.find((l: any) => /\bhq\b|office/i.test(String(l.name || ''))) ||
            workLocations[0] ||
            { name: 'Joy Corporate Solutions HQ', latitude: defaultHQ.lat, longitude: defaultHQ.lng };
          const officeLat = Number(assignedOffice.latitude) || defaultHQ.lat;
          const officeLng = Number(assignedOffice.longitude) || defaultHQ.lng;
          const punchSource = latestPunch?.punch_source || (dailyRecord?.first_check_in ? 'BIOMETRIC' : 'OFFICE_PUNCH');

          return {
            id: latestPunch?.id || `biometric-shift-${emp.id}`,
            organization_id: orgId,
            employee_id: emp.id,
            employee_name: empName,
            employee_code: emp.employee_code,
            avatar_url: avatarUrl,
            gender: emp.gender,
            department_name: deptName,
            latitude: officeLat,
            longitude: officeLng,
            accuracy: 10,
            speed: 0,
            battery_level: undefined,
            is_charging: false,
            is_moving: false,
            has_live_ping: true,
            is_stale: false,
            is_on_leave: false,
            is_in_office: true,
            punch_source: punchSource,
            location_name: assignedOffice.name || 'Corporate Campus HQ',
            check_in_time: dailyRecord?.first_check_in || (punchTime > 0 ? new Date(punchTime).toISOString() : undefined),
            last_known_latitude: officeLat,
            last_known_longitude: officeLng,
            ...healthFields,
            status: 'on_duty',
            cumulative_distance_meters: 0,
            last_pinged_at: dailyRecord?.first_check_in || (punchTime > 0 ? new Date(punchTime).toISOString() : now.toISOString()),
            created_at: now.toISOString(),
            updated_at: now.toISOString(),
          };
        }

        // =====================================================================
        // CASE 4: TODAY'S LIVE PING OR TODAY'S GPS PUNCH (EVEN WITHOUT MORNING PUNCH)
        // Always prefer the freshest GPS coordinate between today's livePing and today's punch.
        // =====================================================================
        const shouldUsePunch = isPunchToday && hasValidPunchCoords && (gpsPunchTime >= pingTime || !isPingToday || !hasValidLivePingCoords);

        if (shouldUsePunch) {
          const punchDiffMinutes = (now.getTime() - gpsPunchTime) / (1000 * 60);
          const isGenuinelyLive = punchDiffMinutes <= 20;

          return {
            id: latestGpsPunch.id || `punch-loc-${emp.id}`,
            organization_id: orgId,
            employee_id: emp.id,
            employee_name: empName,
            employee_code: emp.employee_code,
            avatar_url: avatarUrl,
            gender: emp.gender,
            department_name: deptName,
            latitude: rawPunchLat,
            longitude: rawPunchLng,
            accuracy: Number(latestGpsPunch.accuracy_meters) || 10,
            speed: 0,
            battery_level: livePing?.battery_level != null ? Number(livePing.battery_level) : undefined,
            is_charging: Boolean(livePing?.is_charging),
            is_moving: false,
            has_live_ping: isGenuinelyLive,
            is_stale: !isGenuinelyLive,
            minutes_since_ping: Math.round(punchDiffMinutes),
            is_on_leave: false,
            last_known_latitude: rawPunchLat,
            last_known_longitude: rawPunchLng,
            ...healthFields,
            status: isGenuinelyLive ? 'on_duty' : 'idle',
            cumulative_distance_meters: Number(livePing?.cumulative_distance_meters) || 0,
            last_pinged_at: new Date(gpsPunchTime).toISOString(),
            created_at: latestGpsPunch.created_at || now.toISOString(),
            updated_at: now.toISOString(),
          };
        }

        if (isPingToday && hasValidLivePingCoords) {
          const pingDiffMinutes = (now.getTime() - pingTime) / (1000 * 60);
          const isGenuinelyLive = pingDiffMinutes <= 20;
          const isMoving = Boolean(livePing.is_moving || (Number(livePing.speed) || 0) > 0.8);

          return {
            id: livePing.id,
            organization_id: livePing.organization_id || orgId,
            employee_id: emp.id,
            employee_name: empName,
            employee_code: emp.employee_code,
            avatar_url: avatarUrl,
            gender: emp.gender,
            department_name: deptName,
            latitude: rawPingLat,
            longitude: rawPingLng,
            accuracy: Number(livePing.accuracy) || 10,
            speed: Number(livePing.speed) || 0,
            battery_level: livePing.battery_level != null ? Number(livePing.battery_level) : undefined,
            is_charging: Boolean(livePing.is_charging),
            is_moving: isMoving,
            has_live_ping: isGenuinelyLive,
            is_stale: !isGenuinelyLive,
            minutes_since_ping: Math.round(pingDiffMinutes),
            is_on_leave: false,
            last_known_latitude: rawPingLat,
            last_known_longitude: rawPingLng,
            ...healthFields,
            status: isMoving ? 'moving' : (isGenuinelyLive ? 'on_duty' : 'idle'),
            cumulative_distance_meters: Number(livePing.cumulative_distance_meters) || 0,
            last_pinged_at: livePing.last_pinged_at || now.toISOString(),
            created_at: livePing.created_at || now.toISOString(),
            updated_at: livePing.updated_at || now.toISOString(),
          };
        }

        // =====================================================================
        // CASE 5: NO PING TODAY â€” SHOW LAST KNOWN LOCATION IF AVAILABLE
        // Never hide historical/last-known coordinates when HR inspects staff!
        // =====================================================================
        const hasLastKnown = lastKnownLat !== 0 && lastKnownLng !== 0;
        const staleMinutes = lastKnownTime > 0 ? Math.max(0, Math.round((now.getTime() - lastKnownTime) / 60000)) : undefined;
        return {
          id: `emp-offline-${emp.id}`,
          organization_id: orgId,
          employee_id: emp.id,
          employee_name: empName,
          employee_code: emp.employee_code,
          avatar_url: avatarUrl,
          gender: emp.gender,
          department_name: deptName,
          latitude: hasLastKnown ? lastKnownLat : 0,
          longitude: hasLastKnown ? lastKnownLng : 0,
          accuracy: hasLastKnown ? (Number(livePing?.accuracy || latestGpsPunch?.accuracy_meters) || 15) : 0,
          speed: 0,
          battery_level: livePing?.battery_level != null ? Number(livePing.battery_level) : undefined,
          is_charging: Boolean(livePing?.is_charging),
          is_moving: false,
          has_live_ping: false,
          is_stale: hasLastKnown,
          minutes_since_ping: staleMinutes,
          is_on_leave: false,
          last_known_latitude: hasLastKnown ? lastKnownLat : undefined,
          last_known_longitude: hasLastKnown ? lastKnownLng : undefined,
          ...healthFields,
          status: 'offline',
          cumulative_distance_meters: 0,
          last_pinged_at: lastKnownTime > 0 ? new Date(lastKnownTime).toISOString() : undefined,
          created_at: now.toISOString(),
          updated_at: now.toISOString(),
        };
      });

      // Intelligent Multi-Tier Fleet Priority Ranking:
      // Tier 1: Actively moving field staff (speed > 0.8 km/h or is_moving = true)
      // Tier 2: Field staff in transit with recorded displacement > 100m
      // Tier 3: Other field staff with live satellite ping
      // Tier 4: In-office staff (checked in via biometric / HQ geofence)
      // Tier 5: Idle / Standby staff with morning check-in
      // Tier 6: Offline / Awaiting shift punch
      // Tier 7: Clocked-out staff
      // Tier 8: Staff on approved leave
      const getPriorityScore = (emp: EmployeeLiveLocation): number => {
        if (emp.is_on_leave) return 0;
        if (emp.status === 'clocked_out') return 100;
        if (!emp.has_live_ping && emp.status === 'offline') return 200;
        if (!emp.has_live_ping && emp.status === 'idle') return 300;
        if (emp.is_in_office) return 500;
        if (emp.is_moving || (emp.speed || 0) > 0.8) {
          return 800 + Math.min(Math.round((emp.speed || 0) * 10), 100);
        }
        if ((emp.cumulative_distance_meters || 0) > 100) {
          return 700 + Math.min(Math.round(emp.cumulative_distance_meters / 100), 80);
        }
        return 600; // Live field staff with ping
      };

      mergedList.sort((a, b) => {
        const scoreA = getPriorityScore(a);
        const scoreB = getPriorityScore(b);
        if (scoreA !== scoreB) return scoreB - scoreA;
        // Within same tier, prioritize higher travel distance
        const distA = a.cumulative_distance_meters || 0;
        const distB = b.cumulative_distance_meters || 0;
        if (distA !== distB) return distB - distA;
        return (a.employee_code || '').localeCompare(b.employee_code || '');
      });

      return mergedList;
    } catch (err) {
      console.warn('[ShiftTrackingService] Error loading live locations:', err);
      return [];
    }
  }

  /**
   * Fetches chronological shift breadcrumb trail for an employee.
   * Merges telemetry trails with authoritative GPS punch waypoints.
   * Supports calendar date filtering for historical travel playback.
   */
  async getEmployeeTrails(
    employeeId: string,
    targetDate?: string,
    orgIdParam?: string,
    limit: number = 250
  ): Promise<EmployeeLocationTrail[]> {
    const orgId = orgIdParam || getActiveOrgId();
    if (!isSupabaseEnabled || !supabase) {
      return [];
    }

    try {
      let dayStart: Date;
      let dayEnd: Date;

      if (targetDate && targetDate.includes('-')) {
        const [year, month, day] = targetDate.split('-').map(Number);
        dayStart = new Date(year, month - 1, day, 0, 0, 0, 0);
        dayEnd = new Date(year, month - 1, day, 23, 59, 59, 999);
      } else {
        dayStart = new Date();
        dayStart.setHours(0, 0, 0, 0);
        dayEnd = new Date();
        dayEnd.setHours(23, 59, 59, 999);
      }

      const [trailRes, punchRes] = await Promise.all([
        supabase
          .from('employee_location_trails')
          .select('*')
          .eq('organization_id', orgId)
          .eq('employee_id', employeeId)
          .gte('recorded_at', dayStart.toISOString())
          .lte('recorded_at', dayEnd.toISOString())
          .order('recorded_at', { ascending: true })
          .limit(limit),
        supabase
          .from('attendance_punches')
          .select('id, organization_id, employee_id, punch_time, punch_type, latitude, longitude, accuracy_meters, created_at')
          .eq('organization_id', orgId)
          .eq('employee_id', employeeId)
          .gte('created_at', dayStart.toISOString())
          .lte('created_at', dayEnd.toISOString())
          .not('latitude', 'is', null)
          .order('created_at', { ascending: true }),
      ]);

      const trails = (trailRes.data || []) as EmployeeLocationTrail[];
      const punches = punchRes.data || [];

      if (punches.length > 0) {
        const punchWaypoints: EmployeeLocationTrail[] = punches.map((p: any) => ({
          id: `punch-wp-${p.id}`,
          organization_id: p.organization_id || orgId,
          employee_id: p.employee_id,
          latitude: Number(p.latitude),
          longitude: Number(p.longitude),
          accuracy: Number(p.accuracy_meters) || 10,
          speed: 0,
          displacement_meters: 0,
          cumulative_distance_meters: 0,
          recorded_at: p.punch_time || p.created_at,
          metadata: { is_punch: true, punch_type: p.punch_type }
        }));

        // Deduplicate against existing trail fixes within 15 meters
        const merged = [...trails];
        punchWaypoints.forEach((wp) => {
          const hasNearby = merged.some(
            (t) =>
              Math.abs(t.latitude - wp.latitude) < 0.00015 &&
              Math.abs(t.longitude - wp.longitude) < 0.00015
          );
          if (!hasNearby) {
            merged.push(wp);
          }
        });

        merged.sort((a, b) => new Date(a.recorded_at).getTime() - new Date(b.recorded_at).getTime());
        return merged;
      }

      return trails;
    } catch (err) {
      console.warn('[ShiftTrackingService] Trail fetch error:', err);
      return [];
    }
  }

  /**
   * Records a live GPS telemetry ping for an employee into Supabase
   */
  async recordLivePing(params: {
    employeeId: string;
    employeeName?: string;
    employeeCode?: string;
    departmentName?: string;
    latitude: number;
    longitude: number;
    accuracy?: number;
    speed?: number;
    batteryLevel?: number;
    isMoving?: boolean;
    orgIdParam?: string;
  }): Promise<boolean> {
    const orgId = params.orgIdParam || getActiveOrgId();
    if (!isSupabaseEnabled || !supabase) return false;

    const now = new Date().toISOString();
    try {
      // 1. Upsert live location
      const { error: liveErr } = await supabase.from('employee_live_locations').upsert({
        organization_id: orgId,
        employee_id: params.employeeId,
        employee_name: params.employeeName || 'Staff Member',
        employee_code: params.employeeCode,
        department_name: params.departmentName,
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: params.accuracy || 10,
        speed: params.speed || 0,
        battery_level: params.batteryLevel || 100,
        is_moving: params.isMoving || false,
        status: params.isMoving ? 'moving' : 'on_duty',
        last_pinged_at: now,
        updated_at: now,
      }, { onConflict: 'organization_id,employee_id' });

      if (liveErr) {
        console.error('[ShiftTrackingService] Live ping error:', liveErr);
        return false;
      }

      // 2. Insert waypoint into breadcrumb trails
      await supabase.from('employee_location_trails').insert({
        organization_id: orgId,
        employee_id: params.employeeId,
        latitude: params.latitude,
        longitude: params.longitude,
        accuracy: params.accuracy || 10,
        displacement_meters: params.isMoving ? 35 : 0,
        cumulative_distance_meters: params.isMoving ? 35 : 0,
        recorded_at: now,
        metadata: { source: 'device_ping', is_moving: params.isMoving || false }
      });

      return true;
    } catch (err) {
      console.error('[ShiftTrackingService] Error recording ping:', err);
      return false;
    }
  }

  /**
   * Pings an employee's device via silent high-priority FCM wake-up
   * to immediately acquire their current GPS location even when app is closed.
   */
  async pingEmployeeDevice(
    employeeId: string,
    orgIdParam?: string
  ): Promise<{ success: boolean; message: string }> {
    const orgId = orgIdParam || getActiveOrgId();
    if (!isSupabaseEnabled || !supabase) {
      return { success: false, message: 'Database connection offline' };
    }

    try {
      // 1. Dispatch high-priority silent background wake-up notification via send-push
      const { data, error } = await supabase.functions.invoke('send-push', {
        body: {
          employee_id: employeeId,
          silent: true,
          title: 'JOY PeopleHR System Wakeup',
          body: '',
          data: {
            action: 'FETCH_LOCATION',
            employee_id: employeeId,
            organization_id: orgId,
            silent: 'true',
            source: 'hr_portal_sync',
            timestamp: new Date().toISOString(),
          },
        },
      });

      if (!error && (data?.success || data?.sent > 0)) {
        return { success: true, message: 'High-priority GPS wake-up delivered to employee device' };
      }

      // 2. Fallback: Broadcast over Supabase Realtime channel
      const channel = supabase.channel(`device-wake-up-${employeeId}`);
      await channel.send({
        type: 'broadcast',
        event: 'FETCH_LOCATION',
        payload: { employee_id: employeeId, organization_id: orgId },
      });

      return { success: true, message: 'Wake-up command broadcasted to device' };
    } catch (err: any) {
      return { success: false, message: err?.message || 'Failed to ping device' };
    }
  }

  /**
   * Automatically wakes up multiple stale shift devices in parallel without manual HR clicks
   */
  async batchPingDevices(
    employeeIds: string[],
    orgIdParam?: string
  ): Promise<{ dispatched: number; total: number }> {
    if (!employeeIds || employeeIds.length === 0) return { dispatched: 0, total: 0 };
    const orgId = orgIdParam || getActiveOrgId();
    let dispatched = 0;
    await Promise.allSettled(
      employeeIds.map(async (empId) => {
        const res = await this.pingEmployeeDevice(empId, orgId);
        if (res.success) dispatched++;
      })
    );
    return { dispatched, total: employeeIds.length };
  }

  /**
   * Subscribes to Realtime updates on employee_live_locations
   */
  subscribeLiveUpdates(
    orgIdParam: string,
    onData: (payload: any) => void
  ): () => void {
    if (!isSupabaseEnabled || !supabase) {
      return () => {};
    }

    const orgId = orgIdParam || getActiveOrgId();
    const channelName = `emp-tracking-${orgId}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'employee_live_locations',
          filter: `organization_id=eq.${orgId}`,
        },
        (payload) => {
          onData(payload);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'attendance_punches',
          filter: `organization_id=eq.${orgId}`,
        },
        (payload) => {
          onData(payload);
        }
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'employee_device_tokens',
          filter: `organization_id=eq.${orgId}`,
        },
        (payload) => {
          onData(payload);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }

  /**
   * Subscribes to Realtime inserts on employee_location_trails
   */
  subscribeTrailUpdates(
    orgIdParam: string,
    onTrail: (newTrail: EmployeeLocationTrail) => void
  ): () => void {
    if (!isSupabaseEnabled || !supabase) {
      return () => {};
    }

    const orgId = orgIdParam || getActiveOrgId();
    const channelName = `emp-trails-${orgId}-${Date.now()}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'employee_location_trails',
          filter: `organization_id=eq.${orgId}`,
        },
        (payload) => {
          if (payload.new) {
            onTrail(payload.new as EmployeeLocationTrail);
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }
}

export const shiftTrackingService = new ShiftTrackingService();

