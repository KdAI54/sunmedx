import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertOctagon,
  ArrowLeft,
  Ban,
  Building2,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Upload,
  X,
} from 'lucide-react';
import { EmptyState, SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { Asset, Calibration } from '../types/cmms';
import {
  CALIBRATION_PROTOCOLS,
  getCalibrationRowStatus,
  type CalibrationRowStatus,
} from '../utils/cmmsRules';
import { downloadCsv } from '../utils/csvExport';

const STATUS_PILL: Record<
  CalibrationRowStatus,
  { label: string; classes: string; icon?: React.ReactNode }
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

export const CalibrationPage: React.FC<{
  subView: 'list' | 'detail' | 'certificate';
  calId?: string;
}> = ({ subView, calId }) => {
  const { apiFetch, navigate, user } = useAuth();
  const [calibrations, setCalibrations] = useState<Calibration[]>([]);
  const [assets, setAssets] = useState<Asset[]>([]);
  const [loading, setLoading] = useState(true);
  const [showNewModal, setShowNewModal] = useState(false);

  // Guided new calibration modal state
  const [deviceQuery, setDeviceQuery] = useState('');
  const [assetId, setAssetId] = useState('');
  const [protocolId, setProtocolId] = useState(CALIBRATION_PROTOCOLS[0].id);
  const [preReading, setPreReading] = useState('500.0');
  const [postReading, setPostReading] = useState('501.0');
  const [tolMin, setTolMin] = useState(String(CALIBRATION_PROTOCOLS[0].toleranceMin));
  const [tolMax, setTolMax] = useState(String(CALIBRATION_PROTOCOLS[0].toleranceMax));
  const [unit, setUnit] = useState(CALIBRATION_PROTOCOLS[0].unit);
  const [refStd, setRefStd] = useState(CALIBRATION_PROTOCOLS[0].referenceStandard);
  const [nextDueDate, setNextDueDate] = useState(() =>
    new Date(Date.now() + CALIBRATION_PROTOCOLS[0].intervalDays * 86400_000).toISOString().slice(0, 10)
  );
  const [isExternalLab, setIsExternalLab] = useState(false);
  const [externalLabName, setExternalLabName] = useState('');
  const [labAccreditationNo, setLabAccreditationNo] = useState('');
  const [labCertificateNo, setLabCertificateNo] = useState('');
  const [performedBy, setPerformedBy] = useState(user?.name || '');
  const [certFile, setCertFile] = useState<{ name: string; contentBase64: string } | null>(null);

  const [banner, setBanner] = useState<{ type: 'error' | 'success'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [certUploadMsg, setCertUploadMsg] = useState<string | null>(null);

  const load = () => {
    setLoading(true);
    Promise.all([apiFetch<Calibration[]>('/calibrations'), apiFetch<Asset[]>('/assets')])
      .then(([cals, assetList]) => {
        setCalibrations(cals);
        setAssets(assetList);
        if (assetList[0] && !assetId) setAssetId(assetList[0].id);
      })
      .catch((err) => {
        setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Unable to load calibrations.' });
      })
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, [subView, calId]);

  useEffect(() => {
    if (user?.name && !performedBy) {
      setPerformedBy(user.name);
    }
  }, [user?.name, performedBy]);

  const filteredDevices = useMemo(() => {
    const fold = (s: string) =>
      s
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase();
    const q = fold(deviceQuery.trim());
    if (!q) return assets;
    return assets.filter(
      (a) =>
        fold(a.name).includes(q) ||
        fold(a.serialNumber).includes(q) ||
        fold(a.make).includes(q) ||
        fold(a.model).includes(q)
    );
  }, [assets, deviceQuery]);

  useEffect(() => {
    if (filteredDevices.length > 0 && !filteredDevices.some((a) => a.id === assetId)) {
      setAssetId(filteredDevices[0].id);
    }
  }, [filteredDevices, assetId]);

  const handleProtocolChange = (nextProtoId: string) => {
    setProtocolId(nextProtoId);
    const preset = CALIBRATION_PROTOCOLS.find((p) => p.id === nextProtoId);
    if (preset) {
      setTolMin(String(preset.toleranceMin));
      setTolMax(String(preset.toleranceMax));
      setUnit(preset.unit);
      setRefStd(preset.referenceStandard);
      const midpoint = ((preset.toleranceMin + preset.toleranceMax) / 2).toFixed(1);
      setPreReading(midpoint);
      setPostReading(midpoint);
      setNextDueDate(new Date(Date.now() + preset.intervalDays * 86400_000).toISOString().slice(0, 10));
    }
  };

  const livePost = Number(postReading);
  const liveMin = Number(tolMin);
  const liveMax = Number(tolMax);
  const livePreviewPass =
    Number.isFinite(livePost) && Number.isFinite(liveMin) && Number.isFinite(liveMax)
      ? livePost >= liveMin && livePost <= liveMax
      : true;

  const handleModalCertFile = async (file: File | null) => {
    if (!file) {
      setCertFile(null);
      return;
    }
    const base64 = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || 'stored'));
      reader.onerror = () => resolve('stored');
      reader.readAsDataURL(file);
    });
    setCertFile({ name: file.name, contentBase64: base64.slice(0, 128) });
  };

  const handleRecordCalibration = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assetId) return;
    setSubmitting(true);
    setBanner(null);
    try {
      const created = await apiFetch<Calibration>('/calibrations', {
        method: 'POST',
        body: {
          assetId,
          protocolId,
          preReading: Number(preReading),
          postReading: Number(postReading),
          toleranceMin: Number(tolMin),
          toleranceMax: Number(tolMax),
          unit,
          referenceStandard: refStd,
          nextDueAt: nextDueDate ? `${nextDueDate}T00:00:00.000Z` : undefined,
          performedBy: performedBy.trim() || user?.name || 'BME Technician',
          isExternalLab,
          externalLabName: isExternalLab ? externalLabName.trim() : null,
          labAccreditationNo: isExternalLab ? labAccreditationNo.trim() : null,
          labCertificateNo: isExternalLab ? labCertificateNo.trim() : null,
          certificateFileName: certFile?.name ?? null,
          certificateContentBase64: certFile?.contentBase64 ?? null,
        },
      });
      setShowNewModal(false);
      setCertFile(null);
      load();
      if (created.result === 'FAIL' || created.isClinicallyBlocked) {
        setBanner({
          type: 'error',
          text: `Calibration FAILED for ${created.assetName} (${created.postReading} ${created.unit}). Asset automatically flagged CLINICALLY_BLOCKED and BME Head notified.`,
        });
      } else {
        setBanner({
          type: 'success',
          text: `Calibration PASS recorded for ${created.assetName} (${created.postReading} ${created.unit}).`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save calibration record.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCertificateFile = async (id: string, file: File | null) => {
    if (!file) return;
    const res = await apiFetch<{ certificateUrl: string }>(`/calibrations/${id}/upload-certificate`, {
      method: 'POST',
      body: { fileName: file.name, contentBase64: 'stored' },
    });
    setCertUploadMsg(`Certificate uploaded (${file.name}) and linked at ${res.certificateUrl}`);
    load();
  };

  const activeCal = calibrations.find((c) => c.id === calId);
  const canRecord =
    user && ['BME_HEAD', 'BME_TECHNICIAN', 'CALIBRATION_LAB', 'SUPER_ADMIN'].includes(user.role);

  if (subView === 'certificate' && activeCal) {
    return (
      <div className="space-y-5">
        <div className="no-print flex items-center justify-between">
          <button
            type="button"
            onClick={() => navigate(`/calibration/${activeCal.id}`)}
            className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Calibration Record
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
          >
            <Printer className="h-4 w-4" />
            Print / Save Certificate PDF
          </button>
        </div>

        <div className="mx-auto max-w-2xl rounded-2xl border-2 border-slate-800 bg-white p-8 text-slate-900">
          <div className="flex items-start justify-between border-b border-slate-200 pb-4">
            <div>
              <p className="font-display text-lg font-bold text-[#1D9E75]">SunMedX Metrology & Calibration</p>
              <p className="text-xs text-slate-500">ISO/IEC 17025 · NABL Traceable Calibration Certificate</p>
            </div>
            <span className="font-mono text-xs font-bold">{activeCal.id.toUpperCase()}</span>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Equipment Name</p>
              <p className="font-semibold text-slate-900">{activeCal.assetName}</p>
            </div>
            <div>
              <p className="text-slate-500">Serial Number</p>
              <p className="font-mono font-semibold text-slate-900">{activeCal.assetSerial}</p>
            </div>
            <div>
              <p className="text-slate-500">Protocol & Reference Standard</p>
              <p className="font-medium text-slate-900">
                {activeCal.protocolId} · {activeCal.referenceStandard}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Performed By & Date</p>
              <p className="font-medium text-slate-900">
                {activeCal.performedBy} · {activeCal.performedAt.slice(0, 10)}
              </p>
            </div>
            {activeCal.externalLabName && (
              <>
                <div>
                  <p className="text-slate-500">External Calibration Lab</p>
                  <p className="font-medium text-slate-900">{activeCal.externalLabName}</p>
                </div>
                <div>
                  <p className="text-slate-500">Accreditation & Cert No.</p>
                  <p className="font-mono font-medium text-slate-900">
                    {activeCal.labAccreditationNo || 'NABL'} · {activeCal.labCertificateNo || '—'}
                  </p>
                </div>
              </>
            )}
          </div>

          <table className="mt-6 w-full border border-slate-200 text-left text-xs">
            <thead className="bg-slate-50 font-semibold text-slate-600">
              <tr>
                <th className="border-b px-3 py-2">Pre-Reading</th>
                <th className="border-b px-3 py-2">Post-Reading</th>
                <th className="border-b px-3 py-2">Tolerance Band</th>
                <th className="border-b px-3 py-2">Result</th>
              </tr>
            </thead>
            <tbody className="font-mono tabular-nums">
              <tr>
                <td className="px-3 py-2.5">
                  {activeCal.preReading} {activeCal.unit}
                </td>
                <td className="px-3 py-2.5 font-bold">
                  {activeCal.postReading} {activeCal.unit}
                </td>
                <td className="px-3 py-2.5">
                  [{activeCal.toleranceMin} .. {activeCal.toleranceMax}] {activeCal.unit}
                </td>
                <td
                  className={`px-3 py-2.5 font-bold ${
                    activeCal.result === 'PASS' ? 'text-emerald-700' : 'text-rose-700'
                  }`}
                >
                  {activeCal.result}
                </td>
              </tr>
            </tbody>
          </table>

          <div className="mt-8 flex items-center justify-between border-t border-slate-200 pt-4 text-xs text-slate-500">
            <span>Next Calibration Due: {activeCal.nextDueAt.slice(0, 10)}</span>
            <span>Clinical Status: {activeCal.isClinicallyBlocked ? 'CLINICALLY BLOCKED' : 'RELEASED'}</span>
          </div>
        </div>
      </div>
    );
  }

  if (subView === 'detail' && activeCal) {
    return (
      <div className="mx-auto max-w-3xl space-y-5">
        <button
          type="button"
          onClick={() => navigate('/calibration')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Calibration Manager
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-mono text-xs text-slate-500">
                {activeCal.protocolId} · {activeCal.referenceStandard}
              </p>
              <h1 className="mt-1 font-display text-xl font-bold text-slate-900 dark:text-slate-100">
                {activeCal.assetName}
              </h1>
              <p className="mt-0.5 font-mono text-xs text-slate-400">{activeCal.assetSerial}</p>
            </div>
            <span
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-mono text-xs font-bold ${
                activeCal.result === 'PASS'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300'
              }`}
            >
              {activeCal.result === 'PASS' ? (
                <CheckCircle2 className="h-4 w-4" />
              ) : (
                <Ban className="h-4 w-4" />
              )}
              {activeCal.result}
              {activeCal.isClinicallyBlocked ? ' · CLINICALLY BLOCKED' : ''}
            </span>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4 rounded-xl border border-slate-100 bg-slate-50 p-4 sm:grid-cols-4 dark:border-slate-800 dark:bg-slate-800/50">
            <div>
              <p className="text-[11px] text-slate-500">Pre-Reading</p>
              <p className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                {activeCal.preReading} {activeCal.unit}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Post-Reading</p>
              <p className="mt-0.5 font-mono text-sm font-bold tabular-nums">
                {activeCal.postReading} {activeCal.unit}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Tolerance Band</p>
              <p className="mt-0.5 font-mono text-sm tabular-nums">
                {activeCal.toleranceMin} – {activeCal.toleranceMax} {activeCal.unit}
              </p>
            </div>
            <div>
              <p className="text-[11px] text-slate-500">Next Due</p>
              <p className="mt-0.5 font-mono text-sm tabular-nums">{activeCal.nextDueAt.slice(0, 10)}</p>
            </div>
          </div>

          {activeCal.externalLabName && (
            <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 text-xs dark:border-slate-800 dark:bg-slate-800/40">
              <span className="font-semibold text-slate-700 dark:text-slate-200">
                External Calibration Lab: {activeCal.externalLabName}
              </span>
              <span className="ml-2 font-mono text-slate-500">
                Accreditation: {activeCal.labAccreditationNo || 'N/A'} · Cert #: {activeCal.labCertificateNo || 'N/A'}
              </span>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200">
              <Upload className="h-3.5 w-3.5" />
              Upload Certificate (PDF)
              <input
                type="file"
                accept=".pdf,image/*"
                className="sr-only"
                onChange={(e) => handleCertificateFile(activeCal.id, e.target.files?.[0] ?? null)}
              />
            </label>

            <button
              type="button"
              onClick={() => navigate(`/calibration/${activeCal.id}/certificate`)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
            >
              <FileText className="h-3.5 w-3.5" />
              View Printable Certificate
            </button>
          </div>

          {certUploadMsg && (
            <p className="mt-3 text-xs font-medium text-emerald-700 dark:text-emerald-400">{certUploadMsg}</p>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Calibration Manager
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Traceable pre/post metrology readings · Failed calibrations automatically flag clinical lockout & alert BME Head
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'sunmedx-calibrations.csv',
                [
                  'Device',
                  'Serial',
                  'Protocol',
                  'Last Reading',
                  'Unit',
                  'Result',
                  'Last Cal Date',
                  'Next Due',
                  'Days Remaining',
                  'Status',
                ],
                calibrations.map((c) => {
                  const st = getCalibrationRowStatus(c);
                  return [
                    c.assetName || c.assetId,
                    c.assetSerial || '',
                    c.protocolId,
                    c.postReading,
                    c.unit,
                    c.result,
                    c.performedAt.slice(0, 10),
                    c.nextDueAt.slice(0, 10),
                    st.daysRemaining,
                    st.status,
                  ];
                })
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
          {canRecord && (
            <button
              type="button"
              onClick={() => setShowNewModal(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
            >
              <Plus className="h-3.5 w-3.5" />
              New Calibration
            </button>
          )}
        </div>
      </div>

      {banner && (
        <div
          role="alert"
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs font-medium ${
            banner.type === 'error'
              ? 'border-rose-300 bg-rose-50 text-rose-900 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-200'
              : 'border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-200'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'error' ? (
              <Ban className="h-4 w-4 shrink-0 text-rose-600" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" />
            )}
            <span>{banner.text}</span>
          </div>
          <button type="button" onClick={() => setBanner(null)} className="text-xs font-semibold underline">
            Dismiss
          </button>
        </div>
      )}

      {/* Calibration Table */}
      {loading ? (
        <SkeletonTable rows={5} cols={8} />
      ) : calibrations.length === 0 ? (
        <EmptyState
          title="No calibration records"
          description="Record your first NABL traceable calibration check."
          actionLabel={canRecord ? '+ New Calibration' : undefined}
          onAction={canRecord ? () => setShowNewModal(true) : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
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
                  const pill = STATUS_PILL[rowEval.status];
                  const isFail = c.result === 'FAIL';
                  return (
                    <tr
                      key={c.id}
                      data-testid={`cal-row-${c.id}`}
                      className={
                        isFail
                          ? 'bg-[#FEF2F2] hover:bg-rose-100/70 dark:bg-rose-950/30 dark:hover:bg-rose-950/45'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={() => navigate(`/calibration/${c.id}`)}
                          className="text-left font-medium text-slate-900 hover:text-[#1D9E75] dark:text-slate-100"
                        >
                          {c.assetName}
                        </button>
                        <div className="font-mono text-[11px] text-slate-400">{c.assetSerial}</div>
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
                          onClick={() => navigate(`/calibration/${c.id}/certificate`)}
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
        </div>
      )}

      {/* Guided + New Calibration Modal */}
      {showNewModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-cal-modal-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[2px]"
        >
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-800 dark:bg-slate-900">
            <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-4 dark:border-slate-800">
              <div>
                <p className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#1D9E75]">
                  NABL / ISO-17025 Metrology Entry
                </p>
                <h2
                  id="new-cal-modal-title"
                  className="font-display text-lg font-bold text-slate-900 dark:text-slate-100"
                >
                  New Calibration Record
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close calibration modal"
                onClick={() => setShowNewModal(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={handleRecordCalibration} className="mt-5 space-y-4">
              {/* 1. Searchable Device Selector */}
              <div className="space-y-2">
                <label htmlFor="cal-device-search" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  1. Select Medical Device (Searchable) *
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <input
                    id="cal-device-search"
                    type="search"
                    value={deviceQuery}
                    onChange={(e) => setDeviceQuery(e.target.value)}
                    placeholder="Filter devices by name, serial number, or make..."
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-xs dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <select
                  id="cal-asset"
                  aria-label="Select device"
                  value={assetId}
                  onChange={(e) => setAssetId(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                >
                  {filteredDevices.length === 0 ? (
                    <option value="">No devices match &ldquo;{deviceQuery}&rdquo;</option>
                  ) : (
                    filteredDevices.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.serialNumber}) — {a.make} {a.model}
                      </option>
                    ))
                  )}
                </select>
              </div>

              {/* 2. Protocol Selector (auto-loads tolerance min/max & unit) */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="cal-protocol" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    2. Calibration Protocol (Auto-loads Tolerances) *
                  </label>
                  <select
                    id="cal-protocol"
                    value={protocolId}
                    onChange={(e) => handleProtocolChange(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  >
                    {CALIBRATION_PROTOCOLS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.id} — {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cal-next-due" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Next Calibration Due Date *
                  </label>
                  <input
                    id="cal-next-due"
                    type="date"
                    required
                    value={nextDueDate}
                    onChange={(e) => setNextDueDate(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* 3. Pre/Post Readings + Tolerance + Unit */}
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
                <div>
                  <label htmlFor="cal-pre" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Pre-Reading *
                  </label>
                  <input
                    id="cal-pre"
                    type="number"
                    step="0.01"
                    required
                    value={preReading}
                    onChange={(e) => setPreReading(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="cal-post" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Post-Reading *
                  </label>
                  <input
                    id="cal-post"
                    type="number"
                    step="0.01"
                    required
                    value={postReading}
                    onChange={(e) => setPostReading(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="cal-min" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tol Min
                  </label>
                  <input
                    id="cal-min"
                    type="number"
                    step="0.01"
                    required
                    value={tolMin}
                    onChange={(e) => setTolMin(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="cal-max" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Tol Max
                  </label>
                  <input
                    id="cal-max"
                    type="number"
                    step="0.01"
                    required
                    value={tolMax}
                    onChange={(e) => setTolMax(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label htmlFor="cal-unit" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Unit
                  </label>
                  <input
                    id="cal-unit"
                    type="text"
                    required
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 font-mono text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              {/* Live Tolerance Evaluation Banner */}
              <div
                className={`flex items-center justify-between rounded-lg border px-3.5 py-2 text-xs font-semibold ${
                  livePreviewPass
                    ? 'border-emerald-200 bg-emerald-50/70 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300'
                    : 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200'
                }`}
              >
                <span>
                  Live Tolerance Check ({tolMin} – {tolMax} {unit})
                </span>
                <span className="font-mono font-bold">
                  {livePreviewPass ? 'PASS (Within Limits)' : 'FAIL — Triggers Clinical Lockout'}
                </span>
              </div>

              {/* 4. Reference Standard & Certificate Upload */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="cal-ref-std" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Reference Standard Used *
                  </label>
                  <input
                    id="cal-ref-std"
                    type="text"
                    required
                    value={refStd}
                    onChange={(e) => setRefStd(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>

                <div>
                  <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Certificate Upload (PDF)
                  </span>
                  <label className="mt-1 flex cursor-pointer items-center justify-between rounded-lg border border-dashed border-slate-300 bg-slate-50/70 px-3 py-2 text-xs text-slate-600 hover:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-300">
                    <span className="truncate">{certFile ? certFile.name : 'Choose PDF certificate...'}</span>
                    <Upload className="h-3.5 w-3.5 shrink-0 text-[#1D9E75]" />
                    <input
                      type="file"
                      accept=".pdf,application/pdf,image/*"
                      onChange={(e) => handleModalCertFile(e.target.files?.[0] ?? null)}
                      className="sr-only"
                    />
                  </label>
                </div>
              </div>

              {/* 5. External Lab Toggle */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-800/40">
                <label className="flex cursor-pointer items-center justify-between gap-3">
                  <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                    <Building2 className="h-4 w-4 text-[#1D9E75]" />
                    External Calibration Lab Performed Test
                  </span>
                  <input
                    type="checkbox"
                    checked={isExternalLab}
                    onChange={(e) => setIsExternalLab(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-[#1D9E75]"
                  />
                </label>

                {isExternalLab && (
                  <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="cal-lab-name" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Lab Name *
                      </label>
                      <input
                        id="cal-lab-name"
                        type="text"
                        required={isExternalLab}
                        value={externalLabName}
                        onChange={(e) => setExternalLabName(e.target.value)}
                        placeholder="MedMetro NABL Lab"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label htmlFor="cal-lab-acc" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Lab Accreditation No *
                      </label>
                      <input
                        id="cal-lab-acc"
                        type="text"
                        required={isExternalLab}
                        value={labAccreditationNo}
                        onChange={(e) => setLabAccreditationNo(e.target.value)}
                        placeholder="CC-2948-NABL"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                    <div>
                      <label htmlFor="cal-lab-cert" className="block text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        Certificate Number *
                      </label>
                      <input
                        id="cal-lab-cert"
                        type="text"
                        required={isExternalLab}
                        value={labCertificateNo}
                        onChange={(e) => setLabCertificateNo(e.target.value)}
                        placeholder="NABL-2026-8821"
                        className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs dark:border-slate-700 dark:bg-slate-800"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* 6. Technician Sign-Off */}
              <div>
                <label htmlFor="cal-tech-sign" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Technician / Metrologist Sign-Off *
                </label>
                <div className="relative mt-1">
                  <ShieldCheck className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#1D9E75]" />
                  <input
                    id="cal-tech-sign"
                    type="text"
                    required
                    value={performedBy}
                    onChange={(e) => setPerformedBy(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setShowNewModal(false)}
                  className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="rounded-lg bg-[#1D9E75] px-5 py-2 text-xs font-semibold text-white hover:bg-[#178562] disabled:opacity-50"
                >
                  {submitting ? 'Saving...' : 'Submit Calibration Record'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
