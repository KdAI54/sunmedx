import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquarePlus,
  Phone,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  Wrench,
  X,
} from 'lucide-react';
import {
  CriticalityTag,
  RiskScoreBadge,
  SkeletonTable,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type {
  Asset,
  CallLogDetailPayload,
  CallPriority,
  ComplaintCategory,
  StaffMember,
  WorkOrderPriority,
  WorkOrderType,
} from '../types/cmms';
import {
  formatCallResponseDuration,
  mapCallPriorityToWoPriority,
} from '../utils/cmmsRules';
import {
  CallPriorityBadge,
  CallResponseTimer,
  CallStatusBadge,
} from './CallLogPage';

export const CallLogDetailPage: React.FC<{ callLogId: string }> = ({ callLogId }) => {
  const { apiFetch, navigate, user } = useAuth();
  const [detail, setDetail] = useState<CallLogDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Note / Resolution / Convert Modals
  const [noteText, setNoteText] = useState('');
  const [addingNote, setAddingNote] = useState(false);

  const [resolveOpen, setResolveOpen] = useState(false);
  const [resolutionNote, setResolutionNote] = useState('');
  const [closeMode, setCloseMode] = useState<'RESOLVE_AT_CALL' | 'CLOSE'>('RESOLVE_AT_CALL');

  const [convertOpen, setConvertOpen] = useState(false);
  const [assetsList, setAssetsList] = useState<Asset[]>([]);
  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [woAssetId, setWoAssetId] = useState('');
  const [woType, setWoType] = useState<WorkOrderType>('CORRECTIVE');
  const [woPriority, setWoPriority] = useState<WorkOrderPriority>('HIGH');
  const [woAssignedTo, setWoAssignedTo] = useState('Rajesh Patel');
  const [woFaultDescription, setWoFaultDescription] = useState('');
  const [woCapaRequired, setWoCapaRequired] = useState(false);

  // Inline Edit Modal/Section when not Closed
  const [editing, setEditing] = useState(false);
  const [editPriority, setEditPriority] = useState<CallPriority>('Medium');
  const [editCategory, setEditCategory] = useState<ComplaintCategory>('Breakdown');
  const [editDescription, setEditDescription] = useState('');
  const [editDept, setEditDept] = useState('');

  const [actionBusy, setActionBusy] = useState(false);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 15_000);
    return () => window.clearInterval(t);
  }, []);

  const canWrite = Boolean(user && ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'].includes(user.role));

  const loadDetail = async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const payload = await apiFetch<CallLogDetailPayload>(`/call-logs/${callLogId}`, {
        bypassCache: true,
      });
      setDetail(payload);
      setEditPriority(payload.callLog.priority);
      setEditCategory(payload.callLog.complaintCategory);
      setEditDescription(payload.callLog.complaintDescription);
      setEditDept(payload.callLog.callerDepartment);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load call log details.');
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadDetail(false);
  }, [callLogId, apiFetch]);

  const handleAcknowledge = async () => {
    if (!canWrite || !detail) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/call-logs/${detail.callLog.id}/acknowledge`, { method: 'POST', body: {} });
      window.dispatchEvent(new Event('sunmedx:call-logs-updated'));
      await loadDetail(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to acknowledge call.');
    } finally {
      setActionBusy(false);
    }
  };

  const openConvertModal = async () => {
    if (!detail) return;
    const cl = detail.callLog;
    setWoAssetId(cl.assetId || '');
    setWoType('CORRECTIVE');
    setWoPriority(mapCallPriorityToWoPriority(cl.priority));
    setWoFaultDescription(`[${cl.id}] ${cl.complaintDescription}`);
    const crit = detail.asset?.criticality;
    setWoCapaRequired(crit === 'LIFE_SUPPORT' || crit === 'DIAGNOSTIC' || cl.priority === 'Critical');
    setConvertOpen(true);

    if (assetsList.length === 0) {
      apiFetch<Asset[]>('/assets').then(setAssetsList).catch(() => {});
    }
    if (staffList.length === 0) {
      apiFetch<StaffMember[]>('/users/directory')
        .then((users) => {
          const bme = users.filter((u) => ['BME_HEAD', 'BME_TECHNICIAN'].includes(u.role));
          setStaffList(bme);
          if (bme.length > 0 && !woAssignedTo) setWoAssignedTo(bme[0].name);
        })
        .catch(() => {});
    }
  };

  const selectedConvertAsset =
    detail?.asset?.id === woAssetId
      ? detail.asset
      : assetsList.find((a) => a.id === woAssetId) ?? null;

  const isConvertCapaLocked = Boolean(
    selectedConvertAsset?.criticality === 'LIFE_SUPPORT' ||
      selectedConvertAsset?.criticality === 'DIAGNOSTIC' ||
      woPriority === 'CRITICAL'
  );

  const handleConvertSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (!woAssetId) {
      setError('Select a registered equipment asset before converting to a Work Order.');
      return;
    }
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiFetch<{ workOrder: { id: string } }>(
        `/call-logs/${detail.callLog.id}/convert`,
        {
          method: 'POST',
          body: {
            assetId: woAssetId,
            type: woType,
            woPriority,
            assignedTo: woAssignedTo.trim() || 'Rajesh Patel',
            faultDescription: woFaultDescription.trim(),
            capaRequired: isConvertCapaLocked ? true : woCapaRequired,
          },
        }
      );
      window.dispatchEvent(new Event('sunmedx:call-logs-updated'));
      setConvertOpen(false);
      await loadDetail(true);
      if (res.workOrder?.id) {
        // Stay on call detail or let user click WO ID; detail refreshes cleanly with status Converted to WO
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to convert call to Work Order.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveOrClose = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    if (closeMode === 'RESOLVE_AT_CALL' && !resolutionNote.trim()) {
      setError('A resolution note is required to resolve a call at the desk.');
      return;
    }
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/call-logs/${detail.callLog.id}`, {
        method: 'PUT',
        body: {
          action: closeMode,
          resolutionNote: resolutionNote.trim(),
        },
      });
      window.dispatchEvent(new Event('sunmedx:call-logs-updated'));
      setResolveOpen(false);
      setResolutionNote('');
      await loadDetail(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update call log.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleAddNote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || !noteText.trim()) return;
    setAddingNote(true);
    setError(null);
    try {
      await apiFetch(`/call-logs/${detail.callLog.id}`, {
        method: 'PUT',
        body: { action: 'ADD_NOTE', note: noteText.trim() },
      });
      setNoteText('');
      await loadDetail(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to add note.');
    } finally {
      setAddingNote(false);
    }
  };

  const handleSaveInlineEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiFetch(`/call-logs/${detail.callLog.id}`, {
        method: 'PUT',
        body: {
          priority: editPriority,
          complaintCategory: editCategory,
          complaintDescription: editDescription.trim(),
          callerDepartment: editDept.trim(),
        },
      });
      setEditing(false);
      await loadDetail(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save call edits.');
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) return <SkeletonTable rows={6} cols={4} />;
  if (!detail) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={() => navigate('/call-log')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Call Log
        </button>
        <p className="text-sm text-rose-600">{error || 'Call log record not found.'}</p>
      </div>
    );
  }

  const { callLog, asset, assetBlockReason, openWorkOrdersOnAsset, timeline, repeatComplaints, repeatCount90d } =
    detail;
  const isClosed = callLog.status === 'Closed';
  const isEditable = canWrite && !isClosed;

  return (
    <div className="space-y-6">
      {/* Top Navigation & Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <button
          type="button"
          onClick={() => navigate('/call-log')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Call Log &amp; Register
        </button>

        <div className="flex flex-wrap items-center gap-2">
          {isClosed && (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
              <Lock className="h-3.5 w-3.5" />
              Closed · Immutable Audit Record
            </span>
          )}
          {!canWrite && (
            <span className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-3 py-1 text-xs font-semibold text-[#211D70] dark:border-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300">
              Read-Only Access
            </span>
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

      {/* Header Summary Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-[#24284A] dark:bg-[#141836]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#1A1759] dark:text-white">
                {callLog.id}
              </h1>
              <CallStatusBadge status={callLog.status} />
              <CallPriorityBadge priority={callLog.priority} />
              <span className="rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {callLog.channel} · {callLog.complaintCategory}
              </span>
            </div>
            <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
              Received {new Date(callLog.receivedAt).toLocaleString()} · Logged by{' '}
              <strong className="text-slate-700 dark:text-slate-200">{callLog.loggedBy}</strong>
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-slate-200 bg-[#F7F8FC] px-4 py-3 dark:border-[#24284A] dark:bg-[#0D1025]">
            <div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Response SLA Timer</p>
              <div className="mt-0.5">
                <CallResponseTimer call={callLog} nowMs={nowMs} />
              </div>
            </div>
            {callLog.linkedWorkOrderId && (
              <div className="border-l border-slate-200 pl-4 dark:border-slate-700">
                <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Linked Work Order</p>
                <button
                  type="button"
                  onClick={() => navigate(`/work-orders/${callLog.linkedWorkOrderId}`)}
                  className="mt-0.5 inline-flex items-center gap-1 font-mono text-sm font-bold text-[#211D70] hover:text-[#D9232E] hover:underline dark:text-amber-400"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {callLog.linkedWorkOrderId.toUpperCase()}
                  {callLog.linkedWorkOrderStatus ? ` (${callLog.linkedWorkOrderStatus})` : ''}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Action Buttons */}
        {isEditable && (
          <div className="mt-5 flex flex-wrap items-center gap-2.5 border-t border-slate-100 pt-4 dark:border-[#24284A]">
            {callLog.status === 'New' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void handleAcknowledge()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
              >
                <UserCheck className="h-3.5 w-3.5" />
                Acknowledge Call
              </button>
            )}

            {!callLog.linkedWorkOrderId && callLog.status !== 'Resolved at Call' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => void openConvertModal()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
              >
                <Wrench className="h-3.5 w-3.5" />
                Convert to Work Order
              </button>
            )}

            {callLog.status !== 'Resolved at Call' && callLog.status !== 'Converted to WO' && (
              <button
                type="button"
                disabled={actionBusy}
                onClick={() => {
                  setCloseMode('RESOLVE_AT_CALL');
                  setResolutionNote(callLog.resolutionNote || '');
                  setResolveOpen(true);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562] disabled:opacity-60"
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Resolve at Call
              </button>
            )}

            <button
              type="button"
              disabled={actionBusy}
              onClick={() => {
                setCloseMode('CLOSE');
                setResolutionNote(
                  callLog.resolutionNote ||
                    (callLog.linkedWorkOrderId
                      ? `Handled via Work Order ${callLog.linkedWorkOrderId.toUpperCase()}.`
                      : '')
                );
                setResolveOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0D1025] dark:text-slate-200"
            >
              <Lock className="h-3.5 w-3.5" />
              Close Call
            </button>

            <button
              type="button"
              onClick={() => setEditing((v) => !v)}
              className="ml-auto rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#0D1025] dark:text-slate-200"
            >
              {editing ? 'Cancel Edit' : 'Edit Details'}
            </button>
          </div>
        )}
      </div>

      {/* Main 12-Col Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Complaint Details + Timeline */}
        <div className="space-y-6 lg:col-span-7">
          {/* Complaint Details / Inline Edit */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-[#24284A] dark:bg-[#141836]">
            <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
              Complaint &amp; Intake Details
            </h2>

            {editing && isEditable ? (
              <form onSubmit={handleSaveInlineEdit} className="mt-4 space-y-3.5 text-xs">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="font-semibold text-slate-600 dark:text-slate-300">Department</label>
                    <input
                      type="text"
                      value={editDept}
                      onChange={(e) => setEditDept(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1025]"
                    />
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600 dark:text-slate-300">Category</label>
                    <select
                      value={editCategory}
                      onChange={(e) => setEditCategory(e.target.value as ComplaintCategory)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1025]"
                    >
                      {[
                        'Breakdown',
                        'Alarm/Error',
                        'Performance Issue',
                        'Safety Concern',
                        'Consumable/Accessory',
                        'Request for Service',
                        'Other',
                      ].map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="font-semibold text-slate-600 dark:text-slate-300">Priority</label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value as CallPriority)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 dark:border-slate-700 dark:bg-[#0D1025]"
                    >
                      {['Critical', 'High', 'Medium', 'Low'].map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="font-semibold text-slate-600 dark:text-slate-300">Description</label>
                  <textarea
                    rows={3}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#0D1025]"
                  />
                </div>
                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setEditing(false)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={actionBusy}
                    className="rounded-lg bg-[#211D70] px-4 py-1.5 font-semibold text-white hover:bg-[#181454]"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            ) : (
              <>
                <dl className="mt-4 grid grid-cols-2 gap-4 text-xs sm:grid-cols-3">
                  <div>
                    <dt className="text-slate-500">Caller Name</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                      {callLog.callerName}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Department</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                      {callLog.callerDepartment}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Caller Phone</dt>
                    <dd className="mt-0.5 flex items-center gap-1 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      <Phone className="h-3 w-3 text-slate-400" />
                      {callLog.callerPhone || 'Not provided'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Acknowledged By</dt>
                    <dd className="mt-0.5 font-semibold text-slate-900 dark:text-slate-100">
                      {callLog.acknowledgedBy || 'Pending'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Response Time</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {formatCallResponseDuration(callLog.responseTimeMinutes)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500">Closed At</dt>
                    <dd className="mt-0.5 font-mono font-semibold text-slate-900 dark:text-slate-100">
                      {callLog.closedAt ? callLog.closedAt.slice(0, 16).replace('T', ' ') : 'Open'}
                    </dd>
                  </div>
                </dl>

                <div className="mt-4 rounded-lg border border-slate-200 bg-[#F7F8FC] p-3.5 dark:border-[#24284A] dark:bg-[#0D1025]">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Reported Complaint
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-slate-800 dark:text-slate-100">
                    {callLog.complaintDescription}
                  </p>
                </div>

                {callLog.resolutionNote && (
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-3.5 dark:border-emerald-900 dark:bg-emerald-950/30">
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                      Resolution / Action Taken
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-emerald-900 dark:text-emerald-200">
                      {callLog.resolutionNote}
                    </p>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Audit Timeline & Add Note */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-[#24284A] dark:bg-[#141836]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                Call Audit Timeline
              </h2>
              <span className="font-mono text-xs text-slate-400">{timeline.length} entries</span>
            </div>

            <ol className="mt-4 space-y-3 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
              {timeline.map((ev) => (
                <li key={ev.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#211D70] dark:border-[#141836] dark:bg-amber-400" />
                  <div className="rounded-lg border border-slate-100 bg-[#F7F8FC] p-3 dark:border-[#24284A] dark:bg-[#0D1025]">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                      <span className="font-mono font-bold text-[#211D70] dark:text-amber-400">
                        {ev.action}
                        {ev.toStatus ? ` → ${ev.toStatus}` : ''}
                      </span>
                      <span className="font-mono text-slate-400">
                        {new Date(ev.createdAt).toLocaleString()}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-800 dark:text-slate-200">{ev.note}</p>
                    <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                      By: {ev.performedBy}
                    </p>
                  </div>
                </li>
              ))}
            </ol>

            {isEditable && (
              <form onSubmit={handleAddNote} className="mt-4 flex flex-col gap-2 border-t border-slate-100 pt-4 sm:flex-row dark:border-[#24284A]">
                <input
                  type="text"
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Add triage note, callback update, or parts check..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
                <button
                  type="submit"
                  disabled={addingNote || !noteText.trim()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-50"
                >
                  <MessageSquarePlus className="h-3.5 w-3.5" />
                  {addingNote ? 'Saving...' : 'Add Note'}
                </button>
              </form>
            )}
          </div>
        </div>

        {/* Right Column: Device Card + Repeat Complaint 90-Day Panel */}
        <div className="space-y-6 lg:col-span-5">
          {/* Device Card */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-[#24284A] dark:bg-[#141836]">
            <div className="flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                Linked Clinical Device
              </h2>
              {asset && (
                <button
                  type="button"
                  onClick={() => navigate(`/assets/${asset.id}`)}
                  className="text-xs font-semibold text-[#D9232E] hover:underline dark:text-amber-400"
                >
                  Open Asset Profile →
                </button>
              )}
            </div>

            {asset ? (
              <div className="mt-4 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <CriticalityTag criticality={asset.criticality} />
                  <RiskScoreBadge score={asset.riskScore} />
                  {asset.status === 'CLINICALLY_BLOCKED' ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/60 dark:text-rose-300">
                      <Ban className="h-3 w-3" />
                      Clinically Blocked
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                      <ShieldCheck className="h-3 w-3" />
                      {asset.status}
                    </span>
                  )}
                </div>

                <div>
                  <p className="font-display text-base font-bold text-[#1A1759] dark:text-white">
                    {asset.name}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-slate-500 dark:text-slate-400">
                    {asset.make} {asset.model} · SN: {asset.serialNumber}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {asset.departmentName} · {asset.currentLocation}
                  </p>
                </div>

                {assetBlockReason && (
                  <div className="rounded-lg border border-rose-300 bg-rose-600 p-3 text-xs text-white">
                    <p className="font-bold">Clinical Block Active</p>
                    <p className="mt-0.5 text-rose-100">{assetBlockReason}</p>
                  </div>
                )}

                {openWorkOrdersOnAsset.length > 0 && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                    <p className="flex items-center gap-1.5 font-bold">
                      <AlertTriangle className="h-3.5 w-3.5 text-amber-600" />
                      {openWorkOrdersOnAsset.length} Open Work Order(s) on Device
                    </p>
                    <ul className="mt-1.5 space-y-1">
                      {openWorkOrdersOnAsset.map((wo) => (
                        <li key={wo.id} className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="truncate font-mono">
                            {wo.id.toUpperCase()} · {wo.status} ({wo.priority})
                          </span>
                          <button
                            type="button"
                            onClick={() => navigate(`/work-orders/${wo.id}`)}
                            className="font-semibold text-[#211D70] hover:underline dark:text-amber-300"
                          >
                            View →
                          </button>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            ) : (
              <div className="mt-4 rounded-lg border border-slate-200 bg-[#F7F8FC] p-4 text-xs dark:border-[#24284A] dark:bg-[#0D1025]">
                <p className="font-semibold text-slate-800 dark:text-slate-100">
                  {callLog.assetFreeText || 'Unregistered / Portable Device'}
                </p>
                <p className="mt-1 text-slate-500 dark:text-slate-400">
                  Logged via free-text entry. You can attach a registered asset during Work Order conversion.
                </p>
              </div>
            )}
          </div>

          {/* Repeat Complaint 90-Day Panel */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-[#24284A] dark:bg-[#141836]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                  Repeat Complaints (Last 90 Days)
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Tracks chronic device issues across shift handovers
                </p>
              </div>
              {repeatCount90d >= 3 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-100 px-3 py-1 text-xs font-bold text-amber-900 dark:border-amber-700 dark:bg-amber-950/70 dark:text-amber-300">
                  <ShieldAlert className="h-3.5 w-3.5 text-amber-600 dark:text-amber-400" />
                  Repeat failure, review root cause
                </span>
              )}
            </div>

            {!callLog.assetId ? (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                Repeat-complaint tracking applies once linked to a registered equipment asset.
              </p>
            ) : repeatComplaints.length === 0 ? (
              <p className="mt-4 flex items-center gap-1.5 text-xs text-emerald-700 dark:text-emerald-400">
                <CheckCircle2 className="h-4 w-4" />
                No other breakdown calls on this device in the past 90 days.
              </p>
            ) : (
              <div className="mt-4 space-y-2.5">
                <p className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                  {repeatCount90d} total call{repeatCount90d === 1 ? '' : 's'} on this asset in last 90 days:
                </p>
                {repeatComplaints.map((rc) => (
                  <button
                    key={rc.id}
                    type="button"
                    onClick={() => navigate(`/call-log/${rc.id}`)}
                    className="block w-full rounded-lg border border-slate-200 bg-[#F7F8FC] p-3 text-left transition-colors hover:border-[#211D70] dark:border-[#24284A] dark:bg-[#0D1025]"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-bold text-[#211D70] dark:text-amber-400">
                        {rc.id} · {rc.complaintCategory}
                      </span>
                      <CallStatusBadge status={rc.status} />
                    </div>
                    <p className="mt-1 line-clamp-2 text-xs text-slate-700 dark:text-slate-300">
                      {rc.complaintDescription}
                    </p>
                    <p className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-slate-400">
                      <Clock className="h-3 w-3" />
                      <span>{rc.receivedAt.slice(0, 10)}</span>
                      <span>· {rc.callerName}</span>
                    </p>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Convert to Work Order Modal */}
      {convertOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="convert-wo-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setConvertOpen(false)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#24284A] dark:bg-[#141836]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-[#24284A]">
              <div>
                <h3 id="convert-wo-title" className="font-display text-base font-bold text-[#211D70] dark:text-white">
                  Convert {callLog.id} to Work Order
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Links bidirectionally &amp; preserves 5-Why CAPA gate rules for Life Support / Diagnostic equipment
                </p>
              </div>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setConvertOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1E234B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleConvertSubmit} className="mt-4 space-y-3.5 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Target Clinical Asset *
                </label>
                {callLog.assetId && detail.asset ? (
                  <div className="mt-1 rounded-lg border border-slate-200 bg-[#F7F8FC] px-3 py-2 font-medium text-slate-800 dark:border-[#24284A] dark:bg-[#0D1025] dark:text-slate-100">
                    {detail.asset.name} ({detail.asset.serialNumber}) · {detail.asset.criticality}
                  </div>
                ) : (
                  <select
                    required
                    value={woAssetId}
                    onChange={(e) => setWoAssetId(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                  >
                    <option value="">Select registered asset...</option>
                    {assetsList.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.serialNumber}) · {a.criticality}
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">WO Type</label>
                  <select
                    value={woType}
                    onChange={(e) => setWoType(e.target.value as WorkOrderType)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                  >
                    <option value="CORRECTIVE">CORRECTIVE</option>
                    <option value="INSPECTION">INSPECTION</option>
                    <option value="CALIBRATION">CALIBRATION</option>
                    <option value="PREVENTIVE">PREVENTIVE</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">Priority</label>
                  <select
                    value={woPriority}
                    onChange={(e) => setWoPriority(e.target.value as WorkOrderPriority)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                  >
                    <option value="CRITICAL">CRITICAL (4h)</option>
                    <option value="HIGH">HIGH (12h)</option>
                    <option value="MEDIUM">MEDIUM (24h)</option>
                    <option value="LOW">LOW (72h)</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-slate-700 dark:text-slate-200">Assign To</label>
                  <input
                    list="wo-assign-list"
                    value={woAssignedTo}
                    onChange={(e) => setWoAssignedTo(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                  />
                  <datalist id="wo-assign-list">
                    {staffList.map((s) => (
                      <option key={s.id} value={s.name} />
                    ))}
                  </datalist>
                </div>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Fault Description *
                </label>
                <textarea
                  rows={3}
                  required
                  value={woFaultDescription}
                  onChange={(e) => setWoFaultDescription(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
              </div>

              <label className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50/70 p-3 dark:border-amber-900 dark:bg-amber-950/30">
                <input
                  type="checkbox"
                  checked={isConvertCapaLocked || woCapaRequired}
                  disabled={isConvertCapaLocked}
                  onChange={(e) => setWoCapaRequired(e.target.checked)}
                  className="mt-0.5 rounded"
                />
                <span>
                  <strong className="text-slate-900 dark:text-slate-100">
                    Require 5-Why CAPA Root Cause Before WO Closure
                  </strong>
                  <span className="mt-0.5 block text-[11px] text-slate-600 dark:text-slate-400">
                    {isConvertCapaLocked
                      ? 'Automatically enforced for Life Support, Diagnostic, or Critical priority work orders.'
                      : 'Optional for Therapeutic non-critical repairs.'}
                  </span>
                </span>
              </label>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setConvertOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9232E] px-4 py-2 font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  {actionBusy ? 'Creating Work Order...' : 'Create Linked Work Order'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Resolve at Call / Close Call Modal */}
      {resolveOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="resolve-call-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setResolveOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-[#24284A] dark:bg-[#141836]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between border-b border-slate-200 pb-3 dark:border-[#24284A]">
              <h3 id="resolve-call-title" className="font-display text-base font-bold text-[#211D70] dark:text-white">
                {closeMode === 'RESOLVE_AT_CALL' ? 'Resolve at Call (No WO Needed)' : 'Close Call Log'}
              </h3>
              <button
                type="button"
                aria-label="Close dialog"
                onClick={() => setResolveOpen(false)}
                className="rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-[#1E234B]"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleResolveOrClose} className="mt-4 space-y-4 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                {closeMode === 'RESOLVE_AT_CALL'
                  ? 'Document the immediate bedside or phone resolution for the NABH complaint register. No Work Order will be opened.'
                  : 'Closing marks this call log immutable for accreditation audit integrity.'}
              </p>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-200">
                  Resolution Note {closeMode === 'RESOLVE_AT_CALL' || !callLog.linkedWorkOrderId ? '*' : ''}
                </label>
                <textarea
                  rows={4}
                  required={closeMode === 'RESOLVE_AT_CALL' || !callLog.linkedWorkOrderId}
                  value={resolutionNote}
                  onChange={(e) => setResolutionNote(e.target.value)}
                  placeholder="Describe action taken, verification check, and clinical handover..."
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
              </div>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setResolveOpen(false)}
                  className="rounded-lg border border-slate-200 px-3.5 py-2 font-semibold text-slate-600 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={actionBusy}
                  className="rounded-lg bg-[#1D9E75] px-4 py-2 font-semibold text-white hover:bg-[#178562] disabled:opacity-60"
                >
                  {actionBusy
                    ? 'Saving...'
                    : closeMode === 'RESOLVE_AT_CALL'
                      ? 'Resolve & Close'
                      : 'Confirm Close'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
