import React, { useState, useMemo, useCallback } from 'react';
import { X, Upload, FileCode2, CheckCircle2, AlertTriangle, Loader2, Users, Calendar, Database } from 'lucide-react';
import { supabase } from '../../../lib/supabase';
import { Button } from '../../../components/ui/Button';

export interface DatImportEmployeeOption {
  id: string;
  employee_code?: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  department_name?: string;
}

interface ParsedPunch {
  pin: string;
  timestamp: string; // YYYY-MM-DD HH:mm:ss
  date: string;      // YYYY-MM-DD
  time: string;      // HH:mm:ss
  verifyCode: string;
}

interface DeviceUserRecord {
  uid: number;
  pin: string;
  name: string;
}

interface DatOfflineImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  organizationId: string;
  employees: DatImportEmployeeOption[];
  defaultShiftId?: string;
  onImportSuccess?: () => void;
}

function normName(s?: string): string {
  return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function decodeUserDatBuffer(buf: ArrayBuffer): Map<string, DeviceUserRecord> {
  const map = new Map<string, DeviceUserRecord>();
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  const decoder = new TextDecoder('utf-8');
  for (let i = 0; i + 72 <= bytes.length; i += 72) {
    const uid = view.getUint16(i, true);
    const rawName = decoder.decode(bytes.subarray(i + 11, i + 35)).split('\0')[0].trim();
    const rawPin = decoder.decode(bytes.subarray(i + 48, i + 57)).split('\0')[0].trim();
    if (rawPin) {
      map.set(rawPin, { uid, pin: rawPin, name: rawName });
    }
  }
  return map;
}

function parseAttlogText(text: string): ParsedPunch[] {
  const out: ParsedPunch[] = [];
  const lines = text.split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const cols = trimmed.split(/\t+|\s{2,}/);
    if (cols.length < 2) continue;
    const pin = cols[0].trim();
    const ts = cols[1].trim();
    if (!/^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}$/.test(ts)) continue;
    out.push({
      pin,
      timestamp: ts,
      date: ts.slice(0, 10),
      time: ts.slice(11, 19),
      verifyCode: (cols[4] || '1').trim(),
    });
  }
  return out;
}

function mapVerifyMode(code: string): 'BIOMETRIC' | 'FACE' | 'CARD' {
  if (code === '15') return 'FACE';
  if (code === '4') return 'CARD';
  return 'BIOMETRIC';
}

function autoMatchEmployee(
  pin: string,
  deviceName: string | undefined,
  employees: DatImportEmployeeOption[]
): string {
  // 1. Match numeric suffix of employee_code (e.g. JTC-005 -> 5, or exact code)
  const byCode = employees.find((e) => {
    const code = String(e.employee_code || '').trim();
    const num = code.replace(/\D/g, '').replace(/^0+/, '');
    return code === pin || (num && num === pin.replace(/^0+/, ''));
  });
  if (byCode) return byCode.id;

  // 2. Match device user name from user.dat
  const dn = normName(deviceName);
  if (dn && dn.length >= 3) {
    const byName = employees.find((e) => {
      const full = normName(e.display_name || `${e.first_name || ''} ${e.last_name || ''}`);
      const stripped = normName(e.first_name).replace(/^[a-z](?=[a-z]{3,})/, '');
      return full === dn || stripped === dn || (dn.length >= 4 && (stripped.includes(dn) || dn.includes(stripped)));
    });
    if (byName) return byName.id;
  }
  return '';
}

export const DatOfflineImportModal: React.FC<DatOfflineImportModalProps> = ({
  isOpen,
  onClose,
  organizationId,
  employees,
  defaultShiftId,
  onImportSuccess,
}) => {
  const todayStr = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const monthStartStr = useMemo(() => `${todayStr.slice(0, 7)}-01`, [todayStr]);

  const [attFileName, setAttFileName] = useState('');
  const [userFileName, setUserFileName] = useState('');
  const [rawPunches, setRawPunches] = useState<ParsedPunch[]>([]);
  const [deviceUsers, setDeviceUsers] = useState<Map<string, DeviceUserRecord>>(new Map());
  const [fromDate, setFromDate] = useState(monthStartStr);
  const [toDate, setToDate] = useState(todayStr);
  const [allDates, setAllDates] = useState(false);
  const [pinMappings, setPinMappings] = useState<Record<string, string>>({});
  const [previewTab, setPreviewTab] = useState<'MAPPING' | 'PUNCHES'>('PUNCHES');
  const [previewSearch, setPreviewSearch] = useState('');
  const [hrVerified, setHrVerified] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [resultMsg, setResultMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const recomputeAutoMappings = useCallback(
    (punches: ParsedPunch[], usersMap: Map<string, DeviceUserRecord>) => {
      const uniquePins = Array.from(new Set(punches.map((p) => p.pin)));
      setPinMappings((prev) => {
        const next: Record<string, string> = { ...prev };
        for (const pin of uniquePins) {
          if (!next[pin]) {
            const devName = usersMap.get(pin)?.name;
            const matchedId = autoMatchEmployee(pin, devName, employees);
            if (matchedId) next[pin] = matchedId;
          }
        }
        return next;
      });
    },
    [employees]
  );

  const handleAttFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setResultMsg(null);
    setAttFileName(file.name);
    const text = await file.text();
    const parsed = parseAttlogText(text);
    setRawPunches(parsed);
    recomputeAutoMappings(parsed, deviceUsers);
  };

  const handleUserFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUserFileName(file.name);
    const buf = await file.arrayBuffer();
    const decoded = decodeUserDatBuffer(buf);
    setDeviceUsers(decoded);
    recomputeAutoMappings(rawPunches, decoded);
  };

  const filteredPunches = useMemo(() => {
    if (allDates) return rawPunches;
    return rawPunches.filter((p) => (!fromDate || p.date >= fromDate) && (!toDate || p.date <= toDate));
  }, [rawPunches, allDates, fromDate, toDate]);

  const pinSummaries = useMemo(() => {
    const byPin = new Map<string, { pin: string; count: number; days: Set<string>; deviceName: string }>();
    for (const p of filteredPunches) {
      const cur = byPin.get(p.pin) || {
        pin: p.pin,
        count: 0,
        days: new Set<string>(),
        deviceName: deviceUsers.get(p.pin)?.name || '',
      };
      cur.count++;
      cur.days.add(p.date);
      byPin.set(p.pin, cur);
    }
    return Array.from(byPin.values()).sort((a, b) => a.pin.localeCompare(b.pin, undefined, { numeric: true }));
  }, [filteredPunches, deviceUsers]);

  const mappedPunchCount = useMemo(
    () => filteredPunches.filter((p) => Boolean(pinMappings[p.pin])).length,
    [filteredPunches, pinMappings]
  );

  const employeeById = useMemo(() => {
    const m = new Map<string, DatImportEmployeeOption>();
    employees.forEach((e) => m.set(e.id, e));
    return m;
  }, [employees]);

  // Daily Punch & Timing Preview Rows (Date, Employee Name, Employee ID, Biometric ID, Punch Timings)
  const dailyPreviewRows = useMemo(() => {
    const groups = new Map<string, { date: string; pin: string; punches: ParsedPunch[] }>();
    for (const p of filteredPunches) {
      const k = `${p.date}__${p.pin}`;
      const g = groups.get(k) || { date: p.date, pin: p.pin, punches: [] };
      g.punches.push(p);
      groups.set(k, g);
    }

    const q = previewSearch.trim().toLowerCase();
    const rows = Array.from(groups.values())
      .map((g) => {
        g.punches.sort((a, b) => a.timestamp.localeCompare(b.timestamp));
        const empId = pinMappings[g.pin] || '';
        const emp = empId ? employeeById.get(empId) : undefined;
        const empName = emp
          ? emp.display_name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim()
          : deviceUsers.get(g.pin)?.name || 'Unmapped';
        const empCode = emp?.employee_code || '—';
        const firstIn = g.punches[0]?.time || '—';
        const lastOut = g.punches.length > 1 ? g.punches[g.punches.length - 1].time : '—';
        const allTimings = g.punches.map((p) => p.time.slice(0, 5)).join(', ');
        return {
          key: `${g.date}__${g.pin}`,
          date: g.date,
          pin: g.pin,
          empCode,
          empName,
          isMapped: Boolean(empId),
          firstIn,
          lastOut,
          allTimings,
          punchCount: g.punches.length,
          verifyMode: mapVerifyMode(g.punches[0]?.verifyCode || '1'),
        };
      })
      .filter((r) => {
        if (!q) return true;
        return (
          r.date.includes(q) ||
          r.pin.toLowerCase().includes(q) ||
          r.empCode.toLowerCase().includes(q) ||
          r.empName.toLowerCase().includes(q)
        );
      })
      .sort((a, b) => b.date.localeCompare(a.date) || a.empCode.localeCompare(b.empCode));

    return rows;
  }, [filteredPunches, pinMappings, employeeById, deviceUsers, previewSearch]);

  const handleSyncImport = async () => {
    if (mappedPunchCount === 0) return;
    setIsImporting(true);
    setResultMsg(null);
    try {
      // Resolve shift_id for org if not provided
      let shiftId = defaultShiftId || null;
      if (!shiftId) {
        const { data: sRow } = await supabase
          .from('shifts')
          .select('id')
          .eq('organization_id', organizationId)
          .limit(1)
          .maybeSingle();
        shiftId = sRow?.id || null;
      }

      // Group punches by employee_id + date
      const grouped = new Map<string, ParsedPunch[]>();
      for (const p of filteredPunches) {
        const empId = pinMappings[p.pin];
        if (!empId) continue;
        const k = `${empId}__${p.date}`;
        if (!grouped.has(k)) grouped.set(k, []);
        grouped.get(k)!.push(p);
      }

      const punchRows: any[] = [];
      const dailyRows: any[] = [];
      const datesInBatch = Array.from(new Set(filteredPunches.map((p) => p.date))).sort();
      const minDate = datesInBatch[0];
      const maxDate = datesInBatch[datesInBatch.length - 1];

      for (const [k, list] of grouped.entries()) {
        const [empId, dateStr] = k.split('__');
        list.sort((a, b) => a.timestamp.localeCompare(b.timestamp));

        // Deduplicate <2 min double-punches
        const deduped: ParsedPunch[] = [];
        for (const p of list) {
          if (deduped.length === 0) deduped.push(p);
          else {
            const prevMs = new Date(`${deduped[deduped.length - 1].timestamp.replace(' ', 'T')}+05:30`).getTime();
            const curMs = new Date(`${p.timestamp.replace(' ', 'T')}+05:30`).getTime();
            if (curMs - prevMs > 120000) deduped.push(p);
          }
        }

        deduped.forEach((p, idx) => {
          const punchType = idx === 0 ? 'CHECK_IN' : idx === deduped.length - 1 ? 'CHECK_OUT' : 'AUTO';
          punchRows.push({
            organization_id: organizationId,
            employee_id: empId,
            punch_time: `${p.timestamp.replace(' ', 'T')}+05:30`,
            punch_type: punchType,
            verification_mode: mapVerifyMode(p.verifyCode),
            is_processed: true,
            punch_source: 'BIOMETRIC_OFFLINE_DAT',
            idempotency_key: `DAT_${organizationId}_${empId}_${p.timestamp.replace(/[^0-9]/g, '')}`,
            attendance_date: dateStr,
          });
        });

        const firstIn = deduped[0];
        const lastOut = deduped.length > 1 ? deduped[deduped.length - 1] : null;
        const inIso = `${firstIn.timestamp.replace(' ', 'T')}+05:30`;
        const outIso = lastOut ? `${lastOut.timestamp.replace(' ', 'T')}+05:30` : null;
        const workMins = outIso
          ? Math.max(0, Math.round((new Date(outIso).getTime() - new Date(inIso).getTime()) / 60000))
          : 0;

        let status: 'PRESENT' | 'HALF_DAY' | 'MISSED_PUNCH' = 'PRESENT';
        let payable = 1.0;
        if (!lastOut) {
          status = dateStr === todayStr ? 'PRESENT' : 'MISSED_PUNCH';
          payable = dateStr === todayStr ? 1.0 : 0.5;
        } else if (workMins < 240) {
          status = 'HALF_DAY';
          payable = 0.5;
        }

        dailyRows.push({
          organization_id: organizationId,
          employee_id: empId,
          shift_id: shiftId,
          attendance_date: dateStr,
          first_check_in: inIso,
          last_check_out: outIso,
          total_work_minutes: workMins,
          break_minutes: 0,
          overtime_minutes: lastOut && workMins > 540 ? workMins - 540 : 0,
          status,
          payable_status: payable,
          is_regularized: false,
          check_in_location_name: 'Biometric Offline (.DAT)',
          check_out_location_name: lastOut ? 'Biometric Offline (.DAT)' : null,
          gross_presence_minutes: workMins,
          net_payable_minutes: workMins,
          current_work_state: lastOut ? 'CHECKED_OUT' : 'WORKING',
        });
      }

      if (minDate && maxDate) {
        const mappedEmpIds = Array.from(new Set(dailyRows.map((r) => r.employee_id)));
        await supabase
          .from('attendance_punches')
          .delete()
          .eq('organization_id', organizationId)
          .eq('punch_source', 'BIOMETRIC_OFFLINE_DAT')
          .in('employee_id', mappedEmpIds)
          .gte('attendance_date', minDate)
          .lte('attendance_date', maxDate);
      }

      for (let i = 0; i < punchRows.length; i += 200) {
        const { error: pErr } = await supabase.from('attendance_punches').insert(punchRows.slice(i, i + 200));
        if (pErr) throw pErr;
      }

      for (let i = 0; i < dailyRows.length; i += 200) {
        const { error: dErr } = await supabase
          .from('attendance_daily')
          .upsert(dailyRows.slice(i, i + 200), { onConflict: 'employee_id,attendance_date' });
        if (dErr) throw dErr;
      }

      setResultMsg({
        type: 'success',
        text: `Synced ${punchRows.length} punches across ${dailyRows.length} daily attendance records successfully.`,
      });
      onImportSuccess?.();
    } catch (err: any) {
      setResultMsg({
        type: 'error',
        text: err?.message || 'Failed to sync .DAT attendance records.',
      });
    } finally {
      setIsImporting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 bg-[#07563D] text-white flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-white/15 rounded-xl">
              <FileCode2 className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold">Universal Biometric .DAT Offline Import</h3>
              <p className="text-xs text-emerald-100">
                Backup sync for eSSL / ZKTeco USB exports (*_attlog.dat & optional user.dat)
              </p>
            </div>
          </div>
          <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-white/15 transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="flex flex-col gap-2 p-4 rounded-xl border-2 border-dashed border-emerald-300 bg-emerald-50/50 hover:bg-emerald-50 cursor-pointer transition-colors">
              <div className="flex items-center gap-2 text-sm font-bold text-emerald-950">
                <Upload className="w-4 h-4 text-emerald-700" />
                1. Attendance Log File (*_attlog.dat) *
              </div>
              <span className="text-xs text-slate-600">
                {attFileName ? `Selected: ${attFileName} (${rawPunches.length.toLocaleString()} punches)` : 'Click to select *_attlog.dat from USB export'}
              </span>
              <input type="file" accept=".dat,.txt,.log" className="hidden" onChange={handleAttFileChange} />
            </label>

            <label className="flex flex-col gap-2 p-4 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50/70 hover:bg-slate-100/70 cursor-pointer transition-colors">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <Users className="w-4 h-4 text-slate-600" />
                2. Device User File (user.dat — Optional)
              </div>
              <span className="text-xs text-slate-600">
                {userFileName ? `Selected: ${userFileName} (${deviceUsers.size} device users)` : 'Helps auto-match biometric PINs to employee names'}
              </span>
              <input type="file" accept=".dat" className="hidden" onChange={handleUserFileChange} />
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-4 p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs">
            <div className="flex items-center gap-2 font-semibold text-slate-700">
              <Calendar className="w-4 h-4 text-emerald-700" />
              Date Range:
            </div>
            <label className="flex items-center gap-1.5 cursor-pointer font-medium text-slate-700">
              <input
                type="checkbox"
                checked={allDates}
                onChange={(e) => setAllDates(e.target.checked)}
                className="rounded border-slate-300 text-emerald-700"
              />
              All Dates in File
            </label>
            {!allDates && (
              <>
                <input
                  type="date"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800"
                />
                <span className="text-slate-500">to</span>
                <input
                  type="date"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                  className="px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-800"
                />
              </>
            )}
            <div className="ml-auto flex items-center gap-3 font-semibold text-slate-700">
              <span>Filtered Punches: <strong className="text-emerald-800">{filteredPunches.length.toLocaleString()}</strong></span>
              <span>Mapped Ready: <strong className="text-emerald-800">{mappedPunchCount.toLocaleString()}</strong></span>
            </div>
          </div>

          {resultMsg && (
            <div
              className={`p-3.5 rounded-xl border text-xs font-medium flex items-center gap-2.5 ${
                resultMsg.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              {resultMsg.type === 'success' ? <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" /> : <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />}
              <span>{resultMsg.text}</span>
            </div>
          )}

          {pinSummaries.length > 0 && (
            <div className="space-y-3">
              {/* Preview Tabs + Search */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 p-1 border border-slate-200">
                  <button
                    type="button"
                    onClick={() => setPreviewTab('PUNCHES')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      previewTab === 'PUNCHES' ? 'bg-white text-emerald-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Punch &amp; Date Preview ({dailyPreviewRows.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewTab('MAPPING')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      previewTab === 'MAPPING' ? 'bg-white text-emerald-900 shadow-2xs' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Biometric ID Mapping ({pinSummaries.length})
                  </button>
                </div>

                {previewTab === 'PUNCHES' && (
                  <input
                    type="text"
                    value={previewSearch}
                    onChange={(e) => setPreviewSearch(e.target.value)}
                    placeholder="Filter by date, name, emp ID, or biometric ID..."
                    className="px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs text-slate-800 w-72"
                  />
                )}
              </div>

              {previewTab === 'PUNCHES' ? (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-700 sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2.5 font-bold">Date</th>
                          <th className="px-3 py-2.5 font-bold">Employee ID</th>
                          <th className="px-3 py-2.5 font-bold">Employee Name</th>
                          <th className="px-3 py-2.5 font-bold">Biometric ID</th>
                          <th className="px-3 py-2.5 font-bold">First In</th>
                          <th className="px-3 py-2.5 font-bold">Last Out</th>
                          <th className="px-3 py-2.5 font-bold">All Punch Timings</th>
                          <th className="px-3 py-2.5 font-bold">Mode</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {dailyPreviewRows.slice(0, 300).map((row) => (
                          <tr key={row.key} className={row.isMapped ? 'bg-white' : 'bg-amber-50/50'}>
                            <td className="px-3 py-2 font-mono text-slate-800 whitespace-nowrap">{row.date}</td>
                            <td className="px-3 py-2 font-mono font-semibold text-emerald-900 whitespace-nowrap">{row.empCode}</td>
                            <td className="px-3 py-2 font-semibold text-slate-900">{row.empName}</td>
                            <td className="px-3 py-2 font-mono text-slate-700">{row.pin}</td>
                            <td className="px-3 py-2 font-mono font-bold text-emerald-700">{row.firstIn}</td>
                            <td className="px-3 py-2 font-mono font-bold text-blue-700">{row.lastOut}</td>
                            <td className="px-3 py-2 font-mono text-[11px] text-slate-600">{row.allTimings}</td>
                            <td className="px-3 py-2 text-[11px] font-semibold text-slate-600">{row.verifyMode}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {dailyPreviewRows.length > 300 && (
                    <div className="px-3 py-1.5 bg-slate-50 border-t border-slate-200 text-[11px] text-slate-500">
                      Showing first 300 of {dailyPreviewRows.length} daily rows (all {mappedPunchCount.toLocaleString()} mapped punches will sync).
                    </div>
                  )}
                </div>
              ) : (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="max-h-72 overflow-y-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-slate-100 text-slate-700 sticky top-0 z-10">
                        <tr>
                          <th className="px-3 py-2.5 font-bold">Biometric ID</th>
                          <th className="px-3 py-2.5 font-bold">Device Name</th>
                          <th className="px-3 py-2.5 font-bold">Days</th>
                          <th className="px-3 py-2.5 font-bold">Punches</th>
                          <th className="px-3 py-2.5 font-bold">Mapped HRMS Employee</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {pinSummaries.map((row) => (
                          <tr key={row.pin} className={pinMappings[row.pin] ? 'bg-white' : 'bg-amber-50/40'}>
                            <td className="px-3 py-2 font-mono font-semibold text-slate-800">{row.pin}</td>
                            <td className="px-3 py-2 text-slate-700">{row.deviceName || '—'}</td>
                            <td className="px-3 py-2 text-slate-600">{row.days.size}</td>
                            <td className="px-3 py-2 text-slate-600">{row.count}</td>
                            <td className="px-3 py-2">
                              <select
                                value={pinMappings[row.pin] || ''}
                                onChange={(e) => setPinMappings((prev) => ({ ...prev, [row.pin]: e.target.value }))}
                                className="w-full px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-800 text-xs"
                              >
                                <option value="">-- Skip / Unmapped --</option>
                                {employees.map((emp) => (
                                  <option key={emp.id} value={emp.id}>
                                    {emp.employee_code ? `${emp.employee_code} — ` : ''}
                                    {emp.display_name || `${emp.first_name || ''} ${emp.last_name || ''}`.trim()}
                                  </option>
                                ))}
                              </select>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* HR Verification Confirmation */}
              <label className="flex items-center gap-2.5 p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 text-xs font-semibold text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={hrVerified}
                  onChange={(e) => setHrVerified(e.target.checked)}
                  className="rounded border-emerald-400 text-emerald-700 focus:ring-emerald-600"
                />
                <span>
                  HR Verified: I have reviewed the Date, Employee ID, Employee Name, Biometric ID, and Punch Timings above and approve importing &amp; syncing them.
                </span>
              </label>
            </div>
          )}
        </div>

        <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
          <span className="text-xs text-slate-500">
            Double-punches within 2 minutes are automatically deduplicated.
          </span>
          <div className="flex items-center gap-2.5">
            <Button variant="outline" size="sm" onClick={onClose} disabled={isImporting}>
              Close
            </Button>
            <Button
              size="sm"
              onClick={handleSyncImport}
              disabled={isImporting || mappedPunchCount === 0 || !hrVerified}
              leftIcon={isImporting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Database className="w-3.5 h-3.5" />}
              className="bg-[#07563D] hover:bg-[#064e37] font-bold"
            >
              {isImporting ? 'Importing & Syncing...' : `Finalize & Sync ${mappedPunchCount.toLocaleString()} Punches`}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
