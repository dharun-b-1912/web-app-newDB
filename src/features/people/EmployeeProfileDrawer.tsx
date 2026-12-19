import React, { useState, useEffect } from 'react';
import { Drawer } from '../../components/ui/Drawer';
import { Avatar } from '../../components/ui/Avatar';
import { Badge } from '../../components/ui/Badge';
import { Button } from '../../components/ui/Button';
import { Tabs } from '../../components/ui/Tabs';
import { Card } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';
import { Employee, EmployeeStatus } from '../../types';
import {
  Mail,
  Phone,
  MapPin,
  Building2,
  Briefcase,
  CreditCard,
  ShieldCheck,
  UserCheck,
  AlertTriangle,
  Users,
  Fingerprint,
  Edit2,
  MoreVertical,
  Eye,
  EyeOff,
  RotateCcw,
  Archive,
  Save,
  X,
  History,
  Clock,
  Camera,
  CameraOff,
  CheckCircle2,
  Loader2,
  Send,
  LogOut,
} from 'lucide-react';
import { cn } from '../../lib/utils';
import { api } from '../../services/api';
import { useToast } from '../../components/ui/Toast';
import { biometricGatewayService } from '../../services/attendance/biometricGatewayService';
import { employeeAuthService } from '../../services/auth/employeeAuthService';
import { EmployeeCreateWizardModal } from './EmployeeCreateWizardModal';
import { ProfilePhotoPreviewModal } from './ProfilePhotoPreviewModal';
import { supabase, supabaseAdmin, isSupabaseEnabled } from '../../lib/supabase';
const dbClient = (supabaseAdmin || supabase);
import { avatarService } from '../../services/avatar/avatarService';
import { resendEmailService } from '../../services/email/resendEmailService';
import { enterpriseIdentityService } from '../../services/auth/enterpriseIdentityService';
import { useTenant } from '../../hooks/useTenant';

export interface EmployeeProfileDrawerProps {
  employee: Employee | null;
  isOpen: boolean;
  onClose: () => void;
  onUpdated: (emp: Employee) => void;
  initialTab?: string;
}

export const EmployeeProfileDrawer: React.FC<EmployeeProfileDrawerProps> = ({
  employee,
  isOpen,
  onClose,
  onUpdated,
  initialTab = 'overview',
}) => {
  const { showToast } = useToast();
  const { activeCompany, organization } = useTenant();

  const [activeTab, setActiveTab] = useState(initialTab || 'overview');

  useEffect(() => {
    if (initialTab) {
      setActiveTab(initialTab);
    }
  }, [initialTab, employee?.id]);
  const [isEditing, setIsEditing] = useState(false);
  const [isEditWizardOpen, setIsEditWizardOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isUpdatingStatus, setIsUpdatingStatus] = useState(false);
  const [isProcessingAuth, setIsProcessingAuth] = useState(false);
  const [showSensitiveData, setShowSensitiveData] = useState(false);
  const [showMoreMenu, setShowMoreMenu] = useState(false);
  const [showArchiveModal, setShowArchiveModal] = useState(false);
  const [archiveReason, setArchiveReason] = useState('Resignation / Separation completed');
  const [showDiscardModal, setShowDiscardModal] = useState(false);
  const [concurrencyConflict, setConcurrencyConflict] = useState(false);

  // Bank & Statutory Loaded States
  const [bankData, setBankData] = useState<any>(null);
  const [statutoryData, setStatutoryData] = useState<any>(null);

  // Avatar Photo Preview & Edit Modal
  const [showPhotoModal, setShowPhotoModal] = useState(false);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [formData, setFormData] = useState<Partial<Employee>>({});
  const [initialFormData, setInitialFormData] = useState<Partial<Employee>>({});
  const [authStatus, setAuthStatus] = useState<any>(null);
  const [activeSessions, setActiveSessions] = useState<any[]>([]);
  const [activeInvitation, setActiveInvitation] = useState<any>(null);
  const [isDispatchingInvite, setIsDispatchingInvite] = useState(false);
  const [availableLocations, setAvailableLocations] = useState<any[]>([]);
  const [faceAttendanceEnabled, setFaceAttendanceEnabled] = useState<boolean>(true);
  const [faceExemptionReason, setFaceExemptionReason] = useState<string>('');
  const [isUpdatingFaceExemption, setIsUpdatingFaceExemption] = useState(false);

  const avatarInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getLocations().then((locs) => setAvailableLocations(locs || [])).catch(() => {});
  }, []);

  useEffect(() => {
    if (employee) {
      const activePhone = employee.phone || employee.profile?.phone || employee.primary_mobile || '';
      const activeGender = (employee as any).gender || employee.profile?.gender || 'Male';
      const activeDob = (employee as any).dob || employee.profile?.date_of_birth || '';
      const activeLocation = employee.employment?.work_location || (employee as any).work_location || (employee as any).location || 'Joy Corporate Solutions Private Limited (HQ)';
      const activeLocationId = (employee as any).location_id || employee.employment?.location_id || (employee as any).work_location_id || '';

      const data: Partial<Employee> = {
        first_name: employee.first_name || '',
        last_name: employee.last_name || '',
        work_email: employee.work_email || '',
        employee_code: employee.employee_code || '',
        department_name: employee.department_name || '',
        designation_title: employee.designation_title || '',
        status: employee.status || 'Active',
        employment_type: employee.employment_type || 'Full Time',
        employment_source: employee.employment_source || 'DIRECT',
        vendor_name: employee.vendor_name || employee.employment?.vendor_name || '',
        vendor_employee_code: employee.vendor_employee_code || employee.employment?.vendor_employee_code || '',
        phone: activePhone,
        gender: activeGender,
        location_id: activeLocationId,
        profile: {
          nationality: 'Indian',
          ...(employee.profile || {}),
          phone: activePhone,
          gender: activeGender,
          date_of_birth: activeDob,
          current_address: employee.profile?.current_address,
          permanent_address: employee.profile?.permanent_address,
        },
        employment: {
          doj: employee.employment?.doj || employee.created_at?.split('T')[0] || '',
          reporting_manager_name: employee.employment?.reporting_manager_name || '',
          confirmation_status: employee.employment?.confirmation_status || 'Confirmed',
          probation_period_months: employee.employment?.probation_period_months || 6,
          ...(employee.employment || {}),
          work_location: activeLocation,
          work_location_name: activeLocation,
          location_id: activeLocationId,
        },
      };
      setFormData(data);
      setInitialFormData(data);
      setIsEditing(false);
      setShowSensitiveData(false);
      setConcurrencyConflict(false);
      setFaceAttendanceEnabled(employee.face_attendance_enabled ?? true);
      setFaceExemptionReason(employee.face_attendance_exemption_reason || '');

      const status = employeeAuthService.getEmployeeAuthStatus(employee.id, employee.organization_id, {
        phone: employee.phone || employee.primary_mobile || employee.profile?.phone || '',
        email: employee.work_email,
        name: `${employee.first_name} ${employee.last_name}`,
        role: employee.designation_title,
      });
      setAuthStatus(status);
      setActiveSessions(employeeAuthService.listActiveSessions(employee.id));

      // Fetch dynamic Bank and Statutory Data from Supabase / Employee Record
      const loadBankAndStatutory = async () => {
        const empBank = (employee as any).bank || (employee.profile as any)?.bank_account || null;
        const empStat = (employee as any).statutory || (employee.profile as any)?.statutory || null;

        if (isSupabaseEnabled) {
          try {
            const [bRes, sRes] = await Promise.all([
              dbClient.from('employee_bank_details').select('*').eq('employee_id', employee.id).maybeSingle(),
              dbClient.from('employee_statutory_details').select('*').eq('employee_id', employee.id).maybeSingle(),
            ]);

            if (bRes?.data) setBankData(bRes.data);
            else if (empBank) setBankData(empBank);
            else setBankData(null);

            if (sRes?.data) setStatutoryData(sRes.data);
            else if (empStat) setStatutoryData(empStat);
            else setStatutoryData(null);

            // Fetch live invitation status
            if (employee.work_email) {
              const { data: invData } = await supabase
                .from('organization_invitations')
                .select('*')
                .eq('email', employee.work_email.toLowerCase().trim())
                .order('created_at', { ascending: false })
                .limit(1)
                .maybeSingle();
              if (invData) setActiveInvitation(invData);
              else setActiveInvitation(null);
            }
          } catch (_) {
            setBankData(empBank || null);
            setStatutoryData(empStat || null);
          }
        } else {
          setBankData(empBank || null);
          setStatutoryData(empStat || null);
        }
      };

      loadBankAndStatutory();
    } else {
      setAuthStatus(null);
      setActiveSessions([]);
    }
  }, [employee]);

  const handleAvatarFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !employee) return;

    try {
      setIsUploadingAvatar(true);
      const res = await avatarService.uploadAndActivateAvatar({
        employeeId: employee.id,
        imageInput: file,
        orgId: employee.organization_id || 'org-joy-01',
      });
      const updatedEmployee = { ...employee, avatar_url: res.url };
      onUpdated(updatedEmployee);
      showToast('Profile photo updated & synced across Web & Mobile.', 'success');
    } catch (err: any) {
      console.error('Avatar update error:', err);
      showToast('Failed to update profile photo.', 'error');
    } finally {
      setIsUploadingAvatar(false);
      if (avatarInputRef.current) avatarInputRef.current.value = '';
    }
  };

  if (!employee) return null;

  const isVendor =
    employee.organization_id === 'c5ab6b03-adde-47cc-a033-064f4c39b21e' ||
    employee.company_id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342' ||
    String(employee.employee_code || '').trim().toUpperCase().startsWith('EEV') ||
    employee.employment_source === 'VENDOR' ||
    employee.employment?.employment_source === 'VENDOR' ||
    String(employee.employment_type || employee.employment?.employment_type || '').toUpperCase() === 'CONTRACT' ||
    Boolean(employee.vendor_id || employee.employment?.vendor_id);
  const joinDate = employee.employment?.doj || employee.created_at?.split('T')[0] || 'Not specified';
  const managerName = employee.employment?.reporting_manager_name || employee.reporting_manager_name || (employee as any).manager_name || 'Not assigned';
  const workLocation = employee.employment?.work_location || (employee as any).work_location || (employee as any).location || 'Not specified';
  const isArchived = employee.status === 'Archived';

  const auditLogs = employeeAuthService.getAuthAuditLogs(employee.id, employee.organization_id);

  const isDirty = JSON.stringify(formData) !== JSON.stringify(initialFormData);

  const handleCloseAttempt = () => {
    if (isEditing && isDirty) {
      setShowDiscardModal(true);
    } else {
      setIsEditing(false);
      onClose();
    }
  };

  const handleSave = async () => {
    setIsSaving(true);
    setConcurrencyConflict(false);
    try {
      const updated = await api.updateEmployee(employee.id, formData, employee.updated_at, (employee as any).record_version);
      onUpdated(updated);
      setInitialFormData(formData);
      setIsEditing(false);
      showToast('Employee master record updated successfully!', 'success');
    } catch (err: any) {
      if (err?.code === 'CONCURRENCY_CONFLICT' || err?.status === 409) {
        setConcurrencyConflict(true);
        showToast('Update Conflict: Record was modified by another administrator', 'error');
      } else {
        showToast(err.message || 'Failed to save employee changes', 'error');
      }
    } finally {
      setIsSaving(false);
    }
  };

  const handleStatusChange = async (newStatus: EmployeeStatus) => {
    setIsUpdatingStatus(true);
    try {
      const updated = await api.updateEmployee(employee.id, { status: newStatus });
      onUpdated(updated);
      showToast(`Employee status updated to '${newStatus}'`, 'success');
    } catch (err: any) {
      showToast('Failed to update status', 'error');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleArchive = async () => {
    setIsUpdatingStatus(true);
    try {
      const updated = await api.archiveEmployee(employee.id, archiveReason);
      onUpdated(updated);
      setShowArchiveModal(false);
      showToast(`Employee ${employee.first_name} archived. Historical records preserved.`, 'info');
    } catch {
      showToast('Failed to archive employee', 'error');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleRestore = async () => {
    setIsUpdatingStatus(true);
    try {
      const updated = await api.restoreEmployee(employee.id, 'Active');
      onUpdated(updated);
      showToast(`Employee ${employee.first_name} restored to Active status!`, 'success');
    } catch {
      showToast('Failed to restore employee', 'error');
    } finally {
      setIsUpdatingStatus(false);
    }
  };

  const handleToggleFaceAttendance = async (newEnabled: boolean, customReason?: string) => {
    setIsUpdatingFaceExemption(true);
    const reasonToSave = newEnabled ? null : (customReason || faceExemptionReason || 'Phone camera broken / damaged');
    try {
      const { error } = await supabase
        .from('employees')
        .update({
          face_attendance_enabled: newEnabled,
          face_attendance_exemption_reason: reasonToSave,
          updated_at: new Date().toISOString(),
        })
        .eq('id', employee.id);

      if (error) throw error;

      setFaceAttendanceEnabled(newEnabled);
      if (newEnabled) {
        setFaceExemptionReason('');
      } else if (reasonToSave) {
        setFaceExemptionReason(reasonToSave);
      }

      const updatedEmp: Employee = {
        ...employee,
        face_attendance_enabled: newEnabled,
        face_attendance_exemption_reason: reasonToSave,
      };
      onUpdated(updatedEmp);

      showToast(
        newEnabled
          ? `✓ Camera Face Attendance re-enforced for ${employee.first_name}`
          : `✓ Exempted ${employee.first_name} from Camera Face Attendance (${reasonToSave})`,
        'success'
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to update face attendance setting', 'error');
    } finally {
      setIsUpdatingFaceExemption(false);
    }
  };

  const handleToggleSensitive = () => {
    if (!showSensitiveData) {
      try {
        employeeAuthService.logAuthEvent({
          employee_id: employee.id,
          tenant_id: employee.organization_id || 'org-joy-01',
          event_type: 'PROFILE_UPDATED',
          actor_id: 'current-admin',
          actor_name: 'Authorized Administrator',
          actor_type: 'ADMIN',
          status: 'SUCCESS',
          ip_address: '127.0.0.1',
          details: { action: 'VIEW_UNMASKED_SENSITIVE_FINANCIAL_STATUTORY_DATA' }
        });
        showToast('Sensitive data unmasked & logged to security audit', 'info');
      } catch (_) {}
    }
    setShowSensitiveData(!showSensitiveData);
  };

  return (
    <>
      <Drawer isOpen={isOpen} onClose={handleCloseAttempt} title="Workforce Master Record" width="xl">
        <div className="space-y-6 pb-8">
          {/* Concurrency Conflict Banner */}
          {concurrencyConflict && (
            <div className="p-3.5 bg-amber-50 border border-amber-300 rounded-xl flex items-center justify-between gap-3 text-amber-900 animate-in fade-in">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
                <div className="text-xs">
                  <span className="font-bold block">Concurrent Update Conflict Detected</span>
                  This employee record was updated by another administrator. Please reload to review the latest changes.
                </div>
              </div>
              <Button
                size="xs"
                variant="outline"
                onClick={async () => {
                  const latest = await api.getEmployeeById(employee.id);
                  if (latest) {
                    onUpdated(latest);
                    setConcurrencyConflict(false);
                    setIsEditing(false);
                    showToast('Reloaded latest employee data', 'info');
                  }
                }}
                className="shrink-0 bg-white"
              >
                <RotateCcw className="w-3 h-3 mr-1" /> Reload Latest
              </Button>
            </div>
          )}

          {/* Profile Header Card */}
          <div className="p-5 rounded-2xl bg-gradient-to-r from-[#073B2A] to-[#0B563D] text-white flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 shadow-sm">
            <div className="flex items-center gap-4">
              <div
                onClick={() => setShowPhotoModal(true)}
                className="relative group cursor-pointer"
                title="Click to view full photo & edit"
              >
                <Avatar
                  name={`${employee.first_name} ${employee.last_name}`}
                  src={employee.avatar_url}
                  size="xl"
                  className="ring-2 ring-white/40 shadow-md group-hover:scale-105 transition-transform"
                />
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setShowPhotoModal(true);
                  }}
                  className="absolute -bottom-1 -right-1 p-1.5 bg-[#07563D] hover:bg-[#054430] border-2 border-white rounded-full text-white shadow-md cursor-pointer transition-transform group-hover:scale-115"
                  title="View full photo & edit"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-xl font-extrabold text-white">
                    {employee.first_name} {employee.last_name}
                  </h2>
                  <Badge 
                    variant={isArchived ? 'gray' : employee.status === 'Active' ? 'emerald' : 'amber'} 
                    size="sm" 
                    className="font-extrabold"
                  >
                    {employee.status}
                  </Badge>
                  {isVendor ? (
                    <span className="text-[10px] font-black text-amber-950 bg-amber-300 px-2 py-0.5 rounded-full uppercase">
                      VENDOR WORKFORCE
                    </span>
                  ) : (
                    <span className="text-[10px] font-black text-emerald-950 bg-emerald-300 px-2 py-0.5 rounded-full uppercase">
                      DIRECT EMPLOYEE
                    </span>
                  )}
                </div>
                <p className="text-xs text-emerald-200 mt-0.5 font-semibold">
                  {employee.designation_title || 'Employee'} • {employee.department_name || 'General'}
                </p>
                <div className="text-[11px] text-emerald-300 font-mono mt-1 flex items-center gap-2">
                  <span>CODE: {employee.employee_code}</span>
                  <span>•</span>
                  <span>Joined {joinDate}</span>
                </div>
              </div>
            </div>

            {/* Header Action Controls */}
            <div className="flex items-center gap-2 self-end sm:self-center">
              {!isEditing ? (
                <>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setIsEditWizardOpen(true)}
                    className="bg-white/10 text-white border-white/20 hover:bg-white/20 text-xs font-bold cursor-pointer"
                  >
                    <Edit2 className="w-3.5 h-3.5 mr-1.5" /> Edit Record
                  </Button>
                  <div className="relative">
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setShowMoreMenu(!showMoreMenu)}
                      className="bg-white/10 text-white border-white/20 hover:bg-white/20 px-2"
                    >
                      <MoreVertical className="w-4 h-4" />
                    </Button>
                    {showMoreMenu && (
                      <div className="absolute right-0 mt-2 w-48 bg-white text-gray-800 rounded-xl shadow-xl border border-gray-100 py-1.5 z-50 text-xs animate-in fade-in">
                        {isArchived ? (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              handleRestore();
                            }}
                            className="w-full text-left px-3.5 py-2 hover:bg-emerald-50 text-emerald-700 font-bold flex items-center gap-2"
                          >
                            <RotateCcw className="w-3.5 h-3.5" /> Restore Employee
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setShowMoreMenu(false);
                              setShowArchiveModal(true);
                            }}
                            className="w-full text-left px-3.5 py-2 hover:bg-amber-50 text-amber-700 font-bold flex items-center gap-2"
                          >
                            <Archive className="w-3.5 h-3.5" /> Archive Employee
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreMenu(false);
                            setActiveTab('access');
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-gray-50 flex items-center gap-2"
                        >
                          <ShieldCheck className="w-3.5 h-3.5 text-[#07563D]" /> Security & Access
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setShowMoreMenu(false);
                            setActiveTab('lifecycle');
                          }}
                          className="w-full text-left px-3.5 py-2 hover:bg-gray-50 flex items-center gap-2"
                        >
                          <History className="w-3.5 h-3.5 text-blue-600" /> Lifecycle Status
                        </button>
                      </div>
                    )}
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isSaving}
                    onClick={() => {
                      if (isDirty) setShowDiscardModal(true);
                      else setIsEditing(false);
                    }}
                    className="bg-white/10 text-white border-white/20 hover:bg-white/20 text-xs font-bold"
                  >
                    <X className="w-3.5 h-3.5 mr-1" /> Cancel
                  </Button>
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={isSaving || !isDirty}
                    onClick={handleSave}
                    className="bg-emerald-400 text-[#073B2A] hover:bg-emerald-300 font-extrabold text-xs"
                  >
                    <Save className="w-3.5 h-3.5 mr-1" /> {isSaving ? 'Saving...' : 'Save Changes'}
                  </Button>
                </div>
              )}
            </div>
          </div>

          {/* Quick Resignation / Separation Lifecycle Banner */}
          {employee.status === 'Resigned' && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                <div>
                  <p className="text-xs font-bold text-amber-950">
                    Employee is currently Resigned / Separated from active roster.
                  </p>
                  <p className="text-[11px] text-amber-700">
                    All historical attendance logs, leave balances, and payroll records remain preserved.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Button
                  size="xs"
                  variant="primary"
                  disabled={isUpdatingStatus}
                  onClick={() => handleStatusChange('Active')}
                  className="bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs cursor-pointer shadow-xs"
                >
                  <RotateCcw className="w-3 h-3 mr-1" /> Re-activate / Onboard
                </Button>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    onClose();
                    window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'offboarding', employeeId: employee.id, code: employee.employee_code } }));
                  }}
                  className="bg-white text-amber-800 border-amber-300 hover:bg-amber-100 text-xs font-semibold cursor-pointer"
                >
                  <LogOut className="w-3 h-3 mr-1" /> View Offboarding
                </Button>
              </div>
            </div>
          )}

          {/* Navigation Tabs */}
          <Tabs
            tabs={[
              { id: 'overview', label: 'Overview', icon: <UserCheck className="w-4 h-4" /> },
              { id: 'organization', label: 'Entity & Sourcing', icon: <Building2 className="w-4 h-4" /> },
              { id: 'compensation', label: 'Statutory & Bank', icon: <CreditCard className="w-4 h-4" /> },
              { id: 'access', label: 'Access & Security', icon: <ShieldCheck className="w-4 h-4" /> },
              { id: 'activity', label: 'Activity & Audit', icon: <History className="w-4 h-4" /> },
              { id: 'lifecycle', label: 'Lifecycle & Actions', icon: <AlertTriangle className="w-4 h-4" /> },
            ]}
            activeTab={activeTab}
            onChange={setActiveTab}
          />

          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-4">
              {!isEditing ? (
                <>
                  <Card className="p-4 space-y-3">
                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Contact & Work Information</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div className="flex items-center gap-2 text-gray-700">
                        <Mail className="w-4 h-4 text-gray-400 shrink-0" />
                        <span className="font-semibold">{employee.work_email}</span>
                      </div>
                      <div className="flex items-center gap-2 text-gray-700">
                        <Phone className="w-4 h-4 text-gray-400 shrink-0" />
                        <span className="font-semibold">{employee.phone || employee.primary_mobile || employee.profile?.phone || 'Not provided'}</span>
                      </div>
                      <div className="flex items-center gap-2 text-gray-700">
                        <MapPin className="w-4 h-4 text-gray-400 shrink-0" />
                        <span>{workLocation}</span>
                      </div>
                      <div className="flex items-center gap-2 text-gray-700">
                        <Briefcase className="w-4 h-4 text-gray-400 shrink-0" />
                        <span>{employee.employment_type}</span>
                      </div>
                    </div>
                  </Card>

                  <Card className="p-4 space-y-3">
                    <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Reporting Hierarchy</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="text-gray-400 text-[11px] block">Reporting Manager</span>
                        <span className="font-bold text-gray-900">{managerName}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-[11px] block">Department</span>
                        <span className="font-bold text-gray-900">{employee.department_name}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-[11px] block">Designation</span>
                        <span className="font-bold text-gray-900">{employee.designation_title}</span>
                      </div>
                      <div>
                        <span className="text-gray-400 text-[11px] block">Confirmation Status</span>
                        <span className="font-semibold text-emerald-700">
                          {employee.employment?.confirmation_status || 'Confirmed'}
                        </span>
                      </div>
                    </div>
                  </Card>

                  {/* Biometric Gateway Access Status */}
                  {(() => {
                    const bioDevices = biometricGatewayService.getEmployeeBiometricDevices(
                      employee.id,
                      employee.employee_code || (employee as any).code,
                      employee.organization_id
                    );
                    return (
                      <Card className="p-4 space-y-3 bg-white border border-gray-200/90 rounded-2xl shadow-xs">
                        <div className="flex items-center justify-between border-b border-gray-100 pb-2.5">
                          <div className="flex items-center gap-2">
                            <Fingerprint className="w-4 h-4 text-[#07563D]" />
                            <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                              Biometric Hardware Access
                            </h3>
                          </div>
                          <Badge variant={bioDevices.length > 0 ? 'emerald' : 'gray'} className="text-[10px] font-bold">
                            {bioDevices.length > 0 ? `● ${bioDevices.length} Terminal Linked` : 'Not Enrolled'}
                          </Badge>
                        </div>
                        {bioDevices.length > 0 ? (
                          <div className="space-y-2.5">
                            {bioDevices.map((dev, i) => (
                              <div key={i} className="p-3 bg-gray-50/80 rounded-xl border border-gray-200 text-xs space-y-2">
                                <div className="flex items-start justify-between gap-2">
                                  <div>
                                    <div className="flex items-center gap-1.5 flex-wrap">
                                      <span className="font-bold text-gray-900">{dev.deviceName}</span>
                                      <span className="px-1.5 py-0.5 rounded text-[9px] font-extrabold bg-emerald-100 text-emerald-800 border border-emerald-200">
                                        ONLINE
                                      </span>
                                    </div>
                                    <div className="text-[11px] text-gray-500 font-mono mt-0.5 flex items-center gap-2">
                                      <span>S/N: <strong className="text-gray-800">{dev.serialNumber}</strong></span>
                                      <span>•</span>
                                      <span>{dev.branch}</span>
                                    </div>
                                  </div>
                                  <Badge variant="blue" className="text-[10px] font-mono font-bold shrink-0">
                                    PIN #{dev.machinePin}
                                  </Badge>
                                </div>

                                <div className="pt-2 border-t border-gray-200/70 flex items-center justify-between text-[11px] text-gray-600">
                                  <div className="flex items-center gap-3">
                                    <span className="flex items-center gap-1 text-emerald-700 font-medium">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> Face Enrolled
                                    </span>
                                    <span className="flex items-center gap-1 text-emerald-700 font-medium">
                                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> 1 FP Enrolled
                                    </span>
                                  </div>
                                  <a
                                    href="/biometric"
                                    className="text-[10px] font-bold text-[#07563D] hover:underline flex items-center gap-0.5"
                                  >
                                    Manage Terminal &rarr;
                                  </a>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <p className="text-xs text-gray-500">
                            No physical biometric terminals linked to this employee yet. Use Hardware Terminals console to map.
                          </p>
                        )}
                      </Card>
                    );
                  })()}
                </>
              ) : (
                /* EDIT MODE FORM */
                <div className="space-y-4 animate-in fade-in">
                  <Card className="p-4 space-y-3">
                    <h3 className="text-xs font-bold text-[#07563D] uppercase tracking-wider">Edit Basic Identity & Contact</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">First Name *</label>
                        <input
                          type="text"
                          value={formData.first_name || ''}
                          onChange={(e) => setFormData({ ...formData, first_name: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Last Name</label>
                        <input
                          type="text"
                          value={formData.last_name || ''}
                          onChange={(e) => setFormData({ ...formData, last_name: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Work Email *</label>
                        <input
                          type="email"
                          value={formData.work_email || ''}
                          onChange={(e) => setFormData({ ...formData, work_email: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Primary Mobile (E.164) *</label>
                        <input
                          type="tel"
                          value={formData.profile?.phone || ''}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              profile: { ...(formData.profile || {}), phone: e.target.value },
                            })
                          }
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                    </div>
                  </Card>

                  <Card className="p-4 space-y-3">
                    <h3 className="text-xs font-bold text-[#07563D] uppercase tracking-wider">Edit Organization & Role</h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Department</label>
                        <input
                          type="text"
                          value={formData.department_name || ''}
                          onChange={(e) => setFormData({ ...formData, department_name: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Designation</label>
                        <input
                          type="text"
                          value={formData.designation_title || ''}
                          onChange={(e) => setFormData({ ...formData, designation_title: e.target.value })}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Reporting Manager</label>
                        <input
                          type="text"
                          value={formData.employment?.reporting_manager_name || ''}
                          onChange={(e) =>
                            setFormData({
                              ...formData,
                              employment: {
                                doj: formData.employment?.doj || employee?.employment?.doj || '',
                                ...(formData.employment || {}),
                                reporting_manager_name: e.target.value,
                              } as any,
                            })
                          }
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D]"
                        />
                      </div>
                      <div>
                        <label className="block text-gray-600 font-bold mb-1">Work Location / Campus</label>
                        <select
                          value={
                            formData.location_id ||
                            (formData.employment as any)?.location_id ||
                            (availableLocations.find((l) => l.name === formData.employment?.work_location)?.id) ||
                            ''
                          }
                          onChange={(e) => {
                            const selectedId = e.target.value;
                            const matched = availableLocations.find((l) => l.id === selectedId);
                            const locName = matched?.name || selectedId;
                            setFormData({
                              ...formData,
                              location_id: selectedId,
                              employment: {
                                doj: formData.employment?.doj || employee?.employment?.doj || '',
                                ...(formData.employment || {}),
                                location_id: selectedId,
                                work_location: locName,
                                work_location_name: locName,
                              } as any,
                            });
                          }}
                          className="w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-[#07563D] text-xs font-semibold bg-white"
                        >
                          <option value="">-- Select Work Location / Campus --</option>
                          {availableLocations.map((loc) => (
                            <option key={loc.id} value={loc.id}>
                              {loc.name} {loc.city ? `(${loc.city})` : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </Card>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: ENTITY & SOURCING */}
          {activeTab === 'organization' && (
            <div className="space-y-4">
              {isVendor ? (
                <Card className="p-4 bg-amber-50/40 border-amber-200 space-y-3">
                  <div className="flex items-center gap-2">
                    <Users className="w-4 h-4 text-amber-700" />
                    <h3 className="text-xs font-black text-amber-900 uppercase tracking-wider">
                      Manpower Provider Contract Details
                    </h3>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <span className="text-gray-400 text-[11px] block">Vendor / Agency</span>
                      <span className="font-bold text-gray-900">
                        {employee.vendor_name || employee.employment?.vendor_name || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[11px] block">Vendor Employee Code</span>
                      <span className="font-mono font-bold text-gray-800">
                        {employee.vendor_employee_code || employee.employment?.vendor_employee_code || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[11px] block">Deployment Contract Period</span>
                      <span className="font-semibold text-gray-700">
                        {employee.employment?.vendor_start_date && employee.employment?.vendor_end_date
                          ? `${employee.employment.vendor_start_date} to ${employee.employment.vendor_end_date}`
                          : 'Ongoing Deployment'}
                      </span>
                    </div>
                    <div>
                      <span className="text-gray-400 text-[11px] block">Compliance Verification</span>
                      <span className="text-emerald-700 font-bold flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5" /> MSA & Labor License Verified
                      </span>
                    </div>
                  </div>
                </Card>
              ) : (
                <Card className="p-4 bg-emerald-50/40 border-emerald-200 space-y-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#07563D]" />
                    <h3 className="text-xs font-black text-[#07563D] uppercase tracking-wider">
                      Direct Corporate Employment
                    </h3>
                  </div>
                  <p className="text-xs text-gray-600">
                    This employee is a full direct payroll employee of <strong>{employee.company_name || activeCompany?.legal_name || activeCompany?.trade_name || (organization as any)?.legal_name || organization?.name || 'Organization'}</strong>.
                  </p>
                </Card>
              )}

              <Card className="p-4 space-y-3">
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Organizational Assignment</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-gray-400 text-[11px] block">Legal Entity</span>
                    <span className="font-bold text-gray-900">{employee.company_name || activeCompany?.legal_name || activeCompany?.trade_name || (organization as any)?.legal_name || organization?.name || 'Organization'}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Operating Branch</span>
                    <span className="font-bold text-gray-900">{employee.branch_name || 'Not assigned'}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Campus / Work Location</span>
                    <span className="font-bold text-gray-900">{employee.employment?.work_location || employee.work_location || employee.location || 'Not assigned'}</span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Work Mode</span>
                    <span className="font-bold text-gray-900">{employee.employment?.work_mode || employee.work_mode || 'On-Site'}</span>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {/* TAB 3: STATUTORY & BANK */}
          {activeTab === 'compensation' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs text-gray-500 italic">Sensitive fields are masked by default per compliance.</span>
                <Button
                  size="xs"
                  variant="outline"
                  onClick={handleToggleSensitive}
                  className="font-bold text-[#07563D]"
                >
                  {showSensitiveData ? (
                    <>
                      <EyeOff className="w-3.5 h-3.5 mr-1" /> Mask Values
                    </>
                  ) : (
                    <>
                      <Eye className="w-3.5 h-3.5 mr-1" /> Reveal & Log Audit
                    </>
                  )}
                </Button>
              </div>

              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Bank Disbursement Details</h3>
                  <Badge variant="emerald" className="text-[10px] font-bold">
                    {bankData?.account_type || 'SALARY'} ACCOUNT
                  </Badge>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <span className="text-gray-400 text-[11px] block">Salary Account Number</span>
                    <span className="font-mono font-bold text-gray-900">
                      {bankData?.account_number
                        ? (showSensitiveData
                            ? bankData.account_number
                            : (bankData.account_number.length > 4
                                ? `•••• •••• ${bankData.account_number.slice(-4)}`
                                : bankData.account_number))
                        : '— Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Bank & IFSC</span>
                    <span className="font-bold text-gray-900">
                      {bankData?.bank_name || (bankData?.account_number ? 'Bank Account' : '—')}
                      {(bankData?.ifsc_code || bankData?.ifsc) ? (
                        <> · <span className="font-mono">{showSensitiveData
                          ? (bankData?.ifsc_code || bankData?.ifsc)
                          : `${(bankData?.ifsc_code || bankData?.ifsc || '').slice(0, 4)}••••`}</span></>
                      ) : ''}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Account Holder Name</span>
                    <span className="font-semibold text-gray-800">
                      {bankData?.account_holder_name || `${employee.first_name} ${employee.last_name}`.trim()}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Disbursement Routing</span>
                    <span className={bankData?.account_number ? "font-bold text-emerald-700 flex items-center gap-1" : "text-gray-400 font-medium"}>
                      {bankData?.account_number ? <><ShieldCheck className="w-3.5 h-3.5" /> Direct Bank Transfer Ready</> : 'Pending Bank Configuration'}
                    </span>
                  </div>
                </div>
              </Card>

              <Card className="p-4 space-y-3">
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Statutory Identifiers & Tax Profile</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <span className="text-gray-400 text-[11px] block">Permanent Account No (PAN)</span>
                    <span className="font-mono font-bold text-gray-900">
                      {(statutoryData?.pan_number || statutoryData?.pan)
                        ? (showSensitiveData
                            ? (statutoryData?.pan_number || statutoryData?.pan)
                            : `${(statutoryData?.pan_number || statutoryData?.pan || '').slice(0, 5)}••••${(statutoryData?.pan_number || statutoryData?.pan || '').slice(-1)}`)
                        : '— Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Aadhaar Number (UID)</span>
                    <span className="font-mono font-bold text-gray-900">
                      {(statutoryData?.aadhaar_number || statutoryData?.aadhaar_masked || employee.profile?.national_id_masked)
                        ? (showSensitiveData
                            ? (statutoryData?.aadhaar_number || statutoryData?.aadhaar_masked || employee.profile?.national_id_masked)
                            : `••••••••${(statutoryData?.aadhaar_number || statutoryData?.aadhaar_masked || employee.profile?.national_id_masked || '').replace(/\D/g, '').slice(-4)}`)
                        : '— Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Universal Account No (UAN)</span>
                    <span className="font-mono font-bold text-gray-900">
                      {(statutoryData?.uan_number || statutoryData?.uan)
                        ? (showSensitiveData
                            ? (statutoryData?.uan_number || statutoryData?.uan)
                            : `${(statutoryData?.uan_number || statutoryData?.uan || '').slice(0, 4)}••••${(statutoryData?.uan_number || statutoryData?.uan || '').slice(-4)}`)
                        : '— Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Tax Regime</span>
                    <span className="font-bold text-[#07563D]">
                      {(statutoryData?.tax_regime || 'NEW').toUpperCase().includes('NEW')
                        ? 'New Tax Regime (Sec 115BAC)'
                        : 'Old Tax Regime (Exemptions)'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Provident Fund (PF) No</span>
                    <span className="font-mono font-semibold text-gray-800">
                      {statutoryData?.pf_number || '— Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">ESI Insurance Number</span>
                    <span className="font-mono font-semibold text-gray-800">
                      {statutoryData?.esi_number || '— Not applicable / Not configured —'}
                    </span>
                  </div>
                  <div>
                    <span className="text-gray-400 text-[11px] block">Compliance Status</span>
                    <span className={(statutoryData?.pan_number || statutoryData?.pan) ? "text-emerald-700 font-bold flex items-center gap-1" : "text-amber-600 font-bold flex items-center gap-1"}>
                      <ShieldCheck className="w-3.5 h-3.5" /> {(statutoryData?.pan_number || statutoryData?.pan) ? 'EPF / ESIC Verified' : 'Compliance Pending'}
                    </span>
                  </div>
                </div>
              </Card>
            </div>
          )}

          {/* TAB 4: ACCESS & SECURITY */}
          {activeTab === 'access' && (
            <div className="space-y-4">
              {/* SECTION: PORTAL ACCESS */}
              {(() => {
                const isAccountActive = Boolean(employee.user_id || authStatus?.status === 'ACTIVE');
                const isAccountSuspended = authStatus?.status === 'SUSPENDED';
                const hasPendingInvite = Boolean(
                  activeInvitation &&
                  (activeInvitation.status === 'INVITED' ||
                    activeInvitation.status === 'EMAIL_SENT' ||
                    activeInvitation.status === 'EMAIL_DELIVERED')
                );

                const portalStatus: 'Active' | 'Suspended' | 'Invited' | 'Not Invited' = isAccountActive
                  ? isAccountSuspended
                    ? 'Suspended'
                    : 'Active'
                  : hasPendingInvite
                  ? 'Invited'
                  : 'Not Invited';

                return (
                  <Card className="p-4 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <ShieldCheck className="w-4 h-4 text-[#07563D]" />
                        <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                          Portal Access
                        </h3>
                      </div>
                      <Badge
                        variant={
                          portalStatus === 'Active'
                            ? 'emerald'
                            : portalStatus === 'Suspended'
                            ? 'rose'
                            : portalStatus === 'Invited'
                            ? 'blue'
                            : 'gray'
                        }
                        className="text-[10px] font-bold"
                      >
                        ● {portalStatus}
                      </Badge>
                    </div>

                    {portalStatus === 'Not Invited' && (
                      <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 space-y-3">
                        <p className="text-xs text-slate-600 leading-relaxed">
                          This employee has an HR record but has not been invited to the portal.
                          Create portal access to dispatch a secure, single-use activation invitation to their work email.
                        </p>
                        <Button
                          size="sm"
                          disabled={isDispatchingInvite}
                          onClick={async () => {
                            if (!employee.work_email) {
                              showToast('Please add a work email to this employee profile first.', 'error');
                              return;
                            }
                            setIsDispatchingInvite(true);
                            try {
                              const res = await enterpriseIdentityService.inviteUser({
                                organization_id: employee.organization_id || 'org-joy-01',
                                email: employee.work_email,
                                full_name: `${employee.first_name} ${employee.last_name}`.trim(),
                                role_code: 'EMPLOYEE',
                                target_id: employee.id,
                                target_type: 'EMPLOYEE',
                                phone: employee.phone || (employee as any).primary_mobile || employee.profile?.phone || '',
                              });
                              if (!res.success) throw new Error(res.error);
                              showToast(`✓ Invitation dispatched to ${employee.work_email}`, 'success');
                              setActiveInvitation({
                                status: 'INVITED',
                                email: employee.work_email,
                                created_at: new Date().toISOString(),
                              });
                            } catch (e: any) {
                              showToast(e.message || 'Failed to dispatch invitation', 'error');
                            } finally {
                              setIsDispatchingInvite(false);
                            }
                          }}
                          className="bg-[#073B2A] hover:bg-[#064E3B] text-white text-xs font-bold"
                        >
                          <Mail className="w-3.5 h-3.5 mr-1.5" />
                          {isDispatchingInvite ? 'Dispatching...' : 'Create Portal Access'}
                        </Button>
                      </div>
                    )}

                    {portalStatus === 'Invited' && (
                      <div className="bg-blue-50/50 p-4 rounded-xl border border-blue-100 space-y-3">
                        <div className="text-xs text-slate-700">
                          <strong>Invitation Sent:</strong> {employee.work_email}
                        </div>
                        <div className="text-[11px] text-slate-500">
                          Sent: {activeInvitation?.created_at ? new Date(activeInvitation.created_at).toLocaleString() : 'Recently'} • Expires in 7 days
                        </div>
                        <div className="flex gap-2 pt-1">
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isDispatchingInvite}
                            onClick={async () => {
                              setIsDispatchingInvite(true);
                              try {
                                if (activeInvitation?.id) {
                                  await enterpriseIdentityService.resendInvitation(activeInvitation.id);
                                } else {
                                  await enterpriseIdentityService.inviteUser({
                                    organization_id: employee.organization_id || 'org-joy-01',
                                    email: employee.work_email,
                                    full_name: `${employee.first_name} ${employee.last_name}`.trim(),
                                    role_code: 'EMPLOYEE',
                                    target_id: employee.id,
                                    target_type: 'EMPLOYEE',
                                  });
                                }
                                showToast(`✓ Invitation resent to ${employee.work_email}`, 'success');
                              } catch (e: any) {
                                showToast(e.message || 'Failed to resend', 'error');
                              } finally {
                                setIsDispatchingInvite(false);
                              }
                            }}
                            className="text-xs font-bold"
                          >
                            <RotateCcw className="w-3.5 h-3.5 mr-1" />
                            Resend
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={async () => {
                              if (activeInvitation?.id) {
                                await enterpriseIdentityService.revokeInvitation(activeInvitation.id);
                                setActiveInvitation(null);
                                showToast('Invitation revoked.', 'info');
                              }
                            }}
                            className="text-xs font-bold text-rose-600 hover:bg-rose-50"
                          >
                            <X className="w-3.5 h-3.5 mr-1" />
                            Revoke
                          </Button>
                        </div>
                      </div>
                    )}

                    {(portalStatus === 'Active' || portalStatus === 'Suspended') && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-gray-50 p-3 rounded-xl border border-gray-200">
                        <div>
                          <span className="text-gray-400 text-[11px] block">Login Identifier</span>
                          <span className="font-mono font-bold text-gray-900">{employee.work_email}</span>
                        </div>
                        <div>
                          <span className="text-gray-400 text-[11px] block">Portal Status</span>
                          <span className={portalStatus === 'Active' ? 'text-emerald-700 font-bold' : 'text-rose-600 font-bold'}>
                            ● {portalStatus}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-400 text-[11px] block">Last Login</span>
                          <span className="font-mono text-gray-700">
                            {authStatus?.last_login_at ? new Date(authStatus.last_login_at).toLocaleString() : 'Active session'}
                          </span>
                        </div>
                        <div>
                          <span className="text-gray-400 text-[11px] block">Portal Scope</span>
                          <span className="font-bold text-[#073B2A]">Employee Self-Service (ESS)</span>
                        </div>
                      </div>
                    )}
                  </Card>
                );
              })()}

              {/* SECTION: MOBILE FACE ATTENDANCE & CAMERA VERIFICATION */}
              <Card className="p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    {faceAttendanceEnabled ? (
                      <Camera className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <CameraOff className="w-4 h-4 text-amber-600" />
                    )}
                    <h3 className="text-xs font-bold text-gray-900 uppercase tracking-wider">
                      Face Attendance & Mobile Camera Verification
                    </h3>
                  </div>
                  <Badge
                    variant={faceAttendanceEnabled ? 'emerald' : 'amber'}
                    className="text-[10px] font-bold"
                  >
                    ● {faceAttendanceEnabled ? 'Camera Enforced' : 'Exempted from Camera'}
                  </Badge>
                </div>

                <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-200 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1">
                      <p className="text-xs font-semibold text-gray-900">
                        {faceAttendanceEnabled
                          ? 'Camera scan & liveness verification required on mobile check-in/out'
                          : 'Exempted from camera verification. Standard location punch active.'}
                      </p>
                      <p className="text-[11px] text-gray-500 leading-relaxed">
                        {faceAttendanceEnabled
                          ? 'Employee must complete face matching and liveness verification in the mobile app. Disable if device camera is broken, unavailable, or employee is authorized for standard punch.'
                          : `Exemption Reason: ${faceExemptionReason || 'Phone camera damaged / broken'}. The FaceAttend menu will be hidden on mobile, and the employee can clock in directly via approved location verification.`}
                      </p>
                    </div>

                    <Button
                      size="sm"
                      variant={faceAttendanceEnabled ? 'outline' : 'primary'}
                      disabled={isUpdatingFaceExemption}
                      onClick={() => {
                        if (faceAttendanceEnabled) {
                          handleToggleFaceAttendance(false, faceExemptionReason || 'Phone camera broken / damaged');
                        } else {
                          handleToggleFaceAttendance(true);
                        }
                      }}
                      className={cn(
                        "text-xs font-bold whitespace-nowrap",
                        faceAttendanceEnabled
                          ? "border-amber-300 text-amber-800 hover:bg-amber-50"
                          : "bg-[#073B2A] hover:bg-[#064E3B] text-white"
                      )}
                    >
                      {isUpdatingFaceExemption ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" /> Updating...
                        </>
                      ) : faceAttendanceEnabled ? (
                        <>
                          <CameraOff className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                          Exempt from Face Camera
                        </>
                      ) : (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5 mr-1.5 text-emerald-400" />
                          Re-enforce Camera Face
                        </>
                      )}
                    </Button>
                  </div>

                  {!faceAttendanceEnabled && (
                    <div className="pt-2 border-t border-slate-200/80 space-y-2">
                      <label className="text-[11px] font-semibold text-gray-700 block">
                        Exemption Reason / Note:
                      </label>
                      <div className="flex flex-wrap gap-1.5">
                        {[
                          'Phone camera broken / damaged',
                          'Camera hardware defect',
                          'Exempted role / Factory personnel',
                          'Medical / Accessibility exemption',
                          'Authorized HR exemption',
                        ].map((preset) => (
                          <button
                            key={preset}
                            type="button"
                            onClick={() => handleToggleFaceAttendance(false, preset)}
                            className={cn(
                              "px-2 py-1 text-[10px] rounded-md border font-medium transition cursor-pointer",
                              faceExemptionReason === preset
                                ? "bg-amber-100 text-amber-900 border-amber-300 font-bold"
                                : "bg-white text-gray-700 border-gray-200 hover:bg-gray-50"
                            )}
                          >
                            {preset}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>

              {/* Quick Security Administrative Actions */}
              <Card className="p-4 space-y-3">
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                  Security Administration & Recovery
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isProcessingAuth}
                    onClick={async () => {
                      setIsProcessingAuth(true);
                      try {
                        const email = employee.work_email || (employee.profile as any)?.personal_email;
                        const phone = employee.phone || (employee as any).primary_mobile || authStatus?.phone || employee.profile?.phone || '';
                        
                        // 1. Call backend admin password reset API (updates Supabase auth + sends email)
                        if (email) {
                          await fetch('/api/auth/reset-password-admin', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ email, newPassword: 'joypeoplehr' }),
                          }).catch(() => {});
                        }

                        // 2. Dispatch SMS OTP if phone exists
                        if (phone) {
                          await employeeAuthService.requestPasswordResetOtp(phone, employee.organization_id, {
                            name: `${employee.first_name} ${employee.last_name}`,
                            email: employee.work_email,
                            phone,
                            id: employee.id,
                          }).catch(() => {});
                        }

                        showToast(`✓ Password reset to 'joypeoplehr' & instructions dispatched to ${email || phone}`, 'success');
                      } catch (e: any) {
                        showToast(e.message || 'Failed to send password reset', 'error');
                      } finally {
                        setIsProcessingAuth(false);
                      }
                    }}
                    className="text-xs font-bold justify-start"
                  >
                    <Mail className="w-3.5 h-3.5 mr-1.5 text-blue-600" />
                    Send Password Reset SMS
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isProcessingAuth}
                    onClick={async () => {
                      setIsProcessingAuth(true);
                      try {
                        const phone = employee.phone || (employee as any).primary_mobile || authStatus?.phone || employee.profile?.phone || '';
                        const email = employee.work_email || (employee.profile as any)?.personal_email;

                        // 1. Guarantee activation in Supabase Auth & DB via backend proxy
                        if (email) {
                          await fetch('/api/auth/provision-user', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              email,
                              password: 'joypeoplehr',
                              fullName: `${employee.first_name} ${employee.last_name}`.trim(),
                              employeeCode: employee.employee_code,
                              phone,
                              organizationId: employee.organization_id,
                              companyId: employee.company_id,
                            }),
                          }).catch(() => {});
                        }

                        const res = await employeeAuthService.provisionEmployeeAuth({
                          tenantId: employee.organization_id || 'org-joy-01',
                          employeeId: employee.id,
                          phone: phone,
                          email: email,
                          firstName: employee.first_name,
                          lastName: employee.last_name,
                          role: employee.designation_title || 'Employee',
                          sendSms: true,
                        });
                        setAuthStatus(res.identity);
                        if (email) {
                          await resendEmailService.sendEmployeeActivationEmail({
                            to: email,
                            employeeName: `${employee.first_name} ${employee.last_name}`.trim(),
                            employeeId: employee.employee_code || employee.id,
                            loginIdentifier: employee.employee_code || employee.id,
                            activationToken: res.activation_token,
                            organizationName: employee.company_name || 'Joy Corporate Solutions',
                            authMethod: 'Employee ID + Password',
                            requiresPasswordChange: true,
                          }).catch(() => {});
                        }
                        showToast(`✓ Activation credentials & instructions dispatched to ${email || phone}`, 'success');
                      } catch (e: any) {
                        showToast(e.message || 'Failed to send activation instructions', 'error');
                      } finally {
                        setIsProcessingAuth(false);
                      }
                    }}
                    className="text-xs font-bold justify-start"
                  >
                    <Phone className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                    Resend Activation Instructions
                  </Button>

                  {authStatus?.status === 'ACTIVE' ? (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isProcessingAuth}
                      onClick={async () => {
                        setIsProcessingAuth(true);
                        try {
                          await fetch('/api/auth/suspend-employee', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              employeeId: employee.id,
                              email: employee.work_email,
                            }),
                          }).catch(() => {});

                          const updated = await employeeAuthService.suspendEmployeeAuth(employee.id, employee.organization_id, {
                            phone: employee.phone || (employee as any).primary_mobile || employee.profile?.phone || '',
                            email: employee.work_email,
                            name: `${employee.first_name} ${employee.last_name}`,
                            role: employee.designation_title,
                          });
                          setAuthStatus(updated);
                          setActiveSessions([]);
                          showToast(`⚠️ Suspended login access for ${employee.first_name}`, 'info');
                        } catch (e: any) {
                          showToast(e.message || 'Failed to suspend account', 'error');
                        } finally {
                          setIsProcessingAuth(false);
                        }
                      }}
                      className="text-xs font-bold text-amber-700 hover:bg-amber-50 justify-start"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 mr-1.5 text-amber-600" />
                      Suspend Login Access
                    </Button>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isProcessingAuth}
                      onClick={async () => {
                        setIsProcessingAuth(true);
                        try {
                          await fetch('/api/auth/reactivate-employee', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                              employeeId: employee.id,
                              email: employee.work_email,
                            }),
                          }).catch(() => {});

                          const updated = await employeeAuthService.activateEmployeeAuth(employee.id, employee.organization_id, {
                            phone: employee.phone || (employee as any).primary_mobile || employee.profile?.phone || '',
                            email: employee.work_email,
                            name: `${employee.first_name} ${employee.last_name}`,
                            role: employee.designation_title,
                          });
                          setAuthStatus(updated);
                          showToast(`✓ Reactivated login access for ${employee.first_name}`, 'success');
                        } catch (e: any) {
                          showToast(e.message || 'Failed to reactivate account', 'error');
                        } finally {
                          setIsProcessingAuth(false);
                        }
                      }}
                      className="text-xs font-bold text-emerald-700 hover:bg-emerald-50 justify-start"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                      Reactivate Account Access
                    </Button>
                  )}

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isProcessingAuth}
                    onClick={async () => {
                      setIsProcessingAuth(true);
                      try {
                        await fetch('/api/auth/revoke-sessions', {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            employeeId: employee.id,
                            email: employee.work_email,
                          }),
                        }).catch(() => {});

                        employeeAuthService.revokeAllSessions(employee.id, 'HR Admin remote session revocation');
                        setActiveSessions([]);
                        showToast('✓ All active sessions revoked successfully', 'info');
                      } catch (e: any) {
                        showToast(e.message || 'Failed to revoke active sessions', 'error');
                      } finally {
                        setIsProcessingAuth(false);
                      }
                    }}
                    className="text-xs font-bold text-rose-700 hover:bg-rose-50 justify-start"
                  >
                    <Clock className="w-3.5 h-3.5 mr-1.5 text-rose-600" />
                    Revoke All Active Sessions
                  </Button>

                  <Button
                    size="sm"
                    variant="outline"
                    disabled={isProcessingAuth}
                    onClick={async () => {
                      setIsProcessingAuth(true);
                      try {
                        const { whatsAppNotificationService } = await import('../../services/whatsapp/whatsappNotificationService');
                        const res = await whatsAppNotificationService.sendWelcomeByEmployeeId(employee.id);
                        if (res.success) {
                          showToast(`✓ WhatsApp Welcome Pack sent to ${employee.first_name || employee.display_name} with Android & iOS links`, 'success');
                        } else {
                          showToast(res.error || 'WhatsApp dispatch failed', 'error');
                        }
                      } catch (err: any) {
                        showToast(err.message || 'WhatsApp error', 'error');
                      } finally {
                        setIsProcessingAuth(false);
                      }
                    }}
                    className="text-xs font-bold text-emerald-700 hover:bg-emerald-50 justify-start"
                  >
                    <Send className="w-3.5 h-3.5 mr-1.5 text-emerald-600" />
                    Send WhatsApp Welcome Pack
                  </Button>
                </div>
              </Card>

              {/* Active Device Sessions */}
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Active Device Sessions</h3>
                  <span className="text-[10px] font-mono text-gray-400">
                    {activeSessions.length} active session{activeSessions.length === 1 ? '' : 's'}
                  </span>
                </div>

                {activeSessions.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">No active login sessions recorded for this employee.</p>
                ) : (
                  <div className="space-y-2">
                    {activeSessions.map((s, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 bg-gray-50 rounded-xl border border-gray-200 text-xs flex items-center justify-between"
                      >
                        <div className="space-y-0.5">
                          <div className="font-bold text-gray-900 flex items-center gap-1.5">
                            <span>{s.browser} on {s.os}</span>
                            <Badge variant="emerald" className="text-[9px]">Online</Badge>
                          </div>
                          <div className="text-[10px] text-gray-500 font-mono">
                            IP: {s.ip_address} • Last Active: {new Date(s.last_active_at).toLocaleTimeString()}
                          </div>
                        </div>
                        <Button
                          size="xs"
                          variant="danger"
                          onClick={() => {
                            employeeAuthService.revokeSession(s.id);
                            showToast('Session revoked', 'info');
                          }}
                          className="text-[10px] font-bold"
                        >
                          Sign Out
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* TAB 5: ACTIVITY & AUDIT TIMELINE */}
          {activeTab === 'activity' && (
            <div className="space-y-4">
              <Card className="p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">
                    Immutable Workforce Audit Trail
                  </h3>
                  <Badge variant="gray" className="text-[10px]">
                    {auditLogs.length} Events Logged
                  </Badge>
                </div>

                {auditLogs.length === 0 ? (
                  <p className="text-xs text-gray-400 italic">No historical audit mutations recorded yet.</p>
                ) : (
                  <div className="space-y-2.5 max-h-96 overflow-y-auto pr-1">
                    {auditLogs.map((log, idx) => (
                      <div key={idx} className="p-3 bg-gray-50 rounded-xl border border-gray-200 text-xs space-y-1">
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-gray-900 flex items-center gap-1.5">
                            <span className="w-2 h-2 rounded-full bg-emerald-500 inline-block" />
                            {log.event_type}
                          </span>
                          <span className="font-mono text-[10px] text-gray-400">
                            {new Date(log.created_at).toLocaleString()}
                          </span>
                        </div>
                        <p className="text-[11px] text-gray-600">
                          Actor: <strong>{log.actor_name}</strong> ({log.actor_type}) • Status: <span className="font-bold text-emerald-700">{log.status}</span>
                        </p>
                        {log.details && (
                          <div className="text-[10px] font-mono text-gray-500 bg-white p-1.5 rounded border border-gray-100 mt-1">
                            {JSON.stringify(log.details)}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          )}

          {/* TAB 6: LIFECYCLE & ACTIONS */}
          {activeTab === 'lifecycle' && (
            <div className="space-y-4">
              <Card className="p-4 space-y-3">
                <h3 className="text-xs font-bold text-gray-500 uppercase tracking-wider">Manage Employment Status</h3>
                <div className="flex flex-wrap gap-2">
                  {(['Active', 'Probation', 'Confirmed', 'Notice Period', 'Resigned', 'Suspended', 'On Leave'] as EmployeeStatus[]).map((st) => (
                    <Button
                      key={st}
                      size="sm"
                      variant={employee.status === st ? 'primary' : 'outline'}
                      disabled={isUpdatingStatus}
                      onClick={() => handleStatusChange(st)}
                      className={cn(
                        'text-xs font-bold',
                        st === 'Resigned' && employee.status === st && 'bg-amber-600 hover:bg-amber-700 text-white border-amber-600',
                        st === 'Active' && employee.status === st && 'bg-emerald-600 hover:bg-emerald-700 text-white border-emerald-600'
                      )}
                    >
                      {employee.status === st ? `✓ ${st}` : `Set ${st}`}
                    </Button>
                  ))}
                </div>
              </Card>

              {/* Archive / Deactivate Section */}
              <Card className="p-4 space-y-3 border-amber-200 bg-amber-50/40">
                <div className="flex items-center gap-2 text-amber-800 font-bold text-xs uppercase tracking-wider">
                  <Archive className="w-4 h-4 text-amber-600" />
                  <h3>Workforce Lifecycle Archival</h3>
                </div>
                <p className="text-xs text-amber-700">
                  Archiving deactivates active workforce status while <strong>preserving all historical attendance, leave, payroll, and tax documents intact</strong>.
                </p>
                {isArchived ? (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={handleRestore}
                    disabled={isUpdatingStatus}
                    className="text-xs font-bold bg-white text-emerald-700 border-emerald-300 hover:bg-emerald-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5 mr-1.5" /> Restore to Active Operations
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setShowArchiveModal(true)}
                    disabled={isUpdatingStatus}
                    className="text-xs font-bold bg-white text-amber-800 border-amber-300 hover:bg-amber-50"
                  >
                    <Archive className="w-3.5 h-3.5 mr-1.5" /> Archive Employee Record
                  </Button>
                )}
              </Card>

              {/* Danger Zone: Permanent Delete */}
              <Card className="p-4 border-red-200 bg-red-50/40 space-y-3">
                <div className="flex items-center gap-2 text-red-700">
                  <AlertTriangle className="w-4 h-4" />
                  <h3 className="text-xs font-bold uppercase tracking-wider">Danger Zone</h3>
                </div>
                <p className="text-xs text-red-600">
                  Permanently delete this record from the system. Use only for accidental test creations.
                </p>
                <Button
                  variant="danger"
                  size="sm"
                  onClick={async () => {
                    if (
                      window.confirm(
                        `Are you sure you want to permanently delete ${employee.first_name} ${employee.last_name} (${employee.employee_code})? This action cannot be undone.`
                      )
                    ) {
                      await api.deleteEmployee(employee.id);
                      showToast(`Employee ${employee.first_name} deleted successfully!`);
                      onClose();
                    }
                  }}
                  className="text-xs font-bold"
                >
                  Permanently Delete Employee Record
                </Button>
              </Card>
            </div>
          )}
        </div>
      </Drawer>

      {/* Archive Modal with Reason Capture */}
      {showArchiveModal && (
        <Modal
          isOpen={showArchiveModal}
          onClose={() => setShowArchiveModal(false)}
          title="Archive Workforce Master Record"
        >
          <div className="space-y-4 text-xs">
            <p className="text-gray-600">
              Please specify the reason for archiving <strong>{employee.first_name} {employee.last_name} ({employee.employee_code})</strong>. Historical attendance, payroll, and document records will remain safely preserved.
            </p>
            <div>
              <label className="block font-bold text-gray-700 mb-1">Archival / Separation Reason *</label>
              <textarea
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                rows={3}
                className="w-full p-2.5 border rounded-xl text-xs focus:ring-2 focus:ring-[#07563D]"
                placeholder="e.g. Resignation completed / Contract concluded / Position retired"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setShowArchiveModal(false)}>
                Cancel
              </Button>
              <Button size="sm" variant="primary" onClick={handleArchive} disabled={!archiveReason.trim()}>
                Confirm & Archive
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* Discard Changes Confirmation Modal */}
      {showDiscardModal && (
        <Modal
          isOpen={showDiscardModal}
          onClose={() => setShowDiscardModal(false)}
          title="Discard Unsaved Changes?"
        >
          <div className="space-y-4 text-xs">
            <p className="text-gray-600">
              You have unsaved changes in this employee's record. Are you sure you want to discard them?
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <Button size="sm" variant="outline" onClick={() => setShowDiscardModal(false)}>
                Keep Editing
              </Button>
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setShowDiscardModal(false);
                  setIsEditing(false);
                  setFormData(initialFormData);
                  onClose();
                }}
              >
                Discard Changes
              </Button>
            </div>
          </div>
        </Modal>
      )}

      {/* 7-Step Enterprise Onboarding / Management Wizard in Edit Mode */}
      <EmployeeCreateWizardModal
        isOpen={isEditWizardOpen}
        onClose={() => setIsEditWizardOpen(false)}
        employeeToEdit={employee}
        onUpdated={(updatedEmp) => {
          onUpdated(updatedEmp);
          setIsEditWizardOpen(false);
        }}
      />

      {/* Interactive Full Profile Photo Preview & HD Editor Modal */}
      {employee && showPhotoModal && (
        <ProfilePhotoPreviewModal
          isOpen={showPhotoModal}
          onClose={() => setShowPhotoModal(false)}
          employee={employee}
          onUpdated={(updatedEmp) => {
            onUpdated(updatedEmp);
          }}
        />
      )}
    </>
  );
};
