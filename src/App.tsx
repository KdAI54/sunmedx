import React from 'react';
import { AppLayout } from './components/AppLayout';
import { AuthProvider, useAuth } from './context/AuthContext';
import { ApiDocsPage, UsersAdminPage } from './pages/AdminAndApiDocsPage';
import { AssetDetailPage } from './pages/AssetDetailPage';
import { AssetNewPage } from './pages/AssetNewPage';
import { AssetsPage } from './pages/AssetsPage';
import { CalibrationPage } from './pages/CalibrationPage';
import { CompliancePage } from './pages/CompliancePage';
import { ContractsAndVendorPage } from './pages/ContractsAndVendorPage';
import { DashboardPage } from './pages/DashboardPage';
import { LandingPage } from './pages/LandingPage';
import { LoginPage } from './pages/LoginPage';
import { PreventiveMaintenancePage } from './pages/PreventiveMaintenancePage';
import { WorkOrderDetailPage, WorkOrderNewPage } from './pages/WorkOrderDetailPage';
import { WorkOrdersPage } from './pages/WorkOrdersPage';
import type { AccreditationStandard } from './types/cmms';

const RouterView: React.FC = () => {
  const { user, route, navigate } = useAuth();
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
    const defaultTarget = user.role === 'VENDOR' ? '/vendor-portal' : '/dashboard';
    return (
      <AppLayout>
        {user.role === 'VENDOR' ? (
          <ContractsAndVendorPage mode="vendor-portal" />
        ) : (
          <DashboardPage section="overview" />
        )}
        <RedirectHelper target={defaultTarget} onRedirect={navigate} />
      </AppLayout>
    );
  }

  let page: React.ReactNode = <DashboardPage section="overview" />;

  if (cleanRoute === '/dashboard') page = <DashboardPage section="overview" />;
  else if (cleanRoute === '/dashboard/fleet') page = <DashboardPage section="fleet" />;
  else if (cleanRoute === '/dashboard/technicians') page = <DashboardPage section="technicians" />;
  else if (cleanRoute === '/reports') page = <DashboardPage section="reports" />;
  else if (cleanRoute === '/assets') page = <AssetsPage />;
  else if (cleanRoute === '/assets/new') page = <AssetNewPage />;
  else if (cleanRoute.match(/^\/assets\/([^/]+)\/qr$/)) {
    const id = cleanRoute.match(/^\/assets\/([^/]+)\/qr$/)![1];
    page = <AssetDetailPage assetId={id} qrMode />;
  } else if (cleanRoute.match(/^\/assets\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/assets\/([^/]+)$/)![1];
    page = <AssetDetailPage assetId={id} />;
  } else if (cleanRoute === '/work-orders') page = <WorkOrdersPage />;
  else if (cleanRoute === '/work-orders/new') page = <WorkOrderNewPage />;
  else if (cleanRoute.match(/^\/work-orders\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/work-orders\/([^/]+)$/)![1];
    page = <WorkOrderDetailPage workOrderId={id} />;
  } else if (cleanRoute === '/pm') page = <PreventiveMaintenancePage subView="list" />;
  else if (cleanRoute === '/pm/schedules') page = <PreventiveMaintenancePage subView="schedules" />;
  else if (cleanRoute.match(/^\/pm\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/pm\/([^/]+)$/)![1];
    page = <PreventiveMaintenancePage subView="execute" pmId={id} />;
  } else if (cleanRoute === '/calibration') page = <CalibrationPage subView="list" />;
  else if (cleanRoute.match(/^\/calibration\/([^/]+)\/certificate$/)) {
    const id = cleanRoute.match(/^\/calibration\/([^/]+)\/certificate$/)![1];
    page = <CalibrationPage subView="certificate" calId={id} />;
  } else if (cleanRoute.match(/^\/calibration\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/calibration\/([^/]+)$/)![1];
    page = <CalibrationPage subView="detail" calId={id} />;
  } else if (cleanRoute === '/contracts') page = <ContractsAndVendorPage mode="contracts" />;
  else if (cleanRoute.match(/^\/contracts\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/contracts\/([^/]+)$/)![1];
    page = <ContractsAndVendorPage mode="contract-detail" id={id} />;
  } else if (cleanRoute === '/vendor-portal') page = <ContractsAndVendorPage mode="vendor-portal" />;
  else if (cleanRoute.match(/^\/vendor-portal\/([^/]+)$/)) {
    const id = cleanRoute.match(/^\/vendor-portal\/([^/]+)$/)![1];
    page = <ContractsAndVendorPage mode="vendor-portal" id={id} />;
  } else if (cleanRoute === '/compliance') page = <CompliancePage mode="overview" />;
  else if (cleanRoute === '/compliance/binder') page = <CompliancePage mode="binder" />;
  else if (cleanRoute.match(/^\/compliance\/([^/]+)$/)) {
    const std = cleanRoute.match(/^\/compliance\/([^/]+)$/)![1].toUpperCase() as AccreditationStandard;
    page = <CompliancePage mode="standard" standard={std} />;
  } else if (cleanRoute === '/users') page = <UsersAdminPage />;
  else if (cleanRoute === '/api-docs') page = <ApiDocsPage />;

  return <AppLayout>{page}</AppLayout>;
};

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

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#F7F8FC] px-4 text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
          <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-[#24284A] dark:bg-[#141836]">
            <h1 className="font-display text-lg font-bold text-[#211D70] dark:text-white">
              SunMedX Console Recovery
            </h1>
            <p className="mt-2 text-xs text-slate-600 dark:text-slate-300">{this.state.message}</p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, message: '' })}
              className="mt-4 rounded-md bg-[#D9232E] px-4 py-2 text-xs font-semibold text-white hover:bg-[#B91C1C]"
            >
              Retry View
            </button>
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
        <RouterView />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
