import React, { useCallback, useEffect, useState } from 'react';
import {
  Building2,
  Inbox,
  Mail,
  MessageSquarePlus,
  Phone,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  UserCheck,
} from 'lucide-react';
import { SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type {
  DemoLead,
  EmailAlertStatus,
  LeadDetailResponse,
  LeadNote,
  LeadStatus,
  LeadsListResponse,
  LeadsSummary,
  UserRole,
} from '../types/cmms';

const STATUS_TABS: Array<{ value: 'ALL' | LeadStatus; label: string }> = [
  { value: 'ALL', label: 'All Leads' },
  { value: 'NEW', label: 'New' },
  { value: 'CONTACTED', label: 'Contacted' },
  { value: 'QUALIFIED', label: 'Qualified' },
  { value: 'DEMO_SCHEDULED', label: 'Scheduled' },
  { value: 'CLOSED_WON', label: 'Closed Won' },
  { value: 'ARCHIVED', label: 'Archived' },
];

const STATUS_STYLE: Record<LeadStatus, string> = {
  NEW: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900 dark:bg-blue-950/50 dark:text-blue-300',
  CONTACTED:
    'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300',
  QUALIFIED:
    'border-violet-200 bg-violet-50 text-violet-700 dark:border-violet-900 dark:bg-violet-950/50 dark:text-violet-300',
  DEMO_SCHEDULED:
    'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300',
  CLOSED_WON:
    'border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-900 dark:bg-teal-950/50 dark:text-teal-300',
  ARCHIVED:
    'border-slate-200 bg-slate-100 text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300',
};

const EMAIL_STATUS_LABEL: Record<EmailAlertStatus, { label: string; className: string }> = {
  SENT: {
    label: 'Email Sent',
    className: 'text-emerald-700 dark:text-emerald-400',
  },
  PENDING: {
    label: 'Dispatching',
    className: 'text-amber-600 dark:text-amber-400',
  },
  FAILED: {
    label: 'Delivery Failed',
    className: 'text-[#D9232E] dark:text-rose-400',
  },
  SKIPPED_UNCONFIGURED: {
    label: 'Inbox Only',
    className: 'text-slate-500 dark:text-slate-400',
  },
};

const ROLE_FILTER_OPTIONS = [
  { value: 'ALL', label: 'All Visitor Roles' },
  { value: 'BME_HEAD', label: 'Biomedical Eng. Head' },
  { value: 'BIOMEDICAL_ENGINEER', label: 'Biomedical Engineer' },
  { value: 'HOSPITAL_ADMIN', label: 'Hospital Admin' },
  { value: 'QUALITY_COMPLIANCE', label: 'Quality & Compliance' },
  { value: 'CLINICAL_OPS', label: 'Clinical Operations' },
  { value: 'VENDOR_PARTNER', label: 'Vendor Partner' },
  { value: 'IT_SECURITY', label: 'Healthcare IT & Security' },
];

function formatCode(val: string): string {
  return val
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

interface DirectoryStaff {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

interface LeadsInboxPageProps {
  onConvertLead?: (lead: DemoLead) => void;
  refreshToken?: number;
}

export const LeadsInboxPage: React.FC<LeadsInboxPageProps> = ({ onConvertLead, refreshToken = 0 }) => {
  const { apiFetch, route, navigate, user } = useAuth();
  const [leads, setLeads] = useState<DemoLead[]>([]);
  const [summary, setSummary] = useState<LeadsSummary>({
    total: 0,
    newCount: 0,
    qualifiedOrScheduledCount: 0,
    emailsSentCount: 0,
    emailConfigured: false,
  });
  const [staffDirectory, setStaffDirectory] = useState<DirectoryStaff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<'ALL' | LeadStatus>('ALL');
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');

  const [selectedLeadId, setSelectedLeadId] = useState<string | null>(null);
  const [selectedLead, setSelectedLead] = useState<DemoLead | null>(null);
  const [timeline, setTimeline] = useState<LeadNote[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const [noteInput, setNoteInput] = useState('');
  const [savingPatch, setSavingPatch] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [retryingEmail, setRetryingEmail] = useState(false);
  const [actionFeedback, setActionFeedback] = useState<string | null>(null);

  // Sync deep-link ?selected=demo-xxxx if launched from header notification
  useEffect(() => {
    const qIdx = route.indexOf('?');
    if (qIdx >= 0) {
      const params = new URLSearchParams(route.slice(qIdx + 1));
      const requestedId = params.get('selected');
      if (requestedId) {
        setSelectedLeadId(requestedId);
      }
    }
  }, [route]);

  const loadLeads = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (statusFilter !== 'ALL') params.set('status', statusFilter);
      if (roleFilter !== 'ALL') params.set('role', roleFilter);
      if (searchQuery.trim()) params.set('search', searchQuery.trim());
      const queryStr = params.toString() ? `?${params.toString()}` : '';
      const res = await apiFetch<LeadsListResponse>(`/demo-requests${queryStr}`);
      setLeads(res.items);
      setSummary(res.summary);
      setSelectedLeadId((prev) => {
        if (prev && res.items.some((item) => item.id === prev)) return prev;
        return res.items[0]?.id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load inbound leads.');
    } finally {
      setLoading(false);
    }
  }, [apiFetch, statusFilter, roleFilter, searchQuery]);

  useEffect(() => {
    loadLeads();
  }, [loadLeads, refreshToken]);

  useEffect(() => {
    apiFetch<DirectoryStaff[]>('/users/directory')
      .then(setStaffDirectory)
      .catch(() => {});
  }, [apiFetch]);

  const loadDetail = useCallback(
    async (id: string) => {
      setDetailLoading(true);
      try {
        const res = await apiFetch<LeadDetailResponse>(`/demo-requests/${encodeURIComponent(id)}`);
        setSelectedLead(res.lead);
        setTimeline(res.timeline);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Failed to load lead timeline.');
      } finally {
        setDetailLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    if (selectedLeadId) {
      loadDetail(selectedLeadId);
    } else {
      setSelectedLead(null);
      setTimeline([]);
    }
  }, [selectedLeadId, loadDetail]);

  const handleUpdateLead = async (patch: { status?: LeadStatus; assignedTo?: string }) => {
    if (!selectedLead) return;
    setSavingPatch(true);
    setActionFeedback(null);
    try {
      const res = await apiFetch<LeadDetailResponse>(
        `/demo-requests/${encodeURIComponent(selectedLead.id)}`,
        {
          method: 'PATCH',
          body: patch,
        }
      );
      setSelectedLead(res.lead);
      setTimeline(res.timeline);
      setLeads((prev) => prev.map((item) => (item.id === res.lead.id ? res.lead : item)));
      loadLeads();
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Failed to update lead.');
    } finally {
      setSavingPatch(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLead || !noteInput.trim()) return;
    setSavingNote(true);
    setActionFeedback(null);
    try {
      const created = await apiFetch<LeadNote>(
        `/demo-requests/${encodeURIComponent(selectedLead.id)}/notes`,
        {
          method: 'POST',
          body: { body: noteInput.trim() },
        }
      );
      setTimeline((prev) => [created, ...prev]);
      setNoteInput('');
      setLeads((prev) =>
        prev.map((item) =>
          item.id === selectedLead.id ? { ...item, noteCount: item.noteCount + 1 } : item
        )
      );
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Unable to save follow-up note.');
    } finally {
      setSavingNote(false);
    }
  };

  const handleResendAlert = async () => {
    if (!selectedLead) return;
    setRetryingEmail(true);
    setActionFeedback(null);
    try {
      const res = await apiFetch<LeadDetailResponse>(
        `/demo-requests/${encodeURIComponent(selectedLead.id)}/resend-alert`,
        { method: 'POST' }
      );
      setSelectedLead(res.lead);
      setTimeline(res.timeline);
      setLeads((prev) => prev.map((item) => (item.id === res.lead.id ? res.lead : item)));
      setActionFeedback(
        res.lead.emailStatus === 'SENT'
          ? 'Email alert dispatched successfully.'
          : res.lead.emailError || 'Email alert checked.'
      );
    } catch (err) {
      setActionFeedback(err instanceof Error ? err.message : 'Unable to resend email alert.');
    } finally {
      setRetryingEmail(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
            Inbound Lead Inbox & Pipeline
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Track landing page Book a Demo inquiries, pipeline stages, email alerts, and follow-up notes
          </p>
        </div>

        <button
          type="button"
          onClick={loadLeads}
          disabled={loading}
          className="inline-flex items-center gap-1.5 self-start rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-[#211D70] hover:bg-slate-50 disabled:opacity-60 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-200 dark:hover:bg-[#1E234B]"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh Inbox</span>
        </button>
      </div>

      {/* Top KPI Summary Strip */}
      <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 dark:divide-[#24284A] dark:border-[#24284A] dark:bg-[#141836]">
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Total Captured Leads</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#211D70] dark:text-white">
            {summary.total}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">New Uncontacted</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
            {summary.newCount}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Qualified / Scheduled</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
            {summary.qualifiedOrScheduledCount}
          </p>
        </div>
        <div className="p-4 sm:p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Email Alerts Sent</p>
          <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#1A1759] dark:text-[#FBBF24]">
            {summary.emailsSentCount}
          </p>
        </div>
      </div>

      {/* Email Transport Guidance Notice when server secrets aren't configured */}
      {!summary.emailConfigured && (
        <div className="flex flex-col gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-xs text-amber-900 sm:flex-row sm:items-center sm:justify-between dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2.5">
            <Mail className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
            <span>
              In-app capture is active. To send instant email alerts when visitors submit the landing
              page form, set <span className="font-mono font-semibold">BREVO_API_KEY</span> (or{' '}
              <span className="font-mono font-semibold">RESEND_API_KEY</span>),{' '}
              <span className="font-mono font-semibold">LEAD_ALERT_FROM_EMAIL</span>, and{' '}
              <span className="font-mono font-semibold">LEAD_ALERT_TO_EMAIL</span> in your server
              environment variables.
            </span>
          </div>
          <button
            type="button"
            onClick={() => navigate('/api-docs')}
            className="shrink-0 font-semibold text-[#211D70] underline hover:text-[#D9232E] dark:text-amber-300"
          >
            View Endpoint Spec
          </button>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-[#24284A] dark:bg-[#141836]">
          {STATUS_TABS.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => setStatusFilter(tab.value)}
              className={`whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                statusFilter === tab.value
                  ? 'bg-[#211D70] text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1E234B]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
          <select
            aria-label="Filter leads by visitor role"
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-200"
          >
            {ROLE_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search hospital, contact, or email..."
              className="w-full rounded-md border border-slate-200 bg-white py-2 pl-8 pr-3 text-xs text-[#1A1759] outline-none focus:border-[#211D70] sm:w-64 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-100"
            />
          </div>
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

      {/* Split Workspace: Table Left + Detail & Notes Right */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-7">
          {loading ? (
            <div className="p-4">
              <SkeletonTable rows={6} cols={4} />
            </div>
          ) : leads.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
              <Inbox className="h-10 w-10 text-slate-300 dark:text-slate-600" />
              <h2 className="mt-3 font-display text-base font-bold text-[#211D70] dark:text-white">
                No matching leads yet
              </h2>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Submissions from the Book a Demo and Contact form on the public landing page appear
                here immediately for triage and follow-up.
              </p>
              {(statusFilter !== 'ALL' || roleFilter !== 'ALL' || searchQuery.trim()) && (
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter('ALL');
                    setRoleFilter('ALL');
                    setSearchQuery('');
                  }}
                  className="mt-4 rounded-md border border-slate-200 px-3.5 py-1.5 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-200 dark:hover:bg-[#1E234B]"
                >
                  Clear Active Filters
                </button>
              )}
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[600px] border-collapse text-left text-xs">
                <thead>
                  <tr className="bg-[#211D70] text-white">
                    <th className="px-4 py-3 font-semibold">Contact & Organization</th>
                    <th className="px-3 py-3 font-semibold">Role / Track</th>
                    <th className="px-3 py-3 font-semibold">Stage</th>
                    <th className="px-3 py-3 font-semibold">Alert</th>
                    <th className="px-4 py-3 text-right font-semibold">Received</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                  {leads.map((lead) => {
                    const selected = lead.id === selectedLeadId;
                    const emailMeta = EMAIL_STATUS_LABEL[lead.emailStatus] || EMAIL_STATUS_LABEL.SKIPPED_UNCONFIGURED;
                    return (
                      <tr
                        key={lead.id}
                        onClick={() => setSelectedLeadId(lead.id)}
                        className={`cursor-pointer transition-colors ${
                          selected
                            ? 'bg-indigo-50/80 dark:bg-[#1E234B]/80'
                            : 'hover:bg-slate-50 dark:hover:bg-[#191E42]/50'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-[#1A1759] dark:text-white">{lead.fullName}</p>
                          <p className="text-[11px] text-slate-600 dark:text-slate-300">
                            {lead.organization} ·{' '}
                            <span className="font-mono text-slate-500 dark:text-slate-400">
                              {lead.workEmail}
                            </span>
                          </p>
                        </td>
                        <td className="px-3 py-3">
                          <p className="font-medium text-slate-700 dark:text-slate-200">
                            {formatCode(lead.role)}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            {formatCode(lead.preferredContact)}
                          </p>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span
                            className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              STATUS_STYLE[lead.status] || STATUS_STYLE.NEW
                            }`}
                          >
                            {formatCode(lead.status)}
                          </span>
                        </td>
                        <td className="px-3 py-3 whitespace-nowrap">
                          <span className={`font-medium ${emailMeta.className}`}>{emailMeta.label}</span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {new Date(lead.createdAt).toLocaleDateString()}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* Right Detail & Follow-Up Timeline Panel */}
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-5">
          {!selectedLeadId || !selectedLead ? (
            <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {detailLoading ? 'Loading lead profile...' : 'Select a lead row to inspect details and follow-up notes.'}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-[#24284A]">
              {/* Profile Header */}
              <div className="p-5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-mono text-[11px] font-semibold text-[#D9232E]">
                      {selectedLead.id.toUpperCase()}
                    </p>
                    <h2 className="mt-0.5 font-display text-lg font-bold text-[#211D70] dark:text-white">
                      {selectedLead.fullName}
                    </h2>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                      <Building2 className="h-3.5 w-3.5 text-slate-400" />
                      <span>{selectedLead.organization}</span>
                    </p>
                  </div>
                  <span
                    className={`rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      STATUS_STYLE[selectedLead.status]
                    }`}
                  >
                    {formatCode(selectedLead.status)}
                  </span>
                </div>

                <div className="mt-4 grid grid-cols-1 gap-2 text-xs text-slate-600 sm:grid-cols-2 dark:text-slate-300">
                  <div className="flex items-center gap-1.5 truncate">
                    <Mail className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="truncate font-mono text-[11px]">{selectedLead.workEmail}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Phone className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                    <span className="font-mono text-[11px]">
                      {selectedLead.phone || 'No phone provided'}
                    </span>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                  <span>
                    Role: <strong className="text-[#1A1759] dark:text-slate-200">{formatCode(selectedLead.role)}</strong>
                  </span>
                  <span>
                    Fleet:{' '}
                    <strong className="text-[#1A1759] dark:text-slate-200">
                      {formatCode(selectedLead.fleetSize)}
                    </strong>
                  </span>
                  <span>
                    Track:{' '}
                    <strong className="text-[#1A1759] dark:text-slate-200">
                      {formatCode(selectedLead.preferredContact)}
                    </strong>
                  </span>
                </div>

                {selectedLead.selectedOptions.length > 0 && (
                  <div className="mt-3 text-xs">
                    <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Requested Modules:
                    </p>
                    <p className="mt-0.5 text-xs font-medium text-[#211D70] dark:text-indigo-200">
                      {selectedLead.selectedOptions.map(formatCode).join(' · ')}
                    </p>
                  </div>
                )}

                {selectedLead.notes && (
                  <div className="mt-3 rounded-md border border-slate-200 bg-[#F7F8FC] p-3 text-xs text-slate-700 dark:border-[#24284A] dark:bg-[#0D1025] dark:text-slate-300">
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Visitor Scope Notes
                    </p>
                    <p className="mt-1 leading-relaxed">{selectedLead.notes}</p>
                  </div>
                )}
              </div>

              {/* Pipeline & Assignment Controls */}
              <div className="grid grid-cols-1 gap-3 p-5 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="lead-stage-select"
                    className="block text-[11px] font-semibold text-[#1A1759] dark:text-slate-200"
                  >
                    Pipeline Stage
                  </label>
                  <select
                    id="lead-stage-select"
                    disabled={savingPatch}
                    value={selectedLead.status}
                    onChange={(e) => handleUpdateLead({ status: e.target.value as LeadStatus })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-[#1A1759] outline-none focus:border-[#211D70] disabled:opacity-60 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                  >
                    <option value="NEW">New</option>
                    <option value="CONTACTED">Contacted</option>
                    <option value="QUALIFIED">Qualified</option>
                    <option value="DEMO_SCHEDULED">Demo Scheduled</option>
                    <option value="CLOSED_WON">Closed Won</option>
                    <option value="ARCHIVED">Archived</option>
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="lead-owner-select"
                    className="flex items-center gap-1 text-[11px] font-semibold text-[#1A1759] dark:text-slate-200"
                  >
                    <UserCheck className="h-3 w-3" />
                    <span>Assigned Owner</span>
                  </label>
                  <select
                    id="lead-owner-select"
                    disabled={savingPatch}
                    value={selectedLead.assignedTo}
                    onChange={(e) => handleUpdateLead({ assignedTo: e.target.value })}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs font-medium text-[#1A1759] outline-none focus:border-[#211D70] disabled:opacity-60 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                  >
                    <option value="">Unassigned</option>
                    {staffDirectory.map((member) => (
                      <option key={member.id} value={member.name}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Email Delivery Status & Resend */}
                <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-200 bg-[#F7F8FC] px-3 py-2 text-xs dark:border-[#24284A] dark:bg-[#0D1025]">
                  <div>
                    <span className="text-slate-500 dark:text-slate-400">Email Alert: </span>
                    <span className={`font-semibold ${EMAIL_STATUS_LABEL[selectedLead.emailStatus].className}`}>
                      {EMAIL_STATUS_LABEL[selectedLead.emailStatus].label}
                    </span>
                    {selectedLead.emailError && (
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {selectedLead.emailError}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={handleResendAlert}
                    disabled={retryingEmail}
                    className="inline-flex items-center gap-1 rounded border border-slate-300 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#211D70] hover:bg-slate-50 disabled:opacity-60 dark:border-[#2D325A] dark:bg-[#141836] dark:text-slate-200"
                  >
                    <Send className="h-3 w-3" />
                    <span>{retryingEmail ? 'Sending...' : 'Resend Alert'}</span>
                  </button>
                </div>

                {selectedLead.convertedClientId ? (
                  <div className="sm:col-span-2 flex items-center justify-between gap-2 rounded-md border border-emerald-200 bg-emerald-50/70 px-3 py-2 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                    <span>
                      Provisioned SaaS Tenant:{' '}
                      <strong className="font-mono">{selectedLead.convertedClientId}</strong>
                    </span>
                    <button
                      type="button"
                      onClick={() => navigate(`/super-admin/clients?clientId=${encodeURIComponent(selectedLead.convertedClientId || '')}`)}
                      className="font-semibold text-[#211D70] underline hover:text-[#D9232E] dark:text-emerald-300"
                    >
                      Open White-Label Studio
                    </button>
                  </div>
                ) : (
                  user?.role === 'SUPER_ADMIN' &&
                  onConvertLead && (
                    <div className="sm:col-span-2 flex items-center justify-between gap-2 rounded-md border border-indigo-200 bg-indigo-50/70 px-3 py-2.5 text-xs dark:border-[#2D325A] dark:bg-[#1A1F42]">
                      <div>
                        <p className="font-semibold text-[#211D70] dark:text-white">
                          Ready to onboard {selectedLead.organization}?
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300">
                          Convert lead into a white-label SaaS tenant with custom brand, domain & plan
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onConvertLead(selectedLead)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[#211D70] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#181454]"
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>Convert to Client</span>
                      </button>
                    </div>
                  )
                )}

                {actionFeedback && (
                  <p className="sm:col-span-2 text-[11px] font-medium text-[#211D70] dark:text-[#FBBF24]">
                    {actionFeedback}
                  </p>
                )}
              </div>

              {/* Follow-Up Notes Composer & Timeline */}
              <div className="p-5">
                <form onSubmit={handleAddNote} className="space-y-2">
                  <label
                    htmlFor="lead-followup-note"
                    className="block text-[11px] font-semibold text-[#1A1759] dark:text-slate-200"
                  >
                    Add Follow-Up Note
                  </label>
                  <textarea
                    id="lead-followup-note"
                    rows={2}
                    maxLength={2000}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                    placeholder="Record call outcomes, scheduled demo dates, or NABH questions..."
                    className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={savingNote || !noteInput.trim()}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#D9232E] px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-50"
                    >
                      <MessageSquarePlus className="h-3.5 w-3.5" />
                      <span>{savingNote ? 'Saving Note...' : 'Save Note'}</span>
                    </button>
                  </div>
                </form>

                <div className="mt-5">
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Activity & Follow-Up Timeline
                  </h3>
                  <div className="mt-3 max-h-64 space-y-3 overflow-y-auto pr-1">
                    {timeline.length === 0 ? (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        No follow-up entries recorded yet.
                      </p>
                    ) : (
                      timeline.map((item) => (
                        <div
                          key={item.id}
                          className="rounded-md border border-slate-100 bg-[#F7F8FC]/60 p-2.5 text-xs dark:border-[#24284A] dark:bg-[#0D1025]"
                        >
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-[#211D70] dark:text-indigo-200">
                              {item.authorName}
                            </span>
                            <span className="font-mono text-[10px] tabular-nums text-slate-400">
                              {new Date(item.createdAt).toLocaleString()}
                            </span>
                          </div>
                          <p className="mt-1 leading-relaxed text-slate-700 dark:text-slate-300">
                            {item.body}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
