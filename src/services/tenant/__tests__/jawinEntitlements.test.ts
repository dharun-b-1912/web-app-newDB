import { describe, it, expect, beforeEach } from 'vitest';
import { featureEntitlementService } from '../featureEntitlementService';

describe('Jawin Technocrafts entitlement filtering', () => {
  const orgId = 'c2946ee3-a16b-4691-8192-4f5a56ca5005';
  const store: Record<string, string> = {};

  beforeEach(() => {
    store[`workforce_tenant_plan_${orgId}`] = 'Professional';
    store[`workforce_feature_entitlements_${orgId}`] = JSON.stringify({
      vendor_management: false,
      client_billing: false,
      fleet_tracking: false,
      face_attend: false,
      lms: false,
      system_diagnostics: false,
      audit_control: false,
      garment_workforce: false,
    });
    (globalThis as any).window = globalThis;
    (globalThis as any).localStorage = {
      getItem: (k: string) => store[k] ?? null,
      setItem: (k: string, v: string) => { store[k] = v; },
      removeItem: (k: string) => { delete store[k]; },
    };
  });

  it('hides vendor, fleet/shift tracking, FaceAttend, audit/diagnostics, and LMS menus while keeping core HR & attendance visible', () => {
    const hidden = [
      'vendor-portal', 'vendor-directory', 'vendor-purchase-orders', 'vendor-attendance-recon',
      'client-billing', 'vendor-invoices', 'vendor-compliance',
      'vendor-workforce', 'vendor-attendance', 'vendor-leaderboard', 'vendor-assets', 'vendor-reports',
      'live-tracking', 'gps-travel-fare',
      'face-attend-dashboard',
      'calculation-audit', 'attendance-corrections', 'approval-history',
      'attendance-activity-logs', 'realtime-health',
      'lms-dashboard', 'lms-courses',
    ];
    for (const id of hidden) {
      expect(featureEntitlementService.isModuleEntitledForCurrentTenant(id, orgId), id).toBe(false);
    }

    expect(featureEntitlementService.isNavGroupEntitled('VENDOR & PROCUREMENT GOVERNANCE', orgId)).toBe(false);
    expect(featureEntitlementService.isNavGroupEntitled('VENDOR WORKFORCE & FIELD OPS', orgId)).toBe(false);
    expect(featureEntitlementService.isNavGroupEntitled('LEARNING & DEVELOPMENT', orgId)).toBe(false);
    expect(featureEntitlementService.isNavGroupEntitled('AUDIT & CONTROL', orgId)).toBe(false);

    const visible = [
      'dashboard', 'people', 'attendance', 'biometric', 'gps', 'geofences',
      'shifts', 'roster', 'leave', 'payroll-dashboard', 'helpdesk',
    ];
    for (const id of visible) {
      expect(featureEntitlementService.isModuleEntitledForCurrentTenant(id, orgId), id).toBe(true);
    }
  });
});
