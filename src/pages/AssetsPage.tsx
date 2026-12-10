import React, { useEffect, useMemo, useState } from 'react';
import { ArrowUpDown, Download, Plus, QrCode, Search } from 'lucide-react';
import {
  AssetStatusIndicator,
  CriticalityTag,
  EmptyState,
  RiskScoreBadge,
  SkeletonTable,
} from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { Asset, Department } from '../types/cmms';
import { downloadCsv } from '../utils/csvExport';

type SortKey = 'name' | 'riskScore' | 'criticality' | 'status';
type StatusFilter = 'ALL' | 'ACTIVE' | 'CLINICALLY_BLOCKED' | 'UNDER_MAINTENANCE';
type RiskRange = 'ALL' | 'LOW' | 'MEDIUM' | 'HIGH';

const STATUS_FILTER_OPTIONS: Array<{ value: StatusFilter; label: string }> = [
  { value: 'ALL', label: 'All Statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'CLINICALLY_BLOCKED', label: 'Clinically Blocked' },
  { value: 'UNDER_MAINTENANCE', label: 'Under Maintenance' },
];

export const AssetsPage: React.FC = () => {
  const { apiFetch, navigate, user } = useAuth();
  const [assets, setAssets] = useState<Asset[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('ALL');
  const [critFilter, setCritFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [riskRange, setRiskRange] = useState<RiskRange>('ALL');
  const [sortKey, setSortKey] = useState<SortKey>('riskScore');
  const [sortAsc, setSortAsc] = useState(false);

  useEffect(() => {
    Promise.all([apiFetch<Asset[]>('/assets'), apiFetch<Department[]>('/departments')])
      .then(([assetList, deptList]) => {
        setAssets(assetList);
        setDepartments(deptList);
      })
      .catch(() => {
        setAssets([]);
      })
      .finally(() => setLoading(false));
  }, [apiFetch]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = assets.filter((a) => {
      if (deptFilter !== 'ALL' && a.departmentId !== deptFilter) return false;
      if (critFilter !== 'ALL' && a.criticality !== critFilter) return false;
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (riskRange === 'LOW' && a.riskScore >= 30) return false;
      if (riskRange === 'MEDIUM' && (a.riskScore < 30 || a.riskScore > 70)) return false;
      if (riskRange === 'HIGH' && a.riskScore <= 70) return false;
      if (
        q &&
        !(
          a.name.toLowerCase().includes(q) ||
          a.make.toLowerCase().includes(q) ||
          a.model.toLowerCase().includes(q) ||
          a.serialNumber.toLowerCase().includes(q) ||
          a.umdnsCode.toLowerCase().includes(q)
        )
      ) {
        return false;
      }
      return true;
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'riskScore') cmp = a.riskScore - b.riskScore;
      else cmp = String(a[sortKey]).localeCompare(String(b[sortKey]));
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [assets, search, deptFilter, critFilter, statusFilter, riskRange, sortKey, sortAsc]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((p) => !p);
    else {
      setSortKey(key);
      setSortAsc(key === 'name');
    }
  };

  const canOnboard =
    user && ['BME_HEAD', 'BME_TECHNICIAN', 'SUPER_ADMIN'].includes(user.role);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Equipment Register
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            {assets.length} biomedical assets · UMDNS/ECRI classification, criticality, and live risk scoring
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() =>
              downloadCsv(
                'sunmedx-equipment-register.csv',
                [
                  'ID',
                  'Asset Name',
                  'Make/Model',
                  'Serial No',
                  'Department',
                  'Criticality',
                  'Risk Score',
                  'Last PM',
                  'Cal. Due',
                  'Status',
                ],
                filtered.map((a) => [
                  a.id,
                  a.name,
                  `${a.make} ${a.model}`,
                  a.serialNumber,
                  a.departmentName || a.departmentId,
                  a.criticality,
                  a.riskScore,
                  a.lastPmDate ? a.lastPmDate.slice(0, 10) : '',
                  a.calibrationDueDate ? a.calibrationDueDate.slice(0, 10) : '',
                  a.status,
                ])
              )
            }
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>

          {canOnboard && (
            <button
              type="button"
              onClick={() => navigate('/assets/new')}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#1D9E75] px-4 py-2 text-xs font-semibold text-white hover:bg-[#178562] whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" />
              Onboard Asset
            </button>
          )}
        </div>
      </div>

      {/* Search, Status Pills & Filter Panel */}
      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by equipment status">
          {STATUS_FILTER_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              onClick={() => setStatusFilter(opt.value)}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                statusFilter === opt.value
                  ? opt.value === 'CLINICALLY_BLOCKED'
                    ? 'bg-rose-600 text-white'
                    : 'bg-[#1D9E75] text-white'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <label htmlFor="asset-search" className="sr-only">
              Search assets
            </label>
            <input
              id="asset-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, serial, make, or model..."
              className="w-full rounded-lg border border-slate-300 bg-white py-2 pl-9 pr-3 text-sm text-slate-900 outline-none focus:border-[#1D9E75] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100"
            />
          </div>

          <div>
            <label htmlFor="asset-dept-filter" className="sr-only">
              Department
            </label>
            <select
              id="asset-dept-filter"
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ALL">All Departments</option>
              {departments.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="asset-crit-filter" className="sr-only">
              Criticality
            </label>
            <select
              id="asset-crit-filter"
              value={critFilter}
              onChange={(e) => setCritFilter(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ALL">All Criticalities</option>
              <option value="LIFE_SUPPORT">Life Support</option>
              <option value="DIAGNOSTIC">Diagnostic</option>
              <option value="THERAPEUTIC">Therapeutic</option>
            </select>
          </div>

          <div>
            <label htmlFor="asset-risk-filter" className="sr-only">
              Risk Score Range
            </label>
            <select
              id="asset-risk-filter"
              value={riskRange}
              onChange={(e) => setRiskRange(e.target.value as RiskRange)}
              className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:border-slate-700 dark:bg-slate-800"
            >
              <option value="ALL">All Risk Scores</option>
              <option value="HIGH">High Risk (&gt;70)</option>
              <option value="MEDIUM">Medium Risk (30–70)</option>
              <option value="LOW">Low Risk (&lt;30)</option>
            </select>
          </div>
        </div>
      </div>

      {loading ? (
        <SkeletonTable rows={8} cols={8} />
      ) : filtered.length === 0 ? (
        <EmptyState
          title="No biomedical devices match your filters"
          description="Try clearing search criteria or onboard a new medical device to the hospital register."
          actionLabel={canOnboard ? 'Onboard First Asset' : undefined}
          onAction={canOnboard ? () => navigate('/assets/new') : undefined}
        />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                <tr>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Asset Name · Make / Model / Serial <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Department</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('criticality')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Criticality <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('riskScore')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Risk Score <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 whitespace-nowrap">Last PM</th>
                  <th className="px-3 py-3 whitespace-nowrap">Cal. Due</th>
                  <th className="px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('status')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 dark:hover:text-white"
                    >
                      Status <ArrowUpDown className="h-3 w-3" />
                    </button>
                  </th>
                  <th className="px-3 py-3 text-right whitespace-nowrap">QR</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filtered.map((asset) => {
                  const calDueSoon =
                    asset.calibrationDueDate &&
                    new Date(asset.calibrationDueDate).getTime() - Date.now() <= 14 * 24 * 60 * 60 * 1000;
                  const isBlocked = asset.status === 'CLINICALLY_BLOCKED';
                  return (
                    <tr
                      key={asset.id}
                      data-status={asset.status}
                      onClick={() => navigate(`/assets/${asset.id}`)}
                      className={`cursor-pointer transition-colors ${
                        isBlocked
                          ? 'bg-[#FEF2F2] hover:bg-rose-100/70 dark:bg-rose-950/25 dark:hover:bg-rose-950/40'
                          : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/assets/${asset.id}`);
                          }}
                          className="text-left font-semibold text-slate-900 hover:text-[#1D9E75] dark:text-slate-100"
                        >
                          {asset.name}
                        </button>
                        <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>
                            {asset.make} {asset.model}
                          </span>
                          <span>·</span>
                          <span className="font-mono text-[11px] font-medium text-slate-700 dark:text-slate-300">
                            {asset.serialNumber}
                          </span>
                          <span className="hidden sm:inline">· {asset.currentLocation}</span>
                        </div>
                      </td>
                      <td className="px-3 py-3 text-xs font-medium text-slate-700 dark:text-slate-300">
                        {asset.departmentName}
                      </td>
                      <td className="px-3 py-3">
                        <CriticalityTag criticality={asset.criticality} />
                      </td>
                      <td className="px-3 py-3">
                        <RiskScoreBadge score={asset.riskScore} />
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-slate-600 tabular-nums whitespace-nowrap dark:text-slate-400">
                        {asset.lastPmDate ? asset.lastPmDate.slice(0, 10) : '—'}
                      </td>
                      <td className="px-3 py-3 font-mono text-xs tabular-nums whitespace-nowrap">
                        {asset.calibrationDueDate ? (
                          <span
                            className={
                              calDueSoon
                                ? 'font-semibold text-amber-600 dark:text-amber-400'
                                : 'text-slate-600 dark:text-slate-400'
                            }
                          >
                            {asset.calibrationDueDate.slice(0, 10)}
                          </span>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                      <td className="px-3 py-3">
                        <AssetStatusIndicator status={asset.status} />
                      </td>
                      <td className="px-3 py-3 text-right">
                        <button
                          type="button"
                          title="Print Equipment Tag"
                          aria-label={`View QR label for ${asset.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            navigate(`/assets/${asset.id}/qr`);
                          }}
                          className="rounded-md border border-slate-200 bg-white/80 p-1.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-800"
                        >
                          <QrCode className="h-3.5 w-3.5" />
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
    </div>
  );
};
