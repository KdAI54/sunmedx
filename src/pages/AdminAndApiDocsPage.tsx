import React, { useEffect, useState } from 'react';
import { Code2, Play, Plus, Search, Users } from 'lucide-react';
import { SkeletonTable } from '../components/ClinicalBadges';
import { useAuth } from '../context/AuthContext';
import type { UserRole } from '../types/cmms';

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  active: boolean;
  createdAt: string;
}

export const UsersAdminPage: React.FC = () => {
  const { apiFetch, user, previewClient } = useAuth();
  const inDemoOrTenantView = user?.role !== 'SUPER_ADMIN' || Boolean(previewClient);
  const [users, setUsers] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState<UserRole>('BME_TECHNICIAN');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    apiFetch<UserRow[]>(inDemoOrTenantView ? '/users?tenantOnly=1' : '/users')
      .then((rows) =>
        setUsers(inDemoOrTenantView ? rows.filter((r) => r.role !== 'SUPER_ADMIN') : rows)
      )
      .catch((e2) => setErr(e2 instanceof Error ? e2.message : 'Unable to load users.'))
      .finally(() => setLoading(false));
  }, [apiFetch, inDemoOrTenantView]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    if (!email.includes('@') || !name.trim() || password.length < 8) {
      setErr('Valid email, name, and password (8+ chars) are required.');
      return;
    }
    try {
      const created = await apiFetch<UserRow>('/users', {
        method: 'POST',
        body: { email, name, role, password },
      });
      setUsers((prev) => [...prev, created]);
      setEmail('');
      setName('');
      setPassword('');
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Unable to create user.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold text-[#211D70] dark:text-white">
          RBAC User &amp; Role Access
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Manage biomedical engineers, hospital administrators, external NABL labs, and AMC/CMC vendors
        </p>
      </div>

      {user?.role === 'SUPER_ADMIN' && !previewClient && (
        <form
          onSubmit={handleCreate}
          className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-5 sm:grid-cols-5 dark:border-[#24284A] dark:bg-[#141836]"
        >
          <input
            type="text"
            placeholder="Full Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
          />
          <input
            type="email"
            placeholder="Email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
          />
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as UserRole)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
          >
            <option value="BME_HEAD">BME Head</option>
            <option value="BME_TECHNICIAN">BME Technician</option>
            <option value="HOSPITAL_ADMIN">Hospital Admin</option>
            <option value="VENDOR">AMC/CMC Vendor</option>
            <option value="CALIBRATION_LAB">Calibration Lab</option>
            <option value="SUPER_ADMIN">Super Admin</option>
          </select>
          <input
            type="password"
            placeholder="Password (8+ chars)"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025]"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#B91C1C]"
          >
            <Plus className="h-3.5 w-3.5" />
            Add User
          </button>
          {err && <p className="sm:col-span-5 text-xs text-rose-600">{err}</p>}
        </form>
      )}

      {loading ? (
        <SkeletonTable rows={5} cols={4} />
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
          <table className="w-full text-left text-sm">
            <thead className="bg-[#211D70] text-xs font-semibold text-white">
              <tr>
                <th className="px-4 py-3">Name</th>
                <th className="px-4 py-3">Email</th>
                <th className="px-4 py-3">Role</th>
                <th className="px-4 py-3">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
              {users.map((u) => (
                <tr key={u.id} className="even:bg-[#F7F8FC]/60 dark:even:bg-[#191E42]/40">
                  <td className="px-4 py-3 font-medium text-[#1A1759] dark:text-slate-100">
                    <span className="inline-flex items-center gap-2">
                      <Users className="h-3.5 w-3.5 text-[#211D70] dark:text-amber-400" />
                      {u.name}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs text-slate-600 dark:text-slate-300">{u.email}</td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#211D70] dark:text-indigo-300">
                    {u.role}
                  </td>
                  <td className="px-4 py-3 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    {u.active ? 'Active' : 'Disabled'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

export const ApiDocsPage: React.FC = () => {
  const { apiFetch } = useAuth();
  const [spec, setSpec] = useState<{
    info?: { title: string; version: string; description: string };
    paths?: Record<string, Record<string, { summary?: string }>>;
  } | null>(null);
  const [methodFilter, setMethodFilter] = useState<'ALL' | 'GET' | 'POST' | 'PUT' | 'DELETE'>('ALL');
  const [query, setQuery] = useState('');
  const [probePath, setProbePath] = useState<string | null>(null);
  const [probeOutput, setProbeOutput] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);

  useEffect(() => {
    apiFetch<typeof spec>('/openapi.json').then(setSpec).catch(() => {});
  }, [apiFetch]);

  const rows = React.useMemo(() => {
    if (!spec?.paths) return [];
    const list: Array<{ method: string; endpoint: string; summary: string }> = [];
    for (const [endpoint, methods] of Object.entries(spec.paths)) {
      for (const [method, meta] of Object.entries(methods)) {
        list.push({
          method: method.toUpperCase(),
          endpoint,
          summary: meta.summary || 'CMMS REST operation',
        });
      }
    }
    const q = query.trim().toLowerCase();
    return list.filter((item) => {
      if (methodFilter !== 'ALL' && item.method !== methodFilter) return false;
      if (!q) return true;
      return item.endpoint.toLowerCase().includes(q) || item.summary.toLowerCase().includes(q);
    });
  }, [spec, methodFilter, query]);

  const handleTestGet = async (endpoint: string) => {
    if (endpoint.includes('{')) return;
    setProbePath(`/api/v1${endpoint}`);
    setProbing(true);
    try {
      const data = await apiFetch<unknown>(endpoint);
      setProbeOutput(JSON.stringify(data, null, 2).slice(0, 2600));
    } catch (err) {
      setProbeOutput(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setProbing(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* BITS-Inspired Deep Royal Indigo Backend Header Banner */}
      <div className="overflow-hidden rounded-xl border border-[#2D2880] border-b-4 border-b-[#D9232E] bg-[#211D70] p-6 text-white">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-[#FBBF24]">
              OpenAPI {spec?.info?.version || '3.0.3'} · Backend Interface Explorer
            </p>
            <h1 className="mt-1.5 font-display text-2xl font-bold tracking-tight text-white">
              {spec?.info?.title || 'SunMedX Biomedical CMMS REST API'}
            </h1>
            <p className="mt-1 max-w-2xl text-sm text-indigo-100/85">
              {spec?.info?.description ||
                'Authenticated JSON endpoints powering hospital asset telemetry, SLA escalation, calibration lockouts, and accreditation compliance.'}
            </p>
          </div>
          <div className="grid grid-cols-2 gap-3 shrink-0 rounded-lg border border-white/15 bg-white/10 px-4 py-3 text-xs">
            <div>
              <p className="text-indigo-200">Base Path</p>
              <p className="mt-0.5 font-mono font-semibold text-white">/api/v1</p>
            </div>
            <div>
              <p className="text-indigo-200">Auth Scheme</p>
              <p className="mt-0.5 font-mono font-semibold text-[#FBBF24]">Bearer HMAC</p>
            </div>
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 bg-white p-1 dark:border-[#24284A] dark:bg-[#141836]">
          {(['ALL', 'GET', 'POST', 'PUT', 'DELETE'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMethodFilter(m)}
              className={`rounded-md px-3 py-1.5 font-mono text-xs font-semibold transition-colors ${
                methodFilter === m
                  ? 'bg-[#211D70] text-white'
                  : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-[#1E234B]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>

        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter endpoints or descriptions..."
            className="w-full rounded-lg border border-slate-200 bg-white py-2 pl-9 pr-3 text-xs outline-none focus:border-[#211D70] dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-100"
          />
        </div>
      </div>

      {/* Live Endpoint Probe Drawer */}
      {probePath && (
        <div className="overflow-hidden rounded-xl border border-[#2D2880] bg-[#14124A] text-indigo-100">
          <div className="flex items-center justify-between border-b border-[#2D2880] px-4 py-2.5 text-xs">
            <span className="font-mono font-semibold text-[#FBBF24]">
              GET {probePath}
            </span>
            <button
              type="button"
              onClick={() => {
                setProbePath(null);
                setProbeOutput(null);
              }}
              className="text-indigo-200 hover:text-white"
            >
              Close
            </button>
          </div>
          <pre className="max-h-64 overflow-auto p-4 font-mono text-[11px] leading-relaxed text-indigo-100">
            {probing ? 'Fetching live JSON response...' : probeOutput}
          </pre>
        </div>
      )}

      {/* Structured Endpoint Matrix */}
      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
        <table className="w-full text-left text-sm">
          <thead className="bg-[#211D70] text-xs font-semibold text-white">
            <tr>
              <th className="px-4 py-3 w-24">Method</th>
              <th className="px-4 py-3">Endpoint</th>
              <th className="px-4 py-3">Operation Summary</th>
              <th className="px-4 py-3 text-right w-28">Inspect</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
            {rows.map((row) => {
              const methodTone =
                row.method === 'GET'
                  ? 'bg-indigo-50 text-[#211D70] dark:bg-indigo-950/50 dark:text-indigo-300'
                  : row.method === 'POST'
                  ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300'
                  : row.method === 'PUT'
                  ? 'bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300'
                  : 'bg-rose-50 text-[#D9232E] dark:bg-rose-950/50 dark:text-rose-300';
              const canTryGet = row.method === 'GET' && !row.endpoint.includes('{');

              return (
                <tr
                  key={`${row.method}-${row.endpoint}`}
                  className="even:bg-[#F7F8FC]/70 hover:bg-indigo-50/40 dark:even:bg-[#191E42]/40 dark:hover:bg-[#1E234B]/60"
                >
                  <td className="px-4 py-3">
                    <span className={`inline-flex w-16 justify-center rounded py-0.5 font-mono text-[11px] font-bold ${methodTone}`}>
                      {row.method}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-[#1A1759] dark:text-slate-100">
                    /api/v1{row.endpoint}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    <span className="inline-flex items-center gap-1.5">
                      <Code2 className="h-3.5 w-3.5 shrink-0 text-[#211D70] dark:text-amber-400" />
                      {row.summary}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right">
                    {canTryGet ? (
                      <button
                        type="button"
                        onClick={() => handleTestGet(row.endpoint)}
                        className="inline-flex items-center gap-1 rounded border border-[#211D70]/25 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#211D70] hover:bg-[#211D70] hover:text-white dark:border-indigo-700 dark:bg-[#0D1025] dark:text-indigo-200 dark:hover:bg-[#D9232E] dark:hover:border-[#D9232E]"
                      >
                        <Play className="h-3 w-3" />
                        Test
                      </button>
                    ) : (
                      <span className="font-mono text-[11px] text-slate-400">—</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
