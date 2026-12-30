import React, { useEffect, useState } from 'react';
import { useToast } from '../../../components/ui/Toast';
import { LETTER_TYPE_OPTIONS } from '../../../services/letters/letterTemplateService';
import {
  IssuedLetterRecord,
  LetterAuditLogRow,
  issuedLettersService,
} from '../../../services/letters/issuedLettersService';
import { escHtml } from '../../../services/letters/hrLetterStudioEngine';
import { X, Search, Eye, Ban, History, FileCheck2 } from 'lucide-react';

interface IssuedLettersPanelProps {
  orgId: string;
  onClose: () => void;
}

export const IssuedLettersPanel: React.FC<IssuedLettersPanelProps> = ({ orgId, onClose }) => {
  const { showToast } = useToast();
  const [rows, setRows] = useState<IssuedLetterRecord[]>([]);
  const [fromDb, setFromDb] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [auditOpenId, setAuditOpenId] = useState<string | null>(null);
  const [auditRows, setAuditRows] = useState<LetterAuditLogRow[]>([]);

  const load = async () => {
    const res = await issuedLettersService.fetchAll(orgId, {
      letterType: typeFilter,
      status: statusFilter,
      search,
    });
    setRows(res.rows);
    setFromDb(res.fromDb);
  };

  useEffect(() => {
    load();
  }, [orgId, typeFilter, statusFilter, search]);

  const handleViewSnapshot = (r: IssuedLetterRecord) => {
    const lh = r.snapshot_letterhead || {};
    const popup = window.open('', '_blank', 'width=900,height=1000');
    if (!popup) {
      showToast('Allow popups to view the issued letter snapshot.', 'error');
      return;
    }
    popup.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>${escHtml(r.ref_no)}</title>
<style>
  @page { size: A4; margin: 12mm 16mm 14mm; }
  body { margin: 0; font: 10.5pt/1.52 Calibri, "Segoe UI", system-ui, sans-serif; color: #111; }
  .head { border-bottom: 3px solid ${escHtml(lh.accent || '#07563D')}; padding-bottom: 8px; margin-bottom: 14px; }
  .head strong { font-size: 15pt; color: ${escHtml(lh.accent || '#07563D')}; }
  .revoked { background: #fee2e2; color: #991b1b; border: 1px solid #fca5a5; padding: 8px 12px; font-weight: bold; margin-bottom: 12px; }
  .ls-split { display:flex; justify-content:space-between; }
  .ls-salary { width:100%; border-collapse:collapse; margin-top:6px; }
  .ls-salary th, .ls-salary td { border:1px solid #94a3b8; padding:4px 8px; text-align:right; }
  .ls-salary th:first-child, .ls-salary td:first-child { text-align:left; }
  .ls-sign, .ls-accept, .ls-salary { break-inside:avoid; }
</style></head><body>
${r.status === 'REVOKED' ? `<div class="revoked">REVOKED — ${escHtml(r.revoked_reason || '')}</div>` : ''}
<div class="head"><strong>${escHtml(lh.company_name || 'Organization')}</strong><br><small>Ref: ${escHtml(r.ref_no)}</small></div>
<div>${r.snapshot_html}</div>
</body></html>`);
    popup.document.close();
  };

  const handleRevoke = async (r: IssuedLetterRecord) => {
    const reason = window.prompt(`Enter reason to REVOKE letter ${r.ref_no} (issued letters are never deleted):`);
    if (!reason || !reason.trim()) return;
    const res = await issuedLettersService.revoke(r.id, orgId, reason);
    if (!res.ok) {
      showToast(res.error || 'Could not revoke letter.', 'error');
      return;
    }
    showToast(`Letter ${r.ref_no} revoked and logged.`);
    await load();
  };

  const handleShowAudit = async (r: IssuedLetterRecord) => {
    if (auditOpenId === r.id) {
      setAuditOpenId(null);
      return;
    }
    const logs = await issuedLettersService.fetchAuditLogs(r.id, orgId);
    setAuditRows(logs);
    setAuditOpenId(r.id);
  };

  return (
    <div className="fixed inset-0 z-[95] bg-slate-900/70 flex items-center justify-center p-4">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden">
        <div className="h-12 bg-[#07563D] text-white px-4 flex items-center justify-between shrink-0">
          <div className="flex items-center gap-2 text-sm font-extrabold">
            <FileCheck2 className="w-4 h-4 text-emerald-200" />
            <span>Issued Letters Register (Immutable Snapshots)</span>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 hover:bg-white/15 rounded-lg">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 flex-1 overflow-y-auto space-y-3 text-xs">
          {!fromDb && (
            <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900">
              Run <code>supabase/migrations/20261230_letter_studio_phase3_numbering_and_issued.sql</code> in Supabase SQL Editor to activate atomic numbering, immutable snapshots, and audit logs.
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search ref no, employee name, or ID..."
                className="w-full pl-8 pr-3 py-1.5 border border-slate-300 rounded-lg"
              />
            </div>
            <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white">
              <option value="ALL">All Types</option>
              {LETTER_TYPE_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 border border-slate-300 rounded-lg bg-white">
              <option value="ALL">All Statuses</option>
              {['ISSUED', 'ACCEPTED', 'DECLINED', 'ACKNOWLEDGED', 'REVOKED'].map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          </div>

          {rows.length === 0 ? (
            <div className="text-center py-10 text-slate-500">
              No issued letters yet. Complete all fields in Letter Studio and click <strong>Issue Snapshot</strong>.
            </div>
          ) : (
            <div className="space-y-2">
              {rows.map((r) => (
                <div key={r.id} className="p-3 rounded-xl border border-slate-200 bg-white space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-bold text-slate-900">{r.ref_no}</span>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">{r.letter_type}</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                          r.status === 'REVOKED' || r.status === 'DECLINED'
                            ? 'bg-red-50 text-red-700'
                            : r.status === 'ACCEPTED' || r.status === 'ACKNOWLEDGED'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-blue-50 text-blue-700'
                        }`}>
                          {r.status}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 mt-0.5">
                        {r.employee_code} — <strong>{r.employee_name}</strong> • Issued {new Date(r.issued_at || r.created_at).toLocaleDateString('en-IN')}
                        {r.revoked_reason && <span className="text-red-600 ml-2">• Revoked: {r.revoked_reason}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button type="button" onClick={() => handleViewSnapshot(r)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold">
                        <Eye className="w-3.5 h-3.5" /> View
                      </button>
                      <button type="button" onClick={() => handleShowAudit(r)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 font-semibold">
                        <History className="w-3.5 h-3.5" /> Audit
                      </button>
                      {r.status !== 'REVOKED' && (
                        <button type="button" onClick={() => handleRevoke(r)} className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-red-200 text-red-700 hover:bg-red-50 font-semibold">
                          <Ban className="w-3.5 h-3.5" /> Revoke
                        </button>
                      )}
                    </div>
                  </div>
                  {auditOpenId === r.id && (
                    <div className="pt-2 border-t border-slate-100 space-y-1 text-[11px]">
                      {auditRows.length === 0 ? (
                        <div className="text-slate-400">No audit entries recorded.</div>
                      ) : (
                        auditRows.map((a) => (
                          <div key={a.id} className="flex justify-between text-slate-600">
                            <span><strong>{a.action}</strong> by {a.actor_name}{a.comment ? ` — ${a.comment}` : ''}</span>
                            <span className="text-slate-400">{new Date(a.created_at).toLocaleString('en-IN')}</span>
                          </div>
                        ))
                      )}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
