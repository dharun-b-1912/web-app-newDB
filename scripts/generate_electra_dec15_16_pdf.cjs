const { createClient } = require('@supabase/supabase-js');
const { chromium } = require('playwright');
const path = require('path');
require('dotenv').config();

const supabaseUrl = process.env.SUPABASE_URL || 'https://ysiajemrqakfngasehhi.supabase.co';
const supabaseKey =
  process.env.SUPABASE_SERVICE_ROLE_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InlzaWFqZW1ycWFrZm5nYXNlaGhpIiwicm9sZSI6InNlcnZpY2Vfcm9sZSIsImlhdCI6MTc4ODQxNDEwOSwiZXhwIjoyMTAzOTkwMTA5fQ.D6xZ3REU8mTG9DmSufj8DnAH6qSyMvbukqyf5z9lvxc';

const supabase = createClient(supabaseUrl, supabaseKey);

const ELECTRA_ORG_ID = 'c5ab6b03-adde-47cc-a033-064f4c39b21e';
const DATES = ['2026-12-15', '2026-12-16'];
const DATE_LABELS = {
  '2026-12-15': { full: '15-Dec-2026', short: '15-Dec', dayFull: 'Tuesday', dayShort: 'Tue' },
  '2026-12-16': { full: '16-Dec-2026', short: '16-Dec', dayFull: 'Wednesday', dayShort: 'Wed' },
};

const DEPT_ORDER = [
  'BESS',
  'B-PACK',
  'MPL (Stores)',
  'QC',
  'E-BOX',
  'House Keeping',
  'Maintenance',
  'IT',
  'EHS',
];

const DEPT_RECIPIENTS = {
  BESS: 'Sathish.kumar@electraev.com, Nirmal.kumar@electraev.com',
  'B-PACK': 'Sakthivel.g@electraev.com, Dinesh.kumar@electraev.com, Gunasekaran.k@electraev.com',
  'MPL (Stores)': 'Srinath@electraev.com, Lenin.rajkumar@electraev.com, Utthirasamy@electraev.com',
  QC: 'Overall HR/Admin Only',
  'E-BOX': 'Kannan.m@electraev.com, Drivetrain@electraev.com',
  'House Keeping': 'Overall HR/Admin Only',
  Maintenance: 'Overall HR/Admin Only',
  IT: 'Overall HR/Admin Only',
  EHS: 'Overall HR/Admin Only',
};

async function fetchAll(buildQuery) {
  const pageSize = 1000;
  let from = 0;
  const all = [];
  while (true) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw new Error(error.message);
    if (!data || data.length === 0) break;
    all.push(...data);
    if (data.length < pageSize) break;
    from += pageSize;
  }
  return all;
}

function normalizeDept(rawName) {
  if (!rawName) return 'Unassigned';
  if (rawName === 'MPL' || rawName === 'Stores') return 'MPL (Stores)';
  return rawName;
}

function getEmpName(e) {
  if (e.display_name && e.display_name.trim()) return e.display_name.trim();
  return [e.first_name, e.middle_name, e.last_name].filter(Boolean).join(' ').trim() || e.employee_code || 'Unknown';
}

function toISTParts(isoStr) {
  if (!isoStr) return { dateStr: '', time12: '' };
  const d = new Date(isoStr);
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const yyyy = ist.getUTCFullYear();
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  let hh = ist.getUTCHours();
  const min = String(ist.getUTCMinutes()).padStart(2, '0');
  const ampm = hh >= 12 ? 'PM' : 'AM';
  hh = hh % 12 || 12;
  return {
    dateStr: `${yyyy}-${mm}-${dd}`,
    time12: `${String(hh).padStart(2, '0')}:${min} ${ampm}`,
  };
}

function round2(n) {
  return (Math.round((n || 0) * 100) / 100).toFixed(2);
}

function esc(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function badge(code) {
  if (code === 'P') return '<span class="b b-p">P</span>';
  if (code === 'L') return '<span class="b b-l">L</span>';
  if (code === 'HD') return '<span class="b b-hd">HD</span>';
  if (code === 'A') return '<span class="b b-a">A</span>';
  return '<span class="b b-none">-</span>';
}

async function main() {
  console.log('Fetching live Electra EV data from Supabase...');
  const [departments, shifts, employees, dailyRows, punchRows] = await Promise.all([
    fetchAll(() => supabase.from('departments').select('id, name').eq('organization_id', ELECTRA_ORG_ID)),
    fetchAll(() => supabase.from('shifts').select('id, name, code').eq('organization_id', ELECTRA_ORG_ID)),
    fetchAll(() =>
      supabase
        .from('employees')
        .select('id, employee_code, first_name, middle_name, last_name, display_name, department_id, employment_status, deleted_at')
        .eq('organization_id', ELECTRA_ORG_ID)
        .is('deleted_at', null)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_daily')
        .select('id, employee_id, shift_id, attendance_date, first_check_in, last_check_out, total_work_minutes, overtime_minutes, late_entry_minutes, status')
        .eq('organization_id', ELECTRA_ORG_ID)
        .in('attendance_date', DATES)
    ),
    fetchAll(() =>
      supabase
        .from('attendance_punches')
        .select('id, employee_id, punch_time, punch_type, punch_source, attendance_date')
        .eq('organization_id', ELECTRA_ORG_ID)
        .gte('punch_time', '2026-12-14T18:30:00Z')
        .lt('punch_time', '2026-12-16T18:30:00Z')
        .order('punch_time', { ascending: true })
    ),
  ]);

  const deptById = new Map(departments.map((d) => [d.id, normalizeDept(d.name)]));
  const shiftById = new Map(shifts.map((s) => [s.id, s.code || s.name]));
  const empById = new Map();
  for (const e of employees) {
    empById.set(e.id, {
      ...e,
      name: getEmpName(e),
      dept: deptById.get(e.department_id) || 'Unassigned',
      statusLabel: e.employment_status === 'ACTIVE' ? 'ACTIVE' : 'LEFT',
    });
  }

  const activeEmps = employees.filter((e) => e.employment_status === 'ACTIVE').length;
  const leftEmps = employees.length - activeEmps;
  const totalLate = dailyRows.filter((d) => (d.late_entry_minutes || 0) > 0).length;
  const totalOtMin = dailyRows.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);

  const dailyByEmpDate = new Map();
  for (const d of dailyRows) {
    if (!dailyByEmpDate.has(d.employee_id)) dailyByEmpDate.set(d.employee_id, new Map());
    dailyByEmpDate.get(d.employee_id).set(d.attendance_date, d);
  }

  const punchesByDate = { '2026-12-15': [], '2026-12-16': [] };
  for (const p of punchRows) {
    const { dateStr, time12 } = toISTParts(p.punch_time);
    if (punchesByDate[dateStr]) {
      punchesByDate[dateStr].push({ ...p, istDate: dateStr, istTime: time12 });
    }
  }

  const sortedEmps = Array.from(empById.values()).sort((a, b) => {
    const da = DEPT_ORDER.indexOf(a.dept);
    const db = DEPT_ORDER.indexOf(b.dept);
    if (da !== db) return (da === -1 ? 99 : da) - (db === -1 ? 99 : db);
    return (a.employee_code || '').localeCompare(b.employee_code || '');
  });

  const sortedDaily = [...dailyRows].sort((a, b) => {
    if (a.attendance_date !== b.attendance_date) return a.attendance_date.localeCompare(b.attendance_date);
    const ea = empById.get(a.employee_id);
    const eb = empById.get(b.employee_id);
    const da = DEPT_ORDER.indexOf(ea?.dept || '');
    const db = DEPT_ORDER.indexOf(eb?.dept || '');
    if (da !== db) return (da === -1 ? 99 : da) - (db === -1 ? 99 : db);
    return (ea?.employee_code || '').localeCompare(eb?.employee_code || '');
  });

  const fmtCode = (d) => {
    if (!d) return '-';
    if (d.status === 'HALF_DAY') return 'HD';
    if (d.status === 'ABSENT') return 'A';
    if ((d.late_entry_minutes || 0) > 0) return 'L';
    return d.status === 'PRESENT' ? 'P' : '-';
  };

  // Build Date Summary rows
  const dateSummaryHtml = DATES.map((dt) => {
    const dayDaily = dailyRows.filter((d) => d.attendance_date === dt);
    const presentRecs = dayDaily.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY');
    const absentRecs = dayDaily.filter((d) => d.status === 'ABSENT');
    const lateCount = dayDaily.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const otMin = dayDaily.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    const punchCount = (punchesByDate[dt] || []).length;
    const deptCells = DEPT_ORDER.map(
      (dept) => `<td class="c">${presentRecs.filter((d) => (empById.get(d.employee_id)?.dept || '') === dept).length}</td>`
    ).join('');
    return `<tr>
      <td><b>${DATE_LABELS[dt].full}</b></td>
      <td>${DATE_LABELS[dt].dayFull}</td>
      <td class="c"><b>${presentRecs.length}</b></td>
      <td class="c">${absentRecs.length}</td>
      <td class="c">${lateCount}</td>
      <td class="c">${punchCount}</td>
      <td class="c"><b>${round2(otMin / 60)}</b></td>
      ${deptCells}
    </tr>`;
  }).join('');

  // Build Dept Summary rows
  let totA = 0, totL = 0, totP = 0, totAb = 0, totLt = 0, totOt = 0;
  const deptSummaryHtml = DEPT_ORDER.map((dept) => {
    const deptEmps = sortedEmps.filter((e) => e.dept === dept);
    const a = deptEmps.filter((e) => e.employment_status === 'ACTIVE').length;
    const l = deptEmps.length - a;
    const ids = new Set(deptEmps.map((e) => e.id));
    const dd = dailyRows.filter((d) => ids.has(d.employee_id));
    const p = dd.filter((d) => d.status === 'PRESENT' || d.status === 'HALF_DAY').length;
    const ab = dd.filter((d) => d.status === 'ABSENT').length;
    const lt = dd.filter((d) => (d.late_entry_minutes || 0) > 0).length;
    const ot = dd.reduce((acc, d) => acc + (d.overtime_minutes || 0), 0);
    totA += a; totL += l; totP += p; totAb += ab; totLt += lt; totOt += ot;
    return `<tr>
      <td><b>${esc(dept)}</b></td>
      <td class="c">${a}</td>
      <td class="c">${l}</td>
      <td class="c"><b>${p}</b></td>
      <td class="c">${ab}</td>
      <td class="c">${lt}</td>
      <td class="c"><b>${round2(ot / 60)}</b></td>
      <td class="small">${esc(DEPT_RECIPIENTS[dept] || 'Overall HR/Admin Only')}</td>
    </tr>`;
  }).join('') + `<tr class="tot">
    <td>TOTAL</td>
    <td class="c">${totA}</td>
    <td class="c">${totL}</td>
    <td class="c">${totP}</td>
    <td class="c">${totAb}</td>
    <td class="c">${totLt}</td>
    <td class="c">${round2(totOt / 60)}</td>
    <td class="small">Senior HR: Vignesh (+91 86680 91741) | HR/Admin: Meganathan@electraev.com, Bavithra@electraev.com</td>
  </tr>`;

  // Build Matrix rows
  const matrixHtml = sortedEmps.map((emp, idx) => {
    const m = dailyByEmpDate.get(emp.id) || new Map();
    const d15 = m.get('2026-12-15');
    const d16 = m.get('2026-12-16');
    const pDays = [d15, d16].filter((d) => d && (d.status === 'PRESENT' || d.status === 'HALF_DAY')).length;
    const aDays = [d15, d16].filter((d) => d && d.status === 'ABSENT').length;
    const lDays = [d15, d16].filter((d) => d && (d.late_entry_minutes || 0) > 0).length;
    const otMin = (d15?.overtime_minutes || 0) + (d16?.overtime_minutes || 0);
    return `<tr>
      <td class="c">${idx + 1}</td>
      <td class="c">${esc(emp.employee_code)}</td>
      <td>${esc(emp.name)}</td>
      <td>${esc(emp.dept)}</td>
      <td class="c">${esc(emp.statusLabel)}</td>
      <td class="c">${badge(fmtCode(d15))}</td>
      <td class="c">${badge(fmtCode(d16))}</td>
      <td class="c"><b>${pDays}</b></td>
      <td class="c">${aDays}</td>
      <td class="c">${lDays}</td>
      <td class="c">${round2(otMin / 60)}</td>
    </tr>`;
  }).join('');

  // Build Date-wise sections
  const dateSectionsHtml = DATES.map((dt) => {
    const meta = DATE_LABELS[dt];
    const rows = sortedDaily.filter((d) => d.attendance_date === dt);
    const body = rows.map((d, idx) => {
      const emp = empById.get(d.employee_id) || {};
      const inT = d.first_check_in ? toISTParts(d.first_check_in).time12 : '-';
      const outT = d.last_check_out ? toISTParts(d.last_check_out).time12 : '-';
      const shift = d.shift_id ? shiftById.get(d.shift_id) || '' : '';
      return `<tr>
        <td class="c">${idx + 1}</td>
        <td class="c">${esc(emp.employee_code)}</td>
        <td>${esc(emp.name)}</td>
        <td>${esc(emp.dept)}</td>
        <td class="c">${esc(shift)}</td>
        <td class="c">${esc(d.status)}</td>
        <td class="c">${esc(inT)}</td>
        <td class="c">${esc(outT)}</td>
        <td class="c">${round2((d.total_work_minutes || 0) / 60)}</td>
        <td class="c">${round2((d.overtime_minutes || 0) / 60)}</td>
      </tr>`;
    }).join('');
    return `
      <div class="page-break"></div>
      <h2>Date-Wise Log: ${meta.full} (${meta.dayFull}) — ${rows.length} Present Records</h2>
      <table>
        <thead>
          <tr>
            <th>S.No</th><th>Emp ID</th><th>Employee Name</th><th>Department</th><th>Shift</th>
            <th>Status</th><th>In Time (IST)</th><th>Out Time (IST)</th><th>Worked (Hrs)</th><th>OT (Hrs)</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>`;
  }).join('');

  // Build Department-wise sections
  const deptSectionsHtml = DEPT_ORDER.map((dept) => {
    const deptEmps = sortedEmps.filter((e) => e.dept === dept);
    const body = deptEmps.map((emp, idx) => {
      const m = dailyByEmpDate.get(emp.id) || new Map();
      const d15 = m.get('2026-12-15');
      const d16 = m.get('2026-12-16');
      const pDays = [d15, d16].filter((d) => d && (d.status === 'PRESENT' || d.status === 'HALF_DAY')).length;
      const lDays = [d15, d16].filter((d) => d && (d.late_entry_minutes || 0) > 0).length;
      const wMin = (d15?.total_work_minutes || 0) + (d16?.total_work_minutes || 0);
      const oMin = (d15?.overtime_minutes || 0) + (d16?.overtime_minutes || 0);
      return `<tr>
        <td class="c">${idx + 1}</td>
        <td class="c">${esc(emp.employee_code)}</td>
        <td>${esc(emp.name)}</td>
        <td class="c">${esc(emp.statusLabel)}</td>
        <td class="c">${badge(fmtCode(d15))}</td>
        <td class="c">${d15?.first_check_in ? toISTParts(d15.first_check_in).time12 : '-'}</td>
        <td class="c">${d15?.last_check_out ? toISTParts(d15.last_check_out).time12 : '-'}</td>
        <td class="c">${badge(fmtCode(d16))}</td>
        <td class="c">${d16?.first_check_in ? toISTParts(d16.first_check_in).time12 : '-'}</td>
        <td class="c">${d16?.last_check_out ? toISTParts(d16.last_check_out).time12 : '-'}</td>
        <td class="c"><b>${pDays}</b></td>
        <td class="c">${lDays}</td>
        <td class="c">${round2(wMin / 60)}</td>
        <td class="c"><b>${round2(oMin / 60)}</b></td>
      </tr>`;
    }).join('');
    return `
      <div class="page-break"></div>
      <h2>Department-Wise Breakdown: ${esc(dept)} (${deptEmps.length} Employees)</h2>
      <p class="sub">Recipients: ${esc(DEPT_RECIPIENTS[dept] || 'Overall HR/Admin Only')}</p>
      <table>
        <thead>
          <tr>
            <th>S.No</th><th>Emp ID</th><th>Employee Name</th><th>Status</th>
            <th>15-Dec</th><th>15-Dec In</th><th>15-Dec Out</th>
            <th>16-Dec</th><th>16-Dec In</th><th>16-Dec Out</th>
            <th>Present</th><th>Late</th><th>Worked (Hrs)</th><th>OT (Hrs)</th>
          </tr>
        </thead>
        <tbody>${body}</tbody>
      </table>`;
  }).join('');

  // Build Raw Punches section
  const punchesHtml = punchRows.map((p, idx) => {
    const emp = empById.get(p.employee_id) || {};
    const { dateStr, time12 } = toISTParts(p.punch_time);
    const meta = DATE_LABELS[dateStr] || { full: dateStr, dayFull: '' };
    return `<tr>
      <td class="c">${idx + 1}</td>
      <td class="c">${esc(meta.full)}</td>
      <td class="c">${esc(meta.dayFull)}</td>
      <td class="c"><b>${esc(time12)}</b></td>
      <td class="c">${esc(emp.employee_code)}</td>
      <td>${esc(emp.name)}</td>
      <td>${esc(emp.dept)}</td>
      <td class="c">${esc(p.punch_type)}</td>
      <td class="c">${esc(p.punch_source)}</td>
    </tr>`;
  }).join('');

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: A4 landscape; margin: 12mm 10mm 14mm 10mm; }
  body { font-family: 'Segoe UI', Arial, sans-serif; color: #0f172a; font-size: 9px; margin: 0; }
  .hero { background: linear-gradient(135deg, #0f172a 0%, #1e293b 100%); color: #fff; padding: 14px 18px; border-radius: 8px; margin-bottom: 12px; }
  .hero h1 { margin: 0 0 4px 0; font-size: 16px; letter-spacing: 0.3px; }
  .hero p { margin: 2px 0; font-size: 10px; color: #cbd5e1; }
  .kpis { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; margin-bottom: 12px; }
  .kpi { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
  .kpi .lbl { font-size: 8px; text-transform: uppercase; color: #64748b; font-weight: 700; }
  .kpi .val { font-size: 15px; font-weight: 800; color: #0f172a; margin-top: 2px; }
  h2 { font-size: 12px; margin: 12px 0 4px 0; color: #0f172a; border-left: 4px solid #16a34a; padding-left: 8px; }
  .sub { font-size: 8.5px; color: #475569; margin: 0 0 6px 0; }
  table { width: 100%; border-collapse: collapse; margin-bottom: 10px; }
  thead { display: table-header-group; }
  tr { break-inside: avoid; page-break-inside: avoid; }
  th { background: #1e293b; color: #fff; font-weight: 700; padding: 5px 4px; border: 1px solid #334155; font-size: 8.5px; text-align: center; }
  td { padding: 4px 5px; border: 1px solid #cbd5e1; font-size: 8.5px; vertical-align: middle; }
  tbody tr:nth-child(even) { background: #f8fafc; }
  tr.tot td { background: #e2e8f0 !important; font-weight: 700; }
  .c { text-align: center; }
  .small { font-size: 7.5px; }
  .b { display: inline-block; padding: 1px 6px; border-radius: 3px; font-weight: 700; font-size: 8px; }
  .b-p { background: #dcfce7; color: #166534; }
  .b-l, .b-hd { background: #fef3c7; color: #92400e; }
  .b-a { background: #fee2e2; color: #991b1b; }
  .b-none { background: #f1f5f9; color: #64748b; }
  .page-break { page-break-before: always; break-before: page; }
</style>
</head>
<body>
  <div class="hero">
    <h1>ELECTRA EV — SENIOR HR ATTENDANCE & BIOMETRIC REPORT (15 DEC – 16 DEC 2026)</h1>
    <p><b>Prepared For:</b> Vignesh (Senior HR • +91 86680 91741) &nbsp;|&nbsp; <b>Source:</b> JOY PeopleHR Live Biometric & Attendance Ledger (12-Hour IST)</p>
  </div>

  <div class="kpis">
    <div class="kpi"><div class="lbl">Active Employees</div><div class="val">${activeEmps}</div></div>
    <div class="kpi"><div class="lbl">Left Employees</div><div class="val">${leftEmps}</div></div>
    <div class="kpi"><div class="lbl">Daily Records</div><div class="val">${dailyRows.length}</div></div>
    <div class="kpi"><div class="lbl">Raw Punches</div><div class="val">${punchRows.length}</div></div>
    <div class="kpi"><div class="lbl">Late Marks</div><div class="val">${totalLate}</div></div>
    <div class="kpi"><div class="lbl">Total OT (Hrs)</div><div class="val">${round2(totalOtMin / 60)}</div></div>
  </div>

  <h2>1. Date & Day-Wise Summary</h2>
  <table>
    <thead>
      <tr>
        <th>Date</th><th>Day</th><th>Present</th><th>Absent</th><th>Late</th><th>Punches</th><th>OT (Hrs)</th>
        ${DEPT_ORDER.map((d) => `<th>${esc(d)}</th>`).join('')}
      </tr>
    </thead>
    <tbody>${dateSummaryHtml}</tbody>
  </table>

  <h2>2. Department-Wise Summary & Report Recipients</h2>
  <table>
    <thead>
      <tr>
        <th>Department</th><th>Active</th><th>Left</th><th>Present Days</th><th>Absent</th><th>Late</th><th>OT (Hrs)</th><th>Report Recipients</th>
      </tr>
    </thead>
    <tbody>${deptSummaryHtml}</tbody>
  </table>

  <div class="page-break"></div>
  <h2>3. Complete Workforce Attendance Matrix (${sortedEmps.length} Employees)</h2>
  <p class="sub">P = Present | L = Late | HD = Half Day | A = Absent | - = No Record</p>
  <table>
    <thead>
      <tr>
        <th>S.No</th><th>Emp ID</th><th>Employee Name</th><th>Department</th><th>Status</th>
        <th>15-Dec (Tue)</th><th>16-Dec (Wed)</th><th>Present</th><th>Absent</th><th>Late</th><th>OT (Hrs)</th>
      </tr>
    </thead>
    <tbody>${matrixHtml}</tbody>
  </table>

  ${dateSectionsHtml}
  ${deptSectionsHtml}

  <div class="page-break"></div>
  <h2>Raw Biometric Punch Logs (${punchRows.length} Punches in 12-Hour IST)</h2>
  <table>
    <thead>
      <tr>
        <th>S.No</th><th>Date</th><th>Day</th><th>Time (IST)</th><th>Emp ID</th><th>Employee Name</th><th>Department</th><th>Punch Type</th><th>Source</th>
      </tr>
    </thead>
    <tbody>${punchesHtml}</tbody>
  </table>
</body>
</html>`;

  const outPdf = path.join('D:', 'web-app (2)', 'Joy PeopleHR', 'public', 'Electra_EV_Attendance_Report_15_16_Dec_2026_Senior_HR.pdf');
  let browser;
  try {
    browser = await chromium.launch({ headless: true, channel: 'msedge' });
  } catch {
    browser = await chromium.launch({ headless: true, channel: 'chrome' });
  }
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    await page.pdf({
      path: outPdf,
      format: 'A4',
      landscape: true,
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate: '<div style="font-size:7px;color:#64748b;width:100%;text-align:right;padding-right:10mm;">ELECTRA EV — Senior HR Attendance Report (15–16 Dec 2026) | For: Vignesh (+91 86680 91741)</div>',
      footerTemplate: '<div style="font-size:7px;color:#64748b;width:100%;display:flex;justify-content:space-between;padding:0 10mm;"><span>JOY PeopleHR • Confidential HR Report</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>',
      margin: { top: '12mm', right: '10mm', bottom: '14mm', left: '10mm' },
    });
  } finally {
    await browser.close();
  }
  console.log('Generated PDF:', outPdf);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
