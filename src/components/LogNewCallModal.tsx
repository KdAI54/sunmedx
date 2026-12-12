import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  CheckCircle2,
  MapPin,
  PhoneCall,
  QrCode,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type {
  Asset,
  Calibration,
  CallChannel,
  CallLog,
  CallPriority,
  ComplaintCategory,
  PreventiveMaintenanceSchedule,
  WorkOrder,
} from '../types/cmms';
import { deriveCallPriorityFromCriticality } from '../utils/cmmsRules';

const CHANNELS: CallChannel[] = ['Phone', 'WhatsApp', 'Walk-in', 'QR Scan', 'Email'];

const CATEGORIES: ComplaintCategory[] = [
  'Breakdown',
  'Alarm/Error',
  'Performance Issue',
  'Safety Concern',
  'Consumable/Accessory',
  'Request for Service',
  'Other',
];

const PRIORITIES: CallPriority[] = ['Critical', 'High', 'Medium', 'Low'];

const COMMON_DEPARTMENTS = ['ICU', 'OT', 'Radiology', 'ER', 'NICU', 'Dialysis', 'CSSD', 'Ward', 'OPD'];

interface AssetContextPayload {
  asset: Asset;
  workOrders: WorkOrder[];
  calibrations: Calibration[];
  pmSchedules: PreventiveMaintenanceSchedule[];
}

function inferCallDepartment(asset: Asset): string {
  const loc = (asset.currentLocation || '').toLowerCase();
  if (loc.includes('nicu')) return 'NICU';
  if (loc.includes('er ') || loc.includes('emergency') || loc.includes('stat lab')) return 'ER';
  if (loc.includes('ot') || asset.departmentId === 'dept-ot') return 'OT';
  if (loc.includes('radiology') || loc.includes('ct') || loc.includes('mri') || asset.departmentId === 'dept-img') {
    return 'Radiology';
  }
  if (loc.includes('icu') || asset.departmentId === 'dept-icu') return 'ICU';
  return asset.departmentName || 'ICU';
}

function extractAssetIdFromQrPayload(rawText: string, assets: Asset[]): Asset | null {
  const clean = rawText.trim();
  if (!clean) return null;
  const upper = clean.toUpperCase();
  const assetUrlMatch = clean.match(/\/assets\/([a-zA-Z0-9_-]+)/i);
  const directAstMatch = upper.match(/\b(AST-\d{3,}|ast-[a-zA-Z0-9_-]+)\b/i);
  const candidate = (assetUrlMatch?.[1] || directAstMatch?.[1] || clean).trim().toLowerCase();

  return (
    assets.find((a) => a.id.toLowerCase() === candidate) ||
    assets.find((a) => a.serialNumber.toLowerCase() === candidate) ||
    assets.find((a) => (a.rfidTag || '').toLowerCase() === candidate) ||
    null
  );
}

export const LogNewCallModal: React.FC<{
  isOpen: boolean;
  onClose: () => void;
  onCreated: (created: CallLog) => void;
  preselectedAssetId?: string;
}> = ({ isOpen, onClose, onCreated, preselectedAssetId }) => {
  const { apiFetch, navigate } = useAuth();

  const [assets, setAssets] = useState<Asset[]>([]);
  const [loadingAssets, setLoadingAssets] = useState(false);

  // Device selection
  const [deviceMode, setDeviceMode] = useState<'registered' | 'freetext'>('registered');
  const [deviceQuery, setDeviceQuery] = useState('');
  const [selectedAssetId, setSelectedAssetId] = useState<string>('');
  const [assetFreeText, setAssetFreeText] = useState('');
  const [assetContext, setAssetContext] = useState<AssetContextPayload | null>(null);
  const [loadingAssetCtx, setLoadingAssetCtx] = useState(false);

  // QR Scanner state
  const [qrOpen, setQrOpen] = useState(false);
  const [qrStatus, setQrStatus] = useState<string | null>(null);
  const [qrManualInput, setQrManualInput] = useState('');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const scanTimerRef = useRef<number | null>(null);

  // Form fields
  const [callerName, setCallerName] = useState('');
  const [callerDepartment, setCallerDepartment] = useState('ICU');
  const [callerPhone, setCallerPhone] = useState('');
  const [channel, setChannel] = useState<CallChannel>('Phone');
  const [complaintCategory, setComplaintCategory] = useState<ComplaintCategory>('Breakdown');
  const [priority, setPriority] = useState<CallPriority>('Medium');
  const [complaintDescription, setComplaintDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stopCamera = () => {
    if (scanTimerRef.current != null) {
      window.clearInterval(scanTimerRef.current);
      scanTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setQrOpen(false);
      return;
    }

    setError(null);
    if (assets.length === 0) {
      setLoadingAssets(true);
      apiFetch<Asset[]>('/assets')
        .then((list) => {
          setAssets(list);
          if (preselectedAssetId) {
            const match = list.find((a) => a.id === preselectedAssetId);
            if (match) {
              setDeviceMode('registered');
              setSelectedAssetId(match.id);
              setCallerDepartment(inferCallDepartment(match));
              setPriority(deriveCallPriorityFromCriticality(match.criticality));
            }
          }
        })
        .catch(() => {})
        .finally(() => setLoadingAssets(false));
    } else if (preselectedAssetId) {
      const match = assets.find((a) => a.id === preselectedAssetId);
      if (match) {
        setDeviceMode('registered');
        setSelectedAssetId(match.id);
        setCallerDepartment(inferCallDepartment(match));
        setPriority(deriveCallPriorityFromCriticality(match.criticality));
      }
    }

    return () => {
      stopCamera();
    };
  }, [isOpen, preselectedAssetId, apiFetch]);

  // Fetch block status & open work orders whenever a registered device is chosen
  useEffect(() => {
    if (!isOpen || deviceMode !== 'registered' || !selectedAssetId) {
      setAssetContext(null);
      return;
    }
    let cancelled = false;
    setLoadingAssetCtx(true);
    apiFetch<AssetContextPayload>(`/assets/${selectedAssetId}`)
      .then((ctx) => {
        if (!cancelled) setAssetContext(ctx);
      })
      .catch(() => {
        if (!cancelled) setAssetContext(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingAssetCtx(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, deviceMode, selectedAssetId, apiFetch]);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) ?? null,
    [assets, selectedAssetId]
  );

  const filteredAssets = useMemo(() => {
    const q = deviceQuery.trim().toLowerCase();
    if (!q) return assets;
    return assets.filter(
      (a) =>
        a.name.toLowerCase().includes(q) ||
        a.serialNumber.toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q) ||
        a.make.toLowerCase().includes(q) ||
        a.model.toLowerCase().includes(q) ||
        a.currentLocation.toLowerCase().includes(q)
    );
  }, [assets, deviceQuery]);

  const handleSelectAsset = (asset: Asset, fromQr = false) => {
    setDeviceMode('registered');
    setSelectedAssetId(asset.id);
    setCallerDepartment(inferCallDepartment(asset));
    setPriority(deriveCallPriorityFromCriticality(asset.criticality));
    if (fromQr) setChannel('QR Scan');
    setError(null);
  };

  const startQrScanner = async () => {
    setQrOpen(true);
    setQrStatus('Starting camera for SunMedX QR tag...');
    stopCamera();

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setQrStatus('Camera preview unavailable in this browser. Enter or scan an Asset ID (e.g. AST-001) below.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }

      const BarcodeDetectorCtor = (
        window as unknown as {
          BarcodeDetector?: new (opts?: { formats?: string[] }) => {
            detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
          };
        }
      ).BarcodeDetector;

      if (BarcodeDetectorCtor) {
        setQrStatus('Point camera at an equipment QR tag (AST-xxx)...');
        const detector = new BarcodeDetectorCtor({ formats: ['qr_code'] });
        scanTimerRef.current = window.setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            for (const code of codes) {
              if (!code.rawValue) continue;
              const matched = extractAssetIdFromQrPayload(code.rawValue, assets);
              if (matched) {
                handleSelectAsset(matched, true);
                stopCamera();
                setQrOpen(false);
                setQrStatus(null);
                return;
              }
            }
          } catch {
            // ignore transient frame read errors
          }
        }, 300);
      } else {
        setQrStatus(
          'Camera active. Automatic QR decoding is unsupported in this browser — enter Asset ID (AST-xxx) below.'
        );
      }
    } catch {
      setQrStatus('Camera permission denied or unavailable. Enter or paste an Asset ID (e.g. AST-001) below.');
    }
  };

  const handleQrManualLookup = () => {
    const matched = extractAssetIdFromQrPayload(qrManualInput, assets);
    if (!matched) {
      setQrStatus(`No asset matched "${qrManualInput.trim()}". Try AST-001, AST-002, or serial number.`);
      return;
    }
    handleSelectAsset(matched, true);
    setQrManualInput('');
    stopCamera();
    setQrOpen(false);
  };

  const openWorkOrders = useMemo(
    () => (assetContext?.workOrders ?? []).filter((w) => w.status !== 'CLOSED'),
    [assetContext]
  );

  const blockReason = useMemo(() => {
    if (!selectedAsset || selectedAsset.status !== 'CLINICALLY_BLOCKED') return null;
    const blockedCal = assetContext?.calibrations.find((c) => c.isClinicallyBlocked);
    const overduePm = assetContext?.pmSchedules.find((p) => p.status === 'OVERDUE');
    if (blockedCal) {
      return `Calibration failed (${blockedCal.protocolId} on ${blockedCal.performedAt.slice(0, 10)}) — ${blockedCal.postReading} ${blockedCal.unit} outside [${blockedCal.toleranceMin}–${blockedCal.toleranceMax}].`;
    }
    if (overduePm) {
      return `Overdue Preventive Maintenance (${overduePm.checklistTemplateId} due ${overduePm.nextDueAt.slice(0, 10)}).`;
    }
    return 'Device is flagged Clinically Blocked out of clinical service pending biomedical clearance.';
  }, [selectedAsset, assetContext]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!callerName.trim() || !callerDepartment.trim() || !complaintDescription.trim()) {
      setError('Caller name, department, and complaint description are required.');
      return;
    }
    if (deviceMode === 'registered' && !selectedAssetId) {
      setError('Select an equipment asset or switch to free-text device entry.');
      return;
    }
    if (deviceMode === 'freetext' && !assetFreeText.trim()) {
      setError('Enter free-text device details when the equipment is not in the register.');
      return;
    }

    setSubmitting(true);
    try {
      const created = await apiFetch<CallLog>('/call-logs', {
        method: 'POST',
        body: {
          callerName: callerName.trim(),
          callerDepartment: callerDepartment.trim(),
          callerPhone: callerPhone.trim() || null,
          channel,
          assetId: deviceMode === 'registered' ? selectedAssetId : null,
          assetFreeText: deviceMode === 'freetext' ? assetFreeText.trim() : null,
          complaintCategory,
          priority,
          complaintDescription: complaintDescription.trim(),
        },
      });
      window.dispatchEvent(new Event('sunmedx:call-logs-updated'));
      // Reset fields for next intake
      setCallerName('');
      setCallerPhone('');
      setComplaintDescription('');
      setAssetFreeText('');
      setSelectedAssetId('');
      setDeviceQuery('');
      onCreated(created);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save call log.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="log-new-call-title"
      className="fixed inset-0 z-50 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={() => {
        stopCamera();
        onClose();
      }}
    >
      <div
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl dark:bg-[#141836]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 bg-[#211D70] px-5 py-4 text-white dark:border-[#24284A]">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#D9232E]">
              <PhoneCall className="h-4 w-4 text-white" />
            </div>
            <div>
              <h2 id="log-new-call-title" className="font-display text-base font-bold">
                Log New Breakdown / Complaint Call
              </h2>
              <p className="text-[11px] text-indigo-200">
                NABH Call Register · Sets status New &amp; starts SLA response timer
              </p>
            </div>
          </div>
          <button
            type="button"
            aria-label="Close drawer"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            className="rounded-md p-1.5 text-indigo-200 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            {/* Equipment Picker + Scan QR */}
            <div className="space-y-2.5 rounded-xl border border-slate-200 bg-[#F7F8FC] p-4 dark:border-[#24284A] dark:bg-[#0D1025]">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="text-xs font-bold text-[#1A1759] dark:text-slate-100">
                  Equipment / Medical Device *
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (qrOpen) {
                        stopCamera();
                        setQrOpen(false);
                      } else {
                        void startQrScanner();
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-md border border-[#211D70] bg-white px-2.5 py-1 text-xs font-semibold text-[#211D70] hover:bg-indigo-50 dark:border-indigo-400 dark:bg-[#141836] dark:text-indigo-200"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    {qrOpen ? 'Close Scanner' : 'Scan QR'}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDeviceMode((m) => (m === 'registered' ? 'freetext' : 'registered'))
                    }
                    className="text-xs font-semibold text-[#D9232E] hover:underline dark:text-amber-400"
                  >
                    {deviceMode === 'registered'
                      ? 'Not in register?'
                      : 'Pick from register'}
                  </button>
                </div>
              </div>

              {/* Camera QR Scanner Panel */}
              {qrOpen && (
                <div className="space-y-2.5 rounded-lg border border-indigo-200 bg-white p-3 dark:border-indigo-900 dark:bg-[#141836]">
                  <div className="relative overflow-hidden rounded-lg bg-slate-950">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="h-44 w-full object-cover"
                    />
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                      <div className="h-28 w-28 rounded-lg border-2 border-[#14B8A6]/80" />
                    </div>
                  </div>
                  {qrStatus && (
                    <p className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300">
                      <Camera className="h-3.5 w-3.5 shrink-0 text-[#211D70] dark:text-indigo-300" />
                      <span>{qrStatus}</span>
                    </p>
                  )}
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={qrManualInput}
                      onChange={(e) => setQrManualInput(e.target.value)}
                      placeholder="Or enter QR tag (e.g. AST-001 or serial)..."
                      className="flex-1 rounded-md border border-slate-300 bg-white px-2.5 py-1.5 font-mono text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                    />
                    <button
                      type="button"
                      onClick={handleQrManualLookup}
                      className="rounded-md bg-[#211D70] px-3 py-1.5 text-xs font-semibold text-white hover:bg-[#181454]"
                    >
                      Match Tag
                    </button>
                  </div>
                </div>
              )}

              {deviceMode === 'registered' ? (
                <>
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
                    <input
                      type="text"
                      value={deviceQuery}
                      onChange={(e) => setDeviceQuery(e.target.value)}
                      placeholder={
                        loadingAssets
                          ? 'Loading equipment register...'
                          : 'Search device by name, serial number, or AST ID...'
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-8 pr-3 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#141836] dark:text-white"
                    />
                  </div>

                  <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 bg-white divide-y divide-slate-100 dark:border-[#24284A] dark:bg-[#141836] dark:divide-[#24284A]">
                    {filteredAssets.length === 0 ? (
                      <p className="p-3 text-center text-xs text-slate-500">
                        No registered devices match "{deviceQuery}". Switch to free-text entry if unregistered.
                      </p>
                    ) : (
                      filteredAssets.slice(0, 12).map((a) => {
                        const isPicked = a.id === selectedAssetId;
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => handleSelectAsset(a)}
                            className={`flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-xs transition-colors ${
                              isPicked
                                ? 'bg-indigo-50 dark:bg-indigo-950/60'
                                : 'hover:bg-slate-50 dark:hover:bg-[#1E234B]/50'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-[#1A1759] dark:text-slate-100">
                                {a.name}
                              </p>
                              <p className="truncate font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {a.id.toUpperCase()} · SN: {a.serialNumber} · {a.currentLocation}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                a.status === 'CLINICALLY_BLOCKED'
                                  ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                                  : a.criticality === 'LIFE_SUPPORT'
                                    ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                    : 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300'
                              }`}
                            >
                              {a.status === 'CLINICALLY_BLOCKED' ? 'BLOCKED' : a.criticality.replace('_', ' ')}
                            </span>
                          </button>
                        );
                      })
                    )}
                  </div>

                  {selectedAsset && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-white px-3 py-2 text-xs dark:border-indigo-900 dark:bg-[#141836]">
                      <div className="flex items-center gap-2 min-w-0">
                        <CheckCircle2 className="h-4 w-4 shrink-0 text-[#1D9E75]" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold text-[#1A1759] dark:text-white">
                            {selectedAsset.name} ({selectedAsset.serialNumber})
                          </p>
                          <p className="flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400">
                            <MapPin className="h-3 w-3 shrink-0" />
                            <span>
                              {selectedAsset.departmentName} · {selectedAsset.currentLocation}
                            </span>
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-[10px] font-bold text-[#211D70] dark:text-indigo-300">
                        {selectedAsset.id.toUpperCase()}
                      </span>
                    </div>
                  )}
                </>
              ) : (
                <div>
                  <input
                    type="text"
                    value={assetFreeText}
                    onChange={(e) => setAssetFreeText(e.target.value)}
                    placeholder="Enter device name, make/model, bay location, or serial..."
                    className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#141836] dark:text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    For portable/unregistered items; can be linked to an asset record later during Work Order conversion.
                  </p>
                </div>
              )}

              {/* Red Clinically Blocked Banner */}
              {blockReason && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-600 px-3.5 py-2.5 text-xs text-white"
                >
                  <Ban className="mt-0.5 h-4 w-4 shrink-0" />
                  <div>
                    <p className="font-bold">CLINICALLY BLOCKED DEVICE</p>
                    <p className="mt-0.5 text-rose-100">{blockReason}</p>
                  </div>
                </div>
              )}

              {/* Duplicate Open Work Order Warning */}
              {!loadingAssetCtx && openWorkOrders.length > 0 && (
                <div
                  role="status"
                  className="rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
                >
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <span>
                      Possible Duplicate: {openWorkOrders.length} Open Work Order
                      {openWorkOrders.length > 1 ? 's' : ''} on This Device
                    </span>
                  </div>
                  <ul className="mt-1.5 space-y-1">
                    {openWorkOrders.map((wo) => (
                      <li key={wo.id} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="truncate">
                          <strong className="font-mono">{wo.id.toUpperCase()}</strong> ({wo.status} · {wo.priority}):{' '}
                          {wo.faultDescription}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            navigate(`/work-orders/${wo.id}`);
                          }}
                          className="inline-flex shrink-0 items-center gap-1 font-semibold text-[#211D70] hover:underline dark:text-amber-300"
                        >
                          <Wrench className="h-3 w-3" />
                          View WO
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>

            {/* Caller & Channel Details */}
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div>
                <label htmlFor="call-caller-name" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Caller Name *
                </label>
                <input
                  id="call-caller-name"
                  type="text"
                  required
                  value={callerName}
                  onChange={(e) => setCallerName(e.target.value)}
                  placeholder="e.g. Dr. Kavita Rao"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="call-caller-dept" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Department *
                </label>
                <input
                  id="call-caller-dept"
                  list="sunmedx-dept-list"
                  required
                  value={callerDepartment}
                  onChange={(e) => setCallerDepartment(e.target.value)}
                  placeholder="Select or type department"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
                <datalist id="sunmedx-dept-list">
                  {COMMON_DEPARTMENTS.map((d) => (
                    <option key={d} value={d} />
                  ))}
                </datalist>
              </div>

              <div>
                <label htmlFor="call-caller-phone" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Caller Phone / Ext
                </label>
                <input
                  id="call-caller-phone"
                  type="tel"
                  value={callerPhone}
                  onChange={(e) => setCallerPhone(e.target.value)}
                  placeholder="+91 98201 ... or Ext 4102"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                />
              </div>

              <div>
                <label htmlFor="call-channel" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Intake Channel *
                </label>
                <select
                  id="call-channel"
                  value={channel}
                  onChange={(e) => setChannel(e.target.value as CallChannel)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                >
                  {CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="call-category" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Complaint Category *
                </label>
                <select
                  id="call-category"
                  value={complaintCategory}
                  onChange={(e) => setComplaintCategory(e.target.value as ComplaintCategory)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                >
                  {CATEGORIES.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="call-priority" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Priority *{' '}
                  {selectedAsset?.criticality === 'LIFE_SUPPORT' && (
                    <span className="ml-1 font-mono text-[10px] text-[#D9232E]">(Life Support Auto)</span>
                  )}
                </label>
                <select
                  id="call-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as CallPriority)}
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
                >
                  {PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      {p} ({p === 'Critical' ? '4h' : p === 'High' ? '12h' : p === 'Medium' ? '24h' : '72h'} SLA)
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="call-desc" className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                Complaint Description *
              </label>
              <textarea
                id="call-desc"
                rows={4}
                required
                value={complaintDescription}
                onChange={(e) => setComplaintDescription(e.target.value)}
                placeholder="Describe alarm message, clinical impact, error code, or immediate caller observation..."
                className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs outline-none focus:border-[#211D70] dark:border-slate-700 dark:bg-[#0D1025] dark:text-white"
              />
            </div>
          </div>

          {/* Sticky Footer */}
          <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 bg-slate-50 px-5 py-3.5 dark:border-[#24284A] dark:bg-[#0D1025]">
            <button
              type="button"
              onClick={() => {
                stopCamera();
                onClose();
              }}
              className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-[#141836] dark:text-slate-200"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
            >
              <PhoneCall className="h-3.5 w-3.5" />
              {submitting ? 'Logging Call...' : 'Save Call Log'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
