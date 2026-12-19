import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  MapPin,
  Crosshair,
  Smartphone,
  Navigation,
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  Plus,
  RefreshCw,
  Search,
  Building,
  Building2,
  Factory,
  Radio,
  CheckCircle,
  XCircle,
  AlertCircle,
  Lock,
  Compass,
  Locate,
  Trash2,
  ExternalLink,
  Layers,
  Map as MapIcon,
  ZoomIn,
  ZoomOut,
  Globe,
  SearchCheck,
  Link as LinkIcon,
  Sparkles,
  Users,
  UserCheck,
  Shield,
  Car,
} from 'lucide-react';
import { FieldTravelKmFareTab } from './FieldTravelKmFareTab';
import { MobilePunchPolicyView } from './MobilePunchPolicyView';
import { cn } from '../../../lib/utils';
import { useToast } from '../../../components/ui/Toast';
import { useTenant } from '../../../hooks/useTenant';
import { canUseFeature } from '../../../services/tenant/featureEntitlementService';
import {
  workLocationService,
  WorkLocation,
  AttendanceLocationEvent,
  EmployeeWorkLocationAssignment,
  parseGoogleMapsInput,
} from '../../../services/location/workLocationService';
import { mobileAttendanceClientService, MobileGpsEvidence } from '../../../services/attendance/mobileAttendanceClientService';
import { api } from '../../../services/api';
import { hrEventBus } from '../../../services/hrEventBus';
import { Button } from '../../../components/ui/Button';
import { Badge } from '../../../components/ui/Badge';
import { LiveShiftTrackingView } from './LiveShiftTrackingView';
import { supabase, isSupabaseEnabled } from '../../../lib/supabase';

export interface GpsMobileChannelViewProps {
  currentTab?: string;
  onNavigateSubPath?: (path: string) => void;
  onOpenEmployeeProfile?: (empId: string) => void;
}

export const GpsMobileChannelView: React.FC<GpsMobileChannelViewProps> = ({
  currentTab = 'gps',
  onNavigateSubPath,
  onOpenEmployeeProfile,
}) => {
  const { showToast } = useToast();
  const [activeSubTab, setActiveSubTab] = useState<'attendance' | 'geofences' | 'mapping' | 'mobile' | 'logs' | 'exceptions' | 'tracking' | 'travel-fare'>(() => {
    // 1. Explicit currentTab route prop takes top priority
    if (currentTab === 'travel-fare' || currentTab === 'gps-travel-fare') return 'travel-fare';
    if (currentTab === 'tracking' || currentTab === 'live-tracking' || currentTab === 'shift-tracking') return 'tracking';
    if (currentTab === 'geofences') return 'geofences';
    if (currentTab === 'staff-mapping') return 'mapping';
    if (currentTab === 'mobile-clocking') return 'mobile';
    if (currentTab === 'location-logs') return 'logs';
    if (currentTab === 'location-exceptions') return 'exceptions';

    // 2. URL search parameter fallback for generic /biometric/gps routes
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const sub = sp.get('subTab') || sp.get('tab');
      if (sub === 'tracking' || sub === 'live-tracking' || sub === 'shift-tracking') return 'tracking';
      if (sub === 'travel-fare' || sub === 'travel' || sub === 'fare' || sub === 'km-fare' || sub === 'gps-travel-fare') return 'travel-fare';
      if (sub === 'geofences') return 'geofences';
      if (sub === 'staff-mapping' || sub === 'mapping') return 'mapping';
      if (sub === 'mobile-clocking' || sub === 'mobile') return 'mobile';
      if (sub === 'location-logs' || sub === 'logs') return 'logs';
      if (sub === 'location-exceptions' || sub === 'exceptions') return 'exceptions';
    }

    return 'attendance';
  });

  useEffect(() => {
    // 1. Direct priority: If route prop explicitly specifies a sub-tab, honor it immediately
    if (currentTab === 'travel-fare' || currentTab === 'gps-travel-fare') {
      setActiveSubTab('travel-fare');
      if (typeof window !== 'undefined' && window.location.search.includes('subTab=tracking')) {
        const url = new URL(window.location.href);
        url.searchParams.delete('subTab');
        window.history.replaceState({}, '', url.pathname + (url.searchParams.toString() ? `?${url.searchParams.toString()}` : ''));
      }
      return;
    }
    if (currentTab === 'tracking' || currentTab === 'live-tracking' || currentTab === 'shift-tracking') {
      setActiveSubTab('tracking');
      return;
    }
    if (currentTab === 'geofences') {
      setActiveSubTab('geofences');
      return;
    }
    if (currentTab === 'staff-mapping') {
      setActiveSubTab('mapping');
      return;
    }
    if (currentTab === 'mobile-clocking') {
      setActiveSubTab('mobile');
      return;
    }
    if (currentTab === 'location-logs') {
      setActiveSubTab('logs');
      return;
    }
    if (currentTab === 'location-exceptions') {
      setActiveSubTab('exceptions');
      return;
    }

    // 2. Query param fallback for generic /biometric/gps
    if (typeof window !== 'undefined') {
      const sp = new URLSearchParams(window.location.search);
      const sub = sp.get('subTab') || sp.get('tab');
      if (sub === 'tracking' || sub === 'live-tracking' || sub === 'shift-tracking') {
        setActiveSubTab('tracking');
        return;
      }
      if (sub === 'travel-fare' || sub === 'travel' || sub === 'fare' || sub === 'km-fare' || sub === 'gps-travel-fare') {
        setActiveSubTab('travel-fare');
        return;
      }
      if (sub === 'geofences') {
        setActiveSubTab('geofences');
        return;
      }
      if (sub === 'staff-mapping' || sub === 'mapping') {
        setActiveSubTab('mapping');
        return;
      }
      if (sub === 'mobile-clocking' || sub === 'mobile') {
        setActiveSubTab('mobile');
        return;
      }
      if (sub === 'location-logs' || sub === 'logs') {
        setActiveSubTab('logs');
        return;
      }
      if (sub === 'location-exceptions' || sub === 'exceptions') {
        setActiveSubTab('exceptions');
        return;
      }
    }

    if (currentTab === 'gps' || currentTab === 'gps-attendance') setActiveSubTab('attendance');
  }, [currentTab]);

  const { organization, activeCompany } = useTenant();
  const currentOrgId = organization?.id || activeCompany?.organization_id || (typeof window !== 'undefined' ? (localStorage.getItem('workforce_active_org_id') || localStorage.getItem('joy_active_tenant_id')) : '');

  // Master Data - initialized synchronously from tenant store
  const [locations, setLocations] = useState<WorkLocation[]>(() => {
    try {
      return currentOrgId ? workLocationService.getLocations(currentOrgId) : [];
    } catch {
      return [];
    }
  });
  const [locationEvents, setLocationEvents] = useState<AttendanceLocationEvent[]>(() => {
    try {
      return workLocationService.getLocationEvents();
    } catch {
      return [];
    }
  });
  const [employees, setEmployees] = useState<any[]>([]);
  const [departments, setDepartments] = useState<any[]>(() => {
    try {
      return api.getDepartmentsSync();
    } catch {
      return [];
    }
  });

  const deptMap = useMemo(() => {
    const map = new Map<string, string>();
    departments.forEach((d: any) => {
      if (d?.id && d?.name) map.set(String(d.id).toLowerCase().trim(), String(d.name).trim());
    });
    return map;
  }, [departments]);

  const getEmpDepartmentName = useCallback((emp: any) => {
    if (!emp) return '';
    const dId = String(emp.department_id || emp.employment?.department_id || '').toLowerCase().trim();
    if (dId && deptMap.has(dId)) {
      return deptMap.get(dId)!;
    }
    return (emp.department_name || emp.department || emp.employment?.department_name || '').trim();
  }, [deptMap]);

  const [assignments, setAssignments] = useState<EmployeeWorkLocationAssignment[]>(() => {
    try {
      return workLocationService.getAllAssignments();
    } catch {
      return [];
    }
  });

  // Google Maps State
  const [mapType, setMapType] = useState<'m' | 'k' | 'h'>('m'); // m = roadmap, k = satellite, h = hybrid
  const [mapZoom, setMapZoom] = useState<number>(17);

  // Geofence Location Modal State
  const [isEditingLocation, setIsEditingLocation] = useState(false);
  const [selectedLocation, setSelectedLocation] = useState<Partial<WorkLocation> | null>(null);
  const [isDetectingModalGps, setIsDetectingModalGps] = useState(false);
  const [googleMapsUrlInput, setGoogleMapsUrlInput] = useState('');
  const [isProcessingGmapsLink, setIsProcessingGmapsLink] = useState(false);
  const [modalMapType, setModalMapType] = useState<'m' | 'k'>('m');
  const [isSavingLocation, setIsSavingLocation] = useState(false);

  // Employee Mapping Modal State
  const [isMappingEmployee, setIsMappingEmployee] = useState(false);
  const [selectedEmpForMapping, setSelectedEmpForMapping] = useState<any | null>(null);
  const [mappedLocationIds, setMappedLocationIds] = useState<string[]>([]);
  const [primaryLocationId, setPrimaryLocationId] = useState<string>('');
  const [isSavingMapping, setIsSavingMapping] = useState(false);

  // Live Real-Time Hardware GPS State
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [selectedTargetLocId, setSelectedTargetLocId] = useState<string>('');
  const [liveGps, setLiveGps] = useState<MobileGpsEvidence | null>(null);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [isAcquiringGps, setIsAcquiringGps] = useState<boolean>(false);
  const [isPunching, setIsPunching] = useState<boolean>(false);

  // Load Real Data
  // Load Real Database Data
  const loadData = useCallback(async () => {
    try {
      const activeOrgId = await workLocationService.resolveActiveOrgId(currentOrgId);
      const [locs, asgns] = await Promise.all([
        workLocationService.fetchLocationsFromDb(activeOrgId),
        workLocationService.fetchAssignmentsFromDb(activeOrgId),
      ]);
      setLocations(locs);
      setAssignments(asgns);
      if (locs.length > 0) {
        setSelectedTargetLocId((prev) => prev || locs[0].id);
      } else {
        setSelectedTargetLocId('');
      }
    } catch {
      const fallback = workLocationService.getLocations(currentOrgId);
      setLocations(fallback);
      setAssignments(workLocationService.getAllAssignments(currentOrgId));
      if (fallback.length > 0) {
        setSelectedTargetLocId((prev) => prev || fallback[0].id);
      }
    }

    workLocationService.fetchLiveAttendanceLocationEvents(currentOrgId).then((liveEvts) => {
      setLocationEvents(liveEvts);
    }).catch(() => {
      setLocationEvents(workLocationService.getLocationEvents(currentOrgId));
    });

    api.getDepartments(activeCompany?.id).then((depts) => {
      if (depts && depts.length > 0) {
        setDepartments(depts);
      }
    }).catch(() => []);

    api.getEmployees(currentOrgId ? { organizationId: currentOrgId } : undefined).then((emps) => {
      setEmployees(emps);
      if (emps && emps.length > 0) {
        setSelectedEmployeeId((prev) => prev || emps[0].id);
      }
    }).catch(() => []);
  }, [currentOrgId, activeCompany?.id]);

  // Acquire Real Hardware GPS Coordinates
  const fetchLiveHardwareGps = useCallback(async () => {
    setIsAcquiringGps(true);
    setGpsError(null);
    try {
      const pos = await mobileAttendanceClientService.getCurrentPosition();
      setLiveGps(pos);
    } catch (err: any) {
      setGpsError(err.message || 'Unable to acquire hardware GPS.');
    } finally {
      setIsAcquiringGps(false);
    }
  }, []);

  useEffect(() => {
    loadData();
    const unsub = hrEventBus.subscribe('attendance.*', () => loadData());
    const unsubLoc = hrEventBus.subscribe('location.*', () => {
      setLocationEvents(workLocationService.getLocationEvents());
    });

    // Realtime Supabase channel for attendance punches from mobile devices
    let channel: any = null;
    if (isSupabaseEnabled && supabase) {
      channel = supabase
        .channel('gps_channel_attendance_punches')
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'attendance_punches' },
          () => {
            workLocationService.fetchLiveAttendanceLocationEvents().then((liveEvts) => {
              setLocationEvents(liveEvts);
            });
          }
        )
        .subscribe();
    }

    return () => {
      unsub();
      unsubLoc();
      if (channel && supabase) {
        supabase.removeChannel(channel);
      }
    };
  }, [loadData]);

  // Acquire GPS only when user enters mobile clocking subtab, not during general navigation
  useEffect(() => {
    if (activeSubTab === 'mobile' && !liveGps) {
      fetchLiveHardwareGps();
    }
  }, [activeSubTab, liveGps, fetchLiveHardwareGps]);

  const handleTabSwitch = (tab: 'attendance' | 'geofences' | 'mapping' | 'mobile' | 'logs' | 'exceptions' | 'tracking' | 'travel-fare') => {
    setActiveSubTab(tab);
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (tab === 'attendance') {
        url.searchParams.delete('subTab');
      } else {
        url.searchParams.set('subTab', tab);
      }
      window.history.replaceState({}, '', url.pathname + url.search);
    }
  };

  // Reason Modal State for Unassigned / Client Site / Unverified GPS
  const [isReasonModalOpen, setIsReasonModalOpen] = useState(false);
  const [pendingPunchType, setPendingPunchType] = useState<'CHECK_IN' | 'CHECK_OUT'>('CHECK_IN');
  const [punchReason, setPunchReason] = useState('');
  const [verificationOutcome, setVerificationOutcome] = useState<any | null>(null);

  // Selected Target Location
  const activeLocation = useMemo(() => {
    return locations.find((l) => l.id === selectedTargetLocId) || locations[0] || null;
  }, [locations, selectedTargetLocId]);

  // Check if current selected employee is authorized for active location
  const isEmployeeAuthorizedForTarget = useMemo(() => {
    if (!selectedEmployeeId || !activeLocation) return true;
    const authorized = workLocationService.getEmployeeAuthorizedLocations(selectedEmployeeId);
    return authorized.some((l) => l.id === activeLocation.id);
  }, [selectedEmployeeId, activeLocation]);

  // Real Geofence Evaluation from Live Hardware GPS
  const liveEvaluation = useMemo(() => {
    if (!activeLocation || !liveGps) {
      return null;
    }
    return workLocationService.evaluateGeofence(
      liveGps.latitude,
      liveGps.longitude,
      liveGps.accuracyMeters,
      activeLocation,
      false
    );
  }, [liveGps, activeLocation]);

  // Submit Real GPS Punch with Multi-Tier Location Verification Wrapper
  const handleRealGpsPunch = async (punchType: 'CHECK_IN' | 'CHECK_OUT', skipReasonCheck = false) => {
    if (!selectedEmployeeId) {
      showToast('Please select a staff member.', 'warning');
      return;
    }

    let coords = liveGps;
    if (!coords) {
      try {
        coords = await mobileAttendanceClientService.getCurrentPosition();
        setLiveGps(coords);
      } catch (err: any) {
        console.warn('Live GPS acquisition note:', err);
      }
    }

    // Evaluate Multi-Tier Location Verification
    const verification = workLocationService.verifyEmployeePunchLocation(
      coords?.latitude,
      coords?.longitude,
      coords?.accuracyMeters || 20,
      selectedEmployeeId
    );

    setVerificationOutcome(verification);

    if (verification.requiresReason && !skipReasonCheck) {
      if (punchType === 'CHECK_IN') {
        // Strict geofence enforcement on Check-in: requires verified prompt
        setPendingPunchType('CHECK_IN');
        setPunchReason('');
        setIsReasonModalOpen(true);
        return;
      }
      // For Check-out: allow punch immediately without blocking employee, recording transit warning
      setPendingPunchType('CHECK_OUT');
    }

    const effectiveReason = punchReason || (punchType === 'CHECK_OUT' && verification.requiresReason ? 'Mobile off-site check-out (departed workplace / in transit)' : undefined);

    setIsPunching(true);
    try {
      const res = await mobileAttendanceClientService.submitPunch({
        employeeId: selectedEmployeeId,
        workLocationId: activeLocation?.id,
        punchType,
        evidence: coords || undefined,
        locationVerificationStatus: verification.verificationStatus,
        locationReason: effectiveReason,
      });

      if (punchType === 'CHECK_OUT' && verification.requiresReason) {
        showToast('Check-out recorded successfully (off-site location logged with warning).', 'success');
      } else {
        showToast(res.message, 'success');
      }
      setIsReasonModalOpen(false);
      setPunchReason('');
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Error recording attendance.', 'error');
    } finally {
      setIsPunching(false);
    }
  };

  const handleConfirmPunchWithReason = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!punchReason.trim()) {
      showToast('Please enter an explanation to complete attendance.', 'warning');
      return;
    }
    await handleRealGpsPunch(pendingPunchType, true);
  };

  // Open Employee Mapping Modal
  const handleOpenEmployeeMapping = (emp: any) => {
    setSelectedEmpForMapping(emp);
    const existing = assignments.filter((a) => (a.employee_id === emp.id || (emp.employee_code && a.employee_id === emp.employee_code)) && a.is_active);
    if (existing.length > 0) {
      setMappedLocationIds(existing.map((e) => e.work_location_id));
      const prim = existing.find((e) => e.is_primary);
      setPrimaryLocationId(prim ? prim.work_location_id : existing[0].work_location_id);
    } else {
      // Default to all active locations with first as primary
      setMappedLocationIds(locations.map((l) => l.id));
      setPrimaryLocationId(locations[0]?.id || '');
    }
    setIsMappingEmployee(true);
  };

  // Save Employee Location Mapping
  const handleSaveEmployeeMapping = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmpForMapping || isSavingMapping) return;

    if (mappedLocationIds.length === 0) {
      showToast('Please select at least one authorized work location.', 'warning');
      return;
    }

    setIsSavingMapping(true);
    try {
      const empOrgId = selectedEmpForMapping.organization_id || selectedEmpForMapping.tenant_id;
      await workLocationService.setEmployeeLocations(
        selectedEmpForMapping.id,
        mappedLocationIds,
        primaryLocationId || mappedLocationIds[0],
        empOrgId,
        selectedEmpForMapping.employee_code
      );

      showToast(`✓ Geofence mapping saved & synced for ${selectedEmpForMapping.display_name || selectedEmpForMapping.name || 'employee'}.`, 'success');
      setIsMappingEmployee(false);
      setSelectedEmpForMapping(null);
      await loadData();
    } catch (err: any) {
      console.error('Failed to map employee locations:', err);
      showToast(err.message || 'Error saving employee location mapping.', 'error');
    } finally {
      setIsSavingMapping(false);
    }
  };

  // Reverse Geocoding Helper (Fetches real structured physical address dynamically)
  const reverseGeocode = async (lat: number, lon: number): Promise<string> => {
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=18&addressdetails=1`
      );
      if (res.ok) {
        const data = await res.json();
        if (data && data.address) {
          const a = data.address;
          const poi = a.building || a.office || a.industrial || a.commercial || a.amenity;
          const road = a.road || a.street || a.pedestrian;
          const area = a.suburb || a.neighbourhood || a.village;
          const city = a.city || a.town || a.county || a.district;
          const state = a.state;
          const postcode = a.postcode;
          const parts = [poi, road, area, city, state, postcode].filter(Boolean);
          if (parts.length >= 2) return parts.join(', ');
        }
        if (data && data.display_name) {
          return data.display_name;
        }
      }
    } catch (err) {
      console.warn('Reverse geocoding error:', err);
    }
    return '';
  };

  // Auto-Detect Current GPS Coordinates inside Modal + Dynamic Reverse Geocode
  const handleDetectModalCoordinates = async () => {
    setIsDetectingModalGps(true);
    try {
      const pos = await mobileAttendanceClientService.getCurrentPosition();
      const cleanLat = Number(pos.latitude.toFixed(7));
      const cleanLon = Number(pos.longitude.toFixed(7));

      let resolvedAddress = '';
      try {
        resolvedAddress = await reverseGeocode(cleanLat, cleanLon);
      } catch {}

      setSelectedLocation((prev) => ({
        ...prev,
        latitude: cleanLat,
        longitude: cleanLon,
        address: resolvedAddress || prev?.address || '',
        name: prev?.name || 'Main Office',
        accuracy_requirement_meters: Math.max(50, Math.round(pos.accuracyMeters * 1.5)),
      }));

      showToast(`📍 Locked live coordinates: ${cleanLat}, ${cleanLon} (±${pos.accuracyMeters}m)`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Could not acquire GPS coordinates.', 'error');
    } finally {
      setIsDetectingModalGps(false);
    }
  };

  // Parse Google Maps Link / DMS Coordinates Completely Dynamically
  const handleProcessGoogleMapsLink = async () => {
    if (!googleMapsUrlInput.trim()) return;
    setIsProcessingGmapsLink(true);

    try {
      const input = googleMapsUrlInput.trim();

      // 1. Client-side parser for full Google Maps URLs, !3d/!4d pins, @lat,lon, DMS / raw coordinates
      const parsed = parseGoogleMapsInput(input);
      if (parsed && parsed.latitude !== undefined && parsed.longitude !== undefined) {
        let addr = parsed.address || '';
        if (!addr) {
          addr = await reverseGeocode(parsed.latitude, parsed.longitude);
        }

        setSelectedLocation((prev) => ({
          ...prev,
          latitude: parsed.latitude,
          longitude: parsed.longitude,
          address: addr || prev?.address || '',
          name: parsed.name || prev?.name || 'Work Facility',
        }));

        showToast(`✓ Extracted from Google Maps: ${parsed.name ? `${parsed.name} ` : ''}(${parsed.latitude}, ${parsed.longitude})`, 'success');
        setIsProcessingGmapsLink(false);
        return;
      }

      // 2. Direct coordinate or text search fallback using OpenStreetMap Nominatim
      const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&q=${encodeURIComponent(input)}&limit=1&addressdetails=1`);
      if (res.ok) {
        const data = await res.json();
        if (data && data.length > 0) {
          const match = data[0];
          const cleanLat = Number(parseFloat(match.lat).toFixed(7));
          const cleanLon = Number(parseFloat(match.lon).toFixed(7));
          const cleanAddr = await reverseGeocode(cleanLat, cleanLon) || match.display_name;
          setSelectedLocation((prev) => ({
            ...prev,
            latitude: cleanLat,
            longitude: cleanLon,
            address: cleanAddr,
            name: prev?.name || match.name || input,
          }));
          showToast(`✓ Found location coordinates: ${cleanLat}, ${cleanLon}`, 'success');
          setIsProcessingGmapsLink(false);
          return;
        }
      }

      // 3. Fallback: check if input has lat/lon numbers anywhere
      const anyCoords = input.match(/(-?\d+\.\d+)[,\s]+(-?\d+\.\d+)/);
      if (anyCoords) {
        const cleanLat = Number(parseFloat(anyCoords[1]).toFixed(7));
        const cleanLon = Number(parseFloat(anyCoords[2]).toFixed(7));
        const cleanAddr = await reverseGeocode(cleanLat, cleanLon);
        setSelectedLocation((prev) => ({
          ...prev,
          latitude: cleanLat,
          longitude: cleanLon,
          address: cleanAddr || prev?.address || '',
        }));
        showToast(`✓ Extracted coordinates: ${cleanLat}, ${cleanLon}`, 'success');
      } else {
        showToast('Could not resolve link. Please paste a standard Google Maps link or enter Latitude, Longitude.', 'warning');
      }
    } catch (err: any) {
      showToast('Error parsing Google Maps link. Please verify URL or coordinates.', 'error');
    } finally {
      setIsProcessingGmapsLink(false);
    }
  };

  // Save Geofence Location Modal Handler (Async Database Persistence)
  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLocation?.name || selectedLocation?.latitude === undefined || selectedLocation?.longitude === undefined) {
      showToast('Please provide location name and valid coordinates.', 'error');
      return;
    }

    setIsSavingLocation(true);
    try {
      await workLocationService.saveLocation({
        ...selectedLocation,
        organization_id: currentOrgId,
        latitude: Number(Number(selectedLocation.latitude).toFixed(7)),
        longitude: Number(Number(selectedLocation.longitude).toFixed(7)),
        geofence_radius_meters: Number(selectedLocation.geofence_radius_meters) || 100,
        accuracy_requirement_meters: Number(selectedLocation.accuracy_requirement_meters) || 50,
      }, currentOrgId);

      showToast(`✓ Work location "${selectedLocation.name}" saved successfully.`, 'success');
      setIsEditingLocation(false);
      setSelectedLocation(null);
      await loadData();
    } catch (err: any) {
      showToast(err.message || 'Failed to save work location.', 'error');
    } finally {
      setIsSavingLocation(false);
    }
  };

  // Delete Location Handler (Async Database Persistence)
  const handleDeleteLocation = async (id: string, name: string) => {
    if (confirm(`Are you sure you want to remove work location "${name}"?`)) {
      try {
        await workLocationService.deleteLocation(id);
        showToast(`Work location "${name}" removed.`, 'info');
        await loadData();
      } catch (err: any) {
        showToast(err.message || 'Failed to delete work location.', 'error');
      }
    }
  };

  // Metrics
  const mobilePunchesCount = locationEvents.filter((e) => e.event_type.startsWith('PUNCH_')).length;
  const violationsCount = locationEvents.filter((e) => e.event_type === 'OUTSIDE_GEOFENCE' || e.event_type === 'LOW_ACCURACY' || e.event_type === 'MOCK_LOCATION').length;

  return (
    <div className="space-y-4">
      {/* 1. Header & Channel Navigation */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-gray-200">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 bg-blue-50 text-blue-700 rounded-lg">
              <MapPin className="w-5 h-5" />
            </span>
            <h1 className="text-xl font-bold text-gray-900">GPS & Mobile Attendance Channel</h1>
            <span className="px-2 py-0.5 text-[11px] font-bold bg-blue-100 text-blue-800 rounded-full">
              Multi-Tenant Geofence Active
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Google Maps powered authoritative geofence boundaries, high-accuracy GPS enforcement, and staff location mapping.
          </p>
        </div>

        {/* Sub-tab segmented bar */}
        <div className="flex items-center bg-gray-100 p-1 rounded-lg border border-gray-200 text-xs flex-wrap gap-1">
          <button
            onClick={() => handleTabSwitch('attendance')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'attendance' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <MapPin className="w-3.5 h-3.5" />
            GPS Live Clocking
          </button>
          <button
            onClick={() => handleTabSwitch('geofences')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'geofences' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <Crosshair className="w-3.5 h-3.5" />
            Geofence Zones ({locations.length})
          </button>
          <button
            onClick={() => handleTabSwitch('mapping')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'mapping' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <Users className="w-3.5 h-3.5" />
            Staff Mapping ({employees.length})
          </button>
          <button
            onClick={() => handleTabSwitch('mobile')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'mobile' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <Smartphone className="w-3.5 h-3.5" />
            Mobile Policy
          </button>
          <button
            onClick={() => handleTabSwitch('logs')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'logs' ? 'bg-white text-gray-900 shadow-xs' : 'text-gray-600 hover:text-gray-900'
            )}
          >
            <Navigation className="w-3.5 h-3.5" />
            Location Logs ({locationEvents.length})
          </button>
          <button
            onClick={() => handleTabSwitch('exceptions')}
            className={cn(
              'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
              activeSubTab === 'exceptions' ? 'bg-white text-rose-700 shadow-xs' : 'text-gray-600 hover:text-rose-700'
            )}
          >
            <ShieldAlert className="w-3.5 h-3.5" />
            GPS Violations ({violationsCount})
          </button>
          {canUseFeature('fleet_tracking') && (
            <>
              <button
                onClick={() => handleTabSwitch('tracking')}
                className={cn(
                  'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
                  activeSubTab === 'tracking' ? 'bg-emerald-700 text-white shadow-xs font-bold' : 'text-emerald-700 hover:bg-emerald-50'
                )}
              >
                <Radio className="w-3.5 h-3.5 text-emerald-500 animate-pulse" />
                Shift Route & Live Radar
              </button>
              <button
                onClick={() => handleTabSwitch('travel-fare')}
                className={cn(
                  'px-3 py-1.5 rounded-md font-semibold transition-all flex items-center gap-1.5 cursor-pointer',
                  activeSubTab === 'travel-fare' ? 'bg-indigo-700 text-white shadow-xs font-bold' : 'text-indigo-700 hover:bg-indigo-50'
                )}
              >
                <Car className="w-3.5 h-3.5" />
                Field Travel & KM Fare
              </button>
            </>
          )}
        </div>
      </div>

      {/* 2. STATS & REAL HARDWARE GPS ATTENDANCE TERMINAL */}
      {activeSubTab === 'attendance' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
            <div className="p-3.5 bg-white border border-gray-200 rounded-xl shadow-2xs">
              <span className="text-gray-500 font-semibold">Mobile GPS Punches</span>
              <div className="text-2xl font-black text-gray-900 mt-1">{mobilePunchesCount}</div>
              <span className="text-[11px] text-emerald-700 font-bold flex items-center gap-1 mt-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Live Verified Punches
              </span>
            </div>
            <div className="p-3.5 bg-white border border-gray-200 rounded-xl shadow-2xs">
              <span className="text-gray-500 font-semibold">Active Work Locations</span>
              <div className="text-2xl font-black text-blue-700 mt-1">{locations.length} Sites</div>
              <span className="text-[11px] text-gray-500 font-medium mt-1 block">
                Offices, Factories & Hubs
              </span>
            </div>
            <div className="p-3.5 bg-white border border-gray-200 rounded-xl shadow-2xs">
              <span className="text-gray-500 font-semibold">Staff Geofence Mapped</span>
              <div className="text-2xl font-black text-emerald-700 mt-1">{employees.length} Users</div>
              <span className="text-[11px] text-emerald-600 font-medium mt-1 block">
                Authorized for Geofencing
              </span>
            </div>
            <div className="p-3.5 bg-white border border-gray-200 rounded-xl shadow-2xs">
              <span className="text-gray-500 font-semibold">GPS Violations Blocked</span>
              <div className={cn("text-2xl font-black mt-1", violationsCount > 0 ? "text-rose-700" : "text-gray-900")}>
                {violationsCount}
              </div>
              <span className="text-[11px] text-gray-500 font-medium mt-1 block">
                Out-of-zone & low accuracy
              </span>
            </div>
          </div>

          {/* Real Hardware GPS Attendance Terminal */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: Real GPS Clocking Interface */}
            <div className="lg:col-span-5 bg-gradient-to-b from-gray-900 to-slate-950 text-white p-5 rounded-2xl shadow-xl border border-gray-800 space-y-4">
              <div className="flex items-center justify-between border-b border-gray-800 pb-3">
                <div className="flex items-center gap-2">
                  <Locate className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-xs font-bold uppercase tracking-wider text-gray-200">Mobile GPS Attendance Clock</h3>
                </div>
                <Badge variant="emerald">Live Geofence</Badge>
              </div>

              {/* Employee & Location Selector */}
              <div className="space-y-2.5 text-xs">
                <div>
                  <label className="text-gray-400 font-medium block mb-1">Authenticated Staff:</label>
                  <select
                    value={selectedEmployeeId}
                    onChange={(e) => setSelectedEmployeeId(e.target.value)}
                    className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs cursor-pointer"
                  >
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.display_name || emp.name} ({emp.employee_code || 'WF-EMP'}) - {getEmpDepartmentName(emp) || 'General'}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="text-gray-400 font-medium">Target Work Location:</label>
                    {isEmployeeAuthorizedForTarget ? (
                      <span className="text-[10px] text-emerald-400 font-bold flex items-center gap-1">
                        <CheckCircle className="w-3 h-3" /> Mapped & Allowed
                      </span>
                    ) : (
                      <span className="text-[10px] text-rose-400 font-bold flex items-center gap-1">
                        <XCircle className="w-3 h-3" /> Not Authorized
                      </span>
                    )}
                  </div>
                  <select
                    value={selectedTargetLocId}
                    onChange={(e) => setSelectedTargetLocId(e.target.value)}
                    className="w-full bg-gray-800 border border-gray-700 rounded-xl px-3 py-2 text-white font-semibold focus:outline-none focus:ring-1 focus:ring-emerald-500 text-xs cursor-pointer"
                  >
                    {locations.map((loc) => (
                      <option key={loc.id} value={loc.id}>
                        {loc.name} ({loc.location_type} • Radius: {loc.geofence_radius_meters}m)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Live Location Telemetry Card */}
              {activeLocation && (
                <div className="bg-gray-800/80 p-4 rounded-xl border border-gray-700 space-y-3">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-gray-400">Live Device Coordinates:</span>
                    <button
                      onClick={fetchLiveHardwareGps}
                      disabled={isAcquiringGps}
                      className="text-[11px] text-emerald-400 hover:text-emerald-300 font-semibold flex items-center gap-1 cursor-pointer"
                    >
                      <RefreshCw className={cn("w-3 h-3", isAcquiringGps && "animate-spin")} />
                      Refresh GPS
                    </button>
                  </div>

                  {liveGps ? (
                    <>
                      <div className="p-2 bg-gray-900/90 rounded-lg font-mono text-xs text-gray-300 border border-gray-800 flex justify-between items-center">
                        <span>Lat: {Number(liveGps.latitude.toFixed(6))}, Lon: {Number(liveGps.longitude.toFixed(6))}</span>
                        <span className="text-emerald-400 font-bold">±{liveGps.accuracyMeters}m</span>
                      </div>

                      {liveEvaluation && (
                        <div className="flex items-center justify-between">
                          <div>
                            <span className="text-[11px] text-gray-400 uppercase block font-semibold">Distance to Facility</span>
                            <span className="text-2xl font-black font-mono text-white">
                              {liveEvaluation.distanceMeters} m
                            </span>
                          </div>
                          <div className="text-right">
                            <span className="text-[11px] text-gray-400 uppercase block font-semibold">Allowed Boundary</span>
                            <span className="text-2xl font-black font-mono text-emerald-400">
                              {activeLocation.geofence_radius_meters} m
                            </span>
                          </div>
                        </div>
                      )}

                      {liveEvaluation && (
                        <div className={cn(
                          "p-2.5 rounded-xl border flex items-center gap-2 text-xs font-semibold",
                          liveEvaluation.isInside
                            ? "bg-emerald-950/60 border-emerald-700 text-emerald-300"
                            : "bg-rose-950/60 border-rose-700 text-rose-300"
                        )}>
                          {liveEvaluation.isInside ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
                          )}
                          <span>{liveEvaluation.reason}</span>
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="p-3.5 bg-amber-950/40 border border-amber-800/60 rounded-xl text-amber-200 text-xs space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="space-y-1">
                          <p className="font-semibold text-amber-300">
                            {gpsError || 'Acquiring GPS / location coordinates...'}
                          </p>
                          <p className="text-[11px] text-amber-400/80">
                            Browsers require direct permission. Tap the button below to prompt access.
                          </p>
                        </div>
                        <Button
                          size="sm"
                          onClick={() => fetchLiveHardwareGps()}
                          disabled={isAcquiringGps}
                          className="bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs py-1 px-3 shrink-0"
                        >
                          <RefreshCw className={cn("w-3 h-3 mr-1", isAcquiringGps && "animate-spin")} />
                          {isAcquiringGps ? 'Locating...' : 'Allow GPS'}
                        </Button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-2">
                <Button
                  onClick={() => handleRealGpsPunch('CHECK_IN')}
                  disabled={isPunching || isAcquiringGps || !isEmployeeAuthorizedForTarget}
                  className="w-full bg-[#07563D] hover:bg-[#064e37] text-white font-bold py-2.5 rounded-xl shadow-xs text-xs cursor-pointer"
                >
                  {isPunching ? <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <MapPin className="w-3.5 h-3.5 mr-1.5" />}
                  Check In (GPS)
                </Button>

                <Button
                  onClick={() => handleRealGpsPunch('CHECK_OUT')}
                  disabled={isPunching || isAcquiringGps || !isEmployeeAuthorizedForTarget}
                  variant="outline"
                  className="w-full border-gray-700 text-gray-200 hover:bg-gray-800 font-bold py-2.5 rounded-xl text-xs cursor-pointer"
                >
                  {isPunching ? <RefreshCw className="w-3.5 h-3.5 mr-1.5 animate-spin" /> : <Navigation className="w-3.5 h-3.5 mr-1.5" />}
                  Check Out (GPS)
                </Button>
              </div>
            </div>

            {/* Right: Live Interactive Google Maps & Punch Feed */}
            <div className="lg:col-span-7 bg-white border border-gray-200/80 rounded-2xl shadow-2xs p-5 space-y-4 flex flex-col justify-between">
              <div>
                <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-3 border-b border-gray-100 gap-2">
                  <div className="flex items-center gap-2">
                    <MapIcon className="w-4 h-4 text-blue-600" />
                    <h3 className="text-xs font-bold uppercase tracking-wider text-gray-800">
                      Google Maps Geofence & Boundary Radar
                    </h3>
                  </div>

                  {/* Google Maps Layer Switcher */}
                  <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-lg border border-gray-200 text-xs">
                    <button
                      onClick={() => setMapType('m')}
                      className={cn(
                        "px-2.5 py-1 rounded font-semibold text-[11px] transition-all cursor-pointer",
                        mapType === 'm' ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
                      )}
                    >
                      Map
                    </button>
                    <button
                      onClick={() => setMapType('k')}
                      className={cn(
                        "px-2.5 py-1 rounded font-semibold text-[11px] transition-all cursor-pointer",
                        mapType === 'k' ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
                      )}
                    >
                      Satellite
                    </button>
                    <button
                      onClick={() => setMapType('h')}
                      className={cn(
                        "px-2.5 py-1 rounded font-semibold text-[11px] transition-all cursor-pointer",
                        mapType === 'h' ? "bg-white text-gray-900 shadow-xs" : "text-gray-600 hover:text-gray-900"
                      )}
                    >
                      Hybrid
                    </button>
                  </div>
                </div>

                {/* Embedded Live Google Maps with Geofence Perimeter Overlay */}
                {activeLocation && (
                  <div className="relative h-72 rounded-xl overflow-hidden border border-gray-200 mt-3 bg-slate-900 flex items-center justify-center group">
                    <iframe
                      title="Google Maps Geofence Visualizer"
                      width="100%"
                      height="100%"
                      frameBorder="0"
                      loading="lazy"
                      allowFullScreen
                      referrerPolicy="no-referrer-when-downgrade"
                      src={`https://maps.google.com/maps?q=${activeLocation.latitude},${activeLocation.longitude}&hl=en&z=${mapZoom}&t=${mapType}&output=embed`}
                      className="w-full h-full"
                    />

                    {/* Geofence Perimeter Radar Circle */}
                    <div className="absolute pointer-events-none flex items-center justify-center">
                      <div
                        className="rounded-full border-2 border-emerald-500 bg-emerald-500/25 animate-pulse flex items-center justify-center shadow-lg"
                        style={{
                          width: `${Math.min(260, Math.max(90, (activeLocation.geofence_radius_meters / 150) * 140))}px`,
                          height: `${Math.min(260, Math.max(90, (activeLocation.geofence_radius_meters / 150) * 140))}px`,
                        }}
                      >
                        <div className="w-4 h-4 rounded-full bg-emerald-600 ring-4 ring-emerald-400/60 shadow-md" />
                      </div>
                    </div>

                    {/* Overlay Info Badge */}
                    <div className="absolute top-2 left-2 bg-slate-900/90 border border-slate-700 px-3 py-1.5 rounded-lg text-[11px] text-slate-200 backdrop-blur-xs flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                      <span>{activeLocation.name}</span>
                      <span className="font-mono text-emerald-400 font-bold">({activeLocation.geofence_radius_meters}m boundary)</span>
                    </div>

                    {/* Zoom & External Google Maps Link Controls */}
                    <div className="absolute bottom-2 right-2 flex items-center gap-1.5">
                      <button
                        onClick={() => setMapZoom((z) => Math.min(20, z + 1))}
                        className="p-1.5 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg text-white text-xs cursor-pointer shadow-xs"
                        title="Zoom In"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setMapZoom((z) => Math.max(12, z - 1))}
                        className="p-1.5 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg text-white text-xs cursor-pointer shadow-xs"
                        title="Zoom Out"
                      >
                        <ZoomOut className="w-3.5 h-3.5" />
                      </button>
                      <a
                        href={`https://www.google.com/maps/search/?api=1&query=${activeLocation.latitude},${activeLocation.longitude}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1 bg-slate-900/90 hover:bg-slate-800 border border-slate-700 rounded-lg text-white text-[11px] font-semibold flex items-center gap-1 shadow-xs"
                      >
                        <ExternalLink className="w-3 h-3" />
                        Google Maps
                      </a>
                    </div>
                  </div>
                )}
              </div>

              <div className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs flex items-center justify-between text-gray-600">
                <span>Authoritative Haversine Distance: <strong className="text-gray-900">{liveEvaluation?.distanceMeters ?? 'Calculating...'} m</strong></span>
                <span>Status: <strong className={liveEvaluation?.isInside ? 'text-emerald-700' : 'text-rose-700'}>{liveEvaluation?.geofenceStatus ?? 'READY'}</strong></span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3. STAFF LOCATION MAPPING TAB */}
      {activeSubTab === 'mapping' && (
        <div className="bg-white border border-gray-200/80 rounded-2xl shadow-2xs p-5 space-y-4">
          <div className="flex items-center justify-between pb-3 border-b border-gray-100">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Employee Geofence Location Authorization & Mapping</h3>
              <p className="text-xs text-gray-500 mt-0.5">Control which employees are allowed to clock in at specific offices and factories.</p>
            </div>
            <Badge variant="blue">{employees.length} Active Staff</Badge>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="bg-gray-50/80 text-gray-600 font-semibold border-b border-gray-100 uppercase text-[10px] tracking-wider">
                <tr>
                  <th className="p-3.5">Employee</th>
                  <th className="p-3.5">Department</th>
                  <th className="p-3.5">Authorized Geofence Locations</th>
                  <th className="p-3.5">Clocking Mode</th>
                  <th className="p-3.5 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {employees.map((emp) => {
                  const empAssignments = assignments.filter((a) => (a.employee_id === emp.id || (emp.employee_code && a.employee_id === emp.employee_code)) && a.is_active);
                  const isMapped = empAssignments.length > 0;
                  const assignedLocations = isMapped
                    ? locations.filter((l) => empAssignments.some((a) => a.work_location_id === l.id))
                    : [];

                  return (
                    <tr key={emp.id} className="hover:bg-gray-50/50">
                      <td className="p-3.5">
                        <strong className="text-gray-900 block">{emp.display_name || emp.name}</strong>
                        <span className="text-[11px] text-gray-400 font-mono">{emp.employee_code || 'WF-EMP'}</span>
                      </td>
                      <td className="p-3.5 text-gray-700 font-medium">{getEmpDepartmentName(emp) || 'General'}</td>
                      <td className="p-3.5">
                        {isMapped && assignedLocations.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {assignedLocations.map((loc) => {
                              const isPrim = empAssignments.find((a) => a.work_location_id === loc.id)?.is_primary;
                              return (
                                <span
                                  key={loc.id}
                                  className={cn(
                                    "px-2 py-0.5 rounded-md text-[11px] font-semibold flex items-center gap-1",
                                    isPrim
                                      ? "bg-blue-100 text-blue-950 border border-blue-300 font-bold"
                                      : "bg-gray-100 text-gray-700 border border-gray-200"
                                  )}
                                >
                                  {isPrim && <span className="text-blue-700 font-bold">★</span>}
                                  {loc.name} {isPrim ? '(Primary)' : ''}
                                </span>
                              );
                            })}
                          </div>
                        ) : (
                          <span className="text-[11px] text-amber-700 bg-amber-50 border border-amber-200 px-2 py-0.5 rounded-md font-semibold">
                            ⚠️ Not Mapped (All Locations Allowed)
                          </span>
                        )}
                      </td>
                      <td className="p-3.5">
                        {isMapped ? (
                          <Badge variant="emerald" size="sm">Mapped ({assignedLocations.length} Sites)</Badge>
                        ) : (
                          <Badge variant="gray" size="sm">Unrestricted</Badge>
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          onClick={() => handleOpenEmployeeMapping(emp)}
                          className="px-3 py-1.5 bg-blue-50 hover:bg-blue-700 hover:text-white text-blue-800 font-bold rounded-xl text-xs transition-all cursor-pointer border border-blue-200"
                        >
                          Map Locations
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* 4. GEOFENCES MANAGEMENT */}
      {activeSubTab === 'geofences' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 bg-white border border-gray-200 rounded-2xl shadow-2xs">
            <div>
              <h3 className="text-sm font-bold text-gray-900">Configurable Work Locations & Geofence Boundaries</h3>
              <p className="text-xs text-gray-500 mt-0.5">Configure facility coordinates using Google Maps link or device GPS sensor.</p>
            </div>
            <Button
              onClick={() => {
                setSelectedLocation({
                  name: '',
                  code: `LOC-${Math.random().toString(36).substr(2, 4).toUpperCase()}`,
                  location_type: 'OFFICE',
                  address: '',
                  latitude: 11.0168,
                  longitude: 76.9558,
                  geofence_radius_meters: 100,
                  accuracy_requirement_meters: 50,
                  is_active: true,
                });
                setGoogleMapsUrlInput('');
                setIsEditingLocation(true);
              }}
              className="bg-[#07563D] hover:bg-[#064e37] text-white font-bold rounded-xl text-xs py-2 px-4 shadow-xs flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Work Location
            </Button>
          </div>

          {locations.length === 0 ? (
            <div className="p-12 text-center bg-white border border-dashed border-gray-300 rounded-2xl">
              <Crosshair className="w-10 h-10 text-gray-300 mx-auto mb-3" />
              <h4 className="text-sm font-bold text-gray-800">No Geofence Boundaries Configured</h4>
              <p className="text-xs text-gray-500 max-w-md mx-auto mt-1 mb-4">
                Define your facility coordinates and permitted radius to enforce authoritative mobile clock-in geofences for this company.
              </p>
              <Button
                onClick={() => {
                  setSelectedLocation({
                    name: '',
                    code: `LOC-${Math.random().toString(36).substr(2, 4).toUpperCase()}`,
                    location_type: 'OFFICE',
                    address: '',
                    latitude: 11.0168,
                    longitude: 76.9558,
                    geofence_radius_meters: 100,
                    accuracy_requirement_meters: 50,
                    is_active: true,
                  });
                  setGoogleMapsUrlInput('');
                  setIsEditingLocation(true);
                }}
                className="bg-[#07563D] hover:bg-[#064e37] text-white font-bold rounded-xl text-xs py-2 px-4 shadow-xs"
              >
                <Plus className="w-3.5 h-3.5" />
                Add First Work Location
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {locations.map((loc) => (
              <div key={loc.id} className="p-5 bg-white border border-gray-200/80 rounded-2xl shadow-2xs space-y-4">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-800 flex items-center justify-center font-bold">
                      {loc.location_type === 'FACTORY' ? <Factory className="w-5 h-5" /> : <Building className="w-5 h-5" />}
                    </div>
                    <div>
                      <h4 className="text-sm font-bold text-gray-900">{loc.name}</h4>
                      <span className="text-[11px] text-gray-400 font-mono block">{loc.code} • {loc.location_type}</span>
                    </div>
                  </div>
                  <Badge variant={loc.is_active ? 'emerald' : 'gray'}>{loc.is_active ? 'Active' : 'Disabled'}</Badge>
                </div>

                <div className="grid grid-cols-3 gap-2 p-3 bg-gray-50/80 rounded-xl text-xs border border-gray-100">
                  <div>
                    <span className="text-[10px] text-gray-400 block font-semibold uppercase">Radius Limit</span>
                    <strong className="text-[#07563D] font-mono text-sm">{loc.geofence_radius_meters} m</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400 block font-semibold uppercase">GPS Accuracy</span>
                    <strong className="text-gray-800 font-mono text-sm">≤ {loc.accuracy_requirement_meters} m</strong>
                  </div>
                  <div>
                    <span className="text-[10px] text-gray-400 block font-semibold uppercase">Coordinates</span>
                    <span className="text-[11px] text-gray-600 font-mono block truncate" title={`${loc.latitude}, ${loc.longitude}`}>
                      {loc.latitude.toFixed(4)}, {loc.longitude.toFixed(4)}
                    </span>
                  </div>
                </div>

                <div className="flex items-center justify-between text-xs pt-2 border-t border-gray-100">
                  <span className="text-gray-500 text-[11px] truncate max-w-[200px]">{loc.address || 'Standard Facility Zone'}</span>
                  <div className="flex items-center gap-2">
                    <a
                      href={`https://www.google.com/maps/search/?api=1&query=${loc.latitude},${loc.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="p-1.5 text-blue-600 hover:text-blue-800 rounded-lg hover:bg-blue-50 cursor-pointer"
                      title="View in Google Maps"
                    >
                      <Globe className="w-4 h-4" />
                    </a>
                    <button
                      onClick={() => {
                        setSelectedLocation(loc);
                        setGoogleMapsUrlInput(`${loc.latitude}, ${loc.longitude}`);
                        setIsEditingLocation(true);
                      }}
                      className="px-3 py-1 text-xs font-bold border border-gray-200 rounded-lg hover:bg-gray-50 text-gray-800 cursor-pointer"
                    >
                      Edit Configuration
                    </button>
                    <button
                      onClick={() => handleDeleteLocation(loc.id, loc.name)}
                      className="p-1 text-gray-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 cursor-pointer"
                      title="Delete Location"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
            </div>
          )}
        </div>
      )}

      {/* 5. MOBILE POLICY TAB */}
      {activeSubTab === 'mobile' && (
        <div className="space-y-6">
          <MobilePunchPolicyView onNavigateSubPath={onNavigateSubPath} />

          <div className="p-5 bg-white border border-gray-200/80 rounded-2xl shadow-2xs text-xs space-y-4">
            <h3 className="text-sm font-bold text-gray-900">Mobile Attendance Security & Fraud Rules</h3>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="p-4 border border-gray-200 rounded-xl space-y-2 bg-gray-50/50">
                <h4 className="font-bold text-gray-900 flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-emerald-600" /> Anti-Spoof Detection
                </h4>
                <p className="text-gray-500 text-[11px]">Strictly rejects developer option fake GPS apps and jailbroken iOS mock coordinates.</p>
                <Badge variant="emerald">ENFORCED (BLOCK CLOCK-IN)</Badge>
              </div>

              <div className="p-4 border border-gray-200 rounded-xl space-y-2 bg-gray-50/50">
                <h4 className="font-bold text-gray-900 flex items-center gap-1.5">
                  <Compass className="w-4 h-4 text-blue-600" /> GPS Freshness Gate
                </h4>
                <p className="text-gray-500 text-[11px]">Rejects cached or old GPS fixes older than 60 seconds.</p>
                <Badge variant="blue">MAX AGE: 60 SECONDS</Badge>
              </div>

              <div className="p-4 border border-gray-200 rounded-xl space-y-2 bg-gray-50/50">
                <h4 className="font-bold text-gray-900 flex items-center gap-1.5">
                  <Radio className="w-4 h-4 text-purple-600" /> Idempotent Ingestion
                </h4>
                <p className="text-gray-500 text-[11px]">Unique attempt keys protect against network retry duplicate punches.</p>
                <Badge variant="purple">ENABLED (SHA-256)</Badge>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 6. LOCATION LOGS & EXCEPTIONS TAB */}
      {(activeSubTab === 'logs' || activeSubTab === 'exceptions') && (
        <div className="bg-white border border-gray-200/80 rounded-2xl shadow-2xs overflow-hidden">
          <div className="p-4 border-b border-gray-100 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-bold text-gray-900">
                {activeSubTab === 'exceptions' ? 'GPS & Geofence Boundary Violation Log' : 'Authoritative GPS Attendance Audit Trail'}
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">Immutable record of coordinates, accuracy tolerances, and distances.</p>
            </div>
          </div>

          <div className="overflow-x-auto">
            {locationEvents.length > 0 ? (
              <table className="w-full text-xs text-left">
                <thead className="bg-gray-50/80 text-gray-600 font-semibold border-b border-gray-100 uppercase text-[10px] tracking-wider">
                  <tr>
                    <th className="px-4 py-3">Employee</th>
                    <th className="px-3 py-3">Location Classification</th>
                    <th className="px-3 py-3">Work Location / Site</th>
                    <th className="px-3 py-3">Reason / Audit Notes</th>
                    <th className="px-3 py-3">Distance & Accuracy</th>
                    <th className="px-3 py-3">Timestamp</th>
                    <th className="px-4 py-3 text-right">Event</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {locationEvents
                    .filter((e) => activeSubTab === 'logs' || e.event_type === 'OUTSIDE_GEOFENCE' || e.event_type === 'LOW_ACCURACY' || e.event_type === 'MOCK_LOCATION')
                    .map((evt) => {
                      const verStatus = evt.verification_status || (evt.geofence_status === 'INSIDE' ? 'ASSIGNED_LOCATION' : 'DIFFERENT_LOCATION');
                      return (
                        <tr key={evt.id} className="hover:bg-gray-50/50">
                          <td className="px-4 py-3">
                            <strong className="text-gray-900 block">{evt.employee_name || 'Staff'}</strong>
                            <span className="text-[10px] text-gray-400 font-mono">{evt.employee_code || evt.employee_id}</span>
                          </td>
                          <td className="px-3 py-3">
                            {verStatus === 'ASSIGNED_LOCATION' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3" /> Assigned Location
                              </span>
                            )}
                            {verStatus === 'MAIN_OFFICE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
                                <Building2 className="w-3 h-3" /> Main Office (HQ)
                              </span>
                            )}
                            {verStatus === 'REGISTERED_BRANCH' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-purple-50 text-purple-700 border border-purple-200">
                                <Layers className="w-3 h-3" /> Registered Branch
                              </span>
                            )}
                            {verStatus === 'DIFFERENT_LOCATION' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-300">
                                <Navigation className="w-3 h-3 text-amber-600" /> Different Location
                              </span>
                            )}
                            {verStatus === 'GPS_UNAVAILABLE' && (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-700 border border-gray-300">
                                <AlertCircle className="w-3 h-3 text-gray-500" /> GPS Unavailable
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-3 text-gray-700 font-medium">
                            {evt.work_location_name || 'External / Client Site'}
                          </td>
                          <td className="px-3 py-3 text-gray-600">
                            {evt.location_reason ? (
                              <span className="bg-amber-50 text-amber-900 px-2 py-1 rounded text-[11px] font-medium border border-amber-200 block max-w-xs truncate" title={evt.location_reason}>
                                📝 {evt.location_reason}
                              </span>
                            ) : (
                              <span className="text-gray-400 italic text-[11px]">—</span>
                            )}
                          </td>
                          <td className="px-3 py-3 font-mono text-gray-600">
                            {evt.distance_meters}m (±{evt.accuracy_meters}m)
                          </td>
                          <td className="px-3 py-3 font-mono text-gray-500">
                            {new Date(evt.device_timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Badge variant={evt.event_type.includes('CHECK_OUT') ? 'blue' : 'emerald'} size="sm">
                              {evt.event_type.replace('PUNCH_', '')}
                            </Badge>
                          </td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            ) : (
              <div className="p-12 text-center text-xs text-gray-500">
                No GPS location events recorded for this organization yet.
              </div>
            )}
          </div>
        </div>
      )}

      {/* 8. SHIFT ROUTE & LIVE FLEET TRACKING RADAR */}
      {activeSubTab === 'tracking' && canUseFeature('fleet_tracking') && (
        <LiveShiftTrackingView onOpenEmployeeProfile={onOpenEmployeeProfile} />
      )}

      {/* 9. FIELD TRAVEL & KM FARE CONFIGURATION */}
      {activeSubTab === 'travel-fare' && canUseFeature('fleet_tracking') && (
        <FieldTravelKmFareTab />
      )}

      {/* REASON PROMPT MODAL FOR DIFFERENT LOCATION / GPS UNAVAILABLE */}
      {isReasonModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white w-full max-w-md rounded-2xl shadow-2xl border border-gray-200 overflow-hidden">
            <div className="p-4 bg-gradient-to-r from-amber-600 to-amber-700 text-white flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Navigation className="w-5 h-5 text-amber-200" />
                <div>
                  <h3 className="font-bold text-sm">
                    {verificationOutcome?.reasonPromptTitle || 'Location Verification Note'}
                  </h3>
                  <p className="text-[11px] text-amber-100">
                    JOY PeopleHR Real-World Attendance Layer
                  </p>
                </div>
              </div>
              <button
                onClick={() => setIsReasonModalOpen(false)}
                className="text-white/80 hover:text-white text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleConfirmPunchWithReason} className="p-5 space-y-4 text-xs">
              <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl space-y-1.5 text-amber-900">
                <div className="font-bold flex items-center gap-1.5">
                  <CheckCircle2 className="w-4 h-4 text-amber-700 shrink-0" />
                  <span>Attendance Allowed — Audit Note Required</span>
                </div>
                <p className="text-[11px] text-amber-800 leading-relaxed">
                  {verificationOutcome?.summaryMessage ||
                    'You are checking out from an unassigned client site or temporary location. Please state your reason below to complete attendance.'}
                </p>
                {liveGps && (
                  <div className="pt-1 font-mono text-[10px] text-amber-900 flex items-center gap-2">
                    <span>📍 Lat: {liveGps.latitude.toFixed(5)}</span>
                    <span>Lng: {liveGps.longitude.toFixed(5)}</span>
                    <span>(±{liveGps.accuracyMeters}m)</span>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-gray-700 font-bold mb-1">
                  Reason for Different Location / Off-Site Punch <span className="text-rose-500">*</span>
                </label>
                <textarea
                  value={punchReason}
                  onChange={(e) => setPunchReason(e.target.value)}
                  placeholder="e.g., Client B unexpected site visit, emergency customer support, field meeting"
                  rows={3}
                  className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 text-xs"
                  required
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
                <button
                  type="button"
                  onClick={() => setIsReasonModalOpen(false)}
                  className="px-3.5 py-1.5 border border-gray-200 text-gray-600 rounded-lg hover:bg-gray-50 font-medium cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isPunching || !punchReason.trim()}
                  className="px-4 py-2 bg-gradient-to-r from-amber-600 to-amber-700 text-white font-bold rounded-lg shadow-sm hover:from-amber-700 hover:to-amber-800 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
                >
                  {isPunching ? (
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  )}
                  Confirm & Complete {pendingPunchType === 'CHECK_IN' ? 'Check-in' : 'Check-out'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* GEOFENCE ZONE MODAL WITH GOOGLE MAPS URL PARSER & SATELLITE PREVIEW */}
      {isEditingLocation && selectedLocation && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white w-full max-w-xl max-h-[90vh] rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden animate-in zoom-in-95">
            {/* Sticky Header */}
            <div className="p-4 bg-gradient-to-r from-[#07563D] to-[#0a7a57] text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <MapIcon className="w-4 h-4 text-emerald-300" />
                <h3 className="font-bold text-sm">
                  {selectedLocation.id ? 'Edit Work Location & Google Maps Geofence' : 'Create Work Location'}
                </h3>
              </div>
              <button
                onClick={() => setIsEditingLocation(false)}
                className="text-white/80 hover:text-white text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Scrollable Body & Sticky Footer */}
            <form onSubmit={handleSaveLocation} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 space-y-3.5 text-xs overflow-y-auto flex-1">
                {/* 1. Paste Google Maps Link / DMS Coordinates / Search Input */}
                <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl space-y-2">
                  <div className="flex items-center justify-between">
                    <label className="text-blue-900 font-bold flex items-center gap-1 text-xs">
                      <LinkIcon className="w-3.5 h-3.5 text-blue-700" /> Paste Google Maps Link / DMS Coordinates
                    </label>
                    <span className="text-[10px] text-blue-600 font-mono">11°05'05.0"N 77°07'34.0"E</span>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={googleMapsUrlInput}
                      onChange={(e) => setGoogleMapsUrlInput(e.target.value)}
                      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); handleProcessGoogleMapsLink(); } }}
                      placeholder="Paste link (https://maps.app.goo.gl/...) or 11.0844364, 77.1262627"
                      className="flex-1 px-3 py-2 bg-white border border-blue-300 rounded-xl focus:ring-1 focus:ring-blue-600 focus:outline-none text-xs font-mono"
                    />
                    <Button
                      type="button"
                      size="sm"
                      onClick={handleProcessGoogleMapsLink}
                      disabled={isProcessingGmapsLink || !googleMapsUrlInput.trim()}
                      className="bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold px-3 py-2 rounded-xl cursor-pointer"
                    >
                      <Sparkles className={cn("w-3.5 h-3.5 mr-1", isProcessingGmapsLink && "animate-spin")} />
                      Apply
                    </Button>
                  </div>
                  <div className="flex items-center justify-between pt-1 text-[11px] text-blue-700">
                    <span>💡 <strong>Supported:</strong> Google Maps links, Place URLs, DMS (11°03'55"N), or Lat, Long</span>
                  </div>
                </div>

                {/* 2. Device Sensor GPS Button */}
                <div className="p-2.5 bg-gray-50 border border-gray-200 rounded-xl flex items-center justify-between">
                  <div>
                    <strong className="text-gray-800 block font-semibold text-xs">Live Device GPS Sensor</strong>
                    <span className="text-[11px] text-gray-500">Detect your current position directly</span>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={handleDetectModalCoordinates}
                    disabled={isDetectingModalGps}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg border-gray-300 cursor-pointer"
                  >
                    <Locate className={cn("w-3.5 h-3.5 mr-1", isDetectingModalGps && "animate-spin")} />
                    {isDetectingModalGps ? 'Locating...' : 'Use Device GPS'}
                  </Button>
                </div>

                {/* 3. Facility Name & Code */}
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Facility / Location Name:</label>
                  <input
                    type="text"
                    required
                    value={selectedLocation.name || ''}
                    onChange={(e) => setSelectedLocation({ ...selectedLocation, name: e.target.value })}
                    placeholder="e.g. Joy Corporate Solutions Private Limited (HQ)"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none font-semibold"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-gray-700 font-semibold mb-1">Location Code:</label>
                    <input
                      type="text"
                      required
                      value={selectedLocation.code || ''}
                      onChange={(e) => setSelectedLocation({ ...selectedLocation, code: e.target.value })}
                      placeholder="LOC-JOY-HQ"
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none uppercase font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-700 font-semibold mb-1">Location Type:</label>
                    <select
                      value={selectedLocation.location_type || 'OFFICE'}
                      onChange={(e) => setSelectedLocation({ ...selectedLocation, location_type: e.target.value as any })}
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none"
                    >
                      <option value="OFFICE">Office / HQ</option>
                      <option value="FACTORY">Factory / Production</option>
                      <option value="BRANCH">Branch Office</option>
                      <option value="WAREHOUSE">Warehouse</option>
                      <option value="PROJECT_SITE">Project Site</option>
                      <option value="CLIENT_SITE">Client Site</option>
                    </select>
                  </div>
                </div>

                {/* 4. Exact Coordinates */}
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-gray-700 font-semibold mb-1">Latitude:</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={selectedLocation.latitude !== undefined ? selectedLocation.latitude : ''}
                      onChange={(e) => setSelectedLocation({ ...selectedLocation, latitude: parseFloat(e.target.value) || 0 })}
                      placeholder="11.0844364"
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none font-mono font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-gray-700 font-semibold mb-1">Longitude:</label>
                    <input
                      type="number"
                      step="any"
                      required
                      value={selectedLocation.longitude !== undefined ? selectedLocation.longitude : ''}
                      onChange={(e) => setSelectedLocation({ ...selectedLocation, longitude: parseFloat(e.target.value) || 0 })}
                      placeholder="77.1262627"
                      className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none font-mono font-bold"
                    />
                  </div>
                </div>

                {/* 5. Google Maps Satellite/Map Live Preview */}
                {selectedLocation.latitude !== undefined && selectedLocation.longitude !== undefined && (
                  <div className="rounded-xl overflow-hidden border border-gray-200 h-44 bg-slate-900 relative">
                    <iframe
                      title="Modal Google Maps Preview"
                      width="100%"
                      height="100%"
                      frameBorder="0"
                      loading="lazy"
                      src={`https://maps.google.com/maps?q=${selectedLocation.latitude},${selectedLocation.longitude}&hl=en&z=17&t=${modalMapType}&output=embed`}
                      className="w-full h-full"
                    />

                    {/* Satellite / Map toggle in modal */}
                    <div className="absolute top-2 right-2 flex gap-1 bg-slate-900/90 p-1 rounded-lg border border-slate-700 backdrop-blur-xs">
                      <button
                        type="button"
                        onClick={() => setModalMapType('m')}
                        className={cn("px-2 py-0.5 text-[10px] rounded font-semibold cursor-pointer", modalMapType === 'm' ? "bg-white text-gray-900" : "text-white/80")}
                      >
                        Map
                      </button>
                      <button
                        type="button"
                        onClick={() => setModalMapType('k')}
                        className={cn("px-2 py-0.5 text-[10px] rounded font-semibold cursor-pointer", modalMapType === 'k' ? "bg-white text-gray-900" : "text-white/80")}
                      >
                        Satellite
                      </button>
                    </div>

                    <div className="absolute bottom-2 left-2 bg-slate-900/90 border border-slate-700 px-2 py-1 rounded-lg text-[10px] text-slate-200 backdrop-blur-xs flex items-center gap-1.5 font-mono">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      {Number(selectedLocation.latitude).toFixed(6)}°, {Number(selectedLocation.longitude).toFixed(6)}°
                    </div>
                  </div>
                )}

                {/* 6. Radius Slider */}
                <div className="space-y-1">
                  <div className="flex justify-between">
                    <label className="text-gray-700 font-semibold">Geofence Radius (Meters):</label>
                    <strong className="text-[#07563D] font-mono">{selectedLocation.geofence_radius_meters || 100}m</strong>
                  </div>
                  <input
                    type="range"
                    min="25"
                    max="1000"
                    step="25"
                    value={selectedLocation.geofence_radius_meters || 100}
                    onChange={(e) => setSelectedLocation({ ...selectedLocation, geofence_radius_meters: parseInt(e.target.value, 10) })}
                    className="w-full accent-[#07563D] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-gray-400 font-mono">
                    <span>50m (Office)</span>
                    <span>100m (HQ)</span>
                    <span>300m (Factory)</span>
                    <span>1000m (Plant)</span>
                  </div>
                </div>

                {/* 7. Resolved Physical Address */}
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Physical Address / Street / Plus Code:</label>
                  <input
                    type="text"
                    value={selectedLocation.address || ''}
                    onChange={(e) => setSelectedLocation({ ...selectedLocation, address: e.target.value })}
                    placeholder="D.No: 2 31 A9, Annur Road, Thennampalayam, Sulur, Arasur, Coimbatore"
                    className="w-full px-3 py-2 border border-gray-200 rounded-xl focus:ring-1 focus:ring-[#07563D] focus:outline-none"
                  />
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsEditingLocation(false)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 font-semibold hover:bg-gray-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingLocation}
                  className="px-5 py-2 bg-[#07563D] hover:bg-[#064e37] disabled:opacity-50 text-white font-bold rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  {isSavingLocation && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  Save Location
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* EMPLOYEE WORK LOCATION ASSIGNMENT MODAL */}
      {isMappingEmployee && selectedEmpForMapping && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="bg-white w-full max-w-lg max-h-[90vh] rounded-2xl shadow-2xl border border-gray-200 flex flex-col overflow-hidden animate-in zoom-in-95">
            {/* Sticky Header */}
            <div className="p-4 bg-gradient-to-r from-blue-700 to-indigo-800 text-white flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-blue-200" />
                <h3 className="font-bold text-sm">
                  Map Locations for {selectedEmpForMapping.display_name || selectedEmpForMapping.name}
                </h3>
              </div>
              <button
                onClick={() => setIsMappingEmployee(false)}
                className="text-white/80 hover:text-white text-sm font-bold cursor-pointer"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEmployeeMapping} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              <div className="p-5 space-y-4 text-xs overflow-y-auto flex-1">
                <div className="p-3 bg-blue-50/80 border border-blue-100 rounded-xl">
                  <span className="text-[11px] text-gray-500 block">Configuring Staff Member:</span>
                  <strong className="text-blue-950 text-sm font-bold block">
                    {selectedEmpForMapping.display_name || selectedEmpForMapping.name}
                  </strong>
                  <span className="text-[11px] text-blue-700 font-mono">
                    {selectedEmpForMapping.employee_code || selectedEmpForMapping.id} • {getEmpDepartmentName(selectedEmpForMapping) || 'General'}
                  </span>
                </div>

                <div>
                  <label className="block text-gray-800 font-bold mb-1.5">
                    Authorized Work Locations (Multiple Allowed):
                  </label>
                  <div className="space-y-2 max-h-48 overflow-y-auto border border-gray-200 rounded-xl p-2.5">
                    {locations.map((loc) => {
                      const isChecked = mappedLocationIds.includes(loc.id);
                      return (
                        <label
                          key={loc.id}
                          className={cn(
                            "flex items-center justify-between p-2 rounded-lg border transition-all cursor-pointer",
                            isChecked ? "bg-blue-50/80 border-blue-300 text-blue-950 font-semibold" : "bg-white border-gray-100 hover:bg-gray-50 text-gray-700"
                          )}
                        >
                          <div className="flex items-center gap-2.5">
                            <input
                              type="checkbox"
                              checked={isChecked}
                              onChange={(e) => {
                                if (e.target.checked) {
                                  setMappedLocationIds([...mappedLocationIds, loc.id]);
                                  if (!primaryLocationId) setPrimaryLocationId(loc.id);
                                } else {
                                  const updated = mappedLocationIds.filter((id) => id !== loc.id);
                                  setMappedLocationIds(updated);
                                  if (primaryLocationId === loc.id) {
                                    setPrimaryLocationId(updated[0] || '');
                                  }
                                }
                              }}
                              className="rounded-sm text-blue-600 focus:ring-blue-500 accent-blue-600"
                            />
                            <div>
                              <span className="block text-xs font-semibold">{loc.name}</span>
                              <span className="text-[10px] text-gray-400 font-mono">Radius: {loc.geofence_radius_meters}m • {loc.code}</span>
                            </div>
                          </div>

                          {isChecked && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPrimaryLocationId(loc.id);
                              }}
                              className={cn(
                                "px-2 py-0.5 text-[10px] rounded-md font-bold transition-all cursor-pointer",
                                primaryLocationId === loc.id
                                  ? "bg-blue-700 text-white shadow-2xs"
                                  : "bg-gray-100 hover:bg-blue-100 text-gray-600 hover:text-blue-800"
                              )}
                            >
                              {primaryLocationId === loc.id ? '★ Primary HQ' : 'Set Primary'}
                            </button>
                          )}
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Sticky Footer */}
              <div className="p-4 bg-gray-50 border-t border-gray-100 flex items-center justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setIsMappingEmployee(false)}
                  className="px-4 py-2 border border-gray-300 rounded-xl text-gray-700 font-semibold hover:bg-gray-100 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSavingMapping}
                  className="px-5 py-2 bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white font-bold rounded-xl shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  {isSavingMapping ? 'Saving Mapping...' : 'Save Mapping'}
                </button>
              </div>
            </form>
          </div>  
        </div>
      )}
    </div>
  );
};
