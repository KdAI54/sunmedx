import React from 'react';
import {
  Activity,
  AlertOctagon,
  AlertTriangle,
  CalendarCheck,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Gauge,
  Inbox,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import type {
  AssetCriticality,
  AssetStatus,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderType,
} from '../types/cmms';
import { evaluateSlaStatus } from '../utils/cmmsRules';

export const RiskScoreBadge: React.FC<{ score: number }> = ({ score }) => {
  let tone = 'text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800';
  let label = 'Low';
  if (score > 70) {
    tone = 'text-rose-700 bg-rose-50 border-rose-200 dark:bg-rose-950/50 dark:text-rose-300 dark:border-rose-800';
    label = 'High';
  } else if (score >= 30) {
    tone = 'text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800';
    label = 'Med';
  }

  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 font-mono text-xs font-semibold tabular-nums whitespace-nowrap ${tone}`}
    >
      <span>{score}</span>
      <span className="font-sans text-[11px] font-medium opacity-85">{label}</span>
    </span>
  );
};

export const RiskScoreRing: React.FC<{ score: number; size?: number }> = ({ score, size = 96 }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(score)));
  const strokeWidth = 8;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (clamped / 100) * circumference;

  let strokeColor = '#1D9E75';
  let textColor = 'text-emerald-700 dark:text-emerald-400';
  let tierLabel = 'Low Risk';
  if (clamped > 70) {
    strokeColor = '#E11D48';
    textColor = 'text-rose-700 dark:text-rose-400';
    tierLabel = 'High Risk';
  } else if (clamped >= 30) {
    strokeColor = '#D97706';
    textColor = 'text-amber-700 dark:text-amber-400';
    tierLabel = 'Moderate Risk';
  }

  return (
    <div className="flex flex-col items-center">
      <div className="relative flex items-center justify-center" style={{ width: size, height: size }}>
        <svg width={size} height={size} className="-rotate-90" aria-label={`Risk score ${clamped} out of 100`}>
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            className="text-slate-100 dark:text-slate-800"
          />
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={strokeColor}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
          />
        </svg>
        <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
          <span className={`font-mono text-xl font-bold tabular-nums leading-none ${textColor}`}>
            {clamped}
          </span>
          <span className="mt-0.5 text-[10px] font-medium text-slate-400">/ 100</span>
        </div>
      </div>
      <span className={`mt-1 text-[11px] font-semibold ${textColor}`}>{tierLabel}</span>
    </div>
  );
};

export const CriticalityTag: React.FC<{ criticality: AssetCriticality }> = ({ criticality }) => {
  if (criticality === 'LIFE_SUPPORT') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#D9232E] whitespace-nowrap dark:text-rose-400">
        <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
        Life Support
      </span>
    );
  }
  if (criticality === 'DIAGNOSTIC') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700 whitespace-nowrap dark:text-amber-400">
        <Activity className="h-3.5 w-3.5 shrink-0" />
        Diagnostic
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#211D70] whitespace-nowrap dark:text-indigo-300">
      <Wrench className="h-3.5 w-3.5 shrink-0" />
      Therapeutic
    </span>
  );
};

export const AssetStatusIndicator: React.FC<{ status: AssetStatus }> = ({ status }) => {
  switch (status) {
    case 'ACTIVE':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 whitespace-nowrap dark:text-emerald-400">
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          Active
        </span>
      );
    case 'UNDER_MAINTENANCE':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-700 whitespace-nowrap dark:text-amber-400">
          <Wrench className="h-3.5 w-3.5 shrink-0" />
          Under Maintenance
        </span>
      );
    case 'CLINICALLY_BLOCKED':
      return (
        <span className="inline-flex items-center gap-1 text-xs font-semibold text-rose-700 whitespace-nowrap dark:text-rose-400">
          <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
          Clinically Blocked
        </span>
      );
    default:
      return (
        <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 whitespace-nowrap dark:text-slate-400">
          Decommissioned
        </span>
      );
  }
};

export const PriorityIndicator: React.FC<{ priority: WorkOrderPriority }> = ({ priority }) => {
  if (priority === 'CRITICAL') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-1.5 py-0.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
        <AlertOctagon className="h-3 w-3 shrink-0" />
        Critical
      </span>
    );
  }
  if (priority === 'HIGH') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700 whitespace-nowrap dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-300">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        High
      </span>
    );
  }
  if (priority === 'MEDIUM') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-1.5 py-0.5 text-[11px] font-semibold text-blue-700 whitespace-nowrap dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
        Medium
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-slate-600 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      Low
    </span>
  );
};

export const WorkOrderTypeIcon: React.FC<{ type: WorkOrderType }> = ({ type }) => {
  switch (type) {
    case 'CORRECTIVE':
      return <Wrench className="h-3.5 w-3.5 shrink-0 text-rose-600 dark:text-rose-400" aria-label="Corrective" />;
    case 'PREVENTIVE':
      return <CalendarCheck className="h-3.5 w-3.5 shrink-0 text-[#1D9E75]" aria-label="Preventive" />;
    case 'CALIBRATION':
      return <Gauge className="h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-label="Calibration" />;
    default:
      return <ClipboardCheck className="h-3.5 w-3.5 shrink-0 text-blue-600 dark:text-blue-400" aria-label="Inspection" />;
  }
};

export const SlaTimerBadge: React.FC<{
  reportedAt: string;
  slaDeadline: string;
  status: WorkOrderStatus;
  escalationLevel?: number;
}> = ({ reportedAt, slaDeadline, status, escalationLevel = 0 }) => {
  const evalSla = evaluateSlaStatus(reportedAt, slaDeadline, status);
  if (evalSla.status === 'CLOSED') {
    return (
      <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-500 tabular-nums dark:text-slate-400">
        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
        Closed
      </span>
    );
  }

  let tone = 'text-slate-700 dark:text-slate-300';
  if (evalSla.status === 'BREACHED' || evalSla.status === 'CRITICAL_80') {
    tone = 'text-rose-600 font-semibold dark:text-rose-400';
  } else if (evalSla.status === 'WARNING_50') {
    tone = 'text-amber-600 font-medium dark:text-amber-400';
  }

  return (
    <span className={`inline-flex flex-wrap items-center gap-1 font-mono text-[11px] leading-snug tabular-nums ${tone}`}>
      <Clock className="h-3 w-3 shrink-0" />
      <span>{evalSla.label}</span>
      {escalationLevel > 0 && <span className="whitespace-nowrap">· L{escalationLevel}</span>}
    </span>
  );
};

export const SkeletonTable: React.FC<{ rows?: number; cols?: number }> = ({ rows = 6, cols = 6 }) => (
  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <div className="divide-y divide-slate-100 dark:divide-slate-800">
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="grid gap-4 px-4 py-3.5" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
          {Array.from({ length: cols }).map((__, cIdx) => (
            <div
              key={cIdx}
              className="h-4 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800"
            />
          ))}
        </div>
      ))}
    </div>
  </div>
);

export const EmptyState: React.FC<{
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}> = ({ title, description, actionLabel, onAction }) => (
  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-white px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-900">
    <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
      <Inbox className="h-6 w-6" />
    </div>
    <h3 className="mt-4 text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h3>
    <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">{description}</p>
    {actionLabel && onAction && (
      <button
        type="button"
        onClick={onAction}
        className="mt-5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#178562] whitespace-nowrap"
      >
        {actionLabel}
      </button>
    )}
  </div>
);
