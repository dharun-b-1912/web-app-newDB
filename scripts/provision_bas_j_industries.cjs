const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const HR_EMAIL = 'mail2rajkumargk@gmail.com';
const HR_TEMP_PASS = 'BasJ@2026!HR';
const COMPANY_EMAIL = 'basjsanthosh712@gmail.com';

const EMPLOYEES = [
  { code: 'BASJ-001', name: 'CHINNADURAI.A', dept: 'General' },
  { code: 'BASJ-002', name: 'LAKSHMANAN.S', dept: 'General' },
  { code: 'BASJ-003', name: 'KALAMEGAM.B', dept: 'HMC' },
  { code: 'BASJ-004', name: 'VINOTH KUMAR.S', dept: 'HMC' },
  { code: 'BASJ-005', name: 'LINGARAJA.S', dept: 'CNC' },
  { code: 'BASJ-006', name: 'UDHAYAKUMAR.S', dept: 'Hobbing' },
  { code: 'BASJ-007', name: 'DANA', dept: 'OD' },
  { code: 'BASJ-008', name: 'SUDHAKAR MALIK', dept: 'CNC' },
  { code: 'BASJ-009', name: 'NITHISHKUMAR', dept: 'VMC' },
  { code: 'BASJ-010', name: 'AMITKUMAR', dept: 'VMC' },
  { code: 'BASJ-011', name: 'JEYAKUMARRAM', dept: 'General' },
  { code: 'BASJ-012', name: 'JOTHISH', dept: 'General' },
  { code: 'BASJ-013', name: 'BITTU KUMAR', dept: 'CNC' },
  { code: 'BASJ-014', name: 'DEEPAK KUMAR', dept: 'QC' },
  { code: 'BASJ-015', name: 'SUBOD', dept: 'CNC' },
];

function splitName(fullName) {
  const clean = fullName.trim();
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return { first: parts[0], last: '-' };
  return { first: parts[0], last: parts.slice(1).join(' ') };
}

async function main() {
  // 1. Check if BAS J INDUSTRIES already exists
  const { data: existingOrg } = await supabase
    .from('organizations')
    .select('id')
    .eq('slug', 'bas-j-industries')
    .maybeSingle();

  let orgId = existingOrg?.id;
  if (!orgId) {
    const { data: org, error: orgErr } = await supabase
      .from('organizations')
      .insert({
        legal_name: 'BAS J INDUSTRIES',
        display_name: 'BAS J INDUSTRIES',
        name: 'BAS J INDUSTRIES',
        slug: 'bas-j-industries',
        organization_code: 'ORG-BASJ',
        industry: 'Manufacturing',
        country: 'India',
        currency: 'INR',
        timezone: 'Asia/Kolkata',
        status: 'ACTIVE',
        registered_address: 'Vellanaipatti, Coimbatore, Tamil Nadu 641048',
        primary_admin_name: 'Rajkumar GK',
        primary_admin_email: HR_EMAIL,
        plan: 'Trial',
        seat_limit: 15,
        seat_limit_locked: true,
        mobile_punch_enabled: false,
        allow_mobile_checkin: false,
        allow_mobile_checkout: false,
        attendance_mode: 'BIOMETRIC_ONLY',
        storage_quota_gb: 2,
      })
      .select()
      .single();
    if (orgErr) throw new Error(`Organization create failed: ${orgErr.message}`);
    orgId = org.id;
  }
  console.log('Organization ID:', orgId);

  // 2. Company
  let { data: company } = await supabase
    .from('companies')
    .select('id')
    .eq('organization_id', orgId)
    .maybeSingle();

  if (!company) {
    const { data: c, error: cErr } = await supabase
      .from('companies')
      .insert({
        organization_id: orgId,
        legal_name: 'BAS J INDUSTRIES',
        trade_name: 'BAS J INDUSTRIES',
        company_code: 'BASJ-01',
        registered_address: 'Vellanaipatti, Coimbatore, Tamil Nadu 641048',
        city: 'Coimbatore',
        state: 'Tamil Nadu',
        postal_code: '641048',
        country: 'India',
        is_headquarters: true,
        is_active: true,
      })
      .select()
      .single();
    if (cErr) throw new Error(`Company create failed: ${cErr.message}`);
    company = c;
  }
  const companyId = company.id;
  console.log('Company ID:', companyId);

  // 3. Branch
  let { data: branch } = await supabase
    .from('branches')
    .select('id')
    .eq('organization_id', orgId)
    .maybeSingle();

  if (!branch) {
    const { data: b, error: bErr } = await supabase
      .from('branches')
      .insert({
        organization_id: orgId,
        company_id: companyId,
        name: 'Vellanaipatti Plant',
        branch_code: 'BASJ-VLP',
        email: COMPANY_EMAIL,
        city: 'Coimbatore',
        state: 'Tamil Nadu',
        country: 'India',
        timezone: 'Asia/Kolkata',
        is_active: true,
      })
      .select()
      .single();
    if (bErr) throw new Error(`Branch create failed: ${bErr.message}`);
    branch = b;
  }
  const branchId = branch.id;

  // 4. Departments
  const deptDefs = [
    { name: 'CNC', code: 'CNC' },
    { name: 'VMC', code: 'VMC' },
    { name: 'HMC', code: 'HMC' },
    { name: 'Hobbing', code: 'HOBBING' },
    { name: 'OD', code: 'OD' },
    { name: 'QC', code: 'QC' },
    { name: 'General', code: 'GEN' },
  ];
  const deptMap = new Map();
  for (const d of deptDefs) {
    const { data: ex } = await supabase
      .from('departments')
      .select('id, name')
      .eq('organization_id', orgId)
      .eq('code', d.code)
      .maybeSingle();
    if (ex) {
      deptMap.set(d.name, ex.id);
    } else {
      const { data: ins, error: dErr } = await supabase
        .from('departments')
        .insert({
          organization_id: orgId,
          company_id: companyId,
          name: d.name,
          code: d.code,
          is_active: true,
        })
        .select()
        .single();
      if (dErr) throw new Error(`Dept ${d.name} failed: ${dErr.message}`);
      deptMap.set(d.name, ins.id);
    }
  }

  // 5. Designation
  let { data: desig } = await supabase
    .from('designations')
    .select('id')
    .eq('organization_id', orgId)
    .eq('code', 'OPR')
    .maybeSingle();
  if (!desig) {
    const { data: ins, error: desErr } = await supabase
      .from('designations')
      .insert({
        organization_id: orgId,
        company_id: companyId,
        title: 'Machine Operator',
        code: 'OPR',
        is_active: true,
      })
      .select()
      .single();
    if (desErr) throw new Error(`Designation failed: ${desErr.message}`);
    desig = ins;
  }

  // 6. Default Shift (09:00 AM - 06:00 PM)
  const { data: exShift } = await supabase
    .from('shifts')
    .select('id')
    .eq('organization_id', orgId)
    .eq('code', 'GEN-01')
    .maybeSingle();
  if (!exShift) {
    const { error: shErr } = await supabase.from('shifts').insert({
      organization_id: orgId,
      name: 'General Shift (09:00 AM - 06:00 PM)',
      code: 'GEN-01',
      start_time: '09:00:00',
      end_time: '18:00:00',
      grace_entry_minutes: 15,
      grace_exit_minutes: 0,
      min_half_day_hours: 4,
      min_full_day_hours: 8,
      is_overnight: false,
      is_active: true,
      attendance_date_cutoff: '06:00:00',
    });
    if (shErr) throw new Error(`Shift create failed: ${shErr.message}`);
  }

  // 7. Strict Biometric-Only Entitlements (No Mobile, No GPS, No FaceAttend)
  const disabledAddons = [
    'face_attend',
    'fleet_tracking',
    'shift_tracking',
    'lms',
    'lms_learning',
    'vendor_management',
    'vendor_governance',
    'client_billing',
    'garment_workforce',
  ];
  for (const addonKey of disabledAddons) {
    await supabase.from('organization_addon_entitlements').upsert(
      {
        organization_id: orgId,
        addon_key: addonKey,
        is_enabled: false,
        plan_tier: 'TRIAL',
        config_json: { reason: 'Biometric-only 15-employee trial plant' },
        disabled_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'organization_id,addon_key' }
    );
  }

  // 8. Provision HR Login (mail2rajkumargk@gmail.com)
  const { data: userList } = await supabase.auth.admin.listUsers({ perPage: 1000 });
  let authUser = (userList?.users || []).find((u) => (u.email || '').toLowerCase() === HR_EMAIL.toLowerCase());

  if (!authUser) {
    const { data: created, error: authErr } = await supabase.auth.admin.createUser({
      email: HR_EMAIL,
      password: HR_TEMP_PASS,
      email_confirm: true,
      user_metadata: {
        full_name: 'Rajkumar GK',
        role: 'HR_HEAD',
        organization_id: orgId,
        attendance_mode: 'BIOMETRIC_ONLY',
      },
    });
    if (authErr) throw new Error(`Auth user create failed: ${authErr.message}`);
    authUser = created.user;
  }

  let { data: upRow } = await supabase
    .from('user_profiles')
    .select('id')
    .eq('auth_user_id', authUser.id)
    .maybeSingle();

  if (!upRow) {
    const { data: insUp, error: upErr } = await supabase
      .from('user_profiles')
      .insert({
        auth_user_id: authUser.id,
        organization_id: orgId,
        email: HR_EMAIL,
        full_name: 'Rajkumar GK',
        status: 'ACTIVE',
        role: 'HR_HEAD',
      })
      .select()
      .single();
    if (upErr) throw new Error(`user_profiles failed: ${upErr.message}`);
    upRow = insUp;
  }

  let { data: hrRole } = await supabase
    .from('roles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('code', 'HR_HEAD')
    .maybeSingle();
  if (!hrRole) {
    const { data: insRole, error: rErr } = await supabase
      .from('roles')
      .insert({
        organization_id: orgId,
        name: 'HR Head',
        code: 'HR_HEAD',
        description: 'Organization HR Administrator',
        hierarchy_level: 1,
        is_system_role: true,
      })
      .select()
      .single();
    if (rErr) throw new Error(`roles failed: ${rErr.message}`);
    hrRole = insRole;
  }

  const { data: exUr } = await supabase
    .from('user_roles')
    .select('id')
    .eq('organization_id', orgId)
    .eq('user_profile_id', upRow.id)
    .eq('role_id', hrRole.id)
    .maybeSingle();
  if (!exUr) {
    await supabase.from('user_roles').insert({
      organization_id: orgId,
      user_profile_id: upRow.id,
      role_id: hrRole.id,
    });
  }

  // 9. Insert 15 Trial Employees (Biometric-Only)
  let insertedCount = 0;
  for (const emp of EMPLOYEES) {
    const { data: exEmp } = await supabase
      .from('employees')
      .select('id')
      .eq('organization_id', orgId)
      .eq('employee_code', emp.code)
      .maybeSingle();

    if (!exEmp) {
      const { first, last } = splitName(emp.name);
      const { error: eErr } = await supabase.from('employees').insert({
        organization_id: orgId,
        company_id: companyId,
        branch_id: branchId,
        department_id: deptMap.get(emp.dept),
        designation_id: desig.id,
        employee_code: emp.code,
        first_name: first,
        last_name: last,
        display_name: emp.name,
        work_email: `${emp.code.toLowerCase()}@basjindustries.local`,
        doj: '2026-12-17',
        employment_type: 'FULL_TIME',
        employment_status: 'ACTIVE',
        whatsapp_enabled: false,
        sms_enabled: false,
        face_attendance_enabled: false,
        face_attendance_exemption_reason: 'Biometric-only plant',
      });
      if (eErr) throw new Error(`Employee ${emp.code} failed: ${eErr.message}`);
      insertedCount++;
    }
  }

  console.log('BAS J INDUSTRIES provisioned:', {
    orgId,
    companyId,
    branchId,
    hrEmail: HR_EMAIL,
    insertedEmployees: insertedCount,
  });
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
