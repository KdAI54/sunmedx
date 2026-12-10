import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  ArrowLeft,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Eraser,
  FileCheck2,
  ShieldCheck,
  Trash2,
  Wrench,
} from 'lucide-react';
import { CriticalityTag, SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { PmExecutionRecord, PreventiveMaintenanceSchedule, WorkOrder } from '../types/cmms';
import type { PmEvaluation } from '../utils/cmmsRules';
import { buildPmCertificatePdf, type PmCertificatePdfPayload } from '../utils/pmCertificatePdf';
import {
  evaluateChecklistProgress,
  getChecklistStepsForTemplate,
  getMeasurementZone,
  getPmUrgency,
  isStepCompleted,
  type PmStepResponse,
} from '../utils/pmChecklists';

interface PmDetailPayload extends PreventiveMaintenanceSchedule {
  evaluation?: PmEvaluation;
  executions?: PmExecutionRecord[];
}

interface PmExecuteResponse extends PreventiveMaintenanceSchedule {
  executionId: string;
  checklistPassed: boolean;
  clinicalBlockLifted?: boolean;
  certificateUrl?: string;
  certificateFileName?: string;
  autoCreatedWorkOrder?: WorkOrder | null;
}

function readImageAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const raw = String(reader.result || '');
      const img = new Image();
      img.onload = () => {
        const maxDim = 960;
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(raw);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => resolve(raw);
      img.src = raw;
    };
    reader.onerror = () => reject(new Error('Failed to read image file'));
    reader.readAsDataURL(file);
  });
}

const STEP_TYPE_LABELS: Record<string, string> = {
  instruction: 'INSTRUCTION',
  number: 'MEASUREMENT',
  pass_fail: 'PASS_FAIL',
  photo: 'PHOTO',
  text: 'TEXT',
};

export const PmExecutionPage: React.FC<{ pmId: string }> = ({ pmId }) => {
  const { apiFetch, navigate, user } = useAuth();
  const [pm, setPm] = useState<PmDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [responses, setResponses] = useState<Record<string, PmStepResponse>>({});
  const [notes, setNotes] = useState('');
  const [signedBy, setSignedBy] = useState(user?.name || '');
  const [nowDisplay, setNowDisplay] = useState(
    () => new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC'
  );
  const [hasSignature, setHasSignature] = useState(false);
  const [execError, setExecError] = useState<string | null>(null);
  const [execBusy, setExecBusy] = useState(false);
  const [completionResult, setCompletionResult] = useState<{
    response: PmExecuteResponse;
    pdfPayload: PmCertificatePdfPayload;
    downloadedFileName: string;
    performedAt: string;
  } | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const drawingRef = useRef(false);
  const lastPointRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setLoading(true);
    setCompletionResult(null);
    apiFetch<PmDetailPayload>(`/pm-schedules/${pmId}`)
      .then((res) => {
        setPm(res);
      })
      .finally(() => setLoading(false));
  }, [apiFetch, pmId]);

  useEffect(() => {
    if (user?.name && !signedBy) setSignedBy(user.name);
  }, [user?.name, signedBy]);

  useEffect(() => {
    const timer = setInterval(() => {
      setNowDisplay(new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC');
    }, 30_000);
    return () => clearInterval(timer);
  }, []);

  const steps = useMemo(
    () => getChecklistStepsForTemplate(pm?.checklistTemplateId || 'CHK-STD-GEN'),
    [pm?.checklistTemplateId]
  );

  const progress = useMemo(
    () => evaluateChecklistProgress(steps, responses),
    [steps, responses]
  );

  const updateStepValue = (stepId: string, value: string) => {
    setExecError(null);
    setResponses((prev) => ({
      ...prev,
      [stepId]: {
        ...(prev[stepId] || { stepId, value: '' }),
        stepId,
        value,
      },
    }));
  };

  const updateStepComment = (stepId: string, comment: string) => {
    setExecError(null);
    setResponses((prev) => ({
      ...prev,
      [stepId]: {
        ...(prev[stepId] || { stepId, value: '' }),
        stepId,
        comment,
      },
    }));
  };

  const handleStepPhoto = async (stepId: string, file: File | null) => {
    if (!file) return;
    const dataUrl = await readImageAsDataUrl(file);
    setResponses((prev) => ({
      ...prev,
      [stepId]: {
        ...(prev[stepId] || { stepId, value: '' }),
        stepId,
        photoDataUrl: dataUrl,
        photoName: file.name,
      },
    }));
  };

  const removeStepPhoto = (stepId: string) => {
    setResponses((prev) => {
      const existing = prev[stepId];
      if (!existing) return prev;
      return {
        ...prev,
        [stepId]: {
          ...existing,
          photoDataUrl: undefined,
          photoName: undefined,
        },
      };
    });
  };

  // Signature Canvas Handlers
  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const scaleX = canvas.width / rect.width;
    const scaleY = canvas.height / rect.height;
    return {
      x: (e.clientX - rect.left) * scaleX,
      y: (e.clientY - rect.top) * scaleY,
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch {
      // Ignore synthetic pointer capture errors
    }
    drawingRef.current = true;
    const pt = getCanvasPoint(e);
    lastPointRef.current = pt;

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#0F1E2E';
      ctx.beginPath();
      ctx.arc(pt.x, pt.y, 1.5, 0, Math.PI * 2);
      ctx.fill();
      setHasSignature(true);
      setExecError(null);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx || !lastPointRef.current) return;

    const pt = getCanvasPoint(e);
    ctx.strokeStyle = '#0F1E2E';
    ctx.lineWidth = 2.4;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(lastPointRef.current.x, lastPointRef.current.y);
    ctx.lineTo(pt.x, pt.y);
    ctx.stroke();
    lastPointRef.current = pt;
    setHasSignature(true);
  };

  const handlePointerUp = () => {
    drawingRef.current = false;
    lastPointRef.current = null;
  };

  const clearSignature = () => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
    }
    setHasSignature(false);
  };

  const canSubmit = progress.allMandatoryComplete && Boolean(signedBy.trim()) && hasSignature && !execBusy;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setExecError(null);

    if (!progress.allMandatoryComplete) {
      setExecError(
        `Complete all mandatory checklist steps (${progress.mandatoryCompleted}/${progress.mandatoryTotal}) and provide comments for any failed items before sign-off.`
      );
      return;
    }
    if (!signedBy.trim()) {
      setExecError('Technician name is required for digital sign-off.');
      return;
    }
    if (!hasSignature || !canvasRef.current) {
      setExecError('Draw your digital signature on the signature pad before submitting.');
      return;
    }

    const signatureDataUrl = canvasRef.current.toDataURL('image/png');
    const stepResults = steps.map((s) => ({
      stepId: s.id,
      value: responses[s.id]?.value ?? '',
      comment: responses[s.id]?.comment?.trim() || undefined,
      photoDataUrl: responses[s.id]?.photoDataUrl,
      photoName: responses[s.id]?.photoName,
    }));

    setExecBusy(true);
    try {
      const performedAt = new Date().toISOString();
      const res = await apiFetch<PmExecuteResponse>(`/pm-schedules/${pmId}/execute`, {
        method: 'POST',
        body: {
          signedBy: signedBy.trim(),
          signatureDataUrl,
          stepResults,
          notes,
          checklistPassed: !progress.hasFailure,
        },
        queueWhenOffline: true,
      });

      const pdfPayload: PmCertificatePdfPayload = {
        executionId: res.executionId || `pmx-${pmId}`,
        assetName: pm?.assetName || pm?.assetId || 'Biomedical Device',
        assetSerial: pm?.assetSerial,
        departmentName: pm?.departmentName,
        checklistCode: pm?.checklistTemplateId || 'CHK-STD-GEN',
        standardClause: pm?.standardClause || 'NABH',
        performedBy: signedBy.trim(),
        performedAt,
        nextDueAt: res.nextDueAt || pm?.nextDueAt || performedAt,
        passed: res.checklistPassed ?? !progress.hasFailure,
        notes,
        signatureDataUrl,
        autoCreatedWorkOrderId: res.autoCreatedWorkOrder?.id ?? null,
        steps,
        responses,
      };
      const downloadedFileName = await buildPmCertificatePdf(pdfPayload, true);
      setCompletionResult({
        response: res,
        pdfPayload,
        downloadedFileName,
        performedAt,
      });
    } catch (err) {
      setExecError(err instanceof Error ? err.message : 'Unable to record PM execution.');
    } finally {
      setExecBusy(false);
    }
  };

  if (loading) return <SkeletonTable rows={6} cols={3} />;
  if (!pm) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <button
          type="button"
          onClick={() => navigate('/pm')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to PM Scheduler
        </button>
        <p className="text-sm text-rose-600">Preventive maintenance schedule not found.</p>
      </div>
    );
  }

  const urgencyInfo = getPmUrgency(pm.nextDueAt, pm.status);

  // Completion Summary View after Submit & Sign Off
  if (completionResult) {
    const { response, pdfPayload, downloadedFileName, performedAt } = completionResult;
    const passed = response.checklistPassed;
    return (
      <div className="mx-auto max-w-3xl space-y-6">
        <div
          data-testid="pm-completion-summary"
          className={`rounded-2xl border p-6 ${
            passed
              ? 'border-emerald-300 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30'
              : 'border-rose-300 bg-[#FEF2F2] dark:border-rose-800 dark:bg-rose-950/30'
          }`}
        >
          <div className="flex items-start gap-3">
            {passed ? (
              <ShieldCheck className="mt-0.5 h-6 w-6 shrink-0 text-[#1D9E75]" />
            ) : (
              <AlertOctagon className="mt-0.5 h-6 w-6 shrink-0 text-rose-600" />
            )}
            <div className="flex-1">
              <h1 className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                {passed
                  ? 'PM Checklist Completed & Signed Off'
                  : 'PM Completed with Failures — Device Flagged for Review'}
              </h1>
              <p className="mt-1 text-sm text-slate-700 dark:text-slate-300">
                {pm.assetName} ({pm.checklistTemplateId}) · Signed by{' '}
                <strong>{pdfPayload.performedBy}</strong> at{' '}
                <span className="font-mono">{performedAt.slice(0, 19).replace('T', ' ')} UTC</span>
              </p>

              <div className="mt-4 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 text-xs sm:grid-cols-3 dark:border-slate-800 dark:bg-slate-900">
                <div>
                  <p className="text-slate-500">Recalculated Next PM Due</p>
                  <p className="mt-0.5 font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                    {response.nextDueAt.slice(0, 10)}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Clinical Safety Status</p>
                  <p
                    className={`mt-0.5 font-semibold ${
                      passed ? 'text-[#1D9E75]' : 'text-rose-600'
                    }`}
                  >
                    {response.clinicalBlockLifted
                      ? 'Clinical Block Lifted (ACTIVE)'
                      : passed
                        ? 'Cleared for Clinical Use'
                        : 'Flagged for Engineering Review'}
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Certificate PDF</p>
                  <p className="mt-0.5 truncate font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {downloadedFileName}
                  </p>
                </div>
              </div>

              {response.autoCreatedWorkOrder && (
                <div className="mt-4 flex flex-col gap-3 rounded-xl border border-rose-300 bg-white p-4 sm:flex-row sm:items-center sm:justify-between dark:border-rose-800 dark:bg-slate-900">
                  <div className="flex items-start gap-2.5">
                    <Wrench className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
                    <div className="text-xs">
                      <p className="font-bold text-rose-700 dark:text-rose-300">
                        Auto-Created Corrective Work Order:{' '}
                        <span className="font-mono">
                          {response.autoCreatedWorkOrder.id.toUpperCase()}
                        </span>{' '}
                        ({response.autoCreatedWorkOrder.priority})
                      </p>
                      <p className="mt-0.5 text-slate-600 dark:text-slate-400">
                        {response.autoCreatedWorkOrder.faultDescription}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => navigate(`/work-orders/${response.autoCreatedWorkOrder!.id}`)}
                    className="shrink-0 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap"
                  >
                    Open Corrective WO →
                  </button>
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => void buildPmCertificatePdf(pdfPayload, true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download PM Certificate PDF
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`/assets/${pm.assetId}`)}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  View Device Profile
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/pm')}
                  className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  Back to PM Scheduler
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => navigate('/pm')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to PM Scheduler
        </button>

        <button
          type="button"
          onClick={() => navigate(`/assets/${pm.assetId}`)}
          className="text-xs font-semibold text-[#1D9E75] hover:underline"
        >
          View Device Profile →
        </button>
      </div>

      {/* Header + Progress Bar Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-slate-200 bg-slate-100 px-2.5 py-0.5 font-mono text-[11px] font-bold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {pm.checklistTemplateId}
              </span>
              <span className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-0.5 font-mono text-[11px] font-medium text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                {pm.standardClause} · {pm.triggerType}
              </span>
              {pm.assetCriticality && <CriticalityTag criticality={pm.assetCriticality} />}
            </div>

            <h1 className="mt-2 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              {pm.assetName || pm.assetId}
            </h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
              <span>
                {pm.departmentName}
                {pm.assetSerial ? ` · SN: ${pm.assetSerial}` : ''}
              </span>
              <span>
                Due Date:{' '}
                <strong className="font-mono text-slate-800 dark:text-slate-200">
                  {pm.nextDueAt.slice(0, 10)}
                </strong>{' '}
                ({urgencyInfo.countdownLabel})
              </span>
              <span>
                Assigned Technician:{' '}
                <strong className="text-slate-800 dark:text-slate-200">{pm.assignedTo}</strong>
              </span>
            </div>
          </div>

          {pm.evaluation?.shouldClinicallyBlock && (
            <div className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-[#FEF2F2] px-3 py-2 text-xs font-semibold text-rose-700 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-300">
              <AlertOctagon className="h-4 w-4 shrink-0" />
              Overdue Clinical Lockout Active — Passing sign-off restores clearance
            </div>
          )}
        </div>

        {/* Checklist Progress Bar ("Step X of Y" filling teal as steps complete) */}
        <div className="mt-5 rounded-xl border border-slate-100 bg-slate-50/80 p-4 dark:border-slate-800 dark:bg-slate-800/50">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-slate-800 dark:text-slate-100">
              Step {progress.completedSteps} of {progress.totalSteps} completed
              <span className="ml-2 font-normal text-slate-500 dark:text-slate-400">
                ({progress.mandatoryCompleted}/{progress.mandatoryTotal} mandatory)
              </span>
            </span>
            <div className="flex items-center gap-3">
              {progress.hasFailure && (
                <span className="inline-flex items-center gap-1 font-semibold text-rose-600 dark:text-rose-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {progress.failedStepIds.length} failed / out-of-range check(s)
                </span>
              )}
              <span className="font-mono font-bold text-[#1D9E75] tabular-nums">
                {progress.percent}%
              </span>
            </div>
          </div>
          <div
            role="progressbar"
            aria-valuenow={progress.percent}
            aria-valuemin={0}
            aria-valuemax={100}
            className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-700"
          >
            <div
              className="h-full rounded-full bg-[#1D9E75] transition-all duration-200"
              style={{ width: `${progress.percent}%` }}
            />
          </div>
        </div>
      </div>

      {/* Guided Steps Form */}
      <form onSubmit={handleSubmit} className="space-y-4">
        {steps.map((step) => {
          const resp = responses[step.id];
          const value = resp?.value ?? '';
          const comment = resp?.comment ?? '';
          const completed = isStepCompleted(step, resp);
          const zone = step.type === 'number' ? getMeasurementZone(step, value) : 'normal';
          const isFailedPassFail = step.type === 'pass_fail' && value === 'FAIL';
          const isErrorCard = zone === 'out_of_range' || isFailedPassFail;
          const isWarningCard = zone === 'near_limit';

          return (
            <div
              key={step.id}
              data-step-id={step.id}
              data-measurement-zone={step.type === 'number' ? zone : undefined}
              data-out-of-tolerance={zone === 'out_of_range' ? 'true' : 'false'}
              className={`rounded-xl border bg-white p-5 transition-colors dark:bg-slate-900 ${
                isErrorCard
                  ? 'border-rose-400 bg-[#FEF2F2]/60 dark:border-rose-700 dark:bg-rose-950/20'
                  : isWarningCard
                    ? 'border-amber-400 bg-amber-50/40 dark:border-amber-700 dark:bg-amber-950/20'
                    : completed
                      ? 'border-emerald-200 dark:border-emerald-800/70'
                      : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-400">
                      STEP {step.order}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        step.mandatory
                          ? 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                          : 'bg-slate-50 text-slate-500 dark:bg-slate-800/50 dark:text-slate-400'
                      }`}
                    >
                      {step.mandatory ? 'Mandatory' : 'Optional'}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                      {STEP_TYPE_LABELS[step.type] || step.type.toUpperCase()}
                    </span>
                  </div>
                  <h2 className="mt-1.5 font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {step.title}
                  </h2>
                </div>

                {completed && !isErrorCard && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400">
                    <CheckCircle2 className="h-4 w-4" />
                    Completed
                  </span>
                )}
              </div>

              {/* Input Area by Step Type */}
              <div className="mt-3">
                {/* 1. INSTRUCTION */}
                {step.type === 'instruction' && (
                  <div className="space-y-3">
                    <div className="rounded-lg border border-slate-200 bg-slate-50/80 px-4 py-3 text-xs leading-relaxed text-slate-700 dark:border-slate-800 dark:bg-slate-800/50 dark:text-slate-300">
                      {step.instruction}
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-2.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                      <input
                        type="checkbox"
                        checked={value === 'CONFIRMED'}
                        onChange={(e) =>
                          updateStepValue(step.id, e.target.checked ? 'CONFIRMED' : '')
                        }
                        className="h-4 w-4 rounded border-slate-300 text-[#1D9E75] focus:ring-[#1D9E75]"
                      />
                      <span>I confirm safety isolation and instruction completion</span>
                    </label>
                  </div>
                )}

                {/* 2. MEASUREMENT */}
                {step.type === 'number' && (
                  <div className="space-y-2">
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.instruction}
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <div className="relative w-52">
                        <label htmlFor={`step-input-${step.id}`} className="sr-only">
                          {step.title}
                        </label>
                        <input
                          id={`step-input-${step.id}`}
                          type="number"
                          step="any"
                          value={value}
                          onChange={(e) => updateStepValue(step.id, e.target.value)}
                          placeholder={step.placeholder || 'Enter reading'}
                          className={`w-full rounded-lg border px-3.5 py-2 pr-16 font-mono text-sm outline-none transition-colors ${
                            zone === 'out_of_range'
                              ? 'border-rose-500 bg-rose-50 text-rose-900 focus:border-rose-600 dark:border-rose-500 dark:bg-rose-950/60 dark:text-rose-100'
                              : zone === 'near_limit'
                                ? 'border-amber-500 bg-amber-50 text-amber-900 focus:border-amber-600 dark:border-amber-500 dark:bg-amber-950/50 dark:text-amber-100'
                                : 'border-slate-300 bg-white text-slate-900 focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100'
                          }`}
                        />
                        {step.unit && (
                          <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-mono text-xs text-slate-400">
                            {step.unit}
                          </span>
                        )}
                      </div>

                      <span className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-mono text-xs text-slate-600 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300">
                        Tolerance: [{step.toleranceMin}–{step.toleranceMax} {step.unit}]
                      </span>
                    </div>

                    {zone === 'out_of_range' && (
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-rose-600 dark:text-rose-400">
                        <AlertOctagon className="h-3.5 w-3.5 shrink-0" />
                        Out of range: {value} {step.unit} falls outside [{step.toleranceMin}–{step.toleranceMax} {step.unit}]. Submitting will trigger a corrective work order.
                      </p>
                    )}

                    {zone === 'near_limit' && (
                      <p className="flex items-center gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-400">
                        <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                        Caution: reading ({value} {step.unit}) is within 10% of the [{step.toleranceMin}–{step.toleranceMax} {step.unit}] tolerance limit.
                      </p>
                    )}
                  </div>
                )}

                {/* 3. PASS_FAIL */}
                {step.type === 'pass_fail' && (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.instruction}
                    </p>
                    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={step.title}>
                      {(['PASS', 'FAIL'] as const).map((choice) => {
                        const active = value === choice;
                        return (
                          <button
                            key={choice}
                            type="button"
                            onClick={() => updateStepValue(step.id, choice)}
                            className={`rounded-lg border px-4 py-2 text-xs font-bold transition-colors ${
                              active
                                ? choice === 'PASS'
                                  ? 'border-emerald-600 bg-[#1D9E75] text-white'
                                  : 'border-rose-600 bg-rose-600 text-white'
                                : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {choice === 'PASS' ? 'Pass' : 'Fail'}
                          </button>
                        );
                      })}
                    </div>

                    {isFailedPassFail && (
                      <div className="rounded-lg border border-rose-200 bg-white p-3 dark:border-rose-800 dark:bg-slate-900">
                        <label
                          htmlFor={`step-fail-comment-${step.id}`}
                          className="block text-xs font-semibold text-rose-700 dark:text-rose-300"
                        >
                          Mandatory Failure Comment *
                        </label>
                        <textarea
                          id={`step-fail-comment-${step.id}`}
                          rows={2}
                          required
                          value={comment}
                          onChange={(e) => updateStepComment(step.id, e.target.value)}
                          placeholder="Describe the observed failure condition (required for corrective work order)..."
                          className="mt-1.5 w-full rounded-lg border border-rose-300 bg-white p-2.5 text-xs text-slate-900 outline-none focus:border-rose-500 dark:border-rose-700 dark:bg-slate-800 dark:text-slate-100"
                        />
                      </div>
                    )}
                  </div>
                )}

                {/* 4. PHOTO */}
                {step.type === 'photo' && (
                  <div className="space-y-3">
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.instruction}
                    </p>
                    <div className="flex flex-wrap items-center gap-3">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700">
                        <Camera className="h-3.5 w-3.5 text-[#1D9E75]" />
                        <span>{resp?.photoDataUrl ? 'Replace Photo' : 'Upload / Capture Photo'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          aria-label={`Upload photo for ${step.title}`}
                          className="sr-only"
                          onChange={(e) => {
                            const file = e.target.files?.[0] || null;
                            void handleStepPhoto(step.id, file);
                            e.currentTarget.value = '';
                          }}
                        />
                      </label>

                      {resp?.photoDataUrl && (
                        <div className="flex items-center gap-2.5 rounded-lg border border-slate-200 bg-slate-50 p-1.5 pr-2.5 dark:border-slate-700 dark:bg-slate-800">
                          <img
                            src={resp.photoDataUrl}
                            alt={`Evidence for ${step.title}`}
                            className="h-12 w-16 rounded object-cover"
                          />
                          <span className="max-w-[180px] truncate text-xs text-slate-600 dark:text-slate-300">
                            {resp.photoName || 'evidence.jpg'}
                          </span>
                          <button
                            type="button"
                            onClick={() => removeStepPhoto(step.id)}
                            aria-label={`Remove photo for ${step.title}`}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}

                {/* 5. TEXT */}
                {step.type === 'text' && (
                  <div className="space-y-1.5">
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                      {step.instruction}
                    </p>
                    <label htmlFor={`step-input-${step.id}`} className="sr-only">
                      {step.title}
                    </label>
                    <textarea
                      id={`step-input-${step.id}`}
                      rows={2}
                      value={value}
                      onChange={(e) => updateStepValue(step.id, e.target.value)}
                      placeholder={step.placeholder || 'Enter clinical engineering observations...'}
                      className="w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-sm text-slate-900 outline-none focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                    />
                  </div>
                )}

                {/* Optional Photo Evidence for non-photo steps */}
                {step.type !== 'photo' && (
                  <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-2.5 dark:border-slate-800">
                    <label className="inline-flex cursor-pointer items-center gap-1.5 text-[11px] font-medium text-slate-500 hover:text-[#1D9E75] dark:text-slate-400">
                      <Camera className="h-3.5 w-3.5" />
                      <span>{resp?.photoDataUrl ? 'Replace attachment' : 'Attach step photo (optional)'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        aria-label={`Attach optional photo for ${step.title}`}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0] || null;
                          void handleStepPhoto(step.id, file);
                          e.currentTarget.value = '';
                        }}
                      />
                    </label>

                    {resp?.photoDataUrl && (
                      <div className="flex items-center gap-2 rounded-md border border-slate-200 bg-slate-50 px-2 py-1 dark:border-slate-700 dark:bg-slate-800">
                        <img
                          src={resp.photoDataUrl}
                          alt={`Attachment for ${step.title}`}
                          className="h-7 w-9 rounded object-cover"
                        />
                        <span className="max-w-[140px] truncate text-[11px] text-slate-600 dark:text-slate-300">
                          {resp.photoName || 'evidence.jpg'}
                        </span>
                        <button
                          type="button"
                          onClick={() => removeStepPhoto(step.id)}
                          aria-label={`Remove attachment for ${step.title}`}
                          className="text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          );
        })}

        {/* Summary Notes + Digital Sign-Off Footer */}
        <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div>
            <label htmlFor="pm-notes" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              Sign-Off Summary & Analyzer Reference
            </label>
            <textarea
              id="pm-notes"
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Optional summary notes, test analyzer serial number, or calibration reference..."
              className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm text-slate-900 outline-none focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div className="border-t border-slate-100 pt-5 dark:border-slate-800">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileCheck2 className="h-4 w-4 text-[#1D9E75]" />
                <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                  Digital Clinical Engineering Sign-Off
                </h2>
              </div>
              <span className="inline-flex items-center gap-1 font-mono text-xs text-slate-500 dark:text-slate-400">
                <Clock className="h-3.5 w-3.5" />
                {nowDisplay}
              </span>
            </div>

            <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="pm-sign" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Technician Name (Auto-Stamped) *
                </label>
                <input
                  id="pm-sign"
                  type="text"
                  required
                  value={signedBy}
                  onChange={(e) => setSignedBy(e.target.value)}
                  className="mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
                />
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  On submit, a signed PM certificate PDF is generated, next due date is recalculated, and any failures automatically open a corrective work order.
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="pm-signature-pad" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Technician Signature Pad *
                  </label>
                  <button
                    type="button"
                    onClick={clearSignature}
                    className="inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
                  >
                    <Eraser className="h-3 w-3" />
                    Clear
                  </button>
                </div>
                <div className="mt-1.5 overflow-hidden rounded-lg border border-slate-300 bg-white dark:border-slate-700">
                  <canvas
                    id="pm-signature-pad"
                    ref={canvasRef}
                    width={460}
                    height={130}
                    aria-label="Digital signature pad"
                    onPointerDown={handlePointerDown}
                    onPointerMove={handlePointerMove}
                    onPointerUp={handlePointerUp}
                    onPointerCancel={handlePointerUp}
                    className="h-32 w-full cursor-crosshair touch-none bg-white"
                  />
                </div>
                <p className="mt-1 text-[11px] text-slate-500">
                  {hasSignature ? 'Signature captured.' : 'Draw your signature inside the box above.'}
                </p>
              </div>
            </div>
          </div>

          {execError && (
            <div role="alert" className="rounded-lg border border-rose-200 bg-[#FEF2F2] px-4 py-3 text-xs font-medium text-rose-700">
              {execError}
            </div>
          )}

          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {!progress.allMandatoryComplete
                ? `Complete ${progress.mandatoryTotal - progress.mandatoryCompleted} remaining mandatory step(s) to enable Submit & Sign Off.`
                : !hasSignature
                  ? 'Draw your digital signature above to enable Submit & Sign Off.'
                  : progress.hasFailure
                    ? 'Failure recorded — submitting will generate PM certificate, flag device, and auto-create a corrective work order.'
                    : 'All mandatory steps and signature verified — ready to submit.'}
            </p>
            <button
              type="submit"
              disabled={!canSubmit}
              className="rounded-lg bg-[#1D9E75] px-6 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#178562] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
            >
              {execBusy ? 'Submitting & Generating PDF...' : 'Submit & Sign Off'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
};
