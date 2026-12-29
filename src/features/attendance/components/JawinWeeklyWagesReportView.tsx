// Jawin Technocrafts — Self-Service Weekly Wages & Double-Shift Report Preview + Excel Exporter
// Rendered strictly for Jawin org only (c2946ee3-a16b-4691-8192-4f5a56ca5005).

import React, { useEffect, useMemo, useState } from 'react';
import {
  FileSpreadsheet,
  RefreshCw,
  Calendar,
  AlertTriangle,
  Users,
  Plus,
  X,
  CheckCircle2,
  Printer,
  Layers,
  Info,
  ChevronDown,
  ChevronUp,
  Save,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import { Card } from '../../../components/ui/Card';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../components/ui/Toast';
import {
  JAWIN_DEFAULT_WEEKLY_STAFF,
  getJawinCyclePresets,
} from '../utils/jawinWeeklyWagesConfig';
import {
  buildReportTotals,
  fetchJawinRosterEmployees,
  generateJawinWeeklyWagesReport,
  makeShiftLabel,
  recalculateEmployeeReport,
  resetJawinWeeklyWagesCycle,
  saveJawinWeeklyWagesCycle,
  type JawinRosterEmployee,
  type JawinShiftCategory,
  type JawinShiftRow,
  type JawinWeeklyWagesReportResult,
} from '../../../services/attendance/jawinWeeklyWagesEngine';
import { exportJawinWeeklyWagesExcel } from '../../../services/attendance/jawinWeeklyWagesExcelExporter';

const BADGE_CLASSES: Record<JawinShiftCategory, string> = {
  DAY: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  NIGHT: 'bg-blue-50 text-blue-800 border-blue-200',
  DOUBLE: 'bg-purple-100 text-purple-800 border-purple-300',
  SUNDAY: 'bg-amber-50 text-amber-800 border-amber-200',
  ABSENT: 'bg-rose-50 text-rose-800 border-rose-200',
  WO: 'bg-slate-100 text-slate-600 border-slate-200',
  REST: 'bg-slate-100 text-slate-600 border-slate-200',
};

const ROW_BG_CLASSES: Record<JawinShiftCategory, string> = {
  DAY: 'bg-white',
  NIGHT: 'bg-blue-50/40',
  DOUBLE: 'bg-purple-50/70 border-l-4 border-l-purple-600',
  SUNDAY: 'bg-amber-50/50',
  ABSENT: 'bg-rose-50/40',
  WO: 'bg-slate-50/60',
  REST: 'bg-slate-50/60',
};

const fmtDateDisplay = (iso: string) =>
  new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });

const fmtInr = (n: number) => `₹${Math.round(n).toLocaleString('en-IN')}`;

export const JawinWeeklyWagesReportView: React.FC = () => {
  const toast = useToast();
  const presets = useMemo(() => getJawinCyclePresets(), []);
  const defaultPreset = presets.find(p => p.id === '2026-12-19_2026-12-25') || presets[1] || presets[0];

  const [startDate, setStartDate] = useState(defaultPreset.startDate);
  const [endDate, setEndDate] = useState(defaultPreset.endDate);
  const [allEmployees, setAllEmployees] = useState<JawinRosterEmployee[]>([]);
  const [selectedCodes, setSelectedCodes] = useState<string[]>(
    JAWIN_DEFAULT_WEEKLY_STAFF.map(s => s.code)
  );
  const [showAddPicker, setShowAddPicker] = useState(false);
  const [report, setReport] = useState<JawinWeeklyWagesReportResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [hasUnsaved, setHasUnsaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showRules, setShowRules] = useState(true);

  useEffect(() => {
    fetchJawinRosterEmployees()
      .then(list => setAllEmployees(list))
      .catch(err => setError(err?.message || 'Failed to load Jawin employees'));
  }, []);

  const selectedRoster = useMemo(
    () => allEmployees.filter(e => selectedCodes.includes(e.code)),
    [allEmployees, selectedCodes]
  );

  const runCalculation = async (sDate = startDate, eDate = endDate, roster = selectedRoster) => {
    if (!roster.length) return;
    setLoading(true);
    setError(null);
    try {
      const res = await generateJawinWeeklyWagesReport({
        startDate: sDate,
        endDate: eDate,
        roster,
      });
      setReport(res);
      setHasUnsaved(false);
    } catch (err: any) {
      setError(err?.message || 'Failed to compute weekly wages report');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedRoster.length > 0 && !report && !loading) {
      runCalculation(startDate, endDate, selectedRoster);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRoster.length]);

  const handleRateChange = (empId: string, newRateRaw: string) => {
    if (!report) return;
    const rate = Math.max(0, Number(newRateRaw) || 0);
    const updated = report.employees.map(er =>
      er.employee.id === empId
        ? recalculateEmployeeReport({ ...er.employee, perShiftRate: rate }, er.rows)
        : er
    );
    setReport({ ...report, employees: updated, totals: buildReportTotals(updated) });
    setHasUnsaved(true);
  };

  const handleRowEdit = (
    empId: string,
    rowKey: string,
    patch: { date?: string; checkIn24?: string; checkOut24?: string; category?: JawinShiftCategory }
  ) => {
    if (!report) return;
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const updated = report.employees.map(er => {
      if (er.employee.id !== empId) return er;
      const nextRows = er.rows.map(r => {
        if (r.rowKey !== rowKey) return r;
        const nextCat = patch.category ?? r.category;
        const nextDate = patch.date ?? r.date;
        const nextDayName = patch.date
          ? dayNames[new Date(`${patch.date}T00:00:00Z`).getUTCDay()]
          : r.dayName;
        return {
          ...r,
          ...patch,
          date: nextDate,
          dayName: nextDayName,
          category: nextCat,
          shiftLabel: patch.category ? makeShiftLabel(nextCat) : r.shiftLabel,
        };
      });
      // Re-sort by date keeping manual double-shift rows right after their matching day row
      nextRows.sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        if (cmp !== 0) return cmp;
        const aM = a.rowKey.includes('_manual_') ? 1 : 0;
        const bM = b.rowKey.includes('_manual_') ? 1 : 0;
        return aM - bM;
      });
      return recalculateEmployeeReport(er.employee, nextRows);
    });
    setReport({ ...report, employees: updated, totals: buildReportTotals(updated) });
    setHasUnsaved(true);
  };

  const handleAddDoubleShift = (empId: string, defaultDate: string) => {
    if (!report) return;
    const dayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
    const dow = new Date(`${defaultDate}T00:00:00Z`).getUTCDay();
    const newRow: JawinShiftRow = {
      rowKey: `${empId}_${defaultDate}_manual_${Date.now()}`,
      date: defaultDate,
      dayName: dayNames[dow],
      shiftLabel: makeShiftLabel('DOUBLE'),
      category: 'DOUBLE',
      checkInTime: '09:30 PM',
      checkOutTime: '06:30 AM',
      checkIn24: '21:30',
      checkOut24: '06:30',
      durationMinutes: 540,
      durationText: '9h 00m',
      otHours: 0,
      dayCount: 0,
      nightCount: 0,
      doubleCount: 1,
      sundayCount: 0,
      statusBadge: 'DOUBLE SHIFT',
      remarks: 'Manually added Double Shift (HR)',
      flagged: false,
    };
    const updated = report.employees.map(er => {
      if (er.employee.id !== empId) return er;
      const nextRows = [...er.rows, newRow].sort((a, b) => {
        const cmp = a.date.localeCompare(b.date);
        if (cmp !== 0) return cmp;
        const aM = a.rowKey.includes('_manual_') ? 1 : 0;
        const bM = b.rowKey.includes('_manual_') ? 1 : 0;
        return aM - bM;
      });
      return recalculateEmployeeReport(er.employee, nextRows);
    });
    setReport({ ...report, employees: updated, totals: buildReportTotals(updated) });
    setHasUnsaved(true);
  };

  const handleDeleteManualRow = (empId: string, rowKey: string) => {
    if (!report) return;
    const updated = report.employees.map(er => {
      if (er.employee.id !== empId) return er;
      const nextRows = er.rows.filter(r => r.rowKey !== rowKey);
      return recalculateEmployeeReport(er.employee, nextRows);
    });
    setReport({ ...report, employees: updated, totals: buildReportTotals(updated) });
    setHasUnsaved(true);
  };

  const handleSave = async () => {
    if (!report) return;
    setSaving(true);
    setError(null);
    try {
      const { savedAt, count } = await saveJawinWeeklyWagesCycle(report);
      setReport({ ...report, savedAt, savedToDb: true });
      setHasUnsaved(false);
      toast?.success?.(`Saved ${count} employee weekly records to database.`);
    } catch (err: any) {
      setError(err?.message || 'Save failed');
      toast?.error?.(err?.message || 'Save failed');
    } finally {
      setSaving(false);
    }
  };

  const handleResetToLiveBio = async () => {
    if (!report) return;
    setLoading(true);
    setError(null);
    try {
      await resetJawinWeeklyWagesCycle(
        report.startDate,
        report.endDate,
        report.employees.map(e => e.employee.id)
      ).catch(() => {});
      await runCalculation(report.startDate, report.endDate, selectedRoster);
      toast?.info?.('Reset to fresh live biometric punches.');
    } finally {
      setLoading(false);
    }
  };

  const handleExportExcel = async () => {
    if (!report) return;
    setExporting(true);
    try {
      const fileName = await exportJawinWeeklyWagesExcel(report);
      toast?.success?.(`Exported ${fileName}`);
    } catch (err: any) {
      toast?.error?.(err?.message || 'Excel export failed');
    } finally {
      setExporting(false);
    }
  };

  const addableEmployees = allEmployees.filter(e => !selectedCodes.includes(e.code));

  return (
    <div className="space-y-4">
      {/* Header & Controls */}
      <Card className="p-4 border border-slate-200 shadow-2xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-purple-700" />
              <h3 className="text-sm font-bold text-slate-900 uppercase tracking-wider">
                Jawin Weekly Wages & Double-Shift Report
              </h3>
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                Jawin Only
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Live biometric shift-pair preview — separates Day, Night, Double-Shift turnarounds (&lt;1.5h gap), and Sunday Special OT in 12-Hr AM/PM format.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {report?.savedToDb && !hasUnsaved && (
              <span className="px-2 py-1 rounded-md text-[11px] font-semibold bg-emerald-50 text-emerald-700 border border-emerald-200 inline-flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" /> Saved
              </span>
            )}
            {hasUnsaved && (
              <span className="px-2 py-1 rounded-md text-[11px] font-semibold bg-amber-50 text-amber-800 border border-amber-300">
                Unsaved edits
              </span>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={handleResetToLiveBio}
              disabled={loading || !selectedRoster.length}
              title="Clear saved manual edits and reload pure live biometric punches"
            >
              <RotateCcw className="w-3.5 h-3.5 mr-1.5" />
              Reset Bio
            </Button>
            <Button
              size="sm"
              onClick={handleSave}
              disabled={saving || !report}
              className="bg-indigo-700 hover:bg-indigo-800 text-white"
            >
              <Save className="w-3.5 h-3.5 mr-1.5" />
              {saving ? 'Saving...' : 'Save Changes'}
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => runCalculation()}
              disabled={loading || !selectedRoster.length}
            >
              <RefreshCw className={`w-3.5 h-3.5 mr-1.5 ${loading ? 'animate-spin' : ''}`} />
              Refresh Live
            </Button>
            <Button
              variant="outline"
              size="sm"
              onClick={() => window.print()}
              disabled={!report}
            >
              <Printer className="w-3.5 h-3.5 mr-1.5" />
              Print
            </Button>
            <Button
              size="sm"
              onClick={handleExportExcel}
              disabled={exporting || !report}
              className="bg-emerald-700 hover:bg-emerald-800 text-white"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 mr-1.5" />
              {exporting ? 'Generating Excel...' : 'Export 4-Sheet Excel'}
            </Button>
          </div>
        </div>

        {/* Cycle Presets + Custom Dates */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex flex-col lg:flex-row lg:items-center gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <Calendar className="w-3.5 h-3.5 text-slate-400 mr-1" />
            {presets.map(p => {
              const active = startDate === p.startDate && endDate === p.endDate;
              return (
                <button
                  key={p.id}
                  onClick={() => {
                    setStartDate(p.startDate);
                    setEndDate(p.endDate);
                    runCalculation(p.startDate, p.endDate, selectedRoster);
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-medium border transition ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  {p.label}
                </button>
              );
            })}
          </div>
          <div className="flex items-center gap-2 lg:ml-auto">
            <input
              type="date"
              value={startDate}
              onChange={e => setStartDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded-md"
            />
            <span className="text-xs text-slate-400">to</span>
            <input
              type="date"
              value={endDate}
              onChange={e => setEndDate(e.target.value)}
              className="px-2 py-1 text-xs border border-slate-200 rounded-md"
            />
            <Button
              variant="outline"
              size="sm"
              onClick={() => runCalculation(startDate, endDate, selectedRoster)}
            >
              Apply
            </Button>
          </div>
        </div>

        {/* Selected Roster Chips */}
        <div className="mt-3 flex flex-wrap items-center gap-1.5">
          <Users className="w-3.5 h-3.5 text-slate-400 mr-1" />
          {selectedRoster.map(emp => (
            <span
              key={emp.code}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-indigo-50 text-indigo-800 border border-indigo-200"
            >
              {emp.code} · {emp.name}
              {selectedCodes.length > 1 && (
                <button
                  onClick={() => {
                    const next = selectedCodes.filter(c => c !== emp.code);
                    setSelectedCodes(next);
                    runCalculation(startDate, endDate, allEmployees.filter(e => next.includes(e.code)));
                  }}
                  className="hover:text-rose-600"
                  title="Remove from weekly sheet"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </span>
          ))}
          <div className="relative">
            <button
              onClick={() => setShowAddPicker(v => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-white text-slate-700 border border-dashed border-slate-300 hover:border-slate-500"
            >
              <Plus className="w-3 h-3" /> Add Employee
            </button>
            {showAddPicker && addableEmployees.length > 0 && (
              <div className="absolute left-0 top-7 z-30 w-64 max-h-56 overflow-y-auto bg-white border border-slate-200 rounded-lg shadow-lg p-1">
                {addableEmployees.map(emp => (
                  <button
                    key={emp.id}
                    onClick={() => {
                      const next = [...selectedCodes, emp.code];
                      setSelectedCodes(next);
                      setShowAddPicker(false);
                      runCalculation(startDate, endDate, allEmployees.filter(e => next.includes(e.code)));
                    }}
                    className="w-full text-left px-2 py-1.5 text-xs rounded hover:bg-slate-100 flex justify-between"
                  >
                    <span className="font-medium text-slate-800">{emp.code} · {emp.name}</span>
                    <span className="text-[10px] text-slate-400">PIN {emp.bioPin}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </Card>

      {error && (
        <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-800 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          {error}
        </div>
      )}

      {/* Configured Rules & Payable Logic Reference (Jawin HR) */}
      <Card className="p-0 border border-slate-200 overflow-hidden shadow-2xs">
        <button
          type="button"
          onClick={() => setShowRules(v => !v)}
          className="w-full px-4 py-2.5 bg-slate-50 hover:bg-slate-100 flex items-center justify-between text-left transition"
        >
          <span className="flex items-center gap-2 text-xs font-bold text-slate-800 uppercase tracking-wider">
            <Info className="w-3.5 h-3.5 text-teal-700" />
            Configured Attendance, Double-Shift, Sunday, OT &amp; Payable Logic (Jawin Rules)
          </span>
          {showRules ? <ChevronUp className="w-4 h-4 text-slate-500" /> : <ChevronDown className="w-4 h-4 text-slate-500" />}
        </button>
        {showRules && (
          <div className="p-4 border-t border-slate-200 bg-white space-y-3">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-2.5 text-[11px]">
              <div className="p-2.5 rounded-lg bg-emerald-50/70 border border-emerald-200">
                <div className="font-bold text-emerald-900 mb-1">1. Day Shift (GEN-01)</div>
                <div className="text-emerald-800 leading-relaxed">
                  <strong>09:00 AM – 06:00 PM</strong> (9h span, incl. break). Counted as <strong>1 Day Shift</strong>. Bounce punches &lt;2 min apart are auto-deduplicated.
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200">
                <div className="font-bold text-blue-900 mb-1">2. Night Shift (NGT-01)</div>
                <div className="text-blue-800 leading-relaxed">
                  <strong>09:00 PM – 06:00 AM</strong>. Anchored to the <strong>Check-IN date</strong>; next-morning OUT closes that night shift cleanly (post-night day = Rest).
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-purple-50/80 border border-purple-200">
                <div className="font-bold text-purple-900 mb-1">3. Double-Shift Logic</div>
                <div className="text-purple-800 leading-relaxed">
                  When Day OUT is followed within <strong>&lt;1.5 hrs</strong> by Night IN → split into <strong>2 separate rows on the same date</strong> (1 Day + 1 Double Shift).
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-amber-50/80 border border-amber-200">
                <div className="font-bold text-amber-900 mb-1">4. Sunday Special OT</div>
                <div className="text-amber-800 leading-relaxed">
                  <strong>6-day Mon–Sat week.</strong> No punch on Sunday = <strong>Week Off</strong> (not Absent). Worked on Sunday = <strong>+1 Sunday Shift</strong> (never dropped).
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-[11px]">
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-bold text-slate-900 mb-1">5. Overtime (OT) Calculation</div>
                <div className="text-slate-700 leading-relaxed">
                  <strong>OT Rate (₹/hr)</strong> = Per-Shift Rate ÷ 8 &nbsp;|&nbsp; <strong>OT Hrs</strong> = FLOOR(Duration − 9h, 0.5h).<br />
                  Example: 12h 12m shift → 12.20 − 9.00 = 3.20 → <strong>3.0 hrs OT</strong> paid at 1× hourly rate.
                </div>
              </div>
              <div className="p-2.5 rounded-lg bg-teal-50/70 border border-teal-200">
                <div className="font-bold text-teal-900 mb-1">6. Payable Days &amp; Net Weekly Pay Formula</div>
                <div className="text-teal-900 leading-relaxed">
                  <strong>Total Payable Shifts (Days)</strong> = Day + Night + Double + Sunday.<br />
                  <strong>Net Pay (₹)</strong> = (Day + Night + Double + Sunday) × Per-Shift Rate + (OT Hrs × OT Rate).
                </div>
              </div>
            </div>
          </div>
        )}
      </Card>

      {/* KPI Cards */}
      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-3">
            <Card className="p-3 border border-blue-200 bg-blue-50/60">
              <div className="text-[10px] font-bold text-blue-700 uppercase">Total Shifts</div>
              <div className="text-xl font-bold text-blue-900 mt-0.5">{report.totals.totalShifts}</div>
              <div className="text-[10px] text-blue-700">D:{report.totals.dayShifts} · N:{report.totals.nightShifts} · Dbl:{report.totals.doubleShifts} · Sun:{report.totals.sundayShifts}</div>
            </Card>
            <Card className="p-3 border border-purple-200 bg-purple-50/70">
              <div className="text-[10px] font-bold text-purple-700 uppercase">Double Shifts</div>
              <div className="text-xl font-bold text-purple-900 mt-0.5">{report.totals.doubleShifts}</div>
              <div className="text-[10px] text-purple-700">Day → Night turnarounds</div>
            </Card>
            <Card className="p-3 border border-amber-200 bg-amber-50/60">
              <div className="text-[10px] font-bold text-amber-800 uppercase">Sunday Special</div>
              <div className="text-xl font-bold text-amber-900 mt-0.5">{report.totals.sundayShifts}</div>
              <div className="text-[10px] text-amber-800">{fmtInr(report.totals.sundayWages)}</div>
            </Card>
            <Card className="p-3 border border-slate-200 bg-slate-50">
              <div className="text-[10px] font-bold text-slate-600 uppercase">Total OT Hours</div>
              <div className="text-xl font-bold text-slate-900 mt-0.5">{report.totals.totalOtHours.toFixed(1)}h</div>
              <div className="text-[10px] text-slate-600">{fmtInr(report.totals.otWages)} (above 9h)</div>
            </Card>
            <Card className="p-3 border border-emerald-300 bg-emerald-50">
              <div className="text-[10px] font-bold text-emerald-800 uppercase">Net Weekly Pay</div>
              <div className="text-xl font-bold text-emerald-900 mt-0.5">{fmtInr(report.totals.netPay)}</div>
              <div className="text-[10px] text-emerald-700">
                {fmtDateDisplay(report.startDate)} – {fmtDateDisplay(report.endDate)}
              </div>
            </Card>
          </div>

          {/* Flagged Review Banner */}
          {report.totals.flaggedCount > 0 ? (
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                <strong>{report.totals.flaggedCount} item(s) flagged for HR verification</strong> (short shift, early IN, or single punch). Edit times/shift inline below before exporting Excel.
              </span>
            </div>
          ) : (
            <div className="p-2.5 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-800 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              All biometric punches paired cleanly — zero flagged anomalies for this period.
            </div>
          )}

          {/* Summary Table */}
          <Card className="p-0 border border-slate-200 overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-900 text-white text-xs font-bold uppercase tracking-wider">
              1. Weekly Wages Summary (Editable Rates)
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="bg-slate-100 text-slate-700 font-semibold border-b border-slate-200">
                  <tr>
                    <th className="py-2 px-3 text-left">Employee</th>
                    <th className="py-2 px-2 text-center">PIN</th>
                    <th className="py-2 px-2 text-right">Rate/Shift (₹)</th>
                    <th className="py-2 px-2 text-right">OT/Hr (₹)</th>
                    <th className="py-2 px-2 text-center">Day</th>
                    <th className="py-2 px-2 text-center bg-blue-50 text-blue-800">Night</th>
                    <th className="py-2 px-2 text-center bg-purple-100 text-purple-800">Double</th>
                    <th className="py-2 px-2 text-center bg-amber-50 text-amber-800">Sunday</th>
                    <th className="py-2 px-2 text-center">Total</th>
                    <th className="py-2 px-2 text-center">OT Hrs</th>
                    <th className="py-2 px-2 text-right">OT Pay</th>
                    <th className="py-2 px-3 text-right bg-emerald-50 text-emerald-900">Net Pay</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.employees.map(er => (
                    <tr key={er.employee.id} className="hover:bg-slate-50">
                      <td className="py-2 px-3 font-semibold text-slate-900">
                        {er.employee.code} — {er.employee.name}
                        <div className="text-[10px] font-normal text-slate-500">{er.employee.department}</div>
                      </td>
                      <td className="py-2 px-2 text-center text-slate-600">{er.employee.bioPin}</td>
                      <td className="py-2 px-2 text-right">
                        <input
                          type="number"
                          value={er.employee.perShiftRate}
                          onChange={e => handleRateChange(er.employee.id, e.target.value)}
                          className="w-20 text-right px-1.5 py-0.5 border border-amber-300 bg-amber-50 rounded font-semibold text-amber-900"
                        />
                      </td>
                      <td className="py-2 px-2 text-right text-slate-600">₹{er.otRatePerHour.toFixed(2)}</td>
                      <td className="py-2 px-2 text-center font-medium">{er.dayShifts}</td>
                      <td className="py-2 px-2 text-center font-bold bg-blue-50/60 text-blue-800">{er.nightShifts}</td>
                      <td className="py-2 px-2 text-center font-bold bg-purple-50 text-purple-800">{er.doubleShifts}</td>
                      <td className="py-2 px-2 text-center font-bold bg-amber-50/60 text-amber-800">{er.sundayShifts}</td>
                      <td className="py-2 px-2 text-center font-bold">{er.totalShifts}</td>
                      <td className="py-2 px-2 text-center">{er.totalOtHours.toFixed(1)}</td>
                      <td className="py-2 px-2 text-right">{fmtInr(er.otWages)}</td>
                      <td className="py-2 px-3 text-right font-bold bg-emerald-50 text-emerald-900">{fmtInr(er.netPay)}</td>
                    </tr>
                  ))}
                  <tr className="bg-slate-200 font-bold text-slate-900">
                    <td className="py-2.5 px-3" colSpan={4}>GRAND TOTAL ({report.employees.length} Staff)</td>
                    <td className="py-2.5 px-2 text-center">{report.totals.dayShifts}</td>
                    <td className="py-2.5 px-2 text-center">{report.totals.nightShifts}</td>
                    <td className="py-2.5 px-2 text-center text-purple-800">{report.totals.doubleShifts}</td>
                    <td className="py-2.5 px-2 text-center">{report.totals.sundayShifts}</td>
                    <td className="py-2.5 px-2 text-center">{report.totals.totalShifts}</td>
                    <td className="py-2.5 px-2 text-center">{report.totals.totalOtHours.toFixed(1)}</td>
                    <td className="py-2.5 px-2 text-right">{fmtInr(report.totals.otWages)}</td>
                    <td className="py-2.5 px-3 text-right bg-emerald-100 text-emerald-900">{fmtInr(report.totals.netPay)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </Card>

          {/* Daily Shift Detail (Inline Editable) */}
          {report.employees.map(er => (
            <Card key={er.employee.id} className="p-0 border border-slate-200 overflow-hidden">
              <div className="px-4 py-2 bg-slate-800 text-white flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="font-bold">
                  {er.employee.code} — {er.employee.name} &nbsp;|&nbsp; PIN {er.employee.bioPin} &nbsp;|&nbsp; {fmtInr(er.employee.perShiftRate)}/shift
                </span>
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-slate-200">
                    D:{er.dayShifts} · N:{er.nightShifts} · <strong className="text-purple-200">Dbl:{er.doubleShifts}</strong> · Sun:{er.sundayShifts} · OT:{er.totalOtHours.toFixed(1)}h · <strong className="text-emerald-300">{fmtInr(er.netPay)}</strong>
                  </span>
                  <button
                    type="button"
                    onClick={() => handleAddDoubleShift(er.employee.id, er.rows[er.rows.length - 1]?.date || startDate)}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-[10px] font-bold transition"
                  >
                    <Plus className="w-3 h-3" /> Double Shift
                  </button>
                </div>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-[11px] border-collapse">
                  <thead className="bg-slate-50 text-slate-600 border-b border-slate-200">
                    <tr>
                      <th className="py-1.5 px-2.5 text-left">Date & Day</th>
                      <th className="py-1.5 px-2 text-center">Shift Type</th>
                      <th className="py-1.5 px-2 text-center">Check-In (12h)</th>
                      <th className="py-1.5 px-2 text-center">Check-Out (12h)</th>
                      <th className="py-1.5 px-2 text-center">Duration</th>
                      <th className="py-1.5 px-2 text-center">OT</th>
                      <th className="py-1.5 px-2 text-center">Status</th>
                      <th className="py-1.5 px-2.5 text-left">Remarks</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {er.rows.map(row => {
                      const isManualRow = row.rowKey.includes('_manual_');
                      return (
                      <tr key={row.rowKey} className={ROW_BG_CLASSES[row.category]}>
                        <td className="py-1.5 px-2.5 whitespace-nowrap font-medium text-slate-800">
                          {isManualRow ? (
                            <select
                              value={row.date}
                              onChange={e =>
                                handleRowEdit(er.employee.id, row.rowKey, { date: e.target.value })
                              }
                              className="text-[11px] px-1.5 py-0.5 rounded border border-purple-300 bg-white font-semibold text-purple-900"
                              title="Choose date for this Double Shift"
                            >
                              {Array.from(new Set(er.rows.map(r => r.date)))
                                .sort()
                                .map(d => (
                                  <option key={d} value={d}>
                                    {fmtDateDisplay(d)}
                                  </option>
                                ))}
                            </select>
                          ) : (
                            <div className="inline-flex items-center gap-1.5">
                              <span>
                                {fmtDateDisplay(row.date)} <span className="text-slate-400">({row.dayName.slice(0, 3)})</span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleAddDoubleShift(er.employee.id, row.date)}
                                className="inline-flex items-center justify-center w-4 h-4 rounded bg-purple-100 hover:bg-purple-600 text-purple-700 hover:text-white transition"
                                title={`Add Double Shift on ${fmtDateDisplay(row.date)}`}
                              >
                                <Plus className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          )}
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <select
                            value={row.category}
                            onChange={e =>
                              handleRowEdit(er.employee.id, row.rowKey, {
                                category: e.target.value as JawinShiftCategory,
                              })
                            }
                            className="text-[11px] px-1.5 py-0.5 rounded border border-slate-200 bg-white font-medium"
                          >
                            <option value="DAY">Day Shift</option>
                            <option value="NIGHT">Night Shift</option>
                            <option value="DOUBLE">Double Shift</option>
                            <option value="SUNDAY">Sunday OT</option>
                            <option value="REST">Post-Night Rest</option>
                            <option value="WO">Weekly Off</option>
                            <option value="ABSENT">Absent</option>
                          </select>
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="time"
                            value={row.checkIn24}
                            onChange={e =>
                              handleRowEdit(er.employee.id, row.rowKey, { checkIn24: e.target.value })
                            }
                            className="px-1 py-0.5 rounded border border-amber-200 bg-amber-50/70 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center">
                          <input
                            type="time"
                            value={row.checkOut24}
                            onChange={e =>
                              handleRowEdit(er.employee.id, row.rowKey, { checkOut24: e.target.value })
                            }
                            className="px-1 py-0.5 rounded border border-amber-200 bg-amber-50/70 text-[11px]"
                          />
                        </td>
                        <td className="py-1.5 px-2 text-center font-medium text-slate-700">{row.durationText}</td>
                        <td className="py-1.5 px-2 text-center font-semibold text-slate-800">{row.otHours.toFixed(1)}h</td>
                        <td className="py-1.5 px-2 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${BADGE_CLASSES[row.category]}`}>
                            {row.statusBadge}
                          </span>
                        </td>
                        <td className={`py-1.5 px-2.5 text-[11px] ${row.flagged ? 'text-amber-800 font-semibold' : 'text-slate-500'}`}>
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              {row.flagged && <AlertTriangle className="w-3 h-3 inline mr-1 text-amber-600" />}
                              {row.remarks}
                            </span>
                            {row.rowKey.includes('_manual_') && (
                              <button
                                type="button"
                                onClick={() => handleDeleteManualRow(er.employee.id, row.rowKey)}
                                className="text-rose-500 hover:text-rose-700"
                                title="Remove manual double-shift row"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          ))}
        </>
      )}
    </div>
  );
};
