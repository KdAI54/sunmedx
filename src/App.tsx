import React, { lazy, Suspense } from 'react';
import { AppLayout } from './components/AppLayout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import type { AccreditationStandard } from './types/cmms';

const CHUNK_RETRY_STORAGE_KEY = 'sunmedx.chunk_reload_at';

function lazyWithRetry<T extends React.ComponentType<any>>(
  factory: () => Promise<{ default: T }>
): React.LazyExoticComponent<T> {
  return lazy(async () => {
    try {
      return await factory();
    } catch (firstErr) {
      await new Promise((resolve) => setTimeout(resolve, 250));
      try {
        return await factory();
      } catch (secondErr) {
        if (typeof window !== 'undefined') {
          try {
            const lastReload = Number(window.sessionStorage.getItem(CHUNK_RETRY_STORAGE_KEY) || '0');
            if (!lastReload || Date.now() - lastReload > 15_000) {
              window.sessionStorage.setItem(CHUNK_RETRY_STORAGE_KEY, String(Date.now()));
              window.location.reload();
              return new Promise<{ default: T }>(() => {});
            }
          } catch {
            // ignore storage errors
          }
        }
        throw secondErr ?? firstErr;
      }
    }
  });
}

const ApiDocsPage = lazyWithRetry(() =>
  import('./pages/AdminAndApiDocsPage').then((m) => ({ default: m.ApiDocsPage }))
);
const UsersAdminPage = lazyWithRetry(() =>
  import('./pages/AdminAndApiDocsPage').then((m) => ({ default: m.UsersAdminPage }))
);
const AssetDetailPage = lazyWithRetry(() =>
  import('./pages/AssetDetailPage').then((m) => ({ default: m.AssetDetailPage }))
);
const AssetNewPage = lazyWithRetry(() =>
  import('./pages/AssetNewPage').then((m) => ({ default: m.AssetNewPage }))
);
const AssetsPage = lazyWithRetry(() =>
  import('./pages/AssetsPage').then((m) => ({ default: m.AssetsPage }))
);
const CalibrationPage = lazyWithRetry(() =>
  import('./pages/CalibrationPage').then((m) => ({ default: m.CalibrationPage }))
);
const CompliancePage = lazyWithRetry(() =>
  import('./pages/CompliancePage').then((m) => ({ default: m.CompliancePage }))
);
const ContractsAndVendorPage = lazyWithRetry(() =>
  import('./pages/ContractsAndVendorPage').then((m) => ({ default: m.ContractsAndVendorPage }))
);
const DashboardPage = lazyWithRetry(() =>
  import('./pages/DashboardPage').then((m) => ({ default: m.DashboardPage }))
);
const PreventiveMaintenancePage = lazyWithRetry(() =>
  import('./pages/PreventiveMaintenancePage').then((m) => ({ default: m.PreventiveMaintenancePage }))
);
const SuperAdminConsolePage = lazyWithRetry(() =>
  import('./pages/SuperAdminConsolePage').then((m) => ({ default: m.SuperAdminConsolePage }))
);
const WorkOrderDetailPage = lazyWithRetry(() =>
  import('./pages/WorkOrderDetailPage').then((m) => ({ default: m.WorkOrderDetailPage }))
);
const WorkOrderNewPage = lazyWithRetry(() =>
  import('./pages/WorkOrderDetailPage').then((m) => ({ default: m.WorkOrderNewPage }))
);
const WorkOrdersPage = lazyWithRetry(() =>
  import('./pages/WorkOrdersPage').then((m) => ({ default: m.WorkOrdersPage }))
);

const RouteLoadingFallback: React.FC = () => (
  <div className="flex min-h-screen items-center justify-center bg-[#F7F8FC] text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
    <div className="flex flex-col items-center gap-3 text-center">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-[#211D70]/25 border-t-[#D9232E] dark:border-white/20 dark:border-t-[#FBBF24]" />
      <p className="font-mono text-xs font-medium text-slate-500 dark:text-slate-400">
        Loading SunMedX Workspace...
      </p>
    </div>
  </div>
);

const RouterView: React.FC = () => {
  const { user, route, navigate, previewClient, activeBranding } = useAuth();
  const cleanRoute = route.split('?')[0].split('#')[0];

  if (!user) {
    if (cleanRoute === '/login') {
      return <LoginPage />;
    }
    if (cleanRoute === '/privacy') {
      return <LandingPage initialLegalDoc="privacy" />;
    }
    if (cleanRoute === '/terms') {
      return <LandingPage initialLegalDoc="terms" />;
    }
    return <LandingPage />;
  }

  if (cleanRoute === '/' || cleanRoute === '/login') {
    const defaultTarget =
      user.role === 'SUPER_ADMIN' && !previewClient
        ? '/super-admin'
        : user.role === 'VENDOR'
        ? '/vendor-portal'
        : '/dashboard';
    return (
      <AppLayout>
        {defaultTarget === '/super-admin' ? (
          <SuperAdminConsolePage section="overview" />
        ) : defaultTarget === '/vendor-portal' ? (
          <ContractsAndVendorPage mode="vendor-portal" />
        ) : (
          <DashboardPage section="overview" />
        )}
        <RedirectHelper target={defaultTarget} onRedirect={navigate} />
      </AppLayout>
    );
  }

  const isModuleDisabled = (modKey: string) =>
    Boolean(
      activeBranding?.enabledModules &&
        activeBranding.enabledModules.length > 0 &&
        !activeBranding.enabledModules.includes(modKey)
    );

  const renderModuleBlocked = (modLabel: string) => (
    <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-8 text-center dark:border-[#24284A] dark:bg-[#141836]">
      <h1 className="font-display text-lg font-bold text-[#211D70] dark:text-white">
        {modLabel} Module Disabled
      </h1>
      <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
        This CMMS module is currently restricted by your tenant subscription &amp; RBAC policy.
      </p>
      <button
        type="button"
        onClick={() => navigate('/dashboard')}
        className="mt-4 rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454]"
      >
        Return to Console Home
      </button>
    </div>
  );

  let page: React.ReactNode =
    user.role === 'SUPER_ADMIN' && !previewClient ? (
      <SuperAdminConsolePage section="overview" />
    ) : (
      <DashboardPage section="overview" />
    );

  if (cleanRoute.startsWith('/super-admin') || cleanRoute === '/leads') {
    if (user.role !== 'SUPER_ADMIN') {
      page = (
        <AppAccessDenied onReturn={() => navigate(user.role === 'VENDOR' ? '/vendor-portal' : '/dashboard')} />
      );
    } else if (cleanRoute === '/super-admin') {
      page = <SuperAdminConsolePage section="overview" />;
    } else if (cleanRoute === '/super-admin/leads' || cleanRoute === '/leads') {
      page = <SuperAdminConsolePage section="leads" />;
    } else if (cleanRoute === '/super-admin/clients') {
      page = <SuperAdminConsolePage section="clients" />;
    } else if (cleanRoute === '/super-admin/rbac') {
      page = <SuperAdminConsolePage section="rbac" />;
    } else if (cleanRoute === '/super-admin/plans') {
      page = <SuperAdminConsolePage section="plans" />;
    } else if (cleanRoute === '/super-admin/gateways') {
      page = <SuperAdminConsolePage section="gateways" />;
    }
  } else if (cleanRoute === '/dashboard') page = <DashboardPage section="overview" />;
  else if (cleanRoute === '/dashboard/fleet') page = <DashboardPage section="fleet" />;
  else if (cleanRoute === '/dashboard/technicians') page = <DashboardPage section="technicians" />;
  else if (cleanRoute === '/reports') page = <DashboardPage section="reports" />;
  else if (cleanRoute.startsWith('/assets')) {
    if (isModuleDisabled('ASSETS')) {
      page = renderModuleBlocked('Asset & UMDNS Registry');
    } else if (cleanRoute === '/assets') page = <AssetsPage />;
    else if (cleanRoute === '/assets/new') page = <AssetNewPage />;
    else if (cleanRoute.match(/^\/assets\/([^/]+)\/qr$/)) {
      const id = cleanRoute.match(/^\/assets\/([^/]+)\/qr$/)![1];
      page = <AssetDetailPage assetId={id} qrMode />;
    } else if (cleanRoute.match(/^\/assets\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/assets\/([^/]+)$/)![1];
      page = <AssetDetailPage assetId={id} />;
    }
  } else if (cleanRoute.startsWith('/work-orders')) {
    if (isModuleDisabled('WORK_ORDERS')) {
      page = renderModuleBlocked('Work Orders & CAPA');
    } else if (cleanRoute === '/work-orders') page = <WorkOrdersPage />;
    else if (cleanRoute === '/work-orders/new') page = <WorkOrderNewPage />;
    else if (cleanRoute.match(/^\/work-orders\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/work-orders\/([^/]+)$/)![1];
      page = <WorkOrderDetailPage workOrderId={id} />;
    }
  } else if (cleanRoute.startsWith('/pm')) {
    if (isModuleDisabled('PM')) {
      page = renderModuleBlocked('Preventive Maintenance');
    } else if (cleanRoute === '/pm') page = <PreventiveMaintenancePage subView="list" />;
    else if (cleanRoute === '/pm/schedules') page = <PreventiveMaintenancePage subView="schedules" />;
    else if (cleanRoute.match(/^\/pm\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/pm\/([^/]+)$/)![1];
      page = <PreventiveMaintenancePage subView="execute" pmId={id} />;
    }
  } else if (cleanRoute.startsWith('/calibration')) {
    if (isModuleDisabled('CALIBRATION')) {
      page = renderModuleBlocked('Calibration & Metrology');
    } else if (cleanRoute === '/calibration') page = <CalibrationPage subView="list" />;
    else if (cleanRoute.match(/^\/calibration\/([^/]+)\/certificate$/)) {
      const id = cleanRoute.match(/^\/calibration\/([^/]+)\/certificate$/)![1];
      page = <CalibrationPage subView="certificate" calId={id} />;
    } else if (cleanRoute.match(/^\/calibration\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/calibration\/([^/]+)$/)![1];
      page = <CalibrationPage subView="detail" calId={id} />;
    }
  } else if (cleanRoute.startsWith('/contracts') || cleanRoute.startsWith('/vendor-portal')) {
    if (isModuleDisabled('CONTRACTS')) {
      page = renderModuleBlocked('AMC/CMC & Vendor Portal');
    } else if (cleanRoute === '/contracts') page = <ContractsAndVendorPage mode="contracts" />;
    else if (cleanRoute.match(/^\/contracts\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/contracts\/([^/]+)$/)![1];
      page = <ContractsAndVendorPage mode="contract-detail" id={id} />;
    } else if (cleanRoute === '/vendor-portal') page = <ContractsAndVendorPage mode="vendor-portal" />;
    else if (cleanRoute.match(/^\/vendor-portal\/([^/]+)$/)) {
      const id = cleanRoute.match(/^\/vendor-portal\/([^/]+)$/)![1];
      page = <ContractsAndVendorPage mode="vendor-portal" id={id} />;
    }
  } else if (cleanRoute.startsWith('/compliance')) {
    if (isModuleDisabled('COMPLIANCE')) {
      page = renderModuleBlocked('Accreditation Readiness');
    } else if (cleanRoute === '/compliance') page = <CompliancePage mode="overview" />;
    else if (cleanRoute === '/compliance/binder') page = <CompliancePage mode="binder" />;
    else if (cleanRoute.match(/^\/compliance\/([^/]+)$/)) {
      const std = cleanRoute.match(/^\/compliance\/([^/]+)$/)![1].toUpperCase() as AccreditationStandard;
      page = <CompliancePage mode="standard" standard={std} />;
    }
  } else if (cleanRoute === '/users') page = <UsersAdminPage />;
  else if (cleanRoute === '/api-docs') {
    page = isModuleDisabled('API_DOCS') ? renderModuleBlocked('API Explorer') : <ApiDocsPage />;
  }

  return <AppLayout>{page}</AppLayout>;
};

const AppAccessDenied: React.FC<{ onReturn: () => void }> = ({ onReturn }) => (
  <div className="mx-auto max-w-lg rounded-xl border border-rose-200 bg-white p-8 text-center dark:border-rose-900 dark:bg-[#141836]">
    <h1 className="font-display text-lg font-bold text-[#D9232E]">Restricted SaaS Control Plane</h1>
    <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">
      SaaS purchase leads, client billing, and multi-tenant white-label controls are strictly
      restricted to Platform Super Administrators.
    </p>
    <button
      type="button"
      onClick={onReturn}
      className="mt-4 rounded-md bg-[#211D70] px-4 py-2 text-xs font-semibold text-white hover:bg-[#181454]"
    >
      Return to Hospital Console
    </button>
  </div>
);

const RedirectHelper: React.FC<{ target: string; onRedirect: (to: string) => void }> = ({
  target,
  onRedirect,
}) => {
  React.useEffect(() => {
    onRedirect(target);
  }, [target, onRedirect]);
  return null;
};

class AppErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error.message || 'Unexpected application error.' };
  }

  componentDidCatch(error: Error) {
    console.error('SunMedX UI ErrorBoundary caught error:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F7F8FC] px-4 text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#24284A] dark:bg-[#141836]">
            <h1 className="font-display text-lg font-bold text-[#211D70] dark:text-white">
              SunMedX Console Recovery
            </h1>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{this.state.message}</p>
            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => this.setState({ hasError: false, message: '' })}
                className="rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
              >
                Retry View
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#0D1025] dark:text-slate-200"
              >
                Reload Page
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <Suspense fallback={<RouteLoadingFallback />}>
          <RouterView />
        </Suspense>
      </AuthProvider>
    </AppErrorBoundary>
  );
}
