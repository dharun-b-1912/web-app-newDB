// src/features/admin/subviews/SubscriptionView.tsx
// ============================================================
// Joy PeopleHR — Tenant Subscription Plan & Feature Entitlements Console
// Controls plan tiers, included modules, add-ons, and real-time portal visibility
// ============================================================

import React, { useState, useEffect } from 'react';
import { adminApi } from '../../../services/adminApi';
import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import {
  Cpu,
  CheckCircle2,
  Lock,
  Sparkles,
  Zap,
  Layers,
  RefreshCw,
  Clock,
  Briefcase,
  Award,
  GraduationCap,
  Plane,
  BarChart3,
  Users,
  Receipt,
  MapPin,
  FileCheck2,
  Scissors,
  Camera,
} from 'lucide-react';
import { useToast } from '../../../components/ui/Toast';
import { useTenant } from '../../../hooks/useTenant';
import { useAuth } from '../../../hooks/useAuth';
import { garmentEntitlementService } from '../../../services/garment/garmentEntitlementService';
import { faceAttendEntitlementService } from '../../../services/faceAttend/faceAttendEntitlementService';
import {
  featureEntitlementService,
  PlanTier,
  TenantFeatureKey,
  FEATURE_DISPLAY_NAMES,
} from '../../../services/tenant/featureEntitlementService';
import { supabase, supabaseAdmin } from '../../../lib/supabase';
import { getActiveOrgId } from '../../../services/attendance/biometricCommandService';

interface CommercialModuleCard {
  key: TenantFeatureKey;
  name: string;
  category: string;
  minPlan: PlanTier;
  icon: React.ElementType;
  description: string;
}

const COMMERCIAL_MODULE_CATALOGUE: CommercialModuleCard[] = [
  {
    key: 'recruitment',
    name: 'Recruitment & ATS Suite',
    category: 'Talent Acquisition',
    minPlan: 'Business',
    icon: Briefcase,
    description: 'Requisition approvals, job boards, candidate Kanban pipeline, automated offers & interviews.',
  },
  {
    key: 'performance',
    name: 'Performance & 360° Appraisals',
    category: 'Talent Development',
    minPlan: 'Enterprise',
    icon: Award,
    description: 'Goals, OKRs, KPI library, 360° reviews, calibration matrix, and continuous feedback.',
  },
  {
    key: 'lms',
    name: 'Learning & Development (LMS)',
    category: 'Talent Development',
    minPlan: 'Business',
    icon: GraduationCap,
    description: 'Video courses, SCORM compliance quizzes, certifications, and automated skill gap tracks.',
  },
  {
    key: 'travel_expense',
    name: 'Travel & Expense Desk',
    category: 'Finance & Reimbursements',
    minPlan: 'Business',
    icon: Plane,
    description: 'Multi-currency expense claims, receipt OCR, policy audits, and direct payroll reimbursement.',
  },
  {
    key: 'vendor_management',
    name: 'Vendor Workforce & Procurement',
    category: 'External Workforce',
    minPlan: 'Enterprise',
    icon: Users,
    description: 'Contractor management, purchase orders, 3-way match, contractor attendance & statutory compliance.',
  },
  {
    key: 'client_billing',
    name: 'Client Wage Billing & Invoicing',
    category: 'Commercial Billing',
    minPlan: 'Enterprise',
    icon: Receipt,
    description: 'Client wage invoicing, commercial markup formulas, billable runs, and multi-sheet GST billing.',
  },
  {
    key: 'biometric',
    name: 'Biometric Hardware Push Gateway',
    category: 'Hardware & IoT',
    minPlan: 'Enterprise',
    icon: Cpu,
    description: 'Direct cloud sync connector for Mantra, eSSL, Suprema, and ZKTeco biometrics & turnstiles.',
  },
  {
    key: 'analytics',
    name: 'Advanced BI Analytics & Reports',
    category: 'Intelligence & Insights',
    minPlan: 'Business',
    icon: BarChart3,
    description: 'Interactive executive HR & finance dashboards, retention heatmaps, and custom report builder.',
  },
  {
    key: 'shifts',
    name: 'Shift Scheduling & Roster Matrix',
    category: 'Workforce Operations',
    minPlan: 'Professional',
    icon: Clock,
    description: 'Complex rotational shifts, night allowance calculations, overtime requests, and auto-rosters.',
  },
  {
    key: 'gps',
    name: 'GPS & Mobile Geofence Clocking',
    category: 'Field Operations',
    minPlan: 'Professional',
    icon: MapPin,
    description: 'Geofenced mobile check-ins with radius validation and field force location tracking.',
  },
  {
    key: 'onboarding',
    name: 'Onboarding & Document Collection',
    category: 'Core HR Lifecycle',
    minPlan: 'Professional',
    icon: FileCheck2,
    description: 'Digital pre-boarding candidate conversion, statutory document upload, and automated welcome kits.',
  },
  {
    key: 'garment_workforce' as any,
    name: 'Garment & Piece-Rate Workforce',
    category: 'Manufacturing & Piece-Rate',
    minPlan: 'Business',
    icon: Scissors,
    description: 'Factory production units, sewing lines, styles, operations, daily piece tracking, and piece-rate payroll.',
  },
  {
    key: 'face_attend' as any,
    name: 'JOY FaceAttend Biometrics',
    category: 'Hardware & IoT',
    minPlan: 'Professional',
    icon: Camera,
    description: 'AI 1:1 facial verification, anti-spoof liveness detection, and mobile camera clocking.',
  },
];

export const SubscriptionView: React.FC = () => {
  const { showToast } = useToast();
  const { organization } = useTenant();
  const { user } = useAuth();
  const isPlatformSuperAdmin = user?.role === 'Super Admin' || (user as any)?.is_platform_admin === true;
  // Plan switcher is strictly restricted to Super Admin, never shown to regular tenant admins
  const showPlanSwitcher = isPlatformSuperAdmin;

  const [currentPlan, setCurrentPlan] = useState<PlanTier>(() =>
    organization?.plan ? (organization.plan as PlanTier) : featureEntitlementService.getCurrentTenantPlan()
  );
  const [features, setFeatures] = useState<Record<TenantFeatureKey, boolean>>(() =>
    featureEntitlementService.getTenantFeatures()
  );
  const [addonStates, setAddonStates] = useState<Record<string, boolean>>({
    garment_workforce: false,
    face_attend: false,
  });
  const [subInfo, setSubInfo] = useState(() => adminApi.getSubscription(organization));
  const [realtimeHeadcount, setRealtimeHeadcount] = useState<number | null>(null);

  const reloadEntitlements = async () => {
    const orgId = organization?.id || getActiveOrgId();
    if (orgId) {
      await featureEntitlementService.syncFromSupabase(orgId);
    }

    const plan = organization?.plan ? (organization.plan as PlanTier) : featureEntitlementService.getCurrentTenantPlan(orgId);
    setCurrentPlan(plan);
    setFeatures(featureEntitlementService.getTenantFeatures(orgId));
    setSubInfo(adminApi.getSubscription(organization));

    try {
      const client = supabaseAdmin || supabase;
      if (client && orgId) {
        const { count, error } = await client
          .from('employees')
          .select('id', { count: 'exact', head: true })
          .eq('organization_id', orgId);
        if (!error && typeof count === 'number') {
          setRealtimeHeadcount(count);
        }
      }
    } catch (_) {}

    try {
      const [gEnabled, fEnabled] = await Promise.all([
        garmentEntitlementService.isEnabled(orgId, true),
        faceAttendEntitlementService.isEnabled(orgId, true),
      ]);
      setAddonStates({
        garment_workforce: gEnabled,
        face_attend: fEnabled,
      });
    } catch (_) {}
  };

  useEffect(() => {
    reloadEntitlements();
    const handleUpdate = () => reloadEntitlements();
    window.addEventListener('tenant:plan_updated', handleUpdate);
    window.addEventListener('tenant:features_updated', handleUpdate);
    window.addEventListener('tenant:addons_updated', handleUpdate);
    window.addEventListener('garment:entitlement-changed', handleUpdate);

    return () => {
      window.removeEventListener('tenant:plan_updated', handleUpdate);
      window.removeEventListener('tenant:features_updated', handleUpdate);
      window.removeEventListener('tenant:addons_updated', handleUpdate);
      window.removeEventListener('garment:entitlement-changed', handleUpdate);
    };
  }, [organization?.id]);

  const handleSelectPlan = (newPlan: PlanTier) => {
    featureEntitlementService.setTenantPlan(newPlan);
    reloadEntitlements();
    showToast(`Switched active subscription plan to ${newPlan}. Portal navigation & page access updated.`);
  };

  const handleToggleAddon = async (featureKey: string, currentlyEnabled: boolean) => {
    const nextState = !currentlyEnabled;
    const orgId = organization?.id || '0c621892-e938-4707-9957-13534ea32c19';

    if (featureKey === 'garment_workforce') {
      try {
        await garmentEntitlementService.setEnabled(orgId, nextState);
        setAddonStates((prev) => ({ ...prev, garment_workforce: nextState }));
        showToast(
          nextState
            ? '✓ Garment & Piece-Rate Workforce enabled. Visible in Web & Mobile for relevant workers/supervisors.'
            : '✓ Garment & Piece-Rate Workforce disabled. Hidden across Web & Mobile.',
          'success'
        );
      } catch (err: any) {
        showToast(err.message || 'Failed to update garment add-on', 'error');
      }
      return;
    }

    if (featureKey === 'face_attend') {
      try {
        await faceAttendEntitlementService.setEnabled(orgId, nextState, user?.id);
        setAddonStates((prev) => ({ ...prev, face_attend: nextState }));
        showToast(
          nextState
            ? '✓ JOY FaceAttend add-on enabled for organization.'
            : '✓ JOY FaceAttend add-on disabled for organization.',
          'success'
        );
      } catch (err: any) {
        showToast(err.message || 'Failed to update FaceAttend add-on', 'error');
      }
      return;
    }

    featureEntitlementService.setFeatureOverride(featureKey as TenantFeatureKey, nextState);
    reloadEntitlements();
    showToast(
      nextState
        ? `Added ${FEATURE_DISPLAY_NAMES[featureKey as TenantFeatureKey] || featureKey} add-on. Module is now visible in the portal.`
        : `Removed ${FEATURE_DISPLAY_NAMES[featureKey as TenantFeatureKey] || featureKey} add-on. Module is now hidden.`
    );
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="bg-gradient-to-r from-white via-emerald-50/20 to-white p-6 rounded-3xl border border-gray-200/80 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="p-2 rounded-xl bg-emerald-100/70 text-[#07563D]">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-xl font-black text-gray-900 tracking-tight">
              Subscription Plan & Commercial Entitlements
            </h2>
          </div>
          <p className="text-xs text-gray-500 max-w-2xl leading-relaxed">
            Modules and tables in the portal are dynamically rendered based on your active subscription plan and purchased add-ons.
            Unsubscribed modules are hidden from navigation and guarded against unauthorized access.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <Badge
            variant={
              currentPlan === 'Enterprise'
                ? 'emerald'
                : currentPlan === 'Business'
                ? 'purple'
                : currentPlan === 'Professional'
                ? 'amber'
                : 'gray'
            }
            className="text-xs px-3 py-1 font-black uppercase tracking-wider"
          >
            {currentPlan} Tier Active
          </Badge>
          <Button
            size="sm"
            variant="outline"
            onClick={reloadEntitlements}
            className="border-gray-200 text-xs font-semibold gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Sync
          </Button>
        </div>
      </div>

      {/* Plan Tier Selector (Interactive Simulation / Upgrade Switcher for Admin only) */}
      {showPlanSwitcher ? (
        <div className="bg-white p-6 rounded-3xl border border-gray-200/80 shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-sm font-black text-gray-900 tracking-tight flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-600" />
                <span>Select Active Plan Tier</span>
              </h3>
              <p className="text-xs text-gray-500">
                Switching plans immediately reconfigures portal navigation visibility and access permissions across all client users.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-1">
            {(['Starter', 'Professional', 'Business', 'Enterprise'] as PlanTier[]).map((plan) => {
              const isSelected = currentPlan === plan;
              return (
                <button
                  key={plan}
                  type="button"
                  onClick={() => handleSelectPlan(plan)}
                  className={`p-4 rounded-2xl border text-left transition-all duration-200 cursor-pointer relative overflow-hidden ${
                    isSelected
                      ? 'border-[#07563D] bg-emerald-50/40 ring-2 ring-[#07563D]/20 shadow-xs'
                      : 'border-gray-200/90 bg-white hover:border-gray-300 hover:bg-gray-50/50'
                  }`}
                >
                  {isSelected && (
                    <div className="absolute top-2 right-2">
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#07563D] text-white">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      </span>
                    </div>
                  )}
                  <div className="font-black text-sm text-gray-900 flex items-center gap-1.5">
                    <span>{plan}</span>
                  </div>
                  <div className="text-[11px] text-gray-500 mt-1 leading-snug">
                    {plan === 'Starter' && 'Core HR, ESS, Basic Attendance & Standard Payroll.'}
                    {plan === 'Professional' && 'Adds Shift Rostering, GPS Geofencing & Statutory Payroll.'}
                    {plan === 'Business' && 'Adds ATS Recruitment, LMS Training, Expense Desk & BI.'}
                    {plan === 'Enterprise' && 'Unlimited: Vendor Workforce, Biometric Push, 360 Appraisals.'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="bg-gradient-to-r from-emerald-50 via-teal-50/60 to-emerald-50/40 p-6 rounded-3xl border border-emerald-200/90 shadow-2xs space-y-2">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-emerald-700" />
            <h3 className="text-base font-black text-gray-900 tracking-tight">{currentPlan} Production License Active</h3>
            <Badge variant="emerald" className="text-[10px] font-bold">{currentPlan} Contract Active</Badge>
          </div>
          <p className="text-xs text-gray-600 max-w-3xl leading-relaxed">
            {currentPlan === 'Enterprise'
              ? 'Your organization is fully licensed with Enterprise Tier access. All enterprise features, including Attendance Roster Matrix, GPS Geofencing, Automated Statutory Onboarding, Vendor Management, and Hardware Push Gateway, are active and provisioned centrally by Super Admin.'
              : `Your organization is licensed on the ${currentPlan} plan. Active modules and seat quotas are provisioned centrally by Super Admin according to your commercial agreement.`}
          </p>
        </div>
      )}

      {/* Headcount Capacity & Plan Health */}
      {(() => {
        const displayEmployees = realtimeHeadcount ?? subInfo.active_employees;
        const displaySeatLimit = Number((organization as any)?.seat_limit) || subInfo.employee_limit;
        const isSeatLocked = Boolean((organization as any)?.seat_limit_locked);
        const storageQuotaGb = Number((organization as any)?.storage_quota_gb) || 50;
        const displayCycle = (organization as any)?.billing_cycle || subInfo.billing_cycle;
        return (
          <div className="bg-white p-6 rounded-3xl border border-gray-200/80 shadow-xs grid grid-cols-1 md:grid-cols-3 gap-6">
            <div>
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">License Capacity</span>
              <div className="text-2xl font-black text-gray-900 mt-1 flex items-center gap-2">
                <span>{displayEmployees} <span className="text-xs font-semibold text-gray-400">/ {displaySeatLimit} Seats</span></span>
                {isSeatLocked && <Badge variant="emerald" className="text-[10px]">Locked</Badge>}
              </div>
              <div className="w-full bg-gray-100 h-2 rounded-full overflow-hidden mt-3">
                <div
                  className="bg-[#07563D] h-full transition-all duration-500"
                  style={{ width: `${Math.min(100, displaySeatLimit > 0 ? (displayEmployees / displaySeatLimit) * 100 : 0)}%` }}
                />
              </div>
              <p className="text-[11px] text-gray-500 mt-2 font-medium">
                Document Vault Quota: <span className="font-bold text-gray-800">{storageQuotaGb} GB</span>
              </p>
            </div>

            <div>
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Commercial Billing Cycle</span>
              <div className="text-base font-black text-gray-900 mt-1 flex items-center gap-2">
                <span>{displayCycle} Subscription</span>
                <Badge variant="emerald" className="text-[10px]">Active</Badge>
              </div>
              <p className="text-xs text-gray-500 mt-1">Next scheduled renewal: {subInfo.renewal_date}</p>
            </div>

            <div>
              <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">Organization & Domain Scope</span>
              <div className="text-base font-black text-gray-900 mt-1">
                Dedicated {currentPlan} Organization
              </div>
              <p className="text-xs text-emerald-800 font-medium mt-1">
                ✓ Automated statutory compliance & tenant isolation enabled
              </p>
            </div>
          </div>
        );
      })()}

      {/* Module Entitlement & Visibility Matrix */}
      <div className="bg-white p-6 rounded-3xl border border-gray-200/80 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-gray-100">
          <div>
            <h3 className="text-sm font-black text-gray-900 tracking-tight flex items-center gap-2">
              <Zap className="w-4 h-4 text-emerald-600" />
              <span>Commercial Modules & Live Entitlements Matrix</span>
            </h3>
            <p className="text-xs text-gray-500">
              Centrally managed by Joy PeopleHR Platform Super Admin. Features and enterprise capabilities are provisioned in real-time according to your commercial contract.
            </p>
          </div>
          <span className="text-[11px] font-bold text-gray-500">
            {Object.values(features).filter(Boolean).length} Active Capabilities
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {COMMERCIAL_MODULE_CATALOGUE.map((mod) => {
            const isEnabled = ((mod.key as string) === 'garment_workforce' || (mod.key as string) === 'face_attend')
              ? (addonStates[mod.key] ?? false)
              : (features[mod.key] ?? false);
            const Icon = mod.icon;

            return (
              <div
                key={mod.key}
                className={`p-4 rounded-2xl border transition-all duration-200 flex items-start justify-between gap-4 ${
                  isEnabled
                    ? 'border-emerald-200/90 bg-emerald-50/20 shadow-2xs'
                    : 'border-gray-200/80 bg-gray-50/40 opacity-75'
                }`}
              >
                <div className="flex items-start gap-3 min-w-0">
                  <div
                    className={`p-2.5 rounded-xl shrink-0 mt-0.5 ${
                      isEnabled ? 'bg-emerald-100 text-[#07563D]' : 'bg-gray-200 text-gray-500'
                    }`}
                  >
                    <Icon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <h4 className="text-xs font-black text-gray-900 tracking-tight">{mod.name}</h4>
                      {isEnabled ? (
                        <Badge variant="emerald" className="text-[10px] px-2 py-0.5 font-bold">
                          Visible in Portal
                        </Badge>
                      ) : (
                        <Badge variant="gray" className="text-[10px] px-2 py-0.5 font-bold flex items-center gap-1">
                          <Lock className="w-2.5 h-2.5" />
                          Hidden in Portal
                        </Badge>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-500 mt-1 leading-snug">{mod.description}</p>
                    <div className="mt-2 text-[10px] text-gray-400 font-semibold flex items-center gap-2">
                      <span>Baseline Tier: <strong className="text-gray-700">{mod.minPlan}+</strong></span>
                      <span>•</span>
                      <span>Category: <span className="text-gray-600">{mod.category}</span></span>
                    </div>
                  </div>
                </div>

                <div className="shrink-0 pt-1">
                  {isEnabled ? (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold text-emerald-800 bg-emerald-100/80 border border-emerald-300/80 shadow-2xs">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                      Provisioned
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold text-gray-500 bg-gray-100 border border-gray-200">
                      <Lock className="w-3 h-3 text-gray-400" />
                      Super Admin Gated
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
