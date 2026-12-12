import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  Ban,
  Building2,
  CalendarClock,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Download,
  FileText,
  Gauge,
  PhoneCall,
  Plus,
  Printer,
  QrCode,
  Search,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import QRCode from 'qrcode';
import {
  AssetStatusIndicator,
  CriticalityTag,
  PriorityIndicator,
  RiskScoreRing,
  SkeletonTable,
  SlaTimerBadge,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type {
  Asset,
  Calibration,
  CallLog,
  Contract,
  PmExecutionRecord,
  PreventiveMaintenanceSchedule,
  WorkOrder,
} from '../types/cmms';
import { getCalibrationRowStatus, type CalibrationRowStatus } from '../utils/cmmsRules';
import { buildEquipmentTagPdf } from '../utils/equipmentTagPdf';
import { formatDaysCountdown } from '../utils/pmChecklists';
import { CallPriorityBadge, CallStatusBadge } from './CallLogPage';

interface AssetDetailPayload {
  asset: Asset;
  workOrders: WorkOrder[];
  calibrations: Calibration[];
  pmSchedules: PreventiveMaintenanceSchedule[];
  pmExecutions?: PmExecutionRecord[];
  contract: Contract | null;
  callLogs?: CallLog[];
}

type DetailTab = 'overview' | 'history' | 'calibrations' | 'work-orders' | 'call-history';

const CAL_STATUS_PILL: Record<
  CalibrationRowStatus,
  { label: string; classes: string; icon: React.ReactNode }
> = {
  CURRENT: {
    label: 'CURRENT',
    classes:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
    icon: <CheckCircle2 className="h-3 w-3 shrink-0" />,
  },
  EXPIRING: {
    label: 'EXPIRING',
    classes:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300',
    icon: <Clock className="h-3 w-3 shrink-0" />,
  },
  OVERDUE: {
    label: 'OVERDUE',
    classes:
      'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300',
    icon: <AlertOctagon className="h-3 w-3 shrink-0" />,
  },
  CLINICALLY_BLOCKED: {
    label: 'CLINICALLY_BLOCKED',
    classes:
      'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950/80 dark:text-rose-200',
    icon: <Ban className="h-3 w-3 shrink-0" aria-hidden="true" />,
  },
};

export const ClinicalBlockBadge: React.FC<{ blocked: boolean }> = ({ blocked }) =>
  blocked ? (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-semibold text-rose-700 whitespace-nowrap dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
      <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
      Clinically Blocked
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 whitespace-nowrap dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
      <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
      Clinically Cleared
    </span>
  );

export const DeviceStatusCard: React.FC<{
  asset: Asset;
  isClinicallyBlocked: boolean;
}> = ({ asset, isClinicallyBlocked }) => (
  <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
    <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:justify-between">
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <CriticalityTag criticality={asset.criticality} />
          <ClinicalBlockBadge blocked={isClinicallyBlocked} />
          {!isClinicallyBlocked && <AssetStatusIndicator status={asset.status} />}
        </div>
        <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-slate-100">
          {asset.name}
        </h1>
        <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
          {asset.departmentName} · {asset.currentLocation}
        </p>
        <p className="font-mono text-xs text-slate-500 dark:text-slate-400">
          {asset.make} {asset.model} · SN: {asset.serialNumber} · Firmware {asset.firmwareVersion}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-5 rounded-xl border border-slate-100 bg-slate-50/70 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-800/40">
        <RiskScoreRing score={asset.riskScore} size={96} />
        <div className="space-y-1.5 text-xs">
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">UMDNS / ECRI</p>
            <p className="font-mono font-semibold text-slate-900 dark:text-slate-100">
              {asset.umdnsCode} / {asset.ecriCode}
            </p>
          </div>
          <div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Utilization</p>
            <p className="font-mono font-semibold text-slate-900 tabular-nums dark:text-slate-100">
              {asset.runHours.toLocaleString()}h · {asset.useCycles.toLocaleString()} cyc
            </p>
          </div>
        </div>
      </div>
    </div>
  </div>
);

type TimelineTone = 'green' | 'red' | 'blue' | 'amber';

interface HistoryEvent {
  id: string;
  date: string;
  kind: 'PM' | 'CORRECTIVE' | 'CALIBRATION' | 'INSPECTION';
  tone: TimelineTone;
  typeLabel: string;
  title: string;
  technician: string;
  findings: string;
  status: string;
  workOrderId?: string;
}

const TONE_STYLES: Record<
  TimelineTone,
  {
    dot: string;
    card: string;
    badge: string;
  }
> = {
  green: {
    dot: 'bg-emerald-50 text-emerald-700 border-emerald-300 dark:bg-emerald-950/70 dark:text-emerald-300 dark:border-emerald-700',
    card: 'border-emerald-200/80 bg-emerald-50/25 dark:border-emerald-900/60 dark:bg-emerald-950/15',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800',
  },
  red: {
    dot: 'bg-rose-50 text-rose-700 border-rose-300 dark:bg-rose-950/70 dark:text-rose-300 dark:border-rose-700',
    card: 'border-rose-200/80 bg-rose-50/25 dark:border-rose-900/60 dark:bg-rose-950/15',
    badge: 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800',
  },
  blue: {
    dot: 'bg-blue-50 text-blue-700 border-blue-300 dark:bg-blue-950/70 dark:text-blue-300 dark:border-blue-700',
    card: 'border-blue-200/80 bg-blue-50/25 dark:border-blue-900/60 dark:bg-blue-950/15',
    badge: 'bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800',
  },
  amber: {
    dot: 'bg-amber-50 text-amber-700 border-amber-300 dark:bg-amber-950/70 dark:text-amber-300 dark:border-amber-700',
    card: 'border-amber-200/80 bg-amber-50/25 dark:border-amber-900/60 dark:bg-amber-950/15',
    badge: 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800',
  },
};

export const ServiceHistoryTimeline: React.FC<{
  workOrders: WorkOrder[];
  calibrations: Calibration[];
  pmSchedules: PreventiveMaintenanceSchedule[];
  pmExecutions?: PmExecutionRecord[];
  onOpenWorkOrder: (id: string) => void;
}> = ({ workOrders, calibrations, pmSchedules, pmExecutions = [], onOpenWorkOrder }) => {
  const events = useMemo<HistoryEvent[]>(() => {
    const items: HistoryEvent[] = [];

    for (const wo of workOrders) {
      let kind: HistoryEvent['kind'] = 'INSPECTION';
      let tone: TimelineTone = 'amber';
      let typeLabel = 'Inspection';
      if (wo.type === 'CORRECTIVE') {
        kind = 'CORRECTIVE';
        tone = 'red';
        typeLabel = 'Corrective';
      } else if (wo.type === 'PREVENTIVE') {
        kind = 'PM';
        tone = wo.status === 'CLOSED' ? 'green' : 'amber';
        typeLabel = wo.status === 'CLOSED' ? 'PM Completed' : 'PM Scheduled';
      } else if (wo.type === 'CALIBRATION') {
        kind = 'CALIBRATION';
        tone = 'blue';
        typeLabel = 'Calibration';
      }

      items.push({
        id: `wo-${wo.id}`,
        date: wo.reportedAt,
        kind,
        tone,
        typeLabel,
        title: `${wo.id.toUpperCase()} · ${wo.type} Work Order`,
        technician: wo.assignedTo,
        findings: wo.findings || wo.faultDescription,
        status: wo.status,
        workOrderId: wo.id,
      });
    }

    for (const cal of calibrations) {
      items.push({
        id: `cal-${cal.id}`,
        date: cal.performedAt,
        kind: 'CALIBRATION',
        tone: 'blue',
        typeLabel: 'Calibration',
        title: `${cal.protocolId} Calibration Verification`,
        technician: cal.performedBy,
        findings: `Post-reading ${cal.postReading} ${cal.unit} (tolerance ${cal.toleranceMin}–${cal.toleranceMax} ${cal.unit}) · Ref: ${cal.referenceStandard}`,
        status: cal.result,
      });
    }

    const seenPmTimestamps = new Set<string>();
    for (const ex of pmExecutions) {
      seenPmTimestamps.add(`${ex.pmScheduleId}:${ex.performedAt.slice(0, 10)}`);
      items.push({
        id: `pmx-${ex.id}`,
        date: ex.performedAt,
        kind: 'PM',
        tone: ex.checklistPassed ? 'green' : 'red',
        typeLabel: ex.checklistPassed ? 'PM Completed' : 'PM Flagged',
        title: `${ex.checklistTemplateId} Preventive Checklist`,
        technician: ex.performedBy,
        findings: ex.notes || `${ex.stepResults.length} protocol steps verified & digitally signed.`,
        status: ex.checklistPassed ? 'COMPLETED' : 'FLAGGED',
      });
    }

    for (const pm of pmSchedules) {
      if (pm.lastCompletedAt) {
        const key = `${pm.id}:${pm.lastCompletedAt.slice(0, 10)}`;
        if (seenPmTimestamps.has(key)) continue;
        const isCompleted = pm.status === 'COMPLETED' || Boolean(pm.lastCompletedAt);
        items.push({
          id: `pm-${pm.id}`,
          date: pm.lastCompletedAt,
          kind: 'PM',
          tone: isCompleted ? 'green' : 'amber',
          typeLabel: isCompleted ? 'PM Completed' : 'PM Pending',
          title: `${pm.checklistTemplateId} (${pm.standardClause})`,
          technician: pm.assignedTo,
          findings: pm.lastChecklistNotes || `Scheduled ${pm.triggerType} preventive protocol completed.`,
          status: pm.status === 'OVERDUE' ? 'COMPLETED (PAST CYCLE)' : pm.status,
        });
      }
    }

    return items.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
  }, [workOrders, calibrations, pmSchedules, pmExecutions]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Service History Timeline
          </h2>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Newest first · Green = PM Completed · Red = Corrective · Blue = Calibration · Amber = Inspection
          </p>
        </div>
        <span className="font-mono text-xs text-slate-400">{events.length} events</span>
      </div>

      {events.length === 0 ? (
        <p className="mt-5 text-sm text-slate-500">No service events recorded yet.</p>
      ) : (
        <ol className="relative mt-6 ml-4 space-y-4 border-l-2 border-slate-200 pl-6 dark:border-slate-700">
          {events.map((ev) => {
            const style = TONE_STYLES[ev.tone];
            return (
              <li key={ev.id} className="relative">
                <span
                  className={`absolute -left-[37px] top-1.5 flex h-6 w-6 items-center justify-center rounded-full border-2 shadow-xs ${style.dot}`}
                >
                  {ev.kind === 'CORRECTIVE' ? (
                    <Wrench className="h-3 w-3" />
                  ) : ev.kind === 'CALIBRATION' ? (
                    <Gauge className="h-3 w-3" />
                  ) : ev.kind === 'PM' ? (
                    <ClipboardCheck className="h-3 w-3" />
                  ) : (
                    <Search className="h-3 w-3" />
                  )}
                </span>

                <div className={`rounded-lg border p-4 ${style.card}`}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-bold uppercase ${style.badge}`}
                      >
                        {ev.typeLabel}
                      </span>
                      {ev.workOrderId ? (
                        <button
                          type="button"
                          onClick={() => onOpenWorkOrder(ev.workOrderId!)}
                          className="text-sm font-semibold text-slate-900 hover:text-[#1D9E75] dark:text-slate-100"
                        >
                          {ev.title}
                        </button>
                      ) : (
                        <span className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {ev.title}
                        </span>
                      )}
                      <span
                        className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold ${style.badge}`}
                      >
                        {ev.status}
                      </span>
                    </div>
                    <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                      {ev.date.slice(0, 10)}
                    </span>
                  </div>

                  <p className="mt-1.5 truncate text-xs text-slate-700 dark:text-slate-300">
                    {ev.findings}
                  </p>

                  <p className="mt-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                    Technician: <span className="text-slate-700 dark:text-slate-200">{ev.technician}</span>
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
};

export const AssetDetailPage: React.FC<{ assetId: string; qrMode?: boolean }> = ({
  assetId,
  qrMode = false,
}) => {
  const { apiFetch, navigate, user } = useAuth();
  const [data, setData] = useState<AssetDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [selectedCert, setSelectedCert] = useState<Calibration | null>(null);
  const [tagStatusMsg, setTagStatusMsg] = useState<string | null>(null);
  const [printingTag, setPrintingTag] = useState(false);

  useEffect(() => {
    setLoading(true);
    setTagStatusMsg(null);
    apiFetch<AssetDetailPayload>(`/assets/${assetId}`)
      .then((res) => {
        setData(res);
        const qrTarget = `${window.location.origin}/assets/${res.asset.id}`;
        QRCode.toDataURL(qrTarget, { width: 280, margin: 2 })
          .then(setQrDataUrl)
          .catch(() => setQrDataUrl(''));
      })
      .finally(() => setLoading(false));
  }, [apiFetch, assetId]);

  if (loading) return <SkeletonTable rows={6} cols={4} />;
  if (!data) return <p className="text-sm text-rose-600">Asset not found.</p>;

  const {
    asset,
    workOrders,
    calibrations,
    pmSchedules,
    pmExecutions = [],
    contract,
    callLogs = [],
  } = data;
  const canViewCallHistory = !user || !['VENDOR', 'CALIBRATION_LAB'].includes(user.role);
  const canLogCall = Boolean(user && ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'].includes(user.role));
  const openWos = workOrders.filter((w) => w.status !== 'CLOSED');
  const sortedWos = [...workOrders].sort(
    (a, b) => new Date(b.reportedAt).getTime() - new Date(a.reportedAt).getTime()
  );
  const openPriorityBreakdown = {
    CRITICAL: openWos.filter((w) => w.priority === 'CRITICAL').length,
    HIGH: openWos.filter((w) => w.priority === 'HIGH').length,
    MEDIUM: openWos.filter((w) => w.priority === 'MEDIUM').length,
    LOW: openWos.filter((w) => w.priority === 'LOW').length,
  };

  const blockedCal = calibrations.find((c) => c.isClinicallyBlocked);
  const overduePm = pmSchedules.find((p) => p.status === 'OVERDUE');
  const isClinicallyBlocked = asset.status === 'CLINICALLY_BLOCKED' || Boolean(blockedCal);
  const ageYears = Math.max(
    0,
    Number(((Date.now() - new Date(asset.purchaseDate).getTime()) / (1000 * 60 * 60 * 24 * 365)).toFixed(1))
  );
  const lifespanPct = Math.min(100, Math.round((ageYears / Math.max(1, asset.expectedLifespanYears)) * 100));

  const nextPm = pmSchedules[0] ?? null;
  const nextPmCountdown = formatDaysCountdown(nextPm?.nextDueAt ?? null);
  const latestCal = calibrations[0] ?? null;
  const nextCalDue = latestCal?.nextDueAt ?? asset.calibrationDueDate ?? null;
  const nextCalCountdown = formatDaysCountdown(nextCalDue);
  const contractCountdown = formatDaysCountdown(contract?.endDate ?? null);

  const handlePrintEquipmentTag = async (downloadOnly = false) => {
    setPrintingTag(true);
    try {
      const qrTarget = `${window.location.origin}/assets/${asset.id}`;
      const ensuredQr =
        qrDataUrl || (await QRCode.toDataURL(qrTarget, { width: 280, margin: 2 }));
      if (!qrDataUrl && ensuredQr) setQrDataUrl(ensuredQr);

      const fileName = await buildEquipmentTagPdf(asset, ensuredQr, true);
      const isEmbedded = window.self !== window.top;
      if (!downloadOnly && !isEmbedded) {
        setTagStatusMsg(`Equipment tag PDF downloaded (${fileName}) and sent to printer.`);
        setTimeout(() => {
          try {
            window.print();
          } catch {
            // Ignore browser print blocks
          }
        }, 120);
      } else {
        setTagStatusMsg(
          `Printable equipment tag PDF downloaded (${fileName}) — open the PDF to print.`
        );
      }
    } catch (err) {
      setTagStatusMsg(
        err instanceof Error ? err.message : 'Unable to generate printable equipment tag.'
      );
    } finally {
      setPrintingTag(false);
    }
  };

  if (qrMode) {
    return (
      <div className="space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => navigate(`/assets/${asset.id}`)}
              className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Device Profile
            </button>
            <button
              type="button"
              onClick={() => navigate('/assets')}
              className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400"
            >
              Equipment Register
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={printingTag}
              onClick={() => void handlePrintEquipmentTag(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Download className="h-3.5 w-3.5" />
              Download Tag PDF
            </button>
            <button
              type="button"
              disabled={printingTag}
              onClick={() => void handlePrintEquipmentTag(false)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562] disabled:opacity-60"
            >
              <Printer className="h-4 w-4" />
              {printingTag ? 'Preparing Tag...' : 'Print Equipment Tag'}
            </button>
          </div>
        </div>

        {tagStatusMsg && (
          <div
            role="status"
            data-testid="equipment-tag-status"
            className="no-print mx-auto flex max-w-md items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200"
          >
            <span>{tagStatusMsg}</span>
            <button
              type="button"
              onClick={() => setTagStatusMsg(null)}
              className="text-emerald-700 hover:text-emerald-950 dark:text-emerald-300"
              aria-label="Dismiss notification"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        )}

        <div className="equipment-tag-card mx-auto max-w-md rounded-2xl border-2 border-slate-900 bg-white p-6 text-slate-900 dark:bg-white">
          <div className="flex items-center justify-between border-b border-slate-200 pb-3">
            <div>
              <span className="font-display text-base font-bold text-[#1D9E75]">SunMedX</span>
              <p className="text-[11px] font-medium text-slate-500">Biomedical Asset Tag</p>
            </div>
            <span className="font-mono text-xs font-bold uppercase text-slate-800">{asset.id}</span>
          </div>

          <div className="my-5 flex justify-center">
            {qrDataUrl && (
              <img
                src={qrDataUrl}
                alt={`QR code for ${asset.name}`}
                className="h-56 w-56 rounded-lg border border-slate-200"
              />
            )}
          </div>

          <div className="space-y-1.5 border-t border-slate-200 pt-4 text-xs">
            <p className="font-display text-base font-bold text-slate-900">{asset.name}</p>
            <p className="font-mono text-slate-700">
              {asset.make} {asset.model} · SN: {asset.serialNumber}
            </p>
            <p className="text-slate-600">
              Dept: {asset.departmentName} · {asset.currentLocation}
            </p>
            <p className="font-mono text-[11px] text-slate-500">
              UMDNS {asset.umdnsCode} · Criticality: {asset.criticality} · RFID: {asset.rfidTag}
            </p>
          </div>
        </div>
      </div>
    );
  }

  const tabs: Array<{ id: DetailTab; label: string; count?: number }> = [
    { id: 'overview', label: 'Overview' },
    {
      id: 'history',
      label: 'Service History',
      count:
        workOrders.length +
        calibrations.length +
        Math.max(pmExecutions.length, pmSchedules.filter((p) => p.lastCompletedAt).length),
    },
    { id: 'calibrations', label: 'Calibration Records', count: calibrations.length },
    { id: 'work-orders', label: 'Work Orders', count: workOrders.length },
    ...(canViewCallHistory
      ? [{ id: 'call-history' as const, label: 'Call History', count: callLogs.length }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/assets')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Equipment Register
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/assets/${asset.id}/qr`)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <QrCode className="h-3.5 w-3.5" />
            QR Label
          </button>
          <button
            type="button"
            onClick={() => navigate(`/work-orders/new?assetId=${asset.id}`)}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
          >
            <Plus className="h-3.5 w-3.5" />
            Log Work Order
          </button>
        </div>
      </div>

      {/* Full-Width Red Clinical Block Banner */}
      {isClinicallyBlocked && (
        <div
          role="alert"
          data-testid="clinical-block-banner"
          className="flex flex-col gap-3 rounded-xl border border-rose-300 bg-rose-600 px-5 py-4 text-white sm:flex-row sm:items-center sm:justify-between dark:border-rose-700 dark:bg-rose-700"
        >
          <div className="flex items-start gap-3">
            <Ban className="mt-0.5 h-5 w-5 shrink-0 text-white" />
            <div>
              <p className="text-sm font-bold tracking-wide">
                {blockedCal
                  ? `⊘ CLINICALLY BLOCKED — Calibration failed ${blockedCal.performedAt.slice(0, 10)}. Clear block after re-calibration.`
                  : overduePm
                    ? `⊘ CLINICALLY BLOCKED — Overdue PM (${overduePm.checklistTemplateId}) past clinical safety threshold. Clear block after PM sign-off.`
                    : '⊘ CLINICALLY BLOCKED — Device flagged out of clinical service pending biomedical clearance.'}
              </p>
              {blockedCal && (
                <p className="mt-0.5 text-xs text-rose-100">
                  Failed reading: {blockedCal.postReading} {blockedCal.unit} (tolerance {blockedCal.toleranceMin}–{blockedCal.toleranceMax} {blockedCal.unit}) · Protocol {blockedCal.protocolId}
                </p>
              )}
            </div>
          </div>

          {overduePm && !blockedCal && (
            <button
              type="button"
              onClick={() => navigate(`/pm/${overduePm.id}`)}
              className="shrink-0 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
            >
              Execute Overdue PM →
            </button>
          )}
          {blockedCal && (
            <button
              type="button"
              onClick={() => setSelectedCert(blockedCal)}
              className="shrink-0 rounded-lg bg-white px-3.5 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 whitespace-nowrap"
            >
              Inspect Failed Certificate →
            </button>
          )}
        </div>
      )}

      {/* Header Card with Large Circular Risk Score Gauge (0-100) */}
      <DeviceStatusCard asset={asset} isClinicallyBlocked={isClinicallyBlocked} />

      {/* Four Tabs: Overview | Service History | Calibration Records | Work Orders */}
      <div
        role="tablist"
        aria-label="Device profile sections"
        className="flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1.5 dark:border-slate-800 dark:bg-slate-900"
      >
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            type="button"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors whitespace-nowrap ${
              activeTab === tab.id
                ? 'bg-[#1D9E75] text-white'
                : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'
            }`}
          >
            <span>{tab.label}</span>
            {tab.count !== undefined && (
              <span
                className={`rounded px-1.5 py-0.5 font-mono text-[10px] tabular-nums ${
                  activeTab === tab.id
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Tab 1: Overview (Two Columns) */}
      {activeTab === 'overview' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          {/* Left Column — Device Details Grid */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Device Specifications & Lifecycle Register
            </h2>
            <dl className="mt-5 grid grid-cols-2 gap-x-5 gap-y-4 text-xs sm:grid-cols-3">
              <div>
                <dt className="text-slate-500">Make</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{asset.make}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Model</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">{asset.model}</dd>
              </div>
              <div>
                <dt className="text-slate-500">Serial No</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.serialNumber}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">UMDNS Code</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.umdnsCode}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Department</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {asset.departmentName || asset.departmentId}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Location (Bay)</dt>
                <dd className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {asset.currentLocation}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Install Date</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.installationDate.slice(0, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Warranty Expiry</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.warrantyExpiry.slice(0, 10)}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Expected Lifespan</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.expectedLifespanYears} yrs ({ageYears}y used)
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Purchase Cost (₹)</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  ₹{asset.purchaseCost.toLocaleString('en-IN')}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Firmware Version</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.firmwareVersion}
                </dd>
              </div>
              <div>
                <dt className="text-slate-500">Last Updated</dt>
                <dd className="mt-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {asset.updatedAt.slice(0, 10)}
                </dd>
              </div>
            </dl>

            <div className="mt-6 border-t border-slate-100 pt-5 dark:border-slate-800">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-600 dark:text-slate-300">
                  Clinical Lifespan Utilization
                </span>
                <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {lifespanPct}%
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                <div
                  className={`h-full rounded-full ${
                    lifespanPct >= 85 ? 'bg-rose-600' : lifespanPct >= 65 ? 'bg-amber-500' : 'bg-[#1D9E75]'
                  }`}
                  style={{ width: `${lifespanPct}%` }}
                />
              </div>
            </div>
          </div>

          {/* Right Column — Four Status Cards */}
          <div className="space-y-4 lg:col-span-5">
            {/* 1. Next PM Due */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Next PM Due</p>
                <CalendarClock className="h-4 w-4 text-[#1D9E75]" />
              </div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <p className="font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {nextPm ? nextPm.nextDueAt.slice(0, 10) : 'Not Scheduled'}
                </p>
                <span
                  className={`text-xs font-semibold ${
                    nextPmCountdown.isOverdue
                      ? 'text-rose-600'
                      : nextPmCountdown.isSoon
                        ? 'text-amber-600'
                        : 'text-emerald-700 dark:text-emerald-400'
                  }`}
                >
                  {nextPmCountdown.label}
                </span>
              </div>
              {nextPm && (
                <div className="mt-2 flex items-center justify-between text-xs">
                  <span className="font-mono text-slate-500">
                    {nextPm.checklistTemplateId} · {nextPm.assignedTo}
                  </span>
                  <button
                    type="button"
                    onClick={() => navigate(`/pm/${nextPm.id}`)}
                    className="font-semibold text-[#1D9E75] hover:underline"
                  >
                    Run PM →
                  </button>
                </div>
              )}
            </div>

            {/* 2. Last Calibration */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Last Calibration</p>
                <Gauge className="h-4 w-4 text-blue-600" />
              </div>
              {latestCal ? (
                <>
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <p className="font-mono text-lg font-bold text-slate-900 tabular-nums dark:text-slate-100">
                      {latestCal.performedAt.slice(0, 10)}
                    </p>
                    <span
                      className={`rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${
                        latestCal.result === 'PASS'
                          ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                          : 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200'
                      }`}
                    >
                      {latestCal.result}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span
                      className={`font-semibold ${
                        nextCalCountdown.isOverdue
                          ? 'text-rose-600'
                          : nextCalCountdown.isSoon
                            ? 'text-amber-600'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      Next due {latestCal.nextDueAt.slice(0, 10)} ({nextCalCountdown.label})
                    </span>
                    <button
                      type="button"
                      onClick={() => setActiveTab('calibrations')}
                      className="font-semibold text-[#1D9E75] hover:underline"
                    >
                      Records →
                    </button>
                  </div>
                </>
              ) : (
                <p className="mt-2 text-xs text-slate-500">No calibration history recorded.</p>
              )}
            </div>

            {/* 3. Active AMC / CMC Contract */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Active AMC / CMC Contract
                </p>
                <FileText className="h-4 w-4 text-slate-500" />
              </div>
              {contract ? (
                <>
                  <p className="mt-2 text-sm font-bold text-slate-900 dark:text-slate-100">
                    {contract.vendorName} · <span className="font-mono text-[#1D9E75]">{contract.contractType}</span>
                  </p>
                  <div className="mt-2 flex items-center justify-between text-xs">
                    <span className="font-mono text-slate-600 dark:text-slate-300">
                      Expires {contract.endDate.slice(0, 10)} · {contractCountdown.label}
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/contracts/${contract.id}`)}
                      className="font-semibold text-[#1D9E75] hover:underline"
                    >
                      Open Contract →
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-2 text-sm font-semibold text-slate-800 dark:text-slate-200">
                    In-House BME Coverage
                  </p>
                  <p className="mt-1 flex items-center gap-1 text-xs text-amber-600">
                    <ShieldAlert className="h-3.5 w-3.5" />
                    No external AMC/CMC contract linked
                  </p>
                </>
              )}
            </div>

            {/* 4. Open Work Orders Count with Priority Breakdown */}
            <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Open Work Orders
                </p>
                <Wrench className="h-4 w-4 text-amber-600" />
              </div>
              <div className="mt-2 flex items-baseline justify-between">
                <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums dark:text-slate-100">
                  {openWos.length}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTab('work-orders')}
                  className="text-xs font-semibold text-[#1D9E75] hover:underline"
                >
                  View All ({workOrders.length}) →
                </button>
              </div>
              <div className="mt-3 grid grid-cols-4 gap-1.5 text-center font-mono text-[11px]">
                <div className="rounded-md border border-rose-200 bg-rose-50 px-1.5 py-1 text-rose-700 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-300">
                  <div className="font-bold">{openPriorityBreakdown.CRITICAL}</div>
                  <div className="text-[9px] uppercase">Crit</div>
                </div>
                <div className="rounded-md border border-orange-200 bg-orange-50 px-1.5 py-1 text-orange-700 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-300">
                  <div className="font-bold">{openPriorityBreakdown.HIGH}</div>
                  <div className="text-[9px] uppercase">High</div>
                </div>
                <div className="rounded-md border border-blue-200 bg-blue-50 px-1.5 py-1 text-blue-700 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-300">
                  <div className="font-bold">{openPriorityBreakdown.MEDIUM}</div>
                  <div className="text-[9px] uppercase">Med</div>
                </div>
                <div className="rounded-md border border-slate-200 bg-slate-50 px-1.5 py-1 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  <div className="font-bold">{openPriorityBreakdown.LOW}</div>
                  <div className="text-[9px] uppercase">Low</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Tab 2: Service History */}
      {activeTab === 'history' && (
        <ServiceHistoryTimeline
          workOrders={workOrders}
          calibrations={calibrations}
          pmSchedules={pmSchedules}
          pmExecutions={pmExecutions}
          onOpenWorkOrder={(woId) => navigate(`/work-orders/${woId}`)}
        />
      )}

      {/* Tab 3: Calibration Records (Identical Columns to /calibration, Inline Certificate Modal) */}
      {activeTab === 'calibrations' && (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4 dark:border-slate-800">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Calibration Records & Traceability
            </h2>
            <button
              type="button"
              onClick={() => navigate('/calibration')}
              className="text-xs font-semibold text-[#1D9E75] hover:underline"
            >
              Open Calibration Manager →
            </button>
          </div>
          {calibrations.length === 0 ? (
            <p className="p-6 text-sm text-slate-500">No calibration records linked to this device.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Device</th>
                    <th className="px-4 py-3">Protocol</th>
                    <th className="px-4 py-3 text-right">Last Reading</th>
                    <th className="px-4 py-3">Result</th>
                    <th className="px-4 py-3">Last Cal Date</th>
                    <th className="px-4 py-3">Next Due</th>
                    <th className="px-4 py-3 text-right">Days Remaining</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Certificate</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {calibrations.map((c) => {
                    const rowEval = getCalibrationRowStatus(c);
                    const pill = CAL_STATUS_PILL[rowEval.status];
                    const isFail = c.result === 'FAIL';
                    return (
                      <tr
                        key={c.id}
                        className={
                          isFail
                            ? 'bg-[#FEF2F2] hover:bg-rose-100/70 dark:bg-rose-950/30 dark:hover:bg-rose-950/45'
                            : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="px-4 py-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100">
                            {c.assetName || asset.name}
                          </div>
                          <div className="font-mono text-[11px] text-slate-400">
                            {c.assetSerial || asset.serialNumber}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                          <div className="font-mono font-semibold">{c.protocolId}</div>
                          <div className="text-[11px] text-slate-500">
                            {c.externalLabName ? `External: ${c.externalLabName}` : c.performedBy}
                          </div>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                          <span className="font-bold text-slate-900 dark:text-slate-100">
                            {c.postReading} {c.unit}
                          </span>
                          <div className="text-[10px] text-slate-400">
                            [{c.toleranceMin}–{c.toleranceMax}]
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={`inline-flex items-center rounded-md border px-2 py-0.5 font-mono text-[11px] font-bold ${
                              isFail
                                ? 'border-rose-300 bg-rose-100 text-rose-800 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                            }`}
                          >
                            {c.result}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-300">
                          {c.performedAt.slice(0, 10)}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-300">
                          {c.nextDueAt.slice(0, 10)}
                        </td>
                        <td
                          className={`px-4 py-3 text-right font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${
                            rowEval.daysRemaining < 0
                              ? 'text-rose-600'
                              : rowEval.daysRemaining <= 14
                                ? 'text-amber-600'
                                : 'text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {rowEval.daysRemaining < 0
                            ? `${Math.abs(rowEval.daysRemaining)}d overdue`
                            : `${rowEval.daysRemaining}d`}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-bold ${pill.classes}`}
                          >
                            {pill.icon}
                            {pill.label}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setSelectedCert(c)}
                            className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                          >
                            View Cert
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Tab 4: Work Orders (All WOs — Open & Closed, with Status & CAPA Completion Flag) */}
      {activeTab === 'work-orders' && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                All Work Orders ({sortedWos.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                {openWos.length} Open · {sortedWos.length - openWos.length} Closed
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate(`/work-orders/new?assetId=${asset.id}`)}
              className="inline-flex items-center gap-1 rounded-lg bg-[#1D9E75] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#178562]"
            >
              <Plus className="h-3.5 w-3.5" />
              New WO
            </button>
          </div>

          {sortedWos.length === 0 ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              No work orders recorded on this device.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {sortedWos.map((wo) => {
                const capaFlag = !wo.capaRequired
                  ? { label: 'No CAPA Req.', classes: 'border-slate-200 bg-slate-50 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300' }
                  : wo.capaId
                    ? { label: 'CAPA Completed', classes: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300' }
                    : { label: 'CAPA Pending', classes: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300' };

                return (
                  <div
                    key={wo.id}
                    className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700"
                  >
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => navigate(`/work-orders/${wo.id}`)}
                          className="font-mono text-xs font-bold text-[#1D9E75] hover:underline"
                        >
                          {wo.id.toUpperCase()} · {wo.type}
                        </button>
                        <PriorityIndicator priority={wo.priority} />
                        <span
                          className={`rounded-full border px-2 py-0.5 font-mono text-[10px] font-bold ${
                            wo.status === 'CLOSED'
                              ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300'
                              : wo.status === 'PENDING_CAPA'
                                ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300'
                                : 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                          }`}
                        >
                          {wo.status}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold ${capaFlag.classes}`}>
                          {capaFlag.label}
                        </span>
                      </div>
                      <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200">
                        {wo.faultDescription}
                      </p>
                      <p className="mt-1 text-xs text-slate-500">
                        Reported {wo.reportedAt.slice(0, 10)} · Assigned: {wo.assignedTo}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <SlaTimerBadge
                        reportedAt={wo.reportedAt}
                        slaDeadline={wo.slaDeadline}
                        status={wo.status}
                        escalationLevel={wo.escalationLevel}
                      />
                      <button
                        type="button"
                        onClick={() => navigate(`/work-orders/${wo.id}`)}
                        className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                      >
                        Open
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* Tab 5: Call History */}
      {activeTab === 'call-history' && canViewCallHistory && (
        <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Call &amp; Breakdown Complaint History ({callLogs.length})
              </h2>
              <p className="mt-0.5 text-xs text-slate-500">
                NABH complaint register entries recorded against {asset.name}
              </p>
            </div>
            {canLogCall && (
              <button
                type="button"
                onClick={() => navigate(`/call-log?new=1&assetId=${encodeURIComponent(asset.id)}`)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9232E] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                <PhoneCall className="h-3.5 w-3.5" />
                Log Call
              </button>
            )}
          </div>

          {callLogs.length === 0 ? (
            <p className="mt-4 flex items-center gap-2 text-sm text-emerald-700 dark:text-emerald-400">
              <CheckCircle2 className="h-4 w-4" />
              No call complaints logged for this device.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {callLogs.map((cl) => (
                <div
                  key={cl.id}
                  className="flex flex-col gap-3 rounded-lg border border-slate-200 p-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-700"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => navigate(`/call-log/${cl.id}`)}
                        className="font-mono text-xs font-bold text-[#211D70] hover:underline dark:text-amber-400"
                      >
                        {cl.id}
                      </button>
                      <CallPriorityBadge priority={cl.priority} />
                      <CallStatusBadge status={cl.status} />
                      <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        {cl.complaintCategory}
                      </span>
                      {cl.linkedWorkOrderId && (
                        <button
                          type="button"
                          onClick={() => navigate(`/work-orders/${cl.linkedWorkOrderId}`)}
                          className="font-mono text-[11px] font-semibold text-[#1D9E75] hover:underline"
                        >
                          WO: {cl.linkedWorkOrderId.toUpperCase()}
                        </button>
                      )}
                    </div>
                    <p className="mt-1.5 text-sm text-slate-800 dark:text-slate-200">
                      {cl.complaintDescription}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {new Date(cl.receivedAt).toLocaleString()} · {cl.callerName} ({cl.callerDepartment}) · {cl.channel}
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => navigate(`/call-log/${cl.id}`)}
                      className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      Open Call
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Inline Calibration Certificate Viewer Modal */}
      {selectedCert && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="inline-cert-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-2xl rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <p className="font-mono text-xs font-bold uppercase tracking-wider text-[#1D9E75]">
                  SunMedX NABL Metrology Certificate · {selectedCert.id.toUpperCase()}
                </p>
                <h3
                  id="inline-cert-modal-title"
                  className="mt-1 font-display text-lg font-bold text-slate-900 dark:text-slate-100"
                >
                  {selectedCert.assetName || asset.name}
                </h3>
                <p className="font-mono text-xs text-slate-500">
                  SN: {selectedCert.assetSerial || asset.serialNumber} · Protocol {selectedCert.protocolId}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close certificate preview"
                onClick={() => setSelectedCert(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
              <div>
                <p className="text-slate-500">Pre-Reading</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCert.preReading} {selectedCert.unit}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Post-Reading</p>
                <p
                  className={`mt-0.5 font-mono font-bold ${
                    selectedCert.result === 'PASS' ? 'text-[#1D9E75]' : 'text-rose-600'
                  }`}
                >
                  {selectedCert.postReading} {selectedCert.unit}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Tolerance Band</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCert.toleranceMin} – {selectedCert.toleranceMax} {selectedCert.unit}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Result</p>
                <p
                  className={`mt-0.5 font-mono font-bold ${
                    selectedCert.result === 'PASS' ? 'text-emerald-700' : 'text-rose-600'
                  }`}
                >
                  {selectedCert.result} {selectedCert.isClinicallyBlocked ? '(CLINICALLY BLOCKED)' : ''}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Calibration Date</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCert.performedAt.slice(0, 10)}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Next Calibration Due</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCert.nextDueAt.slice(0, 10)}
                </p>
              </div>
              <div className="col-span-2 sm:col-span-3">
                <p className="text-slate-500">Traceable Reference Standard</p>
                <p className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                  {selectedCert.referenceStandard}
                </p>
              </div>
            </div>

            {selectedCert.externalLabName && (
              <div className="mt-4 flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/50">
                <Building2 className="h-4 w-4 shrink-0 text-[#1D9E75]" />
                <span>
                  <strong>{selectedCert.externalLabName}</strong> · Accreditation{' '}
                  <span className="font-mono">{selectedCert.labAccreditationNo || 'N/A'}</span> · Cert{' '}
                  <span className="font-mono">{selectedCert.labCertificateNo || 'N/A'}</span>
                </span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  const calId = selectedCert.id;
                  setSelectedCert(null);
                  navigate(`/calibration/${calId}/certificate`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
              >
                <Printer className="h-3.5 w-3.5" />
                Open Full Certificate View
              </button>
              <button
                type="button"
                onClick={() => setSelectedCert(null)}
                className="rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
