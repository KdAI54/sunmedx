import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  Award,
  BarChart3,
  Bell,
  Building2,
  CalendarClock,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Code2,
  Cpu,
  CreditCard,
  Eye,
  FileText,
  Gauge,
  Inbox,
  Layers,
  LayoutDashboard,
  LogOut,
  Menu,
  Moon,
  Palette,
  PhoneCall,
  Plus,
  Search,
  Shield,
  ShieldCheck,
  Sun,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { CallLogListResponse, CmmsModuleKey, NotificationItem, UserRole } from '../types/cmms';
import { MobileDelayedInstallPrompt, OfflineIndicator, PWAInstallButton } from './PWAInstallBanner';
import { SunMedXLogo } from './SunMedXLogo';

interface NavGroup {
  label: string;
  items: Array<{
    path: string;
    label: string;
    icon: React.ComponentType<{ className?: string }>;
    roles: UserRole[];
    moduleKey?: CmmsModuleKey;
  }>;
}

interface SearchResults {
  assets: Array<{
    id: string;
    name: string;
    make: string;
    model: string;
    serialNumber: string;
    status: string;
    departmentName?: string;
  }>;
  workOrders: Array<{
    id: string;
    status: string;
    priority: string;
    type: string;
    faultDescription: string;
    assetName: string;
  }>;
  vendors: Array<{
    id: string;
    name: string;
    contactName: string;
    performanceScore: number;
  }>;
  callLogs?: Array<{
    id: string;
    callerName: string;
    callerDepartment: string;
    priority: string;
    status: string;
    assetName: string;
  }>;
}

const ALL_ROLES: UserRole[] = [
  'BME_HEAD',
  'BME_TECHNICIAN',
  'HOSPITAL_ADMIN',
  'VENDOR',
  'CALIBRATION_LAB',
  'SUPER_ADMIN',
];

const HOSPITAL_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Monitor & Analytics',
    items: [
      {
        path: '/dashboard',
        label: 'Console Home',
        icon: BarChart3,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
      },
      {
        path: '/dashboard/fleet',
        label: 'Ageing Fleet',
        icon: Activity,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
      },
      {
        path: '/dashboard/technicians',
        label: 'Technicians',
        icon: Users,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
      },
      {
        path: '/reports',
        label: 'Scheduled Reports',
        icon: FileText,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
      },
    ],
  },
  {
    label: 'Clinical Operations',
    items: [
      {
        path: '/assets',
        label: 'Equipment Register',
        icon: Cpu,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'CALIBRATION_LAB', 'SUPER_ADMIN'],
        moduleKey: 'ASSETS',
      },
      {
        path: '/call-log',
        label: 'Call Log',
        icon: PhoneCall,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
      },
      {
        path: '/work-orders',
        label: 'Work Orders',
        icon: Wrench,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
        moduleKey: 'WORK_ORDERS',
      },
      {
        path: '/pm',
        label: 'Preventive Maint.',
        icon: CalendarClock,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'],
        moduleKey: 'PM',
      },
      {
        path: '/calibration',
        label: 'Calibration Lab',
        icon: Gauge,
        roles: ['BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'],
        moduleKey: 'CALIBRATION',
      },
    ],
  },
  {
    label: 'Vendors & Governance',
    items: [
      {
        path: '/contracts',
        label: 'AMC/CMC Contracts',
        icon: ClipboardList,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
        moduleKey: 'CONTRACTS',
      },
      {
        path: '/vendor-portal',
        label: 'Vendor Portal',
        icon: Building2,
        roles: ['VENDOR', 'BME_HEAD', 'SUPER_ADMIN'],
        moduleKey: 'CONTRACTS',
      },
      {
        path: '/compliance',
        label: 'Compliance',
        icon: ShieldCheck,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
        moduleKey: 'COMPLIANCE',
      },
      {
        path: '/compliance/binder',
        label: 'Audit Binder',
        icon: Award,
        roles: ['BME_HEAD', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'],
        moduleKey: 'COMPLIANCE',
      },
    ],
  },
  {
    label: 'Admin & Developer',
    items: [
      {
        path: '/users',
        label: 'User Access',
        icon: Users,
        roles: ['SUPER_ADMIN', 'BME_HEAD'],
      },
      {
        path: '/api-docs',
        label: 'API Explorer',
        icon: Code2,
        roles: ALL_ROLES,
        moduleKey: 'API_DOCS',
      },
    ],
  },
];

const SUPER_ADMIN_NAV_GROUPS: NavGroup[] = [
  {
    label: 'Platform Control',
    items: [
      {
        path: '/super-admin',
        label: 'SaaS Overview',
        icon: LayoutDashboard,
        roles: ['SUPER_ADMIN'],
      },
      {
        path: '/super-admin/leads',
        label: 'Purchase Leads',
        icon: Inbox,
        roles: ['SUPER_ADMIN'],
      },
      {
        path: '/super-admin/clients',
        label: 'Clients & White-Label',
        icon: Palette,
        roles: ['SUPER_ADMIN'],
      },
    ],
  },
  {
    label: 'Access & Billing',
    items: [
      {
        path: '/super-admin/rbac',
        label: 'Tenant RBAC',
        icon: Shield,
        roles: ['SUPER_ADMIN'],
      },
      {
        path: '/super-admin/plans',
        label: 'Subscription Plans',
        icon: Layers,
        roles: ['SUPER_ADMIN'],
      },
      {
        path: '/super-admin/gateways',
        label: 'Payment Gateways',
        icon: CreditCard,
        roles: ['SUPER_ADMIN'],
      },
    ],
  },
  {
    label: 'Platform System',
    items: [
      {
        path: '/users',
        label: 'Platform Users',
        icon: Users,
        roles: ['SUPER_ADMIN'],
      },
      {
        path: '/api-docs',
        label: 'API Explorer',
        icon: Code2,
        roles: ['SUPER_ADMIN'],
      },
    ],
  },
];

function formatBreadcrumb(route: string): string[] {
  const clean = route.split('?')[0].split('#')[0];
  if (clean === '/' || clean === '/dashboard') return ['Console', 'Command Overview'];
  const parts = clean.split('/').filter(Boolean);
  return ['Console', ...parts.map((p) => p.replace(/-/g, ' ').replace(/\b\w/g, (m) => m.toUpperCase()))];
}

function formatRoleLabel(role: UserRole): string {
  switch (role) {
    case 'BME_HEAD':
      return 'BME Head';
    case 'BME_TECHNICIAN':
      return 'BME Technician';
    case 'HOSPITAL_ADMIN':
      return 'Hospital Admin';
    case 'VENDOR':
      return 'AMC/CMC Vendor';
    case 'CALIBRATION_LAB':
      return 'Calibration Lab';
    case 'SUPER_ADMIN':
      return 'Super Admin';
  }
}

export const AppLayout: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const {
    user,
    route,
    darkMode,
    queuedCount,
    activeBranding,
    previewClient,
    exitTenantPreview,
    navigate,
    toggleDarkMode,
    logout,
    apiFetch,
  } = useAuth();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unackCallsCount, setUnackCallsCount] = useState(0);

  // Global Command Search Palette
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResults>({
    assets: [],
    workOrders: [],
    vendors: [],
    callLogs: [],
  });
  const [searching, setSearching] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const loadNotifications = async () => {
    if (!user) return;
    try {
      const list = await apiFetch<NotificationItem[]>('/notifications');
      setNotifications(list);
    } catch {
      // ignore background poll failures
    }
  };

  const loadCallLogBadge = async () => {
    if (!user || ['VENDOR', 'CALIBRATION_LAB'].includes(user.role)) {
      setUnackCallsCount(0);
      return;
    }
    try {
      const res = await apiFetch<CallLogListResponse>('/call-logs');
      setUnackCallsCount(res.summary?.unacknowledgedCount ?? 0);
    } catch {
      // ignore background poll failures
    }
  };

  useEffect(() => {
    if (!user?.id) {
      setNotifications([]);
      setUnackCallsCount(0);
      return;
    }
    void loadNotifications();
    void loadCallLogBadge();
    const onCallLogsUpdated = () => {
      void loadCallLogBadge();
      void loadNotifications();
    };
    window.addEventListener('sunmedx:call-logs-updated', onCallLogsUpdated);
    const timer = window.setInterval(() => {
      void loadNotifications();
      void loadCallLogBadge();
    }, 60_000);
    return () => {
      window.removeEventListener('sunmedx:call-logs-updated', onCallLogsUpdated);
      window.clearInterval(timer);
    };
  }, [user?.id, previewClient?.id]);

  // Keyboard shortcut Cmd/Ctrl + K for console search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      } else if (e.key === 'Escape') {
        setSearchOpen(false);
        setNotifOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (searchOpen) {
      setTimeout(() => searchInputRef.current?.focus(), 40);
    }
  }, [searchOpen]);

  useEffect(() => {
    if (!searchOpen) return;
    const trimmed = searchQuery.trim();
    if (!trimmed) {
      setSearchResults({ assets: [], workOrders: [], vendors: [], callLogs: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await apiFetch<SearchResults>(`/search?q=${encodeURIComponent(trimmed)}`);
        setSearchResults(res);
      } catch {
        // ignore search error
      } finally {
        setSearching(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [searchQuery, searchOpen, apiFetch]);

  const unreadCount = notifications.filter((n) => !n.read).length;

  const markRead = async (id: string) => {
    setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
    await apiFetch(`/notifications/${id}/read`, { method: 'POST' }).catch(() => {});
  };

  const markAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
    await apiFetch('/notifications/read-all', { method: 'POST' }).catch(() => {});
  };

  const breadcrumbs = formatBreadcrumb(route);
  const isSuperAdminConsole = user?.role === 'SUPER_ADMIN' && !previewClient;
  const showDemoBanner =
    !isSuperAdminConsole &&
    Boolean(previewClient || user?.isDemo || activeBranding?.clientId === 'client-flagship');
  const navGroups = isSuperAdminConsole ? SUPER_ADMIN_NAV_GROUPS : HOSPITAL_NAV_GROUPS;
  const sidebarBg = !isSuperAdminConsole && activeBranding?.primaryColor ? activeBranding.primaryColor : '#1A1759';
  const activeAccentBg = !isSuperAdminConsole && activeBranding?.accentColor ? activeBranding.accentColor : '#D9232E';
  const canCreateWo =
    !isSuperAdminConsole &&
    user &&
    ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
      {/* Mobile Sidebar Backdrop */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 lg:hidden"
          onClick={() => setMobileOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Navigation Rail (Global Platform Indigo or Client White-Label Primary Color) */}
      <aside
        style={{ backgroundColor: sidebarBg }}
        className={`no-print fixed inset-y-0 left-0 z-50 flex flex-col border-r border-white/10 text-indigo-100 transition-transform duration-200 ${
          collapsed ? 'w-[72px]' : 'w-[256px]'
        } ${mobileOpen ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'}`}
      >
        {/* Sidebar Brand */}
        <div className="flex h-16 items-center justify-between border-b border-white/10 px-4">
          <button
            type="button"
            onClick={() =>
              navigate(
                isSuperAdminConsole
                  ? '/super-admin'
                  : user?.role === 'VENDOR'
                  ? '/vendor-portal'
                  : '/dashboard'
              )
            }
            className="flex items-center text-left min-w-0"
          >
            <SunMedXLogo
              compact={collapsed}
              brandName={isSuperAdminConsole ? undefined : activeBranding?.brandName}
              logoUrl={isSuperAdminConsole ? undefined : activeBranding?.logoUrl}
              accentColor={activeAccentBg}
              subtitle={
                collapsed
                  ? undefined
                  : isSuperAdminConsole
                  ? 'SaaS Control Plane'
                  : activeBranding?.brandSubtitle || 'Biomedical Console'
              }
            />
          </button>

          <button
            type="button"
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            onClick={() => setCollapsed((c) => !c)}
            className="hidden rounded-md p-1.5 text-indigo-300 hover:bg-white/10 hover:text-white lg:inline-flex"
          >
            {collapsed ? <ChevronRight className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
          </button>

          <button
            type="button"
            aria-label="Close navigation menu"
            onClick={() => setMobileOpen(false)}
            className="rounded-md p-1.5 text-indigo-300 hover:bg-white/10 lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Account Context Block */}
        {!collapsed && (
          <div className="mx-3 mt-3 rounded-lg border border-white/15 bg-black/20 px-3 py-2.5">
            {isSuperAdminConsole ? (
              <>
                <p className="text-[11px] font-medium text-indigo-200/80">Platform Operator</p>
                <p className="mt-0.5 truncate text-xs font-semibold text-white">
                  SunMedX SaaS Control
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-[#FBBF24]">
                  Multi-Tenant · Razorpay + Stripe
                </p>
              </>
            ) : (
              <>
                <p className="text-[11px] font-medium text-indigo-200/80">
                  {showDemoBanner ? 'Live Demo Preview' : 'Hospital Account'}
                </p>
                <p className="mt-0.5 truncate text-xs font-semibold text-white">
                  {activeBranding?.brandName || 'SunMedX Flagship Medical Center'}
                </p>
                <p className="mt-0.5 font-mono text-[10px] text-[#FBBF24]">
                  {activeBranding?.customDomain || 'SMX-MUM-01 · Mumbai'}
                </p>
              </>
            )}
          </div>
        )}

        {/* Navigation Groups */}
        <nav aria-label="Main navigation" className="flex-1 overflow-y-auto px-3 py-4 space-y-5">
          {navGroups.map((group) => {
            const visibleItems = group.items.filter((item) => {
              if (!user || !item.roles.includes(user.role)) return false;
              if (!isSuperAdminConsole && item.moduleKey && activeBranding?.enabledModules?.length) {
                return activeBranding.enabledModules.includes(item.moduleKey);
              }
              return true;
            });
            if (visibleItems.length === 0) return null;

            return (
              <div key={group.label}>
                {!collapsed && (
                  <p className="px-2.5 pb-1.5 text-[11px] font-semibold tracking-wide text-indigo-200/75">
                    {group.label}
                  </p>
                )}
                <ul className="space-y-0.5">
                  {visibleItems.map((item) => {
                    const Icon = item.icon;
                    const cleanPath = route.split('?')[0];
                    const active =
                      cleanPath === item.path ||
                      (item.path !== '/dashboard' &&
                        item.path !== '/compliance' &&
                        item.path !== '/super-admin' &&
                        cleanPath.startsWith(item.path + '/'));
                    return (
                      <li key={item.path}>
                        <button
                          type="button"
                          onClick={() => {
                            navigate(item.path);
                            setMobileOpen(false);
                          }}
                          title={collapsed ? item.label : undefined}
                          style={active ? { backgroundColor: activeAccentBg } : undefined}
                          className={`relative flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-[13px] font-medium transition-colors whitespace-nowrap ${
                            active
                              ? 'text-white shadow-sm'
                              : 'text-indigo-100/85 hover:bg-white/10 hover:text-white'
                          }`}
                        >
                          <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-white' : 'text-indigo-200'}`} />
                          {!collapsed && <span className="truncate">{item.label}</span>}
                          {item.path === '/call-log' && unackCallsCount > 0 && !collapsed && (
                            <span
                              data-testid="sidebar-call-log-badge"
                              className={`ml-auto inline-flex min-w-[20px] items-center justify-center rounded-full px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${
                                active ? 'bg-white text-[#D9232E]' : 'bg-[#D9232E] text-white'
                              }`}
                            >
                              {unackCallsCount}
                            </span>
                          )}
                          {item.path === '/call-log' && unackCallsCount > 0 && collapsed && (
                            <span
                              aria-label={`${unackCallsCount} unacknowledged calls`}
                              className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#D9232E]"
                            />
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            );
          })}
        </nav>

        {/* User Footer */}
        {user && (
          <div className="border-t border-[#2D2880] bg-[#14124A] p-3">
            <div className="flex items-center justify-between gap-2">
              {!collapsed && (
                <div className="min-w-0">
                  <p className="truncate text-xs font-semibold text-white">{user.name}</p>
                  <p className="truncate text-[11px] text-indigo-200/80">
                    {formatRoleLabel(user.role)}
                  </p>
                </div>
              )}
              <button
                type="button"
                onClick={() => logout('/login')}
                aria-label="Sign out"
                title="Sign out"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-indigo-300 hover:bg-[#272275] hover:text-rose-300"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}
      </aside>

      {/* Main Content Area */}
      <div className={`transition-all duration-200 print:pl-0 ${collapsed ? 'lg:pl-[72px]' : 'lg:pl-[256px]'}`}>
        {showDemoBanner && (
          <div className="no-print flex flex-wrap items-center justify-between gap-2 bg-[#1A1759] px-4 py-2 text-xs text-white sm:px-6">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              <span className="inline-flex items-center gap-1.5 font-semibold whitespace-nowrap">
                <Eye className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
                <span>Live Demo Preview</span>
              </span>
              <span aria-hidden="true" className="text-indigo-300/60">·</span>
              <span className="text-indigo-100">
                Sample data shown for demonstration only — not real clinical records and no patient information is involved.
              </span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {previewClient && user?.role === 'SUPER_ADMIN' && (
                <button
                  type="button"
                  onClick={() => {
                    exitTenantPreview();
                    navigate('/super-admin/clients');
                  }}
                  className="rounded border border-white/25 bg-white/10 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-white/20 whitespace-nowrap"
                >
                  SaaS Console
                </button>
              )}
              <button
                type="button"
                onClick={() => logout('/')}
                className="rounded border border-white/25 bg-[#D9232E] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#B91C1C] whitespace-nowrap"
              >
                Exit Demo Preview
              </button>
            </div>
          </div>
        )}
        {/* Top Utility Header */}
        <header className="no-print sticky top-0 z-30 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm sm:px-6 dark:border-[#24284A] dark:bg-[#141836]/95">
          {/* Left: Mobile menu button + Breadcrumbs */}
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileOpen(true)}
              className="rounded-md p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-[#1E234B]"
            >
              <Menu className="h-5 w-5" />
            </button>
            <nav aria-label="Breadcrumb" className="flex items-center gap-1.5 text-sm truncate">
              {breadcrumbs.map((crumb, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span className="text-slate-300 dark:text-slate-600">/</span>}
                  <span
                    className={
                      idx === breadcrumbs.length - 1
                        ? 'font-semibold text-[#211D70] truncate dark:text-white'
                        : 'text-slate-500 hidden sm:inline dark:text-slate-400'
                    }
                  >
                    {crumb}
                  </span>
                </React.Fragment>
              ))}
            </nav>
          </div>

          {/* Right: Global Jump Search + Utilities + Primary Action */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="hidden md:inline-flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-500 transition-colors hover:border-slate-300 hover:bg-white dark:border-slate-700 dark:bg-slate-800/80 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Search className="h-3.5 w-3.5 text-slate-400" />
              <span className="whitespace-nowrap">Jump to asset or work order...</span>
              <kbd className="rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-400">
                ⌘K
              </kbd>
            </button>

            <button
              type="button"
              aria-label="Search console"
              onClick={() => setSearchOpen(true)}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 md:hidden dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Search className="h-4 w-4" />
            </button>

            <PWAInstallButton />

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                aria-label={`Notifications (${unreadCount} unread)`}
                onClick={() => setNotifOpen((o) => !o)}
                className="relative inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[#D9232E] px-1 font-mono text-[10px] font-bold text-white tabular-nums">
                    {unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-lg border border-slate-200 bg-white shadow-xl z-50 dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-[#24284A]">
                    <span className="text-xs font-semibold text-[#211D70] dark:text-slate-100">
                      Clinical Alerts & Escalations
                    </span>
                    <button
                      type="button"
                      onClick={markAllRead}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#211D70] hover:underline dark:text-amber-400"
                    >
                      <CheckCheck className="h-3.5 w-3.5" />
                      Mark all read
                    </button>
                  </div>
                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-[#24284A]">
                    {notifications.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">No active alerts.</p>
                    ) : (
                      notifications.map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            markRead(n.id);
                            setNotifOpen(false);
                            if (n.entityType === 'work_order') navigate(`/work-orders/${n.entityId}`);
                            else if (n.entityType === 'call_log') navigate(`/call-log/${n.entityId}`);
                            else if (n.entityType === 'pm') navigate(`/pm/${n.entityId}`);
                            else if (n.entityType === 'calibration') navigate(`/calibration/${n.entityId}`);
                            else if (n.entityType === 'contract') navigate(`/contracts/${n.entityId}`);
                            else if (n.entityType === 'demo_request') navigate(`/super-admin/leads?selected=${n.entityId}`);
                          }}
                          className={`block w-full px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-[#1E234B]/70 ${
                            n.read ? 'opacity-65' : 'bg-indigo-50/40 dark:bg-indigo-950/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span
                              className={`font-semibold ${
                                n.severity === 'CRITICAL'
                                  ? 'text-[#D9232E] dark:text-rose-400'
                                  : n.severity === 'WARNING'
                                  ? 'text-amber-600 dark:text-amber-400'
                                  : 'text-[#211D70] dark:text-indigo-300'
                              }`}
                            >
                              {n.severity} · {n.channel}
                            </span>
                            <span className="font-mono text-slate-400">
                              {new Date(n.createdAt).toLocaleDateString()}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                            {n.title}
                          </p>
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">{n.message}</p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Dark Mode Toggle */}
            <button
              type="button"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={toggleDarkMode}
              className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-200 bg-white text-slate-600 hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-300 dark:hover:bg-[#1E234B]"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {/* Primary Header Action */}
            {canCreateWo && (
              <button
                type="button"
                onClick={() => navigate('/work-orders/new')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#D9232E] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B91C1C] whitespace-nowrap shrink-0"
              >
                <Plus className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Log Work Order</span>
                <span className="sm:hidden">New WO</span>
              </button>
            )}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="mx-auto max-w-[1400px] px-4 py-6 sm:px-6 lg:px-8">{children}</main>
      </div>

      {/* Console Command Search Modal */}
      {searchOpen && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/50 px-4 pt-20 backdrop-blur-[2px]"
          onClick={() => setSearchOpen(false)}
        >
          <div
            className="w-full max-w-xl overflow-hidden rounded-xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
              <Search className="h-4 w-4 text-slate-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search clinical assets, serial numbers, work orders, or vendors..."
                className="w-full bg-transparent text-sm text-slate-900 outline-none placeholder:text-slate-400 dark:text-slate-100"
              />
              <button
                type="button"
                onClick={() => setSearchOpen(false)}
                className="rounded border border-slate-200 px-1.5 py-0.5 font-mono text-[10px] text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-400"
              >
                ESC
              </button>
            </div>

            <div className="max-h-96 overflow-y-auto p-3 space-y-4">
              {!searchQuery.trim() ? (
                <div className="space-y-1.5 p-2">
                  <p className="text-[11px] font-semibold text-slate-400">Quick Console Shortcuts</p>
                  {[
                    { label: 'Equipment Register (All Assets)', path: '/assets' },
                    ...(!user || !['VENDOR', 'CALIBRATION_LAB'].includes(user.role)
                      ? [{ label: 'Call Log & Complaint Register', path: '/call-log' }]
                      : []),
                    { label: 'Work Order Kanban Board', path: '/work-orders' },
                    { label: 'Preventive Maintenance Schedules', path: '/pm' },
                    { label: 'Calibration & Metrology Lab', path: '/calibration' },
                    { label: 'AMC/CMC Vendor Contracts', path: '/contracts' },
                    { label: 'Accreditation Audit Binder', path: '/compliance/binder' },
                    { label: 'OpenAPI 3.0 Explorer', path: '/api-docs' },
                  ].map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => {
                        navigate(item.path);
                        setSearchOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-xs font-medium text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800"
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[11px] text-slate-400">{item.path}</span>
                    </button>
                  ))}
                </div>
              ) : searching ? (
                <p className="py-8 text-center text-xs text-slate-500">Searching clinical registry...</p>
              ) : (
                <>
                  {searchResults.assets.length === 0 &&
                  searchResults.workOrders.length === 0 &&
                  searchResults.vendors.length === 0 &&
                  (searchResults.callLogs?.length ?? 0) === 0 ? (
                    <p className="py-8 text-center text-xs text-slate-500">
                      No matching assets, calls, work orders, or vendors found for "{searchQuery}".
                    </p>
                  ) : (
                    <>
                      {(searchResults.callLogs?.length ?? 0) > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[11px] font-semibold text-slate-400">Call Log &amp; Complaints</p>
                          <div className="space-y-1">
                            {searchResults.callLogs?.map((cl) => (
                              <button
                                key={cl.id}
                                type="button"
                                onClick={() => {
                                  navigate(`/call-log/${cl.id}`);
                                  setSearchOpen(false);
                                }}
                                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {cl.id} · {cl.assetName}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {cl.callerName} ({cl.callerDepartment})
                                  </p>
                                </div>
                                <span className="ml-3 shrink-0 font-mono text-[11px] text-[#D9232E] dark:text-amber-400">
                                  {cl.priority} · {cl.status}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                      {searchResults.assets.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[11px] font-semibold text-slate-400">Clinical Assets</p>
                          <div className="space-y-1">
                            {searchResults.assets.map((a) => (
                              <button
                                key={a.id}
                                type="button"
                                onClick={() => {
                                  navigate(`/assets/${a.id}`);
                                  setSearchOpen(false);
                                }}
                                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {a.name}
                                  </p>
                                  <p className="truncate font-mono text-[11px] text-slate-500">
                                    {a.make} {a.model} · {a.serialNumber}
                                  </p>
                                </div>
                                <span className="ml-3 shrink-0 font-mono text-[11px] text-[#211D70] dark:text-amber-400">
                                  {a.status}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.workOrders.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[11px] font-semibold text-slate-400">Work Orders</p>
                          <div className="space-y-1">
                            {searchResults.workOrders.map((wo) => (
                              <button
                                key={wo.id}
                                type="button"
                                onClick={() => {
                                  navigate(`/work-orders/${wo.id}`);
                                  setSearchOpen(false);
                                }}
                                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {wo.assetName} · {wo.type}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">
                                    {wo.faultDescription}
                                  </p>
                                </div>
                                <span className="ml-3 shrink-0 font-mono text-[11px] text-slate-500">
                                  {wo.id.toUpperCase()} · {wo.status}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}

                      {searchResults.vendors.length > 0 && (
                        <div>
                          <p className="px-2 pb-1 text-[11px] font-semibold text-slate-400">AMC/CMC Vendors</p>
                          <div className="space-y-1">
                            {searchResults.vendors.map((v) => (
                              <button
                                key={v.id}
                                type="button"
                                onClick={() => {
                                  navigate('/contracts');
                                  setSearchOpen(false);
                                }}
                                className="flex w-full items-center justify-between rounded-md px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
                              >
                                <div className="min-w-0">
                                  <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                                    {v.name}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-500">{v.contactName}</p>
                                </div>
                                <span className="ml-3 shrink-0 font-mono text-[11px] text-emerald-600">
                                  Score {v.performanceScore}
                                </span>
                              </button>
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      <OfflineIndicator queuedCount={queuedCount} />
      <MobileDelayedInstallPrompt />
    </div>
  );
};
