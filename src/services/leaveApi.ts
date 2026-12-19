import {
  CompOffGrant,
  Holiday,
  HolidayCalendar,
  LeaveAdjustment,
  LeaveApproval,
  LeaveAuditLog,
  LeaveDelegation,
  LeaveEncashmentRequest,
  LeaveEntitlement,
  LeaveLedgerTransaction,
  LeavePolicy,
  LeaveRequest,
  LeaveType,
  LedgerTransactionType,
  AccrualExecutionLog,
  LeaveException,
} from '../types/leave';
import { supabase, supabaseAdmin, isSupabaseEnabled } from '../lib/supabase';
import { hrEventBus } from './hrEventBus';
import { attendanceRosterService } from './attendance/attendanceRosterService';
import { notificationService } from './notification/notificationService';
import { leaveEngine } from './leave/leaveEngine';
import { api } from './api';
import { safeStorage } from '../utils/storageQuotaManager';

const STORAGE_KEYS = {
  LEAVE_TYPES: 'workforce_leave_types_v2',
  LEAVE_POLICIES: 'workforce_leave_policies_v2',
  HOLIDAY_CALENDARS: 'workforce_holiday_calendars_v2',
  HOLIDAYS: 'workforce_holidays_v2',
  ENTITLEMENTS: 'workforce_leave_entitlements_v2',
  REQUESTS: 'workforce_leave_requests_v2',
  APPROVALS: 'workforce_leave_approvals_v2',
  ADJUSTMENTS: 'workforce_leave_adjustments_v2',
  ENCASHMENT_REQUESTS: 'workforce_leave_encashments_v2',
  ENCASHMENTS: 'workforce_leave_encashments_v2',
  DELEGATIONS: 'workforce_leave_delegations_v2',
  LEDGER: 'workforce_leave_ledger_v2',
  AUDIT_LOGS: 'workforce_leave_audit_logs_v2',
  ACCRUAL_LOGS: 'workforce_accrual_logs_v2',
  EXCEPTIONS: 'workforce_leave_exceptions_v2',
  COMP_OFF_GRANTS: 'workforce_comp_off_grants_v2',
  COMP_OFFS: 'workforce_comp_off_grants_v2',
};

const isValidUUID = (id?: string | null): boolean => {
  if (!id) return false;
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);
};

export const resolveAuthoritativeLeaveTypeId = (idOrCode?: string | null): string => {
  if (!idOrCode) return '0f2240de-0ac5-4178-8f1d-20a68114f48d';
  if (isValidUUID(idOrCode)) return idOrCode;
  const upper = String(idOrCode).trim().toUpperCase();
  if (upper.includes('SL') || upper.includes('SICK')) return '0f2240de-0ac5-4178-8f1d-20a68114f48e';
  if (upper.includes('PL') || upper.includes('EL') || upper.includes('EARNED') || upper.includes('PRIVILEGE')) return '0f2240de-0ac5-4178-8f1d-20a68114f48f';
  return '0f2240de-0ac5-4178-8f1d-20a68114f48d'; // Default CL
};

const ensureUUID = (id?: string | null): string => {
  if (id && isValidUUID(id)) return id;
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
};

const mapCanonicalToLedgerType = (entryType: string): import('../types/leave').LedgerTransactionType => {
  switch ((entryType || '').toUpperCase()) {
    case 'CONSUMPTION': return 'Consumption';
    case 'ACCRUAL': return 'Accrual';
    case 'ADJUSTMENT': return 'Adjustment';
    case 'CARRY_FORWARD': return 'CarryForward';
    case 'ENCASHMENT': return 'Encashment';
    case 'LAPSE': return 'Expiry';
    default: return 'Adjustment';
  }
};

export function getActiveOrgId(): string {
  if (typeof window !== 'undefined') {
    try {
      const activeCompStr = localStorage.getItem('workforce_active_company');
      if (activeCompStr) {
        const parsed = JSON.parse(activeCompStr);
        if (parsed?.organization_id && isValidUUID(parsed.organization_id)) return parsed.organization_id;
        if (parsed?.id && isValidUUID(parsed.id)) return parsed.id;
      }
    } catch { }
    try {
      const cached = localStorage.getItem('workforce_active_org_id') || localStorage.getItem('joy_active_tenant_id');
      if (cached && isValidUUID(cached)) return cached;
    } catch { }
    try {
      const activeOrg = localStorage.getItem('workforce_active_org') || localStorage.getItem('workforce_active_organization');
      if (activeOrg) {
        const parsed = JSON.parse(activeOrg);
        if (parsed?.organization_id && isValidUUID(parsed.organization_id)) return parsed.organization_id;
        if (parsed?.id && isValidUUID(parsed.id)) return parsed.id;
      }
    } catch { }
    try {
      const c = api.getActiveCompany();
      if (c?.organization_id && isValidUUID(c.organization_id)) return c.organization_id;
      if (c?.id && isValidUUID(c.id)) return c.id;
    } catch { }
    try {
      const u = api.getCurrentUser();
      if (u?.organization_id && isValidUUID(u.organization_id)) return u.organization_id;
    } catch { }
  }
  return 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
}

// Purge legacy and unpartitioned mock data from browser localStorage once
try {
  if (typeof window !== 'undefined' && window.localStorage) {
    const legacyKeys = [
      'workforce_leave_exceptions_v1',
      'workforce_accrual_logs_v1',
      'workforce_comp_offs_v1',
      'workforce_leave_encashments_v1',
      'workforce_leave_adjustments_v1',
      'workforce_leave_entitlements_v1',
      'workforce_leave_ledger_v1',
      'workforce_leave_requests_v1',
      'workforce_leave_approvals_v1',
      // Clean unpartitioned v2 keys so they do not leak cross-tenant
      'workforce_leave_requests_v2',
      'workforce_leave_entitlements_v2',
      'workforce_leave_ledger_v2',
    ];
    legacyKeys.forEach(k => window.localStorage.removeItem(k));
  }
} catch (_) { }

// Default seed data
const initialLeaveTypes: LeaveType[] = [
  {
    id: '0f2240de-0ac5-4178-8f1d-20a68114f48d',
    code: 'CL',
    name: 'Casual Leave',
    description: 'For short-notice personal or urgent emergency matters.',
    category: 'Paid',
    is_paid: true,
    is_active: true,
    gender_applicability: 'All',
    employment_types: ['Full Time', 'Probation', 'Confirmed'],
    min_service_days: 0,
    max_days_per_request: 3,
    min_days_per_request: 0.5,
    annual_quota: 12,
    accrual_frequency: 'Monthly',
    monthly_accrual_rate: 1.0,
    accrual_credit_day: 1,
    prorate_first_year: true,
    allow_half_day: true,
    allow_hourly: false,
    allow_negative_balance: false,
    allow_carry_forward: false,
    allow_encashment: false,
    attachment_required: false,
    approval_required: true,
    allow_backdated: true,
    max_backdated_days: 2,
    allow_future: true,
    allow_cancellation: true,
    allow_modification: true,
    converts_to_lop_if_exhausted: true,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '0f2240de-0ac5-4178-8f1d-20a68114f48e',
    code: 'SL',
    name: 'Sick Leave / Medical',
    description: 'For illness, medical checkups, or surgical recovery.',
    category: 'Paid',
    is_paid: true,
    is_active: true,
    gender_applicability: 'All',
    employment_types: ['Full Time', 'Probation', 'Confirmed'],
    min_service_days: 0,
    max_days_per_request: 14,
    min_days_per_request: 0.5,
    annual_quota: 10,
    accrual_frequency: 'Monthly',
    monthly_accrual_rate: 0.83,
    accrual_credit_day: 1,
    prorate_first_year: true,
    allow_half_day: true,
    allow_hourly: true,
    allow_negative_balance: true,
    allow_carry_forward: true,
    allow_encashment: false,
    attachment_required: true,
    attachment_mandatory_days_threshold: 2,
    approval_required: true,
    allow_backdated: true,
    max_backdated_days: 7,
    allow_future: false,
    allow_cancellation: true,
    allow_modification: true,
    converts_to_lop_if_exhausted: true,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: '0f2240de-0ac5-4178-8f1d-20a68114f48f',
    code: 'PL',
    name: 'Privilege / Earned Leave',
    description: 'Annual planned vacation leave accrued monthly.',
    category: 'Paid',
    is_paid: true,
    is_active: true,
    gender_applicability: 'All',
    employment_types: ['Full Time', 'Confirmed'],
    min_service_days: 90,
    max_days_per_request: 30,
    min_days_per_request: 1,
    annual_quota: 15,
    accrual_frequency: 'Monthly',
    monthly_accrual_rate: 1.25,
    accrual_credit_day: 1,
    prorate_first_year: true,
    allow_half_day: false,
    allow_hourly: false,
    allow_negative_balance: false,
    allow_carry_forward: true,
    allow_encashment: true,
    attachment_required: false,
    approval_required: true,
    allow_backdated: false,
    allow_future: true,
    allow_cancellation: true,
    allow_modification: true,
    converts_to_lop_if_exhausted: false,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'lt-ml',
    code: 'ML',
    name: 'Maternity Leave',
    description: 'Statutory maternity leave under Maternity Benefit Act.',
    category: 'Statutory',
    is_paid: true,
    is_active: true,
    gender_applicability: 'Female',
    employment_types: ['Full Time', 'Confirmed', 'Probation'],
    min_service_days: 80,
    max_days_per_request: 182,
    min_days_per_request: 30,
    allow_half_day: false,
    allow_hourly: false,
    allow_negative_balance: false,
    allow_carry_forward: false,
    allow_encashment: false,
    attachment_required: true,
    attachment_mandatory_days_threshold: 1,
    approval_required: true,
    allow_backdated: true,
    max_backdated_days: 14,
    allow_future: true,
    allow_cancellation: false,
    allow_modification: true,
    converts_to_lop_if_exhausted: false,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'lt-comp',
    code: 'COMP',
    name: 'Compensatory Off',
    description: 'Leave credited for working on a weekly off or public holiday.',
    category: 'Compensatory',
    is_paid: true,
    is_active: true,
    gender_applicability: 'All',
    employment_types: ['Full Time', 'Confirmed'],
    min_service_days: 0,
    max_days_per_request: 5,
    min_days_per_request: 0.5,
    allow_half_day: true,
    allow_hourly: false,
    allow_negative_balance: false,
    allow_carry_forward: false,
    allow_encashment: false,
    attachment_required: false,
    approval_required: true,
    allow_backdated: false,
    allow_future: true,
    allow_cancellation: true,
    allow_modification: true,
    converts_to_lop_if_exhausted: false,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'lt-lop',
    code: 'LOP',
    name: 'Loss of Pay (LWP)',
    description: 'Unpaid absence or exhausted leave balance.',
    category: 'Unpaid',
    is_paid: false,
    is_active: true,
    gender_applicability: 'All',
    employment_types: ['Full Time', 'Part Time', 'Contract', 'Probation'],
    min_service_days: 0,
    max_days_per_request: 90,
    min_days_per_request: 0.5,
    allow_half_day: true,
    allow_hourly: false,
    allow_negative_balance: true,
    allow_carry_forward: false,
    allow_encashment: false,
    attachment_required: false,
    approval_required: true,
    allow_backdated: true,
    max_backdated_days: 30,
    allow_future: true,
    allow_cancellation: true,
    allow_modification: true,
    converts_to_lop_if_exhausted: true,
    applicable_locations: ['All'],
    applicable_departments: ['All'],
    applicable_employee_groups: ['All'],
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

const initialHolidayCalendars: HolidayCalendar[] = [
  {
    id: 'hol-tn-2026',
    code: 'TN-2026',
    name: 'Tamil Nadu India Holidays 2026',
    description: 'Official statutory and regional holiday list for Coimbatore & Chennai branches.',
    company_id: 'comp-01',
    location_ids: ['loc-cbe-01', 'loc-che-01'],
    year: 2026,
    status: 'Active',
    weekly_offs: ['Saturday', 'Sunday'],
    alternate_saturdays: 'None',
    restricted_holiday_max_allowed: 2,
    is_default: true,
    created_at: '2026-01-01T00:00:00Z',
    holidays: [
      { id: 'tn-h1', calendar_id: 'hol-tn-2026', name: 'New Year Day', date: '2026-01-01', type: 'Restricted', is_optional: true, day_of_week: 'Thu', category: 'Cultural', description: 'Celebration of Gregorian New Year' },
      { id: 'tn-h2', calendar_id: 'hol-tn-2026', name: 'Pongal / Makar Sankranti', date: '2026-01-14', type: 'Mandatory', is_optional: false, day_of_week: 'Wed', category: 'Regional', description: 'Tamil Harvest Festival' },
      { id: 'tn-h3', calendar_id: 'hol-tn-2026', name: 'Thiruvalluvar Day', date: '2026-01-15', type: 'Mandatory', is_optional: false, day_of_week: 'Thu', category: 'Regional', description: 'Honoring saint-philosopher Thiruvalluvar' },
      { id: 'tn-h4', calendar_id: 'hol-tn-2026', name: 'Uzhavar Thirunal', date: '2026-01-16', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Regional', description: 'Farmers festival and celebration' },
      { id: 'tn-h5', calendar_id: 'hol-tn-2026', name: 'Republic Day', date: '2026-01-26', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'National Republic Day celebration' },
      { id: 'tn-h6', calendar_id: 'hol-tn-2026', name: 'Telugu / Tamil New Year (Ugadi / Puthandu)', date: '2026-03-20', type: 'Restricted', is_optional: true, day_of_week: 'Fri', category: 'Religious', description: 'Vernal equinox new year celebration' },
      { id: 'tn-h7', calendar_id: 'hol-tn-2026', name: 'Good Friday', date: '2026-04-03', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Christian remembrance of Good Friday' },
      { id: 'tn-h8', calendar_id: 'hol-tn-2026', name: 'Dr. B.R. Ambedkar Jayanti', date: '2026-04-14', type: 'Mandatory', is_optional: false, day_of_week: 'Tue', category: 'National', description: 'Commemoration of the father of the Constitution' },
      { id: 'tn-h9', calendar_id: 'hol-tn-2026', name: 'May Day / International Workers Day', date: '2026-05-01', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Statutory holiday honoring workers' },
      { id: 'tn-h10', calendar_id: 'hol-tn-2026', name: 'Bakrid / Eid al-Adha', date: '2026-05-27', type: 'Mandatory', is_optional: false, day_of_week: 'Wed', category: 'Religious', description: 'Islamic Feast of the Sacrifice' },
      { id: 'tn-h11', calendar_id: 'hol-tn-2026', name: 'Independence Day', date: '2026-08-15', type: 'Mandatory', is_optional: false, day_of_week: 'Sat', category: 'National', description: '79th Indian Independence Day' },
      { id: 'tn-h12', calendar_id: 'hol-tn-2026', name: 'Vinayakar Chathurthi', date: '2026-09-14', type: 'Restricted', is_optional: true, day_of_week: 'Mon', category: 'Religious', description: 'Ganesh Chaturthi festival' },
      { id: 'tn-h13', calendar_id: 'hol-tn-2026', name: 'Gandhi Jayanthi', date: '2026-10-02', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Mahatma Gandhi birthday commemoration' },
      { id: 'tn-h14', calendar_id: 'hol-tn-2026', name: 'Ayutha Pooja / Vijaya Dasami', date: '2026-10-20', type: 'Mandatory', is_optional: false, day_of_week: 'Tue', category: 'Regional', description: 'Dussehra and Saraswati/Ayudha Puja' },
      { id: 'tn-h15', calendar_id: 'hol-tn-2026', name: 'Deepavali Festival of Lights', date: '2026-11-08', type: 'Mandatory', is_optional: false, day_of_week: 'Sun', category: 'Religious', description: 'Major cultural festival of lights' },
      { id: 'tn-h16', calendar_id: 'hol-tn-2026', name: 'Christmas Day', date: '2026-12-25', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Christmas celebration' },
    ],
  },
  {
    id: 'hol-ka-2026',
    code: 'KA-2026',
    name: 'Karnataka Tech Hub Holidays 2026',
    description: 'Official statutory and regional holiday list for Bengaluru Electronic City & Koramangala tech offices.',
    company_id: 'comp-01',
    location_ids: ['loc-blr-01'],
    year: 2026,
    status: 'Active',
    weekly_offs: ['Saturday', 'Sunday'],
    alternate_saturdays: 'None',
    restricted_holiday_max_allowed: 2,
    created_at: '2026-01-01T00:00:00Z',
    holidays: [
      { id: 'ka-h1', calendar_id: 'hol-ka-2026', name: 'New Year Day', date: '2026-01-01', type: 'Restricted', is_optional: true, day_of_week: 'Thu', category: 'Cultural', description: 'New Year celebration' },
      { id: 'ka-h2', calendar_id: 'hol-ka-2026', name: 'Makara Sankranti', date: '2026-01-14', type: 'Mandatory', is_optional: false, day_of_week: 'Wed', category: 'Regional', description: 'Harvest festival in Karnataka' },
      { id: 'ka-h3', calendar_id: 'hol-ka-2026', name: 'Republic Day', date: '2026-01-26', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'National Republic Day' },
      { id: 'ka-h4', calendar_id: 'hol-ka-2026', name: 'Maha Shivaratri', date: '2026-02-16', type: 'Restricted', is_optional: true, day_of_week: 'Mon', category: 'Religious', description: 'Great night of Shiva' },
      { id: 'ka-h5', calendar_id: 'hol-ka-2026', name: 'Chandramana Ugadi', date: '2026-03-20', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Regional', description: 'Kannada New Year' },
      { id: 'ka-h6', calendar_id: 'hol-ka-2026', name: 'Good Friday', date: '2026-04-03', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Good Friday' },
      { id: 'ka-h7', calendar_id: 'hol-ka-2026', name: 'Dr. B.R. Ambedkar Jayanti', date: '2026-04-14', type: 'Mandatory', is_optional: false, day_of_week: 'Tue', category: 'National', description: 'Ambedkar Jayanti' },
      { id: 'ka-h8', calendar_id: 'hol-ka-2026', name: 'May Day', date: '2026-05-01', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Labour Day' },
      { id: 'ka-h9', calendar_id: 'hol-ka-2026', name: 'Independence Day', date: '2026-08-15', type: 'Mandatory', is_optional: false, day_of_week: 'Sat', category: 'National', description: 'Indian Independence Day' },
      { id: 'ka-h10', calendar_id: 'hol-ka-2026', name: 'Ganesh Chaturthi', date: '2026-09-14', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'Religious', description: 'Ganesh Festival' },
      { id: 'ka-h11', calendar_id: 'hol-ka-2026', name: 'Gandhi Jayanthi', date: '2026-10-02', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Gandhi Jayanthi' },
      { id: 'ka-h12', calendar_id: 'hol-ka-2026', name: 'Kannada Rajyotsava', date: '2026-11-01', type: 'Mandatory', is_optional: false, day_of_week: 'Sun', category: 'Regional', description: 'Karnataka State Formation Day' },
      { id: 'ka-h13', calendar_id: 'hol-ka-2026', name: 'Deepavali / Balipadyami', date: '2026-11-09', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'Religious', description: 'Diwali Balipadyami' },
      { id: 'ka-h14', calendar_id: 'hol-ka-2026', name: 'Christmas Day', date: '2026-12-25', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Christmas' },
    ],
  },
  {
    id: 'hol-mh-2026',
    code: 'MH-2026',
    name: 'Maharashtra / Mumbai Office 2026',
    description: 'Statutory and state holiday calendar for Mumbai BKC & Pune development centers.',
    company_id: 'comp-01',
    location_ids: ['loc-mum-01', 'loc-pun-01'],
    year: 2026,
    status: 'Active',
    weekly_offs: ['Saturday', 'Sunday'],
    alternate_saturdays: 'None',
    restricted_holiday_max_allowed: 2,
    created_at: '2026-01-01T00:00:00Z',
    holidays: [
      { id: 'mh-h1', calendar_id: 'hol-mh-2026', name: 'Republic Day', date: '2026-01-26', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'Republic Day' },
      { id: 'mh-h2', calendar_id: 'hol-mh-2026', name: 'Chhatrapati Shivaji Maharaj Jayanti', date: '2026-02-19', type: 'Mandatory', is_optional: false, day_of_week: 'Thu', category: 'Regional', description: 'Shiv Jayanti' },
      { id: 'mh-h3', calendar_id: 'hol-mh-2026', name: 'Holi (Second Day - Dhulivandan)', date: '2026-03-04', type: 'Mandatory', is_optional: false, day_of_week: 'Wed', category: 'Religious', description: 'Festival of Colors' },
      { id: 'mh-h4', calendar_id: 'hol-mh-2026', name: 'Gudi Padwa', date: '2026-03-20', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Regional', description: 'Marathi New Year' },
      { id: 'mh-h5', calendar_id: 'hol-mh-2026', name: 'Maharashtra Din / May Day', date: '2026-05-01', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Regional', description: 'Maharashtra State Formation Day' },
      { id: 'mh-h6', calendar_id: 'hol-mh-2026', name: 'Independence Day', date: '2026-08-15', type: 'Mandatory', is_optional: false, day_of_week: 'Sat', category: 'National', description: 'Independence Day' },
      { id: 'mh-h7', calendar_id: 'hol-mh-2026', name: 'Ganesh Chaturthi', date: '2026-09-14', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'Regional', description: 'Ganesh Chaturthi' },
      { id: 'mh-h8', calendar_id: 'hol-mh-2026', name: 'Gandhi Jayanthi', date: '2026-10-02', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Gandhi Jayanthi' },
      { id: 'mh-h9', calendar_id: 'hol-mh-2026', name: 'Dussehra (Vijayadashami)', date: '2026-10-20', type: 'Mandatory', is_optional: false, day_of_week: 'Tue', category: 'Religious', description: 'Dussehra festival' },
      { id: 'mh-h10', calendar_id: 'hol-mh-2026', name: 'Diwali (Laxmi Pujan)', date: '2026-11-08', type: 'Mandatory', is_optional: false, day_of_week: 'Sun', category: 'Religious', description: 'Diwali Laxmi Pujan' },
      { id: 'mh-h11', calendar_id: 'hol-mh-2026', name: 'Diwali (Bhaubeej / Balipratipada)', date: '2026-11-10', type: 'Mandatory', is_optional: false, day_of_week: 'Tue', category: 'Religious', description: 'Bhaubeej' },
      { id: 'mh-h12', calendar_id: 'hol-mh-2026', name: 'Christmas Day', date: '2026-12-25', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Christmas' },
    ],
  },
  {
    id: 'hol-us-2026',
    code: 'US-2026',
    name: 'US Global Branch Holidays 2026',
    description: 'Federal and corporate holiday calendar for US-based remote & Austin branch personnel.',
    company_id: 'comp-01',
    location_ids: ['loc-us-01', 'loc-us-austin'],
    year: 2026,
    status: 'Active',
    weekly_offs: ['Saturday', 'Sunday'],
    alternate_saturdays: 'None',
    restricted_holiday_max_allowed: 3,
    created_at: '2026-01-01T00:00:00Z',
    holidays: [
      { id: 'us-h1', calendar_id: 'hol-us-2026', name: "New Year's Day", date: '2026-01-01', type: 'Mandatory', is_optional: false, day_of_week: 'Thu', category: 'National', description: 'Federal New Year Holiday' },
      { id: 'us-h2', calendar_id: 'hol-us-2026', name: 'Martin Luther King Jr. Day', date: '2026-01-19', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'MLK Jr. Birthday remembrance' },
      { id: 'us-h3', calendar_id: 'hol-us-2026', name: "Presidents' Day", date: '2026-02-16', type: 'Restricted', is_optional: true, day_of_week: 'Mon', category: 'National', description: "Washington's Birthday" },
      { id: 'us-h4', calendar_id: 'hol-us-2026', name: 'Memorial Day', date: '2026-05-25', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'Honoring US Military Personnel' },
      { id: 'us-h5', calendar_id: 'hol-us-2026', name: 'Juneteenth National Independence Day', date: '2026-06-19', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: 'Emancipation commemoration' },
      { id: 'us-h6', calendar_id: 'hol-us-2026', name: 'Independence Day (Observed)', date: '2026-07-03', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'National', description: '4th of July celebration' },
      { id: 'us-h7', calendar_id: 'hol-us-2026', name: 'Labor Day', date: '2026-09-07', type: 'Mandatory', is_optional: false, day_of_week: 'Mon', category: 'National', description: 'Federal Labor Day' },
      { id: 'us-h8', calendar_id: 'hol-us-2026', name: 'Veterans Day', date: '2026-11-11', type: 'Restricted', is_optional: true, day_of_week: 'Wed', category: 'National', description: 'Honoring military veterans' },
      { id: 'us-h9', calendar_id: 'hol-us-2026', name: 'Thanksgiving Day', date: '2026-11-26', type: 'Mandatory', is_optional: false, day_of_week: 'Thu', category: 'National', description: 'National Thanksgiving' },
      { id: 'us-h10', calendar_id: 'hol-us-2026', name: 'Day After Thanksgiving (Black Friday)', date: '2026-11-27', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Corporate', description: 'Corporate floating holiday' },
      { id: 'us-h11', calendar_id: 'hol-us-2026', name: 'Christmas Day', date: '2026-12-25', type: 'Mandatory', is_optional: false, day_of_week: 'Fri', category: 'Religious', description: 'Federal Christmas Day' },
    ],
  },
];

const initialLeaveRequests: LeaveRequest[] = [];
const initialEntitlements: LeaveEntitlement[] = [];
const initialLedger: LeaveLedgerTransaction[] = [];

const initialLeavePolicies: LeavePolicy[] = [
  {
    id: 'pol-ind-01',
    code: 'POL-IND-FT-2026',
    name: 'Standard Corporate Full-Time Policy',
    description: 'Leave policy for permanent corporate & technology staff.',
    company_id: 'comp-01',
    applicable_groups: ['All'],
    employment_types: ['Full Time', 'Confirmed'],
    departments: ['All'],
    locations: ['All'],
    grades: ['All'],
    effective_from: '2026-01-01',
    status: 'Active',
    priority: 1,
    precedence_rule: 'HighPriorityWins',
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    rules: [
      {
        leave_type_id: 'lt-pl',
        annual_entitlement: 24,
        accrual_frequency: 'Monthly',
        accrual_amount_per_cycle: 2,
        accrual_start: 'JoiningDate',
        proration_method: 'CalendarDays',
        allow_carry_forward: true,
        max_carry_forward_days: 10,
        carry_forward_expiry_months: 3,
        allow_encashment: true,
        max_encashment_days_per_year: 10,
        min_balance_for_encashment: 15,
        encashment_calculation_basis: 'BasicSalary',
        allow_half_day: false,
        allow_hourly: false,
        max_hourly_per_month: 0,
        allow_negative_balance: false,
        max_negative_balance: 0,
        advance_notice_days: 3,
        allow_backdated: false,
        max_backdated_days: 0,
        attachment_required: false,
        sandwich_rule_enabled: true,
        exclude_holidays: true,
        exclude_weekly_offs: true,
      },
      {
        leave_type_id: 'lt-cl',
        annual_entitlement: 12,
        accrual_frequency: 'Quarterly',
        accrual_amount_per_cycle: 3,
        accrual_start: 'JoiningDate',
        proration_method: 'CalendarDays',
        allow_carry_forward: false,
        max_carry_forward_days: 0,
        carry_forward_expiry_months: 0,
        allow_encashment: false,
        max_encashment_days_per_year: 0,
        min_balance_for_encashment: 0,
        encashment_calculation_basis: 'BasicSalary',
        allow_half_day: true,
        allow_hourly: false,
        max_hourly_per_month: 0,
        allow_negative_balance: false,
        max_negative_balance: 0,
        advance_notice_days: 0,
        allow_backdated: true,
        max_backdated_days: 2,
        attachment_required: false,
        sandwich_rule_enabled: false,
        exclude_holidays: true,
        exclude_weekly_offs: true,
      },
      {
        leave_type_id: 'lt-sl',
        annual_entitlement: 12,
        accrual_frequency: 'Yearly',
        accrual_amount_per_cycle: 12,
        accrual_start: 'CalendarYearStart',
        proration_method: 'CompletedMonths',
        allow_carry_forward: true,
        max_carry_forward_days: 6,
        carry_forward_expiry_months: 12,
        allow_encashment: false,
        max_encashment_days_per_year: 0,
        min_balance_for_encashment: 0,
        encashment_calculation_basis: 'BasicSalary',
        allow_half_day: true,
        allow_hourly: true,
        max_hourly_per_month: 4,
        allow_negative_balance: true,
        max_negative_balance: 3,
        advance_notice_days: 0,
        allow_backdated: true,
        max_backdated_days: 7,
        attachment_required: true,
        sandwich_rule_enabled: false,
        exclude_holidays: true,
        exclude_weekly_offs: true,
      },
    ],
  },
  {
    id: 'pol-mfg-01',
    code: 'POL-PLANT-OPS-2026',
    name: 'Plant & Operations Shift Policy',
    description: 'Custom leave parameters for manufacturing and shift workers.',
    company_id: 'comp-01',
    applicable_groups: ['Operations'],
    employment_types: ['Full Time', 'Contract'],
    departments: ['Operations', 'Manufacturing'],
    locations: ['All'],
    grades: ['All'],
    effective_from: '2026-01-01',
    status: 'Active',
    priority: 2,
    precedence_rule: 'MostSpecificWins',
    version: 1,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
    rules: [
      {
        leave_type_id: 'lt-pl',
        annual_entitlement: 18,
        accrual_frequency: 'Monthly',
        accrual_amount_per_cycle: 1.5,
        accrual_start: 'JoiningDate',
        proration_method: 'CalendarDays',
        allow_carry_forward: true,
        max_carry_forward_days: 8,
        carry_forward_expiry_months: 3,
        allow_encashment: true,
        max_encashment_days_per_year: 8,
        min_balance_for_encashment: 10,
        encashment_calculation_basis: 'BasicSalary',
        allow_half_day: false,
        allow_hourly: false,
        max_hourly_per_month: 0,
        allow_negative_balance: false,
        max_negative_balance: 0,
        advance_notice_days: 7,
        allow_backdated: false,
        max_backdated_days: 0,
        attachment_required: false,
        sandwich_rule_enabled: true,
        exclude_holidays: true,
        exclude_weekly_offs: true,
      },
    ],
  },
];

// Helper Functions for Local Storage & In-Memory Resilient Cache (Strict Tenant Partitioning)
function getStored<T>(key: string, defaultVal: T, orgId: string = getActiveOrgId()): T {
  const scopedKey = `${key}_${orgId}`;
  return safeStorage.getObject<T>(scopedKey, defaultVal);
}

function setStored<T>(key: string, val: T, orgId: string = getActiveOrgId()): void {
  const scopedKey = `${key}_${orgId}`;
  // If array is oversized (e.g. all employees' entitlements/ledger), keep full array in memory cache
  // and persist only a bounded slice to localStorage to guarantee QuotaExceededError is never thrown
  if (Array.isArray(val) && val.length > 30) {
    safeStorage.setObject<T>(scopedKey, val.slice(0, 30) as unknown as T, val);
  } else {
    safeStorage.setObject<T>(scopedKey, val);
  }
}

const _leaveTypesCache = new Map<string, { data: LeaveType[]; timestamp: number }>();
const _leaveRequestsCache = new Map<string, { data: LeaveRequest[]; timestamp: number }>();
const _entitlementsCache = new Map<string, { data: LeaveEntitlement[]; timestamp: number }>();
const _ledgerCache = new Map<string, { data: LeaveLedgerTransaction[]; timestamp: number }>();
let _reqInFlight: Promise<LeaveRequest[]> | null = null;
let _typesInFlight: Promise<LeaveType[]> | null = null;
let _entInFlight: Promise<LeaveEntitlement[]> | null = null;

if (typeof window !== 'undefined') {
  const clearTenantCaches = () => {
    _leaveTypesCache.clear();
    _leaveRequestsCache.clear();
    _entitlementsCache.clear();
    _ledgerCache.clear();
  };
  window.addEventListener('tenant:switched', clearTenantCaches);
  window.addEventListener('organization:switched', clearTenantCaches);
  hrEventBus.subscribe('tenant:switched', clearTenantCaches);
  hrEventBus.subscribe('organization:switched', clearTenantCaches);
}

function persistLedgerTransactionToSupabase(entry: LeaveLedgerTransaction, companyId: string = 'comp-01') {
  if (isSupabaseEnabled) {
    const orgId = getActiveOrgId();
    if (!orgId || !isValidUUID(entry.employee_id) || !isValidUUID(entry.leave_type_id)) return;
    Promise.resolve(
      supabase.from('leave_ledger_entries').insert({
        id: entry.id,
        organization_id: orgId,
        employee_id: entry.employee_id,
        leave_type_id: entry.leave_type_id,
        entry_type: (entry.transaction_type || 'ACCRUAL').toUpperCase(),
        units: Math.abs(entry.amount),
        running_balance_after: entry.balance_after,
        transaction_date: entry.date || new Date().toISOString().split('T')[0],
        remarks: entry.reason || entry.actor_name || null,
        created_at: entry.created_at,
      })
    ).catch((e: any) => console.warn('[Supabase Leave] ledger insert notice:', e));
  }
}

/**
 * Synchronize approved leave dates into attendance_daily table and local storage mirror.
 * Marks the employee as ON_LEAVE (or HALF_DAY) with payable_status and is_regularized.
 */
export async function syncAttendanceForApprovedLeave(req: LeaveRequest): Promise<void> {
  const fromDate = req.from_date || (req as any).start_date;
  const toDate = req.to_date || (req as any).end_date;
  if (!fromDate || !toDate || !req.employee_id) return;

  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  const start = new Date(y1, m1 - 1, d1, 12, 0, 0);
  const end = new Date(y2, m2 - 1, d2, 12, 0, 0);

  const orgId = req.company_id || getActiveOrgId();
  const effectiveOrgId = isValidUUID(orgId) ? orgId : getActiveOrgId();
  const isPaid = req.leave_category !== 'Unpaid' && !req.is_lop;
  const isHalf = Boolean(req.is_half_day);
  const status = isHalf ? 'HALF_DAY' : 'ON_LEAVE';
  const payableStatus = isPaid ? (isHalf ? 0.5 : 1.0) : 0.0;
  const now = new Date().toISOString();

  const curr = new Date(start);
  while (curr <= end) {
    const y = curr.getFullYear();
    const m = String(curr.getMonth() + 1).padStart(2, '0');
    const d = String(curr.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${d}`;

    // 1. Authoritative Supabase mutation
    if (isSupabaseEnabled && isValidUUID(req.employee_id)) {
      try {
        await supabase
          .from('attendance_daily')
          .upsert({
            organization_id: effectiveOrgId,
            employee_id: req.employee_id,
            attendance_date: dateStr,
            status: status,
            payable_status: payableStatus,
            is_regularized: true,
            total_work_minutes: isHalf ? 240 : 480,
            updated_at: now,
          }, { onConflict: 'employee_id,attendance_date' });
      } catch (err) {
        console.warn(`[leaveApi] syncAttendanceForApprovedLeave notice for ${dateStr}:`, err);
      }
    }

    // 2. Update local storage cache mirror for instant UI reactivity
    try {
      const storageKey = 'workforce_attendance_daily_v2';
      const localRows = JSON.parse(localStorage.getItem(storageKey) || '[]');
      const rowIdx = localRows.findIndex((r: any) => 
        (r.employee_id === req.employee_id || r.employee_code === req.employee_code) &&
        (r.attendance_date === dateStr || r.date === dateStr)
      );
      if (rowIdx >= 0) {
        localRows[rowIdx] = {
          ...localRows[rowIdx],
          status: isHalf ? 'Half Day' : 'On Leave',
          payable_status: payableStatus,
          is_regularized: true,
          updated_at: now,
        };
      } else {
        localRows.push({
          id: `att-leave-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          organization_id: effectiveOrgId,
          employee_id: req.employee_id,
          employee_code: req.employee_code,
          employee_name: req.employee_name,
          department: req.department_name,
          attendance_date: dateStr,
          date: dateStr,
          status: isHalf ? 'Half Day' : 'On Leave',
          payable_status: payableStatus,
          is_regularized: true,
          source: 'SYSTEM',
          gross_working_minutes: isHalf ? 240 : 480,
          net_working_minutes: isHalf ? 240 : 480,
          created_at: now,
          updated_at: now,
        });
      }
      localStorage.setItem(storageKey, JSON.stringify(localRows));
    } catch {}

    // 3. Notify attendance components
    hrEventBus.publish('attendance.updated', {
      employee_id: req.employee_id,
      date: dateStr,
      status: isHalf ? 'Half Day' : 'On Leave',
    });

    curr.setDate(curr.getDate() + 1);
  }
}

/**
 * Revert attendance_daily when an approved leave request is cancelled or rejected.
 */
export async function revertAttendanceForLeave(req: LeaveRequest): Promise<void> {
  const fromDate = req.from_date || (req as any).start_date;
  const toDate = req.to_date || (req as any).end_date;
  if (!fromDate || !toDate || !req.employee_id) return;

  const [y1, m1, d1] = fromDate.split('-').map(Number);
  const [y2, m2, d2] = toDate.split('-').map(Number);
  const start = new Date(y1, m1 - 1, d1, 12, 0, 0);
  const end = new Date(y2, m2 - 1, d2, 12, 0, 0);

  const curr = new Date(start);
  while (curr <= end) {
    const y = curr.getFullYear();
    const m = String(curr.getMonth() + 1).padStart(2, '0');
    const d = String(curr.getDate()).padStart(2, '0');
    const dateStr = `${y}-${m}-${d}`;

    if (isSupabaseEnabled && isValidUUID(req.employee_id)) {
      try {
        const { data: existing } = await supabase
          .from('attendance_daily')
          .select('id, first_check_in, last_check_out, status')
          .eq('employee_id', req.employee_id)
          .eq('attendance_date', dateStr)
          .maybeSingle();

        if (existing && (existing.status === 'ON_LEAVE' || existing.status === 'HALF_DAY') && !existing.first_check_in) {
          await supabase
            .from('attendance_daily')
            .update({
              status: 'ABSENT',
              payable_status: 0.0,
              is_regularized: false,
              updated_at: new Date().toISOString(),
            })
            .eq('id', existing.id);
        }
      } catch (err) {
        console.warn(`[leaveApi] revertAttendanceForLeave notice for ${dateStr}:`, err);
      }
    }

    hrEventBus.publish('attendance.updated', {
      employee_id: req.employee_id,
      date: dateStr,
      status: 'Absent',
    });

    curr.setDate(curr.getDate() + 1);
  }
}

/**
 * Authoritative Synchronization of Company Holidays with attendance_daily and Supabase
 * Ensures all employees receive 1.0 paid day credit for statutory/company holidays,
 * preserving existing punch records for employees who worked with holiday overtime.
 */
export async function syncHolidayCalendarToAttendanceAsync(calendarId?: string): Promise<{ syncedCount: number; dates: string[] }> {
  const cals = leaveApi.getHolidayCalendars();
  const targetCal = calendarId ? cals.find(c => c.id === calendarId) : (cals.find(c => c.is_default) || cals[0]);
  if (!targetCal || !targetCal.holidays || targetCal.holidays.length === 0) {
    return { syncedCount: 0, dates: [] };
  }

  const mandatoryHols = targetCal.holidays.filter(h => h.type === 'Mandatory' || !h.is_optional);
  if (mandatoryHols.length === 0) return { syncedCount: 0, dates: [] };

  const client = supabase as any;
  let syncedCount = 0;
  const processedDates: string[] = [];

  try {
    if (client && isSupabaseEnabled) {
      // 1. Fetch active employees
      const { data: emps } = await client
        .from('employees')
        .select('id, employee_code, organization_id, employment_status')
        .not('employee_code', 'is', null);

      const activeEmps = (emps || []).filter((e: any) =>
        !String(e.employee_code || '').toUpperCase().startsWith('CE0') &&
        e.employment_status !== 'INACTIVE' &&
        e.employment_status !== 'SUSPENDED' &&
        e.employment_status !== 'TERMINATED'
      );

      // 2. Also ensure holidays are stored in public.holidays table
      for (const h of targetCal.holidays) {
        try {
          const { data: existingH } = await client
            .from('holidays')
            .select('id')
            .eq('holiday_date', h.date)
            .limit(1);

          if (!existingH || existingH.length === 0) {
            await client.from('holidays').insert([{
              name: h.name,
              holiday_date: h.date,
              is_restricted: Boolean(h.is_optional || h.type === 'Restricted' || h.type === 'Optional'),
              organization_id: activeEmps[0]?.organization_id || getActiveOrgId(),
            }]);
          }
        } catch (hErr) {
          console.warn('[leaveApi] public.holidays sync notice:', hErr);
        }
      }

      // 3. Sync to attendance_daily
      for (const hol of mandatoryHols) {
        processedDates.push(hol.date);
        const { data: existingRows } = await client
          .from('attendance_daily')
          .select('id, employee_id, status, first_check_in, payable_status')
          .eq('attendance_date', hol.date);

        const existingMap = new Map((existingRows || []).map((r: any) => [r.employee_id, r]));
        const upsertBatch: any[] = [];

        for (const emp of activeEmps) {
          const existing: any = existingMap.get(emp.id);

          // If employee worked (punched in), preserve punch with 1.0 payable status
          if (existing && existing.first_check_in) {
            continue;
          }

          if (existing && existing.status === 'HOLIDAY' && existing.payable_status === 1.0) {
            continue;
          }

          upsertBatch.push({
            employee_id: emp.id,
            attendance_date: hol.date,
            organization_id: emp.organization_id || getActiveOrgId(),
            status: 'HOLIDAY',
            payable_status: 1.0,
            total_work_minutes: 480,
            break_minutes: 0,
            late_entry_minutes: 0,
            early_exit_minutes: 0,
            overtime_minutes: 0,
            is_regularized: true,
          });
        }

        if (upsertBatch.length > 0) {
          const { data, error } = await client
            .from('attendance_daily')
            .upsert(upsertBatch, { onConflict: 'employee_id,attendance_date' })
            .select('id');

          if (!error && data) {
            syncedCount += data.length;
          }
        }
      }
    }
  } catch (err) {
    console.warn('[leaveApi] syncHolidayCalendarToAttendanceAsync notice:', err);
  }

  // Publish event so Attendance Ledger & Employee Attendance refresh
  hrEventBus.publish('leave.holiday_updated', { calendarId: targetCal.id, syncedCount });
  hrEventBus.publish('attendance.updated', { dates: processedDates });

  return { syncedCount, dates: processedDates };
}

export const leaveApi = {
  // --- Leave Types ---
  async getLeaveTypesAsync(): Promise<LeaveType[]> {
    if (isSupabaseEnabled) {
      try {
        const { data, error } = await supabase.from('leave_types').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
          setStored(STORAGE_KEYS.LEAVE_TYPES, data, 'global');
          _leaveTypesCache.set('all', { data, timestamp: Date.now() });
          return data;
        }
      } catch (err) {
        console.warn('[leaveApi] getLeaveTypesAsync notice:', err);
      }
    }
    return this.getLeaveTypes();
  },

  getLeaveTypes: (): LeaveType[] => {
    const cached = _leaveTypesCache.get('all');
    if (cached?.data && cached.data.length > 0) {
      return [...cached.data];
    }
    const list = getStored(STORAGE_KEYS.LEAVE_TYPES, initialLeaveTypes, 'global');
    if (list.length > 0) {
      _leaveTypesCache.set('all', { data: list, timestamp: Date.now() });
    }
    if (isSupabaseEnabled && !_typesInFlight) {
      _typesInFlight = leaveApi.getLeaveTypesAsync().finally(() => {
        _typesInFlight = null;
      });
    }
    return list;
  },

  saveLeaveType: (type: LeaveType): LeaveType => {
    const types = leaveApi.getLeaveTypes();
    const idx = types.findIndex(t => t.id === type.id);
    if (idx >= 0) {
      types[idx] = { ...type, updated_at: new Date().toISOString() };
    } else {
      types.push({ ...type, created_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    }
    setStored(STORAGE_KEYS.LEAVE_TYPES, types);

    if (isSupabaseEnabled) {
      Promise.resolve(
        supabase.from('leave_types').upsert({
          id: type.id,
          code: type.code,
          name: type.name,
          description: type.description,
          category: type.category,
          is_paid: type.is_paid,
          is_active: type.is_active,
          gender_applicability: type.gender_applicability,
          employment_types: type.employment_types,
          min_service_days: type.min_service_days,
          max_days_per_request: type.max_days_per_request,
          min_days_per_request: type.min_days_per_request,
          allow_half_day: type.allow_half_day,
          allow_hourly: type.allow_hourly,
          allow_negative_balance: type.allow_negative_balance,
          max_negative_balance: type.max_negative_balance ?? (type as any).max_negative_balance_days ?? 0,
          allow_carry_forward: type.allow_carry_forward,
          max_carry_forward_days: type.max_carry_forward_days,
          carry_forward_expiry_months: type.carry_forward_expiry_months,
          allow_encashment: type.allow_encashment,
          max_encashment_days_per_year: type.max_encashment_days_per_year,
          min_balance_for_encashment: type.min_balance_for_encashment,
          encashment_calculation_basis: type.encashment_calculation_basis,
          attachment_required: type.attachment_required,
          attachment_mandatory_days_threshold: type.attachment_mandatory_days_threshold,
          approval_required: type.approval_required,
          allow_backdated: type.allow_backdated,
          max_backdated_days: type.max_backdated_days,
          allow_future: type.allow_future,
          allow_cancellation: type.allow_cancellation,
          allow_modification: type.allow_modification,
          converts_to_lop_if_exhausted: type.converts_to_lop_if_exhausted,
          applicable_locations: type.applicable_locations,
          applicable_departments: type.applicable_departments,
          applicable_employee_groups: type.applicable_employee_groups,
          updated_at: new Date().toISOString(),
        })
      ).catch((e: any) => console.warn('[Supabase Leave] upsert leave_type failed:', e));
    }

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: idx >= 0 ? 'UPDATE_LEAVE_TYPE' : 'CREATE_LEAVE_TYPE',
      entity_type: 'LeaveType',
      entity_id: type.id,
      new_value: `Leave Type ${type.name} (${type.code}) saved.`,
    });

    hrEventBus.publish('leave.type_updated', type, { actorId: 'admin' });

    if (isSupabaseEnabled) {
      const activeOrg = getActiveOrgId();
      Promise.resolve(
        supabase.from('realtime_outbox').insert({
          tenant_id: activeOrg,
          organization_id: activeOrg,
          entity_type: 'leave_types',
          entity_id: type.id,
          event_type: 'leave.type_updated',
          actor_id: 'admin',
          payload: type,
        })
      ).catch(() => { });
    }

    return type;
  },

  deleteLeaveType: (typeId: string): { success: boolean; deactivated?: boolean; message: string } => {
    const types = leaveApi.getLeaveTypes();
    const target = types.find(t => t.id === typeId);
    if (!target) throw new Error('Leave type not found');

    const ledger = leaveApi.getLedger();
    const requests = leaveApi.getLeaveRequests();
    const hasTransactions = ledger.some(l => l.leave_type_id === typeId) || requests.some(r => r.leave_type_id === typeId);

    if (hasTransactions) {
      // Soft deactivation to preserve financial/audit integrity
      target.is_active = false;
      target.updated_at = new Date().toISOString();
      setStored(STORAGE_KEYS.LEAVE_TYPES, types);

      if (isSupabaseEnabled) {
        Promise.resolve(
          supabase.from('leave_types').update({ is_active: false, updated_at: target.updated_at }).eq('id', typeId)
        ).catch((e: any) => console.warn('[Supabase Leave] soft delete leave_type failed:', e));
      }

      leaveApi.addAuditLog({
        actor_id: 'admin',
        actor_name: 'HR Admin',
        action: 'DEACTIVATE_LEAVE_TYPE',
        entity_type: 'LeaveType',
        entity_id: target.id,
        new_value: `Deactivated ${target.name} due to existing transaction history.`,
      });

      hrEventBus.publish('leave.type_updated', target, { actorId: 'admin' });
      return { success: true, deactivated: true, message: 'This leave type has historical ledger transactions. It has been deactivated instead of permanently deleted to preserve audit integrity.' };
    }

    const filtered = types.filter(t => t.id !== typeId);
    setStored(STORAGE_KEYS.LEAVE_TYPES, filtered);

    if (isSupabaseEnabled) {
      const activeOrg = getActiveOrgId();
      Promise.resolve(
        supabase.from('leave_types').delete().eq('id', typeId)
      ).catch((e: any) => console.warn('[Supabase Leave] delete leave_type failed:', e));

      Promise.resolve(
        supabase.from('realtime_outbox').insert({
          tenant_id: activeOrg,
          organization_id: activeOrg,
          entity_type: 'leave_types',
          entity_id: typeId,
          event_type: 'leave.type_deleted',
          actor_id: 'admin',
          payload: { id: typeId, code: target.code, name: target.name },
        })
      ).catch(() => { });
    }

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'DELETE_LEAVE_TYPE',
      entity_type: 'LeaveType',
      entity_id: typeId,
      new_value: `Deleted ${target.name}.`,
    });

    hrEventBus.publish('leave.type_deleted', { id: typeId, code: target.code, name: target.name }, { actorId: 'admin' });
    return { success: true, deactivated: false, message: 'Leave type permanently deleted.' };
  },

  // --- Leave Policies ---
  getLeavePolicies: (): LeavePolicy[] => {
    return getStored(STORAGE_KEYS.LEAVE_POLICIES, initialLeavePolicies);
  },

  saveLeavePolicy: (policy: LeavePolicy): LeavePolicy => {
    const policies = leaveApi.getLeavePolicies();
    const idx = policies.findIndex(p => p.id === policy.id);
    if (idx >= 0) {
      policies[idx] = { ...policy, updated_at: new Date().toISOString(), version: (policy.version || 1) + 1 };
    } else {
      policies.push({ ...policy, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), version: 1 });
    }
    setStored(STORAGE_KEYS.LEAVE_POLICIES, policies);

    if (isSupabaseEnabled) {
      Promise.resolve(
        supabase.from('leave_policies').upsert({
          id: policy.id,
          code: policy.code,
          name: policy.name,
          description: policy.description,
          applicable_groups: policy.applicable_groups,
          employment_types: policy.employment_types,
          departments: policy.departments,
          locations: policy.locations,
          grades: policy.grades,
          designations: policy.designations,
          effective_from: policy.effective_from,
          effective_to: policy.effective_to,
          status: policy.status,
          priority: policy.priority,
          precedence_rule: policy.precedence_rule,
          rules: policy.rules,
          version: policy.version,
          updated_at: new Date().toISOString(),
        })
      ).catch((e: any) => console.warn('[Supabase Leave] upsert leave_policy failed:', e));
    }

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: idx >= 0 ? 'UPDATE_LEAVE_POLICY' : 'CREATE_LEAVE_POLICY',
      entity_type: 'LeavePolicy',
      entity_id: policy.id,
      new_value: `Leave Policy ${policy.name} (${policy.code}) updated.`,
    });

    return policy;
  },

  deleteLeavePolicy: (policyId: string): void => {
    const policies = leaveApi.getLeavePolicies();
    const filtered = policies.filter(p => p.id !== policyId);
    setStored(STORAGE_KEYS.LEAVE_POLICIES, filtered);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'DELETE_LEAVE_POLICY',
      entity_type: 'LeavePolicy',
      entity_id: policyId,
    });
  },

  detectPolicyConflicts: (): { employee_id: string; employee_name: string; matching_policies: string[]; winning_policy: string; rule: string }[] => {
    // Audit active policies against employee criteria
    const policies = leaveApi.getLeavePolicies().filter(p => p.status === 'Active');
    const conflicts: { employee_id: string; employee_name: string; matching_policies: string[]; winning_policy: string; rule: string }[] = [];

    // Check actual employee population or empty
    const sampleEmployees: any[] = [];

    sampleEmployees.forEach(emp => {
      const matches = policies.filter(pol => {
        const deptMatch = pol.departments.includes('All') || pol.departments.includes(emp.dept);
        const typeMatch = pol.employment_types.includes('All') || pol.employment_types.includes(emp.employment_type);
        return deptMatch && typeMatch;
      });

      if (matches.length > 1) {
        // Sort by priority ascending (1 is highest)
        const sorted = [...matches].sort((a, b) => a.priority - b.priority);
        conflicts.push({
          employee_id: emp.id,
          employee_name: emp.name,
          matching_policies: matches.map(m => m.name),
          winning_policy: sorted[0].name,
          rule: `Resolved via Priority #${sorted[0].priority} (${sorted[0].precedence_rule || 'HighPriorityWins'})`,
        });
      }
    });

    return conflicts;
  },

  // --- Holiday Calendars ---
  getHolidayCalendars: (): HolidayCalendar[] => {
    return getStored(STORAGE_KEYS.HOLIDAY_CALENDARS, initialHolidayCalendars);
  },

  getHolidayForDate: (dateStr: string, calendarId?: string): Holiday | null => {
    const cals = leaveApi.getHolidayCalendars();
    const targetCal = calendarId ? cals.find(c => c.id === calendarId) : (cals.find(c => c.is_default) || cals[0]);
    if (!targetCal || !targetCal.holidays) return null;
    return targetCal.holidays.find(h => h.date === dateStr) || null;
  },

  getHolidaysForMonth: (year: number, monthIndex: number, calendarId?: string): Holiday[] => {
    const cals = leaveApi.getHolidayCalendars();
    const targetCal = calendarId ? cals.find(c => c.id === calendarId) : (cals.find(c => c.is_default) || cals[0]);
    if (!targetCal || !targetCal.holidays) return [];
    const mStr = String(monthIndex + 1).padStart(2, '0');
    const prefix = `${year}-${mStr}`;
    return targetCal.holidays.filter(h => h.date.startsWith(prefix));
  },

  syncHolidayCalendarToAttendanceAsync: async (calendarId?: string) => {
    return syncHolidayCalendarToAttendanceAsync(calendarId);
  },

  saveHolidayCalendar: (calendar: HolidayCalendar): HolidayCalendar => {
    const cals = leaveApi.getHolidayCalendars();
    const idx = cals.findIndex(c => c.id === calendar.id);
    const updatedCal: HolidayCalendar = {
      ...calendar,
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) {
      cals[idx] = updatedCal;
    } else {
      cals.push(updatedCal);
    }
    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, cals);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: idx >= 0 ? 'UPDATE_HOLIDAY_CALENDAR' : 'CREATE_HOLIDAY_CALENDAR',
      entity_type: 'HolidayCalendar',
      entity_id: calendar.id,
      new_value: `Saved holiday calendar: ${calendar.name} (${calendar.year}) with ${calendar.holidays?.length || 0} holidays`,
    });

    hrEventBus.publish('leave.holiday_updated', { calendar: updatedCal });
    hrEventBus.publish('leave.calendar_updated', { calendarId: updatedCal.id });
    syncHolidayCalendarToAttendanceAsync(updatedCal.id).catch(() => {});
    return updatedCal;
  },

  deleteHolidayCalendar: (calendarId: string): { success: boolean; message: string } => {
    const cals = leaveApi.getHolidayCalendars();
    const target = cals.find(c => c.id === calendarId);
    if (!target) throw new Error('Holiday calendar not found');

    const filtered = cals.filter(c => c.id !== calendarId);
    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, filtered);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'DELETE_HOLIDAY_CALENDAR',
      entity_type: 'HolidayCalendar',
      entity_id: calendarId,
      new_value: `Deleted holiday calendar: ${target.name} (${target.year})`,
    });

    hrEventBus.publish('leave.holiday_updated', { deletedCalendarId: calendarId });
    hrEventBus.publish('leave.calendar_updated', { calendarId });
    return { success: true, message: `Holiday calendar "${target.name}" deleted.` };
  },

  addHoliday: (calendarId: string, holiday: Omit<Holiday, 'id'>): Holiday => {
    const cals = leaveApi.getHolidayCalendars();
    const calIdx = cals.findIndex(c => c.id === calendarId);
    if (calIdx < 0) throw new Error('Holiday calendar not found');

    const newHoliday: Holiday = {
      ...holiday,
      id: `hol-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
      calendar_id: calendarId,
    };

    const currentHolidays = cals[calIdx].holidays || [];
    const updatedHolidays = [...currentHolidays, newHoliday].sort((a, b) => a.date.localeCompare(b.date));
    cals[calIdx] = {
      ...cals[calIdx],
      holidays: updatedHolidays,
      updated_at: new Date().toISOString(),
    };

    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, cals);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'ADD_HOLIDAY',
      entity_type: 'HolidayCalendar',
      entity_id: calendarId,
      new_value: `Added holiday "${newHoliday.name}" on ${newHoliday.date} (${newHoliday.type}) to ${cals[calIdx].name}`,
    });

    hrEventBus.publish('leave.holiday_updated', { calendarId, holiday: newHoliday });
    hrEventBus.publish('leave.calendar_updated', { calendarId });
    syncHolidayCalendarToAttendanceAsync(calendarId).catch(() => {});
    return newHoliday;
  },

  updateHoliday: (calendarId: string, holiday: Holiday): Holiday => {
    const cals = leaveApi.getHolidayCalendars();
    const calIdx = cals.findIndex(c => c.id === calendarId);
    if (calIdx < 0) throw new Error('Holiday calendar not found');

    const currentHolidays = cals[calIdx].holidays || [];
    const hIdx = currentHolidays.findIndex(h => h.id === holiday.id);
    if (hIdx < 0) throw new Error('Holiday not found');

    currentHolidays[hIdx] = holiday;
    currentHolidays.sort((a, b) => a.date.localeCompare(b.date));

    cals[calIdx] = {
      ...cals[calIdx],
      holidays: currentHolidays,
      updated_at: new Date().toISOString(),
    };

    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, cals);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'UPDATE_HOLIDAY',
      entity_type: 'HolidayCalendar',
      entity_id: calendarId,
      new_value: `Updated holiday "${holiday.name}" on ${holiday.date}`,
    });

    hrEventBus.publish('leave.holiday_updated', { calendarId, holiday });
    hrEventBus.publish('leave.calendar_updated', { calendarId });
    syncHolidayCalendarToAttendanceAsync(calendarId).catch(() => {});
    return holiday;
  },

  deleteHoliday: (calendarId: string, holidayId: string): void => {
    const cals = leaveApi.getHolidayCalendars();
    const calIdx = cals.findIndex(c => c.id === calendarId);
    if (calIdx < 0) throw new Error('Holiday calendar not found');

    const currentHolidays = cals[calIdx].holidays || [];
    const targetH = currentHolidays.find(h => h.id === holidayId);
    const updatedHolidays = currentHolidays.filter(h => h.id !== holidayId);

    cals[calIdx] = {
      ...cals[calIdx],
      holidays: updatedHolidays,
      updated_at: new Date().toISOString(),
    };

    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, cals);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'DELETE_HOLIDAY',
      entity_type: 'HolidayCalendar',
      entity_id: calendarId,
      new_value: `Removed holiday "${targetH?.name || holidayId}" from ${cals[calIdx].name}`,
    });

    hrEventBus.publish('leave.holiday_updated', { calendarId, deletedHolidayId: holidayId });
    hrEventBus.publish('leave.calendar_updated', { calendarId });
    syncHolidayCalendarToAttendanceAsync(calendarId).catch(() => {});
  },

  duplicateHolidayCalendar: (sourceCalId: string, targetYear: number, newName: string): HolidayCalendar => {
    const cals = leaveApi.getHolidayCalendars();
    const source = cals.find(c => c.id === sourceCalId);
    if (!source) throw new Error('Source holiday calendar not found');

    const yearDiff = targetYear - source.year;
    const newId = `hol-${Date.now()}-${Math.floor(Math.random() * 1000)}`;

    const clonedHolidays: Holiday[] = (source.holidays || []).map((h, i) => {
      const parts = h.date.split('-');
      const month = parts[1];
      const day = parts[2];
      const newDate = `${targetYear}-${month}-${day}`;
      const dt = new Date(`${newDate}T00:00:00`);
      const dayOfWeek = isNaN(dt.getTime()) ? h.day_of_week : dt.toLocaleDateString('en-US', { weekday: 'short' });

      return {
        ...h,
        id: `${newId}-h${i + 1}`,
        calendar_id: newId,
        date: newDate,
        day_of_week: dayOfWeek,
      };
    });

    const newCalendar: HolidayCalendar = {
      ...source,
      id: newId,
      code: `${source.code.replace(/\d{4}$/, '')}${targetYear}`,
      name: newName || `${source.name.replace(/\d{4}$/, '')} ${targetYear}`,
      year: targetYear,
      holidays: clonedHolidays,
      is_default: false,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    cals.push(newCalendar);
    setStored(STORAGE_KEYS.HOLIDAY_CALENDARS, cals);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: 'HR Admin',
      action: 'DUPLICATE_HOLIDAY_CALENDAR',
      entity_type: 'HolidayCalendar',
      entity_id: newId,
      new_value: `Cloned calendar "${source.name}" (${source.year}) into "${newCalendar.name}" (${targetYear}) with ${clonedHolidays.length} holidays.`,
    });

    hrEventBus.publish('leave.holiday_updated', { calendar: newCalendar });
    hrEventBus.publish('leave.calendar_updated', { calendarId: newId });
    return newCalendar;
  },

  // --- Leave Requests ---
  async getLeaveRequestsAsync(targetOrgId?: string): Promise<LeaveRequest[]> {
    const orgId = targetOrgId || getActiveOrgId();
    if (isSupabaseEnabled) {
      try {
        let reqQuery = supabase
          .from('leave_requests')
          .select(`
            *,
            employees:employee_id (
              id,
              first_name,
              last_name,
              employee_code,
              department_id,
              departments:department_id (id, name),
              designations:designation_id (id, title)
            ),
            leave_types:leave_type_id (
              id,
              name,
              code,
              annual_quota,
              is_carry_forward_allowed,
              max_carry_forward_days,
              is_encashable,
              is_paid
            )
          `);
        if (orgId && isValidUUID(orgId)) {
          reqQuery = reqQuery.eq('organization_id', orgId);
        }
        const { data, error } = await reqQuery.order('created_at', { ascending: false });

        if (!error && Array.isArray(data)) {
          const mapped: LeaveRequest[] = data.map((r: any) => {
            const emp = r.employees;
            const lt = r.leave_types;
            const empName = emp ? `${emp.first_name || ''} ${emp.last_name || ''}`.trim() : (r.employee_name || 'Staff');
            const empCode = emp?.employee_code || r.employee_code || 'EMP';
            const deptName = emp?.departments?.name || r.department_name || 'General';
            const desigName = emp?.designations?.title || r.designation || 'Staff';
            const typeName = lt?.name || r.leave_type_name || 'Casual Leave';
            const typeCode = lt?.code || r.leave_type_code || 'CL';
            const totalDays = Number(r.total_days || r.total_calendar_days || 1);
            const statusUpper = (r.status || '').toUpperCase();
            const status = statusUpper === 'APPROVED' ? 'Approved' : statusUpper === 'REJECTED' ? 'Rejected' : statusUpper === 'CANCELLED' ? 'Cancelled' : 'Pending';

            return {
              id: r.id,
              request_code: r.request_code || (empCode ? `LR-${empCode}-${r.id.slice(0, 4).toUpperCase()}` : `LR-${r.id.slice(0, 6).toUpperCase()}`),
              employee_id: r.employee_id,
              employee_code: empCode,
              employee_name: empName,
              department_name: deptName,
              designation: desigName,
              company_id: r.organization_id || r.company_id || orgId,
              leave_type_id: r.leave_type_id,
              leave_type_name: typeName,
              leave_type_code: typeCode,
              leave_category: lt?.is_paid !== false ? 'Paid' : 'Unpaid',
              from_date: r.start_date || r.from_date,
              to_date: r.end_date || r.to_date,
              total_calendar_days: totalDays,
              working_days: totalDays,
              holiday_days: r.holiday_days || 0,
              weekly_off_days: r.weekly_off_days || 0,
              leave_days_deducted: totalDays,
              is_half_day: Boolean(r.is_half_day),
              half_day_session: r.half_day_session,
              is_hourly: Boolean(r.is_hourly),
              is_lop: Boolean(r.is_lop),
              reason: r.reason || '',
              attachment_url: r.attachment_url,
              manager_id: r.manager_id,
              manager_name: r.approved_by_name || r.manager_name || (r.approved_by ? 'HR Manager' : 'Pending Review'),
              status: status,
              submitted_at: r.created_at || r.submitted_at,
              created_at: r.created_at,
              daily_breakdown: r.daily_breakdown || [],
              approved_at: r.approved_at,
              approved_by_name: r.approved_by ? 'HR Manager' : (r.approved_by_name || null),
              current_approver_name: status === 'Approved' ? 'Approved' : status === 'Rejected' ? 'Rejected' : 'HR Management',
              comments: r.comments,
            };
          });
          setStored(STORAGE_KEYS.REQUESTS, mapped, orgId);
          _leaveRequestsCache.set(orgId, { data: mapped, timestamp: Date.now() });
          return mapped;
        }
      } catch (err) {
        console.warn('[leaveApi] getLeaveRequestsAsync notice:', err);
      }
    }
    return this.getLeaveRequests(orgId);
  },

  getLeaveRequests: (targetOrgId?: string): LeaveRequest[] => {
    const orgId = targetOrgId || getActiveOrgId();
    const cached = _leaveRequestsCache.get(orgId);
    if (cached?.data) {
      return [...cached.data];
    }
    const list = getStored<LeaveRequest[]>(STORAGE_KEYS.REQUESTS, [], orgId);
    _leaveRequestsCache.set(orgId, { data: list, timestamp: Date.now() });
    if (isSupabaseEnabled && !_reqInFlight) {
      _reqInFlight = leaveApi.getLeaveRequestsAsync(orgId).finally(() => {
        _reqInFlight = null;
      });
    }
    return list;
  },

  submitLeaveRequest: (req: Partial<LeaveRequest>): LeaveRequest => {
    const targetOrg = (req as any).organization_id || req.company_id || getActiveOrgId();
    const requests = leaveApi.getLeaveRequests(targetOrg);
    const calculatedDays = leaveEngine.calculateWorkingDays({
      fromDate: req.from_date || '',
      toDate: req.to_date || '',
      isHalfDay: req.is_half_day,
    });

    const targetLeaveTypeId = resolveAuthoritativeLeaveTypeId(req.leave_type_id || req.leave_type_code);

    const newReq: LeaveRequest = {
      id: `lr-${Date.now()}`,
      request_code: `LR-2026-${Math.floor(100 + Math.random() * 900)}`,
      employee_id: req.employee_id || 'emp-101',
      employee_name: req.employee_name || 'Staff',
      department_name: req.department_name || 'Engineering',
      company_id: targetOrg,
      avatar_url: req.avatar_url,
      leave_type_id: targetLeaveTypeId,
      leave_type_name: req.leave_type_name || 'Casual Leave',
      leave_type_code: req.leave_type_code || 'CL',
      leave_category: req.leave_category || 'Paid',
      from_date: req.from_date || '',
      to_date: req.to_date || '',
      total_calendar_days: calculatedDays.totalCalendarDays || req.total_calendar_days || 1,
      working_days: calculatedDays.workingDays || req.working_days || 1,
      holiday_days: calculatedDays.holidayDays || req.holiday_days || 0,
      weekly_off_days: calculatedDays.weekendDays || req.weekly_off_days || 0,
      leave_days_deducted: calculatedDays.workingDays || req.leave_days_deducted || 1,
      is_half_day: req.is_half_day || false,
      half_day_session: req.half_day_session,
      is_hourly: req.is_hourly || false,
      reason: req.reason || '',
      attachment_url: req.attachment_url,
      manager_id: req.manager_id || 'emp-100',
      manager_name: req.manager_name || 'Reporting Manager',
      status: 'Pending',
      submitted_at: new Date().toISOString(),
      daily_breakdown: req.daily_breakdown || (calculatedDays.dailyBreakdown as any) || [],
      current_approver_name: req.manager_name || 'Reporting Manager',
      is_lop: req.is_lop || false,
      created_at: new Date().toISOString(),
    };

    requests.unshift(newReq);
    setStored(STORAGE_KEYS.REQUESTS, requests, targetOrg);
    const cached = _leaveRequestsCache.get(targetOrg);
    if (cached?.data) {
      cached.data.unshift(newReq);
    }

    if (isSupabaseEnabled) {
      const effectiveOrgId = isValidUUID(targetOrg) ? targetOrg : getActiveOrgId();
      const leaveId = ensureUUID(newReq.id);
      newReq.id = leaveId;

      Promise.resolve(
        supabase
          .from('leave_requests')
          .insert({
            id: leaveId,
            organization_id: effectiveOrgId,
            employee_id: newReq.employee_id,
            leave_type_id: targetLeaveTypeId,
            start_date: newReq.from_date || (newReq as any).start_date,
            end_date: newReq.to_date || (newReq as any).end_date,
            total_days: newReq.total_calendar_days || newReq.working_days || 1,
            is_half_day: Boolean(newReq.is_half_day),
            reason: newReq.reason || '',
            status: 'PENDING',
          })
      ).catch((e: any) => console.warn('[Supabase Leave] insert failed:', e));
    }

    // Audit log entry
    leaveApi.addAuditLog({
      actor_id: newReq.employee_id,
      actor_name: newReq.employee_name,
      action: 'SUBMIT_LEAVE_REQUEST',
      entity_type: 'LeaveRequest',
      entity_id: newReq.id,
      new_value: `Requested ${newReq.leave_days_deducted} days of ${newReq.leave_type_name} from ${newReq.from_date} to ${newReq.to_date}`,
    });

    hrEventBus.publish('leave.submitted', newReq, { actorId: newReq.employee_id });

    return newReq;
  },

  approveLeaveRequest: async (requestId: string, approverName: string, comments?: string, organizationId?: string): Promise<LeaveRequest> => {
    const now = new Date().toISOString();
    const targetOrgId = organizationId || getActiveOrgId();

    // 1. Authoritative Database Mutation
    if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      let updQuery = db
        .from('leave_requests')
        .update({
          status: 'APPROVED',
          approved_at: now,
          updated_at: now,
        })
        .eq('id', requestId);

      if (targetOrgId && isValidUUID(targetOrgId)) {
        updQuery = updQuery.eq('organization_id', targetOrgId);
      }

      const { error: updErr } = await updQuery.select().single();

      if (updErr) {
        console.error('[Supabase Leave] update to APPROVED failed:', updErr);
        throw new Error(`Failed to approve leave request in database: ${updErr.message}`);
      }
    }

    _leaveRequestsCache.delete(targetOrgId);
    const requests = await leaveApi.getLeaveRequestsAsync(targetOrgId);
    const idx = requests.findIndex(r => r.id === requestId);
    const req = idx >= 0 ? requests[idx] : {
      id: requestId,
      status: 'Approved',
      approved_at: now,
      approved_by_name: approverName,
      employee_id: '',
      leave_days_deducted: 1,
      company_id: targetOrgId,
    } as any;

    if (idx >= 0) {
      req.status = 'Approved';
      req.approved_at = now;
      req.approved_by_name = approverName;
      req.current_approver_name = 'Completed';
      req.comments = comments;
      setStored(STORAGE_KEYS.REQUESTS, requests, targetOrgId);
    }

    // 2. Authoritative Attendance Synchronization:
    // Mark dates as ON_LEAVE / HALF_DAY in attendance_daily and attendance ledger
    try {
      await syncAttendanceForApprovedLeave(req);
    } catch (syncErr) {
      console.warn('[leaveApi] Error synchronizing attendance on leave approval:', syncErr);
    }

    // 3. Post consumption transaction to Ledger
    const ledger = leaveApi.getLedger();
    const prevBalance = ledger.filter(l => l.employee_id === req.employee_id && l.leave_type_id === req.leave_type_id)
      .reduce((acc, curr) => acc + curr.amount, 0);

    const newLedgerEntry: LeaveLedgerTransaction = {
      id: `led-${Date.now()}`,
      employee_id: req.employee_id,
      employee_name: req.employee_name,
      leave_type_id: req.leave_type_id,
      leave_type_name: req.leave_type_name,
      date: new Date().toISOString().split('T')[0],
      transaction_type: 'Consumption',
      amount: -(req.leave_days_deducted || 1),
      balance_after: prevBalance - (req.leave_days_deducted || 1),
      reference_id: req.id,
      actor_id: 'approver',
      actor_name: approverName,
      reason: `Approved leave request ${req.request_code || req.id}`,
      created_at: now,
    };

    ledger.unshift(newLedgerEntry);
    const orgId = (req as any).organization_id || req.company_id || getActiveOrgId();
    setStored(STORAGE_KEYS.LEDGER, ledger, orgId);
    const cachedLedger = _ledgerCache.get(orgId);
    if (cachedLedger?.data) {
      cachedLedger.data.unshift(newLedgerEntry);
    }

    if (isSupabaseEnabled) {
      const orgId = (req as any).organization_id || getActiveOrgId();
      if (orgId && isValidUUID(newLedgerEntry.employee_id) && isValidUUID(newLedgerEntry.leave_type_id)) {
        try {
          await supabase.from('leave_ledger_entries').insert({
            id: newLedgerEntry.id,
            organization_id: orgId,
            employee_id: newLedgerEntry.employee_id,
            leave_type_id: newLedgerEntry.leave_type_id,
            entry_type: 'CONSUMPTION',
            units: Math.abs(newLedgerEntry.amount),
            running_balance_after: newLedgerEntry.balance_after,
            transaction_date: newLedgerEntry.date || new Date().toISOString().split('T')[0],
            remarks: newLedgerEntry.reason || newLedgerEntry.actor_name || null,
            created_at: newLedgerEntry.created_at,
          });
        } catch (e: any) {
          console.warn('[Supabase Leave] ledger insert notice:', e);
        }
      }
    }

    leaveApi.addAuditLog({
      actor_id: 'approver',
      actor_name: approverName,
      action: 'APPROVE_LEAVE_REQUEST',
      entity_type: 'LeaveRequest',
      entity_id: req.id,
      new_value: `Approved ${req.request_code || req.id} (${req.leave_days_deducted} days)`,
    });

    hrEventBus.publish('leave.approved', req, { actorId: approverName });
    hrEventBus.publish('leave.updated', req, { actorId: approverName });

    // 4. Emit in-app notification to employee
    if (req.employee_id) {
      notificationService.emitEmployeeNotification({
        employeeId: req.employee_id,
        title: 'Leave Request Approved',
        message: `Your leave request for ${req.from_date || 'requested dates'} has been approved.`,
        actionUrl: '/leaves',
      }).catch(() => {});
    }

    return req;
  },

  rejectLeaveRequest: async (requestId: string, rejectorName: string, reason: string, organizationId?: string): Promise<LeaveRequest> => {
    const now = new Date().toISOString();
    const orgId = organizationId || getActiveOrgId();

    // 1. Authoritative Database Mutation
    if (isSupabaseEnabled) {
      const db = supabaseAdmin || supabase;
      let updQuery = db
        .from('leave_requests')
        .update({
          status: 'REJECTED',
          updated_at: now,
        })
        .eq('id', requestId);

      if (orgId && isValidUUID(orgId)) {
        updQuery = updQuery.eq('organization_id', orgId);
      }

      const { error: updErr } = await updQuery.select().single();

      if (updErr) {
        console.error('[Supabase Leave] update to REJECTED failed:', updErr);
        throw new Error(`Failed to reject leave request in database: ${updErr.message}`);
      }
    }

    _leaveRequestsCache.delete(orgId);
    const requests = await leaveApi.getLeaveRequestsAsync(orgId);
    const idx = requests.findIndex(r => r.id === requestId);
    const req = idx >= 0 ? requests[idx] : {
      id: requestId,
      status: 'Rejected',
      rejection_reason: reason,
      employee_id: '',
      company_id: orgId,
    } as any;

    if (idx >= 0) {
      req.status = 'Rejected';
      req.rejection_reason = reason;
      req.current_approver_name = 'Completed';
      setStored(STORAGE_KEYS.REQUESTS, requests, orgId);
    }

    // If request was previously approved, revert attendance records back from ON_LEAVE
    try {
      await revertAttendanceForLeave(req);
    } catch (_) {}

    leaveApi.addAuditLog({
      actor_id: 'rejector',
      actor_name: rejectorName,
      action: 'REJECT_LEAVE_REQUEST',
      entity_type: 'LeaveRequest',
      entity_id: req.id,
      new_value: `Rejected ${req.request_code || req.id}. Reason: ${reason}`,
    });

    hrEventBus.publish('leave.rejected', req, { actorId: rejectorName });
    hrEventBus.publish('leave.updated', req, { actorId: rejectorName });

    // Emit in-app notification to employee
    if (req.employee_id) {
      notificationService.emitEmployeeNotification({
        employeeId: req.employee_id,
        title: 'Leave Request Rejected',
        message: `Your leave request for ${req.from_date || 'requested dates'} was rejected. Reason: ${reason}`,
        actionUrl: '/leaves',
      }).catch(() => {});
    }

    return req;
  },

  withdrawLeaveRequest: async (requestId: string, actorName = 'Employee', reason = 'Withdrawn by employee'): Promise<{ success: boolean }> => {
    const requests = await leaveApi.getLeaveRequestsAsync();
    const idx = requests.findIndex(r => r.id === requestId);
    const req = idx >= 0 ? requests[idx] : null;
    const wasApproved = req ? (req.status === 'Approved' || (req.status as any) === 'APPROVED') : false;

    // 1. If previously approved, reverse consumed balance in ledger and revert attendance
    if (wasApproved && req) {
      try {
        await revertAttendanceForLeave(req);
      } catch (_) {}

      const ledger = leaveApi.getLedger();
      const prevBalance = ledger
        .filter(l => l.employee_id === req.employee_id && l.leave_type_id === req.leave_type_id)
        .reduce((acc, curr) => acc + curr.amount, 0);

      const reversalEntry: LeaveLedgerTransaction = {
        id: `led-${Date.now()}`,
        employee_id: req.employee_id,
        employee_name: req.employee_name,
        leave_type_id: req.leave_type_id,
        leave_type_name: req.leave_type_name,
        date: new Date().toISOString().split('T')[0],
        transaction_type: 'Adjustment',
        amount: req.leave_days_deducted || 1,
        balance_after: prevBalance + (req.leave_days_deducted || 1),
        reference_id: req.id,
        actor_id: 'system',
        actor_name: actorName,
        reason: `Reversal on withdrawal of leave ${req.request_code || req.id}: ${reason}`,
        created_at: new Date().toISOString(),
      };
      const orgId = (req as any).organization_id || req.company_id || getActiveOrgId();
      ledger.unshift(reversalEntry);
      setStored(STORAGE_KEYS.LEDGER, ledger, orgId);
      const cachedLedger = _ledgerCache.get(orgId);
      if (cachedLedger?.data) {
        cachedLedger.data.unshift(reversalEntry);
      }

      if (isSupabaseEnabled) {
        const orgId = (req as any).organization_id || getActiveOrgId();
        if (orgId && isValidUUID(reversalEntry.employee_id) && isValidUUID(reversalEntry.leave_type_id)) {
          try {
            await supabase.from('leave_ledger_entries').insert({
              id: reversalEntry.id,
              organization_id: orgId,
              employee_id: reversalEntry.employee_id,
              leave_type_id: reversalEntry.leave_type_id,
              entry_type: 'ADJUSTMENT',
              units: Math.abs(reversalEntry.amount),
              running_balance_after: reversalEntry.balance_after,
              transaction_date: reversalEntry.date || new Date().toISOString().split('T')[0],
              remarks: reversalEntry.reason || reversalEntry.actor_name || null,
              created_at: reversalEntry.created_at,
            });
          } catch (_) {}
        }
      }
    }

    // 2. Authoritative canonical DELETE from Supabase
    if (isSupabaseEnabled) {
      const { error: delErr } = await supabase
        .from('leave_requests')
        .delete()
        .eq('id', requestId);

      if (delErr) {
        console.error('[Supabase Leave] delete leave request failed:', delErr);
        throw new Error(`Failed to delete leave request from database: ${delErr.message}`);
      }

      // 3. Clean up related notifications
      try {
        await supabase
          .from('notification_events')
          .delete()
          .ilike('action_url', `%${requestId}%`);
      } catch (_) {}
    }

    // 4. Update in-memory & local store
    _leaveRequestsCache.clear();
    const remaining = requests.filter(r => r.id !== requestId);
    setStored(STORAGE_KEYS.REQUESTS, remaining);

    // 5. Add Audit Log
    leaveApi.addAuditLog({
      actor_id: 'employee',
      actor_name: actorName,
      action: 'CANCEL_LEAVE_REQUEST',
      entity_type: 'LeaveRequest',
      entity_id: requestId,
      new_value: `Withdrawn and deleted leave request ${requestId}. Reason: ${reason}`,
    });

    // 6. Publish Realtime events
    hrEventBus.publish('leave.deleted', { id: requestId } as any, { actorId: actorName });
    hrEventBus.publish('leave.updated', { id: requestId } as any, { actorId: actorName });

    return { success: true };
  },

  cancelLeaveRequest: (requestId: string, actorName: string, reason: string): LeaveRequest => {
    const requests = leaveApi.getLeaveRequests();
    const idx = requests.findIndex(r => r.id === requestId);
    if (idx < 0) throw new Error('Request not found');

    const req = requests[idx];
    const wasApproved = req.status === 'Approved';
    req.status = 'Cancelled';
    req.cancellation_reason = reason;

    setStored(STORAGE_KEYS.REQUESTS, requests);

    if (isSupabaseEnabled) {
      Promise.resolve(
        supabase.rpc('fn_cancel_leave_request', {
          p_request_id: req.id,
          p_actor_id: 'hr-admin',
          p_actor_name: actorName,
          p_cancellation_reason: reason,
        })
      ).catch((e: any) => {
        console.warn('[Supabase Leave] RPC cancel failed, fallback to direct update:', e);
        supabase
          .from('leave_requests')
          .update({
            status: 'CANCELLED',
          })
          .eq('id', req.id);
      });
    }

    // If request was previously approved, issue a reversal transaction to restore balance and revert attendance
    if (wasApproved) {
      try {
        revertAttendanceForLeave(req);
      } catch (_) {}

      const ledger = leaveApi.getLedger();
      const prevBalance = ledger
        .filter(l => l.employee_id === req.employee_id && l.leave_type_id === req.leave_type_id)
        .reduce((acc, curr) => acc + curr.amount, 0);

      const reversalEntry: LeaveLedgerTransaction = {
        id: `led-${Date.now()}`,
        employee_id: req.employee_id,
        employee_name: req.employee_name,
        leave_type_id: req.leave_type_id,
        leave_type_name: req.leave_type_name,
        date: new Date().toISOString().split('T')[0],
        transaction_type: 'Adjustment',
        amount: req.leave_days_deducted,
        balance_after: prevBalance + req.leave_days_deducted,
        reference_id: req.id,
        actor_id: 'system',
        actor_name: actorName,
        reason: `Reversal for cancelled leave ${req.request_code}: ${reason}`,
        created_at: new Date().toISOString(),
      };
      const orgId = (req as any).organization_id || req.company_id || getActiveOrgId();
      ledger.unshift(reversalEntry);
      setStored(STORAGE_KEYS.LEDGER, ledger, orgId);
      const cachedLedger = _ledgerCache.get(orgId);
      if (cachedLedger?.data) {
        cachedLedger.data.unshift(reversalEntry);
      }

      if (isSupabaseEnabled) {
        const orgId = (req as any).organization_id || getActiveOrgId();
        if (orgId && isValidUUID(reversalEntry.employee_id) && isValidUUID(reversalEntry.leave_type_id)) {
          Promise.resolve(
            supabase.from('leave_ledger_entries').insert({
              id: reversalEntry.id,
              organization_id: orgId,
              employee_id: reversalEntry.employee_id,
              leave_type_id: reversalEntry.leave_type_id,
              entry_type: 'ADJUSTMENT',
              units: Math.abs(reversalEntry.amount),
              running_balance_after: reversalEntry.balance_after,
              transaction_date: reversalEntry.date || new Date().toISOString().split('T')[0],
              remarks: reversalEntry.reason || reversalEntry.actor_name || null,
              created_at: reversalEntry.created_at,
            })
          ).catch((e: any) => console.warn('[Supabase Leave] reversal ledger insert notice:', e));
        }
      }
    }

    leaveApi.addAuditLog({
      actor_id: 'user',
      actor_name: actorName,
      action: 'CANCEL_LEAVE_REQUEST',
      entity_type: 'LeaveRequest',
      entity_id: req.id,
      new_value: `Cancelled ${req.request_code}. Reason: ${reason}`,
    });

    return req;
  },

  /**
   * Reconciles all APPROVED leave requests in Supabase into attendance_daily,
   * guaranteeing that every approved leave day has a matching ON_LEAVE row in attendance_daily.
   */
  async syncAllApprovedLeavesToAttendanceAsync(): Promise<number> {
    if (!isSupabaseEnabled) return 0;
    try {
      const { data: approvedList, error } = await supabase
        .from('leave_requests')
        .select(`
          id,
          employee_id,
          organization_id,
          leave_type_id,
          start_date,
          end_date,
          total_days,
          is_half_day,
          status,
          leave_types (id, name, code, is_paid)
        `)
        .eq('status', 'APPROVED');

      if (error || !approvedList || approvedList.length === 0) return 0;

      let count = 0;
      for (const r of approvedList as any[]) {
        const leaveReq: LeaveRequest = {
          id: r.id,
          employee_id: r.employee_id,
          company_id: r.organization_id,
          leave_type_id: r.leave_type_id,
          leave_type_name: r.leave_types?.name || 'Leave',
          leave_type_code: r.leave_types?.code || 'LV',
          from_date: r.start_date,
          to_date: r.end_date,
          is_half_day: Boolean(r.is_half_day),
          leave_category: r.leave_types?.is_paid !== false ? 'Paid' : 'Unpaid',
          status: 'Approved',
        } as any;
        await syncAttendanceForApprovedLeave(leaveReq);
        count++;
      }
      return count;
    } catch (err) {
      console.warn('[leaveApi] syncAllApprovedLeavesToAttendanceAsync notice:', err);
      return 0;
    }
  },

  // --- Entitlements & Ledger ---
  async getEntitlementsAsync(targetOrgId?: string): Promise<LeaveEntitlement[]> {
    const orgId = targetOrgId || getActiveOrgId();
    if (isSupabaseEnabled) {
      try {
        let empQ = supabase.from('employees').select('id, first_name, last_name, employee_code, department_id, departments:department_id(name), designations:designation_id(title)').order('employee_code');
        if (orgId && isValidUUID(orgId)) {
          empQ = empQ.eq('organization_id', orgId);
        }
        let typeQ = supabase.from('leave_types').select('*').order('name');
        let reqQ = supabase.from('leave_requests').select('*');
        let balQ = supabase.from('leave_balances').select('*');
        if (orgId && isValidUUID(orgId)) {
          reqQ = reqQ.eq('organization_id', orgId);
          balQ = balQ.eq('organization_id', orgId);
        }

        const [{ data: emps, error: empErr }, { data: types, error: typeErr }, { data: reqs }, { data: balances }] = await Promise.all([
          empQ,
          typeQ,
          reqQ,
          balQ
        ]);

        if (!empErr && Array.isArray(emps) && emps.length > 0 && !typeErr && Array.isArray(types) && types.length > 0) {
          const entitlements: LeaveEntitlement[] = [];

          for (const emp of emps as any[]) {
            const empName = `${emp.first_name || ''} ${emp.last_name || ''}`.trim() || 'Employee';
            const deptName = emp.departments?.name || (Array.isArray(emp.departments) ? emp.departments[0]?.name : undefined) || 'General Operations';
            const desigTitle = emp.designations?.title || (Array.isArray(emp.designations) ? emp.designations[0]?.title : undefined) || 'Staff';

            for (const lt of types) {
              if (lt.is_active === false) continue;

              const explicitBal = (balances || []).find((b: any) => b.employee_id === emp.id && b.leave_type_id === lt.id);

              const empRequests = (reqs || []).filter((r: any) => r.employee_id === emp.id && r.leave_type_id === lt.id);
              const consumedFromReqs = empRequests
                .filter((r: any) => (r.status || '').toUpperCase() === 'APPROVED')
                .reduce((sum: number, r: any) => sum + Number(r.total_days || 0), 0);
              const pendingFromReqs = empRequests
                .filter((r: any) => (r.status || '').toUpperCase() === 'PENDING')
                .reduce((sum: number, r: any) => sum + Number(r.total_days || 0), 0);

              const quota = Number(lt.annual_quota || 12);
              const opening = explicitBal ? Number(explicitBal.opening_balance) : quota;
              const accrued = explicitBal ? Number(explicitBal.accrued) : quota;
              const consumed = explicitBal ? Number(explicitBal.consumed) : consumedFromReqs;
              const pending = pendingFromReqs;
              const closing = explicitBal ? Number(explicitBal.closing_balance) : (opening - consumed);
              const available = closing - pending;

              const isCarryForward = Boolean(lt.is_carry_forward_allowed);
              const maxCarryForward = Number(lt.max_carry_forward_days || 0);
              const carryForwardEligible = isCarryForward ? Math.min(Math.max(0, available), maxCarryForward) : 0;
              const lapsedDays = isCarryForward ? Math.max(0, available - maxCarryForward) : Math.max(0, available);

              entitlements.push({
                id: explicitBal?.id || `ent-${emp.id}-${lt.id}`,
                employee_id: emp.id,
                employee_code: emp.employee_code,
                employee_name: empName,
                department_name: deptName,
                designation: desigTitle,
                leave_type_id: lt.id,
                leave_type_name: lt.name,
                leave_type_code: lt.code,
                policy_id: 'pol-std-01',
                policy_name: 'Joy Corporate Solutions Standard Policy',
                period: '2026',
                opening_balance: opening,
                granted: quota,
                accrued: accrued,
                carried_forward: 0,
                adjustments: 0,
                used: consumed,
                pending: pending,
                encashed: 0,
                expired: lapsedDays,
                closing_balance: closing,
                available_balance: available,
                is_carry_forward_allowed: isCarryForward,
                max_carry_forward_days: maxCarryForward,
                carry_forward_eligible: carryForwardEligible,
                lapsed_days: lapsedDays,
                is_encashable: Boolean(lt.is_encashable),
                updated_at: explicitBal?.updated_at || new Date().toISOString(),
              });
            }
          }

          if (entitlements.length > 0) {
            setStored(STORAGE_KEYS.ENTITLEMENTS, entitlements, orgId);
            _entitlementsCache.set(orgId, { data: entitlements, timestamp: Date.now() });
            return entitlements;
          }
        }
      } catch (err) {
        console.warn('[leaveApi] getEntitlementsAsync notice:', err);
      }
    }
    return this.getEntitlements(orgId);
  },

  getEntitlements: (targetOrgId?: string): LeaveEntitlement[] => {
    const orgId = targetOrgId || getActiveOrgId();
    const cached = _entitlementsCache.get(orgId);
    if (cached?.data && cached.data.length > 0) {
      return [...cached.data];
    }
    const list = getStored<LeaveEntitlement[]>(STORAGE_KEYS.ENTITLEMENTS, [], orgId);
    if (list.length > 0) {
      _entitlementsCache.set(orgId, { data: list, timestamp: Date.now() });
    }
    if (isSupabaseEnabled && !_entInFlight) {
      _entInFlight = leaveApi.getEntitlementsAsync(orgId).finally(() => {
        _entInFlight = null;
      });
    }
    return list;
  },

  async getLedgerAsync(employeeId?: string, targetOrgId?: string): Promise<LeaveLedgerTransaction[]> {
    const orgId = targetOrgId || getActiveOrgId();
    if (isSupabaseEnabled) {
      try {
        let q = supabase.from('leave_ledger_entries').select('*').order('created_at', { ascending: false });
        if (orgId && isValidUUID(orgId)) {
          q = q.eq('organization_id', orgId);
        }
        if (employeeId && isValidUUID(employeeId)) {
          q = q.eq('employee_id', employeeId);
        }
        let { data, error } = await q;
        if (error && (error as any).code === '42P01') {
          // Alternative schema: leave_ledger_transactions
          let altQ = supabase.from('leave_ledger_transactions').select('*').order('created_at', { ascending: false });
          if (orgId && isValidUUID(orgId)) {
            altQ = altQ.eq('organization_id', orgId);
          }
          if (employeeId && isValidUUID(employeeId)) {
            altQ = altQ.eq('employee_id', employeeId);
          }
          const altRes = await altQ;
          if (!altRes.error && Array.isArray(altRes.data)) {
            data = altRes.data;
            error = null;
          }
        }
        if (!error && Array.isArray(data)) {
          const mapped: LeaveLedgerTransaction[] = data.map((d: any) => ({
            id: d.id,
            employee_id: d.employee_id,
            employee_name: d.employee_name || 'Employee',
            leave_type_id: d.leave_type_id,
            leave_type_name: d.leave_type_name || 'Leave',
            date: d.transaction_date || d.date,
            transaction_type: mapCanonicalToLedgerType(d.entry_type || d.transaction_type),
            amount: Number(d.units ?? d.amount) || 0,
            balance_after: Number(d.running_balance_after ?? d.balance_after) || 0,
            reference_id: d.leave_request_id || d.reference_id || d.id,
            actor_id: d.actor_id || 'system',
            actor_name: d.actor_name || 'System',
            reason: d.remarks || d.reason || '',
            created_at: d.created_at,
          }));
          _ledgerCache.set(orgId, { data: mapped, timestamp: Date.now() });
          setStored(STORAGE_KEYS.LEDGER, mapped, orgId);
          return mapped;
        }
      } catch (err) {
        console.warn('[leaveApi] getLedgerAsync notice:', err);
      }
    }
    return this.getLedger(orgId);
  },

  getLedger: (targetOrgId?: string): LeaveLedgerTransaction[] => {
    const orgId = targetOrgId || getActiveOrgId();
    const cached = _ledgerCache.get(orgId);
    if (cached?.data && cached.data.length > 0) {
      return [...cached.data];
    }
    let list = getStored<LeaveLedgerTransaction[]>(STORAGE_KEYS.LEDGER, [], orgId);
    if (!list || list.length === 0) {
      const entitlements = leaveApi.getEntitlements();
      if (entitlements.length > 0) {
        list = entitlements.map((ent) => ({
          id: `ledger-init-${ent.id}`,
          employee_id: ent.employee_id,
          employee_name: ent.employee_name,
          leave_type_id: ent.leave_type_id,
          leave_type_name: ent.leave_type_name,
          date: '2026-01-01',
          transaction_type: 'Opening' as LedgerTransactionType,
          amount: ent.opening_balance,
          balance_after: ent.opening_balance,
          reference_id: `SYS-INIT-2026`,
          actor_id: 'system',
          actor_name: 'System Provisioning',
          reason: 'Annual leave quota allocation for active workforce',
          created_at: new Date().toISOString(),
        }));
        setStored(STORAGE_KEYS.LEDGER, list);
      }
    }
    if (list && list.length > 0) {
      _ledgerCache.set(orgId, { data: list, timestamp: Date.now() });
    }
    return list || [];
  },

  saveEntitlement: (ent: LeaveEntitlement): LeaveEntitlement => {
    const entitlements = leaveApi.getEntitlements();
    const idx = entitlements.findIndex(e => e.id === ent.id);
    if (idx >= 0) {
      entitlements[idx] = { ...ent, updated_at: new Date().toISOString() };
    } else {
      entitlements.push({ ...ent, updated_at: new Date().toISOString() });
    }
    setStored(STORAGE_KEYS.ENTITLEMENTS, entitlements);
    return ent;
  },

  // --- Compensatory Off (Comp-Off) ---
  getCompOffGrants: (): CompOffGrant[] => {
    return getStored(STORAGE_KEYS.COMP_OFFS, []);
  },

  claimCompOffCredit: (grant: Omit<CompOffGrant, 'id' | 'status' | 'comp_off_days_earned'>): CompOffGrant => {
    const grants = leaveApi.getCompOffGrants();
    const daysEarned = (grant.hours_worked && grant.hours_worked >= 8) || grant.credit_days === 1.0 ? 1 : 0.5;
    const newGrant: CompOffGrant = {
      ...grant,
      id: `co-${Date.now()}`,
      comp_off_days_earned: daysEarned,
      credit_days: daysEarned,
      status: 'PendingApproval',
    };
    grants.unshift(newGrant);
    setStored(STORAGE_KEYS.COMP_OFFS, grants);

    leaveApi.addAuditLog({
      actor_id: grant.employee_id,
      actor_name: grant.employee_name,
      action: 'CLAIM_COMP_OFF',
      entity_type: 'LeaveRequest',
      entity_id: newGrant.id,
      new_value: `Claimed ${daysEarned} day(s) for working on ${grant.earned_date || grant.worked_date}`,
    });

    return newGrant;
  },

  approveCompOffGrant: (grantId: string, approverName: string): CompOffGrant => {
    const grants = leaveApi.getCompOffGrants();
    const target = grants.find(g => g.id === grantId);
    if (!target) throw new Error('Grant not found');
    target.status = 'Approved';
    target.approved_by_name = approverName;
    setStored(STORAGE_KEYS.COMP_OFFS, grants);

    const daysCredit = target.comp_off_days_earned || target.credit_days || 1.0;

    // Credit to ledger
    const ledger = leaveApi.getLedger();
    const prevBal = ledger.filter(l => l.employee_id === target.employee_id && l.leave_type_id === 'lt-comp')
      .reduce((acc, curr) => acc + curr.amount, 0);

    const compOffEntry: LeaveLedgerTransaction = {
      id: `led-${Date.now()}`,
      employee_id: target.employee_id,
      employee_name: target.employee_name,
      leave_type_id: 'lt-comp',
      leave_type_name: 'Compensatory Off',
      date: new Date().toISOString().split('T')[0],
      transaction_type: 'Grant',
      amount: daysCredit,
      balance_after: prevBal + daysCredit,
      reference_id: target.id,
      actor_id: 'approver',
      actor_name: approverName,
      reason: `Comp-off approved: ${target.reason}`,
      created_at: new Date().toISOString(),
    };
    const compOffOrg = (target as any).organization_id || (target as any).company_id || getActiveOrgId();
    ledger.unshift(compOffEntry);
    setStored(STORAGE_KEYS.LEDGER, ledger, compOffOrg);
    const cachedCompOffLedger = _ledgerCache.get(compOffOrg);
    if (cachedCompOffLedger?.data) cachedCompOffLedger.data.unshift(compOffEntry);
    persistLedgerTransactionToSupabase(compOffEntry, (target as any).company_id || 'comp-01');

    // Also update entitlement balance for lt-comp
    const entitlements = leaveApi.getEntitlements();
    const ent = entitlements.find(e => e.employee_id === target.employee_id && e.leave_type_id === 'lt-comp');
    if (ent) {
      ent.accrued = (ent.accrued || 0) + daysCredit;
      ent.available_balance = (ent.available_balance || 0) + daysCredit;
      setStored(STORAGE_KEYS.ENTITLEMENTS, entitlements);
    }

    leaveApi.addAuditLog({
      actor_id: 'approver',
      actor_name: approverName,
      action: 'APPROVE_COMP_OFF',
      entity_type: 'LeaveRequest',
      entity_id: target.id,
      new_value: `Approved ${daysCredit} comp-off day(s) for ${target.employee_name}`,
    });

    return target;
  },

  approveCompOff: (grantId: string, approverName: string): CompOffGrant => {
    return leaveApi.approveCompOffGrant(grantId, approverName);
  },

  // --- Leave Encashment ---
  getEncashments: (): LeaveEncashmentRequest[] => {
    return getStored(STORAGE_KEYS.ENCASHMENTS, []);
  },

  submitEncashmentRequest: (req: Omit<LeaveEncashmentRequest, 'id' | 'request_code' | 'submitted_at' | 'status'>): LeaveEncashmentRequest => {
    const encashments = leaveApi.getEncashments();
    const requestedDays = req.days_to_encash || req.requested_days || 5;
    const newEnc: LeaveEncashmentRequest = {
      ...req,
      id: `enc-${Date.now()}`,
      request_code: `ENC-2026-${Math.floor(100 + Math.random() * 900)}`,
      requested_days: requestedDays,
      days_to_encash: requestedDays,
      status: 'Submitted',
      payroll_status: 'Pending',
      submitted_at: new Date().toISOString(),
    };
    encashments.unshift(newEnc);
    setStored(STORAGE_KEYS.ENCASHMENTS, encashments);

    leaveApi.addAuditLog({
      actor_id: req.employee_id,
      actor_name: req.employee_name,
      action: 'SUBMIT_ENCASHMENT',
      entity_type: 'Encashment',
      entity_id: newEnc.id,
      new_value: `Requested encashment of ${requestedDays} days (${req.leave_type_name})`,
    });

    return newEnc;
  },

  approveEncashmentRequest: (encId: string, approverName: string): LeaveEncashmentRequest => {
    const encashments = leaveApi.getEncashments();
    const target = encashments.find(e => e.id === encId);
    if (!target) throw new Error('Encashment request not found');
    target.status = 'Approved';
    target.payroll_status = 'Processed';
    target.approved_by_name = approverName;
    setStored(STORAGE_KEYS.ENCASHMENTS, encashments);

    const encashDays = target.days_to_encash || target.requested_days || 5;

    // Post encashment deduction to ledger
    const ledger = leaveApi.getLedger();
    const prevBal = ledger.filter(l => l.employee_id === target.employee_id && l.leave_type_id === target.leave_type_id)
      .reduce((acc, curr) => acc + curr.amount, 0);

    const encashEntry: LeaveLedgerTransaction = {
      id: `led-${Date.now()}`,
      employee_id: target.employee_id,
      employee_name: target.employee_name,
      leave_type_id: target.leave_type_id,
      leave_type_name: target.leave_type_name,
      date: new Date().toISOString().split('T')[0],
      transaction_type: 'Encashment',
      amount: -encashDays,
      balance_after: prevBal - encashDays,
      reference_id: target.id,
      actor_id: 'approver',
      actor_name: approverName,
      reason: `Leave encashment approved (${target.request_code || target.id}) for ${target.payroll_period || 'Payroll'}`,
      created_at: new Date().toISOString(),
    };
    const encashOrg = (target as any).organization_id || (target as any).company_id || getActiveOrgId();
    ledger.unshift(encashEntry);
    setStored(STORAGE_KEYS.LEDGER, ledger, encashOrg);
    const cachedEncashLedger = _ledgerCache.get(encashOrg);
    if (cachedEncashLedger?.data) cachedEncashLedger.data.unshift(encashEntry);
    persistLedgerTransactionToSupabase(encashEntry, (target as any).company_id || 'comp-01');

    // Also update entitlement balance
    const entitlements = leaveApi.getEntitlements();
    const ent = entitlements.find(e => e.employee_id === target.employee_id && e.leave_type_id === target.leave_type_id);
    if (ent) {
      ent.encashed = (ent.encashed || 0) + encashDays;
      ent.available_balance = Math.max(0, (ent.available_balance || 0) - encashDays);
      setStored(STORAGE_KEYS.ENTITLEMENTS, entitlements);
    }

    leaveApi.addAuditLog({
      actor_id: 'approver',
      actor_name: approverName,
      action: 'APPROVE_ENCASHMENT',
      entity_type: 'Encashment',
      entity_id: target.id,
      new_value: `Approved ${encashDays} days encashment for ${target.employee_name}`,
    });

    return target;
  },

  approveEncashment: (encId: string, approverName: string): LeaveEncashmentRequest => {
    return leaveApi.approveEncashmentRequest(encId, approverName);
  },

  // --- Leave Adjustments ---
  getAdjustments: (): LeaveAdjustment[] => {
    return getStored(STORAGE_KEYS.ADJUSTMENTS, []);
  },

  createAdjustment: (adj: Omit<LeaveAdjustment, 'id' | 'created_at'>): LeaveAdjustment => {
    const adjustments = leaveApi.getAdjustments();
    const actorName = adj.actor_name || adj.created_by_name || 'HR Admin';
    const effectiveDate = adj.effective_date || new Date().toISOString().split('T')[0];
    const refNo = adj.reference_no || `ADJ-${Date.now()}`;
    const status = adj.status || 'Approved';

    const newAdj: LeaveAdjustment = {
      ...adj,
      id: `adj-${Date.now()}`,
      actor_name: actorName,
      created_by_name: actorName,
      effective_date: effectiveDate,
      reference_no: refNo,
      status: status,
      created_at: new Date().toISOString(),
    };
    adjustments.unshift(newAdj);
    setStored(STORAGE_KEYS.ADJUSTMENTS, adjustments);

    // If immediate approved, reflect directly in ledger & entitlements
    if (newAdj.status === 'Approved') {
      const ledger = leaveApi.getLedger();
      const prevBal = ledger.filter(l => l.employee_id === adj.employee_id && l.leave_type_id === adj.leave_type_id)
        .reduce((acc, curr) => acc + curr.amount, 0);

      const isDeduct = adj.adjustment_type === 'Deduct' || adj.adjustment_type === 'Deduction';
      const netAmount = Math.abs(adj.amount) * (isDeduct ? -1 : 1);

      const adjEntry: LeaveLedgerTransaction = {
        id: `led-${Date.now()}`,
        employee_id: adj.employee_id,
        employee_name: adj.employee_name,
        leave_type_id: adj.leave_type_id,
        leave_type_name: adj.leave_type_name,
        date: effectiveDate,
        transaction_type: 'Adjustment',
        amount: netAmount,
        balance_after: prevBal + netAmount,
        reference_id: refNo,
        actor_id: 'admin',
        actor_name: actorName,
        reason: `HR Adjustment: ${adj.reason}`,
        created_at: new Date().toISOString(),
      };
      const adjOrg = (adj as any).organization_id || (adj as any).company_id || getActiveOrgId();
      ledger.unshift(adjEntry);
      setStored(STORAGE_KEYS.LEDGER, ledger, adjOrg);
      const cachedAdjLedger = _ledgerCache.get(adjOrg);
      if (cachedAdjLedger?.data) cachedAdjLedger.data.unshift(adjEntry);
      persistLedgerTransactionToSupabase(adjEntry, (adj as any).company_id || 'comp-01');

      // Update entitlement balance
      const entitlements = leaveApi.getEntitlements();
      const ent = entitlements.find(e => e.employee_id === adj.employee_id && e.leave_type_id === adj.leave_type_id);
      if (ent) {
        ent.adjustments = (ent.adjustments || 0) + netAmount;
        ent.available_balance = (ent.available_balance || 0) + netAmount;
        setStored(STORAGE_KEYS.ENTITLEMENTS, entitlements);
      }
    }

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: actorName,
      action: 'CREATE_LEAVE_ADJUSTMENT',
      entity_type: 'LeaveAdjustment',
      entity_id: newAdj.id,
      new_value: `${adj.adjustment_type} ${adj.amount} days for ${adj.employee_name}. Reason: ${adj.reason}`,
    });

    return newAdj;
  },

  // --- Accrual Engine Logs & Batch Processing ---
  getAccrualLogs: (): AccrualExecutionLog[] => {
    return getStored(STORAGE_KEYS.ACCRUAL_LOGS, []);
  },

  runMonthlyAccrualJob: (period: string): AccrualExecutionLog => {
    const logs = leaveApi.getAccrualLogs();
    const existing = logs.find(l => l.period === period && l.status === 'Completed');
    if (existing) {
      return existing; // Idempotent check
    }

    const newLog: AccrualExecutionLog = {
      id: `acc-${Date.now()}`,
      period: period,
      run_timestamp: new Date().toISOString(),
      employees_processed: 0,
      total_leave_days_credited: 0,
      status: 'Completed',
    };

    logs.unshift(newLog);
    setStored(STORAGE_KEYS.ACCRUAL_LOGS, logs);

    leaveApi.addAuditLog({
      actor_id: 'system',
      actor_name: 'Accrual Scheduler Engine',
      action: 'RUN_ACCRUAL_BATCH',
      entity_type: 'AccrualBatch',
      entity_id: newLog.id,
      new_value: `Executed monthly accrual for ${period}. Credited ${newLog.total_leave_days_credited} days across ${newLog.employees_processed} employees.`,
    });

    return newLog;
  },

  reverseAccrualJob: (logId: string, actorName: string): AccrualExecutionLog => {
    const logs = leaveApi.getAccrualLogs();
    const target = logs.find(l => l.id === logId);
    if (!target) throw new Error('Accrual log not found');
    target.status = 'Reversed';
    target.reversed_at = new Date().toISOString();
    target.reversed_by = actorName;
    setStored(STORAGE_KEYS.ACCRUAL_LOGS, logs);

    leaveApi.addAuditLog({
      actor_id: 'admin',
      actor_name: actorName,
      action: 'REVERSE_ACCRUAL_BATCH',
      entity_type: 'AccrualBatch',
      entity_id: target.id,
      new_value: `Reversed accrual batch ${target.period} (${target.id})`,
    });

    return target;
  },

  // --- Leave Exceptions ---
  getExceptions: (): LeaveException[] => {
    return getStored(STORAGE_KEYS.EXCEPTIONS, []);
  },

  resolveException: (exceptionId: string, resolvedBy: string, resolutionNotes?: string): void => {
    const exceptions = leaveApi.getExceptions();
    const target = exceptions.find(e => e.id === exceptionId);
    if (target) {
      target.status = 'Resolved';
      target.resolved_by = resolvedBy;
      target.resolved_at = new Date().toISOString();
      if (resolutionNotes) {
        target.resolution_notes = resolutionNotes;
      }
      setStored(STORAGE_KEYS.EXCEPTIONS, exceptions);

      leaveApi.addAuditLog({
        actor_id: 'admin',
        actor_name: resolvedBy,
        action: 'RESOLVE_LEAVE_EXCEPTION',
        entity_type: 'LeaveRequest',
        entity_id: exceptionId,
        new_value: `Resolved exception #${exceptionId} (${target.title})${resolutionNotes ? `: ${resolutionNotes}` : ''}`,
      });
    }
  },

  // --- Audit Logs ---
  getAuditLogs: (): LeaveAuditLog[] => {
    return getStored(STORAGE_KEYS.AUDIT_LOGS, []);
  },

  addAuditLog: (log: Omit<LeaveAuditLog, 'id' | 'timestamp'>) => {
    const logs = leaveApi.getAuditLogs();
    const newLog: LeaveAuditLog = {
      ...log,
      id: `audit-${Date.now()}`,
      timestamp: new Date().toISOString(),
    };
    logs.unshift(newLog);
    setStored(STORAGE_KEYS.AUDIT_LOGS, logs);
  },

  // --- Realtime Supabase Sync Engine ---
  syncWithSupabase: async (): Promise<void> => {
    if (!isSupabaseEnabled) return;
    try {
      await Promise.all([
        leaveApi.getLeaveTypesAsync(),
        leaveApi.getLeaveRequestsAsync(),
        leaveApi.getEntitlementsAsync(),
        leaveApi.getLedgerAsync(),
      ]);
    } catch (e) {
      console.warn('[leaveApi] syncWithSupabase notice:', e);
    }
  },

  calculateWorkingDays: (params: Parameters<typeof leaveEngine.calculateWorkingDays>[0]) => {
    return leaveEngine.calculateWorkingDays(params);
  },

  reconcileLedgerBalance: async (employeeId: string, leaveTypeId: string, calendarYear: number) => {
    return leaveEngine.reconcileLedgerBalance(employeeId, leaveTypeId, calendarYear);
  },
};

// Initial background hydration from Supabase
if (typeof window !== 'undefined') {
  setTimeout(() => {
    leaveApi.syncWithSupabase().catch(() => { });
  }, 100);

  // Auto-sync when leave events occur
  hrEventBus.subscribe('leave.*', () => {
    setTimeout(() => {
      leaveApi.syncWithSupabase().catch(() => { });
    }, 200);
  });
}
