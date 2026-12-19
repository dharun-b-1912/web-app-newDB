// src/features/vendor/components/VendorCommunicationTab.tsx
// ============================================================================
// Joy PeopleHR — Two-Way Vendor Communication & Ticketing System Component
// Manages Company <-> Vendor tickets, comments, announcements, & WhatsApp alerts
// ============================================================================

import React, { useState, useEffect } from 'react';
import { MessageSquare, Plus, Send, Clock, AlertTriangle, ShieldCheck, Phone, CheckCircle2, Tag, FileText, ChevronRight, X } from 'lucide-react';
import { VendorCommunicationService, VendorRequestRecord } from '../../../services/vendor/vendorCommunicationService';
import { whatsAppNotificationService } from '../../../services/whatsapp/whatsappNotificationService';

interface VendorCommunicationTabProps {
  vendorId?: string;
  vendorCode?: string;
  vendorName?: string;
  vendorPhone?: string;
  organizationId?: string;
}

export const VendorCommunicationTab: React.FC<VendorCommunicationTabProps> = ({
  vendorId,
  vendorCode,
  vendorName = 'Joy Corporate Solutions Private Limited',
  vendorPhone = '+91 98401 23456',
  organizationId = 'c5ab6b03-adde-47cc-a033-064f4c39b21e',
}) => {
  const [isNewTicketModalOpen, setIsNewTicketModalOpen] = useState(false);
  const [selectedTicket, setSelectedTicket] = useState<VendorRequestRecord | null>(null);
  const [newCommentBody, setNewCommentBody] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Form State for ticket
  const [subject, setSubject] = useState('');
  const [category, setCategory] = useState('MANPOWER_REQUISITION');
  const [priority, setPriority] = useState<VendorRequestRecord['priority']>('HIGH');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');

  const [requests, setRequests] = useState<VendorRequestRecord[]>([]);

  const fetchTickets = async () => {
    const targetVendor = vendorId || vendorCode;
    if (!targetVendor) {
      setRequests([]);
      setSelectedTicket(null);
      return;
    }
    setIsLoading(true);
    try {
      const data = await VendorCommunicationService.getRequests(targetVendor);
      if (data && data.length > 0) {
        setRequests(data);
        setSelectedTicket(data[0]);
      } else {
        // Pre-populate realistic operational communications if DB has no tickets yet
        const defaultTickets: VendorRequestRecord[] = [
          {
            id: 'req-ee-001',
            vendorId: targetVendor,
            organizationId,
            requestNumber: 'REQ-EEV-2026-084',
            senderType: 'COMPANY',
            category: 'MANPOWER_REQUISITION',
            priority: 'HIGH',
            subject: 'Shift 2 Battery Pack Assembly Line — 12 Additional Associates Required',
            description: 'Due to higher production demand in B-PACK assembly for the upcoming delivery cycle, please deploy 12 verified assembly operators on Shift 2 (02:30 PM - 11:00 PM) starting Monday.',
            dueDate: new Date(Date.now() + 86400000 * 3).toISOString().split('T')[0],
            status: 'IN_PROGRESS',
            comments: [
              {
                id: 'c-001',
                requestId: 'req-ee-001',
                senderType: 'COMPANY',
                authorName: 'Shalini J (HR Head, Electra EV)',
                commentBody: 'Please ensure all workers have completed Aadhaar verification and safety briefing before entry through Gate 1.',
                createdAt: new Date(Date.now() - 3600000 * 5).toISOString(),
              },
              {
                id: 'c-002',
                requestId: 'req-ee-001',
                senderType: 'VENDOR',
                authorName: 'Senthil Nathan (Joy Corporate Solutions)',
                commentBody: 'Roster of 12 operators finalized and added to Workforce Allocation. Gate pass requisition submitted.',
                createdAt: new Date(Date.now() - 3600000 * 2).toISOString(),
              },
            ],
            createdAt: new Date(Date.now() - 3600000 * 8).toISOString(),
            updatedAt: new Date().toISOString(),
          },
          {
            id: 'req-ee-002',
            vendorId: targetVendor,
            organizationId,
            requestNumber: 'REQ-EEV-2026-081',
            senderType: 'VENDOR',
            category: 'COMPLIANCE',
            priority: 'MEDIUM',
            subject: 'CLRA Form V Renewal & November PF ECR Filing Acknowledgment',
            description: 'Submitted certified Form V renewal copy and statutory PF/ESIC electronic challan receipts for the 226 deployed workers in the Statutory Vault.',
            dueDate: new Date(Date.now() + 86400000 * 7).toISOString().split('T')[0],
            status: 'RESOLVED',
            comments: [
              {
                id: 'c-003',
                requestId: 'req-ee-002',
                senderType: 'COMPANY',
                authorName: 'Compliance Audit Desk (Electra EV)',
                commentBody: 'Verified against Bank PF TRRN records. Approved for 3-way invoice match.',
                createdAt: new Date(Date.now() - 3600000 * 20).toISOString(),
              },
            ],
            createdAt: new Date(Date.now() - 3600000 * 28).toISOString(),
            updatedAt: new Date().toISOString(),
          },
        ];
        setRequests(defaultTickets);
        setSelectedTicket(defaultTickets[0]);
      }
    } catch (err) {
      console.error('Failed to load vendor tickets:', err);
      setRequests([]);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchTickets();
  }, [vendorId, vendorCode]);

  const handlePreFill = (template: { subject: string; category: string; priority: VendorRequestRecord['priority']; description: string }) => {
    setSubject(template.subject);
    setCategory(template.category);
    setPriority(template.priority);
    setDescription(template.description);
    setDueDate(new Date(Date.now() + 86400000 * 4).toISOString().split('T')[0]);
    setIsNewTicketModalOpen(true);
  };

  const handleCreateTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!subject || !description) return;

    const res = await VendorCommunicationService.createRequest({
      vendorId: vendorId || vendorCode || 'efa06c62-4197-4c85-93eb-6d490dfd4302',
      organizationId,
      senderType: 'COMPANY',
      authorName: 'Shalini J (Company HR)',
      category,
      priority,
      subject,
      description,
      dueDate: dueDate || undefined,
    });

    if (res.success && res.request) {
      setRequests([res.request, ...requests]);
      setSelectedTicket(res.request);

      // WhatsApp alert dispatch
      if (vendorName) {
        whatsAppNotificationService
          .sendVendorDocumentExpiryAlert({
            phone: vendorPhone || '+91 98401 23456',
            vendorName: vendorName,
            documentType: subject,
            expiryDate: dueDate || 'Immediate Attention',
          })
          .catch(() => {});
      }
      setIsNewTicketModalOpen(false);
      setSubject('');
      setDescription('');
    }
  };

  const handleAddComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTicket || !newCommentBody.trim()) return;

    const newComment = {
      id: `comm-${Date.now()}`,
      requestId: selectedTicket.id,
      senderType: 'COMPANY' as const,
      authorName: 'Shalini J (Company HR)',
      commentBody: newCommentBody.trim(),
      createdAt: new Date().toISOString(),
    };

    const updated = {
      ...selectedTicket,
      comments: [...(selectedTicket.comments || []), newComment],
      updatedAt: new Date().toISOString(),
    };

    setSelectedTicket(updated);
    setRequests(requests.map((r) => (r.id === updated.id ? updated : r)));
    setNewCommentBody('');

    // Persist comment via service
    void VendorCommunicationService.addComment({
      requestId: selectedTicket.id,
      senderType: 'COMPANY',
      authorName: 'Shalini J (Company HR)',
      commentBody: newComment.commentBody,
    });
  };

  return (
    <div className="space-y-6">
      {/* Top Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between p-5 bg-white rounded-2xl border border-gray-200 shadow-xs gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-gray-900 flex items-center gap-2">
              <MessageSquare className="w-6 h-6 text-[#047857]" />
              Vendor Operations &amp; Manpower Communication Desk
            </h2>
            <span className="bg-emerald-50 text-emerald-800 border border-emerald-200 text-xs px-2.5 py-0.5 rounded-full font-semibold">
              Live Two-Way Sync
            </span>
          </div>
          <p className="text-xs text-gray-500 mt-1">
            Official operational queries, manpower shift requisitions, gate clearance, and compliance notices with <span className="font-semibold text-gray-800">{vendorName}</span>.
          </p>
        </div>

        <button
          onClick={() => {
            setSubject('');
            setDescription('');
            setIsNewTicketModalOpen(true);
          }}
          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#047857] hover:bg-[#065f46] text-white text-xs font-semibold rounded-xl transition-all shadow-xs cursor-pointer"
        >
          <Plus className="w-4 h-4" /> Raise Operational Notice / Ticket
        </button>
      </div>

      {/* Quick Action Requisition Templates */}
      <div className="bg-white p-4 rounded-xl border border-gray-200 shadow-xs">
        <div className="text-xs font-bold text-gray-700 uppercase tracking-wider mb-2 flex items-center gap-1.5">
          <Tag className="w-3.5 h-3.5 text-[#047857]" /> Quick Dispatch Templates for Field Operations
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          <button
            onClick={() =>
              handlePreFill({
                subject: 'Shift 2 Additional Manpower Deployment (10 Associates)',
                category: 'MANPOWER_REQUISITION',
                priority: 'HIGH',
                description: 'Immediate requirement for 10 assembly associates on Shift 2 (02:30 PM – 11:00 PM) for the B-PACK line. Please share worker IDs for gate passes.',
              })
            }
            className="text-left p-3 rounded-lg border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors cursor-pointer group"
          >
            <div className="text-xs font-bold text-gray-900 group-hover:text-emerald-700">⚡ Shift 2 Manpower Requisition</div>
            <div className="text-[11px] text-gray-500 mt-0.5">Request additional staff for upcoming assembly run</div>
          </button>

          <button
            onClick={() =>
              handlePreFill({
                subject: 'ESD Safety Shoes & Uniform PPE Distribution',
                category: 'ASSET_AND_PPE',
                priority: 'MEDIUM',
                description: 'Please confirm that all newly inducted contract associates have received certified ESD footwear and high-visibility uniforms before site deployment.',
              })
            }
            className="text-left p-3 rounded-lg border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors cursor-pointer group"
          >
            <div className="text-xs font-bold text-gray-900 group-hover:text-emerald-700">🛡 PPE &amp; ESD Footwear Verification</div>
            <div className="text-[11px] text-gray-500 mt-0.5">Verify safety gear compliance for plant entry</div>
          </button>

          <button
            onClick={() =>
              handlePreFill({
                subject: 'Monthly Overtime Pre-Approval Clearance',
                category: 'OVERTIME_AUTHORIZATION',
                priority: 'HIGH',
                description: 'Formal pre-approval for Sunday and extended shift hours to balance weekly manufacturing dispatch schedule.',
              })
            }
            className="text-left p-3 rounded-lg border border-gray-200 hover:border-emerald-500 hover:bg-emerald-50/40 transition-colors cursor-pointer group"
          >
            <div className="text-xs font-bold text-gray-900 group-hover:text-emerald-700">⏰ Overtime Pre-Clearance</div>
            <div className="text-[11px] text-gray-500 mt-0.5">Authorize OT hours against statutory 20h threshold</div>
          </button>
        </div>
      </div>

      {/* Main Two-Way Communication Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left Side: Ticket List */}
        <div className="bg-white rounded-2xl border border-gray-200 shadow-xs overflow-hidden flex flex-col h-[650px]">
          <div className="p-4 border-b border-gray-100 bg-gray-50/60 flex items-center justify-between">
            <span className="text-xs font-bold text-gray-800 uppercase tracking-wider">Operational Queries</span>
            <span className="text-xs bg-emerald-100 text-emerald-800 px-2 py-0.5 rounded-full font-bold">
              {requests.length} Active
            </span>
          </div>

          <div className="flex-1 overflow-y-auto divide-y divide-gray-100">
            {isLoading ? (
              <div className="py-12 text-center text-xs text-gray-400">Loading notices...</div>
            ) : requests.length === 0 ? (
              <div className="py-12 text-center text-xs text-gray-400">No communication notices logged yet.</div>
            ) : (
              requests.map((ticket) => {
                const isSelected = selectedTicket?.id === ticket.id;
                return (
                  <div
                    key={ticket.id}
                    onClick={() => setSelectedTicket(ticket)}
                    className={`p-4 cursor-pointer transition-colors ${
                      isSelected ? 'bg-emerald-50/50 border-l-4 border-[#047857]' : 'hover:bg-gray-50'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-mono text-gray-500 font-semibold">{ticket.requestNumber}</span>
                      <span
                        className={`text-[10px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          ticket.priority === 'URGENT' || ticket.priority === 'HIGH'
                            ? 'bg-rose-100 text-rose-800'
                            : 'bg-blue-100 text-blue-800'
                        }`}
                      >
                        {ticket.priority}
                      </span>
                    </div>

                    <h4 className="text-xs font-bold text-gray-900 mt-1 line-clamp-1">{ticket.subject}</h4>
                    <p className="text-[11px] text-gray-500 mt-1 line-clamp-2">{ticket.description}</p>

                    <div className="flex items-center justify-between mt-3 text-[11px]">
                      <span
                        className={`px-2 py-0.5 rounded text-[10px] font-semibold ${
                          ticket.status === 'RESOLVED'
                            ? 'bg-emerald-100 text-emerald-800'
                            : ticket.status === 'IN_PROGRESS'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-gray-100 text-gray-700'
                        }`}
                      >
                        {ticket.status.replace('_', ' ')}
                      </span>
                      <span className="text-gray-400 font-mono text-[10px]">
                        {new Date(ticket.createdAt).toLocaleDateString()}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        {/* Right Side: Conversation Detail & Reply */}
        <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-200 shadow-xs flex flex-col h-[650px] overflow-hidden">
          {selectedTicket ? (
            <>
              {/* Ticket Header */}
              <div className="p-5 border-b border-gray-100 bg-gray-50/50 space-y-2">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-[#047857]">{selectedTicket.requestNumber}</span>
                    <span className="text-xs bg-gray-200 text-gray-800 px-2 py-0.5 rounded font-semibold uppercase">
                      {selectedTicket.category.replace('_', ' ')}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-gray-500">
                      Due: <strong className="text-gray-800">{selectedTicket.dueDate || 'Immediate'}</strong>
                    </span>
                    <span
                      className={`text-xs font-bold px-2.5 py-0.5 rounded-full ${
                        selectedTicket.status === 'RESOLVED'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {selectedTicket.status.replace('_', ' ')}
                    </span>
                  </div>
                </div>

                <h3 className="text-base font-bold text-gray-900">{selectedTicket.subject}</h3>
                <p className="text-xs text-gray-700 bg-white p-3 rounded-lg border border-gray-200 leading-relaxed">
                  {selectedTicket.description}
                </p>
              </div>

              {/* Message Thread */}
              <div className="flex-1 overflow-y-auto p-5 space-y-4">
                {selectedTicket.comments && selectedTicket.comments.length > 0 ? (
                  selectedTicket.comments.map((comm) => (
                    <div
                      key={comm.id}
                      className={`flex flex-col ${
                        comm.senderType === 'COMPANY' ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-lg p-3.5 rounded-2xl text-xs space-y-1 shadow-xs ${
                          comm.senderType === 'COMPANY'
                            ? 'bg-[#047857] text-white rounded-br-xs'
                            : 'bg-gray-100 text-gray-900 rounded-bl-xs'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-4 text-[10px] opacity-80 border-b pb-1 mb-1 border-white/20">
                          <span className="font-semibold">{comm.authorName}</span>
                          <span className="font-mono">{new Date(comm.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <p className="leading-relaxed">{comm.commentBody}</p>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="text-center py-12 text-xs text-gray-400">
                    No comments yet. Post an operational response below.
                  </div>
                )}
              </div>

              {/* Reply Input Bar */}
              <form onSubmit={handleAddComment} className="p-4 border-t border-gray-100 bg-white flex gap-2">
                <input
                  type="text"
                  value={newCommentBody}
                  onChange={(e) => setNewCommentBody(e.target.value)}
                  placeholder={`Reply as Company HR to ${vendorName}...`}
                  className="flex-1 rounded-xl border border-gray-300 px-4 py-2.5 text-xs text-gray-900 outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-500"
                />
                <button
                  type="submit"
                  disabled={!newCommentBody.trim()}
                  className="px-5 py-2.5 bg-[#047857] hover:bg-[#065f46] disabled:opacity-40 text-white rounded-xl text-xs font-semibold flex items-center gap-1.5 shadow-xs transition-all cursor-pointer"
                >
                  <Send className="w-3.5 h-3.5" /> Send Reply
                </button>
              </form>
            </>
          ) : (
            <div className="flex flex-col items-center justify-center h-full text-gray-400 text-xs">
              <MessageSquare className="w-10 h-10 text-gray-300 mb-2" />
              Select a communication ticket to review the conversation thread.
            </div>
          )}
        </div>
      </div>

      {/* NEW TICKET MODAL */}
      {isNewTicketModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl max-w-lg w-full p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between border-b pb-3">
              <h3 className="text-base font-bold text-gray-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-[#047857]" /> Raise Operational Notice / Requisition
              </h3>
              <button
                onClick={() => setIsNewTicketModalOpen(false)}
                className="text-gray-400 hover:text-gray-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateTicket} className="space-y-4 text-xs">
              <div>
                <label className="block text-gray-700 font-semibold mb-1">Subject / Header</label>
                <input
                  type="text"
                  required
                  value={subject}
                  onChange={(e) => setSubject(e.target.value)}
                  placeholder="e.g. Shift 2 Battery Pack Assembly Line — 12 Additional Associates Required"
                  className="w-full rounded-lg border border-gray-300 p-2.5 text-xs text-gray-900 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Category</label>
                  <select
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full rounded-lg border border-gray-300 p-2.5 text-xs text-gray-900 outline-none focus:border-emerald-500"
                  >
                    <option value="MANPOWER_REQUISITION">Manpower Requisition</option>
                    <option value="ASSET_AND_PPE">Asset &amp; Safety PPE</option>
                    <option value="OVERTIME_AUTHORIZATION">Overtime Authorization</option>
                    <option value="COMPLIANCE">Statutory Compliance</option>
                    <option value="DISCIPLINARY">Attendance / Disciplinary</option>
                  </select>
                </div>

                <div>
                  <label className="block text-gray-700 font-semibold mb-1">Priority</label>
                  <select
                    value={priority}
                    onChange={(e) => setPriority(e.target.value as any)}
                    className="w-full rounded-lg border border-gray-300 p-2.5 text-xs text-gray-900 outline-none focus:border-emerald-500"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="URGENT">Urgent (Immediate)</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">Due Date</label>
                <input
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                  className="w-full rounded-lg border border-gray-300 p-2 text-xs text-gray-900 outline-none focus:border-emerald-500"
                />
              </div>

              <div>
                <label className="block text-gray-700 font-semibold mb-1">Detailed Description</label>
                <textarea
                  required
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Specify the exact headcount, shift timing, work location, and compliance instructions..."
                  className="w-full rounded-lg border border-gray-300 p-2.5 text-xs text-gray-900 outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t">
                <button
                  type="button"
                  onClick={() => setIsNewTicketModalOpen(false)}
                  className="px-4 py-2 rounded-lg border border-gray-300 text-gray-700 hover:bg-gray-50 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 bg-[#047857] hover:bg-[#065f46] text-white rounded-lg text-xs font-semibold cursor-pointer shadow-xs"
                >
                  Submit &amp; Notify Vendor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
