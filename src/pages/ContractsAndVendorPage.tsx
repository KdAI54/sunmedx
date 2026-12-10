import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  CheckCircle2,
  Download,
  FileText,
  Plus,
} from 'lucide-react';
import {
  AssetStatusIndicator,
  PriorityIndicator,
  RiskScoreBadge,
  SkeletonTable,
  SlaTimerBadge,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { Asset, Contract, Vendor, WorkOrder } from '../types/cmms';
import { downloadCsv } from '../utils/csvExport';

interface ContractItem extends Contract {
  daysRemaining?: number;
}

export const ContractsAndVendorPage: React.FC<{
  mode: 'contracts' | 'contract-detail' | 'vendor-portal';
  id?: string;
}> = ({ mode, id }) => {
  const { apiFetch, navigate } = useAuth();
  const [contracts, setContracts] = useState<ContractItem[]>([]);
  const [vendors, setVendors] = useState<Vendor[]>([]);
  const [contractDetail, setContractDetail] = useState<{
    contract: ContractItem;
    coveredAssets: Asset[];
  } | null>(null);
  const [vendorPayload, setVendorPayload] = useState<{
    vendor: Vendor | null;
    workOrders: WorkOrder[];
    assets: Asset[];
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const [visitNotes, setVisitNotes] = useState('');
  const [woReportNote, setWoReportNote] = useState('');
  const [selectedWoId, setSelectedWoId] = useState<string | null>(id ?? null);

  const load = () => {
    setLoading(true);
    if (mode === 'contracts') {
      Promise.all([apiFetch<ContractItem[]>('/contracts'), apiFetch<Vendor[]>('/vendors')])
        .then(([cList, vList]) => {
          setContracts(cList);
          setVendors(vList);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    } else if (mode === 'contract-detail' && id) {
      apiFetch<{ contract: ContractItem; coveredAssets: Asset[] }>(`/contracts/${id}`)
        .then(setContractDetail)
        .catch(() => {})
        .finally(() => setLoading(false));
    } else {
      apiFetch<{ vendor: Vendor | null; workOrders: WorkOrder[]; assets: Asset[] }>(
        '/vendor-portal/work-orders'
      )
        .then((res) => {
          setVendorPayload(res);
          if (!selectedWoId && res.workOrders[0]) setSelectedWoId(res.workOrders[0].id);
        })
        .catch(() => {})
        .finally(() => setLoading(false));
    }
  };

  useEffect(() => {
    load();
  }, [mode, id]);

  const handleLogVisit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !visitNotes.trim()) return;
    await apiFetch(`/contracts/${id}/visits`, {
      method: 'POST',
      body: { notes: visitNotes.trim() },
    });
    setVisitNotes('');
    load();
  };

  const handleVendorUpdateWo = async (woId: string, nextStatus: 'IN_PROGRESS' | 'PENDING_CAPA') => {
    await apiFetch(`/work-orders/${woId}`, {
      method: 'PUT',
      body: {
        status: nextStatus,
        findings: woReportNote.trim() || undefined,
      },
    });
    setWoReportNote('');
    load();
  };

  if (loading) return <SkeletonTable rows={6} cols={5} />;

  if (mode === 'contract-detail' && contractDetail) {
    const { contract, coveredAssets } = contractDetail;
    return (
      <div className="space-y-6">
        <button
          type="button"
          onClick={() => navigate('/contracts')}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Contracts
        </button>

        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <p className="font-mono text-xs text-slate-500">
                {contract.id.toUpperCase()} · {contract.contractType} · {contract.visitFrequency}
              </p>
              <h1 className="mt-1 font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
                {contract.vendorName}
              </h1>
            </div>
            <div className="text-right font-mono text-xs">
              <p className="font-bold text-slate-900 dark:text-slate-100">
                INR {contract.contractValue.toLocaleString()}
              </p>
              <p className={contract.status === 'ACTIVE' ? 'text-emerald-600' : 'text-amber-600'}>
                {contract.status} ({contract.daysRemaining}d remaining)
              </p>
            </div>
          </div>

          <div className="mt-6 grid grid-cols-1 gap-6 lg:grid-cols-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Covered Clinical Equipment ({coveredAssets.length})
              </h2>
              <div className="mt-3 space-y-2">
                {coveredAssets.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    onClick={() => navigate(`/assets/${a.id}`)}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-3.5 py-2.5 text-left text-xs hover:border-[#1D9E75] dark:border-slate-700"
                  >
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{a.name}</p>
                      <p className="font-mono text-slate-500">{a.serialNumber}</p>
                    </div>
                    <RiskScoreBadge score={a.riskScore} />
                  </button>
                ))}
              </div>
            </div>

            <div>
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Engineer Visit Log
              </h2>
              <form onSubmit={handleLogVisit} className="mt-3 flex gap-2">
                <input
                  type="text"
                  value={visitNotes}
                  onChange={(e) => setVisitNotes(e.target.value)}
                  placeholder="Log vendor service visit summary..."
                  className="flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-800"
                />
                <button
                  type="submit"
                  className="inline-flex items-center gap-1 rounded-lg bg-[#1D9E75] px-3 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Log
                </button>
              </form>
              <ul className="mt-3 space-y-2 text-xs">
                {(contract.visitLog ?? []).map((v, idx) => (
                  <li key={idx} className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-800/50">
                    <span className="font-mono font-semibold text-slate-500">{v.date}</span> ·{' '}
                    <span className="font-semibold text-slate-800 dark:text-slate-200">{v.engineer}</span>
                    <p className="mt-1 text-slate-600 dark:text-slate-400">{v.notes}</p>
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (mode === 'vendor-portal' && vendorPayload) {
    const activeWo = vendorPayload.workOrders.find((w) => w.id === selectedWoId) ?? vendorPayload.workOrders[0];
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-slate-100">
              Vendor Service Portal
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Sandboxed view for {vendorPayload.vendor?.name || 'Assigned Vendor'} · Performance Score:{' '}
              <span className="font-mono font-bold text-[#1D9E75]">
                {vendorPayload.vendor?.performanceScore ?? 90}/100
              </span>
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="space-y-3 lg:col-span-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
              Assigned Work Orders ({vendorPayload.workOrders.length})
            </h2>
            {vendorPayload.workOrders.map((wo) => (
              <button
                key={wo.id}
                type="button"
                onClick={() => setSelectedWoId(wo.id)}
                className={`block w-full rounded-xl border p-4 text-left transition ${
                  activeWo?.id === wo.id
                    ? 'border-[#1D9E75] bg-emerald-50/30 dark:bg-emerald-950/20'
                    : 'border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900'
                }`}
              >
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-bold">{wo.id.toUpperCase()}</span>
                  <PriorityIndicator priority={wo.priority} />
                </div>
                <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {wo.assetName}
                </p>
                <p className="mt-1 line-clamp-2 text-xs text-slate-500">{wo.faultDescription}</p>
                <div className="mt-2">
                  <SlaTimerBadge
                    reportedAt={wo.reportedAt}
                    slaDeadline={wo.slaDeadline}
                    status={wo.status}
                    escalationLevel={wo.escalationLevel}
                  />
                </div>
              </button>
            ))}
          </div>

          <div className="space-y-6 lg:col-span-7">
            {activeWo && (
              <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-slate-100">
                  Service Report — {activeWo.id.toUpperCase()} ({activeWo.assetName})
                </h2>
                <p className="mt-1 text-xs text-slate-500">Current Status: {activeWo.status}</p>
                <textarea
                  rows={4}
                  value={woReportNote}
                  onChange={(e) => setWoReportNote(e.target.value)}
                  placeholder="Enter vendor service report findings, spare parts fitted, and safety test pass notes..."
                  className="mt-4 w-full rounded-lg border border-slate-300 bg-white p-3 text-sm dark:border-slate-700 dark:bg-slate-800"
                />
                <div className="mt-3 flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleVendorUpdateWo(activeWo.id, 'IN_PROGRESS')}
                    className="rounded-lg border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                  >
                    Mark In Progress
                  </button>
                  <button
                    type="button"
                    onClick={() => handleVendorUpdateWo(activeWo.id, 'PENDING_CAPA')}
                    className="rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562]"
                  >
                    Submit Report & Move to Verification
                  </button>
                </div>
              </div>
            )}

            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100">
                Covered Devices ({vendorPayload.assets.length})
              </h2>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-slate-800">
                {vendorPayload.assets.map((a) => (
                  <div key={a.id} className="flex items-center justify-between py-2.5 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-slate-100">{a.name}</p>
                      <p className="font-mono text-slate-400">{a.serialNumber}</p>
                    </div>
                    <AssetStatusIndicator status={a.status} />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            AMC / CMC Contracts & Vendor SLA
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Automated 60/30/7-day renewal alerts and live vendor performance scoring
          </p>
        </div>
        <button
          type="button"
          onClick={() =>
            downloadCsv(
              'sunmedx-contracts.csv',
              ['ID', 'Vendor', 'Type', 'End Date', 'Days Remaining', 'Value', 'Status'],
              contracts.map((c) => [
                c.id,
                c.vendorName || c.vendorId,
                c.contractType,
                c.endDate.slice(0, 10),
                c.daysRemaining ?? '',
                c.contractValue,
                c.status,
              ])
            )
          }
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
        >
          <Download className="h-3.5 w-3.5" />
          Export CSV
        </button>
      </div>

      {/* Contracts Table */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
              <tr>
                <th className="px-4 py-3">Contract & Vendor</th>
                <th className="px-4 py-3">Type & SLA</th>
                <th className="px-4 py-3 text-right">Covered Assets</th>
                <th className="px-4 py-3 text-right">Value (INR)</th>
                <th className="px-4 py-3">Days to Expiry</th>
                <th className="px-4 py-3 text-right">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {contracts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => navigate(`/contracts/${c.id}`)}
                      className="font-semibold text-slate-900 hover:text-[#1D9E75] dark:text-slate-100"
                    >
                      {c.vendorName}
                    </button>
                    <div className="font-mono text-[11px] text-slate-400">
                      {c.id.toUpperCase()} · {c.visitFrequency}
                    </div>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs">
                    {c.contractType} · {c.responseTimeHours}h SLA
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {c.coveredAssetIds.length}
                  </td>
                  <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                    {c.contractValue.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-xs">
                    {c.status === 'ACTIVE' ? (
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-emerald-600 tabular-nums">
                        <CheckCircle2 className="h-3.5 w-3.5" />
                        {c.daysRemaining}d · ACTIVE
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 font-mono font-semibold text-amber-600 tabular-nums">
                        <AlertTriangle className="h-3.5 w-3.5" />
                        {c.daysRemaining}d · {c.status}
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      onClick={() => navigate(`/contracts/${c.id}`)}
                      className="inline-flex items-center gap-1 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200"
                    >
                      <FileText className="h-3.5 w-3.5" />
                      Open
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Vendor Performance Directory */}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {vendors.map((v) => (
          <div
            key={v.id}
            className="rounded-xl border border-slate-200 bg-white p-5 dark:border-slate-800 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2.5">
                <Building2 className="h-5 w-5 text-[#1D9E75]" />
                <div>
                  <h3 className="font-display text-sm font-bold text-slate-900 dark:text-slate-100">
                    {v.name}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {v.contactName} · {v.email}
                  </p>
                </div>
              </div>
              <span className="font-mono text-lg font-bold text-[#1D9E75] tabular-nums">
                {v.performanceScore}
              </span>
            </div>
            <div className="mt-4 grid grid-cols-3 gap-2 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
              <div>
                <p className="text-slate-400">Avg Response</p>
                <p className="font-mono font-semibold">{v.avgResponseTime}h</p>
              </div>
              <div>
                <p className="text-slate-400">First-Time Fix</p>
                <p className="font-mono font-semibold">{v.firstTimeFixRate}%</p>
              </div>
              <div>
                <p className="text-slate-400">SLA Compliance</p>
                <p className="font-mono font-semibold">{v.slaComplianceRate}%</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
