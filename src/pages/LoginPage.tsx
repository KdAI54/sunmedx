import React, { useEffect, useState } from 'react';
import { ArrowLeft, Eye, EyeOff, Lock, Moon, ShieldCheck, Sun } from 'lucide-react';
import { LegalModal, type LegalDocType } from '../components/LegalModal';
import { SunMedXLogo } from '../components/SunMedXLogo';
import { useAuth } from '../context/AuthContext';
import type { AuthUser, AuthUserTenantBranding } from '../types/cmms';

interface AuthStatusResponse {
  bootstrapped: boolean;
  envPasscodeConfigured: boolean;
}

export const LoginPage: React.FC = () => {
  const { setSession, navigate, apiFetch, darkMode, toggleDarkMode } = useAuth();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [legalDoc, setLegalDoc] = useState<LegalDocType>(null);
  const [domainBranding, setDomainBranding] = useState<AuthUserTenantBranding | null>(null);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 12000);

    apiFetch<AuthStatusResponse>('/auth/status', { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        if (res && typeof res.bootstrapped === 'boolean') {
          setStatus({
            bootstrapped: res.bootstrapped,
            envPasscodeConfigured: Boolean(res.envPasscodeConfigured),
          });
        } else {
          setError('Unable to reach SunMedX authentication service.');
        }
      })
      .catch((err) => {
        if (!active) return;
        if (err instanceof Error && err.name === 'AbortError') {
          setError('Authentication service timed out. Please verify the backend server is running.');
        } else {
          setError(
            err instanceof Error ? err.message : 'Unable to reach SunMedX authentication service.'
          );
        }
      })
      .finally(() => {
        window.clearTimeout(timer);
      });

    if (typeof window !== 'undefined' && window.location.hostname) {
      apiFetch<{ branding: AuthUserTenantBranding | null }>(
        `/branding/resolve?host=${encodeURIComponent(window.location.hostname)}`
      )
        .then((res) => {
          if (active && res?.branding) {
            setDomainBranding(res.branding);
          }
        })
        .catch(() => {});
    }

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch]);

  const isClaimMode = status ? !status.bootstrapped && !status.envPasscodeConfigured : false;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid hospital or institutional email address.');
      return;
    }
    if (isClaimMode) {
      if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
        setError('Passcode must be at least 8 characters and include a letter and a number.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passcodes do not match.');
        return;
      }
    } else if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isClaimMode ? '/auth/bootstrap' : '/auth/login';
      const data = await apiFetch<{
        token: string;
        user: AuthUser;
        tenantBranding?: AuthUserTenantBranding | null;
      }>(endpoint, {
        method: 'POST',
        body: { email: cleanEmail, password },
      });
      setSession(data.token, data.user, data.tenantBranding ?? null);
      if (data.user.role === 'SUPER_ADMIN') {
        navigate('/super-admin');
      } else if (data.user.role === 'VENDOR') {
        navigate('/vendor-portal');
      } else {
        navigate('/dashboard');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F7F8FC] px-4 py-12 text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
      {/* Top Bar Controls */}
      <button
        type="button"
        onClick={() => navigate('/')}
        className="absolute left-5 top-5 inline-flex items-center gap-1.5 rounded-md border border-[#E1E3EA] bg-white px-3 py-1.5 text-xs font-semibold text-[#211D70] hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-200 dark:hover:bg-[#1E234B]"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        <span>Back to Overview</span>
      </button>

      <button
        type="button"
        onClick={toggleDarkMode}
        aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute right-5 top-5 inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#E1E3EA] bg-white text-slate-600 hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-300 dark:hover:bg-[#1E234B]"
      >
        {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      {/* Centered Brand Mark */}
      <div className="mb-7">
        <SunMedXLogo
          darkText={!darkMode}
          brandName={domainBranding?.brandName}
          logoUrl={domainBranding?.logoUrl}
          accentColor={domainBranding?.accentColor}
          subtitle={domainBranding?.brandSubtitle || 'Biomedical Engineering CMMS'}
        />
      </div>

      {/* Clean Single-Card Sign-In */}
      <div className="w-full max-w-[420px] overflow-hidden rounded-xl border border-[#E1E3EA] bg-white shadow-sm dark:border-[#24284A] dark:bg-[#141836]">
        <div className="h-1 w-full" style={{ backgroundColor: domainBranding?.primaryColor || '#211D70' }} />
        <div className="p-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#211D70] dark:text-[#FBBF24]">
            <Lock className="h-3.5 w-3.5" />
            <span>{isClaimMode ? 'Initial Workspace Provisioning' : 'Authorized Staff Portal'}</span>
          </div>
          <h1 className="mt-2 font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
            {isClaimMode ? 'Set up administrator access' : 'Staff Sign In'}
          </h1>
          <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
            {isClaimMode
              ? 'Enter your administrator email and create a strong workspace passcode (8+ characters with letters and numbers).'
              : 'Sign in with your assigned institutional email and password.'}
          </p>

          <form onSubmit={handleSubmit} className="mt-6 space-y-4">
            <div>
              <label
                htmlFor="login-email"
                className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
              >
                Institutional Email Address
              </label>
              <input
                id="login-email"
                type="email"
                required
                autoComplete="username"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder={isClaimMode ? 'admin@hospital.org' : 'name@hospital.org'}
                className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
              />
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
              >
                {isClaimMode ? 'Administrator Passcode' : 'Password'}
              </label>
              <div className="relative mt-1.5">
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete={isClaimMode ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 8 characters"
                  className="w-full rounded-md border border-[#CACDD8] bg-white py-2.5 pl-3.5 pr-10 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  className="absolute inset-y-0 right-0 flex items-center px-3 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {isClaimMode && (
              <div>
                <label
                  htmlFor="login-confirm-password"
                  className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                >
                  Confirm Passcode
                </label>
                <input
                  id="login-confirm-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter passcode"
                  className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-md bg-[#D9232E] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#B91C1C] disabled:opacity-60"
            >
              {submitting ? 'Verifying...' : isClaimMode ? 'Activate Administrator' : 'Sign In'}
            </button>
          </form>

          <div className="mt-5 flex items-start gap-2 rounded-md border border-[#E1E3EA] bg-[#F7F8FC] px-3 py-2.5 text-[11px] leading-relaxed text-slate-600 dark:border-[#24284A] dark:bg-[#0D1025] dark:text-slate-400">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#211D70] dark:text-[#FBBF24]" />
            <span>
              Restricted to authorized biomedical staff and credentialed service partners. Want a live
              sandbox walkthrough?{' '}
              <button
                type="button"
                onClick={() => navigate('/')}
                className="font-semibold text-[#211D70] underline hover:text-[#D9232E] dark:text-indigo-300"
              >
                Book a demo
              </button>
              .
            </span>
          </div>
        </div>
      </div>

      {/* Quiet Compliance & Legal Footer */}
      <div className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-2 text-center text-xs text-slate-500 dark:text-slate-400">
        <span>SunMedX Biomedical Engineering CMMS</span>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setLegalDoc('privacy')}
          className="font-medium hover:text-[#211D70] hover:underline dark:hover:text-white"
        >
          Privacy Policy
        </button>
        <span aria-hidden="true">·</span>
        <button
          type="button"
          onClick={() => setLegalDoc('terms')}
          className="font-medium hover:text-[#211D70] hover:underline dark:hover:text-white"
        >
          Terms & Conditions
        </button>
      </div>

      <LegalModal
        activeDoc={legalDoc}
        onClose={() => setLegalDoc(null)}
        onSwitchDoc={(doc) => setLegalDoc(doc)}
      />
    </div>
  );
};
