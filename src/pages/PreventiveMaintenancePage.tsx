import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  ArrowUpDown,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Download,
  List,
  Plus,
  Search,
} from 'lucide-react';
import { CriticalityTag, EmptyState, SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { Asset, AssetCriticality, PreventiveMaintenanceSchedule } from '../types/cmms';
import { downloadCsv } from '../utils/csvExport';
import type { PmEvaluation } from '../utils/cmmsRules';
import { getPmUrgency, type PmUrgencyLevel } from '../utils/pmChecklists';
import { PmExecutionPage } from './PmExecutionPage';

interface EnrichedPm extends PreventiveMaintenanceSchedule {
  evaluation?: PmEvaluation;
}

type SortField = 'dueDate' | 'department' | 'criticality';

const CRITICALITY_RANK: Record<AssetCriticality, number> = {
  LIFE_SUPPORT: 3,
  DIAGNOSTIC: 2,
  THERAPEUTIC: 1,
};

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const URGENCY_CARD_STYLES: Record<
  PmUrgencyLevel,
  { chip: string; dot: string; badge: string; label: string }
> = {
  OVERDUE: {
    chip: 'border-rose-300 bg-[#FEF2F2] text-rose-900 hover:border-rose-500 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200',
    dot: 'bg-rose-600',
    badge: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300',
    label: 'Overdue',
  },
  DUE_THIS_WEEK: {
    chip: 'border-orange-300 bg-orange-50 text-orange-900 hover:border-orange-500 dark:border-orange-800 dark:bg-orange-950/50 dark:text-orange-200',
    dot: 'bg-orange-500',
    badge: 'border-orange-200 bg-orange-50 text-orange-700 dark:border-orange-800 dark:bg-orange-950/60 dark:text-orange-300',
    label: 'Due This Week',
  },
  UPCOMING: {
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:border-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    dot: 'bg-[#1D9E75]',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    label: 'Upcoming',
  },
  COMPLETED: {
    chip: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:border-emerald-500 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-200',
    dot: 'bg-[#1D9E75]',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    label: 'Completed',
  },
};

function TriggerTypeBadge({ triggerType }: { triggerType: PreventiveMaintenanceSchedule['triggerType'] }) {
  const styles: Record<PreventiveMaintenanceSchedule['triggerType'], string> = {
    CALENDAR: 'border-slate-200 bg-slate-100 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
    RUN_HOURS: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-800 dark:bg-blue-950/50 dark:text-blue-300',
    USE_CYCLES: 'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-800 dark:bg-violet-950/50 dark:text-violet-300',
    SENSOR_THRESHOLD: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
    MULTI_CONDITION: 'border-teal-200 bg-teal-50 text-teal-700 dark:border-teal-800 dark:bg-teal-950/50 dark:text-teal-300',
  };
  return (
    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold whitespace-nowrap ${styles[triggerType]}`}>
      {triggerType}
    </span>
  );
}

export const PreventiveMaintenancePage: React.FC<{
  subView: 'list' | 'schedules' | 'execute';
  pmId?: string;
}> = ({ subView, pmId }) => {
  const { apiFetch, navigate, route } = useAuth();
  const [schedules, setSchedules] = useState<EnrichedPm[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'calendar' | 'list'>('calendar');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [sortField, setSortField] = useState<SortField>('dueDate');
  const [sortAsc, setSortAsc] = useState(true);

  const [calMonth, setCalMonth] = useState<{ year: number; month: number }>(() => {
    const now = new Date();
    return { year: now.getUTCFullYear(), month: now.getUTCMonth() };
  });

  // New schedule form state
  const [newAssetId, setNewAssetId] = useState('');
  const [newTrigger, setNewTrigger] = useState<PreventiveMaintenanceSchedule['triggerType']>('MULTI_CONDITION');
  const [newOp, setNewOp] = useState<'AND' | 'OR'>('OR');
  const [newDays, setNewDays] = useState('90');
  const [newHours, setNewHours] = useState('1500');
  const [newDue, setNewDue] = useState('2027-01-15');

  const queryParams = useMemo(() => {
    const q = route.split('?')[1] || '';
    return new URLSearchParams(q);
  }, [route]);
  const completedAssetName = queryParams.get('completed');
  const unblockedAsset = queryParams.get('unblocked') === '1';

  useEffect(() => {
    if (subView === 'execute') return;
    setLoading(true);
    Promise.all([apiFetch<EnrichedPm[]>('/pm-schedules'), apiFetch<Asset[]>('/assets')])
      .then(([pms, assetList]) => {
        setSchedules(pms);
        setAssets(assetList);
        if (assetList[0] && !newAssetId) setNewAssetId(assetList[0].id);
      })
      .catch(() => {
        setSchedules([]);
      })
      .finally(() => setLoading(false));
  }, [apiFetch, subView, pmId]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return schedules.filter((pm) => {
      if (deptFilter !== 'ALL' && pm.departmentName !== deptFilter) return false;
      if (
        q &&
        !(
          (pm.assetName || '').toLowerCase().includes(q) ||
          pm.checklistTemplateId.toLowerCase().includes(q) ||
          pm.assignedTo.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [schedules, search, deptFilter]);

  const sortedList = useMemo(() => {
    const copy = [...filtered];
    copy.sort((a, b) => {
      let cmp = 0;
      if (sortField === 'dueDate') {
        cmp = new Date(a.nextDueAt).getTime() - new Date(b.nextDueAt).getTime();
      } else if (sortField === 'department') {
        cmp = (a.departmentName || '').localeCompare(b.departmentName || '');
      } else {
        const ra = a.assetCriticality ? CRITICALITY_RANK[a.assetCriticality] : 0;
        const rb = b.assetCriticality ? CRITICALITY_RANK[b.assetCriticality] : 0;
        cmp = ra - rb;
      }
      return sortAsc ? cmp : -cmp;
    });
    return copy;
  }, [filtered, sortField, sortAsc]);

  const overdueItems = useMemo(
    () =>
      filtered.filter((pm) => getPmUrgency(pm.nextDueAt, pm.status).urgency === 'OVERDUE'),
    [filtered]
  );

  const departments = Array.from(new Set(schedules.map((s) => s.departmentName).filter(Boolean))) as string[];

  const toggleSort = (field: SortField) => {
    if (sortField === field) setSortAsc((p) => !p);
    else {
      setSortField(field);
      setSortAsc(field !== 'criticality');
    }
  };

  const shiftMonth = (delta: number) => {
    setCalMonth((prev) => {
      const d = new Date(Date.UTC(prev.year, prev.month + delta, 1));
      return { year: d.getUTCFullYear(), month: d.getUTCMonth() };
    });
  };

  const calendarCells = useMemo(() => {
    const firstDay = new Date(Date.UTC(calMonth.year, calMonth.month, 1));
    const startWeekday = firstDay.getUTCDay();
    const daysInMonth = new Date(Date.UTC(calMonth.year, calMonth.month + 1, 0)).getUTCDate();

    const byDate = new Map<string, EnrichedPm[]>();
    for (const pm of filtered) {
      const key = pm.nextDueAt.slice(0, 10);
      const arr = byDate.get(key) ?? [];
      arr.push(pm);
      byDate.set(key, arr);
    }

    const cells: Array<{
      day: number | null;
      dateKey: string | null;
      items: EnrichedPm[];
    }> = [];

    for (let i = 0; i < startWeekday; i++) {
      cells.push({ day: null, dateKey: null, items: [] });
    }
    for (let d = 1; d <= daysInMonth; d++) {
      const mm = String(calMonth.month + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      const dateKey = `${calMonth.year}-${mm}-${dd}`;
      cells.push({
        day: d,
        dateKey,
        items: byDate.get(dateKey) ?? [],
      });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ day: null, dateKey: null, items: [] });
    }
    return cells;
  }, [calMonth, filtered]);

  const monthLabel = new Date(Date.UTC(calMonth.year, calMonth.month, 1)).toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
  const todayKey = new Date().toISOString().slice(0, 10);

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAssetId) return;
    await apiFetch('/pm-schedules', {
      method: 'POST',
      body: {
        assetId: newAssetId,
        triggerType: newTrigger,
        logicOperator: newOp,
        intervalDays: Number(newDays) || 90,
        intervalHours: Number(newHours) || null,
        nextDueAt: new Date(newDue).toISOString(),
        standardClause: 'NABH',
      },
    });
    navigate('/pm');
  };

  if (subView === 'execute' && pmId) {
    return <PmExecutionPage pmId={pmId} />;
  }

  if (subView === 'schedules') {
    return (
      <div className="mx-auto max-w-2xl space-y-5">
        <button
          type="button"
          onClick={() => navigate('/pm')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to PM Scheduler
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
            Configure Multi-Condition PM Trigger
          </h1>
          <form onSubmit={handleCreateSchedule} className="mt-5 space-y-4">
            <div>
              <label htmlFor="sched-asset" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Equipment
              </label>
              <select
                id="sched-asset"
                value={newAssetId}
                onChange={(e) => setNewAssetId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.serialNumber})
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="sched-trigger" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Trigger Type
                </label>
                <select
                  id="sched-trigger"
                  value={newTrigger}
                  onChange={(e) => setNewTrigger(e.target.value as PreventiveMaintenanceSchedule['triggerType'])}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="CALENDAR">Calendar</option>
                  <option value="RUN_HOURS">Run Hours</option>
                  <option value="USE_CYCLES">Use Cycles</option>
                  <option value="SENSOR_THRESHOLD">Sensor Threshold</option>
                  <option value="MULTI_CONDITION">Multi-Condition</option>
                </select>
              </div>
              <div>
                <label htmlFor="sched-op" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Logic Operator
                </label>
                <select
                  id="sched-op"
                  value={newOp}
                  onChange={(e) => setNewOp(e.target.value as 'AND' | 'OR')}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  <option value="OR">OR (First condition triggers)</option>
                  <option value="AND">AND (All conditions required)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="sched-days" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Interval (Days)
                </label>
                <input
                  id="sched-days"
                  type="number"
                  value={newDays}
                  onChange={(e) => setNewDays(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="sched-hrs" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Interval (Hours)
                </label>
                <input
                  id="sched-hrs"
                  type="number"
                  value={newHours}
                  onChange={(e) => setNewHours(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
              <div>
                <label htmlFor="sched-due" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Next Due Date
                </label>
                <input
                  id="sched-due"
                  type="date"
                  value={newDue}
                  onChange={(e) => setNewDue(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
              </div>
            </div>

            <button
              type="submit"
              className="w-full rounded-lg bg-[#1D9E75] py-2.5 text-sm font-semibold text-white hover:bg-[#178562]"
            >
              Save PM Schedule
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Preventive Maintenance Scheduler
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Calendar & multi-condition PM schedules with guided checklists and overdue clinical lockout
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('calendar')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                viewMode === 'calendar' ? 'bg-[#1D9E75] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Calendar className="h-3.5 w-3.5" />
              Calendar
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold ${
                viewMode === 'list' ? 'bg-[#1D9E75] text-white' : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <List className="h-3.5 w-3.5" />
              List
            </button>
          </div>

          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'sunmedx-pm-schedules.csv',
                ['ID', 'Asset', 'Checklist Code', 'Trigger', 'Next Due', 'Assignee', 'Status'],
                sortedList.map((p) => [
                  p.id,
                  p.assetName || p.assetId,
                  p.checklistTemplateId,
                  p.triggerType,
                  p.nextDueAt.slice(0, 10),
                  p.assignedTo,
                  p.status,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => navigate('/pm/schedules')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Schedule
          </button>
        </div>
      </div>

      {completedAssetName && (
        <div
          role="status"
          className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200"
        >
          <span className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#1D9E75]" />
            <span>
              PM execution signed off for <strong>{completedAssetName}</strong>. Next due date recalculated
              {unblockedAsset ? ' and clinical lockout lifted.' : '.'}
            </span>
          </span>
        </div>
      )}

      {/* Search & Department Filter */}
      <div className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:flex-row sm:items-center dark:border-slate-800 dark:bg-slate-900">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            aria-label="Search PM schedules"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search device name, checklist code, or technician..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
          />
        </div>
        <select
          aria-label="Filter by department"
          value={deptFilter}
          onChange={(e) => setDeptFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="ALL">All Departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>
              {d}
            </option>
          ))}
        </select>

        {viewMode === 'list' && (
          <div className="flex items-center gap-2">
            <label htmlFor="pm-sort-by" className="text-xs font-semibold text-slate-500 whitespace-nowrap">
              Sort by
            </label>
            <select
              id="pm-sort-by"
              value={sortField}
              onChange={(e) => {
                const next = e.target.value as SortField;
                setSortField(next);
                setSortAsc(next !== 'criticality');
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="dueDate">Due Date</option>
              <option value="department">Department</option>
              <option value="criticality">Device Criticality</option>
            </select>
          </div>
        )}
      </div>

      {loading ? (
        <SkeletonTable rows={6} cols={6} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No preventive maintenance schedules"
          description="Create a calendar or multi-condition PM trigger to track regulatory compliance."
          actionLabel="Add PM Schedule"
          onAction={() => navigate('/pm/schedules')}
        />
      ) : viewMode === 'calendar' ? (
        <div className="space-y-5">
          {/* Overdue Action Strip (ensures prior-month overdue PMs like Nov 12 are immediately actionable) */}
          {overdueItems.length > 0 && (
            <div className="rounded-xl border border-rose-200 bg-[#FEF2F2] p-4 dark:border-rose-800 dark:bg-rose-950/30">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-rose-800 dark:text-rose-200">
                  <AlertOctagon className="h-4 w-4 text-rose-600" />
                  Overdue Preventive Maintenance ({overdueItems.length}) — Immediate Action Required
                </div>
              </div>
              <div className="mt-3 grid grid-cols-1 gap-2.5 md:grid-cols-2">
                {overdueItems.map((pm) => {
                  const urg = getPmUrgency(pm.nextDueAt, pm.status);
                  return (
                    <button
                      key={pm.id}
                      type="button"
                      onClick={() => navigate(`/pm/${pm.id}`)}
                      className="flex items-center justify-between gap-3 rounded-lg border border-rose-300 bg-white p-3 text-left transition hover:border-rose-500 dark:border-rose-800 dark:bg-slate-900"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
                            {pm.assetName}
                          </span>
                          <TriggerTypeBadge triggerType={pm.triggerType} />
                        </div>
                        <p className="mt-1 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                          {pm.checklistTemplateId} · {pm.assignedTo} · Due {pm.nextDueAt.slice(0, 10)}
                        </p>
                      </div>
                      <span className="shrink-0 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-mono text-[11px] font-bold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                        {urg.countdownLabel}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Monthly Calendar Grid */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="Previous month"
                  onClick={() => shiftMonth(-1)}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <h2 className="min-w-[150px] text-center font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  {monthLabel}
                </h2>
                <button
                  type="button"
                  aria-label="Next month"
                  onClick={() => shiftMonth(1)}
                  className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const now = new Date();
                    setCalMonth({ year: now.getUTCFullYear(), month: now.getUTCMonth() });
                  }}
                  className="ml-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                >
                  Today
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-4 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-rose-700 dark:text-rose-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-600" />
                  Overdue
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-orange-700 dark:text-orange-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-orange-500" />
                  Due This Week
                </span>
                <span className="inline-flex items-center gap-1.5 font-medium text-emerald-700 dark:text-emerald-300">
                  <span className="h-2.5 w-2.5 rounded-full bg-[#1D9E75]" />
                  Upcoming
                </span>
              </div>
            </div>

            <div className="grid grid-cols-7 border-b border-slate-200 bg-slate-50/80 text-center text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              {WEEKDAYS.map((day) => (
                <div key={day} className="py-2">
                  {day}
                </div>
              ))}
            </div>

            <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800">
              {calendarCells.map((cell, idx) => {
                const isToday = cell.dateKey === todayKey;
                return (
                  <div
                    key={cell.dateKey ?? `empty-${idx}`}
                    className={`min-h-[116px] p-2 ${
                      cell.day === null
                        ? 'bg-slate-50/50 dark:bg-slate-900/40'
                        : isToday
                          ? 'bg-[#1D9E75]/5 dark:bg-[#1D9E75]/10'
                          : 'bg-white dark:bg-slate-900'
                    }`}
                  >
                    {cell.day !== null && (
                      <>
                        <div className="flex items-center justify-between">
                          <span
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full font-mono text-xs font-semibold tabular-nums ${
                              isToday
                                ? 'bg-[#1D9E75] text-white'
                                : 'text-slate-600 dark:text-slate-400'
                            }`}
                          >
                            {cell.day}
                          </span>
                          {cell.items.length > 0 && (
                            <span className="font-mono text-[10px] text-slate-400">
                              {cell.items.length} PM
                            </span>
                          )}
                        </div>

                        <div className="mt-1.5 space-y-1.5">
                          {cell.items.map((pm) => {
                            const urg = getPmUrgency(pm.nextDueAt, pm.status);
                            const style = URGENCY_CARD_STYLES[urg.urgency];
                            return (
                              <button
                                key={pm.id}
                                type="button"
                                onClick={() => navigate(`/pm/${pm.id}`)}
                                className={`block w-full rounded-md border p-1.5 text-left transition ${style.chip}`}
                              >
                                <div className="flex items-center gap-1">
                                  <span className={`h-2 w-2 shrink-0 rounded-full ${style.dot}`} />
                                  <span className="truncate text-[11px] font-bold">
                                    {pm.assetName}
                                  </span>
                                </div>
                                <div className="mt-0.5 flex items-center justify-between gap-1 font-mono text-[10px] opacity-85">
                                  <span className="truncate">{pm.checklistTemplateId}</span>
                                  <span className="shrink-0 font-semibold">{urg.countdownLabel}</span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">Device Name & Checklist</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('department')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Department <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('criticality')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Criticality <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Assigned Technician</th>
                  <th className="px-3 py-3 whitespace-nowrap">Trigger Type</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('dueDate')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Due Date <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Countdown</th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {sortedList.map((pm) => {
                  const urg = getPmUrgency(pm.nextDueAt, pm.status);
                  const style = URGENCY_CARD_STYLES[urg.urgency];
                  return (
                    <tr
                      key={pm.id}
                      onClick={() => navigate(`/pm/${pm.id}`)}
                      className={`cursor-pointer transition-colors ${
                        urg.urgency === 'OVERDUE'
                          ? 'bg-[#FEF2F2]/70 hover:bg-rose-100/60 dark:bg-rose-950/20'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {pm.assetName}
                        </div>
                        <div className="mt-0.5 font-mono text-xs text-slate-500">
                          {pm.checklistTemplateId} · {pm.standardClause}
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {pm.departmentName}
                      </td>
                      <td className="px-3 py-3">
                        {pm.assetCriticality && <CriticalityTag criticality={pm.assetCriticality} />}
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-700 dark:text-slate-300">
                        {pm.assignedTo}
                      </td>
                      <td className="px-3 py-3">
                        <TriggerTypeBadge triggerType={pm.triggerType} />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs tabular-nums whitespace-nowrap text-slate-700 dark:text-slate-300">
                        {pm.nextDueAt.slice(0, 10)}
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-semibold whitespace-nowrap ${style.badge}`}
                        >
                          <span className={`h-1.5 w-1.5 rounded-full ${style.dot}`} />
                          {urg.countdownLabel}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/pm/${pm.id}`);
                          }}
                          className="inline-flex items-center gap-1 rounded-lg bg-[#1D9E75] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#178562] whitespace-nowrap"
                        >
                          <ClipboardCheck className="h-3.5 w-3.5" />
                          Execute
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
