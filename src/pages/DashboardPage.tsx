import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertOctagon,
  ArrowRight,
  Award,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Clock,
  Code2,
  Cpu,
  Download,
  ExternalLink,
  FileText,
  Gauge,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import {
  AssetStatusIndicator,
  CriticalityTag,
  RiskScoreBadge,
  SkeletonTable,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type {
  AccreditationStandard,
  Asset,
  Calibration,
  PreventiveMaintenanceSchedule,
  ScheduledReport,
} from '../types/cmms';
import { downloadCsv } from '../utils/csvExport';

interface DepartmentStat {
  id: string;
  name: string;
  floor: string;
  headName: string;
  totalAssets: number;
  activeCount: number;
  blockedCount: number;
  maintenanceCount: number;
  avgRiskScore: number;
  totalAssetValue: number;
}

interface RecentActivityItem {
  id: string;
  workOrderId: string;
  action: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string;
  performedBy: string;
  createdAt: string;
  assetId: string;
  assetName: string;
  priority: string;
}

interface VendorStat {
  id: string;
  name: string;
  contactName: string;
  performanceScore: number;
  avgResponseTime: number;
  firstTimeFixRate: number;
  slaComplianceRate: number;
}

interface DashboardKpis {
  hospital: {
    id: string;
    name: string;
    code: string;
    city: string;
  };
  totalAssets: number;
  clinicallyBlockedCount: number;
  mtbfHours: number;
  mttrHours: number;
  pmComplianceRate: number;
  totalPmSchedules: number;
  overduePmCount: number;
  totalCalibrations: number;
  failedCalibrationsCount: number;
  openWorkOrdersCount: number;
  openCallsCount?: number;
  unacknowledgedCallsCount?: number;
  pendingCapaCount: number;
  closedWorkOrdersCount: number;
  totalWorkOrdersCount: number;
  capaStats: {
    totalCapaCount: number;
    verifiedCapaCount: number;
  };
  openByPriority: {
    CRITICAL: number;
    HIGH: number;
    MEDIUM: number;
    LOW: number;
  };
  criticalityBreakdown: {
    LIFE_SUPPORT: number;
    DIAGNOSTIC: number;
    THERAPEUTIC: number;
  };
  statusBreakdown: {
    ACTIVE: number;
    UNDER_MAINTENANCE: number;
    CLINICALLY_BLOCKED: number;
    DECOMMISSIONED: number;
  };
  departmentSummary: DepartmentStat[];
  fleetFinancials: {
    totalFleetValue: number;
    underWarrantyCount: number;
    expiringWarrantyCount: number;
    activeContractsCount: number;
    expiringContractsCount: number;
    totalContractValue: number;
  };
  topRiskDevices: Asset[];
  pmDueThisWeek: Array<PreventiveMaintenanceSchedule & { daysUntilDue: number }>;
  calibrationsExpiringSoon: Array<Calibration & { daysUntilDue: number }>;
  ageingFleet: Array<Asset & { ageYears: number; utilizationPct: number }>;
  technicians: Array<{
    name: string;
    total: number;
    closed: number;
    breached: number;
    laborHours: number;
    firstTimeFixRate: number;
    avgResponseHours: number;
  }>;
  complianceScore: number;
  complianceByStandard: Record<
    AccreditationStandard,
    { score: number; compliant: number; total: number; gaps: number }
  >;
  recentActivity: RecentActivityItem[];
  vendorSummary: VendorStat[];
}

function formatInrCompact(amount: number): string {
  if (amount >= 10000000) {
    return `₹${(amount / 10000000).toFixed(2)} Cr`;
  }
  if (amount >= 100000) {
    return `₹${(amount / 100000).toFixed(2)} L`;
  }
  return `₹${amount.toLocaleString('en-IN')}`;
}

function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const hours = Math.floor(diffMs / (1000 * 60 * 60));
  if (hours < 1) return 'Just now';
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

export const DashboardPage: React.FC<{ section: 'overview' | 'fleet' | 'technicians' | 'reports' }> = ({
  section,
}) => {
  const { apiFetch, navigate, user } = useAuth();
  const [kpis, setKpis] = useState<DashboardKpis | null>(null);
  const [reports, setReports] = useState<ScheduledReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [runningChecks, setRunningChecks] = useState(false);

  // Overview table filters
  const [deviceFilter, setDeviceFilter] = useState<'ALL' | 'LIFE_SUPPORT' | 'BLOCKED'>('ALL');
  const [deviceSearch, setDeviceSearch] = useState('');

  // Report form
  const [repName, setRepName] = useState('');
  const [repModule, setRepModule] = useState<ScheduledReport['module']>('KPI_SUMMARY');
  const [repFreq, setRepFreq] = useState<ScheduledReport['frequency']>('WEEKLY');
  const [repRecipients, setRepRecipients] = useState('bme.head@sunmedx.org');
  const [repFormat, setRepFormat] = useState<ScheduledReport['format']>('PDF');
  const [repError, setRepError] = useState<string | null>(null);

  const loadData = async (bypassCache = false) => {
    if (!kpis || bypassCache) {
      setLoading(true);
    }
    setError(null);
    try {
      const [kpiData, reportData] = await Promise.all([
        apiFetch<DashboardKpis>('/dashboard/kpis', { bypassCache }),
        section === 'reports' ? apiFetch<ScheduledReport[]>('/reports', { bypassCache }) : Promise.resolve([]),
      ]);
      setKpis(kpiData);
      if (section === 'reports') setReports(reportData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load dashboard KPIs.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, [section]);

  const handleRunEscalationChecks = async () => {
    setRunningChecks(true);
    setError(null);
    try {
      await apiFetch('/system/run-checks', { method: 'POST' });
      await loadData();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to run escalation checks.');
    } finally {
      setRunningChecks(false);
    }
  };

  const handleCreateReport = async (e: React.FormEvent) => {
    e.preventDefault();
    setRepError(null);
    if (!repName.trim() || !repRecipients.trim()) {
      setRepError('Report title and recipient email are required.');
      return;
    }
    try {
      const created = await apiFetch<ScheduledReport>('/reports', {
        method: 'POST',
        body: {
          name: repName.trim(),
          module: repModule,
          frequency: repFreq,
          recipients: repRecipients.trim(),
          format: repFormat,
        },
      });
      setReports((prev) => [created, ...prev]);
      setRepName('');
    } catch (err) {
      setRepError(err instanceof Error ? err.message : 'Unable to save scheduled report.');
    }
  };

  const filteredTopRisk = useMemo(() => {
    if (!kpis) return [];
    const q = deviceSearch.trim().toLowerCase();
    return kpis.topRiskDevices.filter((d) => {
      if (deviceFilter === 'LIFE_SUPPORT' && d.criticality !== 'LIFE_SUPPORT') return false;
      if (deviceFilter === 'BLOCKED' && d.status !== 'CLINICALLY_BLOCKED') return false;
      if (!q) return true;
      return (
        d.name.toLowerCase().includes(q) ||
        d.serialNumber.toLowerCase().includes(q) ||
        (d.departmentName ?? '').toLowerCase().includes(q)
      );
    });
  }, [kpis, deviceFilter, deviceSearch]);

  const firstName = user?.name.split(' ')[0] || 'Engineer';

  return (
    <div className="space-y-6">
      {error && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => loadData()}
            className="rounded-md bg-[#D9232E] px-3 py-1 text-xs font-semibold text-white hover:bg-[#B91C1C]"
          >
            Retry
          </button>
        </div>
      )}
      {/* BITS-Inspired Deep Royal Indigo Command Hero Banner */}
      <section className="relative overflow-hidden rounded-xl border border-[#2D2880] border-b-4 border-b-[#D9232E] bg-gradient-to-br from-[#211D70] via-[#1B185D] to-[#14124A] p-6 text-white shadow-sm sm:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
              {kpis?.hospital.name ?? 'SunMedX Flagship Medical Center'} · {kpis?.hospital.code ?? 'SMX-MUM-01'}
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-white sm:text-[30px]">
              Welcome back, {firstName}
            </h1>
            <p className="mt-1.5 text-sm leading-relaxed text-indigo-100/85">
              Monitor biomedical fleet reliability, calibration lockouts, vendor SLA scorecards, and hospital accreditation readiness in real time.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {(user?.role === 'BME_HEAD' || user?.role === 'SUPER_ADMIN') && (
              <button
                type="button"
                onClick={handleRunEscalationChecks}
                disabled={runningChecks}
                className="inline-flex items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${runningChecks ? 'animate-spin' : ''}`} />
                Run SLA & Block Audit
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/compliance/binder')}
              className="inline-flex items-center gap-1.5 rounded-md border border-white/25 bg-white/10 px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-white/20 whitespace-nowrap"
            >
              <Award className="h-3.5 w-3.5 text-[#FBBF24]" />
              Audit Binder
            </button>
            <button
              type="button"
              onClick={() => navigate('/assets/new')}
              className="inline-flex items-center gap-1.5 rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white shadow-sm transition-colors hover:bg-[#B91C1C] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Register Asset
            </button>
          </div>
        </div>

        {/* 4-Column Translucent Institutional Fleet Highlight Strip */}
        {kpis && (
          <div className="mt-6 grid grid-cols-2 gap-3 border-t border-white/15 pt-5 lg:grid-cols-4">
            <div className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-indigo-200">Managed Fleet Capital</p>
              <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                {formatInrCompact(kpis.fleetFinancials.totalFleetValue)}
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-200/80 tabular-nums">
                {kpis.totalAssets} registered assets
              </p>
            </div>

            <div className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-indigo-200">Active AMC / CMC Value</p>
              <p className="mt-1 font-mono text-xl font-bold text-white tabular-nums">
                {formatInrCompact(kpis.fleetFinancials.totalContractValue)}
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-200/80 tabular-nums">
                {kpis.fleetFinancials.activeContractsCount} active · {kpis.fleetFinancials.expiringContractsCount} expiring
              </p>
            </div>

            <div className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-indigo-200">Warranty Coverage</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#FBBF24] tabular-nums">
                {kpis.fleetFinancials.underWarrantyCount} / {kpis.totalAssets}
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-200/80 tabular-nums">
                {kpis.fleetFinancials.expiringWarrantyCount} expiring soon
              </p>
            </div>

            <div className="rounded-lg border border-white/15 bg-white/10 px-4 py-3 backdrop-blur-xs">
              <p className="text-[11px] font-medium text-indigo-200">Verified 5-Why CAPAs</p>
              <p className="mt-1 font-mono text-xl font-bold text-[#14B8A6] tabular-nums">
                {kpis.capaStats.verifiedCapaCount} / {kpis.capaStats.totalCapaCount}
              </p>
              <p className="mt-0.5 text-[11px] text-indigo-200/80 tabular-nums">
                {kpis.complianceScore}% accreditation readiness
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Console Sub-Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-[#24284A] dark:bg-[#141836]">
          {[
            { key: 'overview', path: '/dashboard', label: 'Console Overview' },
            { key: 'fleet', path: '/dashboard/fleet', label: 'Ageing Fleet' },
            { key: 'technicians', path: '/dashboard/technicians', label: 'Technician KPIs' },
            { key: 'reports', path: '/reports', label: 'Scheduled Reports' },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => navigate(tab.path)}
              className={`rounded-md px-3.5 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                section === tab.key
                  ? 'bg-[#211D70] text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1E234B]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => navigate('/api-docs')}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#211D70] hover:text-[#D9232E] dark:text-indigo-300 dark:hover:text-amber-400"
        >
          <Code2 className="h-3.5 w-3.5" />
          <span>REST API & OpenAPI Explorer</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>

      {loading || !kpis ? (
        <SkeletonTable rows={8} cols={5} />
      ) : (
        <>
          {/* Core 4-Column Engineering KPI Strip */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>Mean Time Between Failures</span>
                <Activity className="h-4 w-4 text-[#211D70] dark:text-indigo-300" />
              </div>
              <p className="mt-2 font-mono text-3xl font-bold text-[#1A1759] tabular-nums dark:text-white">
                {kpis.mtbfHours.toLocaleString()}
                <span className="ml-1.5 text-xs font-normal text-slate-400">hrs</span>
              </p>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{kpis.statusBreakdown.ACTIVE} active assets</span>
                <span className="font-mono font-semibold text-emerald-600 dark:text-emerald-400">Nominal</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>Mean Time To Repair</span>
                <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400" />
              </div>
              <p className="mt-2 font-mono text-3xl font-bold text-[#1A1759] tabular-nums dark:text-white">
                {kpis.mttrHours}
                <span className="ml-1.5 text-xs font-normal text-slate-400">hrs</span>
              </p>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{kpis.closedWorkOrdersCount} WOs closed</span>
                <span className="font-mono font-semibold text-[#211D70] dark:text-indigo-300">Target &lt; 6h</span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>PM Compliance Rate</span>
                <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              </div>
              <p className="mt-2 font-mono text-3xl font-bold text-[#1A1759] tabular-nums dark:text-white">
                {kpis.pmComplianceRate}%
              </p>
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                <span>{kpis.totalPmSchedules} active schedules</span>
                <span className="font-mono font-semibold text-[#211D70] dark:text-amber-400">
                  {kpis.complianceScore}% Audit
                </span>
              </div>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <div className="flex items-center justify-between text-xs font-semibold text-slate-500 dark:text-slate-400">
                <span>Open Work Orders</span>
                <Wrench className="h-4 w-4 text-[#D9232E]" />
              </div>
              <div className="mt-2 flex items-baseline gap-2.5">
                <p className="font-mono text-3xl font-bold text-[#1A1759] tabular-nums dark:text-white">
                  {kpis.openWorkOrdersCount}
                </p>
                {kpis.clinicallyBlockedCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#D9232E] dark:text-rose-400">
                    <AlertOctagon className="h-3.5 w-3.5" />
                    {kpis.clinicallyBlockedCount} blocked
                  </span>
                )}
              </div>
              <p className="mt-3 font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                C:{kpis.openByPriority.CRITICAL} · H:{kpis.openByPriority.HIGH} · M:{kpis.openByPriority.MEDIUM} · L:{kpis.openByPriority.LOW}
              </p>
            </div>
          </div>

          {section === 'overview' && (
            <div className="space-y-6">
              {user && ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(user.role) && (
                <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex items-center gap-3.5">
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-[#D9232E] dark:bg-rose-950/50 dark:text-rose-400">
                      <PhoneCall className="h-5 w-5" />
                    </div>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                          Open Calls &amp; Complaint Register
                        </h2>
                        <span className="rounded-full border border-rose-200 bg-rose-50 px-2 py-0.5 font-mono text-[11px] font-bold text-[#D9232E] tabular-nums dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                          {kpis.unacknowledgedCallsCount ?? 0} unacknowledged
                        </span>
                        <span className="font-mono text-xs text-slate-500 tabular-nums dark:text-slate-400">
                          · {kpis.openCallsCount ?? 0} open total
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                        Track bedside breakdown calls, SLA response timers, and NABH complaint closures.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/call-log')}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#211D70] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#181454] whitespace-nowrap"
                  >
                    Open Call Log
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Structured Governance Action Queue + Criticality Mix */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
                <div className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-[#24284A] dark:bg-[#141836]">
                  <div>
                    <div className="flex items-center justify-between gap-4 border-b border-slate-100 pb-4 dark:border-[#24284A]">
                      <div>
                        <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                          Clinical Safety & Governance Action Queue
                        </h2>
                        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                          Mandatory biomedical engineering gates across lockouts, 5-Why CAPAs, PM, and calibration
                        </p>
                      </div>
                      <span className="font-mono text-xs font-bold text-[#D9232E] tabular-nums dark:text-amber-400">
                        {kpis.complianceScore}% Ready
                      </span>
                    </div>

                    <div className="mt-2 divide-y divide-slate-100 dark:divide-[#24284A]">
                      {[
                        {
                          title: 'Clear Clinically Blocked Equipment',
                          detail:
                            kpis.clinicallyBlockedCount > 0
                              ? `${kpis.clinicallyBlockedCount} devices locked out from clinical use pending recalibration or repair`
                              : 'All life-support and diagnostic devices cleared for clinical use',
                          done: kpis.clinicallyBlockedCount === 0,
                          actionLabel: kpis.clinicallyBlockedCount > 0 ? 'Inspect Lockouts' : 'View Fleet',
                          path: '/assets',
                        },
                        {
                          title: 'Complete Pending 5-Why CAPA Sign-Offs',
                          detail:
                            kpis.pendingCapaCount > 0
                              ? `${kpis.pendingCapaCount} work orders gated in PENDING_CAPA awaiting root-cause verification`
                              : 'All high-risk work orders have verified CAPA documentation',
                          done: kpis.pendingCapaCount === 0,
                          actionLabel: 'Open Kanban',
                          path: '/work-orders',
                        },
                        {
                          title: 'Execute Due Preventive Maintenance',
                          detail:
                            kpis.pmDueThisWeek.length > 0
                              ? `${kpis.pmDueThisWeek.length} PM schedules due within 7 days (${kpis.overduePmCount} overdue)`
                              : 'All scheduled preventive maintenance cycles are on track',
                          done: kpis.pmDueThisWeek.length === 0,
                          actionLabel: 'Run Checklists',
                          path: '/pm',
                        },
                        {
                          title: 'Renew Expiring NABL Calibration Certificates',
                          detail:
                            kpis.calibrationsExpiringSoon.length > 0
                              ? `${kpis.calibrationsExpiringSoon.length} calibrations expiring within 14 days or overdue`
                              : 'All metrology certificates remain within tolerance window',
                          done: kpis.calibrationsExpiringSoon.length === 0,
                          actionLabel: 'Metrology Log',
                          path: '/calibration',
                        },
                      ].map((step) => (
                        <div
                          key={step.title}
                          className="flex items-center justify-between gap-4 py-3.5 last:pb-0"
                        >
                          <div className="flex items-start gap-3 min-w-0">
                            {step.done ? (
                              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-[#D9232E] dark:text-amber-400" />
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-[#1A1759] dark:text-slate-100">
                                {step.title}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                                {step.detail}
                              </p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(step.path)}
                            className="shrink-0 rounded-md border border-[#211D70]/25 bg-[#F7F8FC] px-3 py-1.5 text-xs font-semibold text-[#211D70] transition-colors hover:border-[#211D70] hover:bg-[#211D70] hover:text-white whitespace-nowrap dark:border-[#353096] dark:bg-[#0D1025] dark:text-indigo-200 dark:hover:bg-[#D9232E] dark:hover:border-[#D9232E]"
                          >
                            {step.actionLabel}
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Criticality & Priority Distribution */}
                <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-5 dark:border-[#24284A] dark:bg-[#141836]">
                  <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                    Fleet Criticality & SLA Backlog
                  </h2>
                  <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Distribution by clinical risk class and open work order urgency
                  </p>

                  {/* Criticality Stacked Bar */}
                  <div className="mt-5">
                    <div className="flex items-center justify-between text-xs font-semibold text-slate-700 dark:text-slate-300">
                      <span>Asset Criticality Mix</span>
                      <span className="font-mono tabular-nums">{kpis.totalAssets} Total</span>
                    </div>
                    <div className="mt-2 flex h-3 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#0D1025]">
                      <div
                        className="bg-[#D9232E]"
                        style={{
                          width: `${(kpis.criticalityBreakdown.LIFE_SUPPORT / Math.max(1, kpis.totalAssets)) * 100}%`,
                        }}
                        title={`Life Support: ${kpis.criticalityBreakdown.LIFE_SUPPORT}`}
                      />
                      <div
                        className="bg-amber-500"
                        style={{
                          width: `${(kpis.criticalityBreakdown.DIAGNOSTIC / Math.max(1, kpis.totalAssets)) * 100}%`,
                        }}
                        title={`Diagnostic: ${kpis.criticalityBreakdown.DIAGNOSTIC}`}
                      />
                      <div
                        className="bg-[#211D70]"
                        style={{
                          width: `${(kpis.criticalityBreakdown.THERAPEUTIC / Math.max(1, kpis.totalAssets)) * 100}%`,
                        }}
                        title={`Therapeutic: ${kpis.criticalityBreakdown.THERAPEUTIC}`}
                      />
                    </div>
                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-mono tabular-nums">
                        <strong className="text-[#D9232E]">{kpis.criticalityBreakdown.LIFE_SUPPORT}</strong> Life Support
                      </span>
                      <span className="font-mono tabular-nums">
                        <strong className="text-amber-600">{kpis.criticalityBreakdown.DIAGNOSTIC}</strong> Diagnostic
                      </span>
                      <span className="font-mono tabular-nums">
                        <strong className="text-[#211D70] dark:text-indigo-300">{kpis.criticalityBreakdown.THERAPEUTIC}</strong> Therapeutic
                      </span>
                    </div>
                  </div>

                  {/* Open Work Orders by Priority */}
                  <div className="mt-5 space-y-3 border-t border-slate-100 pt-4 dark:border-[#24284A]">
                    {[
                      { label: 'Critical (4h SLA)', count: kpis.openByPriority.CRITICAL, color: 'bg-[#D9232E]' },
                      { label: 'High (12h SLA)', count: kpis.openByPriority.HIGH, color: 'bg-amber-500' },
                      { label: 'Medium (24h SLA)', count: kpis.openByPriority.MEDIUM, color: 'bg-[#211D70]' },
                      { label: 'Low (72h SLA)', count: kpis.openByPriority.LOW, color: 'bg-slate-400' },
                    ].map((row) => {
                      const pct =
                        kpis.openWorkOrdersCount > 0
                          ? Math.round((row.count / kpis.openWorkOrdersCount) * 100)
                          : 0;
                      return (
                        <div key={row.label}>
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-medium text-slate-700 dark:text-slate-300">{row.label}</span>
                            <span className="font-mono font-semibold text-[#1A1759] tabular-nums dark:text-slate-100">
                              {row.count} ({pct}%)
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#0D1025]">
                            <div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* 6-Tile Clinical Module Launchpad */}
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                    Clinical Engineering Modules
                  </h2>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    Direct launchpads across biomedical operations
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3">
                  {[
                    {
                      code: 'MOD 01',
                      title: 'Equipment Register',
                      desc: 'UMDNS/ECRI inventory, QR asset tags, lifecycle telemetry & risk scoring.',
                      stat: `${kpis.totalAssets} Devices · ${kpis.statusBreakdown.ACTIVE} Active`,
                      icon: Cpu,
                      accent: 'text-[#211D70] bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-300',
                      path: '/assets',
                    },
                    {
                      code: 'MOD 02',
                      title: 'Work Order Kanban',
                      desc: 'Corrective SLA countdowns, 5-stage workflow & enforced 5-Why CAPA gates.',
                      stat: `${kpis.openWorkOrdersCount} Open · ${kpis.openByPriority.CRITICAL} Critical`,
                      icon: Wrench,
                      accent: 'text-[#D9232E] bg-rose-50 dark:bg-rose-950/50 dark:text-rose-400',
                      path: '/work-orders',
                    },
                    {
                      code: 'MOD 03',
                      title: 'Preventive Maintenance',
                      desc: 'Multi-trigger PM schedules with digital technician checklists & PDF certs.',
                      stat: `${kpis.totalPmSchedules} Schedules · ${kpis.overduePmCount} Overdue`,
                      icon: CalendarClock,
                      accent: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-950/50 dark:text-emerald-400',
                      path: '/pm',
                    },
                    {
                      code: 'MOD 04',
                      title: 'Calibration & Metrology',
                      desc: 'ISO/IEC 17025 traceability, tolerance checks & auto clinical lockout.',
                      stat: `${kpis.totalCalibrations} Logs · ${kpis.calibrationsExpiringSoon.length} Expiring`,
                      icon: Gauge,
                      accent: 'text-amber-700 bg-amber-50 dark:bg-amber-950/50 dark:text-amber-400',
                      path: '/calibration',
                    },
                    {
                      code: 'MOD 05',
                      title: 'AMC / CMC Contracts',
                      desc: 'Vendor SLA scorecards, response tracking & multi-year renewal alerts.',
                      stat: `${kpis.fleetFinancials.activeContractsCount} Active · ${formatInrCompact(kpis.fleetFinancials.totalContractValue)}`,
                      icon: ClipboardList,
                      accent: 'text-[#211D70] bg-indigo-50 dark:bg-indigo-950/60 dark:text-indigo-300',
                      path: '/contracts',
                    },
                    {
                      code: 'MOD 06',
                      title: 'Compliance & Audit Binder',
                      desc: 'NABH, JCI, TJC, NFPA 99 & CDSCO clause verification and PDF binder export.',
                      stat: `${kpis.complianceScore}% Overall Readiness`,
                      icon: ShieldCheck,
                      accent: 'text-teal-700 bg-teal-50 dark:bg-teal-950/50 dark:text-teal-400',
                      path: '/compliance',
                    },
                  ].map((mod) => {
                    const Icon = mod.icon;
                    return (
                      <button
                        key={mod.path}
                        type="button"
                        onClick={() => navigate(mod.path)}
                        className="group flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 text-left transition-colors hover:border-[#211D70] dark:border-[#24284A] dark:bg-[#141836] dark:hover:border-[#D9232E]"
                      >
                        <div>
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex items-center gap-2.5">
                              <div className={`inline-flex h-9 w-9 items-center justify-center rounded-lg ${mod.accent}`}>
                                <Icon className="h-4.5 w-4.5" />
                              </div>
                              <span className="font-mono text-[11px] font-bold text-[#D9232E] dark:text-amber-400">
                                {mod.code}
                              </span>
                            </div>
                            <ArrowRight className="h-4 w-4 text-slate-300 transition-transform group-hover:translate-x-0.5 group-hover:text-[#211D70] dark:text-slate-600 dark:group-hover:text-amber-400" />
                          </div>
                          <h3 className="mt-3.5 font-display text-sm font-bold text-[#1A1759] dark:text-white">
                            {mod.title}
                          </h3>
                          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                            {mod.desc}
                          </p>
                        </div>
                        <p className="mt-4 border-t border-slate-100 pt-3 font-mono text-[11px] font-semibold text-slate-700 tabular-nums dark:border-[#24284A] dark:text-slate-300">
                          {mod.stat}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Departmental Fleet Health Matrix (Full-Width BITS Table Header Styling) */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                  <div>
                    <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                      Departmental Fleet Health Matrix
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Live asset availability, clinical lockouts, and capital distribution by wing
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate('/assets')}
                    className="text-xs font-semibold text-[#D9232E] hover:underline whitespace-nowrap dark:text-amber-400"
                  >
                    View All Assets
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="bg-[#211D70] text-xs font-semibold text-white">
                      <tr>
                        <th className="px-4 py-3">Clinical Department</th>
                        <th className="px-4 py-3 text-right">Assets</th>
                        <th className="px-4 py-3 text-right">Active / Blocked</th>
                        <th className="px-4 py-3 text-right">Avg Risk</th>
                        <th className="px-4 py-3 text-right">Fleet Value</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                      {kpis.departmentSummary.map((dept) => (
                        <tr
                          key={dept.id}
                          className="even:bg-[#F7F8FC]/70 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40 dark:hover:bg-[#1E234B]/60"
                        >
                          <td className="px-4 py-3">
                            <p className="font-semibold text-[#1A1759] dark:text-slate-100">{dept.name}</p>
                            <p className="text-xs text-slate-500 dark:text-slate-400">
                              {dept.floor} · {dept.headName}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                            {dept.totalAssets}
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                            <span className="text-emerald-600 dark:text-emerald-400">{dept.activeCount} active</span>
                            {dept.blockedCount > 0 && (
                              <span className="ml-1.5 text-[#D9232E] dark:text-rose-400">
                                · {dept.blockedCount} blocked
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <RiskScoreBadge score={dept.avgRiskScore} />
                          </td>
                          <td className="px-4 py-3 text-right font-mono text-xs font-medium text-slate-700 tabular-nums dark:text-slate-300">
                            {formatInrCompact(dept.totalAssetValue)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* Top High-Risk Devices Table + Live Activity Stream */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white lg:col-span-8 dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex flex-col gap-3 border-b border-slate-100 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-[#24284A]">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                        Top High-Risk Clinical Devices
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Ranked by criticality weight, age ratio, failures, and calibration lockouts
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
                        <input
                          type="text"
                          value={deviceSearch}
                          onChange={(e) => setDeviceSearch(e.target.value)}
                          placeholder="Filter devices..."
                          className="w-36 rounded-md border border-slate-200 bg-[#F7F8FC] py-1.5 pl-8 pr-2.5 text-xs outline-none focus:border-[#211D70] focus:bg-white dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          downloadCsv(
                            'sunmedx-top-risk-devices.csv',
                            ['ID', 'Name', 'Department', 'Criticality', 'Status', 'Risk Score'],
                            filteredTopRisk.map((d) => [
                              d.id,
                              d.name,
                              d.departmentName || d.departmentId,
                              d.criticality,
                              d.status,
                              d.riskScore,
                            ])
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-[#2D325A] dark:text-slate-300 dark:hover:bg-[#1E234B]"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Export CSV
                      </button>
                    </div>
                  </div>

                  {/* Interactive Filter Tabs */}
                  <div className="flex items-center gap-1 border-b border-slate-100 px-5 py-2.5 dark:border-[#24284A]">
                    {[
                      { key: 'ALL', label: 'All Top Risk' },
                      { key: 'LIFE_SUPPORT', label: 'Life Support' },
                      { key: 'BLOCKED', label: 'Clinically Blocked' },
                    ].map((tab) => (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setDeviceFilter(tab.key as 'ALL' | 'LIFE_SUPPORT' | 'BLOCKED')}
                        className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors whitespace-nowrap ${
                          deviceFilter === tab.key
                            ? 'bg-[#211D70] text-white'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-[#1E234B]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-sm">
                      <thead className="bg-[#211D70] text-xs font-semibold text-white">
                        <tr>
                          <th className="px-4 py-2.5">Device</th>
                          <th className="px-4 py-2.5">Department</th>
                          <th className="px-4 py-2.5">Criticality</th>
                          <th className="px-4 py-2.5">Status</th>
                          <th className="px-4 py-2.5 text-right">Risk Score</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                        {filteredTopRisk.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="px-4 py-8 text-center text-xs text-slate-500">
                              No devices match the active filter.
                            </td>
                          </tr>
                        ) : (
                          filteredTopRisk.map((device) => (
                            <tr
                              key={device.id}
                              className="even:bg-[#F7F8FC]/70 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40 dark:hover:bg-[#1E234B]/60"
                            >
                              <td className="px-4 py-3">
                                <button
                                  type="button"
                                  onClick={() => navigate(`/assets/${device.id}`)}
                                  className="text-left font-semibold text-[#1A1759] hover:text-[#D9232E] dark:text-slate-100 dark:hover:text-amber-400"
                                >
                                  {device.name}
                                </button>
                                <div className="font-mono text-[11px] text-slate-400">
                                  {device.make} {device.model} · {device.serialNumber}
                                </div>
                              </td>
                              <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                                {device.departmentName}
                              </td>
                              <td className="px-4 py-3">
                                <CriticalityTag criticality={device.criticality} />
                              </td>
                              <td className="px-4 py-3">
                                <AssetStatusIndicator status={device.status} />
                              </td>
                              <td className="px-4 py-3 text-right">
                                <RiskScoreBadge score={device.riskScore} />
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Right Column: Recent Clinical Activity Stream + Vendor SLA Leaderboard */}
                <div className="space-y-6 lg:col-span-4">
                  {/* Recent Activity Stream */}
                  <div className="rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                    <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                      <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                        Recent Engineering Activity
                      </h2>
                      <button
                        type="button"
                        onClick={() => navigate('/work-orders')}
                        className="text-xs font-semibold text-[#D9232E] hover:underline dark:text-amber-400"
                      >
                        View All
                      </button>
                    </div>
                    <div className="divide-y divide-slate-100 dark:divide-[#24284A]">
                      {kpis.recentActivity.slice(0, 5).map((act) => (
                        <button
                          key={act.id}
                          type="button"
                          onClick={() => navigate(`/work-orders/${act.workOrderId}`)}
                          className="block w-full px-5 py-3 text-left transition-colors hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/50"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-mono font-semibold text-[#211D70] dark:text-amber-400">
                              {act.workOrderId.toUpperCase()} · {act.action}
                            </span>
                            <span className="font-mono text-slate-400 tabular-nums">
                              {formatRelativeTime(act.createdAt)}
                            </span>
                          </div>
                          <p className="mt-1 truncate text-xs font-semibold text-[#1A1759] dark:text-slate-100">
                            {act.assetName}
                          </p>
                          <p className="mt-0.5 line-clamp-2 text-xs text-slate-500 dark:text-slate-400">
                            {act.note}
                          </p>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Vendor SLA Scorecards */}
                  <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
                    <div className="flex items-center justify-between">
                      <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                        OEM & AMC Vendor Performance
                      </h2>
                      <Building2 className="h-4 w-4 text-slate-400" />
                    </div>
                    <div className="mt-4 space-y-3">
                      {kpis.vendorSummary.map((v) => (
                        <div
                          key={v.id}
                          className="rounded-lg border border-slate-100 bg-[#F7F8FC] p-3 dark:border-[#24284A] dark:bg-[#0D1025]/60"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-xs font-semibold text-[#1A1759] dark:text-slate-100">
                              {v.name}
                            </p>
                            <span className="font-mono text-xs font-bold text-emerald-600 tabular-nums dark:text-emerald-400">
                              {v.performanceScore}
                            </span>
                          </div>
                          <p className="mt-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
                            SLA {v.slaComplianceRate}% · FTF {v.firstTimeFixRate}% · Avg {v.avgResponseTime}h
                          </p>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              </div>

              {/* Operational Schedules & Accreditation Readiness Row */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                {/* PM Due This Week */}
                <section className="rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-4 w-4 text-[#211D70] dark:text-indigo-300" />
                      <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                        PM Due This Week
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/pm')}
                      className="text-xs font-semibold text-[#D9232E] hover:underline whitespace-nowrap dark:text-amber-400"
                    >
                      View ({kpis.pmDueThisWeek.length})
                    </button>
                  </div>

                  {kpis.pmDueThisWeek.length === 0 ? (
                    <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                      No preventive maintenance tasks due in the next 7 days.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-[#24284A]">
                      {kpis.pmDueThisWeek.map((pm) => {
                        const isOverdue = pm.daysUntilDue < 0;
                        return (
                          <li
                            key={pm.id}
                            className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/40"
                          >
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => navigate(`/pm/${pm.id}`)}
                                className="truncate text-left text-xs font-semibold text-[#1A1759] hover:text-[#D9232E] dark:text-slate-100"
                              >
                                {pm.assetName || pm.assetId}
                              </button>
                              <div className="mt-0.5 truncate text-[11px] text-slate-500 dark:text-slate-400">
                                {pm.departmentName} · {pm.assignedTo}
                              </div>
                            </div>
                            <span
                              className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                                isOverdue
                                  ? 'text-[#D9232E] dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isOverdue
                                ? `Overdue ${Math.abs(pm.daysUntilDue)}d`
                                : pm.daysUntilDue === 0
                                  ? 'Today'
                                  : `${pm.daysUntilDue}d`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                {/* Calibrations Expiring in 14 Days */}
                <section className="rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                    <div className="flex items-center gap-2">
                      <Gauge className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                      <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                        Calibrations Expiring (14d)
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/calibration')}
                      className="text-xs font-semibold text-[#D9232E] hover:underline whitespace-nowrap dark:text-amber-400"
                    >
                      Lab Log ({kpis.calibrationsExpiringSoon.length})
                    </button>
                  </div>

                  {kpis.calibrationsExpiringSoon.length === 0 ? (
                    <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400">
                      All active calibration certificates remain valid beyond 14 days.
                    </p>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-[#24284A]">
                      {kpis.calibrationsExpiringSoon.map((cal) => {
                        const isExpired = cal.daysUntilDue < 0;
                        return (
                          <li
                            key={cal.id}
                            className="flex items-center justify-between gap-3 px-5 py-3.5 hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/40"
                          >
                            <div className="min-w-0">
                              <button
                                type="button"
                                onClick={() => navigate(`/calibration/${cal.id}`)}
                                className="truncate text-left text-xs font-semibold text-[#1A1759] hover:text-[#D9232E] dark:text-slate-100"
                              >
                                {cal.assetName || cal.assetId}
                              </button>
                              <div className="mt-0.5 truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {cal.assetSerial} · {cal.postReading} {cal.unit} ({cal.result})
                              </div>
                            </div>
                            <span
                              className={`shrink-0 font-mono text-[11px] font-semibold tabular-nums ${
                                isExpired || cal.isClinicallyBlocked
                                  ? 'text-[#D9232E] dark:text-rose-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }`}
                            >
                              {isExpired
                                ? `Expired ${Math.abs(cal.daysUntilDue)}d`
                                : cal.daysUntilDue === 0
                                  ? 'Today'
                                  : `${cal.daysUntilDue}d`}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                {/* Accreditation Readiness by Standard */}
                <section className="rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                  <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                    <div className="flex items-center gap-2">
                      <ShieldCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                      <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                        Accreditation Readiness
                      </h2>
                    </div>
                    <button
                      type="button"
                      onClick={() => navigate('/compliance')}
                      className="text-xs font-semibold text-[#D9232E] hover:underline whitespace-nowrap dark:text-amber-400"
                    >
                      Details
                    </button>
                  </div>
                  <div className="p-5 space-y-3.5">
                    {(['NABH', 'JCI', 'TJC', 'NFPA99', 'CDSCO'] as AccreditationStandard[]).map((std) => {
                      const entry = kpis.complianceByStandard?.[std];
                      if (!entry) return null;
                      return (
                        <button
                          key={std}
                          type="button"
                          onClick={() => navigate(`/compliance/${std}`)}
                          className="block w-full text-left group"
                        >
                          <div className="flex items-center justify-between text-xs">
                            <span className="font-semibold text-[#1A1759] group-hover:text-[#D9232E] dark:text-slate-200 dark:group-hover:text-amber-400">
                              {std}
                            </span>
                            <span className="font-mono text-slate-600 tabular-nums dark:text-slate-400">
                              {entry.compliant}/{entry.total} clauses · {entry.score}%
                            </span>
                          </div>
                          <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-[#0D1025]">
                            <div
                              className={`h-full rounded-full ${
                                entry.score >= 85
                                  ? 'bg-emerald-600'
                                  : entry.score >= 60
                                  ? 'bg-amber-500'
                                  : 'bg-[#D9232E]'
                              }`}
                              style={{ width: `${entry.score}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Bottom Engineering & Backend Resources Strip */}
              <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-3 dark:border-[#24284A] dark:bg-[#141836]">
                <button
                  type="button"
                  onClick={() => navigate('/api-docs')}
                  className="flex items-start justify-between gap-3 rounded-lg p-3 text-left transition-colors hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/60"
                >
                  <div>
                    <p className="text-xs font-bold text-[#211D70] dark:text-white">REST API & OpenAPI Docs</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Integrate HL7/HIS telemetry with SunMedX v1 endpoints.
                    </p>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-[#D9232E] dark:text-amber-400" />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/compliance/binder')}
                  className="flex items-start justify-between gap-3 rounded-lg p-3 text-left transition-colors hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/60"
                >
                  <div>
                    <p className="text-xs font-bold text-[#211D70] dark:text-white">Generate Audit Binder PDF</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Compile signed work orders and NABL certs for hospital survey.
                    </p>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-[#D9232E] dark:text-amber-400" />
                </button>

                <button
                  type="button"
                  onClick={() => navigate('/reports')}
                  className="flex items-start justify-between gap-3 rounded-lg p-3 text-left transition-colors hover:bg-[#F7F8FC] dark:hover:bg-[#1E234B]/60"
                >
                  <div>
                    <p className="text-xs font-bold text-[#211D70] dark:text-white">Automated KPI Digests</p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Schedule weekly PDF or CSV fleet summaries for leadership.
                    </p>
                  </div>
                  <ExternalLink className="h-4 w-4 shrink-0 text-[#D9232E] dark:text-amber-400" />
                </button>
              </div>
            </div>
          )}

          {section === 'fleet' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
              <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                <div>
                  <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                    Ageing Fleet & Capital Replacement Watchlist
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Devices at or above 75% of expected clinical lifespan
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadCsv(
                      'sunmedx-ageing-fleet.csv',
                      ['ID', 'Name', 'Age (yrs)', 'Expected Lifespan', 'Utilization %', 'Risk Score'],
                      kpis.ageingFleet.map((a) => [
                        a.id,
                        a.name,
                        a.ageYears,
                        a.expectedLifespanYears,
                        a.utilizationPct,
                        a.riskScore,
                      ])
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-300"
                >
                  <Download className="h-3.5 w-3.5" />
                  Export CSV
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#211D70] text-xs font-semibold text-white">
                    <tr>
                      <th className="px-4 py-2.5">Asset</th>
                      <th className="px-4 py-2.5">Purchased</th>
                      <th className="px-4 py-2.5 text-right">Age / Lifespan</th>
                      <th className="px-4 py-2.5 text-right">Lifespan Used</th>
                      <th className="px-4 py-2.5 text-right">Risk Score</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                    {kpis.ageingFleet.map((asset) => (
                      <tr
                        key={asset.id}
                        className="even:bg-[#F7F8FC]/70 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40 dark:hover:bg-[#1E234B]/60"
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => navigate(`/assets/${asset.id}`)}
                            className="font-semibold text-[#1A1759] hover:text-[#D9232E] dark:text-slate-100"
                          >
                            {asset.name}
                          </button>
                          <div className="text-xs text-slate-400">{asset.departmentName}</div>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                          {asset.purchaseDate}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums text-slate-700 dark:text-slate-300">
                          {asset.ageYears}y / {asset.expectedLifespanYears}y
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums">
                          <span className={asset.utilizationPct >= 100 ? 'text-[#D9232E]' : 'text-amber-600'}>
                            {asset.utilizationPct}%
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right">
                          <RiskScoreBadge score={asset.riskScore} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'technicians' && (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                  Biomedical Engineer & Vendor Technician Performance
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="bg-[#211D70] text-xs font-semibold text-white">
                    <tr>
                      <th className="px-4 py-2.5">Assignee</th>
                      <th className="px-4 py-2.5 text-right">Assigned WOs</th>
                      <th className="px-4 py-2.5 text-right">Closed</th>
                      <th className="px-4 py-2.5 text-right">Avg Response</th>
                      <th className="px-4 py-2.5 text-right">First-Time Fix</th>
                      <th className="px-4 py-2.5 text-right">Labor Hrs</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                    {kpis.technicians.map((tech) => (
                      <tr
                        key={tech.name}
                        className="even:bg-[#F7F8FC]/70 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40"
                      >
                        <td className="px-4 py-3 font-semibold text-[#1A1759] dark:text-slate-100">{tech.name}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{tech.total}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{tech.closed}</td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{tech.avgResponseHours}h</td>
                        <td className="px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
                          {tech.firstTimeFixRate}%
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">{tech.laborHours.toFixed(1)}h</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {section === 'reports' && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
              <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-5 dark:border-[#24284A] dark:bg-[#141836]">
                <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                  Schedule Automated Report
                </h2>
                <form onSubmit={handleCreateReport} className="mt-4 space-y-3.5">
                  <div>
                    <label htmlFor="rep-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Report Name
                    </label>
                    <input
                      id="rep-name"
                      type="text"
                      value={repName}
                      onChange={(e) => setRepName(e.target.value)}
                      placeholder="e.g., Monthly ICU Critical Fleet Digest"
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="rep-module" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Dataset
                      </label>
                      <select
                        id="rep-module"
                        value={repModule}
                        onChange={(e) => setRepModule(e.target.value as ScheduledReport['module'])}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
                      >
                        <option value="KPI_SUMMARY">KPI Summary</option>
                        <option value="COMPLIANCE_AUDIT">Compliance Audit</option>
                        <option value="AGEING_FLEET">Ageing Fleet</option>
                        <option value="VENDOR_SLA">Vendor SLA</option>
                      </select>
                    </div>
                    <div>
                      <label htmlFor="rep-freq" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Cadence
                      </label>
                      <select
                        id="rep-freq"
                        value={repFreq}
                        onChange={(e) => setRepFreq(e.target.value as ScheduledReport['frequency'])}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
                      >
                        <option value="DAILY">Daily</option>
                        <option value="WEEKLY">Weekly</option>
                        <option value="MONTHLY">Monthly</option>
                      </select>
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    <div className="col-span-2">
                      <label htmlFor="rep-rec" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Recipients
                      </label>
                      <input
                        id="rep-rec"
                        type="text"
                        value={repRecipients}
                        onChange={(e) => setRepRecipients(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
                      />
                    </div>
                    <div>
                      <label htmlFor="rep-fmt" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                        Format
                      </label>
                      <select
                        id="rep-fmt"
                        value={repFormat}
                        onChange={(e) => setRepFormat(e.target.value as ScheduledReport['format'])}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
                      >
                        <option value="PDF">PDF</option>
                        <option value="CSV">CSV</option>
                      </select>
                    </div>
                  </div>
                  {repError && <p className="text-xs text-[#D9232E]">{repError}</p>}
                  <button
                    type="submit"
                    className="inline-flex w-full items-center justify-center gap-1.5 rounded-md bg-[#D9232E] px-4 py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#B91C1C]"
                  >
                    <Plus className="h-4 w-4" />
                    Save Report Schedule
                  </button>
                </form>
              </div>

              <div className="rounded-xl border border-slate-200 bg-white lg:col-span-7 dark:border-[#24284A] dark:bg-[#141836]">
                <div className="border-b border-slate-100 px-5 py-4 dark:border-[#24284A]">
                  <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                    Active Report Schedules
                  </h2>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#24284A]">
                  {reports.map((rep) => (
                    <div key={rep.id} className="flex items-start justify-between gap-4 px-5 py-4">
                      <div>
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-[#211D70] dark:text-amber-400" />
                          <span className="text-sm font-semibold text-[#1A1759] dark:text-slate-100">
                            {rep.name}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {rep.module} · {rep.frequency} · {rep.format} · {rep.recipients}
                        </p>
                      </div>
                      <span className="font-mono text-[11px] text-slate-400 whitespace-nowrap">
                        {rep.lastRunAt ? `Last: ${rep.lastRunAt.slice(0, 10)}` : 'Pending first run'}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
