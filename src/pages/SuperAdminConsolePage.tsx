import React, { useCallback, useEffect, useState } from 'react';
import {
  ArrowUpRight,
  Building2,
  Check,
  CreditCard,
  ExternalLink,
  Eye,
  Globe,
  Layers,
  Lock,
  Palette,
  Plus,
  RefreshCw,
  Shield,
  Sliders,
  Sparkles,
  Upload,
  X,
} from 'lucide-react';
import { SkeletonTable } from '../components/ClinicalBadges';
import { SunMedXLogo } from '../components/SunMedXLogo';
import { useAuth } from '../context/AuthContext';
import type {
  CmmsModuleKey,
  DemoLead,
  PaymentGatewayConfig,
  PaymentGatewayMode,
  PaymentGatewayProvider,
  PlatformOverviewResponse,
  SaasClient,
  SaasClientStatus,
  SaasInvoice,
  SubscriptionPlan,
  UserRole,
} from '../types/cmms';
import { LeadsInboxPage } from './LeadsInboxPage';

export type SuperAdminSection = 'overview' | 'leads' | 'clients' | 'rbac' | 'plans' | 'gateways';

const ALL_CMMS_MODULES: Array<{ key: CmmsModuleKey; label: string; desc: string }> = [
  { key: 'ASSETS', label: 'Asset & UMDNS Registry', desc: 'Biomedical inventory & QR lifecycle tracking' },
  { key: 'WORK_ORDERS', label: 'Work Orders & 5-Why CAPA', desc: 'Corrective maintenance & escalation SLAs' },
  { key: 'PM', label: 'Preventive Maintenance', desc: 'Calendar/run-hour PM checklists & sign-offs' },
  { key: 'CALIBRATION', label: 'Calibration & Metrology', desc: 'NABL certificates & clinical lockout triggers' },
  { key: 'CONTRACTS', label: 'AMC / CMC & Vendor Portal', desc: 'Vendor SLA scorecards & contract renewals' },
  { key: 'COMPLIANCE', label: 'Accreditation Readiness', desc: 'NABH, JCI, TJC & CDSCO audit binder' },
  { key: 'API_DOCS', label: 'REST API Explorer', desc: 'OpenAPI 3.0 & HL7 webhook endpoints' },
];

const CLIENT_ROLES: Array<{ role: UserRole; label: string }> = [
  { role: 'BME_HEAD', label: 'Biomedical Head (BME)' },
  { role: 'BME_TECHNICIAN', label: 'BME Field Technician' },
  { role: 'HOSPITAL_ADMIN', label: 'Hospital Medical Admin' },
  { role: 'VENDOR', label: 'AMC / CMC Vendor Partner' },
  { role: 'CALIBRATION_LAB', label: 'External Calibration Lab' },
];

function formatInr(val: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(val);
}

function formatUsd(val: number): string {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }).format(val);
}

const CLIENT_STATUS_STYLE: Record<SaasClientStatus, string> = {
  ACTIVE: 'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900 dark:bg-emerald-950/50 dark:text-emerald-300',
  TRIAL: 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300',
  SUSPENDED: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300',
};

export const SuperAdminConsolePage: React.FC<{ section: SuperAdminSection }> = ({ section }) => {
  const { apiFetch, navigate, route, startTenantPreview } = useAuth();
  const [overview, setOverview] = useState<PlatformOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [selectedClientId, setSelectedClientId] = useState<string>('');
  const [leadRefreshToken, setLeadRefreshToken] = useState(0);

  // White-Label Studio Editor State
  const [brandName, setBrandName] = useState('');
  const [brandSubtitle, setBrandSubtitle] = useState('');
  const [logoUrl, setLogoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#211D70');
  const [accentColor, setAccentColor] = useState('#D9232E');
  const [customDomain, setCustomDomain] = useState('');
  const [savingBrand, setSavingBrand] = useState(false);

  // Tenant RBAC Policy State
  const [rbacRoles, setRbacRoles] = useState<UserRole[]>([]);
  const [rbacModules, setRbacModules] = useState<CmmsModuleKey[]>([]);
  const [rbacStatus, setRbacStatus] = useState<SaasClientStatus>('ACTIVE');
  const [rbacPlanId, setRbacPlanId] = useState('');
  const [rbacMaxAssets, setRbacMaxAssets] = useState(500);
  const [rbacMaxUsers, setRbacMaxUsers] = useState(25);
  const [savingRbac, setSavingRbac] = useState(false);

  // Create Client Modal
  const [createClientOpen, setCreateClientOpen] = useState(false);
  const [newOrgName, setNewOrgName] = useState('');
  const [newBrandName, setNewBrandName] = useState('');
  const [newDomain, setNewDomain] = useState('');
  const [newPlanId, setNewPlanId] = useState('plan-whitelabel');
  const [newBillingEmail, setNewBillingEmail] = useState('');
  const [newAdminEmail, setNewAdminEmail] = useState('');
  const [newAdminPassword, setNewAdminPassword] = useState('');
  const [creatingClient, setCreatingClient] = useState(false);

  // Convert Lead Modal
  const [convertLeadTarget, setConvertLeadTarget] = useState<DemoLead | null>(null);
  const [convertPlanId, setConvertPlanId] = useState('plan-whitelabel');
  const [convertBrandName, setConvertBrandName] = useState('');
  const [convertDomain, setConvertDomain] = useState('');
  const [convertingLead, setConvertingLead] = useState(false);

  // Plans Editor Modal
  const [editingPlan, setEditingPlan] = useState<Partial<SubscriptionPlan> | null>(null);
  const [isNewPlan, setIsNewPlan] = useState(false);
  const [planFeaturesText, setPlanFeaturesText] = useState('');
  const [savingPlan, setSavingPlan] = useState(false);

  // Gateways & Billing State
  const [gwConfig, setGwConfig] = useState<PaymentGatewayConfig | null>(null);
  const [savingGw, setSavingGw] = useState(false);
  const [checkoutClientId, setCheckoutClientId] = useState('');
  const [checkoutPlanId, setCheckoutPlanId] = useState('');
  const [checkoutGateway, setCheckoutGateway] = useState<'RAZORPAY' | 'STRIPE'>('RAZORPAY');
  const [checkoutCurrency, setCheckoutCurrency] = useState<'INR' | 'USD'>('INR');
  const [creatingCheckout, setCreatingCheckout] = useState(false);
  const [settlingInvoiceId, setSettlingInvoiceId] = useState<string | null>(null);

  const loadOverview = useCallback(
    async (forceRefresh = false) => {
      if (!overview || forceRefresh) {
        setLoading(true);
      }
      setError(null);
      try {
        const res = await apiFetch<PlatformOverviewResponse>('/platform/overview', {
          bypassCache: forceRefresh,
        });
        setOverview(res);
        setGwConfig(res.gatewayConfig);
        if (res.clients.length > 0) {
          setSelectedClientId((prev) =>
            prev && res.clients.some((c) => c.id === prev) ? prev : res.clients[0].id
          );
          setCheckoutClientId((prev) =>
            prev && res.clients.some((c) => c.id === prev) ? prev : res.clients[0].id
          );
        }
        if (res.plans.length > 0) {
          setCheckoutPlanId((prev) => prev || res.plans[res.plans.length - 1].id);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Unable to load Super Admin control plane.');
      } finally {
        setLoading(false);
      }
    },
    [apiFetch]
  );

  useEffect(() => {
    void loadOverview(false);
  }, [loadOverview]);

  // Honor ?clientId= query parameter if navigated from Converted Lead link
  useEffect(() => {
    const qIdx = route.indexOf('?');
    if (qIdx >= 0 && overview?.clients) {
      const cid = new URLSearchParams(route.slice(qIdx + 1)).get('clientId');
      if (cid && overview.clients.some((c) => c.id === cid)) {
        setSelectedClientId(cid);
      }
    }
  }, [route, overview?.clients]);

  const selectedClient: SaasClient | undefined = overview?.clients.find((c) => c.id === selectedClientId);

  useEffect(() => {
    if (!selectedClient) return;
    setBrandName(selectedClient.brandName);
    setBrandSubtitle(selectedClient.brandSubtitle);
    setLogoUrl(selectedClient.logoUrl);
    setPrimaryColor(selectedClient.primaryColor);
    setAccentColor(selectedClient.accentColor);
    setCustomDomain(selectedClient.customDomain);

    setRbacRoles(selectedClient.allowedRoles);
    setRbacModules(selectedClient.enabledModules);
    setRbacStatus(selectedClient.status);
    setRbacPlanId(selectedClient.planId);
    setRbacMaxAssets(selectedClient.maxAssets);
    setRbacMaxUsers(selectedClient.maxUsers);
  }, [selectedClient]);

  const flashNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice((curr) => (curr === msg ? null : curr)), 4500);
  };

  const handleLogoUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 150 * 1024) {
      setError('Logo image must be 150 KB or smaller (PNG, JPG, WebP, or SVG).');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveBranding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    setSavingBrand(true);
    setError(null);
    try {
      const updated = await apiFetch<SaasClient>(`/platform/clients/${encodeURIComponent(selectedClient.id)}/branding`, {
        method: 'PUT',
        body: { brandName, brandSubtitle, logoUrl, primaryColor, accentColor, customDomain },
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              clients: prev.clients.map((c) => (c.id === updated.id ? updated : c)),
            }
          : prev
      );
      flashNotice(`Saved white-label configuration for ${updated.brandName}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save white-label branding.');
    } finally {
      setSavingBrand(false);
    }
  };

  const handleSaveRbac = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedClient) return;
    setSavingRbac(true);
    setError(null);
    try {
      const updated = await apiFetch<SaasClient>(`/platform/clients/${encodeURIComponent(selectedClient.id)}/rbac`, {
        method: 'PUT',
        body: {
          allowedRoles: rbacRoles,
          enabledModules: rbacModules,
          status: rbacStatus,
          planId: rbacPlanId,
          maxAssets: rbacMaxAssets,
          maxUsers: rbacMaxUsers,
        },
      });
      setOverview((prev) =>
        prev
          ? {
              ...prev,
              clients: prev.clients.map((c) => (c.id === updated.id ? updated : c)),
            }
          : prev
      );
      flashNotice(`Updated RBAC policy & quotas for ${updated.name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save RBAC policy.');
    } finally {
      setSavingRbac(false);
    }
  };

  const handleCreateClient = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingClient(true);
    setError(null);
    try {
      const created = await apiFetch<SaasClient>('/platform/clients', {
        method: 'POST',
        body: {
          name: newOrgName.trim(),
          brandName: newBrandName.trim() || newOrgName.trim(),
          customDomain: newDomain.trim(),
          planId: newPlanId,
          billingEmail: newBillingEmail.trim(),
          adminEmail: newAdminEmail.trim() || undefined,
          adminPassword: newAdminPassword || undefined,
        },
      });
      setCreateClientOpen(false);
      setNewOrgName('');
      setNewBrandName('');
      setNewDomain('');
      setNewBillingEmail('');
      setNewAdminEmail('');
      setNewAdminPassword('');
      await loadOverview();
      setSelectedClientId(created.id);
      flashNotice(`Provisioned client "${created.name}" on ${created.customDomain}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to provision new client.');
    } finally {
      setCreatingClient(false);
    }
  };

  const openConvertLeadModal = (lead: DemoLead) => {
    setConvertLeadTarget(lead);
    setConvertBrandName(`${lead.organization} CMMS`);
    const cleanSlug =
      lead.organization
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 30) || 'hospital';
    setConvertDomain(`${cleanSlug}.sunmedx.io`);
    setConvertPlanId('plan-whitelabel');
  };

  const handleConvertLeadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!convertLeadTarget) return;
    setConvertingLead(true);
    setError(null);
    try {
      const res = await apiFetch<{ client: SaasClient }>(
        `/platform/leads/${encodeURIComponent(convertLeadTarget.id)}/convert`,
        {
          method: 'POST',
          body: {
            planId: convertPlanId,
            brandName: convertBrandName.trim(),
            customDomain: convertDomain.trim(),
          },
        }
      );
      setConvertLeadTarget(null);
      setLeadRefreshToken((n) => n + 1);
      await loadOverview();
      setSelectedClientId(res.client.id);
      flashNotice(`Converted lead into SaaS client "${res.client.brandName}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to convert lead.');
    } finally {
      setConvertingLead(false);
    }
  };

  const handleSavePlan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlan) return;
    setSavingPlan(true);
    setError(null);
    try {
      const features = planFeaturesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean);
      if (isNewPlan) {
        await apiFetch('/platform/plans', {
          method: 'POST',
          body: { ...editingPlan, features },
        });
      } else if (editingPlan.id) {
        await apiFetch(`/platform/plans/${encodeURIComponent(editingPlan.id)}`, {
          method: 'PUT',
          body: { ...editingPlan, features },
        });
      }
      setEditingPlan(null);
      await loadOverview();
      flashNotice('Saved subscription tier configuration.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save subscription plan.');
    } finally {
      setSavingPlan(false);
    }
  };

  const handleSaveGateway = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!gwConfig) return;
    setSavingGw(true);
    setError(null);
    try {
      const updated = await apiFetch<PaymentGatewayConfig>('/platform/gateways', {
        method: 'PUT',
        body: {
          activeProvider: gwConfig.activeProvider,
          mode: gwConfig.mode,
          defaultCurrency: gwConfig.defaultCurrency,
          razorpayEnabled: gwConfig.razorpayEnabled,
          stripeEnabled: gwConfig.stripeEnabled,
          razorpayUpiEnabled: gwConfig.razorpayUpiEnabled,
        },
      });
      setGwConfig(updated);
      flashNotice(`Saved ${updated.activeProvider} (${updated.mode}) gateway configuration.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update payment gateway configuration.');
    } finally {
      setSavingGw(false);
    }
  };

  const handleCreateCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!checkoutClientId || !checkoutPlanId) return;
    setCreatingCheckout(true);
    setError(null);
    try {
      const res = await apiFetch<{ invoice: SaasInvoice; providerMode: string }>('/platform/billing/checkout', {
        method: 'POST',
        body: {
          clientId: checkoutClientId,
          planId: checkoutPlanId,
          gateway: checkoutGateway,
          currency: checkoutCurrency,
        },
      });
      await loadOverview();
      flashNotice(
        `Created ${res.invoice.gateway} checkout order ${res.invoice.gatewayOrderId} (${res.providerMode.replace('_', ' ')}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to generate gateway checkout order.');
    } finally {
      setCreatingCheckout(false);
    }
  };

  const handleMarkInvoicePaid = async (invoiceId: string) => {
    setSettlingInvoiceId(invoiceId);
    setError(null);
    try {
      await apiFetch(`/platform/billing/invoices/${encodeURIComponent(invoiceId)}/mark-paid`, {
        method: 'POST',
      });
      await loadOverview();
      flashNotice('Invoice settled and client subscription activated.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark invoice paid.');
    } finally {
      setSettlingInvoiceId(null);
    }
  };

  const handleLaunchPreview = (client: SaasClient) => {
    startTenantPreview(client);
    navigate('/dashboard');
  };

  if (section === 'leads') {
    return (
      <>
        {notice && (
          <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            {notice}
          </div>
        )}
        <LeadsInboxPage onConvertLead={openConvertLeadModal} refreshToken={leadRefreshToken} />
        {convertLeadTarget && (
          <ConvertLeadModal
            lead={convertLeadTarget}
            plans={overview?.plans || []}
            planId={convertPlanId}
            brandName={convertBrandName}
            domain={convertDomain}
            submitting={convertingLead}
            onPlanChange={setConvertPlanId}
            onBrandChange={setConvertBrandName}
            onDomainChange={setConvertDomain}
            onClose={() => setConvertLeadTarget(null)}
            onSubmit={handleConvertLeadSubmit}
          />
        )}
      </>
    );
  }

  return (
    <div className="space-y-6">
      {/* Feedback Banners */}
      {error && (
        <div
          role="alert"
          className="flex items-center justify-between gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
        >
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} aria-label="Dismiss error">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}
      {notice && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-xs font-medium text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
          <span>{notice}</span>
          <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss notice">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* OVERVIEW SECTION */}
      {section === 'overview' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
                SaaS Platform Control Plane
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Manage purchase leads, white-label client tenants, RBAC policies, plans, and Razorpay/Stripe billing
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadOverview(true)}
                className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-200"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
                <span>Refresh</span>
              </button>
              <button
                type="button"
                onClick={() => navigate('/super-admin/clients')}
                className="inline-flex items-center gap-1.5 rounded-md bg-[#D9232E] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                <Palette className="h-3.5 w-3.5" />
                <span>White-Label Studio</span>
              </button>
            </div>
          </div>

          {loading || !overview ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <SkeletonTable rows={5} cols={4} />
            </div>
          ) : (
            <>
              {/* 4-Column Joined SaaS KPI Strip */}
              <div className="grid grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 rounded-xl border border-slate-200 bg-white sm:grid-cols-4 dark:divide-[#24284A] dark:border-[#24284A] dark:bg-[#141836]">
                <div className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Provisioned Clients</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#211D70] dark:text-white">
                    {overview.metrics.totalClients}
                  </p>
                  <p className="mt-0.5 text-[11px] text-emerald-600 dark:text-emerald-400">
                    {overview.metrics.activeClients} active · {overview.metrics.trialClients} trial
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Monthly Recurring (INR)</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-[#211D70] dark:text-white">
                    {formatInr(overview.metrics.mrrInr)}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {formatUsd(overview.metrics.mrrUsd)}/mo USD equiv.
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Open Purchase Leads</p>
                  <p className="mt-1 font-mono text-2xl font-bold tabular-nums text-blue-600 dark:text-blue-400">
                    {overview.metrics.openLeads}
                  </p>
                  <button
                    type="button"
                    onClick={() => navigate('/super-admin/leads')}
                    className="mt-0.5 inline-flex items-center gap-0.5 text-[11px] font-semibold text-[#211D70] hover:underline dark:text-[#FBBF24]"
                  >
                    <span>Review Lead Inbox</span>
                    <ArrowUpRight className="h-3 w-3" />
                  </button>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Gateway</p>
                  <p className="mt-1 font-mono text-2xl font-bold text-[#1A1759] dark:text-white">
                    {overview.gatewayConfig.activeProvider}
                  </p>
                  <p className="mt-0.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {overview.gatewayConfig.mode} · {overview.metrics.paidInvoicesCount} settled invoices
                  </p>
                </div>
              </div>

              {/* Clients & Recent Billing Grid */}
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-7">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                    <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Client Tenants & White-Label Deployments
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigate('/super-admin/clients')}
                      className="text-xs font-semibold text-[#D9232E] hover:underline"
                    >
                      Manage Clients
                    </button>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-slate-500 dark:border-[#24284A] dark:bg-[#0D1025] dark:text-slate-400">
                          <th className="px-4 py-2.5 font-semibold">Hospital / Brand</th>
                          <th className="px-3 py-2.5 font-semibold">Plan</th>
                          <th className="px-3 py-2.5 font-semibold">Status</th>
                          <th className="px-4 py-2.5 text-right font-semibold">Preview</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                        {overview.clients.map((client) => (
                          <tr key={client.id} className="hover:bg-slate-50/70 dark:hover:bg-[#191E42]/40">
                            <td className="px-4 py-3">
                              <p className="font-semibold text-[#1A1759] dark:text-white">{client.brandName}</p>
                              <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {client.customDomain || client.slug}
                              </p>
                            </td>
                            <td className="px-3 py-3 text-slate-700 dark:text-slate-300">
                              {client.planName || client.planId}
                            </td>
                            <td className="px-3 py-3">
                              <span className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${CLIENT_STATUS_STYLE[client.status]}`}>
                                {client.status}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => handleLaunchPreview(client)}
                                className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 text-[11px] font-semibold text-[#211D70] hover:bg-slate-100 dark:border-[#2D325A] dark:text-slate-200 dark:hover:bg-[#1E234B]"
                              >
                                <Eye className="h-3 w-3" />
                                <span>Live Preview</span>
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-5">
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                    <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Recent Subscription Invoices
                    </h2>
                    <button
                      type="button"
                      onClick={() => navigate('/super-admin/gateways')}
                      className="text-xs font-semibold text-[#D9232E] hover:underline"
                    >
                      Gateways & Billing
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100 dark:divide-[#24284A]">
                    {overview.invoices.slice(0, 5).map((inv) => (
                      <div key={inv.id} className="flex items-center justify-between px-5 py-3 text-xs">
                        <div>
                          <p className="font-semibold text-[#1A1759] dark:text-white">
                            {inv.clientName || inv.clientId}
                          </p>
                          <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {inv.gateway} · {inv.gatewayOrderId}
                          </p>
                        </div>
                        <div className="text-right">
                          <p className="font-mono font-bold tabular-nums text-[#211D70] dark:text-white">
                            {inv.currency === 'USD' ? formatUsd(inv.amount) : formatInr(inv.amount)}
                          </p>
                          <span
                            className={`font-mono text-[10px] font-semibold ${
                              inv.status === 'PAID'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {inv.status}
                          </span>
                        </div>
                      </div>
                    ))}
                    {overview.invoices.length === 0 && (
                      <p className="px-5 py-8 text-center text-xs text-slate-500">No invoices generated yet.</p>
                    )}
                  </div>
                </div>
              </div>
            </>
          )}
        </>
      )}

      {/* CLIENTS & WHITE-LABEL STUDIO SECTION */}
      {section === 'clients' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
                Clients & White-Label Studio
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Customize client hospital brand name, uploaded logo, colors, and domain — then launch live demo preview
              </p>
            </div>
            <button
              type="button"
              onClick={() => setCreateClientOpen(true)}
              className="inline-flex items-center gap-1.5 self-start rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Provision Client</span>
            </button>
          </div>

          {loading || !overview ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <SkeletonTable rows={5} cols={3} />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 lg:items-start">
              {/* Client List */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-4">
                <div className="border-b border-slate-200 px-4 py-3 text-xs font-semibold text-[#211D70] dark:border-[#24284A] dark:text-white">
                  Tenant Directory ({overview.clients.length})
                </div>
                <div className="divide-y divide-slate-100 dark:divide-[#24284A]">
                  {overview.clients.map((client) => {
                    const active = client.id === selectedClientId;
                    return (
                      <button
                        key={client.id}
                        type="button"
                        onClick={() => setSelectedClientId(client.id)}
                        className={`block w-full px-4 py-3.5 text-left transition-colors ${
                          active
                            ? 'bg-indigo-50/90 dark:bg-[#1E234B]'
                            : 'hover:bg-slate-50 dark:hover:bg-[#191E42]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-xs text-[#1A1759] dark:text-white truncate">
                            {client.brandName}
                          </span>
                          <span className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-semibold ${CLIENT_STATUS_STYLE[client.status]}`}>
                            {client.status}
                          </span>
                        </div>
                        <p className="mt-1 truncate text-[11px] text-slate-600 dark:text-slate-300">
                          {client.name}
                        </p>
                        <p className="mt-0.5 truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                          {client.customDomain || `${client.slug}.sunmedx.io`}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* White-Label Configurator + Live Preview */}
              {selectedClient && (
                <form
                  onSubmit={handleSaveBranding}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-8"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4 dark:border-[#24284A]">
                    <div>
                      <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                        {selectedClient.name}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Plan: <span className="font-semibold">{selectedClient.planName || selectedClient.planId}</span> · Billing:{' '}
                        <span className="font-mono">{selectedClient.billingEmail || '—'}</span>
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleLaunchPreview(selectedClient)}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[#211D70] bg-white px-3.5 py-2 text-xs font-semibold text-[#211D70] hover:bg-indigo-50 dark:border-[#4C47A6] dark:bg-[#1E234B] dark:text-white"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      <span>Launch Live Demo Preview</span>
                    </button>
                  </div>

                  {/* Real-time Sidebar & Header Preview Bar */}
                  <div className="border-b border-slate-200 bg-[#F7F8FC] px-5 py-4 dark:border-[#24284A] dark:bg-[#0D1025]">
                    <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      Live Tenant Header Preview
                    </p>
                    <div
                      className="flex items-center justify-between rounded-lg px-4 py-3 text-white shadow-sm"
                      style={{ backgroundColor: primaryColor }}
                    >
                      <SunMedXLogo
                        brandName={brandName || selectedClient.name}
                        logoUrl={logoUrl}
                        accentColor={accentColor}
                        subtitle={brandSubtitle || 'Biomedical Engineering CMMS'}
                      />
                      <span
                        className="rounded-md px-2.5 py-1 text-[11px] font-semibold text-white"
                        style={{ backgroundColor: accentColor }}
                      >
                        {customDomain || 'tenant.sunmedx.io'}
                      </span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-2">
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        White-Label Brand Name
                      </label>
                      <input
                        type="text"
                        required
                        value={brandName}
                        onChange={(e) => setBrandName(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Console Subtitle
                      </label>
                      <input
                        type="text"
                        value={brandSubtitle}
                        onChange={(e) => setBrandSubtitle(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Custom Portal Domain / Hostname
                      </label>
                      <div className="relative mt-1">
                        <Globe className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                        <input
                          type="text"
                          value={customDomain}
                          onChange={(e) => setCustomDomain(e.target.value)}
                          placeholder="cmms.clienthospital.org"
                          className="w-full rounded-md border border-slate-300 bg-white py-2 pl-9 pr-3 font-mono text-xs text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Primary Navigation Color
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={primaryColor}
                          onChange={(e) => setPrimaryColor(e.target.value)}
                          className="h-9 w-11 cursor-pointer rounded border border-slate-300 bg-white p-0.5 dark:border-[#2D325A] dark:bg-[#0D1025]"
                        />
                        <input
                          type="text"
                          value={primaryColor}
                          onChange={(e) => setPrimaryColor(e.target.value)}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Accent Action Color
                      </label>
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          type="color"
                          value={accentColor}
                          onChange={(e) => setAccentColor(e.target.value)}
                          className="h-9 w-11 cursor-pointer rounded border border-slate-300 bg-white p-0.5 dark:border-[#2D325A] dark:bg-[#0D1025]"
                        />
                        <input
                          type="text"
                          value={accentColor}
                          onChange={(e) => setAccentColor(e.target.value)}
                          className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs uppercase text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        />
                      </div>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Logo HTTPS URL or Upload (PNG / SVG / WebP ≤ 150 KB)
                      </label>
                      <div className="mt-1 flex flex-col gap-2 sm:flex-row">
                        <input
                          type="text"
                          value={logoUrl}
                          onChange={(e) => setLogoUrl(e.target.value)}
                          placeholder="https://cdn.hospital.org/logo.png (leave blank for default mark)"
                          className="flex-1 rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] outline-none focus:border-[#211D70] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        />
                        <label className="inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-md border border-slate-300 bg-white px-3.5 py-2 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-200">
                          <Upload className="h-3.5 w-3.5" />
                          <span>Upload Logo</span>
                          <input type="file" accept="image/*" onChange={handleLogoUpload} className="sr-only" />
                        </label>
                        {logoUrl && (
                          <button
                            type="button"
                            onClick={() => setLogoUrl('')}
                            className="rounded-md border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-300"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center justify-end gap-3 border-t border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                    <button
                      type="submit"
                      disabled={savingBrand}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{savingBrand ? 'Saving White-Label...' : 'Save White-Label Branding'}</span>
                    </button>
                  </div>
                </form>
              )}
            </div>
          )}
        </>
      )}

      {/* TENANT RBAC & QUOTAS SECTION */}
      {section === 'rbac' && (
        <>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
              Tenant RBAC, Modules & Quotas
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Control which CMMS modules, staff roles, asset limits, and account status apply to each client tenant
            </p>
          </div>

          {loading || !overview ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <SkeletonTable rows={4} cols={3} />
            </div>
          ) : (
            <form
              onSubmit={handleSaveRbac}
              className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]"
            >
              <div className="grid grid-cols-1 gap-4 border-b border-slate-200 p-5 sm:grid-cols-4 dark:border-[#24284A]">
                <div>
                  <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                    Client Tenant
                  </label>
                  <select
                    value={selectedClientId}
                    onChange={(e) => setSelectedClientId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                  >
                    {overview.clients.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.brandName} ({c.name})
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                    Account Status
                  </label>
                  <select
                    value={rbacStatus}
                    onChange={(e) => setRbacStatus(e.target.value as SaasClientStatus)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                  >
                    <option value="ACTIVE">ACTIVE</option>
                    <option value="TRIAL">TRIAL</option>
                    <option value="SUSPENDED">SUSPENDED</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                    Subscription Plan
                  </label>
                  <select
                    value={rbacPlanId}
                    onChange={(e) => setRbacPlanId(e.target.value)}
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                  >
                    {overview.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                      Max Assets
                    </label>
                    <input
                      type="number"
                      min={10}
                      value={rbacMaxAssets}
                      onChange={(e) => setRbacMaxAssets(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                      Max Users
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={rbacMaxUsers}
                      onChange={(e) => setRbacMaxUsers(Number(e.target.value))}
                      className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 divide-y divide-slate-200 lg:grid-cols-2 lg:divide-y-0 lg:divide-x dark:divide-[#24284A]">
                <div className="p-5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#211D70] dark:text-[#FBBF24]">
                    <Layers className="h-3.5 w-3.5" />
                    <span>Enabled Hospital CMMS Modules</span>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {ALL_CMMS_MODULES.map((mod) => {
                      const checked = rbacModules.includes(mod.key);
                      return (
                        <label
                          key={mod.key}
                          className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 p-3 hover:bg-slate-50 dark:border-[#24284A] dark:hover:bg-[#1A1F42]"
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setRbacModules((prev) =>
                                checked ? prev.filter((m) => m !== mod.key) : [...prev, mod.key]
                              )
                            }
                            className="mt-0.5 h-4 w-4 rounded border-slate-300 text-[#211D70]"
                          />
                          <div>
                            <p className="text-xs font-semibold text-[#1A1759] dark:text-white">{mod.label}</p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">{mod.desc}</p>
                          </div>
                        </label>
                      );
                    })}
                  </div>
                </div>

                <div className="p-5">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#211D70] dark:text-[#FBBF24]">
                    <Shield className="h-3.5 w-3.5" />
                    <span>Permitted Tenant User Roles (RBAC)</span>
                  </div>
                  <div className="mt-4 space-y-2.5">
                    {CLIENT_ROLES.map((item) => {
                      const checked = rbacRoles.includes(item.role);
                      return (
                        <label
                          key={item.role}
                          className="flex cursor-pointer items-center justify-between rounded-lg border border-slate-200 p-3 hover:bg-slate-50 dark:border-[#24284A] dark:hover:bg-[#1A1F42]"
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setRbacRoles((prev) =>
                                  checked ? prev.filter((r) => r !== item.role) : [...prev, item.role]
                                )
                              }
                              className="h-4 w-4 rounded border-slate-300 text-[#211D70]"
                            />
                            <span className="text-xs font-semibold text-[#1A1759] dark:text-white">{item.label}</span>
                          </div>
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                            {item.role}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                {selectedClient && (
                  <button
                    type="button"
                    onClick={() => handleLaunchPreview(selectedClient)}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#211D70] hover:underline dark:text-[#FBBF24]"
                  >
                    <Eye className="h-3.5 w-3.5" />
                    <span>Verify Module Gates in Live Demo Preview</span>
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingRbac}
                  className="inline-flex items-center gap-1.5 rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
                >
                  <Check className="h-3.5 w-3.5" />
                  <span>{savingRbac ? 'Applying Policy...' : 'Save Tenant RBAC Policy'}</span>
                </button>
              </div>
            </form>
          )}
        </>
      )}

      {/* SUBSCRIPTION PLANS SECTION */}
      {section === 'plans' && (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
                SaaS Subscription Plans
              </h1>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Configure monthly INR (Razorpay) and USD (Stripe) pricing, asset/user quotas, and white-label rights
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setIsNewPlan(true);
                setEditingPlan({
                  code: '',
                  name: '',
                  monthlyPriceInr: 49900,
                  monthlyPriceUsd: 599,
                  maxAssets: 1500,
                  maxUsers: 75,
                  whiteLabelEnabled: true,
                  active: true,
                });
                setPlanFeaturesText('Multi-Site Inventory\nWhite-Label Portal\nAutomated SLA Escalation');
              }}
              className="inline-flex items-center gap-1.5 self-start rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Create Plan Tier</span>
            </button>
          </div>

          {loading || !overview ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <SkeletonTable rows={4} cols={4} />
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-4">
              {overview.plans.map((plan) => (
                <div
                  key={plan.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]"
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-bold text-[#D9232E]">{plan.code}</span>
                      <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        {plan.whiteLabelEnabled ? 'White-Label Included' : 'Standard Brand'}
                      </span>
                    </div>
                    <h2 className="mt-1 font-display text-lg font-bold text-[#211D70] dark:text-white">
                      {plan.name}
                    </h2>
                    <div className="mt-3 border-y border-slate-100 py-3 dark:border-[#24284A]">
                      <p className="font-mono text-2xl font-bold tabular-nums text-[#211D70] dark:text-white">
                        {formatInr(plan.monthlyPriceInr)}
                        <span className="text-xs font-normal text-slate-500">/mo</span>
                      </p>
                      <p className="font-mono text-xs tabular-nums text-slate-500 dark:text-slate-400">
                        {formatUsd(plan.monthlyPriceUsd)}/mo USD (Stripe)
                      </p>
                    </div>
                    <p className="mt-3 font-mono text-xs text-slate-600 dark:text-slate-300">
                      Up to {plan.maxAssets.toLocaleString()} assets · {plan.maxUsers} users
                    </p>
                    <ul className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                      {plan.features.map((f) => (
                        <li key={f} className="flex items-start gap-1.5">
                          <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                          <span>{f}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setIsNewPlan(false);
                      setEditingPlan(plan);
                      setPlanFeaturesText(plan.features.join('\n'));
                    }}
                    className="mt-5 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-slate-200 px-3 py-2 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-200 dark:hover:bg-[#1E234B]"
                  >
                    <Sliders className="h-3.5 w-3.5" />
                    <span>Edit Tier Pricing & Quotas</span>
                  </button>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* PAYMENT GATEWAYS & BILLING SECTION */}
      {section === 'gateways' && (
        <>
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
              Payment Gateways & Subscription Billing
            </h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Manage dual Razorpay (INR/UPI) + Stripe (USD/Cards) gateway routing, generate checkout orders, and reconcile invoices
            </p>
          </div>

          {loading || !overview || !gwConfig ? (
            <div className="rounded-xl border border-slate-200 bg-white p-5 dark:border-[#24284A] dark:bg-[#141836]">
              <SkeletonTable rows={5} cols={4} />
            </div>
          ) : (
            <div className="space-y-6">
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
                {/* Gateway Configuration Form */}
                <form
                  onSubmit={handleSaveGateway}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-7"
                >
                  <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                    <div className="flex items-center gap-2">
                      <CreditCard className="h-4 w-4 text-[#211D70] dark:text-[#FBBF24]" />
                      <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                        Razorpay & Stripe Gateway Settings
                      </h2>
                    </div>
                    <span className="font-mono text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                      Mode: {gwConfig.mode}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-4 p-5 sm:grid-cols-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Active Provider
                      </label>
                      <select
                        value={gwConfig.activeProvider}
                        onChange={(e) =>
                          setGwConfig({ ...gwConfig, activeProvider: e.target.value as PaymentGatewayProvider })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      >
                        <option value="BOTH">Dual (Razorpay + Stripe)</option>
                        <option value="RAZORPAY">Razorpay Only</option>
                        <option value="STRIPE">Stripe Only</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Environment Mode
                      </label>
                      <select
                        value={gwConfig.mode}
                        onChange={(e) => setGwConfig({ ...gwConfig, mode: e.target.value as PaymentGatewayMode })}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      >
                        <option value="TEST">TEST / Sandbox</option>
                        <option value="LIVE">LIVE Production</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Default Currency
                      </label>
                      <select
                        value={gwConfig.defaultCurrency}
                        onChange={(e) =>
                          setGwConfig({ ...gwConfig, defaultCurrency: e.target.value as 'INR' | 'USD' })
                        }
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      >
                        <option value="INR">INR (Indian Rupee)</option>
                        <option value="USD">USD (US Dollar)</option>
                      </select>
                    </div>

                    <div className="sm:col-span-3 grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs font-medium dark:border-[#24284A]">
                        <input
                          type="checkbox"
                          checked={gwConfig.razorpayEnabled}
                          onChange={(e) => setGwConfig({ ...gwConfig, razorpayEnabled: e.target.checked })}
                        />
                        <span>Razorpay Enabled</span>
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs font-medium dark:border-[#24284A]">
                        <input
                          type="checkbox"
                          checked={gwConfig.razorpayUpiEnabled}
                          onChange={(e) => setGwConfig({ ...gwConfig, razorpayUpiEnabled: e.target.checked })}
                        />
                        <span>Razorpay UPI AutoPay</span>
                      </label>
                      <label className="flex items-center gap-2 rounded-lg border border-slate-200 p-3 text-xs font-medium dark:border-[#24284A]">
                        <input
                          type="checkbox"
                          checked={gwConfig.stripeEnabled}
                          onChange={(e) => setGwConfig({ ...gwConfig, stripeEnabled: e.target.checked })}
                        />
                        <span>Stripe Checkout Enabled</span>
                      </label>
                    </div>

                    {/* Server Environment Secret Readiness (never renders secret values) */}
                    <div className="sm:col-span-3 rounded-lg border border-slate-200 bg-[#F7F8FC] p-3.5 text-xs dark:border-[#24284A] dark:bg-[#0D1025]">
                      <div className="flex items-center gap-1.5 font-semibold text-[#211D70] dark:text-white">
                        <Lock className="h-3.5 w-3.5" />
                        <span>Server Credential & Webhook Endpoints</span>
                      </div>
                      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Razorpay Keys: </span>
                          <span
                            className={`font-mono font-semibold ${
                              gwConfig.razorpayConfigured ? 'text-emerald-600' : 'text-amber-600'
                            }`}
                          >
                            {gwConfig.razorpayConfigured ? 'Configured in Server Env' : 'Sandbox Fallback'}
                          </span>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                            Webhook: /api/v1/webhooks/razorpay
                          </p>
                        </div>
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Stripe Keys: </span>
                          <span
                            className={`font-mono font-semibold ${
                              gwConfig.stripeConfigured ? 'text-emerald-600' : 'text-amber-600'
                            }`}
                          >
                            {gwConfig.stripeConfigured ? 'Configured in Server Env' : 'Sandbox Fallback'}
                          </span>
                          <p className="mt-0.5 font-mono text-[10px] text-slate-500">
                            Webhook: /api/v1/webhooks/stripe
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="flex justify-end border-t border-slate-200 px-5 py-3 dark:border-[#24284A]">
                    <button
                      type="submit"
                      disabled={savingGw}
                      className="rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
                    >
                      {savingGw ? 'Saving...' : 'Save Gateway Settings'}
                    </button>
                  </div>
                </form>

                {/* Create Client Checkout Order Card */}
                <form
                  onSubmit={handleCreateCheckout}
                  className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836] lg:col-span-5"
                >
                  <div className="border-b border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                    <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                      Generate Client Subscription Checkout
                    </h2>
                  </div>
                  <div className="space-y-3.5 p-5">
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Client Organization
                      </label>
                      <select
                        value={checkoutClientId}
                        onChange={(e) => setCheckoutClientId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      >
                        {overview.clients.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                        Subscription Tier
                      </label>
                      <select
                        value={checkoutPlanId}
                        onChange={(e) => setCheckoutPlanId(e.target.value)}
                        className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                      >
                        {overview.plans.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name} ({formatInr(p.monthlyPriceInr)} / {formatUsd(p.monthlyPriceUsd)})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                          Gateway
                        </label>
                        <select
                          value={checkoutGateway}
                          onChange={(e) => {
                            const nextGw = e.target.value as 'RAZORPAY' | 'STRIPE';
                            setCheckoutGateway(nextGw);
                            setCheckoutCurrency(nextGw === 'STRIPE' ? 'USD' : 'INR');
                          }}
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        >
                          <option value="RAZORPAY">Razorpay Order</option>
                          <option value="STRIPE">Stripe Session</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                          Currency
                        </label>
                        <select
                          value={checkoutCurrency}
                          onChange={(e) => setCheckoutCurrency(e.target.value as 'INR' | 'USD')}
                          className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                        >
                          <option value="INR">INR</option>
                          <option value="USD">USD</option>
                        </select>
                      </div>
                    </div>
                    <button
                      type="submit"
                      disabled={creatingCheckout}
                      className="w-full rounded-md bg-[#D9232E] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
                    >
                      {creatingCheckout ? 'Generating Order...' : 'Create Payment Order & Invoice'}
                    </button>
                  </div>
                </form>
              </div>

              {/* Invoices Ledger */}
              <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-[#24284A] dark:bg-[#141836]">
                <div className="border-b border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
                  <h2 className="font-display text-sm font-bold text-[#211D70] dark:text-white">
                    Subscription Invoices & Settlement Ledger
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[700px] text-left text-xs">
                    <thead>
                      <tr className="bg-[#211D70] text-white">
                        <th className="px-4 py-3 font-semibold">Invoice</th>
                        <th className="px-3 py-3 font-semibold">Client & Plan</th>
                        <th className="px-3 py-3 font-semibold">Gateway / Order ID</th>
                        <th className="px-3 py-3 font-semibold">Amount</th>
                        <th className="px-3 py-3 font-semibold">Status</th>
                        <th className="px-4 py-3 text-right font-semibold">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#24284A]">
                      {overview.invoices.map((inv) => (
                        <tr key={inv.id} className="hover:bg-slate-50/70 dark:hover:bg-[#191E42]/40">
                          <td className="px-4 py-3 font-mono font-semibold text-[#211D70] dark:text-indigo-200">
                            {inv.id.toUpperCase()}
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-[#1A1759] dark:text-white">
                              {inv.clientName || inv.clientId}
                            </p>
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              {inv.planName || inv.planId}
                            </p>
                          </td>
                          <td className="px-3 py-3">
                            <p className="font-semibold text-slate-700 dark:text-slate-200">{inv.gateway}</p>
                            <p className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {inv.gatewayOrderId}
                            </p>
                          </td>
                          <td className="px-3 py-3 font-mono font-bold tabular-nums text-[#1A1759] dark:text-white">
                            {inv.currency === 'USD' ? formatUsd(inv.amount) : formatInr(inv.amount)}
                          </td>
                          <td className="px-3 py-3">
                            <span
                              className={`inline-block rounded border px-2 py-0.5 font-mono text-[10px] font-semibold ${
                                inv.status === 'PAID'
                                  ? CLIENT_STATUS_STYLE.ACTIVE
                                  : CLIENT_STATUS_STYLE.TRIAL
                              }`}
                            >
                              {inv.status}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {inv.status === 'PAID' ? (
                              <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                {inv.paidAt ? new Date(inv.paidAt).toLocaleDateString() : 'Settled'}
                              </span>
                            ) : (
                              <div className="inline-flex items-center gap-2">
                                {inv.checkoutUrl && (
                                  <a
                                    href={inv.checkoutUrl}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 text-[11px] font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#2D325A] dark:text-slate-200"
                                  >
                                    <span>Pay Link</span>
                                    <ExternalLink className="h-3 w-3" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  disabled={settlingInvoiceId === inv.id}
                                  onClick={() => handleMarkInvoicePaid(inv.id)}
                                  className="rounded bg-[#211D70] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
                                >
                                  {settlingInvoiceId === inv.id ? 'Settling...' : 'Mark Paid'}
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* PROVISION NEW CLIENT MODAL */}
      {createClientOpen && overview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setCreateClientOpen(false)}
        >
          <form
            onSubmit={handleCreateClient}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-[#24284A] dark:bg-[#141836]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-[#24284A]">
              <div className="flex items-center gap-2">
                <Building2 className="h-4 w-4 text-[#211D70] dark:text-[#FBBF24]" />
                <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                  Provision White-Label Client Tenant
                </h2>
              </div>
              <button type="button" onClick={() => setCreateClientOpen(false)} aria-label="Close">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Hospital / Healthcare Group Name
                </label>
                <input
                  type="text"
                  required
                  value={newOrgName}
                  onChange={(e) => setNewOrgName(e.target.value)}
                  placeholder="Apollo Multi-Specialty Hospital"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  White-Label Brand Name
                </label>
                <input
                  type="text"
                  value={newBrandName}
                  onChange={(e) => setNewBrandName(e.target.value)}
                  placeholder="Apollo Biomed CMMS"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Custom Domain
                </label>
                <input
                  type="text"
                  value={newDomain}
                  onChange={(e) => setNewDomain(e.target.value)}
                  placeholder="cmms.apollohospitals.org"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Subscription Plan
                </label>
                <select
                  value={newPlanId}
                  onChange={(e) => setNewPlanId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                >
                  {overview.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Billing Email
                </label>
                <input
                  type="email"
                  value={newBillingEmail}
                  onChange={(e) => setNewBillingEmail(e.target.value)}
                  placeholder="finance@hospital.org"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Initial Client Admin Email (Optional)
                </label>
                <input
                  type="email"
                  value={newAdminEmail}
                  onChange={(e) => setNewAdminEmail(e.target.value)}
                  placeholder="admin@hospital.org"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Initial Password (8+ chars)
                </label>
                <input
                  type="password"
                  minLength={8}
                  value={newAdminPassword}
                  onChange={(e) => setNewAdminPassword(e.target.value)}
                  placeholder="Optional admin password"
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
              <button
                type="button"
                onClick={() => setCreateClientOpen(false)}
                className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-[#2D325A] dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={creatingClient}
                className="rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
              >
                {creatingClient ? 'Provisioning...' : 'Provision Client'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT OR CREATE PLAN MODAL */}
      {editingPlan && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
          onClick={() => setEditingPlan(null)}
        >
          <form
            onSubmit={handleSavePlan}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-[#24284A] dark:bg-[#141836]"
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-[#24284A]">
              <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
                {isNewPlan ? 'Create Subscription Tier' : `Edit ${editingPlan.name}`}
              </h2>
              <button type="button" onClick={() => setEditingPlan(null)} aria-label="Close">
                <X className="h-4 w-4 text-slate-400" />
              </button>
            </div>
            <div className="grid grid-cols-1 gap-3.5 p-5 sm:grid-cols-2">
              {isNewPlan && (
                <div>
                  <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                    Tier Code
                  </label>
                  <input
                    type="text"
                    required
                    value={editingPlan.code || ''}
                    onChange={(e) => setEditingPlan({ ...editingPlan, code: e.target.value.toUpperCase() })}
                    placeholder="GLOBAL_HOSPITAL"
                    className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                  />
                </div>
              )}
              <div className={isNewPlan ? '' : 'sm:col-span-2'}>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Plan Display Name
                </label>
                <input
                  type="text"
                  required
                  value={editingPlan.name || ''}
                  onChange={(e) => setEditingPlan({ ...editingPlan, name: e.target.value })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Monthly Price (INR)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.monthlyPriceInr ?? 0}
                  onChange={(e) => setEditingPlan({ ...editingPlan, monthlyPriceInr: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Monthly Price (USD)
                </label>
                <input
                  type="number"
                  min={0}
                  value={editingPlan.monthlyPriceUsd ?? 0}
                  onChange={(e) => setEditingPlan({ ...editingPlan, monthlyPriceUsd: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Max Biomedical Assets
                </label>
                <input
                  type="number"
                  min={10}
                  value={editingPlan.maxAssets ?? 500}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxAssets: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Max Portal Users
                </label>
                <input
                  type="number"
                  min={1}
                  value={editingPlan.maxUsers ?? 25}
                  onChange={(e) => setEditingPlan({ ...editingPlan, maxUsers: Number(e.target.value) })}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="flex items-center gap-2 text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={Boolean(editingPlan.whiteLabelEnabled)}
                    onChange={(e) => setEditingPlan({ ...editingPlan, whiteLabelEnabled: e.target.checked })}
                  />
                  <span>Includes Full White-Label Branding & Custom Domain</span>
                </label>
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200">
                  Included Features (one per line)
                </label>
                <textarea
                  rows={3}
                  value={planFeaturesText}
                  onChange={(e) => setPlanFeaturesText(e.target.value)}
                  className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-xs text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
                />
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
              <button
                type="button"
                onClick={() => setEditingPlan(null)}
                className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-[#2D325A] dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingPlan}
                className="rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454] disabled:opacity-60"
              >
                {savingPlan ? 'Saving...' : 'Save Plan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};

const ConvertLeadModal: React.FC<{
  lead: DemoLead;
  plans: SubscriptionPlan[];
  planId: string;
  brandName: string;
  domain: string;
  submitting: boolean;
  onPlanChange: (val: string) => void;
  onBrandChange: (val: string) => void;
  onDomainChange: (val: string) => void;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
}> = ({
  lead,
  plans,
  planId,
  brandName,
  domain,
  submitting,
  onPlanChange,
  onBrandChange,
  onDomainChange,
  onClose,
  onSubmit,
}) => (
  <div
    className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-[2px]"
    onClick={onClose}
  >
    <form
      onSubmit={onSubmit}
      onClick={(e) => e.stopPropagation()}
      className="w-full max-w-md overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl dark:border-[#24284A] dark:bg-[#141836]"
    >
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-[#24284A]">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-[#D9232E]" />
          <h2 className="font-display text-base font-bold text-[#211D70] dark:text-white">
            Convert Lead to SaaS Client
          </h2>
        </div>
        <button type="button" onClick={onClose} aria-label="Close">
          <X className="h-4 w-4 text-slate-400" />
        </button>
      </div>

      <div className="space-y-3.5 p-5 text-xs">
        <div className="rounded-lg border border-slate-200 bg-[#F7F8FC] p-3 dark:border-[#24284A] dark:bg-[#0D1025]">
          <p className="font-semibold text-[#211D70] dark:text-white">{lead.organization}</p>
          <p className="mt-0.5 text-slate-600 dark:text-slate-300">
            {lead.fullName} · <span className="font-mono">{lead.workEmail}</span>
          </p>
        </div>

        <div>
          <label className="block font-semibold text-[#1A1759] dark:text-slate-200">
            White-Label Brand Name
          </label>
          <input
            type="text"
            required
            value={brandName}
            onChange={(e) => onBrandChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
          />
        </div>

        <div>
          <label className="block font-semibold text-[#1A1759] dark:text-slate-200">
            Custom Tenant Domain
          </label>
          <input
            type="text"
            value={domain}
            onChange={(e) => onDomainChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-3 py-2 font-mono text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
          />
        </div>

        <div>
          <label className="block font-semibold text-[#1A1759] dark:text-slate-200">
            Starting Subscription Plan
          </label>
          <select
            value={planId}
            onChange={(e) => onPlanChange(e.target.value)}
            className="mt-1 w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-[#1A1759] dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-white"
          >
            {plans.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} — {formatInr(p.monthlyPriceInr)}/mo
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="flex justify-end gap-2 border-t border-slate-200 px-5 py-3.5 dark:border-[#24284A]">
        <button
          type="button"
          onClick={onClose}
          className="rounded-md border border-slate-200 px-3.5 py-2 text-xs font-semibold text-slate-600 dark:border-[#2D325A] dark:text-slate-300"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          className="rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
        >
          {submitting ? 'Provisioning...' : 'Provision Client Tenant'}
        </button>
      </div>
    </form>
  </div>
);
