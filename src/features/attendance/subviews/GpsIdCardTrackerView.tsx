// src/features/attendance/subviews/GpsIdCardTrackerView.tsx
// ============================================================================
// Joy PeopleHR — GPS ID Cards (FleetTrack Live Tracker)
// Dedicated real-time map & SIM/Device status dashboard for employee GPS ID
// cards (e.g., Irfan — JCS-031 Dubai Coordinator).
// ============================================================================

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Clock,
  Copy,
  CreditCard,
  ExternalLink,
  Globe,
  Gauge,
  MapPin,
  Navigation,
  Power,
  Radio,
  RefreshCw,
  Satellite,
  Search,
  Settings,
  ShieldCheck,
  Signal,
  SignalZero,
  UserCheck,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { useTenant } from '../../../hooks/useTenant';
import { getGoogleMaps } from '../../../services/location/googleMapsService';
import {
  GpsCardAssignment,
  GpsCardCategory,
  GpsCardTelemetry,
  fetchLiveGpsIdCards,
  loadFleetTrackConfig,
  loadGpsCardAssignments,
  removeGpsCardAssignment,
  saveFleetTrackConfig,
  saveGpsCardAssignment,
} from '../../../services/location/fleetTrackService';

interface SimpleEmployee {
  id: string;
  employee_code: string;
  display_name: string;
  first_name?: string;
  last_name?: string;
}

const REFRESH_INTERVAL_SEC = 30;

function statusColors(category: GpsCardCategory) {
  switch (category) {
    case 'MOVING':
      return {
        bg: 'bg-emerald-50',
        text: 'text-emerald-700',
        border: 'border-emerald-200',
        dot: 'bg-emerald-500',
        hex: '#10b981',
        label: 'Moving',
      };
    case 'IDLE':
      return {
        bg: 'bg-amber-50',
        text: 'text-amber-700',
        border: 'border-amber-200',
        dot: 'bg-amber-500',
        hex: '#f59e0b',
        label: 'Idle',
      };
    case 'PARKED':
      return {
        bg: 'bg-sky-50',
        text: 'text-sky-700',
        border: 'border-sky-200',
        dot: 'bg-sky-500',
        hex: '#0284c7',
        label: 'Parked',
      };
    case 'NODATA':
    default:
      return {
        bg: 'bg-rose-50',
        text: 'text-rose-700',
        border: 'border-rose-200',
        dot: 'bg-rose-500',
        hex: '#e11d48',
        label: 'No Data / Offline',
      };
  }
}

export interface GpsIdCardTrackerViewProps {
  onOpenEmployeeProfile?: (employeeId: string) => void;
}

export const GpsIdCardTrackerView: React.FC<GpsIdCardTrackerViewProps> = ({
  onOpenEmployeeProfile,
}) => {
  const { organization, activeLegalEntity } = useTenant();
  const activeOrgId = organization?.id || activeLegalEntity?.organization_id || '';
  const [devices, setDevices] = useState<GpsCardTelemetry[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string | null>(null);
  const [assignments, setAssignments] = useState<Record<string, GpsCardAssignment>>(() =>
    loadGpsCardAssignments()
  );
  const [employees, setEmployees] = useState<SimpleEmployee[]>([]);

  const [filter, setFilter] = useState<'ALL' | GpsCardCategory>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastFetchedAt, setLastFetchedAt] = useState<number | null>(null);

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState(REFRESH_INTERVAL_SEC);
  const [mapType, setMapType] = useState<'roadmap' | 'satellite'>('roadmap');
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Assign Employee modal
  const [assignModalDevice, setAssignModalDevice] = useState<GpsCardTelemetry | null>(null);
  const [assignEmpId, setAssignEmpId] = useState('');
  const [assignLocationLabel, setAssignLocationLabel] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  // API Settings modal
  const [showSettings, setShowSettings] = useState(false);
  const savedCfg = useMemo(() => loadFleetTrackConfig(), []);
  const [cfgBaseUrl, setCfgBaseUrl] = useState(
    savedCfg.baseUrl || 'https://app.gpstrack.in/api/get_current_data'
  );
  const [cfgEmail, setCfgEmail] = useState(savedCfg.email || 'info@joycorporatesolutions.com');
  const [cfgToken, setCfgToken] = useState(savedCfg.token || '');

  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<any>(null);
  const markersRef = useRef<Map<string, any>>(new Map());

  // Load employees for assignment dropdown
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        let query = supabase
          .from('employees')
          .select('id, employee_code, display_name, first_name, last_name')
          .eq('employment_status', 'ACTIVE')
          .order('employee_code', { ascending: true });
        if (activeOrgId) {
          query = query.eq('organization_id', activeOrgId);
        }
        const { data } = await query;
        if (active && Array.isArray(data)) {
          setEmployees(data);
        }
      } catch {
        // silent fail, user can still view live map
      }
    })();
    return () => {
      active = false;
    };
  }, [activeOrgId]);

  // Fetch live FleetTrack telemetry
  const loadData = useCallback(async (isManual = false) => {
    if (isManual) setRefreshing(true);
    setError(null);
    try {
      const result = await fetchLiveGpsIdCards();
      setDevices(result.devices);
      setLastFetchedAt(result.fetchedAt);
      setCountdown(REFRESH_INTERVAL_SEC);
      setSelectedDeviceId((prev) => {
        if (prev && result.devices.some((d) => d.deviceId === prev)) return prev;
        return result.devices[0]?.deviceId || null;
      });
    } catch (err: any) {
      setError(err?.message || 'Unable to load live GPS ID card data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData(false);
  }, [loadData]);

  // Auto-refresh timer
  useEffect(() => {
    if (!autoRefresh) return;
    const timer = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          loadData(false);
          return REFRESH_INTERVAL_SEC;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [autoRefresh, loadData]);

  // Filtered list
  const filteredDevices = useMemo(() => {
    return devices.filter((d) => {
      if (filter !== 'ALL' && d.category !== filter) return false;
      const q = searchQuery.trim().toLowerCase();
      if (!q) return true;
      const assign = assignments[d.deviceId];
      return (
        d.regNo?.toLowerCase().includes(q) ||
        d.deviceId?.toLowerCase().includes(q) ||
        d.address?.toLowerCase().includes(q) ||
        assign?.employeeName?.toLowerCase().includes(q) ||
        assign?.employeeCode?.toLowerCase().includes(q)
      );
    });
  }, [devices, filter, searchQuery, assignments]);

  const counts = useMemo(() => {
    const c = { ALL: devices.length, MOVING: 0, IDLE: 0, PARKED: 0, NODATA: 0 };
    devices.forEach((d) => {
      c[d.category] = (c[d.category] || 0) + 1;
    });
    return c;
  }, [devices]);

  const selectedDevice = useMemo(
    () => devices.find((d) => d.deviceId === selectedDeviceId) || devices[0] || null,
    [devices, selectedDeviceId]
  );

  // Initialize Google Map
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const google = await getGoogleMaps();
        if (cancelled || !mapContainerRef.current) return;
        if (!mapInstanceRef.current) {
          const initialCenter = selectedDevice
            ? { lat: selectedDevice.latitude, lng: selectedDevice.longitude }
            : { lat: 25.2048, lng: 55.2708 }; // Dubai default fallback
          mapInstanceRef.current = new google.maps.Map(mapContainerRef.current, {
            center: initialCenter,
            zoom: 14,
            mapTypeId: mapType,
            streetViewControl: false,
            fullscreenControl: true,
            mapTypeControl: false,
            zoomControl: true,
          });
        }
        setMapReady(true);
        setMapError(null);
      } catch (err: any) {
        if (!cancelled) {
          setMapError(err?.message || 'Google Maps failed to load');
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Sync map type toggle
  useEffect(() => {
    if (mapInstanceRef.current && mapReady) {
      mapInstanceRef.current.setMapTypeId(mapType);
    }
  }, [mapType, mapReady]);

  // Update markers whenever devices or assignments change
  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current || !window.google?.maps) return;
    const google = window.google;
    const map = mapInstanceRef.current;

    // Clear old markers not in devices
    const activeIds = new Set(devices.map((d) => d.deviceId));
    markersRef.current.forEach((marker, id) => {
      if (!activeIds.has(id)) {
        marker.setMap(null);
        markersRef.current.delete(id);
      }
    });

    devices.forEach((device) => {
      const col = statusColors(device.category);
      const assign = assignments[device.deviceId];
      const label = assign?.employeeName || device.regNo;
      const isSelected = selectedDevice?.deviceId === device.deviceId;
      const pos = { lat: device.latitude, lng: device.longitude };

      const svgIcon = {
        path: google.maps.SymbolPath.CIRCLE,
        fillColor: col.hex,
        fillOpacity: 1,
        strokeColor: '#ffffff',
        strokeWeight: isSelected ? 4 : 2.5,
        scale: isSelected ? 12 : 9,
      };

      const existing = markersRef.current.get(device.deviceId);
      if (existing) {
        existing.setPosition(pos);
        existing.setIcon(svgIcon);
        existing.setTitle(`${label} (${device.deviceId}) — ${col.label}`);
        existing.setZIndex(isSelected ? 100 : 10);
      } else {
        const marker = new google.maps.Marker({
          position: pos,
          map,
          icon: svgIcon,
          title: `${label} (${device.deviceId}) — ${col.label}`,
          label: {
            text: label,
            color: '#0f172a',
            fontWeight: '700',
            fontSize: '12px',
          },
          zIndex: isSelected ? 100 : 10,
        });
        marker.addListener('click', () => {
          setSelectedDeviceId(device.deviceId);
        });
        markersRef.current.set(device.deviceId, marker);
      }
    });
  }, [devices, assignments, mapReady, selectedDevice?.deviceId]);

  // Pan to selected device
  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current || !selectedDevice) return;
    if (Number.isFinite(selectedDevice.latitude) && Number.isFinite(selectedDevice.longitude)) {
      mapInstanceRef.current.panTo({
        lat: selectedDevice.latitude,
        lng: selectedDevice.longitude,
      });
    }
  }, [selectedDevice?.deviceId, mapReady]);

  const handleCopyCoords = (device: GpsCardTelemetry) => {
    const text = `${device.latitude}, ${device.longitude}`;
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(device.deviceId);
    window.setTimeout(() => setCopiedId(null), 1500);
  };

  const handleOpenAssign = (device: GpsCardTelemetry) => {
    const existing = assignments[device.deviceId];
    setAssignModalDevice(device);
    setAssignEmpId(existing?.employeeId || '');
    setAssignLocationLabel(existing?.locationLabel || 'Dubai Field Operations');
    setAssignNotes(existing?.notes || '');
  };

  const handleSaveAssign = () => {
    if (!assignModalDevice) return;
    if (!assignEmpId) {
      setAssignments(removeGpsCardAssignment(assignModalDevice.deviceId));
      setAssignModalDevice(null);
      return;
    }
    const emp = employees.find((e) => e.id === assignEmpId);
    if (!emp) return;
    const updated = saveGpsCardAssignment({
      deviceId: assignModalDevice.deviceId,
      employeeId: emp.id,
      employeeCode: emp.employee_code,
      employeeName: emp.display_name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim(),
      locationLabel: assignLocationLabel.trim() || undefined,
      notes: assignNotes.trim() || undefined,
    });
    setAssignments(updated);
    setAssignModalDevice(null);
  };

  const handleSaveSettings = () => {
    saveFleetTrackConfig({
      baseUrl: cfgBaseUrl.trim(),
      email: cfgEmail.trim(),
      token: cfgToken.trim(),
    });
    setShowSettings(false);
    loadData(true);
  };

  const selectedAssign = selectedDevice ? assignments[selectedDevice.deviceId] : undefined;
  const selectedCol = selectedDevice ? statusColors(selectedDevice.category) : null;

  return (
    <div className="space-y-4 pb-8">
      {/* Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-blue-600 text-white shadow-sm">
            <CreditCard className="h-5 w-5" />
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-lg font-semibold text-slate-900">GPS ID Cards</h1>
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700 border border-indigo-100">
                <Radio className="h-3 w-3" /> FleetTrack Live
              </span>
              {autoRefresh && (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-medium text-emerald-700 border border-emerald-100">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
                  Sync in {countdown}s
                </span>
              )}
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Real-time SIM &amp; GPS tracking for wearable employee ID cards (Dubai / Global roaming)
              {lastFetchedAt ? ` • Last synced ${new Date(lastFetchedAt).toLocaleTimeString()}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setAutoRefresh((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
              autoRefresh
                ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            {autoRefresh ? 'Auto-Sync ON' : 'Auto-Sync OFF'}
          </button>
          <button
            type="button"
            onClick={() => loadData(true)}
            disabled={refreshing}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => setShowSettings(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Settings className="h-3.5 w-3.5" />
            API Feed
          </button>
        </div>
      </div>

      {/* Error banner */}
      {error && (
        <div className="flex items-center gap-2.5 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadData(true)}
            className="ml-auto rounded-md bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700"
          >
            Retry
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total GPS ID Cards</span>
            <CreditCard className="h-4 w-4 text-indigo-500" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-slate-900">{counts.ALL}</div>
        </div>
        <div className="rounded-xl border border-emerald-100 bg-emerald-50/40 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-emerald-700">
            <span>Online &amp; Moving</span>
            <Navigation className="h-4 w-4 text-emerald-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-emerald-700">{counts.MOVING}</div>
        </div>
        <div className="rounded-xl border border-amber-100 bg-amber-50/40 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-amber-700">
            <span>Idle / Parked</span>
            <Clock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-amber-700">
            {counts.IDLE + counts.PARKED}
          </div>
        </div>
        <div className="rounded-xl border border-rose-100 bg-rose-50/40 p-3.5 shadow-sm">
          <div className="flex items-center justify-between text-xs text-rose-700">
            <span>No Data / Offline</span>
            <WifiOff className="h-4 w-4 text-rose-600" />
          </div>
          <div className="mt-1.5 text-2xl font-bold text-rose-700">{counts.NODATA}</div>
        </div>
      </div>

      {/* Main Split View */}
      <div className="grid grid-cols-1 gap-4 xl:grid-cols-12">
        {/* Left: Device List */}
        <div className="flex flex-col rounded-2xl border border-slate-200 bg-white shadow-sm xl:col-span-4 overflow-hidden">
          <div className="border-b border-slate-100 p-3 space-y-2.5">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search employee, tag, IMEI, address..."
                className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs text-slate-800 placeholder-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {(['ALL', 'MOVING', 'IDLE', 'PARKED', 'NODATA'] as const).map((tab) => {
                const active = filter === tab;
                const label =
                  tab === 'ALL'
                    ? 'All'
                    : tab === 'NODATA'
                    ? 'NoData'
                    : tab.charAt(0) + tab.slice(1).toLowerCase();
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setFilter(tab)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium transition ${
                      active
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {label} ({counts[tab]})
                  </button>
                );
              })}
            </div>
          </div>

          <div className="max-h-[580px] divide-y divide-slate-100 overflow-y-auto">
            {loading && devices.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-xs text-slate-500">
                <RefreshCw className="mb-2 h-5 w-5 animate-spin text-indigo-500" />
                Connecting to FleetTrack live feed...
              </div>
            ) : filteredDevices.length === 0 ? (
              <div className="py-16 text-center text-xs text-slate-500">
                No GPS ID cards match this filter.
              </div>
            ) : (
              filteredDevices.map((device) => {
                const col = statusColors(device.category);
                const assign = assignments[device.deviceId];
                const isSelected = selectedDevice?.deviceId === device.deviceId;
                return (
                  <div
                    key={device.deviceId}
                    onClick={() => setSelectedDeviceId(device.deviceId)}
                    className={`cursor-pointer p-3.5 transition ${
                      isSelected ? 'bg-indigo-50/60 border-l-4 border-l-indigo-600' : 'hover:bg-slate-50 border-l-4 border-l-transparent'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="text-sm font-semibold text-slate-900">
                            {device.regNo}{' '}
                            <span className="text-xs font-medium text-slate-400">
                              {device.vehicleType}
                            </span>
                          </span>
                        </div>
                        {assign ? (
                          <div className="mt-1 flex items-center gap-1.5 text-xs font-medium text-indigo-700">
                            <UserCheck className="h-3.5 w-3.5" />
                            <span>
                              {assign.employeeName} ({assign.employeeCode})
                            </span>
                          </div>
                        ) : (
                          <div className="mt-1 text-[11px] text-slate-400">
                            Unassigned • IMEI {device.deviceId}
                          </div>
                        )}
                      </div>

                      <span
                        className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold uppercase ${col.bg} ${col.text} ${col.border}`}
                      >
                        <span className={`h-1.5 w-1.5 rounded-full ${col.dot}`} />
                        {col.label}
                      </span>
                    </div>

                    <div className="mt-2 flex items-start gap-1.5 text-[11px] text-slate-600">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                      <span className="line-clamp-2">{device.address || `${device.latitude}, ${device.longitude}`}</span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span
                        className={`inline-flex items-center gap-1 font-medium ${
                          device.category === 'NODATA' ? 'text-rose-600' : 'text-emerald-700'
                        }`}
                      >
                        {device.category === 'NODATA' ? (
                          <SignalZero className="h-3.5 w-3.5" />
                        ) : (
                          <Signal className="h-3.5 w-3.5" />
                        )}
                        {device.offlineDurationText}
                      </span>

                      <div className="flex items-center gap-2.5 text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Power className="h-3 w-3" /> {device.status}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <Gauge className="h-3 w-3" /> {Math.round(device.odoDistance || 0).toLocaleString()} km
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleOpenAssign(device);
                          }}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-0.5 text-[10px] font-medium text-slate-700 hover:bg-slate-100"
                        >
                          <UserPlus className="h-3 w-3" />
                          {assign ? 'Reassign' : 'Assign'}
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Interactive Map + Telemetry Diagnostics */}
        <div className="flex flex-col gap-4 xl:col-span-8">
          <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm">
            <div ref={mapContainerRef} className="h-full w-full" />

            {/* Map Type Toggle */}
            <div className="absolute right-3 top-3 flex overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
              <button
                type="button"
                onClick={() => setMapType('roadmap')}
                className={`px-2.5 py-1.5 text-xs font-medium transition ${
                  mapType === 'roadmap' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                Map
              </button>
              <button
                type="button"
                onClick={() => setMapType('satellite')}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition ${
                  mapType === 'satellite' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
                }`}
              >
                <Satellite className="h-3.5 w-3.5" /> Satellite
              </button>
            </div>

            {mapError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center bg-slate-50/95 p-6 text-center">
                <MapPin className="mb-2 h-8 w-8 text-slate-400" />
                <p className="text-sm font-medium text-slate-700">{mapError}</p>
                {selectedDevice && (
                  <a
                    href={`https://www.google.com/maps?q=${selectedDevice.latitude},${selectedDevice.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    Open Last Coordinates in Google Maps <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Selected Device & SIM Diagnostic Panel */}
          {selectedDevice && selectedCol && (
            <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm space-y-4">
              {/* Diagnostic Banner */}
              <div
                className={`flex flex-col gap-2 rounded-xl border p-3.5 sm:flex-row sm:items-center sm:justify-between ${selectedCol.bg} ${selectedCol.border}`}
              >
                <div className="flex items-start gap-2.5">
                  {selectedDevice.category === 'NODATA' ? (
                    <WifiOff className={`mt-0.5 h-5 w-5 shrink-0 ${selectedCol.text}`} />
                  ) : (
                    <Wifi className={`mt-0.5 h-5 w-5 shrink-0 ${selectedCol.text}`} />
                  )}
                  <div>
                    <div className={`text-sm font-semibold ${selectedCol.text}`}>
                      {selectedDevice.diagnosticTitle}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-700">{selectedDevice.diagnosticDetail}</p>
                  </div>
                </div>
                <span className={`shrink-0 rounded-full bg-white px-3 py-1 text-xs font-semibold shadow-sm ${selectedCol.text}`}>
                  Last Ping: {selectedDevice.offlineDurationText}
                </span>
              </div>

              {/* Detail Grid */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Assigned Employee</div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {selectedAssign ? (
                      <button
                        type="button"
                        onClick={() =>
                          selectedAssign.employeeId &&
                          onOpenEmployeeProfile?.(selectedAssign.employeeId)
                        }
                        className="text-left text-indigo-700 hover:underline"
                      >
                        {selectedAssign.employeeName} ({selectedAssign.employeeCode})
                      </button>
                    ) : (
                      <span className="text-slate-400">Not assigned</span>
                    )}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {selectedAssign?.designation || selectedDevice.regNo}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <div className="text-[11px] text-slate-500">Device Power / Ignition</div>
                  <div className="mt-1 flex items-center gap-2 text-sm font-semibold text-slate-900">
                    <Power
                      className={`h-4 w-4 ${
                        selectedDevice.status === 'ON' ? 'text-emerald-600' : 'text-rose-500'
                      }`}
                    />
                    Power: {selectedDevice.status} • Ign: {selectedDevice.ignitionStatus}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    IMEI: {selectedDevice.deviceId}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center gap-1 text-[11px] text-slate-500">
                    <Globe className="h-3 w-3" /> Last Ping (Dubai GST)
                  </div>
                  <div className="mt-1 text-xs font-semibold text-slate-900">
                    {selectedDevice.lastPingDubai}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    IST: {selectedDevice.lastPingIndia}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-100 bg-slate-50 p-3">
                  <div className="flex items-center gap-1 text-[11px] text-slate-500">
                    <ShieldCheck className="h-3 w-3" /> SIM / Plan Validity
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-900">
                    {selectedDevice.expiryDate || '—'}
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-500">
                    {selectedDevice.daysUntilExpiry !== null
                      ? `${selectedDevice.daysUntilExpiry} days remaining`
                      : `Onboarded ${selectedDevice.onboardDate || '—'}`}
                  </div>
                </div>
              </div>

              {/* Coordinates + Actions */}
              <div className="flex flex-col gap-2 border-t border-slate-100 pt-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-xs text-slate-600">
                  <span className="font-medium text-slate-800">Coordinates:</span>{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">
                    {selectedDevice.latitude.toFixed(6)}, {selectedDevice.longitude.toFixed(6)}
                  </code>{' '}
                  • <span className="font-medium text-slate-800">Speed:</span> {selectedDevice.speed} km/h •{' '}
                  <span className="font-medium text-slate-800">Odometer:</span>{' '}
                  {selectedDevice.odoDistance.toFixed(1)} km
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCopyCoords(selectedDevice)}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    {copiedId === selectedDevice.deviceId ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-600" /> Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" /> Copy Coords
                      </>
                    )}
                  </button>
                  <a
                    href={`https://www.google.com/maps?q=${selectedDevice.latitude},${selectedDevice.longitude}`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    Open in Google Maps <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Assign Employee Modal */}
      {assignModalDevice && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">
                Assign GPS ID Card — {assignModalDevice.regNo}
              </h2>
              <button
                type="button"
                onClick={() => setAssignModalDevice(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">IMEI / Device ID: {assignModalDevice.deviceId}</p>

            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Employee</label>
                <select
                  value={assignEmpId}
                  onChange={(e) => setAssignEmpId(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
                >
                  <option value="">— Unassigned —</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.employee_code} — {emp.display_name || emp.first_name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Location / Label</label>
                <input
                  type="text"
                  value={assignLocationLabel}
                  onChange={(e) => setAssignLocationLabel(e.target.value)}
                  placeholder="e.g., Dubai Field Operations"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Notes</label>
                <input
                  type="text"
                  value={assignNotes}
                  onChange={(e) => setAssignNotes(e.target.value)}
                  placeholder="Optional SIM / device notes"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-indigo-400 focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setAssignModalDevice(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveAssign}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Save Assignment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* API Settings Modal */}
      {showSettings && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900">FleetTrack API Feed Settings</h2>
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-slate-500">
              Leave token blank to use the server-configured default FleetTrack credentials.
            </p>
            <div className="mt-4 space-y-3">
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">API Base URL</label>
                <input
                  type="text"
                  value={cfgBaseUrl}
                  onChange={(e) => setCfgBaseUrl(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">Account Email</label>
                <input
                  type="email"
                  value={cfgEmail}
                  onChange={(e) => setCfgEmail(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
              <div>
                <label className="mb-1 block text-xs font-medium text-slate-700">API Token (Optional Override)</label>
                <input
                  type="password"
                  value={cfgToken}
                  onChange={(e) => setCfgToken(e.target.value)}
                  placeholder="Using server default token"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-indigo-400 focus:outline-none"
                />
              </div>
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSettings(false)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveSettings}
                className="rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-700"
              >
                Save &amp; Sync Now
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
