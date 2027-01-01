// supabase/functions/attendance-report-dispatcher/index.ts
// ============================================================================
// Joy PeopleHR Enterprise — Automated Attendance MIS Report Dispatcher Edge Function
// Dispatches Real Executive Attendance MIS Reports via Hostinger SMTP / Resend & Meta Cloud API
// Multi-Tenant SaaS Scoped • Vector-rendered 3-Page Landscape PDF • 7-Sheet Excel • Real Punches
// Supports: Daily (Morning & Evening EOD), Weekly (7-day trend radar), Monthly (Governance & OT)
// ============================================================================

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";
import { getCorsHeaders, handleCorsPreflight } from "../_shared/cors.ts";
import {
  AttendanceReportRow,
  AttendanceExportOptions,
  ClassifiedPunchEvent,
  computeEmployeeOvertime,
  formatMinutesToHoursStr,
  formatTo12HourTime,
} from "./reportHelpers.ts";
import { generatePdfDocument } from "./pdfGenerator.ts";
import { generateElectraPdfDocument } from "./electraPdfGenerator.ts";
import { generateExcelWorkbook } from "./excelGenerator.ts";
import { generateElectraExcelWorkbook } from "./electraExcelGenerator.ts";
import { generateCsvContent } from "./csvGenerator.ts";
import { buildMidnightObsidianHtmlEmail } from "./emailGenerator.ts";
import { buildElectraEvHtmlEmail } from "./electraEmailGenerator.ts";

interface DispatchRequestBody {
  organization_id?: string;
  company_id?: string;
  companyName?: string;
  slot?: "MORNING" | "EVENING" | "DAILY" | "WEEKLY" | "MONTHLY";
  recipients?: string[];
  whatsAppRecipients?: string[];
  cc?: string;
  date?: string;
  mode?: "AUTOMATED_SCHEDULE" | "MANUAL_DISPATCH" | "MANUAL_TEST" | "BOT_SELF_SERVICE";
  customNote?: string;
  attachExcel?: boolean;
  attachCsv?: boolean;
  subject?: string;
  requesterPhone?: string;
  requesterName?: string;
  force?: boolean;
  shift_code?: string;
  shift_name?: string;
  shift_phase?: "CHECK_IN" | "CHECK_OUT";
  department?: string;
  departments?: string[];
  report_scope?: "OVERALL" | "DEPARTMENT";
}

// Meta WhatsApp Cloud API credentials
const META_WA_PHONE_NUMBER_ID = Deno.env.get("META_WA_PHONE_NUMBER_ID") || "1352826481241407";
const META_WA_ACCESS_TOKEN =
  Deno.env.get("META_WA_ACCESS_TOKEN") ||
  "EAAVABkQlajUBSjPw0ZChZCPzoO3nFz2aI2tDnnkZBOsgUquxD0Dw8NZCIOKYfCr0vk7hDfWYyIiDuWkZCzqjhwU6CwnxnumN1IDlu9pKhAKFLOMUZAmGT0gOBZBhtcXZApEUGmUSHtNC7or1Nv3z9HKHtyvSVGF3dH5J2GbVGYKzsSMiuRvmJ8KhqdSIQV0kkAZDZD";
const META_WA_API_VERSION = "v20.0";

serve(async (req: Request) => {
  const preflightResponse = handleCorsPreflight(req);
  if (preflightResponse) return preflightResponse;

  const corsHeaders = getCorsHeaders(req);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseServiceKey =
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ||
      Deno.env.get("SUPABASE_SECRET_KEY") ||
      "";

    if (!supabaseUrl || !supabaseServiceKey) {
      return new Response(
        JSON.stringify({ error: "Missing Supabase server credentials." }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const supabase = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    let body: DispatchRequestBody = {};
    if (req.method === "POST") {
      try {
        body = await req.json();
      } catch {
        body = {};
      }
    }

    // Determine current IST time
    const nowUtc = new Date();
    const istOffset = 5.5 * 60 * 60 * 1000;
    const istTime = new Date(nowUtc.getTime() + istOffset);
    const todayStr = (body.date && body.date !== "null" && body.date !== "undefined")
      ? body.date
      : istTime.toISOString().split("T")[0];
    const istHour = istTime.getUTCHours();
    const istMin = istTime.getUTCMinutes();
    const istTimeFormatted = nowUtc.toLocaleTimeString("en-IN", {
      timeZone: "Asia/Kolkata",
      hour: "2-digit",
      minute: "2-digit",
      hour12: true,
    });

    // 1. Fetch Schedule Configuration from Supabase Database for this tenant
    let scheduleQuery = supabase.from("attendance_report_schedules").select("*");
    if (body.organization_id) {
      scheduleQuery = scheduleQuery.eq("organization_id", body.organization_id);
    }
    const { data: scheduleRow } = await scheduleQuery
      .order("updated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const orgId = body.organization_id || scheduleRow?.organization_id || "0c621892-e938-4707-9957-13534ea32c19";

    // Resolve Requested Reporting Slot / Period
    const rawSlot = String(body.slot || "").toUpperCase();
    let slot: "MORNING" | "EVENING" | "DAILY" | "WEEKLY" | "MONTHLY" = "DAILY";
    if (rawSlot === "MORNING") slot = "MORNING";
    else if (rawSlot === "EVENING") slot = "EVENING";
    else if (rawSlot === "WEEKLY") slot = "WEEKLY";
    else if (rawSlot === "MONTHLY") slot = "MONTHLY";
    else if (rawSlot === "DAILY") slot = "DAILY";
    else slot = istHour < 14 ? "MORNING" : "EVENING";

    const isMorning = slot === "MORNING";
    const isWeekly = slot === "WEEKLY";
    const isMonthly = slot === "MONTHLY";
    const shiftCode = body.shift_code && body.shift_code !== "ALL" ? String(body.shift_code).trim() : "";
    const shiftPhase = body.shift_phase === "CHECK_OUT" ? "CHECK_OUT" : "CHECK_IN";
    const isShiftDispatch = Boolean(shiftCode);
    const requestedDepartments = Array.from(
      new Set([
        ...(Array.isArray(body.departments) ? body.departments : []),
        ...(body.department && body.department !== "ALL" ? [body.department] : []),
      ]
        .map((d) => String(d || "").trim())
        .filter((d) => d.length > 0 && d.toUpperCase() !== "ALL"))
    );
    const requestedDeptSet = new Set(requestedDepartments.map((d) => d.toLowerCase()));
    const isDepartmentScoped = body.report_scope === "DEPARTMENT" || requestedDepartments.length > 0;
    const deptScopeLabel = requestedDepartments.join(" / ");

    // Deduplication Guard:
    // 1. For AUTOMATED_SCHEDULE runs, skip if already ran today (in IST) or currently IN_PROGRESS
    // 2. For ANY mode (including MANUAL_DISPATCH), prevent rapid duplicate triggers within 60 seconds for the same org + slot + date
    if (scheduleRow && !isShiftDispatch && (isMorning || slot === "EVENING")) {
      const lastRunAt = isMorning ? scheduleRow.last_morning_run_at : scheduleRow.last_evening_run_at;
      const lastStatus = isMorning ? scheduleRow.last_morning_status : scheduleRow.last_evening_status;

      // Rapid duplicate cooldown (60 seconds) across ALL modes (prevents 3x duplicate emails & WhatsApp on rapid triggers)
      const isRapidDuplicate = lastRunAt &&
        (nowUtc.getTime() - new Date(lastRunAt).getTime()) < 60 * 1000 &&
        (lastStatus === "IN_PROGRESS" || lastStatus === "SUCCESS");

      if (isRapidDuplicate && !body.force) {
        console.log(`[Deduplication] Rapid duplicate ${slot} trigger within 60s for ${orgId} (${todayStr}). Skipping duplicate dispatch.`);
        return new Response(
          JSON.stringify({
            success: true,
            skipped: true,
            message: `${slot} report for ${todayStr} was just dispatched less than 60 seconds ago. Skipping duplicate send.`,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (body.mode === "AUTOMATED_SCHEDULE") {
        let alreadyRan = false;
        if (lastRunAt && lastStatus === "SUCCESS") {
          const runDate = new Date(lastRunAt);
          const runIstDateStr = new Date(runDate.getTime() + istOffset).toISOString().split("T")[0];
          const [targetH, targetM] = (isMorning ? (scheduleRow.morning_time || "10:30") : (scheduleRow.evening_time || "19:00")).split(":").map(Number);
          const targetTotalMin = (targetH || 0) * 60 + (targetM || 0);
          const runIst = new Date(runDate.getTime() + istOffset);
          const runTotalMin = runIst.getUTCHours() * 60 + runIst.getUTCMinutes();
          alreadyRan = runIstDateStr === todayStr && runTotalMin >= targetTotalMin - 5;
        }

        // Concurrency Lock Guard: if already claimed and running in the last 5 minutes, reject parallel duplicate trigger
        const isCurrentlyRunning = lastStatus === "IN_PROGRESS" &&
          lastRunAt &&
          (nowUtc.getTime() - new Date(lastRunAt).getTime()) < 5 * 60 * 1000;

        if (alreadyRan || isCurrentlyRunning) {
          console.log(`[Deduplication] Automated ${slot} report for ${todayStr} already ${lastStatus}. Aborting parallel execution.`);
          return new Response(
            JSON.stringify({
              success: true,
              skipped: true,
              message: `Automated ${slot} report for ${todayStr} already ${lastStatus === "IN_PROGRESS" ? "in-progress" : "dispatched"}. Skipping duplicate run.`,
            }),
            { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
          );
        }
      }

      // ATOMIC CLAIM LOCK: Mark slot IN_PROGRESS immediately before doing any PDF/Excel generation or network calls
      const claimUpdate: any = {
        updated_at: nowUtc.toISOString(),
      };
      if (isMorning) {
        claimUpdate.last_morning_status = "IN_PROGRESS";
        claimUpdate.last_morning_run_at = nowUtc.toISOString();
      } else {
        claimUpdate.last_evening_status = "IN_PROGRESS";
        claimUpdate.last_evening_run_at = nowUtc.toISOString();
      }

      await supabase
        .from("attendance_report_schedules")
        .update(claimUpdate)
        .eq("organization_id", orgId);
    }

    // 2. Dynamically Resolve Tenant Authentic Company Name (Multi-Tenant SaaS)
    let companyName = body.companyName || "";
    let orgData: any = null;
    if (!companyName && orgId) {
      const { data: compData } = await supabase
        .from("companies")
        .select("trade_name, legal_name")
        .eq("organization_id", orgId)
        .order("is_active", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (compData?.trade_name && !/workforce organization/i.test(compData.trade_name)) {
        companyName = compData.trade_name;
      } else if (compData?.legal_name && !/workforce organization/i.test(compData.legal_name)) {
        companyName = compData.legal_name;
      }

      if (!companyName) {
        const res = await supabase
          .from("organizations")
          .select("display_name, legal_name, name")
          .eq("id", orgId)
          .maybeSingle();
        orgData = res.data;

        if (orgData?.display_name && !/workforce organization/i.test(orgData.display_name)) {
          companyName = orgData.display_name;
        } else if (orgData?.legal_name && !/workforce organization/i.test(orgData.legal_name)) {
          companyName = orgData.legal_name;
        } else if (orgData?.name && !/workforce organization/i.test(orgData.name)) {
          companyName = orgData.name;
        }
      }
    }

    if (!companyName || /workforce organization/i.test(companyName) || companyName === "Enterprise Workforce Management") {
      companyName = orgData?.display_name || orgData?.legal_name || "Enterprise Workplace";
    }

    const safeComp = companyName.replace(/[^a-zA-Z0-9]/g, "_");

    let slotTag = "Attendance_MIS";
    let slotSheetName = "Daily_Attendance";
    let slotLabel = "End-of-Day Final Attendance Reconciliation & Punch Audit";
    let waPdfFilename = `JOY_Daily_${todayStr}.pdf`;

    if (isMorning) {
      slotTag = "Morning_Snapshot";
      slotSheetName = "Morning_Check_In_Turnout";
      slotLabel = "Morning Workforce Check-In & Turnout Report";
      waPdfFilename = `JOY_Morning_${todayStr}.pdf`;
    } else if (isWeekly) {
      slotTag = "Weekly_MIS";
      slotSheetName = "Weekly_Trend_Audit";
      slotLabel = "Weekly Executive Attendance & Overtime Audit Report";
      waPdfFilename = `JOY_Weekly_${todayStr}.pdf`;
    } else if (isMonthly) {
      slotTag = "Monthly_MIS";
      slotSheetName = "Monthly_Governance";
      slotLabel = "Monthly Statutory Attendance & Overtime Governance Report";
      waPdfFilename = `JOY_Monthly_${todayStr}.pdf`;
    } else if (slot === "EVENING") {
      waPdfFilename = `JOY_Evening_${todayStr}.pdf`;
    }

    if (isShiftDispatch) {
      const safeShift = shiftCode.replace(/[^a-zA-Z0-9_-]/g, "_");
      const phaseLabel = shiftPhase === "CHECK_OUT" ? "Check-Out & OT Reconciliation" : "Check-In & Turnout";
      const shiftDisplay = body.shift_name ? `${shiftCode} (${body.shift_name})` : shiftCode;
      const safeDept = isDepartmentScoped && deptScopeLabel
        ? `_${deptScopeLabel.replace(/[^a-zA-Z0-9_-]/g, "_")}`
        : "_OVERALL";
      const scopePrefix = isDepartmentScoped && deptScopeLabel
        ? `[Dept: ${deptScopeLabel}] `
        : "[Overall Plant MIS] ";
      slotTag = `${safeShift}_${shiftPhase}${safeDept}`;
      slotSheetName = `${safeShift}_${shiftPhase}`;
      slotLabel = `${scopePrefix}${shiftDisplay} — ${phaseLabel}`;
      waPdfFilename = `JOY_${safeShift}_${shiftPhase}${safeDept}_${todayStr}.pdf`;
    } else if (isDepartmentScoped && deptScopeLabel) {
      const safeDept = deptScopeLabel.replace(/[^a-zA-Z0-9_-]/g, "_");
      slotTag = `${slotTag}_${safeDept}`;
      slotLabel = `[Dept: ${deptScopeLabel}] ${slotLabel}`;
      waPdfFilename = `JOY_${safeDept}_${todayStr}.pdf`;
    }

    // 3. Query All Active Employees for this Tenant (filter terminated/resigned in JS to avoid enum cast errors)
    const { data: rawEmployees, error: empErr } = await supabase
      .from("employees")
      .select("id, employee_code, first_name, last_name, display_name, work_email, personal_email, department_id, designation_id, employment_type, employment_status, doj")
      .eq("organization_id", orgId)
      .is("deleted_at", null)
      .order("employee_code", { ascending: true });

    if (empErr) {
      console.warn("[EdgeFunction] Error fetching employees:", empErr);
    }

    const excludedStatuses = new Set(["TERMINATED", "RESIGNED", "INACTIVE", "SUSPENDED", "EXIT", "LEFT"]);
    const empList = (rawEmployees || []).filter((e: any) => {
      const st = String(e.employment_status || "ACTIVE").trim().toUpperCase();
      return !excludedStatuses.has(st);
    });
    let totalHeadcount = empList.length;

    // STRICT EMPTY DATA GUARD: Never dispatch empty / 0-headcount reports to executive leadership
    if (totalHeadcount === 0) {
      console.warn(`[EdgeFunction] Guard Triggered: Refusing to dispatch report for ${todayStr} because organization ${orgId} has 0 employee records. Aborting dispatch.`);
      if (isAutomated && orgId && !isShiftDispatch) {
        const errUpdate: any = { updated_at: new Date().toISOString() };
        if (isMorning) {
          errUpdate.last_morning_status = "ERROR";
          errUpdate.last_morning_message = empErr ? `Employee query error: ${empErr.message}` : "Zero active workforce records found.";
        } else {
          errUpdate.last_evening_status = "ERROR";
          errUpdate.last_evening_message = empErr ? `Employee query error: ${empErr.message}` : "Zero active workforce records found.";
        }
        await supabase.from("attendance_report_schedules").update(errUpdate).eq("organization_id", orgId);
      }
      return new Response(
        JSON.stringify({
          success: false,
          error: empErr ? `Employee query error: ${empErr.message}` : "Zero workforce records found for organization. Dispatch aborted to prevent empty report delivery.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Resolve Authoritative Recipients from mis_report_recipients Table
    const reportTypeKey = isWeekly ? "WEEKLY" : isMonthly ? "MONTHLY" : isMorning ? "MORNING_CHECKIN" : "EVENING_FINAL";

    const { data: dbRecipients, error: dbRecipientsErr } = await supabase
      .from("mis_report_recipients")
      .select("*")
      .eq("organization_id", orgId)
      .eq("is_active", true)
      .eq("is_verified", true)
      .lte("verified_at", nowUtc.toISOString());

    if (dbRecipientsErr) {
      console.warn("[EdgeFunction] Warning reading mis_report_recipients:", dbRecipientsErr.message);
    }

    const authorizedRecipients = dbRecipients || [];

    // Filter recipients matching slot/reportType and scope (OVERALL vs DEPARTMENT)
    const slotMatchingRecipients = authorizedRecipients.filter((r) => {
      const recScope = String(r.workforce_scope || "ORGANIZATION").toUpperCase();
      if (isDepartmentScoped) {
        if (recScope !== "DEPARTMENT") return false;
        const recDepts = Array.isArray(r.permitted_departments)
          ? r.permitted_departments.map((d: unknown) => String(d || "").trim().toLowerCase())
          : [];
        if (requestedDeptSet.size > 0 && !recDepts.some((d: string) => requestedDeptSet.has(d))) {
          return false;
        }
      } else {
        if (recScope === "DEPARTMENT") return false;
      }

      if (body.mode === "AUTOMATED_SCHEDULE") {
        const matchesSlot = isMorning ? r.scheduled_morning !== false : r.scheduled_evening !== false;
        const matchesReport = Array.isArray(r.permitted_report_types)
          ? r.permitted_report_types.includes(reportTypeKey)
          : true;
        return matchesSlot && matchesReport;
      }
      return true;
    });

    // 4a. Resolve Email Recipients
    let targetRecipients: string[] = [];
    if (body.recipients && Array.isArray(body.recipients) && body.recipients.length > 0) {
      targetRecipients = body.recipients;
    } else if (body.mode === "BOT_SELF_SERVICE") {
      const reqPhoneClean = String(body.requesterPhone || "").replace(/\D/g, "");
      const reqRec = authorizedRecipients.find((r) => {
        const p = String(r.phone || "").replace(/\D/g, "");
        if (p.length < 10 || reqPhoneClean.length < 10) return false;
        return p === reqPhoneClean || p.endsWith(reqPhoneClean.slice(-10)) || reqPhoneClean.endsWith(p.slice(-10));
      });
      if (reqRec && reqRec.email && (Array.isArray(reqRec.delivery_channels) ? reqRec.delivery_channels.includes("EMAIL") : true)) {
        targetRecipients = [reqRec.email];
      } else {
        targetRecipients = [];
      }
    } else if (slotMatchingRecipients.length > 0 || (scheduleRow && Array.isArray(scheduleRow.recipients) && scheduleRow.recipients.length > 0)) {
      const misEmails = slotMatchingRecipients
        .filter((r) => Array.isArray(r.delivery_channels) ? r.delivery_channels.includes("EMAIL") : true)
        .map((r) => r.email)
        .filter(Boolean);
      const schedEmails = (!isDepartmentScoped && scheduleRow && Array.isArray(scheduleRow.recipients)) ? scheduleRow.recipients : [];
      targetRecipients = [...misEmails, ...schedEmails];
    } else {
      const detected = empList
        .filter((e) => {
          const em = (e.work_email || e.personal_email || "").toLowerCase();
          return (
            /^(hr|people|talent|admin)@/i.test(em) ||
            /hr|human\s*resources|people/i.test(e.first_name || "") ||
            /hr|human\s*resources|people/i.test(e.last_name || "")
          );
        })
        .map((e) => e.work_email || e.personal_email)
        .filter(Boolean);

      if (detected.length > 0) targetRecipients = detected;
    }

    let validRecipients = Array.from(
      new Set(
        targetRecipients
          .map((e) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
          .filter((e) => e.length > 3 && e.includes("@") && !e.includes("example.com"))
      )
    );

    // CRITICAL SAFETY GUARD: Never send test / developer emails to MD (info@joycorporatesolutions.com)
    if (body.mode === "MANUAL_TEST" || body.mode === "BOT_SELF_SERVICE" || body.mode === "MANUAL_DISPATCH") {
      validRecipients = validRecipients.filter((e) => e !== "info@joycorporatesolutions.com");
    }

    const cc = body.cc || scheduleRow?.cc || "";

    // 5. Query Departments for Department Names
    const { data: deptData } = await supabase
      .from("departments")
      .select("id, name, code")
      .eq("organization_id", orgId);

    const deptMap = new Map<string, string>();
    (deptData || []).forEach((d) => {
      if (d.id) deptMap.set(d.id, d.name);
    });

    // 6. Query Designations for Designation Titles
    const { data: desigData } = await supabase
      .from("designations")
      .select("id, title, code")
      .eq("organization_id", orgId);

    const desigMap = new Map<string, string>();
    (desigData || []).forEach((d) => {
      if (d.id) desigMap.set(d.id, d.title);
    });

    // 7. Query Shifts for Shift Details
    const { data: shiftData } = await supabase
      .from("shifts")
      .select("id, code, name, start_time, end_time, grace_entry_minutes, grace_exit_minutes, min_half_day_hours, min_full_day_hours")
      .eq("organization_id", orgId);

    const shiftMap = new Map<string, any>();
    (shiftData || []).forEach((s) => {
      if (s.id) {
        shiftMap.set(s.id, {
          id: s.id,
          shift_code: s.code,
          shift_name: s.name,
          start_time: s.start_time ? s.start_time.slice(0, 5) : "09:00",
          end_time: s.end_time ? s.end_time.slice(0, 5) : "18:00",
          grace_entry_minutes: s.grace_entry_minutes ?? 15,
          grace_exit_minutes: s.grace_exit_minutes ?? 15,
          min_half_day_hours: s.min_half_day_hours ?? 4,
          min_full_day_hours: s.min_full_day_hours ?? 8,
        });
      }
    });

    // 7b. Query Active Employee Shift Assignments (authoritative roster for todayStr)
    const { data: assignData } = await supabase
      .from("employee_shift_assignments")
      .select("employee_id, shift_id, valid_from, valid_to, effective_from, effective_to, created_at")
      .eq("organization_id", orgId)
      .order("created_at", { ascending: true });

    const assignedShiftMap = new Map<string, string>();
    (assignData || []).forEach((a: any) => {
      if (!a?.employee_id || !a?.shift_id || !shiftMap.has(a.shift_id)) return;
      const fromDt = String(a.valid_from || a.effective_from || "").slice(0, 10);
      const toDt = String(a.valid_to || a.effective_to || "").slice(0, 10);
      if (fromDt && fromDt > todayStr) return;
      if (toDt && toDt < todayStr) return;
      assignedShiftMap.set(a.employee_id, a.shift_id);
    });

    // 8. Query Daily Attendance for Today
    const { data: dailyRecords, error: dErr } = await supabase
      .from("attendance_daily")
      .select("*")
      .eq("organization_id", orgId)
      .eq("attendance_date", todayStr);

    if (dErr) {
      console.warn("[EdgeFunction] attendance_daily query error:", dErr);
    }

    const dailyMap = new Map<string, any>();
    (dailyRecords || []).forEach((r) => {
      if (r.employee_id) dailyMap.set(r.employee_id, r);
      if (r.employee_code) dailyMap.set(r.employee_code, r);
    });

    // 9. Query Yesterday Daily Records for Day-over-Day Comparison
    const [yNum, mNum, dNum] = todayStr.split("-").map(Number);
    const dateObj = new Date(Date.UTC(yNum, mNum - 1, dNum));
    dateObj.setUTCDate(dateObj.getUTCDate() - 1);
    const yesterdayStr = dateObj.toISOString().split("T")[0];

    const { data: yesterdayDailyRecords } = await supabase
      .from("attendance_daily")
      .select("*")
      .eq("organization_id", orgId)
      .eq("attendance_date", yesterdayStr);

    // 10. Query Biometric Punch Logs for Today
    const { data: punchesData, error: pErr } = await supabase
      .from("attendance_punches")
      .select("id, employee_id, punch_time, punch_type, punch_source, verification_mode, attendance_date")
      .eq("organization_id", orgId)
      .or(`attendance_date.eq.${todayStr},and(attendance_date.is.null,punch_time.gte.${todayStr}T00:00:00+05:30,punch_time.lte.${todayStr}T23:59:59+05:30)`)
      .order("punch_time", { ascending: true });

    if (pErr) {
      console.warn("[EdgeFunction] attendance_punches query error:", pErr);
    }

    const punchMap = new Map<string, any[]>();
    (punchesData || []).forEach((p) => {
      if (p.employee_id) {
        const list = punchMap.get(p.employee_id) || [];
        list.push(p);
        punchMap.set(p.employee_id, list);
      }
    });

    // 11. Helper parsers
    const formatTimeHelper = (ts?: string) => {
      if (!ts) return "";
      try {
        const d = new Date(ts);
        return d.toLocaleTimeString("en-IN", {
          timeZone: "Asia/Kolkata",
          hour: "2-digit",
          minute: "2-digit",
          hour12: true,
        });
      } catch {
        return "";
      }
    };

    const classifiedPunches: ClassifiedPunchEvent[] = [];

    const normalizeSource = (src?: string | null) => {
      if (!src) return "";
      const upper = String(src).toUpperCase();
      if (upper.includes("BIO")) return "BIOMETRIC";
      if (upper.includes("GPS") || upper.includes("MOB") || upper.includes("WEB")) return "MOBILE (GPS)";
      return "BIOMETRIC";
    };

    const parseTimeToMinHelper = (val?: string | null) => {
      if (!val || typeof val !== 'string') return null;
      const str = val.trim();
      if (!str || str === '—' || str.includes('In Shift')) return null;
      if (str.includes('T') || (str.includes('-') && str.length > 10)) {
        const d = new Date(str);
        if (!isNaN(d.getTime())) {
          const istDate = new Date(d.getTime() + (5 * 60 + 30) * 60 * 1000);
          return istDate.getUTCHours() * 60 + istDate.getUTCMinutes();
        }
      }
      const ampmMatch = str.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)/i);
      if (ampmMatch) {
        let h = parseInt(ampmMatch[1], 10);
        const m = parseInt(ampmMatch[2], 10);
        if (ampmMatch[3].toUpperCase() === 'PM' && h < 12) h += 12;
        if (ampmMatch[3].toUpperCase() === 'AM' && h === 12) h = 0;
        return h * 60 + m;
      }
      const parts = str.split(':');
      if (parts.length >= 2) {
        const h = parseInt(parts[0], 10);
        const m = parseInt(parts[1], 10);
        if (!isNaN(h) && !isNaN(m) && h >= 0 && h <= 23 && m >= 0 && m <= 59) return h * 60 + m;
      }
      return null;
    };

    // 12. Build Rich AttendanceReportRow[]
    let rows: AttendanceReportRow[] = empList.map((emp) => {
      const rec = dailyMap.get(emp.id) || dailyMap.get(emp.employee_code) || {};
      const empPunches = punchMap.get(emp.id) || punchMap.get(emp.employee_code) || [];

      const inPunch = empPunches.find((p) => p.punch_type === "IN" || p.punch_type === "CHECK_IN") || empPunches[0];
      const outPunch = empPunches
        .slice()
        .reverse()
        .find((p) => p.punch_type === "OUT" || p.punch_type === "CHECK_OUT");

      const deptName = (emp.department_id && deptMap.get(emp.department_id)) || "General";
      const desigTitle = (emp.designation_id && desigMap.get(emp.designation_id)) || "Staff";

      // 1. Resolve Authentic Shift Assignment from DB (daily record -> active assignment roster -> employee default)
      const shiftId = rec.shift_id || assignedShiftMap.get(emp.id) || emp.shift_id;
      const shift = (shiftId && shiftMap.get(shiftId)) || {
        shift_code: "UNASSIGNED",
        shift_name: "Adaptive / Unassigned",
        start_time: "09:00",
        end_time: "18:00",
        grace_entry_minutes: 15,
        grace_exit_minutes: 15,
      };

      const rawFirstIn = rec.first_check_in || inPunch?.punch_time || null;
      const rawLastOut = rec.last_check_out || outPunch?.punch_time || null;

      const formattedFirstIn = rawFirstIn ? formatTo12HourTime(rawFirstIn) : "";
      const formattedLastOut = rawLastOut ? formatTo12HourTime(rawLastOut) : "";

      const checkInSource = rawFirstIn ? normalizeSource(rec.check_in_source || inPunch?.punch_source) : "—";
      const checkOutSource = rawLastOut ? normalizeSource(rec.check_out_source || outPunch?.punch_source) : "—";

      // 2. Compute Accurate Late Arrival and Early Departure Deviations
      const inMins = parseTimeToMinHelper(rawFirstIn);
      const outMins = parseTimeToMinHelper(rawLastOut);
      const shiftStartMins = parseTimeToMinHelper(shift.start_time);
      const shiftEndMins = parseTimeToMinHelper(shift.end_time);

      let calcLateMins = 0;
      if (inMins !== null && shiftStartMins !== null) {
        const graceIn = shift.grace_entry_minutes ?? 15;
        if (inMins > shiftStartMins + graceIn) {
          calcLateMins = inMins - shiftStartMins;
        }
      }

      let calcEarlyMins = 0;
      if (outMins !== null && shiftEndMins !== null) {
        const graceOut = shift.grace_exit_minutes ?? 15;
        if (outMins < shiftEndMins - graceOut) {
          calcEarlyMins = shiftEndMins - outMins;
        }
      }

      let workMins = typeof rec.total_work_minutes === "number" && rec.total_work_minutes > 0
        ? rec.total_work_minutes
        : (typeof rec.net_working_minutes === "number" && rec.net_working_minutes > 0 ? rec.net_working_minutes : 0);
      const breakMins = typeof rec.break_minutes === "number" ? rec.break_minutes : (typeof rec.total_break_minutes === "number" ? rec.total_break_minutes : 0);
      const otMins = typeof rec.overtime_minutes === "number" ? rec.overtime_minutes : 0;

      // ACCURATE ELAPSED DURATION RESOLUTION:
      // If employee has punched in but has not punched out yet (currently working in shift):
      if (rawFirstIn && !rawLastOut) {
        if (inMins !== null) {
          const cutoffMins = istHour * 60 + istMin;
          const effectiveCutoff = shiftEndMins !== null && cutoffMins > shiftEndMins ? shiftEndMins : cutoffMins;
          if (effectiveCutoff >= inMins) {
            workMins = Math.max(0, effectiveCutoff - inMins - breakMins);
          } else {
            workMins = 0;
          }
        }
      } else if (workMins <= 0 && rawFirstIn && rawLastOut) {
        try {
          const tIn = new Date(rawFirstIn).getTime();
          const tOut = new Date(rawLastOut).getTime();
          if (!isNaN(tIn) && !isNaN(tOut) && tOut > tIn) {
            workMins = Math.max(0, Math.round((tOut - tIn) / 60000) - breakMins);
          }
        } catch {
          // ignore
        }
      }

      // 3. Status Resolution
      let cleanStatus = "Present";
      if (!rawFirstIn && !rawLastOut) {
        if (rec.status === "ON_LEAVE") cleanStatus = "On Leave";
        else if (rec.status === "WEEKLY_OFF") cleanStatus = "Weekly Off";
        else cleanStatus = "Absent";
      } else if (rawFirstIn && !rawLastOut) {
        cleanStatus = calcLateMins > 0 ? "Late (Working)" : "Present";
      } else if (rec.status === "HALF_DAY") {
        cleanStatus = "Half Day";
      } else if (rec.status === "ABSENT") {
        cleanStatus = "Absent";
      } else if (rec.status === "ON_LEAVE") {
        cleanStatus = "On Leave";
      } else if (rec.status === "WEEKLY_OFF") {
        cleanStatus = "Weekly Off";
      } else {
        cleanStatus = "Present";
      }

      const record: any = {
        ...rec,
        employee_id: emp.id,
        employee_code: emp.employee_code,
        employee_name: emp.display_name || `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
        raw_first_check_in: rawFirstIn,
        raw_last_check_out: rawLastOut,
        first_check_in: formattedFirstIn,
        last_check_out: formattedLastOut,
        check_in_source: checkInSource,
        check_out_source: checkOutSource,
        total_work_minutes: workMins,
        net_working_minutes: workMins,
        break_minutes: breakMins,
        total_break_minutes: breakMins,
        late_entry_minutes: calcLateMins,
        late_minutes: calcLateMins,
        early_exit_minutes: calcEarlyMins,
        early_checkout_minutes: calcEarlyMins,
        overtime_minutes: otMins,
        status: cleanStatus,
      };

      // 4. Collect classified punches with verification
      empPunches.forEach((p, pIdx) => {
        const isOut = p.punch_type === "OUT" || p.punch_type === "CHECK_OUT" || (pIdx === empPunches.length - 1 && empPunches.length > 1);
        const pSourceUpper = String(p.punch_source || "").toUpperCase();
        const isBio = pSourceUpper.includes("BIO") || p.verification_mode === "FACE" || p.verification_mode === "FINGER";
        const isWeb = pSourceUpper.includes("WEB");
        const isMobile = pSourceUpper.includes("MOB") || (!isBio && !isWeb);

        let deviceLabel = "Biometric Terminal HQ";
        let verifLabel = "FACIAL / FINGER";
        let reasonLabel = "Verified Biometric Terminal Event";

        if (isWeb) {
          deviceLabel = "Joy Web Portal";
          verifLabel = "BROWSER GEOLOCATION";
          reasonLabel = "Verified Web Browser Geo-Punch";
        } else if (isMobile) {
          deviceLabel = "Joy PeopleHR Mobile App";
          verifLabel = "MOBILE GPS GEOFENCE";
          reasonLabel = "Verified Mobile Native Geo-Punch";
        }

        classifiedPunches.push({
          employee_id: emp.id,
          employee_code: emp.employee_code,
          employee_name: record.employee_name,
          punch_time: p.punch_time,
          timestamp: p.punch_time,
          event_time_str: formatTimeHelper(p.punch_time),
          classification: isOut ? "CHECK_OUT" : "CHECK_IN",
          punch_direction: isOut ? "OUT" : "IN",
          device_name: deviceLabel,
          verification_method: verifLabel,
          classification_reason: reasonLabel,
        });
      });

      return {
        emp: {
          ...emp,
          department_name: deptName,
          department: deptName,
          designation_title: desigTitle,
          designation: desigTitle,
        },
        record,
        shift,
        roster: {
          shift_code: shift.shift_code,
          shift_name: shift.shift_name,
        },
      };
    });

    // 12b. Apply Shift-Wise & Multi-Department Filtering
    if (isShiftDispatch) {
      const targetShiftUpper = shiftCode.toUpperCase();
      rows = rows.filter((r) => {
        const sc = String(r.shift?.shift_code || r.roster?.shift_code || "").toUpperCase();
        return sc === targetShiftUpper;
      });
    }
    if (requestedDeptSet.size > 0) {
      rows = rows.filter((r) => {
        const deptName = String(r.emp?.department_name || "").trim().toLowerCase();
        const deptId = String(r.emp?.department_id || "").trim().toLowerCase();
        return requestedDeptSet.has(deptName) || (deptId && requestedDeptSet.has(deptId));
      });
    }
    if (isShiftDispatch || requestedDeptSet.size > 0) {
      totalHeadcount = rows.length;
      if (totalHeadcount === 0) {
        return new Response(
          JSON.stringify({
            success: true,
            skipped: true,
            message: `No active employees matched ${isShiftDispatch ? `shift ${shiftCode}` : "criteria"}${deptScopeLabel ? ` / ${deptScopeLabel}` : ""} for ${todayStr}.`,
          }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 13. Compute Turnout Statistics
    const presentCount = rows.filter(
      (r) => r.record?.status === "Present" || r.record?.status === "Half Day" || r.record?.status === "Late (Working)" || r.record?.status === "Checked Out" || (r.record?.status as string) === "Working" || !!r.record?.first_check_in
    ).length;
    const lateCount = rows.filter(
      (r) => (r.record?.late_minutes || 0) > 0 || r.record?.status === "Late" || r.record?.status === "Late (Working)"
    ).length;
    const absentCount = rows.filter(
      (r) => (r.record?.status === "Absent" || r.record?.status === "Not Checked In" || !r.record?.status) && !r.record?.first_check_in
    ).length;
    const leaveOrWoCount = rows.filter((r) => {
      const st = String(r.record?.status || "").trim().toUpperCase();
      return st === "ON_LEAVE" || st === "LEAVE" || st === "ON LEAVE" || st === "WEEKLY_OFF" || st === "WEEK_OFF" || st === "WO" || st === "HOLIDAY" || st === "COMP_OFF" || st === "COMP-OFF";
    }).length;
    const turnoutPct = totalHeadcount > 0 ? Math.round((presentCount / totalHeadcount) * 100) : 0;

    // 14. Weekly Data Aggregation (When slot is WEEKLY)
    let weeklyTrend: any[] | undefined = undefined;
    let weeklyRepeatedLate: any[] | undefined = undefined;
    let weeklyRepeatedAbsent: any[] | undefined = undefined;
    let weeklyAvgTurnout = turnoutPct;
    let weeklyAvgAbsenteeism = Math.max(0, 100 - turnoutPct);
    let weeklyTotalOtHours = 0;
    let weekStartStr = todayStr;

    if (isWeekly) {
      const weeklyDates: string[] = [];
      const [curY, curM, curD] = todayStr.split("-").map(Number);
      for (let i = 6; i >= 0; i--) {
        const d = new Date(Date.UTC(curY, curM - 1, curD));
        d.setUTCDate(d.getUTCDate() - i);
        weeklyDates.push(d.toISOString().split("T")[0]);
      }
      weekStartStr = weeklyDates[0];

      const weekDailyRecords: any[] = [];
      let wFrom = 0;
      while (true) {
        const { data: wPage } = await supabase
          .from("attendance_daily")
          .select("employee_id, shift_id, attendance_date, status, late_entry_minutes, total_work_minutes, net_payable_minutes, overtime_minutes, first_check_in, last_check_out")
          .eq("organization_id", orgId)
          .gte("attendance_date", weekStartStr)
          .lte("attendance_date", todayStr)
          .range(wFrom, wFrom + 999);
        if (!wPage || wPage.length === 0) break;
        weekDailyRecords.push(...wPage);
        if (wPage.length < 1000) break;
        wFrom += 1000;
      }
      (globalThis as any).__lastWeekDailyRecords = weekDailyRecords;

      const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
      weeklyTrend = weeklyDates.map((wDate) => {
        const dayDate = new Date(`${wDate}T00:00:00Z`);
        const dayName = dayNames[dayDate.getUTCDay()];
        const dayRecs = (weekDailyRecords || []).filter((r) => r.attendance_date === wDate);

        let pCount = 0;
        let lCount = 0;
        let aCount = 0;
        let dayOt = 0;

        if (wDate === todayStr) {
          pCount = presentCount;
          lCount = lateCount;
          aCount = absentCount;
          dayOt = rows.reduce((acc, r) => acc + (r.record?.overtime_minutes || 0), 0) / 60;
        } else {
          pCount = dayRecs.filter((r) => r.status === "PRESENT" || r.status === "Present" || r.status === "HALF_DAY" || !!r.first_check_in).length;
          lCount = dayRecs.filter((r) => (r.late_minutes || 0) > 0 || r.status === "LATE").length;
          aCount = Math.max(0, totalHeadcount - pCount);
          dayOt = dayRecs.reduce((acc, r) => acc + (r.overtime_minutes || 0), 0) / 60;
        }

        const tPct = totalHeadcount > 0 ? Math.round((pCount / totalHeadcount) * 100) : 0;
        return {
          date: wDate,
          dayName,
          total: totalHeadcount,
          present: pCount,
          absent: aCount,
          late: lCount,
          turnoutPct: tPct,
          otHours: Math.round(dayOt * 10) / 10,
        };
      });

      const lateCountByEmp = new Map<string, { emp: any; count: number; totalLateMins: number }>();
      const absentCountByEmp = new Map<string, { emp: any; count: number }>();

      (weekDailyRecords || []).forEach((r) => {
        const emp = empList.find((e) => e.id === r.employee_id || e.employee_code === r.employee_code);
        if (!emp) return;
        if ((r.late_minutes || 0) > 0) {
          const cur = lateCountByEmp.get(emp.id) || { emp, count: 0, totalLateMins: 0 };
          cur.count++;
          cur.totalLateMins += (r.late_minutes || 0);
          lateCountByEmp.set(emp.id, cur);
        }
        if (r.status === "ABSENT" || (!r.first_check_in && r.status !== "WEEKLY_OFF" && r.status !== "ON_LEAVE")) {
          const cur = absentCountByEmp.get(emp.id) || { emp, count: 0 };
          cur.count++;
          absentCountByEmp.set(emp.id, cur);
        }
      });

      // Factor in today's late / absent status
      rows.forEach((r) => {
        const emp = r.emp;
        if ((r.record?.late_minutes || 0) > 0) {
          const cur = lateCountByEmp.get(emp.id) || { emp, count: 0, totalLateMins: 0 };
          cur.count++;
          cur.totalLateMins += (r.record?.late_minutes || 0);
          lateCountByEmp.set(emp.id, cur);
        }
        if (r.record?.status === "Absent") {
          const cur = absentCountByEmp.get(emp.id) || { emp, count: 0 };
          cur.count++;
          absentCountByEmp.set(emp.id, cur);
        }
      });

      weeklyRepeatedLate = Array.from(lateCountByEmp.values())
        .filter((item) => item.count >= 2)
        .map((item) => ({
          name: item.emp.display_name || `${item.emp.first_name || ""} ${item.emp.last_name || ""}`.trim(),
          employeeCode: item.emp.employee_code,
          department: deptMap.get(item.emp.department_id) || "General",
          lateDays: item.count,
          totalLateMinutes: item.totalLateMins,
        }));

      weeklyRepeatedAbsent = Array.from(absentCountByEmp.values())
        .filter((item) => item.count >= 2)
        .map((item) => ({
          name: item.emp.display_name || `${item.emp.first_name || ""} ${item.emp.last_name || ""}`.trim(),
          employeeCode: item.emp.employee_code,
          department: deptMap.get(item.emp.department_id) || "General",
          absentDays: item.count,
        }));

      weeklyAvgTurnout = Math.round(weeklyTrend.reduce((acc, t) => acc + t.turnoutPct, 0) / (weeklyTrend.length || 1));
      weeklyAvgAbsenteeism = Math.max(0, 100 - weeklyAvgTurnout);
      weeklyTotalOtHours = Math.round(weeklyTrend.reduce((acc, t) => acc + t.otHours, 0) * 10) / 10;

      // Realtime employee-wise weekly metrics aggregation (ZERO mocks)
      const empWeeklyMap = new Map<string, {
        presentDays: number;
        lateDays: number;
        workMins: number;
        otMins: number;
        dayWiseOt: number[];
      }>();

      (weekDailyRecords || []).forEach((r) => {
        const empId = r.employee_id || r.employee_code;
        if (!empId) return;
        const cur = empWeeklyMap.get(empId) || {
          presentDays: 0,
          lateDays: 0,
          workMins: 0,
          otMins: 0,
          dayWiseOt: [0, 0, 0, 0, 0, 0, 0],
        };
        const isPres = r.status === "PRESENT" || r.status === "Present" || !!r.first_check_in;
        if (isPres) cur.presentDays++;
        if ((r.late_minutes || 0) > 0) cur.lateDays++;
        cur.workMins += (r.total_work_minutes || r.net_working_minutes || 0);
        cur.otMins += (r.overtime_minutes || 0);

        const dIdx = weeklyDates.indexOf(r.attendance_date);
        if (dIdx >= 0 && dIdx < 7) {
          cur.dayWiseOt[dIdx] = Math.round(((r.overtime_minutes || 0) / 60) * 10) / 10;
        }
        empWeeklyMap.set(empId, cur);
      });

      var weeklyEmployeeLedger = empList.map((emp) => {
        const s = empWeeklyMap.get(emp.id) || empWeeklyMap.get(emp.employee_code) || {
          presentDays: 0,
          lateDays: 0,
          workMins: 0,
          otMins: 0,
          dayWiseOt: [0, 0, 0, 0, 0, 0, 0],
        };
        const attPct = Math.round((s.presentDays / 7) * 100);
        return {
          employeeId: emp.id,
          employeeCode: emp.employee_code,
          employeeName: emp.display_name || `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
          department: deptMap.get(emp.department_id) || "General",
          designation: desigMap.get(emp.designation_id) || "Staff",
          shift: "General Corporate Shift",
          scheduledDays: 7,
          presentDays: s.presentDays,
          halfDays: 0,
          absentDays: Math.max(0, 7 - s.presentDays),
          lateDays: s.lateDays,
          totalWorkMinutes: s.workMins,
          totalOtMinutes: s.otMins,
          attendancePct: attPct,
          dayWiseOt: s.dayWiseOt,
        };
      });
    }

    // 15. Monthly Data Aggregation (When slot is MONTHLY)
    let monthlyHeadcount: any = undefined;
    let monthlyMetrics: any = undefined;
    let overtimeGovernance: any = undefined;
    let monthStartStr = todayStr;
    let monthAttendancePct = turnoutPct;
    let monthAbsenteeismPct = Math.max(0, 100 - turnoutPct);
    let totalMonthOtHours = 0;
    let scheduledDays = totalHeadcount;

    let payrollCycleConfig: any = undefined;

    const isElectraEv = orgId === "c5ab6b03-adde-47cc-a033-064f4c39b21e";

    function computeElectra21to20Cycle(refDateStr: string) {
      const [yy, mm, dd] = refDateStr.split("-").map(Number);
      const monthsShort = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
      let sY = yy, sM = mm;
      let eY = yy, eM = mm;
      if (dd >= 21) {
        // 21st of current month to 20th of next month
        eM = mm + 1;
        if (eM > 12) { eM = 1; eY += 1; }
      } else {
        // 21st of previous month to 20th of current month
        sM = mm - 1;
        if (sM < 1) { sM = 12; sY -= 1; }
      }
      const pad = (n: number) => String(n).padStart(2, "0");
      const startDate = `${sY}-${pad(sM)}-21`;
      const endDate = `${eY}-${pad(eM)}-20`;
      const label = `21 ${monthsShort[sM - 1]}${sY !== eY ? ` ${sY}` : ""} – 20 ${monthsShort[eM - 1]} ${eY}`;
      return { startDate, endDate, label };
    }

    const electraCycle = isElectraEv ? computeElectra21to20Cycle(todayStr) : null;

    if (isMonthly) {
      // 1. Fetch Company's Configured Payroll Billing Cycle from payroll_periods (Electra EV uses 21st–20th)
      const { data: activePayrollPeriod } = await supabase
        .from("payroll_periods")
        .select("*")
        .eq("organization_id", orgId)
        .order("start_date", { ascending: false })
        .limit(1)
        .maybeSingle();

      const payrollStart = isElectraEv && electraCycle
        ? electraCycle.startDate
        : (activePayrollPeriod?.start_date || `${todayStr.slice(0, 7)}-01`);
      const payrollEnd = isElectraEv && electraCycle
        ? electraCycle.endDate
        : (activePayrollPeriod?.end_date || todayStr);
      monthStartStr = payrollStart;

      payrollCycleConfig = {
        periodName: isElectraEv && electraCycle ? electraCycle.label : (activePayrollPeriod?.period_name || `October 2026`),
        startDate: payrollStart,
        endDate: payrollEnd,
        payDate: isElectraEv && electraCycle ? electraCycle.endDate : (activePayrollPeriod?.pay_date || payrollEnd),
      };

      const monthDailyRecords: any[] = [];
      let mFrom = 0;
      while (true) {
        const { data: mPage } = await supabase
          .from("attendance_daily")
          .select("employee_id, shift_id, attendance_date, status, late_entry_minutes, total_work_minutes, net_payable_minutes, overtime_minutes, first_check_in, last_check_out")
          .eq("organization_id", orgId)
          .gte("attendance_date", payrollStart)
          .lte("attendance_date", todayStr)
          .range(mFrom, mFrom + 999);
        if (!mPage || mPage.length === 0) break;
        monthDailyRecords.push(...mPage);
        if (mPage.length < 1000) break;
        mFrom += 1000;
      }
      (globalThis as any).__lastMonthDailyRecords = monthDailyRecords;

      const monthRecs = monthDailyRecords || [];
      const distinctWorkDays = Array.from(new Set(monthRecs.map((r) => r.attendance_date))).length || Number(todayStr.split("-")[2]);
      scheduledDays = totalHeadcount * distinctWorkDays;

      // Group actual employee records from Supabase DB (ZERO mocks)
      const empMonthlyMap = new Map<string, {
        presentDays: number;
        halfDays: number;
        absentDays: number;
        lateDays: number;
        workMins: number;
        otMins: number;
      }>();

      monthRecs.forEach((r) => {
        const empId = r.employee_id || r.employee_code;
        if (!empId) return;
        const cur = empMonthlyMap.get(empId) || {
          presentDays: 0,
          halfDays: 0,
          absentDays: 0,
          lateDays: 0,
          workMins: 0,
          otMins: 0,
        };
        const isPres = r.status === "PRESENT" || r.status === "Present" || !!r.first_check_in;
        if (r.status === "HALF_DAY") cur.halfDays++;
        if (isPres) cur.presentDays++;
        else if (r.status === "ABSENT") cur.absentDays++;
        if ((r.late_minutes || 0) > 0) cur.lateDays++;
        cur.workMins += (r.total_work_minutes || r.net_working_minutes || 0);
        cur.otMins += (r.overtime_minutes || 0);
        empMonthlyMap.set(empId, cur);
      });

      var monthlyEmployeeLedger = empList.map((emp) => {
        const s = empMonthlyMap.get(emp.id) || empMonthlyMap.get(emp.employee_code) || {
          presentDays: 0,
          halfDays: 0,
          absentDays: 0,
          lateDays: 0,
          workMins: 0,
          otMins: 0,
        };
        const attPct = distinctWorkDays > 0 ? Math.round((s.presentDays / distinctWorkDays) * 100) : 0;
        return {
          employeeId: emp.id,
          employeeCode: emp.employee_code,
          employeeName: emp.display_name || `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
          department: deptMap.get(emp.department_id) || "General",
          designation: desigMap.get(emp.designation_id) || "Staff",
          shift: "General Corporate Shift",
          scheduledDays: distinctWorkDays,
          presentDays: s.presentDays,
          halfDays: s.halfDays,
          absentDays: Math.max(0, distinctWorkDays - s.presentDays),
          lateDays: s.lateDays,
          totalWorkMinutes: s.workMins,
          totalOtMinutes: s.otMins,
          attendancePct: attPct,
        };
      });

      const presentDays = monthRecs.filter((r) => r.status === "PRESENT" || r.status === "Present" || r.status === "HALF_DAY" || !!r.first_check_in).length;
      const absentDays = Math.max(0, scheduledDays - presentDays);
      const totalLateArrivals = monthRecs.filter((r) => (r.late_minutes || 0) > 0).length;
      monthAttendancePct = scheduledDays > 0 ? Math.round((presentDays / scheduledDays) * 100) : 0;
      monthAbsenteeismPct = Math.max(0, 100 - monthAttendancePct);

      const joinersCount = empList.filter((e) => e.doj && e.doj >= monthStartStr).length;
      const exitsCount = 0;
      const openingCount = totalHeadcount - joinersCount;

      monthlyHeadcount = {
        opening: openingCount,
        closing: totalHeadcount,
        joiners: joinersCount,
        exits: exitsCount,
        net: totalHeadcount - openingCount,
      };

      monthlyMetrics = {
        attendancePct: monthAttendancePct,
        absenteeismPct: monthAbsenteeismPct,
        scheduledDays,
        presentDays,
        absentDays,
        totalLateArrivals,
      };

      const totalMonthOtMins = monthRecs.reduce((acc, r) => acc + (r.overtime_minutes || 0), 0);
      totalMonthOtHours = Math.round((totalMonthOtMins / 60) * 10) / 10;
      overtimeGovernance = {
        recordedOtHours: totalMonthOtHours,
        approvedOtHours: totalMonthOtHours,
        periodAllocationHours: 20,
        utilizationPct: Math.round((totalMonthOtHours / 20) * 100),
        remainingHours: Math.max(0, 20 - totalMonthOtHours),
        exceededCount: 0,
        approachingCount: 0,
      };
    }

    // 15b. Electra EV Dedicated 5-Sheet / Matrix / Billing-Cycle Data Assembly
    let electraData: any = undefined;
    if (isElectraEv && electraCycle) {
      // Left/Terminated staff per department
      const leftCountByDept: Record<string, number> = {};
      const { data: leftEmps } = await supabase
        .from("employees")
        .select("id, department_id, status")
        .eq("organization_id", orgId)
        .neq("status", "ACTIVE");
      for (const le of (leftEmps || [])) {
        const dName = deptMap.get(le.department_id) || "Unassigned";
        leftCountByDept[dName] = (leftCountByDept[dName] || 0) + 1;
      }

      const periodStart = isWeekly ? weekStartStr : isMonthly ? electraCycle.startDate : todayStr;
      const periodEnd = todayStr;
      const matrixDates: string[] = [];
      {
        const [sy, sm, sd] = periodStart.split("-").map(Number);
        const [ey, em, ed] = periodEnd.split("-").map(Number);
        const curD = new Date(Date.UTC(sy, sm - 1, sd));
        const endD = new Date(Date.UTC(ey, em - 1, ed));
        while (curD <= endD && matrixDates.length <= 35) {
          matrixDates.push(curD.toISOString().split("T")[0]);
          curD.setUTCDate(curD.getUTCDate() + 1);
        }
      }

      const sourceRecords: any[] = isWeekly
        ? ((globalThis as any).__lastWeekDailyRecords || [])
        : isMonthly
          ? ((globalThis as any).__lastMonthDailyRecords || [])
          : rows.map((r) => r.record).filter(Boolean);

      // Punch counts per date (paginated for Weekly, derived from check-in/out for Monthly to stay within Edge CPU/RAM)
      const punchCountByDate: Record<string, number> = {};
      if (isWeekly) {
        let pFrom = 0;
        while (true) {
          const { data: pPage } = await supabase
            .from("attendance_punches")
            .select("punch_time")
            .eq("organization_id", orgId)
            .gte("punch_time", `${periodStart}T00:00:00+05:30`)
            .lte("punch_time", `${periodEnd}T23:59:59+05:30`)
            .range(pFrom, pFrom + 999);
          if (!pPage || pPage.length === 0) break;
          for (const p of pPage) {
            if (!p.punch_time) continue;
            const istMs = new Date(p.punch_time).getTime() + 5.5 * 3600 * 1000;
            const dStr = new Date(istMs).toISOString().split("T")[0];
            punchCountByDate[dStr] = (punchCountByDate[dStr] || 0) + 1;
          }
          if (pPage.length < 1000) break;
          pFrom += 1000;
        }
      } else if (isMonthly) {
        for (const r of sourceRecords) {
          const dStr = r.attendance_date || todayStr;
          const cnt = (r.first_check_in ? 1 : 0) + (r.last_check_out ? 1 : 0);
          if (cnt > 0) punchCountByDate[dStr] = (punchCountByDate[dStr] || 0) + cnt;
        }
      } else {
        punchCountByDate[todayStr] = (classifiedPunches || []).length;
      }

      const empByIdOrCode = new Map<string, any>();
      for (const e of empList) {
        if (e.id) empByIdOrCode.set(e.id, e);
        if (e.employee_code) empByIdOrCode.set(e.employee_code, e);
      }

      const matrixByEmp: Record<string, Record<string, "P" | "L" | "HD" | "A" | "-">> = {};
      const recByDateMap = new Map<string, any[]>();
      const periodDailyLogs: any[] = [];
      const dayNamesShort = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

      const toCode = (rec: any): "P" | "L" | "HD" | "A" | "-" => {
        if (!rec) return "-";
        const raw = String(rec.status || "").toUpperCase();
        const lateMins = Number(rec.late_minutes || rec.late_entry_minutes || 0);
        if (raw === "HALF_DAY" || raw === "HALF DAY") return "HD";
        if (raw === "LATE" || (lateMins > 0 && (raw === "PRESENT" || !!rec.first_check_in))) return "L";
        if (raw === "PRESENT" || raw === "CHECKED OUT" || raw === "WORKING" || !!rec.first_check_in) return "P";
        if (raw === "ABSENT") return "A";
        return "-";
      };

      for (const r of sourceRecords) {
        const dStr = r.attendance_date || todayStr;
        if (!recByDateMap.has(dStr)) recByDateMap.set(dStr, []);
        recByDateMap.get(dStr)!.push(r);

        const emp = empByIdOrCode.get(r.employee_id) || empByIdOrCode.get(r.employee_code);
        if (!emp) continue;
        if (!matrixByEmp[emp.id]) matrixByEmp[emp.id] = {};
        matrixByEmp[emp.id][dStr] = toCode(r);

        if (isWeekly) {
          const dt = new Date(`${dStr}T00:00:00Z`);
          const workedM = Number(r.total_work_minutes || r.net_working_minutes || 0);
          const otM = Number(r.overtime_minutes || 0);
          periodDailyLogs.push({
            date: dStr,
            dayName: dayNamesShort[dt.getUTCDay()],
            empId: emp.id,
            empCode: emp.employee_code || "-",
            empName: emp.display_name || `${emp.first_name || ""} ${emp.last_name || ""}`.trim(),
            department: deptMap.get(emp.department_id) || "Unassigned",
            shift: r.shift_code || r.shift_name || "GEN-01",
            status: toCode(r),
            inTime: r.first_check_in ? formatTo12HourTime(r.first_check_in) : "-",
            outTime: r.last_check_out ? formatTo12HourTime(r.last_check_out) : "-",
            workedHrs: (workedM > 0 ? workedM / 60 : 0).toFixed(2),
            otHrs: (otM > 0 ? otM / 60 : 0).toFixed(2),
          });
        }
      }

      // Ensure today's rows are reflected in matrixByEmp
      for (const r of rows) {
        if (!r.emp?.id) continue;
        if (!matrixByEmp[r.emp.id]) matrixByEmp[r.emp.id] = {};
        if (!matrixByEmp[r.emp.id][todayStr] || matrixByEmp[r.emp.id][todayStr] === "-") {
          matrixByEmp[r.emp.id][todayStr] = toCode(r.record);
        }
      }

      const dateDaySummary = matrixDates.map((dStr) => {
        const dt = new Date(`${dStr}T00:00:00Z`);
        const dayName = dayNamesShort[dt.getUTCDay()];
        const isSunday = dt.getUTCDay() === 0;
        const recs = recByDateMap.get(dStr) || [];
        const deptPresent: Record<string, number> = {};
        let p = 0;
        let otMins = 0;

        if (dStr === todayStr && rows.length > 0 && recs.length === 0) {
          for (const r of rows) {
            const code = toCode(r.record);
            if (code === "P" || code === "L" || code === "HD") {
              p++;
              const dn = r.emp?.departments?.name || deptMap.get(r.emp?.department_id) || "Unassigned";
              deptPresent[dn] = (deptPresent[dn] || 0) + 1;
            }
            otMins += Number(r.record?.overtime_minutes || 0);
          }
        } else {
          for (const r of recs) {
            const code = toCode(r);
            if (code === "P" || code === "L" || code === "HD") {
              p++;
              const emp = empByIdOrCode.get(r.employee_id) || empByIdOrCode.get(r.employee_code);
              const dn = emp ? (deptMap.get(emp.department_id) || "Unassigned") : "Unassigned";
              deptPresent[dn] = (deptPresent[dn] || 0) + 1;
            }
            otMins += Number(r.overtime_minutes || 0);
          }
        }

        const absent = isSunday && p === 0 ? 0 : Math.max(0, totalHeadcount - p);
        return {
          date: dStr,
          dayName,
          isSunday,
          present: p,
          absent,
          punches: punchCountByDate[dStr] || 0,
          otHours: Math.round((otMins / 60) * 10) / 10,
          deptPresent,
        };
      });

      electraData = {
        billingCycleLabel: electraCycle.label,
        cycleStartDate: electraCycle.startDate,
        cycleEndDate: electraCycle.endDate,
        leftCountByDept,
        dateDaySummary,
        matrixDates,
        matrixByEmp,
        periodDailyLogs,
      };
    }

    // 16. GENERATE REAL EXECUTIVE ATTACHMENTS
    const exportOptions: AttendanceExportOptions = {
      companyName,
      reportDate: todayStr,
      reportType: isWeekly ? "WEEKLY" : isMonthly ? "MONTHLY" : isMorning ? "MORNING_CHECKIN" : "EVENING_FINAL",
      cutoffTime: istTimeFormatted,
      yesterdayRows: yesterdayDailyRecords || [],
      includePunches: true,
      weeklyTrend,
      weeklyRepeatedLate,
      weeklyRepeatedAbsent,
      weeklyAvgTurnout: isWeekly ? weeklyAvgTurnout : undefined,
      weeklyAvgAbsenteeism: isWeekly ? weeklyAvgAbsenteeism : undefined,
      weeklyTotalOtHours: isWeekly ? weeklyTotalOtHours : undefined,
      monthlyHeadcount,
      monthlyMetrics,
      overtimeGovernance,
      weeklyEmployeeLedger: isWeekly ? weeklyEmployeeLedger : undefined,
      monthlyEmployeeLedger: isMonthly ? monthlyEmployeeLedger : undefined,
      payrollCycle: isMonthly ? payrollCycleConfig : undefined,
      electraData,
      shiftCode: isShiftDispatch ? shiftCode : undefined,
      shiftName: isShiftDispatch ? (body.shift_name || shiftCode) : undefined,
      shiftPhase: isShiftDispatch ? shiftPhase : undefined,
      departmentScope: deptScopeLabel || undefined,
    };

    console.log(`[EdgeFunction] Generating real landscape PDF for ${companyName} (${slot}, electraFormat=${isElectraEv})...`);
    const pdfRes = isElectraEv
      ? await generateElectraPdfDocument(rows, classifiedPunches, exportOptions)
      : await generatePdfDocument(rows, classifiedPunches, exportOptions);

    console.log(`[EdgeFunction] Generating Excel workbook for ${companyName} (electraFormat=${isElectraEv})...`);
    const excelRes = isElectraEv
      ? await generateElectraExcelWorkbook(rows, classifiedPunches, exportOptions)
      : await generateExcelWorkbook(rows, classifiedPunches, exportOptions);

    console.log(`[EdgeFunction] Generating structured CSV for ${companyName}...`);
    const csvContent = generateCsvContent(rows, isMorning ? "MORNING_CHECKIN" : "EVENING_FINAL");
    const csvBase64 = btoa(unescape(encodeURIComponent(csvContent)));

    // Standardized Multi-Tenant SaaS Attachment Filenames
    const emailPdfFilename = `${safeComp}_Executive_${slotTag}_${todayStr}.pdf`;
    const emailExcelFilename = `${safeComp}_${slotSheetName}_${todayStr}.xlsx`;
    const emailCsvFilename = `${safeComp}_${slotSheetName}_${todayStr}.csv`;

    // 17. GENERATE HTML EMAIL BODY (Electra EV uses dedicated department-wise format)
    const emailHtml = isElectraEv
      ? buildElectraEvHtmlEmail({
          company: companyName,
          reportType: isWeekly ? "WEEKLY" : isMonthly ? "MONTHLY" : isMorning ? "MORNING_CHECKIN" : "EVENING_FINAL",
          reportDate: todayStr,
          cutoffTime: istTimeFormatted,
          rows,
          customMessage: body.customNote,
          weeklyTrend: isWeekly || isMonthly ? weeklyTrend : undefined,
          weeklyEmployeeLedger: isWeekly ? weeklyEmployeeLedger : undefined,
          monthlyEmployeeLedger: isMonthly ? monthlyEmployeeLedger : undefined,
          monthlyMetrics: isMonthly ? monthlyMetrics : undefined,
          payrollCycle: isMonthly ? payrollCycleConfig : undefined,
        })
      : buildMidnightObsidianHtmlEmail({
          company: companyName,
          reportType: isWeekly ? "WEEKLY" : isMonthly ? "MONTHLY" : isMorning ? "MORNING_CHECKIN" : "EVENING_FINAL",
          reportDate: todayStr,
          rows,
          customMessage: body.customNote,
          weeklyAvgTurnout: isWeekly ? weeklyAvgTurnout : undefined,
          weeklyAvgAbsenteeism: isWeekly ? weeklyAvgAbsenteeism : undefined,
          weeklyTotalOtHours: isWeekly ? weeklyTotalOtHours : undefined,
          weeklyRepeatedLateCount: isWeekly ? (weeklyRepeatedLate?.length || 0) : undefined,
          weeklyRepeatedAbsentCount: isWeekly ? (weeklyRepeatedAbsent?.length || 0) : undefined,
          weeklyTrend: isWeekly ? weeklyTrend : undefined,
          monthlyAttendancePct: isMonthly ? monthAttendancePct : undefined,
          monthlyScheduledDays: isMonthly ? scheduledDays : undefined,
          monthlyTotalOtHours: isMonthly ? totalMonthOtHours : undefined,
          monthlyHeadcount: isMonthly ? monthlyHeadcount : undefined,
          monthlyMetrics: isMonthly ? monthlyMetrics : undefined,
          overtimeGovernance: isMonthly ? overtimeGovernance : undefined,
          monthlyEmployeeLedger: isMonthly ? monthlyEmployeeLedger : undefined,
          payrollCycle: isMonthly ? payrollCycleConfig : undefined,
        });

    const finalSubject =
      body.subject ||
      `[Joy PeopleHR] ${slotLabel} — ${todayStr} (${companyName})`;

    // Prepare Outbound Email Attachments: Executive PDF + 7-Sheet Excel Workbook
    const attachments: Array<{ filename: string; content: string }> = [
      {
        filename: emailPdfFilename,
        content: pdfRes.base64,
      },
      {
        filename: emailExcelFilename,
        content: excelRes.base64,
      },
    ];

    if (body.attachCsv === true) {
      attachments.push({
        filename: emailCsvFilename,
        content: csvBase64,
      });
    }

    // 18. DISPATCH EMAIL via Hostinger SMTP / Resend API Fallback
    let emailDispatchResult: { success: boolean; id?: string; error?: string; provider?: string } = {
      success: false,
    };

    if (validRecipients.length > 0) {
      try {
        const hostingerResp = await fetch("https://app.joypeoplehr.com/api/email/send", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            to: validRecipients,
            cc: cc || undefined,
            subject: finalSubject,
            html: emailHtml,
            attachments,
          }),
        });

        const hostingerData = await hostingerResp.json().catch(() => null);
        if (hostingerResp.ok && hostingerData?.success) {
          emailDispatchResult = {
            success: true,
            id: hostingerData.id,
            provider: "HOSTINGER_SMTP",
          };
        } else {
          throw new Error(hostingerData?.error || `Hostinger HTTP ${hostingerResp.status}`);
        }
      } catch (smtpErr: any) {
        console.warn("[EdgeFunction] Hostinger SMTP notice, trying Resend API fallback:", smtpErr.message);

        const resendApiKey = Deno.env.get("RESEND_API_KEY") || "";
        try {
          const resendResp = await fetch("https://api.resend.com/emails", {
            method: "POST",
            headers: {
              Authorization: `Bearer ${resendApiKey}`,
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              from: "Joy PeopleHR <noreply@joypeoplehr.com>",
              to: validRecipients,
              cc: cc || undefined,
              subject: finalSubject,
              html: emailHtml,
              attachments: attachments.map((a) => ({
                filename: a.filename,
                content: a.content,
              })),
            }),
          });

          const resendData = await resendResp.json().catch(() => null);
          if (resendResp.ok && resendData?.id) {
            emailDispatchResult = {
              success: true,
              id: resendData.id,
              provider: "RESEND_API",
            };
          } else {
            throw new Error(resendData?.message || `Resend HTTP ${resendResp.status}`);
          }
        } catch (resendErr: any) {
          emailDispatchResult = {
            success: false,
            error: `SMTP Error: ${smtpErr.message} | Resend Error: ${resendErr.message}`,
          };
        }
      }
    }

    // 19. Upload PDF Document to Supabase Storage Bucket ('attendance-reports')
    let publicPdfDocUrl = `https://ysiajemrqakfngasehhi.supabase.co/storage/v1/object/public/attendance-reports/${waPdfFilename}`;
    try {
      const { error: uploadErr } = await supabase.storage
        .from("attendance-reports")
        .upload(waPdfFilename, pdfRes.buffer, {
          contentType: "application/pdf",
          upsert: true,
        });

      if (!uploadErr) {
        const { data: pubData } = supabase.storage
          .from("attendance-reports")
          .getPublicUrl(waPdfFilename);
        if (pubData?.publicUrl) {
          publicPdfDocUrl = pubData.publicUrl;
        }
      } else {
        console.warn("[EdgeFunction] Storage upload notice:", uploadErr.message);
      }
    } catch (stErr: any) {
      console.warn("[EdgeFunction] Storage upload exception:", stErr.message);
    }

    // 20. DISPATCH PDF DOCUMENT TO WHATSAPP VIA META CLOUD API
    let rawWaRecipients: string[] = [];

    if (body.whatsAppRecipients && body.whatsAppRecipients.length > 0) {
      rawWaRecipients = body.whatsAppRecipients;
    } else if (body.mode === "BOT_SELF_SERVICE" && body.requesterPhone) {
      rawWaRecipients = [body.requesterPhone];
    } else if (slotMatchingRecipients.length > 0 || (scheduleRow?.whatsapp_recipients && scheduleRow.whatsapp_recipients.length > 0)) {
      const misPhones = slotMatchingRecipients
        .filter((r) => Array.isArray(r.delivery_channels) ? r.delivery_channels.includes("WHATSAPP") : true)
        .map((r) => r.phone)
        .filter(Boolean);
      const schedPhones = (!isDepartmentScoped && scheduleRow?.whatsapp_recipients && Array.isArray(scheduleRow.whatsapp_recipients)) ? scheduleRow.whatsapp_recipients : [];
      rawWaRecipients = [...misPhones, ...schedPhones];
    } else if (!isDepartmentScoped) {
      rawWaRecipients = ["919840209900", "917825906580"];
    }

    let validWaRecipients = Array.from(
      new Set(
        rawWaRecipients
          .map((p) => String(p).replace(/[^0-9]/g, ""))
          .filter((p) => p.length >= 10)
      )
    );

    // CRITICAL SAFETY GUARD: Never send test WhatsApp to MD (919080776580)
    if (body.mode === "MANUAL_TEST" || body.mode === "BOT_SELF_SERVICE") {
      validWaRecipients = validWaRecipients.filter((p) => !p.endsWith("9080776580"));
    }

    let whatsAppUploadMediaId: string | null = null;
    let whatsAppSuccessCount = 0;
    const whatsAppResults: Array<{ phone: string; success: boolean; messageId?: string; error?: string }> = [];

    if (validWaRecipients.length > 0) {
      // Step A: Pre-upload real PDF to Meta Media API
      try {
        const formData = new FormData();
        formData.append("messaging_product", "whatsapp");
        formData.append("type", "application/pdf");
        formData.append("file", new Blob([pdfRes.buffer as any], { type: "application/pdf" }), waPdfFilename);

        const mediaUrl = `https://graph.facebook.com/${META_WA_API_VERSION}/${META_WA_PHONE_NUMBER_ID}/media`;
        const mediaResp = await fetch(mediaUrl, {
          method: "POST",
          headers: {
            Authorization: `Bearer ${META_WA_ACCESS_TOKEN}`,
          },
          body: formData,
        });

        const mediaData = await mediaResp.json();
        if (mediaResp.ok && mediaData?.id) {
          whatsAppUploadMediaId = mediaData.id;
          console.log(`[EdgeFunction] Pre-uploaded PDF to Meta Media API: ${whatsAppUploadMediaId}`);
        } else {
          console.warn("[EdgeFunction] Meta Media API notice:", mediaData);
        }
      } catch (mediaErr: any) {
        console.warn("[EdgeFunction] Meta Media upload exception:", mediaErr.message);
      }

      // Format template & direct caption dates and stats
      const dateParts = todayStr.split("-");
      const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
      const formattedDateForTemplate = `${Number(dateParts[2])} ${months[Number(dateParts[1]) - 1]} ${dateParts[0]}`;
      const totalNetMins = rows.reduce((acc, r) => acc + (r.record?.total_work_minutes || r.record?.net_working_minutes || 0), 0);
      const cumHours = `${Math.floor(totalNetMins / 60)}h ${totalNetMins % 60}m`;
      const shiftStatusStr = isMorning
        ? (totalNetMins > 0 ? cumHours : "Shift In-Progress (Active)")
        : (cumHours || "Final Audit Completed");

      // Executive WhatsApp Caption tailored for Daily, Weekly, or Monthly
      let waCaption = "";
      if (isWeekly) {
        waCaption =
          `*JOY PeopleHR — Weekly Attendance MIS Report*\n\n` +
          `Dear HR Team,\n\n` +
          `The Weekly Executive Attendance & Overtime Audit for *${weekStartStr} to ${todayStr}* is ready.\n\n` +
          `• *Organization:* ${companyName}\n` +
          `• *Report:* Weekly Executive HR Intelligence\n` +
          `• *Audit Window:* 7 Days (${weekStartStr} to ${todayStr})\n` +
          `• *Workforce:* ${totalHeadcount} Staff\n` +
          `• *7-Day Average Turnout:* ${weeklyAvgTurnout}%\n` +
          `• *Absenteeism Rate:* ${weeklyAvgAbsenteeism}%\n` +
          `• *Weekly Overtime:* ${weeklyTotalOtHours} Hours\n` +
          `• *Repeated Late Arrivals:* ${(weeklyRepeatedLate || []).length} Staff\n\n` +
          `📄 *Please open the attached PDF above* to review the 7-day trend analysis and attendance radar.\n\n` +
          `_JOY PeopleHR | Workforce Management_`;
      } else if (isMonthly) {
        waCaption =
          `*JOY PeopleHR — Monthly Attendance & Overtime Governance*\n\n` +
          `Dear HR Team,\n\n` +
          `The Monthly Statutory Attendance & OT Governance Report for *${formattedDateForTemplate}* is ready.\n\n` +
          `• *Organization:* ${companyName}\n` +
          `• *Report:* Monthly Workforce Governance\n` +
          `• *Reporting Period:* Month-to-Date (${monthStartStr} to ${todayStr})\n` +
          `• *Active Headcount:* ${totalHeadcount} Staff (Opening: ${monthlyHeadcount?.opening}, Joined: ${monthlyHeadcount?.joiners})\n` +
          `• *Monthly Attendance:* ${monthAttendancePct}%\n` +
          `• *Absenteeism Rate:* ${monthAbsenteeismPct}%\n` +
          `• *Cumulative Overtime:* ${totalMonthOtHours}h / 20h Statutory Limit (${overtimeGovernance?.utilizationPct}%)\n\n` +
          `📄 *Please open the attached PDF above* to review the statutory compliance breakdown.\n\n` +
          `_JOY PeopleHR | Workforce Management_`;
      } else {
        waCaption =
          `*JOY PeopleHR — Workforce MIS Report*\n\n` +
          `Dear HR Team,\n\n` +
          `Your workforce report for *${formattedDateForTemplate}* is ready.\n\n` +
          `• *Organization:* ${companyName}\n` +
          `• *Report:* ${slotLabel}\n` +
          `• *Reporting Date:* ${formattedDateForTemplate}\n` +
          `• *Total Workforce:* ${totalHeadcount} Staff\n` +
          `• *Present Turnout:* ${presentCount} Staff (${turnoutPct}%)\n` +
          `• *Absent / Not In:* ${absentCount} Staff\n` +
          `• *Late Arrivals:* ${lateCount} Staff\n` +
          `• *Weekly Off / Leave:* ${leaveOrWoCount} Staff\n` +
          `• *Shift Status:* ${shiftStatusStr}\n\n` +
          `📄 *Please open the attached PDF above* to review the verified attendance ledger and biometric audit timestamps.\n\n` +
          `_JOY PeopleHR | Workforce Management_`;
      }

      for (let waIdx = 0; waIdx < validWaRecipients.length; waIdx++) {
        const phone = validWaRecipients[waIdx];
        if (waIdx > 0) {
          // Pace Meta Cloud API sends (1.5s gap) to avoid error 130429 rate limits
          await new Promise((r) => setTimeout(r, 1500));
        }
        try {
          const docPayload: any = {
            filename: waPdfFilename,
            caption: waCaption,
          };
          if (whatsAppUploadMediaId) {
            docPayload.id = whatsAppUploadMediaId;
          } else {
            docPayload.link = publicPdfDocUrl;
          }

          const msgUrl = `https://graph.facebook.com/${META_WA_API_VERSION}/${META_WA_PHONE_NUMBER_ID}/messages`;

          let sentMessageId: string | undefined;
          let sendError: string | undefined;
          const isBotSelfService = body.mode === "BOT_SELF_SERVICE";

          // Helper: Sanitize Meta HSM text parameter (no newlines/tabs/excess spaces)
          const cleanParam = (val: unknown, fallback = "-") =>
            String(val ?? fallback).replace(/[\r\n\t]+/g, " ").replace(/\s{2,}/g, " ").trim() || fallback;

          // When inside 24h bot chat (BOT_SELF_SERVICE), send Direct Document Attachment FIRST
          // (bypasses Meta template frequency caps & delivers full caption + PDF immediately)
          if (isBotSelfService) {
            try {
              const docResp = await fetch(msgUrl, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${META_WA_ACCESS_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  recipient_type: "individual",
                  to: phone,
                  type: "document",
                  document: docPayload,
                }),
              });
              const docData = await docResp.json();
              if (docResp.ok && docData?.messages?.[0]?.id) {
                sentMessageId = docData.messages[0].id;
                console.log(`[EdgeFunction] Direct Document delivered in 24h window to ${phone}: ${sentMessageId}`);
              } else {
                sendError = JSON.stringify(docData?.error || docData);
              }
            } catch (docErr: any) {
              sendError = docErr.message;
            }
          }

          // Step B1: Send via Meta-Approved Utility Template (daily_mis_report_v1)
          // Pre-approved Utility template guarantees delivery even when 24h conversation window is closed
          if (!sentMessageId) {
            const cleanTarget = String(phone || "").replace(/\D/g, "");
            const matchedRecipient = authorizedRecipients.find((r) => {
              const p = String(r.phone || "").replace(/\D/g, "");
              if (p.length < 10 || cleanTarget.length < 10) return false;
              return p === cleanTarget || p.endsWith(cleanTarget.slice(-10)) || cleanTarget.endsWith(p.slice(-10));
            });
            const recipientDisplayName = matchedRecipient?.name || "Executive Leadership";

            try {
              const templatePayload = {
                messaging_product: "whatsapp",
                recipient_type: "individual",
                to: phone,
                type: "template",
                template: {
                  name: "daily_mis_report_v1",
                  language: { code: "en" },
                  components: [
                    {
                      type: "header",
                      parameters: [
                        {
                          type: "document",
                          document: whatsAppUploadMediaId
                            ? { id: whatsAppUploadMediaId, filename: waPdfFilename }
                            : { link: publicPdfDocUrl, filename: waPdfFilename },
                        },
                      ],
                    },
                    {
                      type: "body",
                      parameters: [
                        { type: "text", text: cleanParam(recipientDisplayName, "Executive Leadership") },
                        { type: "text", text: cleanParam(slotLabel, "Attendance MIS Report") },
                        { type: "text", text: cleanParam(formattedDateForTemplate) },
                        { type: "text", text: cleanParam(companyName, "Organization") },
                        { type: "text", text: cleanParam(totalHeadcount, "0") },
                        { type: "text", text: cleanParam(`${presentCount} Staff (${turnoutPct}%) | Absent: ${absentCount}`) },
                        { type: "text", text: cleanParam(lateCount, "0") },
                        { type: "text", text: cleanParam(leaveOrWoCount, "0") },
                        { type: "text", text: cleanParam(shiftStatusStr, "Active") },
                      ],
                    },
                    {
                      type: "button",
                      sub_type: "quick_reply",
                      index: 0,
                      parameters: [
                        { type: "payload", payload: `ACK_DAILY_MIS_${todayStr.replace(/-/g, "_")}` },
                      ],
                    },
                  ],
                },
              };

              const tplResp = await fetch(msgUrl, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${META_WA_ACCESS_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify(templatePayload),
              });
              const tplData = await tplResp.json();
              if (tplResp.ok && tplData?.messages?.[0]?.id) {
                sentMessageId = tplData.messages[0].id;
                console.log(`[EdgeFunction] HSM Template delivered successfully to ${phone}: ${sentMessageId}`);
              } else {
                console.warn("[EdgeFunction] HSM Template returned notice, trying direct document fallback:", tplData);
                sendError = JSON.stringify(tplData?.error || tplData);
              }
            } catch (tplErr: any) {
              console.warn("[EdgeFunction] HSM Template exception, trying direct document fallback:", tplErr.message);
              sendError = tplErr.message;
            }
          }

          // Step B2: Fallback to Direct Document Attachment only if template dispatch was rejected
          if (!sentMessageId) {
            try {
              const docResp = await fetch(msgUrl, {
                method: "POST",
                headers: {
                  Authorization: `Bearer ${META_WA_ACCESS_TOKEN}`,
                  "Content-Type": "application/json",
                },
                body: JSON.stringify({
                  messaging_product: "whatsapp",
                  recipient_type: "individual",
                  to: phone,
                  type: "document",
                  document: docPayload,
                }),
              });

              const docData = await docResp.json();
              if (docResp.ok && docData?.messages?.[0]?.id) {
                sentMessageId = docData.messages[0].id;
                console.log(`[EdgeFunction] Direct Document Attachment delivered as fallback to ${phone}: ${sentMessageId}`);
              } else {
                console.warn(`[EdgeFunction] Direct document fallback error:`, docData);
                sendError = JSON.stringify(docData?.error || docData);
              }
            } catch (docErr: any) {
              console.warn(`[EdgeFunction] Direct document fallback exception:`, docErr.message);
            }
          }

          if (sentMessageId) {
            whatsAppSuccessCount++;
            whatsAppResults.push({
              phone,
              success: true,
              messageId: sentMessageId,
            });
            try {
              await supabase.from("communication_dispatch_logs").insert({
                organization_id: orgId,
                channel: "WHATSAPP",
                provider: "META_CLOUD_API",
                recipient_phone: phone,
                template_key: isBotSelfService ? "direct_document" : "daily_mis_report_v1",
                provider_message_id: sentMessageId,
                status: "QUEUED",
              });
            } catch (_) {}
          } else {
            whatsAppResults.push({
              phone,
              success: false,
              error: sendError || "Failed to deliver WhatsApp message",
            });
          }
        } catch (msgErr: any) {
          whatsAppResults.push({
            phone,
            success: false,
            error: msgErr.message,
          });
        }
      }
    }

    const nowIso = new Date().toISOString();

    // 21. Update Supabase Schedule State (for both automated & manual runs so last_*_status never stays stuck in IN_PROGRESS)
    if (scheduleRow?.id && !isShiftDispatch && (isMorning || slot === "EVENING")) {
      const scheduleUpdate: any = {
        updated_at: nowIso,
      };
      const anySuccess = emailDispatchResult.success || whatsAppSuccessCount > 0;
      if (isMorning) {
        scheduleUpdate.last_morning_run_at = nowIso;
        scheduleUpdate.last_morning_status = anySuccess ? "SUCCESS" : "ERROR";
        scheduleUpdate.last_morning_message = `Morning MIS delivered (Email: ${emailDispatchResult.provider || "none"}, WA: ${whatsAppSuccessCount} sent, PDF: ${emailPdfFilename})`;
      } else {
        scheduleUpdate.last_evening_run_at = nowIso;
        scheduleUpdate.last_evening_status = anySuccess ? "SUCCESS" : "ERROR";
        scheduleUpdate.last_evening_message = `Evening MIS delivered (Email: ${emailDispatchResult.provider || "none"}, WA: ${whatsAppSuccessCount} sent, PDF: ${emailPdfFilename})`;
      }

      await supabase
        .from("attendance_report_schedules")
        .update(scheduleUpdate)
        .eq("organization_id", orgId);
    }

    // 22. Record Detailed Channel-Specific Delivery Audit Logs in mis_delivery_audit_logs
    try {
      const auditEntries: any[] = [];
      const runId = `RUN_${todayStr.replace(/-/g, "")}_${isShiftDispatch ? `${shiftCode}_${shiftPhase}` : slot}_${Date.now().toString(36)}`;
      const auditReportType = isShiftDispatch ? `${reportTypeKey}_${shiftCode}_${shiftPhase}` : reportTypeKey;

      for (const emailTarget of validRecipients) {
        const recipientRecord = authorizedRecipients.find((r) => r.email?.toLowerCase() === emailTarget.toLowerCase());
        auditEntries.push({
          organization_id: orgId,
          recipient_id: recipientRecord?.id || null,
          run_id: runId,
          report_type: auditReportType,
          reporting_date: todayStr,
          cutoff_time: istTimeFormatted,
          channel: "EMAIL",
          recipient_target: emailTarget,
          recipient_name: recipientRecord?.name || emailTarget.split("@")[0],
          dispatch_mode: body.mode || "AUTOMATED_SCHEDULE",
          status: emailDispatchResult.success ? "DELIVERED" : "FAILED",
          provider: emailDispatchResult.provider || "SMTP_GATEWAY",
          provider_message_id: emailDispatchResult.id || null,
          sha256_checksum: pdfRes.sha256Checksum || null,
          file_name: emailPdfFilename,
          document_url: publicPdfDocUrl,
          error_message: emailDispatchResult.error || null,
          idempotency_key: `${orgId}_${auditReportType}_${todayStr}_EMAIL_${emailTarget}`,
          metadata: {
            headcount: totalHeadcount,
            present: presentCount,
            late: lateCount,
            absent: absentCount,
            slot,
          },
        });
      }

      for (const waRes of whatsAppResults) {
        const recipientRecord = authorizedRecipients.find((r) => String(r.phone).replace(/[^0-9]/g, "") === waRes.phone);
        auditEntries.push({
          organization_id: orgId,
          recipient_id: recipientRecord?.id || null,
          run_id: runId,
          report_type: auditReportType,
          reporting_date: todayStr,
          cutoff_time: istTimeFormatted,
          channel: "WHATSAPP",
          recipient_target: waRes.phone,
          recipient_name: recipientRecord?.name || "Authorized WhatsApp Recipient",
          dispatch_mode: body.mode || "AUTOMATED_SCHEDULE",
          status: waRes.success ? "QUEUED" : "FAILED",
          provider: "META_WHATSAPP_CLOUD",
          provider_message_id: waRes.messageId || null,
          sha256_checksum: pdfRes.sha256Checksum || null,
          file_name: waPdfFilename,
          document_url: publicPdfDocUrl,
          error_message: waRes.error || null,
          idempotency_key: `${orgId}_${auditReportType}_${todayStr}_WHATSAPP_${waRes.phone}`,
          metadata: {
            headcount: totalHeadcount,
            present: presentCount,
            late: lateCount,
            absent: absentCount,
            slot,
            mediaId: whatsAppUploadMediaId,
          },
        });
      }

      if (auditEntries.length > 0) {
        await supabase.from("mis_delivery_audit_logs").insert(auditEntries);
      }
    } catch (auditErr: any) {
      console.warn("[EdgeFunction] mis_delivery_audit_logs insert warning:", auditErr.message);
    }

    // 23. Legacy Summary Log in attendance_report_logs
    try {
      await supabase.from("attendance_report_logs").insert({
        organization_id: orgId,
        slot: slot,
        status: emailDispatchResult.success || whatsAppSuccessCount > 0 ? "SUCCESS" : "ERROR",
        mode: body.mode || "AUTOMATED_SCHEDULE",
        recipients: [...validRecipients, ...validWaRecipients],
        headcount: totalHeadcount,
        message: `${slotLabel} dispatched. PDF: ${emailPdfFilename} (${Math.round(pdfRes.buffer.byteLength / 1024)} KB), Excel: ${emailExcelFilename} (${Math.round(excelRes.buffer.byteLength / 1024)} KB). Email: ${emailDispatchResult.provider || (emailDispatchResult.success ? "DELIVERED" : "FAILED")}, WA: ${whatsAppSuccessCount}/${validWaRecipients.length} delivered.`,
        executed_at: nowIso,
      });
    } catch (logErr: any) {
      console.warn("[EdgeFunction] attendance_report_logs insert warning:", logErr.message);
    }

    // Return unified response containing both turnout and summary objects
    return new Response(
      JSON.stringify({
        success: true,
        organization_id: orgId,
        companyName,
        slot,
        date: todayStr,
        headcount: totalHeadcount,
        turnout: {
          present: presentCount,
          late: lateCount,
          absent: absentCount,
          turnoutPct,
        },
        summary: {
          headcount: totalHeadcount,
          presentCount,
          lateCount,
          absentCount,
          turnoutPct,
        },
        weeklyMetrics: isWeekly ? {
          avgTurnoutPct: weeklyAvgTurnout,
          avgAbsenteeismPct: weeklyAvgAbsenteeism,
          totalOtHours: weeklyTotalOtHours,
          repeatedLateCount: (weeklyRepeatedLate || []).length,
          repeatedAbsentCount: (weeklyRepeatedAbsent || []).length,
        } : undefined,
        monthlyMetrics: isMonthly ? {
          attendancePct: monthAttendancePct,
          absenteeismPct: monthAbsenteeismPct,
          scheduledDays,
          headcount: monthlyHeadcount,
          overtime: overtimeGovernance,
        } : undefined,
        attachments: {
          pdf: { filename: emailPdfFilename, sizeBytes: pdfRes.buffer.byteLength },
          excel: { filename: emailExcelFilename, sizeBytes: excelRes.buffer.byteLength },
        },
        pdfBase64: body.mode === "MANUAL_TEST" ? pdfRes.base64 : undefined,
        excelBase64: body.mode === "MANUAL_TEST" ? excelRes.base64 : undefined,
        email: {
          recipients: validRecipients,
          status: emailDispatchResult.success ? "DELIVERED" : "FAILED",
          provider: emailDispatchResult.provider,
          error: emailDispatchResult.error,
        },
        whatsapp: {
          recipients: validWaRecipients,
          successCount: whatsAppSuccessCount,
          results: whatsAppResults,
        },
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[EdgeFunction] Fatal exception:", err);
    return new Response(
      JSON.stringify({
        success: false,
        error: err.message || String(err),
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});
