import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Mail,
  MessageSquare,
  Phone,
  PhoneCall,
  Plus,
  QrCode,
  Search,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { EmptyState, SkeletonTable } from '../components/ClinicalBadges';
import { LogNewCallModal } from '../components/LogNewCallModal';
import { useAuth } from '../context/AuthContext';
import type {
  CallChannel,
  CallLog,
  CallLogListResponse,
  CallLogStatus,
  CallPriority,
} from '../types/cmms';
import { buildCallLogRegisterPdf } from '../utils/callLogRegisterPdf';
import { evaluateCallLogSla, formatCallResponseDuration } from '../utils/cmmsRules';
import { downloadCsv } from '../utils/csvExport';

export const CallPriorityBadge: React.FC<{ priority: CallPriority }> = ({ priority }) => {
  if (priority === 'Critical') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-rose-200 bg-rose-50 px-2 py-0.5 text-[11px] font-semibold text-rose-700 whitespace-nowrap dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
        <AlertOctagon className="h-3 w-3 shrink-0" />
        Critical
      </span>
    );
  }
  if (priority === 'High') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-orange-200 bg-orange-50 px-2 py-0.5 text-[11px] font-semibold text-orange-700 whitespace-nowrap dark:border-orange-900 dark:bg-orange-950/60 dark:text-orange-300">
        <AlertTriangle className="h-3 w-3 shrink-0" />
        High
      </span>
    );
  }
  if (priority === 'Medium') {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-blue-200 bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700 whitespace-nowrap dark:border-blue-900 dark:bg-blue-950/60 dark:text-blue-300">
        Medium
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-slate-200 bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
      Low
    </span>
  );
};

export const CallStatusBadge: React.FC<{ status: CallLogStatus }> = ({ status }) => {
  switch (status) {
    case 'New':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#D9232E] whitespace-nowrap dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
          <span className="h-1.5 w-1.5 rounded-full bg-[#D9232E]" />
          New
        </span>
      );
    case 'Acknowledged':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-semibold text-amber-700 whitespace-nowrap dark:border-amber-900 dark:bg-amber-950/60 dark:text-amber-300">
          <UserCheck className="h-3 w-3 shrink-0" />
          Acknowledged
        </span>
      );
    case 'Converted to WO':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2.5 py-0.5 text-[11px] font-semibold text-[#211D70] whitespace-nowrap dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
          <Wrench className="h-3 w-3 shrink-0" />
          Converted to WO
        </span>
      );
    case 'Resolved at Call':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 whitespace-nowrap dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
          <CheckCircle2 className="h-3 w-3 shrink-0" />
          Resolved at Call
        </span>
      );
    case 'Closed':
      return (
        <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
          Closed
        </span>
      );
  }
};

export const CallResponseTimer: React.FC<{ call: CallLog; nowMs: number }> = ({ call, nowMs }) => {
  const evalRes = evaluateCallLogSla(
    call.receivedAt,
    call.priority,
    call.status,
    call.acknowledgedAt,
    nowMs
  );

  if (call.status !== 'New') {
    return (
      <div className="space-y-0.5">
        <span
          className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${
            evalRes.breached
              ? 'font-semibold text-[#D9232E] dark:text-rose-400'
              : 'font-medium text-emerald-700 dark:text-emerald-400'
          }`}
        >
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
          <span>{evalRes.label}</span>
        </span>
        {call.escalationLevel > 0 && (
          <p className="font-mono text-[10px] font-semibold text-[#D9232E] dark:text-rose-400">
            Escalation L{call.escalationLevel}
          </p>
        )}
      </div>
    );
  }

  const tone =
    evalRes.tier === 'BREACHED'
      ? 'text-[#D9232E] font-bold dark:text-rose-400'
      : evalRes.tier === 'WARNING_50'
        ? 'text-amber-600 font-semibold dark:text-amber-400'
        : 'text-slate-700 font-medium dark:text-slate-200';

  return (
    <div className="space-y-0.5">
      <span className={`inline-flex items-center gap-1 font-mono text-xs tabular-nums ${tone}`}>
        <Clock className="h-3.5 w-3.5 shrink-0" />
        <span>{evalRes.label}</span>
      </span>
      {call.escalationLevel > 0 && (
        <p className="font-mono text-[10px] font-bold text-[#D9232E] dark:text-rose-400">
          Escalated L{call.escalationLevel}
        </p>
      )}
    </div>
  );
};

function renderChannelIcon(channel: CallChannel) {
  switch (channel) {
    case 'Phone':
      return <Phone className="h-3 w-3 shrink-0 text-[#211D70] dark:text-indigo-300" />;
    case 'WhatsApp':
      return <MessageSquare className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />;
    case 'QR Scan':
      return <QrCode className="h-3 w-3 shrink-0 text-amber-600 dark:text-amber-400" />;
    case 'Email':
      return <Mail className="h-3 w-3 shrink-0 text-blue-600 dark:text-blue-400" />;
    default:
      return <UserCheck className="h-3 w-3 shrink-0 text-slate-500" />;
  }
}

export const CallLogPage: React.FC = () => {
  const { apiFetch, navigate, user, route, activeBranding } = useAuth();

  const [items, setItems] = useState<CallLog[]>([]);
  const [summary, setSummary] = useState<CallLogListResponse['summary']>({
    totalCalls: 0,
    openCalls: 0,
    unacknowledgedCount: 0,
    avgResponseMinutes: null,
    callsToday: 0,
    convertedToWoPct: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [acknowledgingId, setAcknowledgingId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [priorityFilter, setPriorityFilter] = useState<string>('ALL');
  const [deptFilter, setDeptFilter] = useState<string>('ALL');
  const [channelFilter, setChannelFilter] = useState<string>('ALL');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');

  // Modal state (supports ?new=1&assetId=...)
  const [newModalOpen, setNewModalOpen] = useState(false);
  const [preselectedAssetId, setPreselectedAssetId] = useState<string | undefined>(undefined);

  // Live timer ticker for New calls (every 15s)
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(timer);
  }, []);

  const canWrite = Boolean(user && ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'].includes(user.role));

  useEffect(() => {
    const queryStr = route.includes('?') ? route.split('?')[1] : '';
    const params = new URLSearchParams(queryStr);
    if (params.get('new') === '1' && canWrite) {
      setPreselectedAssetId(params.get('assetId') || undefined);
      setNewModalOpen(true);
    }
  }, [route, canWrite]);

  const loadCalls = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<CallLogListResponse>('/call-logs', { bypassCache: true });
      setItems(res.items);
      setSummary(res.summary);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load Call Log & Complaint Register.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadCalls(false);
  }, [apiFetch]);

  const departments = useMemo(() => {
    const set = new Set<string>();
    items.forEach((c) => {
      if (c.callerDepartment) set.add(c.callerDepartment);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((cl) => {
      if (statusFilter !== 'ALL' && cl.status !== statusFilter) return false;
      if (priorityFilter !== 'ALL' && cl.priority !== priorityFilter) return false;
      if (deptFilter !== 'ALL' && cl.callerDepartment !== deptFilter) return false;
      if (channelFilter !== 'ALL' && cl.channel !== channelFilter) return false;
      if (fromDate && cl.receivedAt.slice(0, 10) < fromDate) return false;
      if (toDate && cl.receivedAt.slice(0, 10) > toDate) return false;
      if (q) {
        const hay = `${cl.id} ${cl.callerName} ${cl.callerDepartment} ${cl.assetName || ''} ${cl.assetSerial || ''} ${cl.assetFreeText || ''} ${cl.complaintDescription}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, search, statusFilter, priorityFilter, deptFilter, channelFilter, fromDate, toDate]);

  const handleQuickAcknowledge = async (callId: string) => {
    if (!canWrite) return;
    setAcknowledgingId(callId);
    setError(null);
    try {
      await apiFetch(`/call-logs/${callId}/acknowledge`, { method: 'POST', body: {} });
      window.dispatchEvent(new Event('sunmedx:call-logs-updated'));
      await loadCalls(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge call.');
    } finally {
      setAcknowledgingId(null);
    }
  };

  const handleExportCsv = () => {
    downloadCsv(
      `sunmedx-call-log-register-${new Date().toISOString().slice(0, 10)}.csv`,
      [
        'CL ID',
        'Date & Time',
        'Caller',
        'Department',
        'Phone',
        'Channel',
        'Device & Serial',
        'Category',
        'Priority',
        'Status',
        'Complaint',
        'Action Taken',
        'WO Reference',
        'Response Time (min)',
        'Closure Date',
      ],
      filtered.map((cl) => [
        cl.id,
        cl.receivedAt,
        cl.callerName,
        cl.callerDepartment,
        cl.callerPhone || '',
        cl.channel,
        cl.assetName ? `${cl.assetName} (${cl.assetSerial || ''})` : cl.assetFreeText || '',
        cl.complaintCategory,
        cl.priority,
        cl.status,
        cl.complaintDescription,
        cl.resolutionNote || (cl.acknowledgedBy ? `Ack by ${cl.acknowledgedBy}` : 'Pending'),
        cl.linkedWorkOrderId ? cl.linkedWorkOrderId.toUpperCase() : '',
        cl.responseTimeMinutes ?? '',
        cl.closedAt ? cl.closedAt.slice(0, 10) : '',
      ])
    );
  };

  const handleExportPdf = async () => {
    setExportingPdf(true);
    try {
      const hospName = activeBranding?.brandName || 'SunMedX Flagship Medical Center (SMX-MUM-01)';
      await buildCallLogRegisterPdf(filtered, hospName);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate NABH Complaint Register PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const resetFilters = () => {
    setSearch('');
    setStatusFilter('ALL');
    setPriorityFilter('ALL');
    setDeptFilter('ALL');
    setChannelFilter('ALL');
    setFromDate('');
    setToDate('');
  };

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#1A1759] dark:text-slate-100">
            Call Log &amp; Complaint Register
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Hospital breakdown call intake, live SLA response tracking &amp; NABH equipment complaint register
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-200 dark:hover:bg-[#1E234B]"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>

          <button
            type="button"
            onClick={() => void handleExportPdf()}
            disabled={exportingPdf || filtered.length === 0}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#211D70] hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap dark:border-[#24284A] dark:bg-[#141836] dark:text-indigo-200 dark:hover:bg-[#1E234B]"
          >
            <FileText className="h-3.5 w-3.5" />
            {exportingPdf ? 'Generating PDF...' : 'Export Register PDF'}
          </button>

          {canWrite && (
            <button
              type="button"
              onClick={() => {
                setPreselectedAssetId(undefined);
                setNewModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:bg-[#B91C1C] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Log New Call
            </button>
          )}
        </div>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      {/* 5 KPI Cards */}
      <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 lg:grid-cols-5">
        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#24284A] dark:bg-[#141836]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Open Calls</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1A1759] tabular-nums dark:text-white">
            {summary.openCalls}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
            New + Acknowledged ({summary.totalCalls} total)
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#24284A] dark:bg-[#141836]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Unacknowledged</p>
          <p
            className={`mt-1.5 font-mono text-2xl font-bold tabular-nums ${
              summary.unacknowledgedCount > 0
                ? 'text-[#D9232E] dark:text-rose-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {summary.unacknowledgedCount}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Awaiting first response</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#24284A] dark:bg-[#141836]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Avg Response Time</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#211D70] tabular-nums dark:text-indigo-200">
            {formatCallResponseDuration(summary.avgResponseMinutes)}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Time to BME acknowledge</p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#24284A] dark:bg-[#141836]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Calls Today</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1A1759] tabular-nums dark:text-white">
            {summary.callsToday}
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Logged since midnight UTC</p>
        </div>

        <div className="col-span-2 rounded-xl border border-slate-200 bg-white p-4 sm:col-span-1 dark:border-[#24284A] dark:bg-[#141836]">
          <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">Converted to WO %</p>
          <p className="mt-1.5 font-mono text-2xl font-bold text-[#1D9E75] tabular-nums dark:text-emerald-400">
            {summary.convertedToWoPct}%
          </p>
          <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Escalated to Work Order</p>
        </div>
      </div>

      {/* Filters & Search */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 dark:border-[#24284A] dark:bg-[#141836]">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-7">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <label htmlFor="call-log-search" className="sr-only">
              Search call logs
            </label>
            <input
              id="call-log-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search caller, device, serial, or CL ID..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
            />
          </div>

          <select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
          >
            <option value="ALL">All Statuses</option>
            <option value="New">New</option>
            <option value="Acknowledged">Acknowledged</option>
            <option value="Converted to WO">Converted to WO</option>
            <option value="Resolved at Call">Resolved at Call</option>
            <option value="Closed">Closed</option>
          </select>

          <select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
          >
            <option value="ALL">All Priorities</option>
            <option value="Critical">Critical (4h)</option>
            <option value="High">High (12h)</option>
            <option value="Medium">Medium (24h)</option>
            <option value="Low">Low (72h)</option>
          </select>

          <select
            aria-label="Filter by department"
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
          >
            <option value="ALL">All Departments</option>
            {departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>

          <select
            aria-label="Filter by channel"
            value={channelFilter}
            onChange={(e) => setChannelFilter(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
          >
            <option value="ALL">All Channels</option>
            <option value="Phone">Phone</option>
            <option value="WhatsApp">WhatsApp</option>
            <option value="Walk-in">Walk-in</option>
            <option value="QR Scan">QR Scan</option>
            <option value="Email">Email</option>
          </select>

          <div className="flex items-center gap-1.5">
            <input
              type="date"
              aria-label="From date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-[11px] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
            />
            <input
              type="date"
              aria-label="To date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-[11px] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
            />
          </div>
        </div>
      </div>

      {/* Table */}
      {loading ? (
        <SkeletonTable rows={8} cols={9} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No calls logged yet"
          description={
            items.length === 0
              ? 'Log a breakdown or equipment complaint call to start tracking response SLAs and NABH compliance.'
              : 'No call log records match your active search and filters.'
          }
          actionLabel={items.length === 0 && canWrite ? 'Log New Call' : 'Clear Filters'}
          onAction={() => {
            if (items.length === 0 && canWrite) setNewModalOpen(true);
            else resetFilters();
          }}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-[#211D70] text-[11px] font-semibold text-white">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">CL ID</th>
                  <th className="px-4 py-3 whitespace-nowrap">Received</th>
                  <th className="px-4 py-3">Caller &amp; Dept</th>
                  <th className="px-4 py-3">Device</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap">Response Time</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                {filtered.map((cl) => (
                  <tr
                    key={cl.id}
                    className={`even:bg-[#F7F8FC]/60 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40 dark:hover:bg-[#1E234B]/60 ${
                      cl.status === 'New' && cl.priority === 'Critical'
                        ? 'bg-rose-50/50 dark:bg-rose-950/20'
                        : ''
                    }`}
                  >
                    <td className="px-4 py-3 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => navigate(`/call-log/${cl.id}`)}
                        className="font-mono font-bold text-[#211D70] hover:text-[#D9232E] hover:underline dark:text-amber-400"
                      >
                        {cl.id}
                      </button>
                      <div className="mt-0.5 flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                        {renderChannelIcon(cl.channel)}
                        <span>{cl.channel}</span>
                      </div>
                    </td>

                    <td className="px-4 py-3 font-mono text-[11px] text-slate-600 whitespace-nowrap dark:text-slate-300">
                      <div>{new Date(cl.receivedAt).toLocaleDateString()}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(cl.receivedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </div>
                    </td>

                    <td className="px-4 py-3">
                      <div className="font-semibold text-[#1A1759] dark:text-slate-100">
                        {cl.callerName}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {cl.callerDepartment}
                        {cl.callerPhone ? ` · ${cl.callerPhone}` : ''}
                      </div>
                    </td>

                    <td className="px-4 py-3 max-w-[220px]">
                      {cl.assetId ? (
                        <button
                          type="button"
                          onClick={() => navigate(`/assets/${cl.assetId}`)}
                          className="truncate text-left font-semibold text-[#1A1759] hover:text-[#D9232E] dark:text-slate-100"
                        >
                          {cl.assetName || cl.assetId}
                        </button>
                      ) : (
                        <span className="font-semibold text-slate-700 dark:text-slate-200">
                          {cl.assetFreeText || 'Unregistered Device'}
                        </span>
                      )}
                      <div className="truncate font-mono text-[10px] text-slate-400">
                        {cl.assetSerial ? `SN: ${cl.assetSerial}` : 'Free-text entry'}
                        {cl.assetStatus === 'CLINICALLY_BLOCKED' && (
                          <span className="ml-1.5 font-bold text-[#D9232E]">· BLOCKED</span>
                        )}
                      </div>
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap text-slate-700 dark:text-slate-200">
                      <div>{cl.complaintCategory}</div>
                      {cl.linkedWorkOrderId && (
                        <button
                          type="button"
                          onClick={() => navigate(`/work-orders/${cl.linkedWorkOrderId}`)}
                          className="font-mono text-[10px] font-bold text-[#211D70] hover:underline dark:text-indigo-300"
                        >
                          WO: {cl.linkedWorkOrderId.toUpperCase()}
                        </button>
                      )}
                    </td>

                    <td className="px-4 py-3">
                      <CallPriorityBadge priority={cl.priority} />
                    </td>

                    <td className="px-4 py-3">
                      <CallStatusBadge status={cl.status} />
                    </td>

                    <td className="px-4 py-3 whitespace-nowrap">
                      <CallResponseTimer call={cl} nowMs={nowMs} />
                    </td>

                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {canWrite && cl.status === 'New' && (
                          <button
                            type="button"
                            disabled={acknowledgingId === cl.id}
                            onClick={() => void handleQuickAcknowledge(cl.id)}
                            className="rounded-md bg-[#211D70] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#181454] disabled:opacity-50"
                          >
                            {acknowledgingId === cl.id ? '...' : 'Acknowledge'}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => navigate(`/call-log/${cl.id}`)}
                          className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0D1025] dark:text-slate-200"
                        >
                          <PhoneCall className="h-3 w-3" />
                          Open
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <LogNewCallModal
        isOpen={newModalOpen}
        onClose={() => setNewModalOpen(false)}
        preselectedAssetId={preselectedAssetId}
        onCreated={(created) => {
          setNewModalOpen(false);
          void loadCalls(true);
          navigate(`/call-log/${created.id}`);
        }}
      />
    </div>
  );
};
