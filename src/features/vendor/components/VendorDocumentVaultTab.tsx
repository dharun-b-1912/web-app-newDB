// src/features/vendor/components/VendorDocumentVaultTab.tsx
// ============================================================================
// Joy PeopleHR — Enterprise Vendor Document Vault & Month-on-Month Folder Repository
// Multi-tenant, strictly isolated, real-time database backed storage engine
// ============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import {
  Upload,
  FileCheck,
  AlertTriangle,
  Clock,
  Eye,
  Download,
  CheckCircle2,
  XCircle,
  FileText,
  Building,
  Briefcase,
  Users,
  ShieldCheck,
  Receipt,
  Search,
  Filter,
  Plus,
  RefreshCw,
  FolderOpen,
  Folder,
  Calendar,
  Layers,
  ChevronRight,
  ShieldAlert,
  Send,
  FileSpreadsheet,
  HelpCircle,
  ExternalLink,
  History,
  Check,
  AlertCircle,
  FileBadge,
  ArrowLeft,
  ChevronDown,
  Edit2,
  Trash2,
  MoveRight,
  Sparkles,
  Phone,
  Mail,
  UserCheck,
} from 'lucide-react';
import {
  VendorDocumentRecord,
  VendorDocumentService,
  DocumentCategoryType,
  VerificationStatusType,
  ExpiryStatusType,
  ENTERPRISE_COMPLIANCE_CATALOG,
  ComplianceRequirementDefinition,
  MonthFolderSummary,
  YearVaultSummary,
} from '../../../services/vendor/vendorDocumentService';
import { VendorMasterRecord, VendorMasterService } from '../../../services/vendor/vendorMasterService';
import { useToast } from '../../../components/ui/Toast';
import { useAuth } from '../../../hooks/useAuth';
import { notificationService, notificationRealtimeEngine } from '../../../services/notification';
import { WorkForceEvent } from '../../../types/notification';
import { VendorCommunicationService } from '../../../services/vendor/vendorCommunicationService';

interface Props {
  vendorId?: string;
  organizationId?: string;
  viewMode?: 'COMPANY' | 'VENDOR';
  workforce?: Array<{ code: string; name: string; role?: string; department?: string; siteName?: string }>;
  assignedSiteId?: string;
  onNavigateToInvoice?: (poId?: string) => void;
}

export const VendorDocumentVaultTab: React.FC<Props> = ({
  vendorId: initialVendorId,
  organizationId: initialOrgId,
  viewMode = 'VENDOR',
  workforce = [],
  assignedSiteId = 'site-joy-01',
}) => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const isHR = viewMode === 'COMPANY';

  // Authoritative organization resolution
  const resolvedOrgId =
    initialOrgId && /^[0-9a-f-]{36}$/i.test(initialOrgId)
      ? initialOrgId
      : user?.organization_id || 'c5ab6b03-adde-47cc-a033-064f4c39b21e';

  // Vendor Master State
  const [availableVendors, setAvailableVendors] = useState<VendorMasterRecord[]>([]);
  const [activeVendor, setActiveVendor] = useState<VendorMasterRecord | null>(null);
  const [selectedVendorId, setSelectedVendorId] = useState<string>('');

  // Year & Month Folder Navigation
  const currentYear = new Date().getFullYear();
  const [selectedYear, setSelectedYear] = useState<number>(currentYear);
  const [selectedFolderMonth, setSelectedFolderMonth] = useState<number | null>(null); // null = All Folders Grid, 1..12 = Inside Month Folder
  const [vaultViewMode, setVaultViewMode] = useState<'FOLDERS' | 'LIST'>('FOLDERS');

  // Documents & Vault State
  const [vaultSummary, setVaultSummary] = useState<YearVaultSummary | null>(null);
  const [documents, setDocuments] = useState<VendorDocumentRecord[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);

  // Filters & Search
  const [activeCategoryTab, setActiveCategoryTab] = useState<DocumentCategoryType>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [expiryFilter, setExpiryFilter] = useState<string>('ALL');
  const [kpiFilter, setKpiFilter] = useState<string | null>(null);
  const [selectedWorkerId, setSelectedWorkerId] = useState<string>('ALL');

  // Modals & Drawers
  const [isUploadModalOpen, setIsUploadModalOpen] = useState<boolean>(false);
  const [previewDoc, setPreviewDoc] = useState<VendorDocumentRecord | null>(null);
  const [previewSignedUrl, setPreviewSignedUrl] = useState<string | null>(null);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);

  // Rename Modal State
  const [renameDoc, setRenameDoc] = useState<VendorDocumentRecord | null>(null);
  const [newDocTitle, setNewDocTitle] = useState<string>('');
  const [newDocFileName, setNewDocFileName] = useState<string>('');
  const [isRenaming, setIsRenaming] = useState<boolean>(false);

  // Move Modal State
  const [moveDoc, setMoveDoc] = useState<VendorDocumentRecord | null>(null);
  const [targetMovePeriod, setTargetMovePeriod] = useState<string>('');
  const [isMoving, setIsMoving] = useState<boolean>(false);

  // Delete Confirmation State
  const [deleteConfirmDoc, setDeleteConfirmDoc] = useState<VendorDocumentRecord | null>(null);
  const [isDeleting, setIsDeleting] = useState<boolean>(false);

  // Review Drawer State (HR)
  const [reviewDrawerDoc, setReviewDrawerDoc] = useState<VendorDocumentRecord | null>(null);
  const [reviewDecision, setReviewDecision] = useState<'VERIFIED' | 'REJECTED' | 'CHANGES_REQUESTED'>('VERIFIED');
  const [rejectionReasonCode, setRejectionReasonCode] = useState<string>('WRONG_DOCUMENT_TYPE');
  const [reviewerNotes, setReviewerNotes] = useState<string>('');
  const [isSubmittingReview, setIsSubmittingReview] = useState<boolean>(false);

  // Guided Upload Form State
  const [uploadCategory, setUploadCategory] = useState<DocumentCategoryType>('MONTHLY_COMPLIANCE');
  const [uploadDocTitle, setUploadDocTitle] = useState<string>('EPFO Monthly ECR Challan');
  const [uploadDocNumber, setUploadDocNumber] = useState<string>('');
  const [uploadYear, setUploadYear] = useState<number>(selectedYear);
  const [uploadMonthNum, setUploadMonthNum] = useState<number>(selectedFolderMonth || new Date().getMonth() + 1);
  const [uploadIssueDate, setUploadIssueDate] = useState<string>(new Date().toISOString().substring(0, 10));
  const [uploadExpiryDate, setUploadExpiryDate] = useState<string>('');
  const [isPermanentDoc, setIsPermanentDoc] = useState<boolean>(false);
  const [uploadScope, setUploadScope] = useState<'VENDOR_ORGANIZATION' | 'WORKFORCE_EMPLOYEE'>('VENDOR_ORGANIZATION');
  const [uploadTargetWorkerId, setUploadTargetWorkerId] = useState<string>('');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadNotes, setUploadNotes] = useState<string>('');
  const [uploadingState, setUploadingState] = useState<boolean>(false);
  const [previousDocIdForResubmit, setPreviousDocIdForResubmit] = useState<string | undefined>(undefined);

  // 1. Initial Vendor Resolution from Live Database
  useEffect(() => {
    let isMounted = true;
    const fetchVendorMaster = async () => {
      try {
        const res = await VendorMasterService.listVendors({ organizationId: resolvedOrgId });
        if (!isMounted) return;
        if (res.success && res.vendors && res.vendors.length > 0) {
          setAvailableVendors(res.vendors);

          // Find requested vendor or default to first vendor (Joy Corporate Solutions)
          let match = res.vendors.find(
            (v) =>
              v.id === initialVendorId ||
              v.vendorCode === initialVendorId ||
              v.legalName.toLowerCase().includes('joy corporate') ||
              v.tradeName?.toLowerCase().includes('joy corporate')
          );
          if (!match) match = res.vendors[0];

          setActiveVendor(match);
          setSelectedVendorId(match.id);
        } else {
          // Fallback vendor record
          const fallback: VendorMasterRecord = {
            id: 'efa06c62-4197-4c85-93eb-6d490dfd4302',
            vendorCode: 'VND-JMS-EEV',
            legalName: 'Joy Corporate Solutions Private Limited',
            tradeName: 'Joy Corporate Solutions',
            vendorType: 'MANPOWER_PROVIDER',
            category: 'Manpower Supply & Technical Operations',
            email: 'shalini@joycorporate.com',
            phone: '+91 98422 92434',
            primaryContact: {
              fullName: 'Shalini J',
              email: 'shalini@joycorporate.com',
              phone: '+91 98422 92434',
              designation: 'HR Head & Operations Lead',
            },
            maxCapacity: 250,
            organizationId: resolvedOrgId,
            status: 'ACTIVE',
            createdAt: '2026-11-18T07:38:33.627Z',
            updatedAt: new Date().toISOString(),
          };
          setActiveVendor(fallback);
          setSelectedVendorId(fallback.id);
        }
      } catch (e) {
        console.warn('[VendorDocumentVaultTab] Vendor resolution error:', e);
      }
    };

    fetchVendorMaster();
    return () => {
      isMounted = false;
    };
  }, [resolvedOrgId, initialVendorId]);

  // 2. Load Documents & Vault Folder Tree
  const loadVaultData = async () => {
    if (!selectedVendorId && !activeVendor) return;
    setIsLoading(true);
    try {
      const vId = selectedVendorId || activeVendor?.id || 'efa06c62-4197-4c85-93eb-6d490dfd4302';

      // Load Year Folder Vault
      const vault = await VendorDocumentService.getFolderVault({
        vendorId: vId,
        organizationId: resolvedOrgId,
        year: selectedYear,
      });
      setVaultSummary(vault);

      // Load all documents for the year
      const allYearDocs = await VendorDocumentService.listDocuments({
        vendorId: vId,
        organizationId: resolvedOrgId,
        year: selectedYear,
      });
      setDocuments(allYearDocs);
    } catch (err) {
      console.error('Error fetching vault documents:', err);
      showToast('Could not load vault documents from database.', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadVaultData();
  }, [selectedVendorId, resolvedOrgId, selectedYear]);

  // Handle Vendor Switch (HR view)
  const handleVendorChange = (newVenId: string) => {
    setSelectedVendorId(newVenId);
    const found = availableVendors.find((v) => v.id === newVenId);
    if (found) setActiveVendor(found);
    setSelectedFolderMonth(null);
  };

  // Month names helper
  const MONTH_NAMES = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];

  // Active Month Folder Data
  const currentMonthFolder = useMemo(() => {
    if (!selectedFolderMonth || !vaultSummary) return null;
    return vaultSummary.months.find((m) => m.monthNumber === selectedFolderMonth) || null;
  }, [selectedFolderMonth, vaultSummary]);

  // Active Document Set (either current month folder or all year documents)
  const displayedDocuments = useMemo(() => {
    if (selectedFolderMonth && currentMonthFolder) {
      return currentMonthFolder.documents;
    }
    return documents;
  }, [selectedFolderMonth, currentMonthFolder, documents]);

  // Filtered documents table list
  const filteredDocuments = useMemo(() => {
    return displayedDocuments.filter((doc) => {
      // Category tab filter
      if (activeCategoryTab !== 'ALL') {
        if (activeCategoryTab === 'WORKFORCE_KYC') {
          if (doc.scope !== 'WORKFORCE_EMPLOYEE') return false;
        } else if (activeCategoryTab === 'EXCEPTIONS_REQUESTS') {
          if (doc.verificationStatus !== 'REJECTED' && doc.verificationStatus !== 'CHANGES_REQUESTED') return false;
        } else {
          if (doc.documentCategory !== activeCategoryTab) return false;
        }
      }

      // KPI Click filter
      if (kpiFilter) {
        if (kpiFilter === 'VERIFIED' && doc.verificationStatus !== 'VERIFIED') return false;
        if (kpiFilter === 'PENDING' && doc.verificationStatus !== 'SUBMITTED' && doc.verificationStatus !== 'UNDER_REVIEW') return false;
        if (kpiFilter === 'EXPIRING' && doc.expiryStatus !== 'EXPIRING_SOON') return false;
        if (kpiFilter === 'EXPIRED' && doc.expiryStatus !== 'EXPIRED') return false;
        if (kpiFilter === 'REJECTED' && doc.verificationStatus !== 'REJECTED' && doc.verificationStatus !== 'CHANGES_REQUESTED') return false;
      }

      // Status filter dropdown
      if (statusFilter !== 'ALL' && doc.verificationStatus !== statusFilter) return false;

      // Expiry filter dropdown
      if (expiryFilter !== 'ALL' && doc.expiryStatus !== expiryFilter) return false;

      // Worker filter
      if (selectedWorkerId !== 'ALL' && doc.workerId !== selectedWorkerId) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchesName = doc.fileName?.toLowerCase().includes(q) || false;
        const matchesType = doc.documentType?.toLowerCase().includes(q) || false;
        const matchesNum = doc.documentNumber?.toLowerCase().includes(q) || false;
        const matchesWorker = doc.workerName?.toLowerCase().includes(q) || false;
        const matchesCode = doc.requirementCode?.toLowerCase().includes(q) || false;
        if (!matchesName && !matchesType && !matchesNum && !matchesWorker && !matchesCode) return false;
      }

      return true;
    });
  }, [displayedDocuments, activeCategoryTab, kpiFilter, statusFilter, expiryFilter, selectedWorkerId, searchQuery]);

  // Year level live metrics
  const metrics = useMemo(() => {
    const verified = displayedDocuments.filter((d) => d.verificationStatus === 'VERIFIED').length;
    const pending = displayedDocuments.filter(
      (d) => d.verificationStatus === 'SUBMITTED' || d.verificationStatus === 'UNDER_REVIEW'
    ).length;
    const expiringSoon = displayedDocuments.filter((d) => d.expiryStatus === 'EXPIRING_SOON').length;
    const expired = displayedDocuments.filter((d) => d.expiryStatus === 'EXPIRED').length;
    const rejected = displayedDocuments.filter(
      (d) => d.verificationStatus === 'REJECTED' || d.verificationStatus === 'CHANGES_REQUESTED'
    ).length;

    return {
      totalDocuments: displayedDocuments.length,
      verifiedDocuments: verified,
      pendingReview: pending,
      expiringSoon,
      expiredDocuments: expired,
      rejectedOrCorrection: rejected,
    };
  }, [displayedDocuments]);

  // Handle Document Preview (Signed URL)
  const handleOpenPreview = async (doc: VendorDocumentRecord) => {
    setPreviewDoc(doc);
    setIsLoadingPreview(true);
    if (doc.storagePath || doc.filePath) {
      const path = doc.storagePath || doc.filePath;
      const signed = await VendorDocumentService.getSignedDownloadUrl(path);
      setPreviewSignedUrl(signed);
    } else {
      setPreviewSignedUrl(null);
    }
    setIsLoadingPreview(false);
  };

  // Handle Direct Document Download via Signed URL
  const handleDownloadDoc = async (doc: VendorDocumentRecord) => {
    try {
      const path = doc.storagePath || doc.filePath;
      if (!path) {
        showToast('Document file path not found.', 'error');
        return;
      }
      const signedUrl = await VendorDocumentService.getSignedDownloadUrl(path);
      if (signedUrl) {
        const link = document.createElement('a');
        link.href = signedUrl;
        link.download = doc.fileName || `${doc.documentType}.pdf`;
        link.target = '_blank';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        showToast(`Downloading "${doc.fileName || doc.documentType}"...`, 'info');
      } else {
        showToast('Could not generate secure download link.', 'error');
      }
    } catch (e: any) {
      showToast(e.message || 'Download failed', 'error');
    }
  };

  // Handle Open Rename Modal
  const handleOpenRename = (doc: VendorDocumentRecord) => {
    setRenameDoc(doc);
    setNewDocTitle(doc.documentType);
    setNewDocFileName(doc.fileName);
  };

  // Submit Rename
  const handleSubmitRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!renameDoc || !newDocTitle.trim()) return;
    setIsRenaming(true);
    try {
      const res = await VendorDocumentService.renameDocument({
        documentId: renameDoc.id,
        newTitle: newDocTitle.trim(),
        newFileName: newDocFileName.trim() || undefined,
      });
      if (res.success) {
        showToast('Document renamed successfully ✓', 'success');
        setRenameDoc(null);
        await loadVaultData();
      } else {
        showToast(res.error || 'Failed to rename document', 'error');
      }
    } catch {
      showToast('Error renaming document', 'error');
    } finally {
      setIsRenaming(false);
    }
  };

  // Handle Open Move Modal
  const handleOpenMove = (doc: VendorDocumentRecord) => {
    setMoveDoc(doc);
    const p = doc.compliancePeriod || `${selectedYear}-${String(selectedFolderMonth || 11).padStart(2, '0')}`;
    setTargetMovePeriod(p);
  };

  // Submit Move Document to Another Month Folder
  const handleSubmitMove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!moveDoc || !targetMovePeriod) return;
    setIsMoving(true);
    try {
      const res = await VendorDocumentService.moveDocument({
        documentId: moveDoc.id,
        targetPeriod: targetMovePeriod,
      });
      if (res.success) {
        showToast(`Document moved to ${targetMovePeriod} folder ✓`, 'success');
        setMoveDoc(null);
        await loadVaultData();
      } else {
        showToast(res.error || 'Failed to move document', 'error');
      }
    } catch {
      showToast('Error moving document', 'error');
    } finally {
      setIsMoving(false);
    }
  };

  // Handle Open Delete Confirmation
  const handleOpenDelete = (doc: VendorDocumentRecord) => {
    setDeleteConfirmDoc(doc);
  };

  // Confirm Delete Document
  const handleConfirmDelete = async () => {
    if (!deleteConfirmDoc) return;
    setIsDeleting(true);
    try {
      const res = await VendorDocumentService.deleteDocument({
        documentId: deleteConfirmDoc.id,
        storagePath: deleteConfirmDoc.storagePath || deleteConfirmDoc.filePath,
      });
      if (res.success) {
        showToast(`Document "${deleteConfirmDoc.fileName || deleteConfirmDoc.documentType}" deleted from vault ✓`, 'success');
        setDeleteConfirmDoc(null);
        await loadVaultData();
      } else {
        showToast(res.error || 'Failed to delete document', 'error');
      }
    } catch {
      showToast('Error deleting document', 'error');
    } finally {
      setIsDeleting(false);
    }
  };

  // Submit Guided Upload to Current Month Folder
  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!uploadFile) {
      showToast('Please select a valid document file.', 'error');
      return;
    }

    setUploadingState(true);
    try {
      const periodKey = `${uploadYear}-${String(uploadMonthNum).padStart(2, '0')}`;
      const vId = selectedVendorId || activeVendor?.id || 'efa06c62-4197-4c85-93eb-6d490dfd4302';

      const res = await VendorDocumentService.uploadDocument({
        vendorId: vId,
        organizationId: resolvedOrgId,
        siteId: assignedSiteId,
        documentCategory: uploadCategory,
        documentType: uploadDocTitle,
        documentNumber: uploadDocNumber || undefined,
        compliancePeriod: periodKey,
        periodMonth: periodKey,
        file: uploadFile,
        issueDate: uploadIssueDate || undefined,
        expiryDate: isPermanentDoc ? undefined : uploadExpiryDate || undefined,
        scope: uploadScope,
        workerId: uploadScope === 'WORKFORCE_EMPLOYEE' ? uploadTargetWorkerId : undefined,
        uploadedBy: isHR ? (user?.email || 'HR Administrator') : (user?.email || 'Vendor Administrator'),
        previousDocumentId: previousDocIdForResubmit,
        resubmissionNote: uploadNotes || undefined,
      });

      if (res.success && res.document) {
        showToast(`✓ Document "${uploadDocTitle}" safely saved in ${periodKey} folder!`, 'success');
        setIsUploadModalOpen(false);
        resetUploadForm();
        await loadVaultData();
      } else {
        showToast(res.error || 'Upload failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Error uploading document', 'error');
    } finally {
      setUploadingState(false);
    }
  };

  const resetUploadForm = () => {
    setUploadFile(null);
    setUploadDocNumber('');
    setUploadNotes('');
    setPreviousDocIdForResubmit(undefined);
    setIsPermanentDoc(false);
  };

  // Open Upload for a Specific Month
  const handleOpenUploadForMonth = (monthNumber: number) => {
    setUploadYear(selectedYear);
    setUploadMonthNum(monthNumber);
    resetUploadForm();
    setIsUploadModalOpen(true);
  };

  // Handle Review (HR View)
  const handleOpenReview = (doc: VendorDocumentRecord) => {
    setReviewDrawerDoc(doc);
    setReviewDecision('VERIFIED');
    setRejectionReasonCode('WRONG_DOCUMENT_TYPE');
    setReviewerNotes('');
  };

  const handleSubmitReview = async () => {
    if (!reviewDrawerDoc) return;
    if (reviewDecision === 'REJECTED' && !reviewerNotes.trim()) {
      showToast('Please provide an explanation for the rejection.', 'error');
      return;
    }

    setIsSubmittingReview(true);
    try {
      const res = await VendorDocumentService.reviewDocument({
        documentId: reviewDrawerDoc.id,
        decision: reviewDecision,
        reviewerId: user?.email || 'compliance-officer',
        reasonCode: reviewDecision === 'REJECTED' ? rejectionReasonCode : undefined,
        notes: reviewerNotes,
      });

      if (res.success) {
        showToast(
          reviewDecision === 'VERIFIED'
            ? `Document "${reviewDrawerDoc.documentType}" verified ✓`
            : `Review decision "${reviewDecision}" recorded ✓`,
          reviewDecision === 'VERIFIED' ? 'success' : 'info'
        );
        setReviewDrawerDoc(null);
        await loadVaultData();
      } else {
        showToast(res.error || 'Failed to submit review', 'error');
      }
    } catch {
      showToast('Error recording review decision', 'error');
    } finally {
      setIsSubmittingReview(false);
    }
  };

  return (
    <div className="space-y-6 font-sans">
      {/* 1. AUTHORITATIVE VENDOR PROFILE & HEADER BANNER */}
      <div className="bg-white rounded-3xl border border-gray-200/90 p-6 shadow-2xs space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          {/* Vendor Details */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-[10px] font-bold px-2.5 py-0.5 rounded-full uppercase tracking-wider bg-emerald-50 text-[#07563D] border border-emerald-200 flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                Verified Vendor Document Vault
              </span>
              <span className="text-[11px] font-mono text-gray-500 font-medium">
                Tenant: {resolvedOrgId === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ? 'Electra EV' : 'Joy Corporate Solutions'}
              </span>
            </div>

            <div className="flex items-center gap-3">
              <h1 className="text-2xl font-black text-gray-900 tracking-tight flex items-center gap-2">
                <ShieldCheck className="w-7 h-7 text-[#07563D]" />
                {activeVendor?.tradeName || (activeVendor as any)?.displayName || activeVendor?.legalName || 'Joy Corporate Solutions'}
              </h1>
              <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg bg-gray-100 text-gray-800 border border-gray-200">
                {activeVendor?.vendorCode || 'VND-JMS-EEV'}
              </span>
              <span className="text-xs font-bold px-2 py-0.5 rounded-md bg-emerald-100/80 text-emerald-800 border border-emerald-300">
                ACTIVE
              </span>
            </div>

            <div className="flex items-center gap-4 text-xs text-gray-500 flex-wrap pt-0.5">
              <span>Legal Entity: <strong className="text-gray-800">{activeVendor?.legalName || 'Joy Corporate Solutions Private Limited'}</strong></span>
              <span>&bull;</span>
              <span className="flex items-center gap-1">
                <Mail className="w-3.5 h-3.5 text-gray-400" />
                {activeVendor?.email || activeVendor?.primaryContact?.email || 'shalini@joycorporate.com'}
              </span>
              <span>&bull;</span>
              <span className="flex items-center gap-1">
                <Phone className="w-3.5 h-3.5 text-gray-400" />
                {activeVendor?.phone || activeVendor?.primaryContact?.phone || '+91 98422 92434'}
              </span>
              <span>&bull;</span>
              <span>Contact Person: <strong className="text-gray-800">{activeVendor?.primaryContact?.fullName || 'Shalini J'}</strong></span>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex items-center gap-2.5 flex-wrap">
            {/* Vendor Switcher for Company HR */}
            {isHR && availableVendors.length > 1 && (
              <div className="flex items-center gap-1.5 bg-gray-50 border border-gray-200 px-3 py-1.5 rounded-xl text-xs">
                <span className="text-gray-500 font-semibold">Vendor:</span>
                <select
                  value={selectedVendorId}
                  onChange={(e) => handleVendorChange(e.target.value)}
                  className="bg-transparent font-bold text-gray-800 outline-none cursor-pointer"
                >
                  {availableVendors.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.tradeName || (v as any).displayName || v.legalName} ({v.vendorCode})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <button
              type="button"
              onClick={loadVaultData}
              disabled={isLoading}
              className="px-3.5 py-2 bg-white hover:bg-gray-50 border border-gray-200 rounded-xl text-xs font-semibold text-gray-700 flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
              title="Refresh Vault Data"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-[#07563D] ${isLoading ? 'animate-spin' : ''}`} />
              Sync Vault
            </button>

            <button
              type="button"
              onClick={() => handleOpenUploadForMonth(selectedFolderMonth || new Date().getMonth() + 1)}
              className="px-4 py-2 bg-[#07563D] hover:bg-[#064e37] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              Upload Document
            </button>
          </div>
        </div>

        {/* YEAR SELECTOR & VIEW MODE TOGGLE */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-gray-100 text-xs">
          {/* Year Buttons */}
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-2xl border border-gray-200/80">
            <span className="text-[10px] font-bold text-gray-500 uppercase px-2.5">Year:</span>
            {[2024, 2025, 2026, 2027, 2028].map((yr) => (
              <button
                key={yr}
                type="button"
                onClick={() => {
                  setSelectedYear(yr);
                  setSelectedFolderMonth(null);
                }}
                className={`px-3 py-1 rounded-xl text-xs font-bold font-mono transition-all ${
                  selectedYear === yr
                    ? 'bg-white text-[#07563D] shadow-xs'
                    : 'text-gray-600 hover:text-gray-900'
                }`}
              >
                {yr} {yr === currentYear ? '• Current' : ''}
              </button>
            ))}
          </div>

          {/* View Mode Toggle */}
          <div className="flex items-center gap-1.5 bg-gray-100 p-1 rounded-2xl border border-gray-200/80">
            <button
              type="button"
              onClick={() => setVaultViewMode('FOLDERS')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                vaultViewMode === 'FOLDERS'
                  ? 'bg-white text-[#07563D] shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <Folder className="w-3.5 h-3.5 text-[#07563D]" />
              Month-Wise Folders
            </button>
            <button
              type="button"
              onClick={() => setVaultViewMode('LIST')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all ${
                vaultViewMode === 'LIST'
                  ? 'bg-white text-[#07563D] shadow-xs'
                  : 'text-gray-600 hover:text-gray-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5" />
              All Documents List
            </button>
          </div>
        </div>
      </div>

      {/* 2. EXECUTIVE KPI CARDS */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3.5">
        <div className="p-4 rounded-2xl border border-gray-200/80 bg-white shadow-2xs">
          <div className="text-[10px] font-bold text-gray-500 uppercase tracking-wider">
            {selectedFolderMonth ? `${MONTH_NAMES[selectedFolderMonth - 1]} Total` : `${selectedYear} Total Documents`}
          </div>
          <div className="text-2xl font-black text-gray-900 font-mono mt-1">
            {metrics.totalDocuments}
          </div>
          <div className="text-[11px] text-gray-400 mt-0.5">Authoritative Files in Vault</div>
        </div>

        <div className="p-4 rounded-2xl border border-emerald-200/80 bg-emerald-50/25 shadow-2xs">
          <div className="text-[10px] font-bold text-emerald-800 uppercase tracking-wider">Verified Documents</div>
          <div className="text-2xl font-black text-emerald-800 font-mono mt-1">
            {metrics.verifiedDocuments}
          </div>
          <div className="text-[11px] text-emerald-700 mt-0.5 font-medium">Statutory Compliance Approved</div>
        </div>

        <div className="p-4 rounded-2xl border border-blue-200/80 bg-blue-50/25 shadow-2xs">
          <div className="text-[10px] font-bold text-blue-800 uppercase tracking-wider">Under Review</div>
          <div className="text-2xl font-black text-blue-800 font-mono mt-1">
            {metrics.pendingReview}
          </div>
          <div className="text-[11px] text-blue-700 mt-0.5 font-medium">Awaiting HR Audit Approval</div>
        </div>

        <div className="p-4 rounded-2xl border border-amber-200/80 bg-amber-50/25 shadow-2xs">
          <div className="text-[10px] font-bold text-amber-800 uppercase tracking-wider">Expiring &lt;30 Days</div>
          <div className="text-2xl font-black text-amber-800 font-mono mt-1">
            {metrics.expiringSoon}
          </div>
          <div className="text-[11px] text-amber-700 mt-0.5 font-medium">Renewal Notice Dispatched</div>
        </div>

        <div className="p-4 rounded-2xl border border-rose-200/80 bg-rose-50/25 shadow-2xs">
          <div className="text-[10px] font-bold text-rose-800 uppercase tracking-wider">Expired Documents</div>
          <div className="text-2xl font-black text-rose-800 font-mono mt-1">
            {metrics.expiredDocuments}
          </div>
          <div className="text-[11px] text-rose-700 mt-0.5 font-medium">Immediate Re-filing Required</div>
        </div>

        <div className="p-4 rounded-2xl border border-purple-200/80 bg-purple-50/25 shadow-2xs">
          <div className="text-[10px] font-bold text-purple-800 uppercase tracking-wider">Changes / Rejected</div>
          <div className="text-2xl font-black text-purple-800 font-mono mt-1">
            {metrics.rejectedOrCorrection}
          </div>
          <div className="text-[11px] text-purple-700 mt-0.5 font-medium">Flagged for Resubmission</div>
        </div>
      </div>

      {/* 3. FOLDERS VIEW (MONTH-ON-MONTH STRUCTURE) */}
      {vaultViewMode === 'FOLDERS' && !selectedFolderMonth && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-gray-900 tracking-tight flex items-center gap-2">
                <FolderOpen className="w-5 h-5 text-[#07563D]" />
                Month-on-Month Compliance Folders — {selectedYear}
              </h2>
              <p className="text-xs text-gray-500">
                Statutory ECR challans, returns, and contractual filings organized by calendar accounting month.
              </p>
            </div>
          </div>

          {/* 12 Month Folders Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {vaultSummary?.months.map((m) => {
              const hasDocs = m.documentCount > 0;
              const isCurrentMonth = selectedYear === currentYear && m.monthNumber === new Date().getMonth() + 1;

              return (
                <div
                  key={m.monthNumber}
                  onClick={() => setSelectedFolderMonth(m.monthNumber)}
                  className={`group relative p-5 rounded-3xl border transition-all cursor-pointer bg-white shadow-2xs hover:shadow-md hover:border-[#07563D]/60 flex flex-col justify-between ${
                    isCurrentMonth
                      ? 'border-[#07563D] ring-2 ring-[#07563D]/20 bg-emerald-50/10'
                      : 'border-gray-200/90'
                  }`}
                >
                  <div className="space-y-3">
                    <div className="flex items-start justify-between">
                      <div className={`w-12 h-12 rounded-2xl flex items-center justify-center transition-colors ${
                        hasDocs
                          ? 'bg-emerald-50 text-[#07563D] border border-emerald-200 group-hover:bg-[#07563D] group-hover:text-white'
                          : 'bg-gray-100 text-gray-400 border border-gray-200'
                      }`}>
                        {hasDocs ? <FolderOpen className="w-6 h-6" /> : <Folder className="w-6 h-6" />}
                      </div>

                      <div className="flex flex-col items-end gap-1">
                        <span className="font-mono text-xs font-bold text-gray-400">
                          {m.periodKey}
                        </span>
                        {isCurrentMonth && (
                          <span className="text-[9.5px] font-black uppercase tracking-wider px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800">
                            Active Month
                          </span>
                        )}
                      </div>
                    </div>

                    <div>
                      <h3 className="font-bold text-gray-900 text-base group-hover:text-[#07563D] transition-colors">
                        {m.monthName} {m.year}
                      </h3>
                      <p className="text-xs text-gray-500 mt-0.5">
                        {hasDocs ? (
                          <span className="font-semibold text-gray-800">{m.documentCount} Document{m.documentCount > 1 ? 's' : ''} filed</span>
                        ) : (
                          <span className="text-gray-400 italic">No documents uploaded</span>
                        )}
                      </p>
                    </div>

                    {/* Verification Badges */}
                    {hasDocs && (
                      <div className="flex items-center gap-2 pt-1 flex-wrap">
                        {m.verifiedCount > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200">
                            ✓ {m.verifiedCount} Verified
                          </span>
                        )}
                        {m.pendingCount > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-blue-50 text-blue-800 border border-blue-200">
                            ⏳ {m.pendingCount} Pending
                          </span>
                        )}
                        {m.rejectedCount > 0 && (
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200">
                            ✕ {m.rejectedCount} Flagged
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="mt-4 pt-3 border-t border-gray-100 flex items-center justify-between text-xs">
                    <span className="text-[10.5px] text-gray-400 truncate">
                      {m.latestUploadedAt
                        ? `Updated ${new Date(m.latestUploadedAt).toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })}`
                        : 'Ready for upload'}
                    </span>
                    <span className="font-bold text-[#07563D] group-hover:translate-x-1 transition-transform flex items-center gap-1">
                      Open Folder <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 4. INSIDE MONTH FOLDER DRILL-DOWN VIEW */}
      {vaultViewMode === 'FOLDERS' && selectedFolderMonth && (
        <div className="space-y-4">
          {/* Breadcrumb Navigation Bar */}
          <div className="bg-white p-4 rounded-2xl border border-gray-200/90 shadow-2xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setSelectedFolderMonth(null)}
                className="font-bold text-[#07563D] hover:underline flex items-center gap-1"
              >
                <ArrowLeft className="w-4 h-4" />
                Back to {selectedYear} Folders
              </button>
              <span className="text-gray-300">/</span>
              <span className="font-mono text-gray-500 font-semibold">{selectedYear}</span>
              <span className="text-gray-300">/</span>
              <span className="font-black text-gray-900 flex items-center gap-1.5 text-sm">
                <FolderOpen className="w-4 h-4 text-[#07563D]" />
                {MONTH_NAMES[selectedFolderMonth - 1]} {selectedYear} Folder
              </span>
              <span className="font-mono text-xs px-2 py-0.5 rounded-md bg-gray-100 text-gray-700 font-bold ml-1">
                {currentMonthFolder?.documentCount || 0} items
              </span>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => handleOpenUploadForMonth(selectedFolderMonth)}
                className="px-3.5 py-1.5 bg-[#07563D] hover:bg-[#064e37] text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-xs cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Upload to {MONTH_NAMES[selectedFolderMonth - 1]} {selectedYear}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. DOCUMENTS DIRECTORY TABLE (Shown inside folder OR in list view) */}
      {(vaultViewMode === 'LIST' || selectedFolderMonth !== null) && (
        <div className="space-y-3">
          {/* Category Tabs */}
          <div className="bg-white border border-gray-200 rounded-2xl p-1.5 shadow-2xs overflow-x-auto">
            <nav className="flex items-center gap-1 min-w-max">
              {[
                { id: 'ALL', label: 'All Categories', icon: FolderOpen },
                { id: 'MONTHLY_COMPLIANCE', label: 'Monthly Compliance (ECR/Challan)', icon: Receipt },
                { id: 'STATUTORY_REGISTRATIONS', label: 'Statutory Registrations', icon: ShieldCheck },
                { id: 'CONTRACTS_COMMERCIAL', label: 'Contracts & Master SLA', icon: Briefcase },
                { id: 'REGISTRATION_TAX', label: 'Tax & GSTIN Proofs', icon: Building },
                { id: 'WORKFORCE_KYC', label: 'Deployed Workforce KYC', icon: Users },
              ].map((tab) => {
                const Icon = tab.icon;
                const isActive = activeCategoryTab === tab.id;
                const count = displayedDocuments.filter(
                  (d) => tab.id === 'ALL' || d.documentCategory === tab.id
                ).length;

                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveCategoryTab(tab.id as DocumentCategoryType);
                      setKpiFilter(null);
                    }}
                    className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-semibold transition-all cursor-pointer whitespace-nowrap ${
                      isActive
                        ? 'bg-[#07563D] text-white shadow-2xs'
                        : 'text-gray-600 hover:text-gray-900 hover:bg-gray-100/80'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-white' : 'text-gray-500'}`} />
                    <span>{tab.label}</span>
                    <span
                      className={`text-[10px] px-1.5 py-0.2 rounded-full font-bold ${
                        isActive ? 'bg-white/20 text-white' : 'bg-gray-100 text-gray-600'
                      }`}
                    >
                      {count}
                    </span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Filter Toolbar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-3 bg-white rounded-2xl border border-gray-200 text-xs shadow-2xs">
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <div className="relative w-full sm:w-64">
                <Search className="w-3.5 h-3.5 text-gray-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  placeholder="Search document name, TRRN, ref #..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 bg-gray-50 border border-gray-200 rounded-xl text-xs outline-none focus:bg-white focus:border-[#07563D]"
                />
              </div>

              {/* Status Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-gray-500 font-semibold">Status:</span>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="bg-gray-50 border border-gray-200 px-2.5 py-1.5 rounded-xl text-xs font-medium text-gray-800 outline-none"
                >
                  <option value="ALL">All Statuses</option>
                  <option value="VERIFIED">Verified</option>
                  <option value="UNDER_REVIEW">Under Review</option>
                  <option value="SUBMITTED">Submitted</option>
                  <option value="CHANGES_REQUESTED">Changes Requested</option>
                  <option value="REJECTED">Rejected</option>
                </select>
              </div>

              {/* Expiry Filter */}
              <div className="flex items-center gap-1.5">
                <span className="text-gray-500 font-semibold">Validity:</span>
                <select
                  value={expiryFilter}
                  onChange={(e) => setExpiryFilter(e.target.value)}
                  className="bg-gray-50 border border-gray-200 px-2.5 py-1.5 rounded-xl text-xs font-medium text-gray-800 outline-none"
                >
                  <option value="ALL">All Expiries</option>
                  <option value="VALID">Valid</option>
                  <option value="EXPIRING_SOON">Expiring Soon (&lt;30d)</option>
                  <option value="EXPIRED">Expired</option>
                  <option value="PERMANENT">Permanent / Indefinite</option>
                </select>
              </div>

              {(statusFilter !== 'ALL' || expiryFilter !== 'ALL' || searchQuery || kpiFilter) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('ALL');
                    setExpiryFilter('ALL');
                    setSearchQuery('');
                    setKpiFilter(null);
                  }}
                  className="text-[#07563D] hover:underline font-bold text-xs ml-1"
                >
                  Reset Filters
                </button>
              )}
            </div>

            <div className="text-[11px] text-gray-500 font-medium">
              Showing <span className="font-bold text-gray-900">{filteredDocuments.length}</span> documents
            </div>
          </div>

          {/* Master Table */}
          <div className="bg-white border border-gray-200 rounded-3xl overflow-hidden shadow-2xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs text-gray-700">
                <thead className="bg-gray-50/80 text-[11px] uppercase font-bold text-gray-500 border-b border-gray-200">
                  <tr>
                    <th className="px-5 py-3.5">Document Name &amp; Code</th>
                    <th className="px-4 py-3.5">Category</th>
                    <th className="px-4 py-3.5">Vendor Name</th>
                    <th className="px-4 py-3.5">Applicable Month</th>
                    <th className="px-4 py-3.5">Doc Date</th>
                    <th className="px-4 py-3.5">Expiry Date</th>
                    <th className="px-4 py-3.5 text-center">Version</th>
                    <th className="px-4 py-3.5 text-center">Verification Status</th>
                    <th className="px-4 py-3.5">Uploaded By</th>
                    <th className="px-5 py-3.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {isLoading ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-12 text-center text-gray-400">
                        <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#07563D]" />
                        Querying verified documents from vault...
                      </td>
                    </tr>
                  ) : filteredDocuments.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="px-5 py-16 text-center">
                        <Folder className="w-10 h-10 mx-auto mb-3 text-gray-300" />
                        <p className="text-sm font-bold text-gray-800">
                          {selectedFolderMonth
                            ? `No documents found in ${MONTH_NAMES[selectedFolderMonth - 1]} ${selectedYear} folder`
                            : 'No documents match the active filter criteria'}
                        </p>
                        <p className="text-xs text-gray-500 mt-1 max-w-md mx-auto">
                          Upload your statutory challans, contractual agreements, or monthly wage registers into this folder.
                        </p>
                        <button
                          type="button"
                          onClick={() => handleOpenUploadForMonth(selectedFolderMonth || new Date().getMonth() + 1)}
                          className="mt-4 px-4 py-2 bg-[#07563D] hover:bg-[#064e37] text-white text-xs font-bold rounded-xl inline-flex items-center gap-1.5 shadow-2xs cursor-pointer"
                        >
                          <Upload className="w-3.5 h-3.5" /> Upload Document Now
                        </button>
                      </td>
                    </tr>
                  ) : (
                    filteredDocuments.map((doc) => {
                      const isExpiringSoon = doc.expiryStatus === 'EXPIRING_SOON';
                      const isExpired = doc.expiryStatus === 'EXPIRED';

                      return (
                        <tr key={doc.id} className="hover:bg-gray-50/70 transition-colors">
                          {/* Name & Code */}
                          <td className="px-5 py-3.5">
                            <div className="flex items-center gap-3">
                              <div className="w-8 h-8 rounded-xl bg-emerald-50 border border-emerald-100 flex items-center justify-center text-[#07563D] shrink-0">
                                <FileText className="w-4 h-4" />
                              </div>
                              <div className="min-w-0">
                                <div className="font-bold text-gray-900 truncate max-w-[220px]">
                                  {doc.documentType}
                                </div>
                                <div className="text-[11px] text-gray-500 font-mono mt-0.5 truncate max-w-[220px]">
                                  {doc.fileName}
                                  {doc.documentNumber ? ` • Ref: ${doc.documentNumber}` : ''}
                                </div>
                              </div>
                            </div>
                          </td>

                          {/* Category */}
                          <td className="px-4 py-3.5">
                            <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-gray-100 text-gray-700">
                              {doc.documentCategory.replace(/_/g, ' ')}
                            </span>
                          </td>

                          {/* Vendor Name */}
                          <td className="px-4 py-3.5">
                            <span className="font-semibold text-gray-800">
                              {activeVendor?.tradeName || (activeVendor as any)?.displayName || 'Joy Corporate Solutions'}
                            </span>
                          </td>

                          {/* Applicable Month */}
                          <td className="px-4 py-3.5 font-mono text-gray-800 font-semibold">
                            {doc.compliancePeriod || '—'}
                          </td>

                          {/* Document Date */}
                          <td className="px-4 py-3.5 font-mono text-gray-600">
                            {doc.issueDate || '—'}
                          </td>

                          {/* Expiry Date */}
                          <td className="px-4 py-3.5">
                            {doc.expiryDate ? (
                              <span className={`font-mono text-xs ${isExpired ? 'text-rose-600 font-bold' : isExpiringSoon ? 'text-amber-600 font-bold' : 'text-gray-700'}`}>
                                {doc.expiryDate}
                              </span>
                            ) : (
                              <span className="text-gray-400 font-medium">Permanent</span>
                            )}
                          </td>

                          {/* Version */}
                          <td className="px-4 py-3.5 text-center">
                            <span className="px-1.5 py-0.2 rounded font-mono font-bold text-[10px] bg-gray-100 text-gray-700">
                              v{doc.version || 1}
                            </span>
                          </td>

                          {/* Verification Status */}
                          <td className="px-4 py-3.5 text-center">
                            <span
                              className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                                doc.verificationStatus === 'VERIFIED'
                                  ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                  : doc.verificationStatus === 'UNDER_REVIEW' || doc.verificationStatus === 'SUBMITTED'
                                  ? 'bg-blue-50 text-blue-800 border-blue-200'
                                  : doc.verificationStatus === 'CHANGES_REQUESTED'
                                  ? 'bg-purple-50 text-purple-800 border-purple-200'
                                  : 'bg-rose-50 text-rose-800 border-rose-200'
                              }`}
                            >
                              {doc.verificationStatus === 'VERIFIED' && <CheckCircle2 className="w-2.5 h-2.5" />}
                              {doc.verificationStatus === 'REJECTED' && <XCircle className="w-2.5 h-2.5" />}
                              {doc.verificationStatus.replace(/_/g, ' ')}
                            </span>
                          </td>

                          {/* Uploaded By */}
                          <td className="px-4 py-3.5 text-gray-600 truncate max-w-[140px]">
                            {doc.uploadedBy || 'Vendor Admin'}
                          </td>

                          {/* Actions */}
                          <td className="px-5 py-3.5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {/* Preview */}
                              <button
                                type="button"
                                onClick={() => handleOpenPreview(doc)}
                                className="p-1.5 text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-lg transition cursor-pointer"
                                title="Preview Document (Secure Signed URL)"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>

                              {/* Download */}
                              <button
                                type="button"
                                onClick={() => handleDownloadDoc(doc)}
                                className="p-1.5 text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-lg transition cursor-pointer"
                                title="Download Document"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>

                              {/* Rename */}
                              <button
                                type="button"
                                onClick={() => handleOpenRename(doc)}
                                className="p-1.5 text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-lg transition cursor-pointer"
                                title="Rename Document"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>

                              {/* Move */}
                              <button
                                type="button"
                                onClick={() => handleOpenMove(doc)}
                                className="p-1.5 text-gray-600 hover:text-gray-900 bg-gray-100 hover:bg-gray-200 rounded-lg transition cursor-pointer"
                                title="Move to Another Month Folder"
                              >
                                <MoveRight className="w-3.5 h-3.5" />
                              </button>

                              {/* HR Review Action */}
                              {isHR && (
                                <button
                                  type="button"
                                  onClick={() => handleOpenReview(doc)}
                                  className="px-2 py-1 bg-emerald-50 hover:bg-emerald-100 text-[#07563D] border border-emerald-200 rounded-lg text-xs font-bold transition cursor-pointer"
                                >
                                  Review
                                </button>
                              )}

                              {/* Delete */}
                              <button
                                type="button"
                                onClick={() => handleOpenDelete(doc)}
                                className="p-1.5 text-rose-500 hover:text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition cursor-pointer"
                                title="Delete Document"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: PREVIEW DOCUMENT MODAL */}
      {previewDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-4xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <div>
                <h3 className="font-bold text-gray-900 text-base">{previewDoc.documentType}</h3>
                <p className="text-xs text-gray-500 font-mono mt-0.5">
                  {previewDoc.fileName} &bull; Period: {previewDoc.compliancePeriod || '—'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleDownloadDoc(previewDoc)}
                  className="px-3 py-1.5 bg-[#07563D] text-white rounded-xl text-xs font-semibold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" /> Download
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDoc(null);
                    setPreviewSignedUrl(null);
                  }}
                  className="p-1.5 hover:bg-gray-200 text-gray-500 rounded-xl"
                >
                  <XCircle className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto p-4 bg-gray-100/50 min-h-[450px] flex items-center justify-center">
              {isLoadingPreview ? (
                <div className="text-center py-12 text-gray-500 text-sm">
                  <RefreshCw className="w-6 h-6 animate-spin mx-auto mb-2 text-[#07563D]" />
                  Generating secure signed link...
                </div>
              ) : previewSignedUrl ? (
                previewDoc.mimeType?.includes('image') || previewDoc.fileName?.match(/\.(jpg|jpeg|png|webp)$/i) ? (
                  <img
                    src={previewSignedUrl}
                    alt={previewDoc.fileName}
                    className="max-h-[65vh] rounded-xl shadow-md object-contain mx-auto"
                  />
                ) : (
                  <iframe
                    src={previewSignedUrl}
                    title={previewDoc.fileName}
                    className="w-full h-[65vh] rounded-xl border border-gray-200 bg-white"
                  />
                )
              ) : (
                <div className="text-center py-12 text-gray-500 text-sm">
                  <AlertTriangle className="w-8 h-8 text-amber-500 mx-auto mb-2" />
                  <p className="font-bold text-gray-800">Preview not available directly in browser</p>
                  <p className="text-xs text-gray-500 mt-1">Please use the download button to inspect the document.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: UPLOAD DOCUMENT MODAL */}
      {isUploadModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleUploadSubmit}
            className="bg-white rounded-3xl w-full max-w-xl max-h-[92vh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-150"
          >
            <div className="p-5 border-b border-gray-100 flex items-center justify-between bg-gray-50">
              <div>
                <h3 className="font-bold text-gray-900 text-base">
                  Upload Document to {MONTH_NAMES[uploadMonthNum - 1]} {uploadYear} Folder
                </h3>
                <p className="text-xs text-gray-500 font-mono mt-0.5">
                  Folder Path: {uploadYear}/{String(uploadMonthNum).padStart(2, '0')} &bull; Private Encrypted Vault
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="p-1.5 hover:bg-gray-200 text-gray-500 rounded-xl"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5 space-y-4 text-xs">
              {/* Common Suggestions */}
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Standard Document Types (Quick Fill)</label>
                <div className="flex flex-wrap gap-1.5">
                  {[
                    'EPFO Monthly ECR Challan',
                    'ESIC Contribution Challan',
                    'Monthly Wage Register (Form B)',
                    'CLRA Contract Labor License',
                    'GST Return Form GSTR-3B',
                    'Workmen Compensation Policy',
                    'Salary Bank Disbursement Advice',
                  ].map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setUploadDocTitle(preset)}
                      className={`px-2.5 py-1 rounded-lg border text-[11px] font-medium transition cursor-pointer ${
                        uploadDocTitle === preset
                          ? 'bg-[#07563D] text-white border-[#07563D]'
                          : 'bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              {/* Title & Category */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Document Title *</label>
                  <input
                    type="text"
                    required
                    value={uploadDocTitle}
                    onChange={(e) => setUploadDocTitle(e.target.value)}
                    className="w-full p-2.5 border border-gray-200 rounded-xl text-xs font-semibold outline-none focus:border-[#07563D]"
                    placeholder="e.g. EPFO Challan August 2026"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Document Category *</label>
                  <select
                    value={uploadCategory}
                    onChange={(e) => setUploadCategory(e.target.value as DocumentCategoryType)}
                    className="w-full p-2.5 bg-white border border-gray-200 rounded-xl text-xs font-semibold outline-none"
                  >
                    <option value="MONTHLY_COMPLIANCE">Monthly Compliance</option>
                    <option value="STATUTORY_REGISTRATIONS">Statutory Registrations</option>
                    <option value="CONTRACTS_COMMERCIAL">Contracts & Commercial</option>
                    <option value="REGISTRATION_TAX">Registration & Tax</option>
                    <option value="WORKFORCE_KYC">Workforce KYC</option>
                  </select>
                </div>
              </div>

              {/* Applicable Year & Month */}
              <div className="grid grid-cols-2 gap-3 bg-gray-50 p-3 rounded-2xl border border-gray-100">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Applicable Year</label>
                  <select
                    value={uploadYear}
                    onChange={(e) => setUploadYear(Number(e.target.value))}
                    className="w-full p-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold outline-none"
                  >
                    {[2024, 2025, 2026, 2027, 2028].map((yr) => (
                      <option key={yr} value={yr}>{yr}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Applicable Month Folder</label>
                  <select
                    value={uploadMonthNum}
                    onChange={(e) => setUploadMonthNum(Number(e.target.value))}
                    className="w-full p-2 bg-white border border-gray-200 rounded-xl text-xs font-semibold outline-none"
                  >
                    {MONTH_NAMES.map((name, idx) => (
                      <option key={idx + 1} value={idx + 1}>
                        {name} ({uploadYear}-{String(idx + 1).padStart(2, '0')})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* File Dropzone */}
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Document File (PDF, XLSX, CSV, JPG, PNG) *</label>
                <div className="border-2 border-dashed border-gray-300 hover:border-[#07563D] rounded-2xl p-5 text-center bg-gray-50/50 transition">
                  <input
                    type="file"
                    required
                    accept=".pdf,.xlsx,.xls,.csv,.jpg,.jpeg,.png,.webp"
                    onChange={(e) => {
                      if (e.target.files?.[0]) setUploadFile(e.target.files[0]);
                    }}
                    className="hidden"
                    id="modalUploadVaultFile"
                  />
                  <label htmlFor="modalUploadVaultFile" className="cursor-pointer block">
                    <Upload className="w-6 h-6 text-[#07563D] mx-auto mb-1.5" />
                    <span className="font-bold text-gray-800 block text-xs">
                      {uploadFile ? uploadFile.name : 'Click to select or drag and drop file'}
                    </span>
                    <span className="text-[11px] text-gray-400 block mt-0.5">
                      {uploadFile
                        ? `${(uploadFile.size / (1024 * 1024)).toFixed(2)} MB • ${uploadFile.type}`
                        : 'Maximum size: 20MB. Encrypted private storage.'}
                    </span>
                  </label>
                </div>
              </div>

              {/* Reference # & Dates */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Reference / Challan #</label>
                  <input
                    type="text"
                    value={uploadDocNumber}
                    onChange={(e) => setUploadDocNumber(e.target.value)}
                    placeholder="e.g. TRRN 1012608"
                    className="w-full p-2 border border-gray-200 rounded-xl text-xs outline-none"
                  />
                </div>
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Document Issue Date</label>
                  <input
                    type="date"
                    value={uploadIssueDate}
                    onChange={(e) => setUploadIssueDate(e.target.value)}
                    className="w-full p-2 border border-gray-200 rounded-xl text-xs outline-none"
                  />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="font-semibold text-gray-700">Expiry Date</label>
                    <label className="flex items-center gap-1 text-[10px] text-gray-500 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isPermanentDoc}
                        onChange={(e) => setIsPermanentDoc(e.target.checked)}
                      />
                      Permanent
                    </label>
                  </div>
                  <input
                    type="date"
                    disabled={isPermanentDoc}
                    value={uploadExpiryDate}
                    onChange={(e) => setUploadExpiryDate(e.target.value)}
                    className="w-full p-2 border border-gray-200 rounded-xl text-xs outline-none disabled:bg-gray-100"
                  />
                </div>
              </div>

              {/* Notes */}
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Notes / Remarks</label>
                <textarea
                  rows={2}
                  value={uploadNotes}
                  onChange={(e) => setUploadNotes(e.target.value)}
                  placeholder="Optional compliance remarks or audit notes..."
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs outline-none"
                />
              </div>
            </div>

            <div className="p-4 border-t border-gray-100 bg-gray-50 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setIsUploadModalOpen(false)}
                className="px-4 py-2 bg-white border border-gray-200 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={uploadingState || !uploadFile}
                className="px-5 py-2 bg-[#07563D] hover:bg-[#064e37] disabled:bg-gray-300 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                {uploadingState ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    Encrypting &amp; Uploading...
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Save to Month Folder
                  </>
                )}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 3: RENAME DOCUMENT MODAL */}
      {renameDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitRename}
            className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div>
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <Edit2 className="w-4 h-4 text-[#07563D]" />
                Rename Document
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Update the official title or display filename in the vault.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Document Title *</label>
                <input
                  type="text"
                  required
                  value={newDocTitle}
                  onChange={(e) => setNewDocTitle(e.target.value)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl font-bold text-gray-900 outline-none focus:border-[#07563D]"
                />
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Filename</label>
                <input
                  type="text"
                  value={newDocFileName}
                  onChange={(e) => setNewDocFileName(e.target.value)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl font-mono text-gray-700 outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setRenameDoc(null)}
                className="px-4 py-2 bg-gray-100 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isRenaming}
                className="px-4 py-2 bg-[#07563D] hover:bg-[#064e37] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                {isRenaming ? 'Saving...' : 'Save Title'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 4: MOVE DOCUMENT TO ANOTHER MONTH */}
      {moveDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleSubmitMove}
            className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150"
          >
            <div>
              <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                <MoveRight className="w-4 h-4 text-[#07563D]" />
                Move to Another Month Folder
              </h3>
              <p className="text-xs text-gray-500 mt-0.5">
                Relocate "{moveDoc.documentType}" to a different accounting month.
              </p>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-semibold text-gray-700 block mb-1">Target Year &amp; Month *</label>
                <input
                  type="month"
                  required
                  value={targetMovePeriod}
                  onChange={(e) => setTargetMovePeriod(e.target.value)}
                  className="w-full p-2.5 border border-gray-200 rounded-xl font-bold text-gray-900 outline-none focus:border-[#07563D]"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setMoveDoc(null)}
                className="px-4 py-2 bg-gray-100 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isMoving}
                className="px-4 py-2 bg-[#07563D] hover:bg-[#064e37] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
              >
                {isMoving ? 'Moving...' : 'Move Document'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* MODAL 5: DELETE CONFIRMATION MODAL */}
      {deleteConfirmDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-md p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-rose-50 border border-rose-200 flex items-center justify-center text-rose-600 shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-gray-900 text-base">Delete Document?</h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Are you sure you want to permanently remove this document from the vault?
                </p>
              </div>
            </div>

            <div className="bg-gray-50 p-3 rounded-2xl border border-gray-100 text-xs space-y-1">
              <div className="font-bold text-gray-900">{deleteConfirmDoc.documentType}</div>
              <div className="text-gray-500 font-mono text-[11px]">{deleteConfirmDoc.fileName}</div>
              <div className="text-gray-400 text-[11px]">Period: {deleteConfirmDoc.compliancePeriod || '—'}</div>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteConfirmDoc(null)}
                className="px-4 py-2 bg-gray-100 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isDeleting}
                onClick={handleConfirmDelete}
                className="px-4 py-2 bg-rose-600 hover:bg-rose-700 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                {isDeleting ? 'Deleting...' : 'Confirm Delete'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 6: HR REVIEW DRAWER / MODAL */}
      {reviewDrawerDoc && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg p-6 shadow-2xl space-y-4 animate-in fade-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between border-b border-gray-100 pb-3">
              <div>
                <h3 className="font-bold text-gray-900 text-base flex items-center gap-2">
                  <ShieldCheck className="w-5 h-5 text-[#07563D]" />
                  HR Compliance Audit &amp; Verification
                </h3>
                <p className="text-xs text-gray-500 mt-0.5">
                  Audit document for statutory validity and approve for monthly billing.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReviewDrawerDoc(null)}
                className="p-1 text-gray-400 hover:text-gray-700 rounded-lg"
              >
                <XCircle className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div className="bg-gray-50 p-3 rounded-2xl border border-gray-100 space-y-1">
                <div className="font-bold text-gray-900">{reviewDrawerDoc.documentType}</div>
                <div className="text-gray-500 font-mono text-[11px]">{reviewDrawerDoc.fileName}</div>
                <div className="text-gray-500">Period: {reviewDrawerDoc.compliancePeriod || '—'} &bull; Uploaded: {reviewDrawerDoc.createdAt ? new Date(reviewDrawerDoc.createdAt).toLocaleDateString() : '—'}</div>
              </div>

              <div>
                <label className="font-semibold text-gray-700 block mb-1.5">Audit Decision *</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { id: 'VERIFIED', label: 'Approve & Verify', color: 'bg-emerald-50 text-emerald-800 border-emerald-300' },
                    { id: 'CHANGES_REQUESTED', label: 'Request Changes', color: 'bg-purple-50 text-purple-800 border-purple-300' },
                    { id: 'REJECTED', label: 'Reject Document', color: 'bg-rose-50 text-rose-800 border-rose-300' },
                  ].map((dec) => (
                    <button
                      key={dec.id}
                      type="button"
                      onClick={() => setReviewDecision(dec.id as any)}
                      className={`p-2.5 rounded-xl border text-xs font-bold transition text-center cursor-pointer ${
                        reviewDecision === dec.id
                          ? `${dec.color} ring-2 ring-emerald-600 shadow-xs`
                          : 'bg-white text-gray-600 border-gray-200 hover:bg-gray-50'
                      }`}
                    >
                      {dec.label}
                    </button>
                  ))}
                </div>
              </div>

              {reviewDecision === 'REJECTED' && (
                <div>
                  <label className="font-semibold text-gray-700 block mb-1">Rejection Reason Code *</label>
                  <select
                    value={rejectionReasonCode}
                    onChange={(e) => setRejectionReasonCode(e.target.value)}
                    className="w-full p-2 border border-gray-200 rounded-xl text-xs font-medium outline-none"
                  >
                    <option value="WRONG_DOCUMENT_TYPE">Incorrect document type submitted</option>
                    <option value="EXPIRED_DOCUMENT">Document has already expired</option>
                    <option value="ILLEGIBLE_SCAN">Scan / photo is blurry or illegible</option>
                    <option value="NAME_MISMATCH">Vendor / entity name mismatch</option>
                    <option value="MISSING_SIGNATURE_STAMP">Missing authorized stamp or sign</option>
                    <option value="WRONG_PERIOD">Period / challan date does not match</option>
                  </select>
                </div>
              )}

              <div>
                <label className="font-semibold text-gray-700 block mb-1">Review Notes &amp; Audit Trail *</label>
                <textarea
                  rows={3}
                  value={reviewerNotes}
                  onChange={(e) => setReviewerNotes(e.target.value)}
                  placeholder="Official compliance review remarks for the vendor..."
                  className="w-full p-2 border border-gray-200 rounded-xl text-xs outline-none"
                />
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
              <button
                type="button"
                onClick={() => setReviewDrawerDoc(null)}
                className="px-4 py-2 bg-gray-100 rounded-xl text-xs font-bold text-gray-700 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isSubmittingReview}
                onClick={handleSubmitReview}
                className="px-5 py-2 bg-[#07563D] hover:bg-[#064e37] text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer flex items-center gap-1.5"
              >
                {isSubmittingReview ? 'Recording...' : 'Submit Decision'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
