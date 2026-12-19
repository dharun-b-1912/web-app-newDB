import React, { useState, useRef, useEffect } from 'react';
import { createPortal } from 'react-dom';
import { Table, TableHeader, TableBody, TableRow, TableHead, TableCell } from '../../components/ui/Table';
import { Badge } from '../../components/ui/Badge';
import { StatusBadge } from '../../components/ui/StatusBadge';
import { Avatar } from '../../components/ui/Avatar';
import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { Modal } from '../../components/ui/Modal';
import { useToast } from '../../components/ui/Toast';
import { Employee } from '../../types';
import { api } from '../../services/api';
import { cn } from '../../lib/utils';
import {
  LayoutGrid,
  List,
  MapPin,
  Eye,
  Building2,
  Users,
  UserCheck,
  Pencil,
  Trash2,
  AlertTriangle,
  MoreHorizontal,
  ChevronUp,
  ChevronDown,
  ChevronsUpDown,
  Clock,
  LogOut,
  Shield,
  ShieldCheck,
  UserX,
  CheckCircle2,
  FileText,
  Archive,
  RotateCcw,
} from 'lucide-react';

export type SortField = 'name' | 'code' | 'department' | 'designation' | 'status' | 'none';
export type SortDir = 'asc' | 'desc';

export interface EmployeeListProps {
  employees: Employee[];
  onSelectEmployee: (emp: Employee) => void;
  onEditEmployee?: (emp: Employee) => void;
  onDeleteEmployee?: (emp: Employee) => void;
  onArchiveEmployee?: (emp: Employee, reason?: string) => Promise<void> | void;
  onToggleStatus?: (emp: Employee, newStatus: string) => void;
  onViewAttendance?: (emp: Employee) => void;
  onViewDocuments?: (emp: Employee) => void;
  onManageAccess?: (emp: Employee) => void;
  onStartOffboarding?: (emp: Employee) => void;
  sortField?: SortField;
  sortDir?: SortDir;
  onSort?: (field: SortField) => void;
}

const checkIsVendor = (emp: Employee): boolean => {
  if (emp.organization_id === 'c5ab6b03-adde-47cc-a033-064f4c39b21e') return true;
  if (emp.company_id === 'c0bbfb28-1500-4ebb-aba8-453b3681f342') return true;
  if (String(emp.employee_code || '').trim().toUpperCase().startsWith('EEV')) return true;
  const source = emp.employment_source || emp.employment?.employment_source;
  if (source === 'VENDOR' || source === 'MANPOWER_PROVIDER' || source === 'CONTRACT') return true;
  const type = String(emp.employment_type || emp.employment?.employment_type || '').toUpperCase();
  if (type === 'CONTRACT') return true;
  if (source === 'DIRECT') return false;
  if (emp.vendor_id || emp.employment?.vendor_id) return true;
  if (emp.vendor_name && emp.vendor_name.trim() !== '') return true;
  if (emp.employment?.vendor_name && emp.employment.vendor_name.trim() !== '') return true;
  if (emp.company_name && emp.company_name.toLowerCase().includes('vendor')) return true;
  return false;
};

// ─── Row Action Dropdown ──────────────────────────────────────────────────────
interface ActionMenuProps {
  emp: Employee;
  onView: () => void;
  onEdit: () => void;
  onToggleStatus: () => void;
  onMarkResigned?: () => void;
  onArchive: () => void;
  onViewAttendance?: () => void;
  onViewDocuments?: () => void;
  onManageAccess?: () => void;
  onStartOffboarding?: () => void;
  isActive: boolean;
  isToggling: boolean;
}

const RowActionMenu: React.FC<ActionMenuProps> = ({
  emp,
  onView,
  onEdit,
  onToggleStatus,
  onMarkResigned,
  onArchive,
  onViewAttendance,
  onViewDocuments,
  onManageAccess,
  onStartOffboarding,
  isActive,
  isToggling,
}) => {
  const [open, setOpen] = useState(false);
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);

  const calculatePosition = () => {
    if (!btnRef.current) return;
    const rect = btnRef.current.getBoundingClientRect();
    const menuWidth = 224; // w-56
    const estimatedHeight = 340;

    const spaceBelow = window.innerHeight - rect.bottom;
    const openUpwards = spaceBelow < estimatedHeight && rect.top > estimatedHeight;

    let top = openUpwards ? rect.top - estimatedHeight - 4 : rect.bottom + 4;
    if (top < 8) top = 8;
    if (top + estimatedHeight > window.innerHeight - 8) {
      top = Math.max(8, window.innerHeight - estimatedHeight - 8);
    }

    let left = rect.right - menuWidth;
    if (left < 8) left = 8;
    if (left + menuWidth > window.innerWidth - 8) {
      left = window.innerWidth - menuWidth - 8;
    }

    setCoords({ top, left });
  };

  useEffect(() => {
    if (!open) return;
    calculatePosition();

    const handleScrollOrResize = () => setOpen(false);
    const handleClickOutside = (e: MouseEvent) => {
      if (btnRef.current && btnRef.current.contains(e.target as Node)) return;
      if (menuRef.current && menuRef.current.contains(e.target as Node)) return;
      setOpen(false);
    };

    document.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('scroll', handleScrollOrResize, true);
    window.addEventListener('resize', handleScrollOrResize);

    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('scroll', handleScrollOrResize, true);
      window.removeEventListener('resize', handleScrollOrResize);
    };
  }, [open]);

  const item = (icon: React.ReactNode, label: string, onClick: () => void, cls = '') => (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        setOpen(false);
        onClick();
      }}
      className={cn(
        'w-full flex items-center gap-2.5 px-3 py-2 text-left text-xs font-semibold rounded-lg transition-colors hover:bg-gray-50 cursor-pointer',
        cls
      )}
    >
      {icon}
      {label}
    </button>
  );

  return (
    <div className="relative inline-block" onClick={(e) => e.stopPropagation()}>
      <button
        ref={btnRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((p) => !p);
        }}
        className={cn(
          'h-7 w-7 rounded-lg border border-gray-200 flex items-center justify-center text-gray-500 hover:text-gray-900 hover:bg-gray-100 hover:border-gray-300 transition-all cursor-pointer',
          open && 'bg-gray-100 border-gray-300 text-gray-900'
        )}
        title="More administrative actions"
      >
        <MoreHorizontal className="w-3.5 h-3.5" />
      </button>

      {open && coords && createPortal(
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: `${coords.top}px`,
            left: `${coords.left}px`,
            zIndex: 99999,
          }}
          className="w-56 max-h-[85vh] overflow-y-auto bg-white border border-gray-200 rounded-xl shadow-2xl py-1 animate-in fade-in zoom-in-95 duration-100 text-left"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="px-3 py-1.5 border-b border-gray-100 mb-0.5 bg-gray-50/70">
            <p className="text-[10px] font-black text-gray-500 uppercase tracking-wider truncate">
              {emp.first_name} {emp.last_name} ({emp.employee_code || 'No Code'})
            </p>
          </div>

          {item(<Eye className="w-3.5 h-3.5 text-emerald-600" />, 'View Profile & 360°', onView, 'text-gray-700')}
          {item(<Pencil className="w-3.5 h-3.5 text-blue-600" />, 'Edit Master Record', onEdit, 'text-gray-700')}

          <div className="my-1 border-t border-gray-100" />

          {item(
            <Clock className="w-3.5 h-3.5 text-purple-600" />,
            'View Attendance & Logs',
            () => {
              if (onViewAttendance) {
                onViewAttendance();
              } else {
                const code = emp.employee_code || '';
                window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'attendance-employees', query: code, employeeId: emp.id } }));
              }
            },
            'text-gray-700'
          )}
          {item(
            <FileText className="w-3.5 h-3.5 text-indigo-600" />,
            'Employment Documents',
            () => {
              if (onViewDocuments) {
                onViewDocuments();
              } else {
                window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'documents', employeeId: emp.id, search: emp.employee_code || emp.first_name } }));
              }
            },
            'text-gray-700'
          )}
          {item(
            <Shield className="w-3.5 h-3.5 text-slate-600" />,
            'Manage Access & IAM',
            () => {
              if (onManageAccess) {
                onManageAccess();
              } else {
                window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'admin-roles', employeeId: emp.id } }));
              }
            },
            'text-gray-700'
          )}

          <div className="my-1 border-t border-gray-100" />

          {(() => {
            const rawStat = String(emp.status || (emp as any).employment_status || 'Active').toUpperCase();
            const isResigned = rawStat === 'RESIGNED' || rawStat === 'EXITED';
            const isNotice = rawStat === 'NOTICE_PERIOD';
            const isSuspended = rawStat === 'SUSPENDED' || rawStat === 'INACTIVE' || rawStat === 'DISABLED';

            if (isResigned) {
              return (
                <>
                  {item(
                    <UserCheck className="w-3.5 h-3.5 text-emerald-600" />,
                    isToggling ? 'Re-activating…' : 'Re-activate / Onboard to Roster',
                    onToggleStatus,
                    'text-emerald-700 font-bold bg-emerald-50/60 hover:bg-emerald-100/60'
                  )}
                  {item(
                    <LogOut className="w-3.5 h-3.5 text-amber-600" />,
                    'View Offboarding & Settlement',
                    () => {
                      if (onStartOffboarding) {
                        onStartOffboarding();
                      } else {
                        window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'offboarding', employeeId: emp.id, code: emp.employee_code } }));
                      }
                    },
                    'text-amber-800'
                  )}
                </>
              );
            }

            if (isNotice) {
              return (
                <>
                  {item(
                    <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />,
                    isToggling ? 'Retaining…' : 'Cancel Resignation & Retain',
                    onToggleStatus,
                    'text-emerald-700 font-bold'
                  )}
                  {item(
                    <LogOut className="w-3.5 h-3.5 text-amber-600" />,
                    'Manage Notice & Clearances',
                    () => {
                      if (onStartOffboarding) {
                        onStartOffboarding();
                      } else {
                        window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'offboarding', employeeId: emp.id, code: emp.employee_code } }));
                      }
                    },
                    'text-amber-800'
                  )}
                </>
              );
            }

            if (isSuspended) {
              return (
                <>
                  {item(
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />,
                    isToggling ? 'Activating…' : 'Activate to Roster',
                    onToggleStatus,
                    'text-emerald-700 font-bold'
                  )}
                  {item(
                    <LogOut className="w-3.5 h-3.5 text-rose-500" />,
                    'Start Offboarding & Exit',
                    () => {
                      if (onStartOffboarding) {
                        onStartOffboarding();
                      } else {
                        window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'offboarding', employeeId: emp.id, code: emp.employee_code } }));
                      }
                    },
                    'text-rose-700'
                  )}
                </>
              );
            }

            return (
              <>
                {item(
                  <UserX className="w-3.5 h-3.5 text-amber-600" />,
                  isToggling ? 'Deactivating…' : 'Deactivate / Disable Employee',
                  onToggleStatus,
                  'text-amber-700 font-medium'
                )}
                {onMarkResigned && item(
                  <UserX className="w-3.5 h-3.5 text-rose-600" />,
                  isToggling ? 'Updating…' : 'Mark Resigned & Disable Access',
                  onMarkResigned,
                  'text-rose-700 font-semibold'
                )}
                {item(
                  <LogOut className="w-3.5 h-3.5 text-rose-500" />,
                  'Start Offboarding & Exit',
                  () => {
                    if (onStartOffboarding) {
                      onStartOffboarding();
                    } else {
                      window.dispatchEvent(new CustomEvent('navigate', { detail: { nav: 'offboarding', employeeId: emp.id, code: emp.employee_code } }));
                    }
                  },
                  'text-rose-700'
                )}
              </>
            );
          })()}

          <div className="my-1 border-t border-gray-100" />

          {item(
            <Archive className="w-3.5 h-3.5 text-slate-600" />,
            'Archive Record (Safe)',
            onArchive,
            'text-slate-700 hover:bg-slate-50'
          )}
        </div>,
        document.body
      )}
    </div>
  );
};

// ─── Sortable Column Header ────────────────────────────────────────────────────
interface SortableHeadProps {
  label: string;
  field: SortField;
  active: SortField;
  dir: SortDir;
  onSort?: (f: SortField) => void;
  className?: string;
}
const SortableHead: React.FC<SortableHeadProps> = ({ label, field, active, dir, onSort, className }) => {
  const isActive = active === field;
  return (
    <TableHead
      className={cn(
        'font-bold cursor-pointer select-none group whitespace-nowrap text-xs uppercase tracking-wider',
        onSort && 'hover:bg-gray-100/70 transition-colors',
        className
      )}
      onClick={() => onSort?.(field)}
    >
      <div className="flex items-center gap-1.5">
        <span>{label}</span>
        {onSort && (
          <span className="text-gray-400 group-hover:text-gray-600 transition-colors">
            {isActive ? (
              dir === 'asc' ? <ChevronUp className="w-3.5 h-3.5 text-[#07563D]" /> : <ChevronDown className="w-3.5 h-3.5 text-[#07563D]" />
            ) : (
              <ChevronsUpDown className="w-3.5 h-3.5 opacity-40" />
            )}
          </span>
        )}
      </div>
    </TableHead>
  );
};

// ─── Main Component ────────────────────────────────────────────────────────────
export const EmployeeList: React.FC<EmployeeListProps> = ({
  employees,
  onSelectEmployee,
  onEditEmployee,
  onDeleteEmployee,
  onArchiveEmployee,
  onToggleStatus,
  onViewAttendance,
  onViewDocuments,
  onManageAccess,
  onStartOffboarding,
  sortField = 'none',
  sortDir = 'asc',
  onSort,
}) => {
  const { showToast } = useToast();
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [confirmArchiveEmp, setConfirmArchiveEmp] = useState<Employee | null>(null);
  const [archiveReason, setArchiveReason] = useState('Standard separation & exit completed');
  const [isArchiving, setIsArchiving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);

  const handleToggleStatus = async (emp: Employee, overrideStatus?: string) => {
    if (togglingId) return;
    const currentStatus = String(emp.status || (emp as any).employment_status || 'Active').toUpperCase();
    const isCurrentlyActive = currentStatus === 'ACTIVE' || currentStatus === 'PROBATION' || currentStatus === 'CONFIRMED';
    const newStatus = overrideStatus || (isCurrentlyActive ? 'Inactive' : 'Active');

    setTogglingId(emp.id);
    try {
      if (onToggleStatus) {
        await onToggleStatus(emp, newStatus);
      } else {
        await api.updateEmployeeStatus(emp.id, newStatus);
        showToast(`✓ ${emp.first_name} ${emp.last_name} marked as ${newStatus}`, 'success');
      }
    } catch {
      showToast('Failed to update employee status', 'error');
    } finally {
      setTogglingId(null);
    }
  };

  const handleArchiveConfirmed = async () => {
    if (!confirmArchiveEmp) return;
    setIsArchiving(true);
    try {
      if (onArchiveEmployee) {
        await onArchiveEmployee(confirmArchiveEmp, archiveReason);
      } else if (onDeleteEmployee) {
        onDeleteEmployee(confirmArchiveEmp);
      } else {
        await api.updateEmployeeStatus(confirmArchiveEmp.id, 'Archived');
        showToast(`✓ ${confirmArchiveEmp.first_name} ${confirmArchiveEmp.last_name} archived. Historical records preserved.`, 'success');
      }
      setConfirmArchiveEmp(null);
    } catch (err: any) {
      showToast('Failed to archive employee record', 'error');
    } finally {
      setIsArchiving(false);
    }
  };

  if (employees.length === 0) {
    return (
      <div className="text-center py-16 bg-white rounded-2xl border border-gray-100 space-y-3">
        <div className="w-14 h-14 rounded-2xl bg-gray-50 border border-gray-200 text-gray-300 flex items-center justify-center mx-auto">
          <Users className="w-7 h-7" />
        </div>
        <h3 className="text-sm font-bold text-gray-900">No Employees Match Filter Criteria</h3>
        <p className="text-xs text-gray-400 max-w-sm mx-auto">
          Try adjusting your search query, department filter, or employment source / status filters.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Mode Switcher Bar */}
      <div className="flex items-center justify-between">
        <span className="text-xs text-gray-500">
          Showing <strong className="text-gray-900">{employees.length}</strong> workforce records
        </span>

        <div className="flex items-center gap-1 bg-gray-100 p-1 rounded-xl">
          <button
            onClick={() => setViewMode('table')}
            className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
              viewMode === 'table' ? 'bg-white text-[#07563D] shadow-sm' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            <List className="w-3.5 h-3.5" /> Table
          </button>
          <button
            onClick={() => setViewMode('grid')}
            className={`p-1.5 rounded-lg text-xs font-semibold flex items-center gap-1 transition-colors cursor-pointer ${
              viewMode === 'grid' ? 'bg-white text-[#07563D] shadow-sm' : 'text-gray-500 hover:text-gray-900'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" /> Grid
          </button>
        </div>
      </div>

      {viewMode === 'table' ? (
        <Table>
          <TableHeader>
            <TableRow className="bg-gray-50/95 border-b border-gray-200 sticky top-0 z-10">
              <SortableHead label="Employee" field="name" active={sortField} dir={sortDir} onSort={onSort} className="py-2.5 px-3 min-w-[160px]" />
              <SortableHead label="Code" field="code" active={sortField} dir={sortDir} onSort={onSort} className="py-2.5 px-2.5 w-[85px] whitespace-nowrap" />
              <TableHead className="font-bold whitespace-nowrap py-2.5 px-2.5 w-[95px] text-xs uppercase tracking-wider">Source</TableHead>
              <SortableHead label="Role & Dept" field="department" active={sortField} dir={sortDir} onSort={onSort} className="py-2.5 px-3 min-w-[140px]" />
              <TableHead className="font-bold whitespace-nowrap py-2.5 px-2.5 min-w-[110px] text-xs uppercase tracking-wider">Branch</TableHead>
              <TableHead className="font-bold whitespace-nowrap py-2.5 px-2.5 min-w-[110px] text-xs uppercase tracking-wider">Manager</TableHead>
              <SortableHead label="Status" field="status" active={sortField} dir={sortDir} onSort={onSort} className="py-2.5 px-2.5 w-[85px] whitespace-nowrap" />
              <TableHead className="text-right font-bold whitespace-nowrap py-2.5 px-3 w-[50px] text-xs uppercase tracking-wider">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {employees.map((emp) => {
              const isVendor = checkIsVendor(emp);
              const managerName = emp.employment?.reporting_manager_name || emp.reporting_manager_name || (emp as any).manager_name || 'Not assigned';
              const rawLocation = (emp.employment?.work_location || emp.work_location || emp.location || '').trim();
              const rawBranch = (emp.branch_name || (emp.employment as any)?.branch_name || '').trim();
              const hasBranch = Boolean(rawBranch);
              const showLocation = Boolean(rawLocation && rawLocation.toLowerCase() !== rawBranch.toLowerCase());
              const status = emp.status || (emp as any).employment_status || 'Active';
              const rawStat = String(status).toUpperCase();
              const isActive = rawStat === 'ACTIVE' || rawStat === 'PROBATION' || rawStat === 'CONFIRMED';

              return (
                <TableRow
                  key={emp.id}
                  className="hover:bg-emerald-50/25 transition-colors cursor-pointer"
                  onClick={() => onSelectEmployee(emp)}
                >
                  <TableCell className="py-2.5 px-3 min-w-[160px]">
                    <div className="flex items-center gap-2.5">
                      <Avatar name={`${emp.first_name} ${emp.last_name}`} src={emp.avatar_url} size="sm" />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-gray-900 leading-tight truncate text-xs sm:text-sm">
                          {emp.first_name} {emp.last_name}
                        </div>
                        <div className="text-[11px] text-gray-400 truncate max-w-[150px]">{emp.work_email}</div>
                      </div>
                    </div>
                  </TableCell>

                  <TableCell className="py-2.5 px-2.5 w-[85px] whitespace-nowrap">
                    <span className="inline-flex items-center font-mono text-[11px] font-bold text-gray-700 bg-gray-100/90 border border-gray-200/80 px-2 py-0.5 rounded whitespace-nowrap tracking-wide select-all shadow-2xs">
                      {emp.employee_code}
                    </span>
                  </TableCell>

                  <TableCell className="py-2.5 px-2.5 w-[95px] whitespace-nowrap">
                    {isVendor ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200 whitespace-nowrap">
                        <Users className="w-2.5 h-2.5" /> VENDOR
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200 whitespace-nowrap">
                        <UserCheck className="w-2.5 h-2.5" /> DIRECT
                      </span>
                    )}
                  </TableCell>

                  <TableCell className="py-2.5 px-3 min-w-[140px]">
                    <div className="text-xs font-bold text-gray-900 leading-snug truncate" title={emp.designation_title || ''}>
                      {emp.designation_title || '—'}
                    </div>
                    <div className="text-[11px] text-gray-500 leading-snug truncate" title={emp.department_name || ''}>
                      {emp.department_name || '—'}
                    </div>
                  </TableCell>

                  <TableCell className="py-2.5 px-2.5 min-w-[110px]">
                    {hasBranch || showLocation ? (
                      <div className="space-y-0.5">
                        {hasBranch && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80 max-w-[130px] truncate" title={rawBranch}>
                            <Building2 className="w-2.5 h-2.5 text-[#07563D] shrink-0" />
                            <span className="truncate">{rawBranch}</span>
                          </span>
                        )}
                        {showLocation && (
                          <div
                            className={cn(
                              'text-[10px] text-gray-500 flex items-center gap-1 font-medium truncate max-w-[130px]',
                              !hasBranch && 'text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded border border-emerald-200/80 text-[11px] font-bold inline-flex'
                            )}
                            title={rawLocation}
                          >
                            <MapPin className={cn('shrink-0', hasBranch ? 'w-2 h-2 text-gray-400' : 'w-2.5 h-2.5 text-[#07563D]')} />
                            <span className="truncate">{rawLocation}</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span className="text-xs text-gray-400 font-normal">—</span>
                    )}
                  </TableCell>

                  <TableCell className="py-2.5 px-2.5 min-w-[110px] whitespace-nowrap text-xs text-gray-700 font-medium truncate max-w-[130px]" title={managerName}>
                    {managerName}
                  </TableCell>

                  <TableCell className="py-2.5 px-2.5 w-[85px] whitespace-nowrap">
                    <StatusBadge status={status} />
                  </TableCell>

                  <TableCell className="py-2.5 px-3 w-[50px] text-right whitespace-nowrap">
                    <RowActionMenu
                      emp={emp}
                      isActive={isActive}
                      isToggling={togglingId === emp.id}
                      onView={() => onSelectEmployee(emp)}
                      onEdit={() => onEditEmployee ? onEditEmployee(emp) : onSelectEmployee(emp)}
                      onToggleStatus={() => handleToggleStatus(emp)}
                      onMarkResigned={() => handleToggleStatus(emp, 'Resigned')}
                      onArchive={() => setConfirmArchiveEmp(emp)}
                      onViewAttendance={onViewAttendance ? () => onViewAttendance(emp) : undefined}
                      onViewDocuments={onViewDocuments ? () => onViewDocuments(emp) : undefined}
                      onManageAccess={onManageAccess ? () => onManageAccess(emp) : undefined}
                      onStartOffboarding={onStartOffboarding ? () => onStartOffboarding(emp) : undefined}
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      ) : (
        /* Grid Cards View */
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {employees.map((emp) => {
            const isVendor = checkIsVendor(emp);
            const status = emp.status || (emp as any).employment_status || 'Active';
            const rawStat = String(status).toUpperCase();
            const isActive = rawStat === 'ACTIVE' || rawStat === 'PROBATION' || rawStat === 'CONFIRMED';
            const rawLocation = (emp.employment?.work_location || emp.work_location || emp.location || '').trim();
            const rawBranch = (emp.branch_name || (emp.employment as any)?.branch_name || '').trim();
            const hasBranch = Boolean(rawBranch);
            const showLocation = Boolean(rawLocation && rawLocation.toLowerCase() !== rawBranch.toLowerCase());

            return (
              <Card
                key={emp.id}
                className="p-5 hover:border-emerald-300 hover:shadow-sm transition-all space-y-3 group"
              >
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-[10px] font-bold text-gray-500 bg-gray-100 px-2 py-0.5 rounded">
                      {emp.employee_code}
                    </span>
                    {hasBranch ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/80">
                        <Building2 className="w-2.5 h-2.5 text-[#07563D] shrink-0" />
                        <span className="truncate max-w-[120px]">{rawBranch}</span>
                      </span>
                    ) : showLocation ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded border border-emerald-200/80">
                        <MapPin className="w-2.5 h-2.5 text-[#07563D] shrink-0" />
                        <span className="truncate max-w-[120px]">{rawLocation}</span>
                      </span>
                    ) : null}
                  </div>

                  {isVendor ? (
                    <span className="text-[10px] font-black text-amber-800 bg-amber-50 px-2 py-0.5 rounded-full border border-amber-200">
                      VENDOR
                    </span>
                  ) : (
                    <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                      DIRECT
                    </span>
                  )}
                </div>

                <div
                  className="flex items-center gap-3 cursor-pointer"
                  onClick={() => onSelectEmployee(emp)}
                >
                  <Avatar name={`${emp.first_name} ${emp.last_name}`} src={emp.avatar_url} size="md" />
                  <div className="min-w-0 flex-1">
                    <h4 className="text-sm font-black text-gray-900 group-hover:text-[#07563D] transition-colors truncate">
                      {emp.first_name} {emp.last_name}
                    </h4>
                    <p className="text-xs text-gray-500 font-medium truncate">{emp.designation_title}</p>
                    <p className="text-[11px] text-gray-400 truncate">{emp.department_name}</p>
                    {showLocation && hasBranch && (
                      <div className="text-[10px] text-gray-400 flex items-center gap-1 truncate pt-0.5" title={rawLocation}>
                        <MapPin className="w-2.5 h-2.5 text-gray-400 shrink-0" />
                        <span className="truncate">{rawLocation}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-2 border-t border-gray-100 flex items-center justify-between text-xs">
                  <StatusBadge status={status} />
                  <RowActionMenu
                    emp={emp}
                    isActive={isActive}
                    isToggling={togglingId === emp.id}
                    onView={() => onSelectEmployee(emp)}
                    onEdit={() => onEditEmployee ? onEditEmployee(emp) : onSelectEmployee(emp)}
                    onToggleStatus={() => handleToggleStatus(emp)}
                    onArchive={() => setConfirmArchiveEmp(emp)}
                    onViewAttendance={onViewAttendance ? () => onViewAttendance(emp) : undefined}
                    onViewDocuments={onViewDocuments ? () => onViewDocuments(emp) : undefined}
                    onManageAccess={onManageAccess ? () => onManageAccess(emp) : undefined}
                    onStartOffboarding={onStartOffboarding ? () => onStartOffboarding(emp) : undefined}
                  />
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Archive / Deactivate Confirmation Modal */}
      {confirmArchiveEmp && (
        <Modal
          isOpen={Boolean(confirmArchiveEmp)}
          onClose={() => setConfirmArchiveEmp(null)}
          title="Archive Employee Record (Enterprise Safe)"
        >
          <div className="space-y-4 p-2">
            <div className="flex items-start gap-3 p-3 bg-amber-50 border border-amber-200 rounded-xl text-amber-900 text-xs">
              <ShieldCheck className="w-5 h-5 shrink-0 text-amber-700 mt-0.5" />
              <div className="space-y-1">
                <p className="font-bold">Historical Record Protection & Safe Separation</p>
                <p className="text-amber-800 leading-relaxed">
                  Archiving <strong className="text-gray-900">{confirmArchiveEmp.first_name} {confirmArchiveEmp.last_name}</strong> ({confirmArchiveEmp.employee_code}) preserves all historical attendance logs, biometric clockings, digital payslips, and statutory tax calculations for compliance.
                </p>
                <p className="text-amber-800 text-[11px]">
                  • Portal access sessions will be terminated.<br />
                  • Employee will be excluded from daily biometric rosters.<br />
                  • Historical payroll records remain permanently accessible for audits.
                </p>
              </div>
            </div>

            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                Reason for Archival / Separation
              </label>
              <select
                value={archiveReason}
                onChange={(e) => setArchiveReason(e.target.value)}
                className="w-full bg-gray-50 border border-gray-200 text-xs rounded-xl p-2.5 font-medium text-gray-800 focus:outline-none focus:ring-2 focus:ring-[#07563D]"
              >
                <option value="Standard separation & exit completed">Standard separation & exit completed</option>
                <option value="Resignation Accepted">Resignation Accepted</option>
                <option value="Contract Expired / Vendor Rolled Off">Contract Expired / Vendor Rolled Off</option>
                <option value="Administrative Separation">Administrative Separation</option>
              </select>
            </div>

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-gray-100">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setConfirmArchiveEmp(null)}
                disabled={isArchiving}
              >
                Cancel — Keep Active
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={handleArchiveConfirmed}
                disabled={isArchiving}
                className="bg-amber-600 hover:bg-amber-700 text-white font-bold"
              >
                {isArchiving ? 'Archiving…' : 'Confirm & Archive Record'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
