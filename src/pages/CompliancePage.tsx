import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  FileCheck2,
  Printer,
  ShieldCheck,
  X,
  XCircle,
} from 'lucide-react';
import { SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { AccreditationStandard, ComplianceRecord } from '../types/cmms';
import { buildAuditBinderPdf, type AuditBinderPayload } from '../utils/auditBinderPdf';
import {
  formatCallResponseDuration,
  formatPartsSummary,
  getComplianceScoreTone,
  type ComplianceSummary,
} from '../utils/cmmsRules';
import { downloadCsv } from '../utils/csvExport';

const QUADRANT_ORDER: AccreditationStandard[] = ['NABH', 'JCI', 'TJC', 'CDSCO'];

function getToneStyles(score: number) {
  const tone = getComplianceScoreTone(score);
  if (tone === 'red') {
    return {
      stroke: '#E11D48',
      text: 'text-rose-600 dark:text-rose-400',
      badge: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300',
      bar: 'bg-rose-500',
      label: 'Critical Gap (<60%)',
    };
  }
  if (tone === 'amber') {
    return {
      stroke: '#D97706',
      text: 'text-amber-600 dark:text-amber-400',
      badge: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300',
      bar: 'bg-amber-500',
      label: 'Moderate (60–80%)',
    };
  }
  return {
    stroke: '#1D9E75',
    text: 'text-[#1D9E75] dark:text-emerald-400',
    badge: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300',
    bar: 'bg-[#1D9E75]',
    label: 'Audit Ready (>80%)',
  };
}

const ScoreRing: React.FC<{ score: number; size?: number; strokeWidth?: number }> = ({
  score,
  size = 64,
  strokeWidth = 7,
}) => {
  const tone = getToneStyles(score);
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (Math.max(0, Math.min(100, score)) / 100) * circumference;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="shrink-0">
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
        stroke={tone.stroke}
        strokeWidth={strokeWidth}
        strokeLinecap="round"
        strokeDasharray={circumference}
        strokeDashoffset={dashOffset}
        transform={`rotate(-90 ${size / 2} ${size / 2})`}
      />
      <text
        x={size / 2}
        y={size / 2 + 5}
        textAnchor="middle"
        className="fill-slate-900 font-mono text-sm font-bold dark:fill-slate-100"
      >
        {score}%
      </text>
    </svg>
  );
};

export const CompliancePage: React.FC<{
  mode: 'overview' | 'standard' | 'binder';
  standard?: AccreditationStandard;
}> = ({ mode, standard }) => {
  const { apiFetch, navigate, user } = useAuth();
  const [summary, setSummary] = useState<ComplianceSummary | null>(null);
  const [records, setRecords] = useState<ComplianceRecord[]>([]);
  const [binderData, setBinderData] = useState<AuditBinderPayload | null>(null);
  const [loading, setLoading] = useState(true);

  const [binderStandard, setBinderStandard] = useState<string>(standard || 'NABH');
  const [showBinderModal, setShowBinderModal] = useState(false);
  const [generatingBinder, setGeneratingBinder] = useState(false);
  const [binderProgress, setBinderProgress] = useState(0);
  const [binderStage, setBinderStage] = useState('');
  const [generatedFileName, setGeneratedFileName] = useState<string | null>(null);
  const [lastBinderPayload, setLastBinderPayload] = useState<AuditBinderPayload | null>(null);
  const [inspectedClause, setInspectedClause] = useState<ComplianceRecord | null>(null);

  const load = () => {
    setLoading(true);
    if (mode === 'binder') {
      apiFetch<AuditBinderPayload>(`/compliance/binder?standard=${binderStandard}`)
        .then(setBinderData)
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      apiFetch<{ summary: ComplianceSummary; records: ComplianceRecord[] }>('/compliance/score')
        .then((res) => {
          setSummary(res.summary);
          setRecords(res.records);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  };

  useEffect(() => {
    if (standard) setBinderStandard(standard);
    load();
  }, [mode, standard]);

  const handleToggleClauseStatus = async (
    clause: ComplianceRecord,
    nextStatus: ComplianceRecord['status']
  ) => {
    await apiFetch(`/compliance/clauses/${clause.id}`, {
      method: 'PUT',
      body: { status: nextStatus },
    });
    load();
  };

  const handleGenerateAuditBinder = async () => {
    setShowBinderModal(true);
    setGeneratingBinder(true);
    setGeneratedFileName(null);
    setBinderProgress(18);
    setBinderStage('Collecting hospital accreditation scores & clause evidence...');

    try {
      const payload = await apiFetch<AuditBinderPayload>(
        `/compliance/binder?standard=${encodeURIComponent(binderStandard)}`
      );
      setLastBinderPayload(payload);
      setBinderProgress(48);
      setBinderStage('Compiling PM schedules & NABL calibration certificates...');
      await new Promise((r) => setTimeout(r, 180));

      setBinderProgress(78);
      setBinderStage('Assembling CAPA closure records, corrective WOs & technician credentials...');
      await new Promise((r) => setTimeout(r, 180));

      setBinderProgress(94);
      setBinderStage('Rendering multi-section PDF Audit Binder...');
      const fileName = await buildAuditBinderPdf(payload, binderStandard);

      setBinderProgress(100);
      setBinderStage(`Audit binder ready: ${fileName}`);
      setGeneratedFileName(fileName);
    } catch (err) {
      setBinderStage(err instanceof Error ? err.message : 'Failed to generate Audit Binder.');
    } finally {
      setGeneratingBinder(false);
    }
  };

  if (loading) return <SkeletonTable rows={6} cols={5} />;

  if (mode === 'binder' && binderData) {
    return (
      <div className="space-y-6">
        <div className="no-print flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => navigate('/compliance')}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Compliance Readiness
          </button>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void buildAuditBinderPdf(binderData, binderStandard)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
            >
              <Download className="h-4 w-4" />
              Download PDF Binder
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <Printer className="h-4 w-4" />
              Print View
            </button>
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-8 dark:border-slate-800 dark:bg-slate-900">
          <div className="border-b border-slate-200 pb-4 dark:border-slate-800">
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              SunMedX Accreditation Compliance Binder
            </h1>
            <p className="mt-1 text-sm text-slate-500">
              {binderData.hospital} · Generated {binderData.generatedAt.slice(0, 10)} · Overall Score:{' '}
              <strong className="font-mono text-[#1D9E75]">{binderData.summary.overallScore}%</strong>
            </p>
          </div>

          <h2 className="mt-6 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            1. Standard Clauses & Audit Status ({(binderData.allRecords || binderData.records).length})
          </h2>
          <table className="mt-3 w-full text-left text-xs">
            <thead className="border-b border-slate-200 text-slate-500 dark:border-slate-800">
              <tr>
                <th className="py-2">Standard</th>
                <th className="py-2">Clause</th>
                <th className="py-2">Requirement</th>
                <th className="py-2">Required Evidence</th>
                <th className="py-2">Evidence Linked</th>
                <th className="py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {(binderData.allRecords || binderData.records).map((r) => (
                <tr key={r.id}>
                  <td className="py-2.5 font-mono font-bold">{r.standard}</td>
                  <td className="py-2.5 font-mono">{r.clauseId}</td>
                  <td className="py-2.5">{r.clauseName}</td>
                  <td className="py-2.5 text-slate-500">{r.requiredEvidence}</td>
                  <td className="py-2.5 text-slate-600">{r.evidenceLinked || r.gapSummary}</td>
                  <td className="py-2.5 font-semibold">{r.status}</td>
                </tr>
              ))}
            </tbody>
          </table>

          <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            2. PM Completion Evidence ({binderData.pmEvidence.length})
          </h2>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {binderData.pmEvidence.map((pm) => (
              <li key={pm.id} className="font-mono">
                {pm.assetName} ({pm.assetSerial}) · {pm.standardClause} · {pm.checklistTemplateId} · Next Due{' '}
                {pm.nextDueAt.slice(0, 10)} · {pm.status}
              </li>
            ))}
          </ul>

          <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            3. Calibration Certificates ({binderData.calibrations.length})
          </h2>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {binderData.calibrations.map((c) => (
              <li key={c.id} className="font-mono">
                {c.id.toUpperCase()} · {c.assetName} · {c.protocolId} · {c.result} ({c.postReading} {c.unit})
              </li>
            ))}
          </ul>

          <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            4. CAPA Closure Records ({binderData.capaRecords.length})
          </h2>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {binderData.capaRecords.map((cp) => (
              <li key={cp.id}>
                <span className="font-mono font-semibold">{cp.id.toUpperCase()}</span> · {cp.assetName} ·{' '}
                {cp.rootCauseWhy5 || cp.rootCauseWhy1} · Action: {cp.correctiveAction} ({cp.actionOwner})
              </li>
            ))}
          </ul>

          <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            5. Corrective Work Order Log ({binderData.correctiveWorkOrders.length})
          </h2>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {binderData.correctiveWorkOrders.map((w) => (
              <li key={w.id} className="font-mono">
                {w.id.toUpperCase()} · {w.assetName} · {w.status} · Parts: {formatPartsSummary(w.partsUsed)} ·{' '}
                {w.laborHours}h
              </li>
            ))}
          </ul>

          <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
            6. Technician Qualification Records ({binderData.technicians.length})
          </h2>
          <ul className="mt-2 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
            {binderData.technicians.map((t) => (
              <li key={t.id}>
                <strong>{t.name}</strong> ({t.role}) — {t.qualification} · Closed {t.closedWorkOrders}/
                {t.totalWorkOrders} WOs
              </li>
            ))}
          </ul>

          {binderData.callLogSummary && (
            <>
              <h2 className="mt-8 font-display text-base font-bold text-slate-900 dark:text-slate-100">
                7. Call Log &amp; NABH Breakdown Complaint Register ({binderData.callLogSummary.totalCalls} Logged Calls)
              </h2>
              <div className="mt-2 grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-slate-500">Open / Unacknowledged</p>
                  <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                    {binderData.callLogSummary.openCalls} / {binderData.callLogSummary.unacknowledgedCount}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-slate-500">Avg Response Time</p>
                  <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                    {formatCallResponseDuration(binderData.callLogSummary.avgResponseMinutes)}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-slate-500">Converted to WO</p>
                  <p className="mt-0.5 font-mono font-bold text-slate-900 dark:text-slate-100">
                    {binderData.callLogSummary.convertedToWoCount}
                  </p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="text-slate-500">Repeat Failure Devices (90d)</p>
                  <p className="mt-0.5 font-mono font-bold text-amber-600 dark:text-amber-400">
                    {binderData.callLogSummary.repeatFailureDevices.length}
                  </p>
                </div>
              </div>
              <ul className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {binderData.callLogSummary.recentCalls.map((cl) => (
                  <li key={cl.id} className="font-mono">
                    {cl.id} · {cl.receivedAt.slice(0, 10)} · {cl.callerName} ({cl.callerDepartment}) ·{' '}
                    {cl.assetName || cl.assetFreeText || 'Unlisted'} · {cl.priority} · {cl.status}
                    {cl.linkedWorkOrderId ? ` · WO ${cl.linkedWorkOrderId.toUpperCase()}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
    );
  }

  const displayedRecords =
    mode === 'standard' && standard ? records.filter((r) => r.standard === standard) : records;
  const score = summary?.overallScore ?? 0;
  const overallTone = getToneStyles(score);
  const totalClauses = Math.max(1, summary?.totalClauses ?? 0);
  const compliantClauses = summary?.compliantClauses ?? 0;
  const partialClauses = summary?.pendingClauses ?? 0;
  const gapClauses = summary?.gapClauses ?? 0;

  // Multi-segment donut geometry
  const donutSize = 160;
  const donutStroke = 18;
  const donutRadius = (donutSize - donutStroke) / 2;
  const donutCircumference = 2 * Math.PI * donutRadius;
  const compliantLen = (compliantClauses / totalClauses) * donutCircumference;
  const partialLen = (partialClauses / totalClauses) * donutCircumference;
  const gapLen = (gapClauses / totalClauses) * donutCircumference;

  const canEdit = user && ['BME_HEAD', 'SUPER_ADMIN'].includes(user.role);

  const quadrantCards = QUADRANT_ORDER.map((stdName) => {
    const found = summary?.byStandard.find((s) => s.standard === stdName);
    const total = found?.total ?? 0;
    const compliant = found?.compliant ?? 0;
    return {
      standard: stdName,
      score: found?.score ?? 0,
      compliant,
      total,
      gapsCount: Math.max(0, total - compliant),
    };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Accreditation Readiness & Audit Binder
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Live NABH, JCI, TJC & CDSCO clause readiness mapped to preventive maintenance, calibration certificates, and CAPA evidence
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'sunmedx-compliance-clauses.csv',
                ['Standard', 'Clause ID', 'Clause Name', 'Required Evidence', 'Evidence Linked', 'Status'],
                displayedRecords.map((r) => [
                  r.standard,
                  r.clauseId,
                  r.clauseName,
                  r.requiredEvidence || '',
                  r.evidenceLinked || r.gapSummary || '',
                  r.status,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {/* Top Section — Four Score Cards Side by Side: NABH | JCI | TJC | CDSCO */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {quadrantCards.map((st) => {
          const stTone = getToneStyles(st.score);
          const isActive = standard === st.standard;
          return (
            <button
              key={st.standard}
              type="button"
              data-testid={`standard-card-${st.standard}`}
              onClick={() => navigate(isActive ? '/compliance' : `/compliance/${st.standard}`)}
              className={`flex items-center justify-between gap-4 rounded-xl border p-5 text-left transition ${
                isActive
                  ? 'border-[#1D9E75] bg-emerald-50/40 dark:bg-emerald-950/20'
                  : 'border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-slate-900'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100">
                    {st.standard}
                  </span>
                  <span className={`h-2 w-2 rounded-full ${stTone.bar}`} />
                </div>
                <p className={`mt-1.5 text-xs font-semibold ${stTone.text}`}>{stTone.label}</p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {st.gapsCount} {st.gapsCount === 1 ? 'clause' : 'clauses'} with gaps
                </p>
              </div>
              <ScoreRing score={st.score} size={72} strokeWidth={7} />
            </button>
          );
        })}
      </div>

      {/* Overall Readiness: Large Central Donut Chart + Breakdown Legend + Generate Audit Binder CTA */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col items-center justify-between gap-6 lg:flex-row">
          <div className="flex flex-col items-center gap-6 sm:flex-row">
            <svg
              width={donutSize}
              height={donutSize}
              viewBox={`0 0 ${donutSize} ${donutSize}`}
              className="shrink-0"
              aria-label={`Overall readiness ${score}%`}
            >
              <circle
                cx={donutSize / 2}
                cy={donutSize / 2}
                r={donutRadius}
                fill="none"
                stroke="currentColor"
                strokeWidth={donutStroke}
                className="text-slate-100 dark:text-slate-800"
              />
              {compliantLen > 0 && (
                <circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutRadius}
                  fill="none"
                  stroke="#1D9E75"
                  strokeWidth={donutStroke}
                  strokeDasharray={`${compliantLen} ${donutCircumference}`}
                  strokeDashoffset={0}
                  transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                />
              )}
              {partialLen > 0 && (
                <circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutRadius}
                  fill="none"
                  stroke="#D97706"
                  strokeWidth={donutStroke}
                  strokeDasharray={`${partialLen} ${donutCircumference}`}
                  strokeDashoffset={-compliantLen}
                  transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                />
              )}
              {gapLen > 0 && (
                <circle
                  cx={donutSize / 2}
                  cy={donutSize / 2}
                  r={donutRadius}
                  fill="none"
                  stroke="#E11D48"
                  strokeWidth={donutStroke}
                  strokeDasharray={`${gapLen} ${donutCircumference}`}
                  strokeDashoffset={-(compliantLen + partialLen)}
                  transform={`rotate(-90 ${donutSize / 2} ${donutSize / 2})`}
                />
              )}
              <text
                x={donutSize / 2}
                y={donutSize / 2 - 2}
                textAnchor="middle"
                className="fill-slate-900 font-mono text-3xl font-bold dark:fill-slate-100"
              >
                {score}%
              </text>
              <text
                x={donutSize / 2}
                y={donutSize / 2 + 16}
                textAnchor="middle"
                className="fill-slate-500 text-[10px] font-semibold uppercase tracking-wider dark:fill-slate-400"
              >
                Readiness
              </text>
            </svg>

            <div className="space-y-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Combined Hospital Accreditation Readiness
                </p>
                <div className="mt-1 flex items-center gap-2.5">
                  <span className="font-mono text-xl font-bold text-slate-900 dark:text-slate-100">
                    {compliantClauses} / {summary?.totalClauses ?? 0} Clauses Compliant
                  </span>
                  <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${overallTone.badge}`}>
                    {overallTone.label}
                  </span>
                </div>
              </div>

              {/* Breakdown Legend */}
              <div className="flex flex-wrap items-center gap-5 text-xs">
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-[#1D9E75]" />
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Compliant: <strong className="font-mono">{compliantClauses}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-amber-500" />
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Partial: <strong className="font-mono">{partialClauses}</strong>
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="h-3 w-3 rounded-sm bg-rose-600" />
                  <span className="font-medium text-slate-700 dark:text-slate-200">
                    Gap: <strong className="font-mono">{gapClauses}</strong>
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center shrink-0">
            <select
              aria-label="Select Audit Binder standard"
              value={binderStandard}
              onChange={(e) => setBinderStandard(e.target.value)}
              className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 font-mono text-xs font-semibold text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
            >
              <option value="NABH">NABH Binder</option>
              <option value="JCI">JCI Binder</option>
              <option value="TJC">TJC Binder</option>
              <option value="CDSCO">CDSCO Binder</option>
              <option value="ALL">All Standards</option>
            </select>

            <button
              type="button"
              disabled={generatingBinder}
              onClick={handleGenerateAuditBinder}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-[#1D9E75] px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-[#178562] whitespace-nowrap disabled:opacity-60"
            >
              <Download className="h-4 w-4" />
              Generate Audit Binder
            </button>
          </div>
        </div>
      </div>

      {/* Clause Status Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-[#1D9E75]" />
            <h2 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
              Clause Status Matrix {standard ? `· ${standard}` : '· All Accreditation Standards'}
            </h2>
          </div>
          {standard && (
            <button
              type="button"
              onClick={() => navigate('/compliance')}
              className="text-xs font-semibold text-[#1D9E75] hover:underline"
            >
              Show All Standards
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Standard</th>
                <th className="px-4 py-3">Clause ID</th>
                <th className="px-4 py-3">Clause Name</th>
                <th className="px-4 py-3">Required Evidence</th>
                <th className="px-4 py-3">Evidence Linked</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {displayedRecords.map((rec) => (
                <tr key={rec.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs font-bold text-slate-700 whitespace-nowrap dark:text-slate-200">
                    {rec.standard}
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap dark:text-slate-300">
                    {rec.clauseId}
                  </td>
                  <td className="px-4 py-3 text-sm font-medium text-slate-900 dark:text-slate-100">
                    {rec.clauseName}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {rec.requiredEvidence || 'Signed PM & calibration logs'}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    <div
                      className={`font-semibold ${
                        rec.status === 'GAP'
                          ? 'text-rose-700 dark:text-rose-400'
                          : rec.status === 'PENDING'
                            ? 'text-amber-700 dark:text-amber-400'
                            : 'text-emerald-700 dark:text-emerald-400'
                      }`}
                    >
                      {rec.evidenceLinked ||
                        `${rec.evidenceWorkOrderIds.length} WOs · ${rec.evidenceCalibrationIds.length} Calibrations`}
                    </div>
                    {rec.gapSummary && rec.gapSummary !== 'None' && (
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {rec.gapSummary}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 text-xs whitespace-nowrap">
                    {rec.status === 'COMPLIANT' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 font-semibold text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        Compliant
                      </span>
                    ) : rec.status === 'PENDING' ? (
                      <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 font-semibold text-amber-700 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        Partial
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 font-semibold text-rose-700 dark:border-rose-900 dark:bg-rose-950/60 dark:text-rose-300">
                        <XCircle className="h-3.5 w-3.5" />
                        Gap
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <div className="inline-flex items-center justify-end gap-2">
                      {canEdit && (
                        <select
                          aria-label={`Set compliance status for ${rec.clauseId}`}
                          value={rec.status}
                          onChange={(e) =>
                            handleToggleClauseStatus(rec, e.target.value as ComplianceRecord['status'])
                          }
                          className="rounded-md border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-800"
                        >
                          <option value="COMPLIANT">Compliant</option>
                          <option value="PENDING">Partial</option>
                          <option value="GAP">Gap</option>
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => setInspectedClause(rec)}
                        className="rounded-md border border-slate-200 px-2.5 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
                      >
                        Inspect
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Progress Bar Modal while Generating Audit Binder */}
      {showBinderModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="audit-binder-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-emerald-50 text-[#1D9E75] dark:bg-emerald-950/60">
                  <FileCheck2 className="h-5 w-5" />
                </div>
                <div>
                  <h3
                    id="audit-binder-modal-title"
                    className="font-display text-base font-bold text-slate-900 dark:text-slate-100"
                  >
                    {generatingBinder ? 'Generating Audit Binder' : 'Audit Binder Generated'}
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Standard: <span className="font-mono font-semibold">{binderStandard}</span>
                  </p>
                </div>
              </div>
              {!generatingBinder && (
                <button
                  type="button"
                  aria-label="Close modal"
                  onClick={() => setShowBinderModal(false)}
                  className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            <div className="mt-5" data-testid="audit-binder-progress">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-slate-700 dark:text-slate-200">{binderStage}</span>
                <span className="font-mono font-bold text-[#1D9E75] tabular-nums">{binderProgress}%</span>
              </div>
              <div
                role="progressbar"
                aria-valuenow={binderProgress}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
              >
                <div
                  className="h-full rounded-full bg-[#1D9E75] transition-all duration-300"
                  style={{ width: `${binderProgress}%` }}
                />
              </div>
            </div>

            {generatedFileName && (
              <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-xs text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
                Downloaded <span className="font-mono font-semibold">{generatedFileName}</span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center justify-end gap-2">
              {!generatingBinder && lastBinderPayload && (
                <button
                  type="button"
                  onClick={() => void buildAuditBinderPdf(lastBinderPayload, binderStandard)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Again
                </button>
              )}
              {!generatingBinder && (
                <button
                  type="button"
                  onClick={() => {
                    setShowBinderModal(false);
                    navigate('/compliance/binder');
                  }}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Preview Binder Online
                </button>
              )}
              {!generatingBinder && (
                <button
                  type="button"
                  onClick={() => setShowBinderModal(false)}
                  className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Close
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Clause Evidence Inspection Modal */}
      {inspectedClause && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="clause-inspect-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-xs"
        >
          <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3">
              <div>
                <span className="font-mono text-xs font-bold text-[#1D9E75]">
                  {inspectedClause.standard} · {inspectedClause.clauseId}
                </span>
                <h3
                  id="clause-inspect-title"
                  className="mt-1 font-display text-base font-bold text-slate-900 dark:text-slate-100"
                >
                  {inspectedClause.clauseName}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close evidence dialog"
                onClick={() => setInspectedClause(null)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 space-y-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="font-semibold text-slate-500">Required Evidence</p>
                <p className="mt-1 text-slate-800 dark:text-slate-200">
                  {inspectedClause.requiredEvidence || 'Signed PM & calibration logs'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                <p className="font-semibold text-slate-500">Evidence Linked</p>
                <p className="mt-1 font-semibold text-slate-900 dark:text-slate-100">
                  {inspectedClause.evidenceLinked || 'Verified in audit log'}
                </p>
                {inspectedClause.gapSummary && (
                  <p className="mt-1 text-slate-600 dark:text-slate-400">{inspectedClause.gapSummary}</p>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {inspectedClause.evidenceWorkOrderIds.map((woId) => (
                  <button
                    key={woId}
                    type="button"
                    onClick={() => {
                      setInspectedClause(null);
                      navigate(`/work-orders/${woId}`);
                    }}
                    className="rounded-md border border-slate-200 px-2.5 py-1 font-mono font-semibold text-[#1D9E75] hover:bg-emerald-50 dark:border-slate-700"
                  >
                    WO: {woId.toUpperCase()} →
                  </button>
                ))}
                {inspectedClause.evidenceCalibrationIds.map((calId) => (
                  <button
                    key={calId}
                    type="button"
                    onClick={() => {
                      setInspectedClause(null);
                      navigate(`/calibration/${calId}`);
                    }}
                    className="rounded-md border border-slate-200 px-2.5 py-1 font-mono font-semibold text-blue-600 hover:bg-blue-50 dark:border-slate-700"
                  >
                    CAL: {calId.toUpperCase()} →
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => {
                  setInspectedClause(null);
                  navigate('/compliance/binder');
                }}
                className="rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
              >
                Open Full Audit Binder
              </button>
              <button
                type="button"
                onClick={() => setInspectedClause(null)}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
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
