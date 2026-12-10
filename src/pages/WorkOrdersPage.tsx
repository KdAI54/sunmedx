import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  Download,
  Kanban,
  List,
  Plus,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  EmptyState,
  PriorityIndicator,
  SkeletonTable,
  SlaTimerBadge,
  WorkOrderTypeIcon,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { WorkOrder, WorkOrderStatus } from '../types/cmms';
import { getTechnicianInitials } from '../utils/cmmsRules';
import { downloadCsv } from '../utils/csvExport';

const KANBAN_COLUMNS: Array<{ status: WorkOrderStatus; title: string }> = [
  { status: 'OPEN', title: 'Open' },
  { status: 'ACKNOWLEDGED', title: 'Acknowledged' },
  { status: 'IN_PROGRESS', title: 'In Progress' },
  { status: 'PENDING_CAPA', title: 'Pending CAPA' },
  { status: 'CLOSED', title: 'Closed' },
];

export const WorkOrdersPage: React.FC = () => {
  const { apiFetch, navigate, user } = useAuth();
  const [workOrders, setWorkOrders] = useState<WorkOrder[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewMode, setViewMode] = useState<'kanban' | 'list'>('kanban');
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('ALL');
  const [techFilter, setTechFilter] = useState('ALL');
  const [assetTypeFilter, setAssetTypeFilter] = useState('ALL');
  const [draggedWoId, setDraggedWoId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<WorkOrderStatus | null>(null);
  const [gateError, setGateError] = useState<string | null>(null);
  const [capaModalWo, setCapaModalWo] = useState<WorkOrder | null>(null);

  const loadWorkOrders = () => {
    setLoading(true);
    apiFetch<WorkOrder[]>('/work-orders')
      .then(setWorkOrders)
      .catch((err) => setGateError(err instanceof Error ? err.message : 'Unable to load work orders.'))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadWorkOrders();
  }, [apiFetch]);

  const technicians = useMemo(() => {
    const names = new Set<string>();
    workOrders.forEach((w) => {
      if (w.assignedTo) names.add(w.assignedTo);
    });
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [workOrders]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return workOrders.filter((w) => {
      if (priorityFilter !== 'ALL' && w.priority !== priorityFilter) return false;
      if (techFilter !== 'ALL' && w.assignedTo !== techFilter) return false;
      if (assetTypeFilter !== 'ALL' && w.assetCriticality !== assetTypeFilter) return false;
      if (
        q &&
        !(
          w.id.toLowerCase().includes(q) ||
          (w.assetName || '').toLowerCase().includes(q) ||
          (w.assetSerial || '').toLowerCase().includes(q) ||
          w.faultDescription.toLowerCase().includes(q) ||
          w.assignedTo.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });
  }, [workOrders, search, priorityFilter, techFilter, assetTypeFilter]);

  const handleStatusMove = async (woId: string, targetStatus: WorkOrderStatus) => {
    setGateError(null);
    const wo = workOrders.find((w) => w.id === woId);
    if (!wo || wo.status === targetStatus) return;

    // Client-side immediate CAPA gate check when capa_required=true and no CAPA linked yet
    if (targetStatus === 'CLOSED' && wo.capaRequired && !wo.capaId) {
      setCapaModalWo(wo);
      return;
    }

    try {
      const updated =
        targetStatus === 'CLOSED'
          ? await apiFetch<WorkOrder>(`/work-orders/${woId}/close`, {
              method: 'POST',
              body: {},
              queueWhenOffline: true,
            })
          : await apiFetch<WorkOrder>(`/work-orders/${woId}`, {
              method: 'PUT',
              body: { status: targetStatus },
              queueWhenOffline: true,
            });
      setWorkOrders((prev) => prev.map((item) => (item.id === woId ? updated : item)));
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to move work order.';
      if (targetStatus === 'CLOSED' && wo.capaRequired) {
        setCapaModalWo(wo);
      } else {
        setGateError(msg);
      }
    }
  };

  const canCreate =
    user && ['BME_HEAD', 'BME_TECHNICIAN', 'HOSPITAL_ADMIN', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Work Orders & SLA Dispatch
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Drag cards across columns to transition status · Critical & Life-Support closures enforce CAPA completion
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 dark:border-slate-700 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setViewMode('kanban')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                viewMode === 'kanban'
                  ? 'bg-[#1D9E75] text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Kanban className="h-3.5 w-3.5" />
              Kanban
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold whitespace-nowrap ${
                viewMode === 'list'
                  ? 'bg-[#1D9E75] text-white'
                  : 'text-slate-600 dark:text-slate-300'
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
                'sunmedx-work-orders.csv',
                ['ID', 'Asset', 'Serial', 'Type', 'Priority', 'Status', 'Assigned To', 'SLA Deadline', 'CAPA Required'],
                filtered.map((w) => [
                  w.id,
                  w.assetName || w.assetId,
                  w.assetSerial || '',
                  w.type,
                  w.priority,
                  w.status,
                  w.assignedTo,
                  w.slaDeadline,
                  w.capaRequired,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>

          {canCreate && (
            <button
              type="button"
              onClick={() => navigate('/work-orders/new')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#178562] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              New Work Order
            </button>
          )}
        </div>
      </div>

      {/* Filter Bar */}
      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-3.5 sm:grid-cols-2 lg:grid-cols-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <label htmlFor="wo-search" className="sr-only">
            Search work orders
          </label>
          <input
            id="wo-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search WO ID, device, serial, or technician..."
            className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800"
          />
        </div>

        <select
          aria-label="Filter by priority"
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="ALL">All Priorities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>

        <select
          aria-label="Filter by assigned technician"
          value={techFilter}
          onChange={(e) => setTechFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="ALL">All Technicians</option>
          {technicians.map((name) => (
            <option key={name} value={name}>
              {name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by asset type"
          value={assetTypeFilter}
          onChange={(e) => setAssetTypeFilter(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
        >
          <option value="ALL">All Asset Types</option>
          <option value="LIFE_SUPPORT">Life Support</option>
          <option value="DIAGNOSTIC">Diagnostic</option>
          <option value="THERAPEUTIC">Therapeutic</option>
        </select>
      </div>

      {gateError && (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <div className="flex items-center gap-2">
            <AlertOctagon className="h-4 w-4 shrink-0 text-rose-600" />
            <span>{gateError}</span>
          </div>
          <button
            type="button"
            onClick={() => setGateError(null)}
            className="text-xs font-semibold underline"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <SkeletonTable rows={6} cols={5} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No work orders found"
          description="No corrective, preventive, or inspection work orders match the active filter."
          actionLabel={canCreate ? 'Log Work Order' : undefined}
          onAction={canCreate ? () => navigate('/work-orders/new') : undefined}
        />
      ) : viewMode === 'kanban' ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5">
          {KANBAN_COLUMNS.map((col) => {
            const colItems = filtered.filter((w) => w.status === col.status);
            const isDropTarget = dragOverCol === col.status;
            return (
              <div
                key={col.status}
                data-testid={`kanban-col-${col.status}`}
                onDragEnter={(e) => {
                  e.preventDefault();
                  setDragOverCol(col.status);
                }}
                onDragOver={(e) => {
                  e.preventDefault();
                  if (dragOverCol !== col.status) setDragOverCol(col.status);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDragOverCol(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const transferId = e.dataTransfer?.getData('text/plain');
                  const targetId = transferId || draggedWoId;
                  if (targetId) {
                    handleStatusMove(targetId, col.status);
                  }
                  setDraggedWoId(null);
                  setDragOverCol(null);
                }}
                className={`flex min-h-[420px] flex-col rounded-xl border p-2.5 transition-colors ${
                  isDropTarget
                    ? 'border-[#1D9E75] bg-emerald-50/50 dark:border-[#1D9E75] dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-slate-100/60 dark:border-slate-800 dark:bg-slate-900/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2 px-1 pb-3">
                  <h2 className="font-display text-xs font-bold tracking-tight text-slate-700 dark:text-slate-200">
                    {col.title}
                  </h2>
                  <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                    {colItems.length}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {colItems.length === 0 ? (
                    <div className="rounded-lg border border-dashed border-slate-300/80 px-3 py-6 text-center text-[11px] text-slate-400 dark:border-slate-700">
                      No work orders
                    </div>
                  ) : (
                    colItems.map((wo) => (
                      <div
                        key={wo.id}
                        data-testid={`wo-card-${wo.id}`}
                        draggable
                        onDragStart={(e) => {
                          setDraggedWoId(wo.id);
                          e.dataTransfer?.setData('text/plain', wo.id);
                        }}
                        onDragEnd={() => {
                          setDraggedWoId(null);
                          setDragOverCol(null);
                        }}
                        className="cursor-grab rounded-lg border border-slate-200 bg-white p-3 transition hover:border-[#1D9E75] active:cursor-grabbing dark:border-slate-800 dark:bg-slate-900"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold text-slate-500">
                            <WorkOrderTypeIcon type={wo.type} />
                            <span>{wo.id.toUpperCase()}</span>
                          </span>
                          <PriorityIndicator priority={wo.priority} />
                        </div>

                        <button
                          type="button"
                          onClick={() => navigate(`/work-orders/${wo.id}`)}
                          className="mt-1.5 block text-left text-xs font-semibold leading-snug text-slate-900 hover:text-[#1D9E75] dark:text-slate-100"
                        >
                          {wo.assetName}
                        </button>
                        {wo.assetSerial && (
                          <p className="mt-0.5 font-mono text-[10px] text-slate-400">
                            {wo.assetSerial}
                          </p>
                        )}

                        <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-400">
                          {wo.faultDescription}
                        </p>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-1.5 border-t border-slate-100 pt-2 dark:border-slate-800">
                          <SlaTimerBadge
                            reportedAt={wo.reportedAt}
                            slaDeadline={wo.slaDeadline}
                            status={wo.status}
                            escalationLevel={wo.escalationLevel}
                          />
                          {wo.capaRequired && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-700 whitespace-nowrap dark:text-amber-400">
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                              {wo.capaId ? 'CAPA Ready' : 'CAPA Gate'}
                            </span>
                          )}
                        </div>

                        <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              aria-hidden="true"
                              className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-emerald-100 font-mono text-[10px] font-bold text-[#157557] dark:bg-emerald-950/70 dark:text-emerald-300"
                            >
                              {getTechnicianInitials(wo.assignedTo)}
                            </span>
                            <span className="truncate font-medium text-slate-600 dark:text-slate-300">
                              {wo.assignedTo}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => navigate(`/work-orders/${wo.id}`)}
                            className="shrink-0 font-semibold text-[#1D9E75] hover:underline"
                          >
                            Open
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3">Work Order</th>
                  <th className="px-4 py-3">Equipment</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">SLA Countdown</th>
                  <th className="px-4 py-3">Assignee</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((wo) => (
                  <tr key={wo.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => navigate(`/work-orders/${wo.id}`)}
                        className="font-mono text-xs font-bold text-[#1D9E75] hover:underline"
                      >
                        {wo.id.toUpperCase()}
                      </button>
                      <div className="text-xs text-slate-500">{wo.type}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900 dark:text-slate-100">{wo.assetName}</div>
                      <div className="line-clamp-1 text-xs text-slate-500">{wo.faultDescription}</div>
                    </td>
                    <td className="px-4 py-3">
                      <PriorityIndicator priority={wo.priority} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{wo.status}</td>
                    <td className="px-4 py-3">
                      <SlaTimerBadge
                        reportedAt={wo.reportedAt}
                        slaDeadline={wo.slaDeadline}
                        status={wo.status}
                        escalationLevel={wo.escalationLevel}
                      />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">{wo.assignedTo}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {capaModalWo && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="capa-gate-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
        >
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-600 dark:bg-rose-950/60 dark:text-rose-400">
                  <ShieldAlert className="h-5 w-5" />
                </div>
                <div>
                  <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                    CAPA Closure Gate · {capaModalWo.id.toUpperCase()}
                  </p>
                  <h2
                    id="capa-gate-modal-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    {capaModalWo.assetName}
                  </h2>
                </div>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setCapaModalWo(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-4 rounded-lg border border-rose-200 bg-rose-50/70 px-3.5 py-3 text-sm leading-relaxed text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
              This work order requires CAPA closure before it can be marked complete. Life Support devices require documented root cause analysis.
            </p>

            <div className="mt-5 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setCapaModalWo(null)}
                className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const targetId = capaModalWo.id;
                  setCapaModalWo(null);
                  navigate(`/work-orders/${targetId}#capa-section`);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
              >
                Complete CAPA →
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
