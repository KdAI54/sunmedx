import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  ArrowRight,
  Building2,
  Camera,
  Check,
  CheckCircle2,
  Clock,
  FileCheck2,
  Image as ImageIcon,
  Lock,
  Mic,
  MicOff,
  Plus,
  QrCode,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  AssetStatusIndicator,
  CriticalityTag,
  PriorityIndicator,
  RiskScoreBadge,
  SkeletonTable,
  SlaTimerBadge,
  WorkOrderTypeIcon,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type {
  Asset,
  CapaRecord,
  PartLineItem,
  StaffMember,
  WorkOrder,
  WorkOrderActivity,
  WorkOrderPhoto,
  WorkOrderPriority,
  WorkOrderStatus,
  WorkOrderType,
} from '../types/cmms';
import {
  derivePriorityFromCriticality,
  isCapaComplete,
  parsePartsUsed,
  serializePartsUsed,
} from '../utils/cmmsRules';

const STEPS: Array<{ status: WorkOrderStatus; label: string }> = [
  { status: 'OPEN', label: 'OPEN' },
  { status: 'ACKNOWLEDGED', label: 'ACKNOWLEDGED' },
  { status: 'IN_PROGRESS', label: 'IN PROGRESS' },
  { status: 'PENDING_CAPA', label: 'PENDING CAPA' },
  { status: 'CLOSED', label: 'CLOSED' },
];

interface WorkOrderDetailResponse {
  workOrder: WorkOrder;
  capa: CapaRecord | null;
  activities: WorkOrderActivity[];
  photos: WorkOrderPhoto[];
}

function formatDateInput(isoOrDate?: string | null): string {
  if (!isoOrDate) return '';
  return isoOrDate.slice(0, 10);
}

function formatDateTime(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16).replace('T', ' ');
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const min = String(d.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min}`;
}

export const WorkOrderDetailPage: React.FC<{ workOrderId: string }> = ({ workOrderId }) => {
  const { apiFetch, navigate, user } = useAuth();
  const [wo, setWo] = useState<WorkOrder | null>(null);
  const [capa, setCapa] = useState<CapaRecord | null>(null);
  const [activities, setActivities] = useState<WorkOrderActivity[]>([]);
  const [photos, setPhotos] = useState<WorkOrderPhoto[]>([]);
  const [loading, setLoading] = useState(true);

  const [staffList, setStaffList] = useState<StaffMember[]>([]);
  const [findings, setFindings] = useState('');
  const [partsRows, setPartsRows] = useState<PartLineItem[]>([]);
  const [laborHours, setLaborHours] = useState('0');

  const [why1, setWhy1] = useState('');
  const [why2, setWhy2] = useState('');
  const [why3, setWhy3] = useState('');
  const [why4, setWhy4] = useState('');
  const [why5, setWhy5] = useState('');
  const [correctiveAction, setCorrectiveAction] = useState('');
  const [actionOwner, setActionOwner] = useState('');
  const [actionDueDate, setActionDueDate] = useState('');
  const [effectivenessCheckDue, setEffectivenessCheckDue] = useState('');
  const [effectivenessResult, setEffectivenessResult] = useState('');

  const [technicianSignName, setTechnicianSignName] = useState('');
  const [supervisorApproval, setSupervisorApproval] = useState('');

  const [photoCaption, setPhotoCaption] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [lightboxPhoto, setLightboxPhoto] = useState<WorkOrderPhoto | null>(null);

  const [feedback, setFeedback] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const applyDetail = useCallback(
    (res: WorkOrderDetailResponse, currentUserName?: string, directory: StaffMember[] = []) => {
      setWo(res.workOrder);
      setFindings(res.workOrder.findings ?? '');
      setPartsRows(parsePartsUsed(res.workOrder.partsUsed));
      setLaborHours(String(res.workOrder.laborHours ?? 0));
      setCapa(res.capa);
      setActivities(res.activities ?? []);
      setPhotos(res.photos ?? []);

      setTechnicianSignName(res.workOrder.signedOffBy || currentUserName || res.workOrder.assignedTo || '');
      const defaultSupervisor =
        directory.find((s) => s.role === 'BME_HEAD')?.name ||
        directory.find((s) => s.role === 'SUPER_ADMIN')?.name ||
        'Ananya Sharma (BME Head)';
      setSupervisorApproval(res.workOrder.supervisorApprovedBy || defaultSupervisor);

      if (res.capa) {
        setWhy1(res.capa.rootCauseWhy1 ?? '');
        setWhy2(res.capa.rootCauseWhy2 ?? '');
        setWhy3(res.capa.rootCauseWhy3 ?? '');
        setWhy4(res.capa.rootCauseWhy4 ?? '');
        setWhy5(res.capa.rootCauseWhy5 ?? '');
        setCorrectiveAction(res.capa.correctiveAction ?? '');
        setActionOwner(res.capa.actionOwner ?? '');
        setActionDueDate(formatDateInput(res.capa.actionDueDate));
        setEffectivenessCheckDue(formatDateInput(res.capa.effectivenessCheckDue));
        setEffectivenessResult(res.capa.effectivenessResult ?? '');
      } else {
        const todayPlus7 = new Date(Date.now() + 7 * 86400_000).toISOString().slice(0, 10);
        const todayPlus14 = new Date(Date.now() + 14 * 86400_000).toISOString().slice(0, 10);
        setWhy1('');
        setWhy2('');
        setWhy3('');
        setWhy4('');
        setWhy5('');
        setCorrectiveAction('');
        setActionOwner(res.workOrder.assignedTo || currentUserName || directory[0]?.name || 'Rajesh Patel');
        setActionDueDate(todayPlus7);
        setEffectivenessCheckDue(todayPlus14);
        setEffectivenessResult('');
      }
    },
    []
  );

  const reloadDetail = useCallback(
    async (directoryOverride?: StaffMember[]) => {
      const dir = directoryOverride ?? staffList;
      const res = await apiFetch<WorkOrderDetailResponse>(`/work-orders/${workOrderId}`);
      applyDetail(res, user?.name, dir);
      return res;
    },
    [apiFetch, applyDetail, staffList, user?.name, workOrderId]
  );

  useEffect(() => {
    setLoading(true);
    Promise.all([
      apiFetch<WorkOrderDetailResponse>(`/work-orders/${workOrderId}`),
      apiFetch<StaffMember[]>('/users/directory').catch(() => []),
    ])
      .then(([res, dir]) => {
        setStaffList(dir);
        applyDetail(res, user?.name, dir);
      })
      .finally(() => setLoading(false));
  }, [apiFetch, applyDetail, user?.name, workOrderId]);

  useEffect(() => {
    if (!loading && window.location.hash === '#capa-section') {
      const el = document.getElementById('capa-section');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }, [loading]);

  const serializedParts = serializePartsUsed(partsRows);

  const handleSaveDetails = async (nextStatus?: WorkOrderStatus) => {
    if (!wo) return;
    setFeedback(null);
    setBusy(true);
    try {
      await apiFetch<WorkOrder>(`/work-orders/${wo.id}`, {
        method: 'PUT',
        body: {
          status: nextStatus ?? wo.status,
          findings,
          partsUsed: serializedParts,
          laborHours: Number(laborHours) || 0,
        },
        queueWhenOffline: true,
      });
      await reloadDetail();
      setFeedback({
        type: 'success',
        text: nextStatus
          ? `Work order transitioned to ${nextStatus.replace('_', ' ')}.`
          : 'Engineering findings, parts, and labor hours saved.',
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveCapa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wo) return;
    setFeedback(null);

    if (
      !why1.trim() ||
      !why2.trim() ||
      !why3.trim() ||
      !why4.trim() ||
      !why5.trim() ||
      !correctiveAction.trim() ||
      !actionOwner.trim() ||
      !actionDueDate.trim() ||
      !effectivenessCheckDue.trim()
    ) {
      setFeedback({
        type: 'error',
        text: 'All 5-Whys (Why 1 through Why 5), corrective action, action owner, due date, and effectiveness verification date are mandatory.',
      });
      return;
    }

    setBusy(true);
    try {
      await apiFetch<CapaRecord>(`/work-orders/${wo.id}/capa`, {
        method: 'POST',
        body: {
          rootCauseWhy1: why1.trim(),
          rootCauseWhy2: why2.trim(),
          rootCauseWhy3: why3.trim(),
          rootCauseWhy4: why4.trim(),
          rootCauseWhy5: why5.trim(),
          correctiveAction: correctiveAction.trim(),
          actionOwner: actionOwner.trim(),
          actionDueDate: actionDueDate.trim(),
          effectivenessCheckDue: effectivenessCheckDue.trim(),
          effectivenessResult: effectivenessResult.trim() || null,
        },
      });
      await reloadDetail();
      setFeedback({ type: 'success', text: '5-Why CAPA record verified, saved, and linked to work order.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save CAPA.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCloseWorkOrder = async () => {
    if (!wo) return;
    setFeedback(null);

    const capaSavedComplete = !wo.capaRequired || (Boolean(wo.capaId) && isCapaComplete(capa));
    const formMatchesSaved =
      !wo.capaRequired ||
      (capa &&
        why1.trim() === (capa.rootCauseWhy1 ?? '').trim() &&
        why2.trim() === (capa.rootCauseWhy2 ?? '').trim() &&
        why3.trim() === (capa.rootCauseWhy3 ?? '').trim() &&
        why4.trim() === (capa.rootCauseWhy4 ?? '').trim() &&
        why5.trim() === (capa.rootCauseWhy5 ?? '').trim() &&
        correctiveAction.trim() === (capa.correctiveAction ?? '').trim() &&
        actionOwner.trim() === (capa.actionOwner ?? '').trim() &&
        actionDueDate.trim() === formatDateInput(capa.actionDueDate) &&
        effectivenessCheckDue.trim() === formatDateInput(capa.effectivenessCheckDue));

    if (wo.capaRequired && (!capaSavedComplete || !formMatchesSaved)) {
      setFeedback({
        type: 'error',
        text: !capaSavedComplete
          ? 'CAPA closure required before this work order can be closed. Complete and save all 5-Whys, corrective action, owner, and verification dates first.'
          : 'Unsaved CAPA edits detected. Save CAPA Record before closing this work order.',
      });
      document.getElementById('capa-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      return;
    }

    setBusy(true);
    try {
      await apiFetch<WorkOrder>(`/work-orders/${wo.id}/close`, {
        method: 'POST',
        body: {
          findings,
          partsUsed: serializedParts,
          laborHours: Number(laborHours) || 0,
          technicianName: technicianSignName.trim() || user?.name,
          supervisorApprovedBy: supervisorApproval.trim() || null,
        },
      });
      await reloadDetail();
      setFeedback({ type: 'success', text: 'Work order digitally signed off and closed.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'CAPA enforcement gate prevented closure.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleDigitalSignOff = async () => {
    if (!wo) return;
    setFeedback(null);
    setBusy(true);
    try {
      await apiFetch<WorkOrder>(`/work-orders/${wo.id}/signoff`, {
        method: 'POST',
        body: {
          technicianName: technicianSignName.trim() || user?.name,
          supervisorApprovedBy: supervisorApproval.trim() || null,
        },
      });
      await reloadDetail();
      setFeedback({ type: 'success', text: 'Digital clinical engineering sign-off recorded.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Sign-off failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handlePhotoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !wo) return;
    setFeedback(null);
    setUploadingPhoto(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file.'));
        reader.readAsDataURL(file);
      });

      const caption = photoCaption.trim() || file.name.replace(/\.[^.]+$/, '');
      await apiFetch<WorkOrderPhoto>(`/work-orders/${wo.id}/photos`, {
        method: 'POST',
        body: { caption, imageUrl: dataUrl },
      });
      setPhotoCaption('');
      await reloadDetail();
      setFeedback({ type: 'success', text: 'Inspection photo attached to work order.' });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Photo upload failed.' });
    } finally {
      setUploadingPhoto(false);
      e.target.value = '';
    }
  };

  if (loading) return <SkeletonTable rows={6} cols={4} />;
  if (!wo) return <p className="text-sm text-rose-600">Work order not found.</p>;

  const currentStepIndex = STEPS.findIndex((s) => s.status === wo.status);
  const capaComplete = !wo.capaRequired || (Boolean(wo.capaId) && isCapaComplete(capa));
  const formFieldsComplete = Boolean(
    why1.trim() &&
      why2.trim() &&
      why3.trim() &&
      why4.trim() &&
      why5.trim() &&
      correctiveAction.trim() &&
      actionOwner.trim() &&
      actionDueDate.trim() &&
      effectivenessCheckDue.trim()
  );
  const formMatchesSaved =
    !wo.capaRequired ||
    (Boolean(capa) &&
      why1.trim() === (capa?.rootCauseWhy1 ?? '').trim() &&
      why2.trim() === (capa?.rootCauseWhy2 ?? '').trim() &&
      why3.trim() === (capa?.rootCauseWhy3 ?? '').trim() &&
      why4.trim() === (capa?.rootCauseWhy4 ?? '').trim() &&
      why5.trim() === (capa?.rootCauseWhy5 ?? '').trim() &&
      correctiveAction.trim() === (capa?.correctiveAction ?? '').trim() &&
      actionOwner.trim() === (capa?.actionOwner ?? '').trim() &&
      actionDueDate.trim() === formatDateInput(capa?.actionDueDate) &&
      effectivenessCheckDue.trim() === formatDateInput(capa?.effectivenessCheckDue));
  const capaLocked = wo.capaRequired && (!capaComplete || !formMatchesSaved);
  const isCapaPanelUnlocked = ['IN_PROGRESS', 'PENDING_CAPA', 'CLOSED'].includes(wo.status);

  const ownerOptions = Array.from(
    new Set([
      ...staffList
        .filter((s) => ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN', 'CALIBRATION_LAB', 'VENDOR'].includes(s.role))
        .map((s) => s.name),
      ...(actionOwner.trim() ? [actionOwner.trim()] : []),
    ])
  );
  const supervisorOptions = Array.from(
    new Set([
      ...staffList
        .filter((s) => ['BME_HEAD', 'SUPER_ADMIN', 'HOSPITAL_ADMIN'].includes(s.role))
        .map((s) => s.name),
      ...(supervisorApproval.trim() ? [supervisorApproval.trim()] : []),
    ])
  );
  const partsTotalCost = partsRows.reduce((sum, item) => sum + item.qty * item.cost, 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/work-orders')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-100"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Work Orders
        </button>

        <div className="flex flex-wrap items-center gap-2.5">
          {!wo.signedOffBy ? (
            <button
              type="button"
              onClick={handleDigitalSignOff}
              disabled={busy}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-slate-800 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
            >
              <FileCheck2 className="h-3.5 w-3.5 text-[#1D9E75]" />
              Digital Sign-Off
            </button>
          ) : (
            <span className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
              <UserCheck className="h-3.5 w-3.5" />
              Signed by {wo.signedOffBy}
            </span>
          )}

          {wo.status !== 'CLOSED' && (
            <button
              type="button"
              onClick={handleCloseWorkOrder}
              disabled={busy || capaLocked}
              title={capaLocked ? 'Complete and save CAPA before closing' : 'Close Work Order'}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#178562] disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {capaLocked ? <Lock className="h-3.5 w-3.5" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
              Close Work Order
            </button>
          )}
        </div>
      </div>

      {/* Header & Visual Status Stepper */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <WorkOrderTypeIcon type={wo.type} />
              <span className="font-mono font-bold text-slate-900 dark:text-slate-100">
                {wo.id.toUpperCase()}
              </span>
              <span>·</span>
              <span>{wo.type}</span>
              <span>·</span>
              <PriorityIndicator priority={wo.priority} />
              {wo.capaRequired && (
                <span
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] font-semibold ${
                    capaComplete
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                      : 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300'
                  }`}
                >
                  <ShieldCheck className="h-3 w-3" />
                  {capaComplete ? 'CAPA Verified' : 'CAPA Required'}
                </span>
              )}
            </div>
            <h1 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {wo.assetName}
            </h1>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{wo.faultDescription}</p>
          </div>

          <div className="text-right">
            <SlaTimerBadge
              reportedAt={wo.reportedAt}
              slaDeadline={wo.slaDeadline}
              status={wo.status}
              escalationLevel={wo.escalationLevel}
            />
            <p className="mt-1.5 text-xs text-slate-500">
              Assigned to <strong className="text-slate-800 dark:text-slate-200">{wo.assignedTo}</strong>
            </p>
            {wo.signedOffBy && wo.signedOffAt && (
              <p className="mt-1 font-mono text-[11px] text-emerald-700 dark:text-emerald-400">
                Signed off: {formatDateTime(wo.signedOffAt)}
              </p>
            )}
          </div>
        </div>

        {/* Status Stepper: OPEN → ACKNOWLEDGED → IN_PROGRESS → PENDING_CAPA → CLOSED */}
        <div className="mt-6" aria-label="Work order status stepper">
          <div className="flex flex-col gap-2 lg:flex-row lg:items-center">
            {STEPS.map((step, idx) => {
              const isCompleted = idx < currentStepIndex || (wo.status === 'CLOSED' && idx === STEPS.length - 1);
              const isCurrent = wo.status === step.status;
              const isLockedStep = step.status === 'CLOSED' && capaLocked;

              return (
                <React.Fragment key={step.status}>
                  <button
                    type="button"
                    disabled={wo.status === 'CLOSED' || busy || isLockedStep}
                    onClick={() =>
                      step.status === 'CLOSED' ? handleCloseWorkOrder() : handleSaveDetails(step.status)
                    }
                    className={`flex flex-1 items-center justify-center gap-2 rounded-lg border px-3 py-2.5 text-xs font-semibold transition whitespace-nowrap ${
                      isCurrent
                        ? 'border-[#1D9E75] bg-[#1D9E75] text-white shadow-sm'
                        : isCompleted
                        ? 'border-emerald-200 bg-emerald-50 text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300'
                        : 'border-slate-200 bg-slate-50 text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                    }`}
                  >
                    {isLockedStep && !isCurrent ? (
                      <Lock className="h-3.5 w-3.5 shrink-0" />
                    ) : isCompleted && !isCurrent ? (
                      <Check className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <span className="font-mono text-[11px] opacity-80">{idx + 1}.</span>
                    )}
                    <span>{step.label}</span>
                  </button>
                  {idx < STEPS.length - 1 && (
                    <ArrowRight className="hidden h-4 w-4 shrink-0 text-slate-300 lg:block dark:text-slate-600" />
                  )}
                </React.Fragment>
              );
            })}
          </div>
        </div>
      </div>

      {/* Asset Header Card with Risk Score + Clinical Block Status */}
      <div
        className={`rounded-xl border p-5 ${
          wo.assetStatus === 'CLINICALLY_BLOCKED'
            ? 'border-rose-200 bg-rose-50/40 dark:border-rose-900/60 dark:bg-rose-950/20'
            : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-6">
            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Asset Equipment
              </span>
              <button
                type="button"
                onClick={() => navigate(`/assets/${wo.assetId}`)}
                className="mt-0.5 text-sm font-bold text-slate-900 hover:text-[#1D9E75] hover:underline dark:text-slate-100"
              >
                {wo.assetName}
              </button>
              <p className="font-mono text-xs text-slate-500">
                {wo.assetMakeModel || 'Medical Device'} · {wo.assetSerial || '—'}
              </p>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Criticality
              </span>
              <div className="mt-1">
                <CriticalityTag criticality={wo.assetCriticality || 'DIAGNOSTIC'} />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Risk Score
              </span>
              <div className="mt-1">
                <RiskScoreBadge score={wo.assetRiskScore ?? 0} />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Clinical Block Status
              </span>
              <div className="mt-1">
                <AssetStatusIndicator status={wo.assetStatus || 'ACTIVE'} />
              </div>
            </div>

            <div>
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Department
              </span>
              <div className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200">
                <Building2 className="h-3.5 w-3.5 text-slate-400" />
                <span>{wo.departmentName || 'Biomedical Unit'}</span>
                {wo.assetLocation && (
                  <span className="font-normal text-slate-500">· {wo.assetLocation}</span>
                )}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={() => navigate(`/assets/${wo.assetId}`)}
            className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            View Device Profile →
          </button>
        </div>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-xs font-medium ${
            feedback.type === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
          }`}
        >
          {feedback.type === 'error' ? (
            <AlertOctagon className="h-4 w-4 shrink-0" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          )}
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Main Engineering & CAPA Grid */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Technical Findings, Fault Description, Structured Parts Table, Labour */}
        <div
          className={`rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900 ${
            wo.capaRequired ? 'lg:col-span-5' : 'lg:col-span-12'
          }`}
        >
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
            Fault Report & Engineering Findings
          </h2>
          <div className="mt-4 space-y-4">
            <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-3 dark:border-slate-700 dark:bg-slate-800/60">
              <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                Reported Fault Description
              </span>
              <p className="mt-1 text-sm text-slate-800 dark:text-slate-200">{wo.faultDescription}</p>
            </div>

            <div>
              <label htmlFor="wo-findings" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Diagnostic Findings
              </label>
              <textarea
                id="wo-findings"
                rows={4}
                value={findings}
                onChange={(e) => setFindings(e.target.value)}
                placeholder="Document root inspection results, error codes, and functional safety verification..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            {/* Structured Parts Used Table */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Parts Used
                </span>
                <button
                  type="button"
                  disabled={wo.status === 'CLOSED'}
                  onClick={() => setPartsRows((prev) => [...prev, { name: '', qty: 1, cost: 0 }])}
                  className="inline-flex items-center gap-1 rounded-md border border-slate-200 px-2 py-1 text-[11px] font-semibold text-[#1D9E75] hover:bg-emerald-50 disabled:opacity-50 dark:border-slate-700 dark:hover:bg-emerald-950/30"
                >
                  <Plus className="h-3 w-3" />
                  Add Part
                </button>
              </div>

              <div className="mt-2 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
                <table className="w-full text-left text-xs">
                  <thead className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 dark:border-slate-700 dark:bg-slate-800/70">
                    <tr>
                      <th className="px-2.5 py-2">Part Name</th>
                      <th className="w-16 px-2 py-2 text-right">Qty</th>
                      <th className="w-24 px-2 py-2 text-right">Cost (₹)</th>
                      <th className="w-8 px-1.5 py-2" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {partsRows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="px-3 py-3 text-center text-[11px] text-slate-400">
                          No spare parts logged yet.
                        </td>
                      </tr>
                    ) : (
                      partsRows.map((part, idx) => (
                        <tr key={idx}>
                          <td className="px-2 py-1.5">
                            <input
                              type="text"
                              aria-label={`Part name ${idx + 1}`}
                              disabled={wo.status === 'CLOSED'}
                              value={part.name}
                              onChange={(e) =>
                                setPartsRows((prev) =>
                                  prev.map((row, i) => (i === idx ? { ...row, name: e.target.value } : row))
                                )
                              }
                              placeholder="Component / kit name"
                              className="w-full rounded border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <input
                              type="number"
                              min="1"
                              aria-label={`Part quantity ${idx + 1}`}
                              disabled={wo.status === 'CLOSED'}
                              value={part.qty}
                              onChange={(e) =>
                                setPartsRows((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, qty: Math.max(1, Number(e.target.value) || 1) } : row
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-1.5 py-1.5">
                            <input
                              type="number"
                              min="0"
                              step="50"
                              aria-label={`Part cost ${idx + 1}`}
                              disabled={wo.status === 'CLOSED'}
                              value={part.cost}
                              onChange={(e) =>
                                setPartsRows((prev) =>
                                  prev.map((row, i) =>
                                    i === idx ? { ...row, cost: Math.max(0, Number(e.target.value) || 0) } : row
                                  )
                                )
                              }
                              className="w-full rounded border border-slate-200 bg-white px-1.5 py-1 text-right font-mono text-xs tabular-nums dark:border-slate-700 dark:bg-slate-800"
                            />
                          </td>
                          <td className="px-1 py-1.5 text-center">
                            <button
                              type="button"
                              aria-label={`Remove part ${idx + 1}`}
                              disabled={wo.status === 'CLOSED'}
                              onClick={() => setPartsRows((prev) => prev.filter((_, i) => i !== idx))}
                              className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {partsRows.length > 0 && (
                    <tfoot className="border-t border-slate-200 bg-slate-50/70 font-mono text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                      <tr>
                        <td className="px-2.5 py-1.5" colSpan={2}>
                          Total Parts Cost
                        </td>
                        <td className="px-2 py-1.5 text-right tabular-nums" colSpan={2}>
                          ₹{partsTotalCost.toLocaleString('en-IN')}
                        </td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </div>

            <div>
              <label htmlFor="wo-labor" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Labour Hours
              </label>
              <input
                id="wo-labor"
                type="number"
                step="0.5"
                min="0"
                disabled={wo.status === 'CLOSED'}
                value={laborHours}
                onChange={(e) => setLaborHours(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm tabular-nums dark:border-slate-700 dark:bg-slate-800"
              />
            </div>

            <button
              type="button"
              disabled={busy || wo.status === 'CLOSED'}
              onClick={() => handleSaveDetails()}
              className="w-full rounded-lg bg-slate-900 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-slate-100 dark:text-slate-900"
            >
              Save Engineering Notes & Parts
            </button>
          </div>
        </div>

        {/* CAPA Section — ONLY visible when capaRequired=true; locked until IN_PROGRESS */}
        {wo.capaRequired && (
          <div
            id="capa-section"
            className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-7 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                  CAPA — 5-Why Root Cause & Corrective Action
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Mandatory closure gate: all 5 Whys, corrective action, action owner, due date, and effectiveness verification date are required before closing.
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1 text-xs font-semibold ${
                  !isCapaPanelUnlocked
                    ? 'text-slate-500 dark:text-slate-400'
                    : capaComplete
                    ? 'text-emerald-700 dark:text-emerald-400'
                    : 'text-amber-700 dark:text-amber-400'
                }`}
              >
                {!isCapaPanelUnlocked ? (
                  <>
                    <Lock className="h-4 w-4" />
                    Locked Until In Progress
                  </>
                ) : capaComplete ? (
                  <>
                    <ShieldCheck className="h-4 w-4" />
                    CAPA Complete & Verified
                  </>
                ) : (
                  <>
                    <Lock className="h-4 w-4" />
                    Closure Gate Active
                  </>
                )}
              </span>
            </div>

            {!isCapaPanelUnlocked ? (
              <div
                data-testid="capa-locked-panel"
                className="mt-5 flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-300 bg-slate-50/80 px-6 py-12 text-center dark:border-slate-700 dark:bg-slate-800/40"
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-400">
                  <Lock className="h-6 w-6" />
                </div>
                <h3 className="mt-4 text-sm font-bold text-slate-900 dark:text-slate-100">
                  CAPA Panel Locked — Work Order is Currently {wo.status}
                </h3>
                <p className="mt-1.5 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                  Life-support & critical incidents unlock the 5-Why Root Cause Analysis once an engineer starts active diagnostics at <span className="font-mono font-semibold">IN_PROGRESS</span> status.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleSaveDetails('IN_PROGRESS')}
                  className="mt-5 inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562] disabled:opacity-50"
                >
                  Move to In Progress to Unlock CAPA →
                </button>
              </div>
            ) : (
              <form onSubmit={handleSaveCapa} className="mt-4 space-y-3">
                <div>
                  <label htmlFor="capa-why1" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Why 1 (Direct Cause) *
                  </label>
                  <input
                    id="capa-why1"
                    type="text"
                    required
                    value={why1}
                    onChange={(e) => setWhy1(e.target.value)}
                    placeholder="Primary failure mechanism observed..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label htmlFor="capa-why2" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Why 2 *
                    </label>
                    <input
                      id="capa-why2"
                      type="text"
                      required
                      value={why2}
                      onChange={(e) => setWhy2(e.target.value)}
                      placeholder="Underlying technical factor..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="capa-why3" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Why 3 *
                    </label>
                    <input
                      id="capa-why3"
                      type="text"
                      required
                      value={why3}
                      onChange={(e) => setWhy3(e.target.value)}
                      placeholder="Process or inspection gap..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="capa-why4" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Why 4 *
                    </label>
                    <input
                      id="capa-why4"
                      type="text"
                      required
                      value={why4}
                      onChange={(e) => setWhy4(e.target.value)}
                      placeholder="Control or preventive interval gap..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="capa-why5" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Why 5 (Systemic Root Cause) *
                    </label>
                    <input
                      id="capa-why5"
                      type="text"
                      required
                      value={why5}
                      onChange={(e) => setWhy5(e.target.value)}
                      placeholder="Systemic root cause..."
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                {/* Auto-populated Root Cause Summary from Why 5 */}
                <div className="rounded-lg border border-emerald-200/80 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                  <label
                    htmlFor="capa-root-summary"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-emerald-800 dark:text-emerald-300"
                  >
                    Root Cause Summary (Auto-populated from Why 5)
                  </label>
                  <input
                    id="capa-root-summary"
                    type="text"
                    readOnly
                    value={why5.trim() || 'Complete Why 5 above to auto-populate systemic root cause summary...'}
                    className="mt-1 w-full border-0 bg-transparent p-0 text-xs font-medium text-slate-800 focus:outline-none dark:text-slate-200"
                  />
                </div>

                <div>
                  <label htmlFor="capa-action" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Corrective Action *
                  </label>
                  <textarea
                    id="capa-action"
                    rows={3}
                    required
                    value={correctiveAction}
                    onChange={(e) => setCorrectiveAction(e.target.value)}
                    placeholder="Permanent corrective engineering action and SOP update..."
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label htmlFor="capa-owner" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Action Owner *
                    </label>
                    <select
                      id="capa-owner"
                      required
                      value={actionOwner}
                      onChange={(e) => setActionOwner(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                    >
                      {ownerOptions.map((name) => (
                        <option key={name} value={name}>
                          {name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label htmlFor="capa-due" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Action Due Date *
                    </label>
                    <input
                      id="capa-due"
                      type="date"
                      required
                      value={actionDueDate}
                      onChange={(e) => setActionDueDate(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                  <div>
                    <label htmlFor="capa-eff-date" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                      Effectiveness Verification Date *
                    </label>
                    <input
                      id="capa-eff-date"
                      type="date"
                      required
                      value={effectivenessCheckDue}
                      onChange={(e) => setEffectivenessCheckDue(e.target.value)}
                      className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="capa-eff" className="block text-xs font-medium text-slate-600 dark:text-slate-400">
                    Effectiveness Verification Notes (Optional)
                  </label>
                  <input
                    id="capa-eff"
                    type="text"
                    value={effectivenessResult}
                    onChange={(e) => setEffectivenessResult(e.target.value)}
                    placeholder="e.g., Passed 24h burn-in & safety analyzer leakage test"
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                  <button
                    type="submit"
                    disabled={busy || !formFieldsComplete || wo.status === 'CLOSED'}
                    className="rounded-lg bg-[#1D9E75] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#178562] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Save CAPA Record
                  </button>
                  {wo.status !== 'CLOSED' && (
                    <button
                      type="button"
                      disabled={busy || capaLocked || !formFieldsComplete}
                      onClick={handleCloseWorkOrder}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-[#1D9E75] px-4 py-2.5 text-xs font-semibold text-[#1D9E75] hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-45 dark:hover:bg-emerald-950/30"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Close Work Order
                    </button>
                  )}
                </div>
              </form>
            )}
          </div>
        )}
      </div>

      {/* Digital Sign-Off & Closure Panel */}
      <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
              Digital Sign-Off & Clinical Release
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Authenticate technician verification and supervisor approval prior to closing the work order
            </p>
          </div>
          {wo.status === 'CLOSED' && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Closed & Released · {formatDateTime(wo.closedAt)}
            </span>
          )}
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="signoff-tech" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Technician Name (Auto-filled)
            </label>
            <input
              id="signoff-tech"
              type="text"
              disabled={wo.status === 'CLOSED'}
              value={technicianSignName}
              onChange={(e) => setTechnicianSignName(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <div>
            <label htmlFor="signoff-supervisor" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Supervisor Approval
            </label>
            <select
              id="signoff-supervisor"
              disabled={wo.status === 'CLOSED'}
              value={supervisorApproval}
              onChange={(e) => setSupervisorApproval(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              {supervisorOptions.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Timestamp (Auto)
            </span>
            <div className="mt-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 font-mono text-sm text-slate-600 tabular-nums dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
              {wo.signedOffAt ? formatDateTime(wo.signedOffAt) : formatDateTime(new Date().toISOString())}
            </div>
          </div>
        </div>

        {wo.status !== 'CLOSED' && (
          <div className="mt-4">
            <button
              type="button"
              disabled={busy || capaLocked || !technicianSignName.trim()}
              onClick={handleCloseWorkOrder}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#1D9E75] px-4 py-3 text-sm font-semibold text-white transition hover:bg-[#178562] disabled:cursor-not-allowed disabled:bg-slate-400"
            >
              {capaLocked ? <Lock className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}
              Close Work Order
            </button>
            {capaLocked && (
              <p className="mt-1.5 text-center text-[11px] font-medium text-amber-700 dark:text-amber-400">
                Complete and save all mandatory CAPA fields above to enable Work Order closure.
              </p>
            )}
          </div>
        )}
      </div>

      {/* Photo Attachments Grid & Activity Timeline */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Photo Attachments Grid */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Photo Attachments
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Field inspection captures, fault displays, and post-repair test photos
              </p>
            </div>
            <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
              {photos.length} attached
            </span>
          </div>

          <div className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="text"
              value={photoCaption}
              onChange={(e) => setPhotoCaption(e.target.value)}
              placeholder="Photo caption (e.g. Post-repair analyzer reading)"
              className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
            />
            <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-lg bg-[#1D9E75] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#178562] whitespace-nowrap">
              {uploadingPhoto ? <Camera className="h-3.5 w-3.5 animate-pulse" /> : <Upload className="h-3.5 w-3.5" />}
              <span>{uploadingPhoto ? 'Uploading...' : 'Attach Photo'}</span>
              <input
                type="file"
                accept="image/*"
                onChange={handlePhotoUpload}
                disabled={uploadingPhoto}
                className="sr-only"
              />
            </label>
          </div>

          {photos.length === 0 ? (
            <div className="mt-4 flex flex-col items-center justify-center rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center dark:border-slate-700">
              <ImageIcon className="h-6 w-6 text-slate-400" />
              <p className="mt-2 text-xs text-slate-500">No inspection photos attached yet.</p>
            </div>
          ) : (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {photos.map((photo) => (
                <button
                  key={photo.id}
                  type="button"
                  onClick={() => setLightboxPhoto(photo)}
                  className="group overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left transition hover:border-[#1D9E75] dark:border-slate-800 dark:bg-slate-800/60"
                >
                  <div className="aspect-[16/10] w-full overflow-hidden bg-slate-950">
                    <img
                      src={photo.imageUrl}
                      alt={photo.caption}
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.02]"
                    />
                  </div>
                  <div className="p-2.5">
                    <p className="line-clamp-1 text-xs font-semibold text-slate-800 dark:text-slate-100">
                      {photo.caption}
                    </p>
                    <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                      {photo.uploadedBy} · {formatDateTime(photo.createdAt)}
                    </p>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Activity Timeline */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 lg:col-span-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                Activity Timeline
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Audit trail of status transitions, engineering updates, CAPA, and sign-offs
              </p>
            </div>
            <Clock className="h-4 w-4 text-slate-400" />
          </div>

          {activities.length === 0 ? (
            <p className="mt-4 text-xs text-slate-500">No activity recorded yet.</p>
          ) : (
            <ol className="mt-4 space-y-4 border-l-2 border-slate-200 pl-4 dark:border-slate-700">
              {activities.map((item) => (
                <li key={item.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border-2 border-white bg-[#1D9E75] dark:border-slate-900" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                      {item.toStatus && item.fromStatus && item.fromStatus !== item.toStatus
                        ? `${item.fromStatus} → ${item.toStatus}`
                        : item.action.replace(/_/g, ' ')}
                    </span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatDateTime(item.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{item.note}</p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    By {item.performedBy}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>

      {/* Photo Lightbox */}
      {lightboxPhoto && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/75 p-4"
          onClick={() => setLightboxPhoto(null)}
        >
          <div
            className="w-full max-w-2xl overflow-hidden rounded-xl border border-slate-700 bg-slate-900 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-800 px-4 py-3">
              <div>
                <h3 className="text-sm font-semibold text-white">{lightboxPhoto.caption}</h3>
                <p className="font-mono text-[11px] text-slate-400">
                  {lightboxPhoto.uploadedBy} · {formatDateTime(lightboxPhoto.createdAt)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setLightboxPhoto(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[75vh] overflow-auto bg-slate-950 p-2">
              <img
                src={lightboxPhoto.imageUrl}
                alt={lightboxPhoto.caption}
                className="mx-auto max-h-[68vh] w-auto rounded object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const WorkOrderNewPage: React.FC = () => {
  const { apiFetch, navigate } = useAuth();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [qrInput, setQrInput] = useState('');
  const [assetId, setAssetId] = useState('');
  const [type, setType] = useState<WorkOrderType>('CORRECTIVE');
  const [priority, setPriority] = useState<WorkOrderPriority>('CRITICAL');
  const [assignedTo, setAssignedTo] = useState('Rajesh Patel');
  const [faultDescription, setFaultDescription] = useState('');
  const [capaRequired, setCapaRequired] = useState(true);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const preAssetId = params.get('assetId');
    apiFetch<Asset[]>('/assets').then((list) => {
      setAssets(list);
      const selected = list.find((a) => a.id === preAssetId) ?? list[0];
      if (selected) {
        setAssetId(selected.id);
        setPriority(derivePriorityFromCriticality(selected.criticality));
        setCapaRequired(selected.criticality === 'LIFE_SUPPORT');
      }
    });
  }, [apiFetch]);

  const handleAssetChange = (id: string) => {
    setAssetId(id);
    const found = assets.find((a) => a.id === id);
    if (found) {
      setPriority(derivePriorityFromCriticality(found.criticality));
      setCapaRequired(found.criticality === 'LIFE_SUPPORT');
    }
  };

  const handleQrLookup = () => {
    const clean = qrInput.trim().toLowerCase();
    if (!clean) return;
    const match = assets.find(
      (a) =>
        a.id.toLowerCase() === clean ||
        a.serialNumber.toLowerCase() === clean ||
        clean.includes(a.id.toLowerCase())
    );
    if (match) {
      handleAssetChange(match.id);
      setError(null);
    } else {
      setError('No matching device found for scanned QR code or serial number.');
    }
  };

  const toggleVoiceInput = () => {
    const SpeechRec =
      (window as unknown as { SpeechRecognition?: new () => unknown; webkitSpeechRecognition?: new () => unknown })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => unknown }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setError('Voice dictation is not supported in this browser; please type fault notes.');
      return;
    }

    const rec = new SpeechRec() as {
      lang: string;
      onresult: (ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
      onerror: () => void;
      onend: () => void;
      start: () => void;
    };
    rec.lang = 'en-US';
    setListening(true);
    rec.onresult = (event) => {
      const transcript = event.results[0]?.[0]?.transcript;
      if (transcript) {
        setFaultDescription((prev) => (prev ? `${prev} ${transcript}` : transcript));
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    rec.start();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!assetId || !faultDescription.trim()) {
      setError('Select an asset and enter the fault description.');
      return;
    }
    setSaving(true);
    try {
      const created = await apiFetch<WorkOrder>('/work-orders', {
        method: 'POST',
        body: {
          assetId,
          type,
          priority,
          assignedTo,
          faultDescription: faultDescription.trim(),
          capaRequired,
        },
        queueWhenOffline: true,
      });
      navigate(created.id ? `/work-orders/${created.id}` : '/work-orders');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create work order.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <button
        type="button"
        onClick={() => navigate('/work-orders')}
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Work Orders
      </button>

      <div className="rounded-xl border border-slate-200 bg-white p-6 sm:p-8 dark:border-slate-800 dark:bg-slate-900">
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
          Log Clinical Work Order
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Scan QR or select equipment — priority and CAPA gate auto-configure from clinical criticality
        </p>

        {/* QR Auto-Fill Bar */}
        <div className="mt-5 flex gap-2">
          <div className="relative flex-1">
            <QrCode className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <label htmlFor="wo-qr-scan" className="sr-only">
              Scan QR or Serial Number
            </label>
            <input
              id="wo-qr-scan"
              type="text"
              value={qrInput}
              onChange={(e) => setQrInput(e.target.value)}
              placeholder="Paste QR URL, Asset ID (ast-002), or Serial..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
            />
          </div>
          <button
            type="button"
            onClick={handleQrLookup}
            className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
          >
            Lookup QR
          </button>
        </div>

        <form onSubmit={handleSubmit} className="mt-5 space-y-4">
          <div>
            <label htmlFor="wo-asset-select" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Medical Equipment *
            </label>
            <select
              id="wo-asset-select"
              value={assetId}
              onChange={(e) => handleAssetChange(e.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} ({a.serialNumber}) — {a.criticality}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label htmlFor="wo-type" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Type
              </label>
              <select
                id="wo-type"
                value={type}
                onChange={(e) => setType(e.target.value as WorkOrderType)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="CORRECTIVE">Corrective</option>
                <option value="PREVENTIVE">Preventive</option>
                <option value="CALIBRATION">Calibration</option>
                <option value="INSPECTION">Inspection</option>
              </select>
            </div>

            <div>
              <label htmlFor="wo-priority" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Priority (Auto-Set)
              </label>
              <select
                id="wo-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              >
                <option value="CRITICAL">Critical (4h SLA)</option>
                <option value="HIGH">High (12h SLA)</option>
                <option value="MEDIUM">Medium (24h SLA)</option>
                <option value="LOW">Low (72h SLA)</option>
              </select>
            </div>

            <div>
              <label htmlFor="wo-assignee" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Assign To
              </label>
              <input
                id="wo-assignee"
                type="text"
                value={assignedTo}
                onChange={(e) => setAssignedTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm dark:border-slate-700 dark:bg-slate-800"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label htmlFor="wo-fault" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                Fault Description *
              </label>
              <button
                type="button"
                onClick={toggleVoiceInput}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#1D9E75] hover:underline"
              >
                {listening ? <MicOff className="h-3.5 w-3.5" /> : <Mic className="h-3.5 w-3.5" />}
                {listening ? 'Listening...' : 'Voice Dictation'}
              </button>
            </div>
            <textarea
              id="wo-fault"
              rows={4}
              required
              value={faultDescription}
              onChange={(e) => setFaultDescription(e.target.value)}
              placeholder="Describe alarm code, symptom, clinical impact..."
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
            />
          </div>

          <label className="flex items-center gap-2.5 text-xs font-medium text-slate-700 dark:text-slate-300">
            <input
              type="checkbox"
              checked={capaRequired}
              onChange={(e) => setCapaRequired(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300 accent-[#1D9E75]"
            />
            Enforce mandatory 5-Why CAPA gate before Work Order closure
          </label>

          {error && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-[#1D9E75] py-2.5 text-sm font-semibold text-white hover:bg-[#178562] disabled:opacity-60"
          >
            {saving ? 'Dispatching...' : 'Create Work Order'}
          </button>
        </form>
      </div>
    </div>
  );
};
