import React, { useEffect, useState } from 'react';
import { ChevronDown, Eye, EyeOff, Moon, Sun } from 'lucide-react';
import { SunMedXLogo } from '../components/SunMedXLogo';
import { useAuth } from '../context/AuthContext';
import type { AuthUser, UserRole } from '../types/cmms';

interface AuthStatusResponse {
  bootstrapped: boolean;
  envPasscodeConfigured: boolean;
  rolesSummary?: Array<{ email: string; name: string; role: UserRole }>;
}

const ROLE_LABELS: Record<UserRole, string> = {
  SUPER_ADMIN: 'Super Admin',
  BME_HEAD: 'BME Head',
  BME_TECHNICIAN: 'BME Technician',
  HOSPITAL_ADMIN: 'Hospital Admin',
  VENDOR: 'AMC/CMC Vendor',
  CALIBRATION_LAB: 'Calibration Lab',
};

export const LoginPage: React.FC = () => {
  const { setSession, navigate, apiFetch, darkMode, toggleDarkMode } = useAuth();
  const [status, setStatus] = useState<AuthStatusResponse | null>(null);
  const [statusLoaded, setStatusLoaded] = useState(false);
  const [email, setEmail] = useState('krishnadigitalai@gmail.com');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showRoles, setShowRoles] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 6000);

    apiFetch<AuthStatusResponse>('/auth/status', { signal: controller.signal })
      .then((res) => {
        if (!active) return;
        if (res && typeof res.bootstrapped === 'boolean') {
          setStatus({
            bootstrapped: res.bootstrapped,
            envPasscodeConfigured: Boolean(res.envPasscodeConfigured),
            rolesSummary: Array.isArray(res.rolesSummary) ? res.rolesSummary : [],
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
        if (active) setStatusLoaded(true);
      });

    return () => {
      active = false;
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [apiFetch]);

  const isClaimMode = status ? !status.bootstrapped && !status.envPasscodeConfigured : false;
  const rolesSummary = Array.isArray(status?.rolesSummary) ? status.rolesSummary : [];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !email.includes('@')) {
      setError('Enter a valid email address.');
      return;
    }
    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (isClaimMode && password !== confirmPassword) {
      setError('Passcodes do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint = isClaimMode ? '/auth/bootstrap' : '/auth/login';
      const data = await apiFetch<{ token: string; user: AuthUser }>(endpoint, {
        method: 'POST',
        body: { email: email.trim(), password },
      });
      setSession(data.token, data.user);
      navigate(data.user.role === 'VENDOR' ? '/vendor-portal' : '/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center bg-[#F7F8FC] px-4 py-12 text-[#1A1759] dark:bg-[#0D1025] dark:text-slate-100">
      {/* Subtle Top-Right Theme Toggle */}
      <button
        type="button"
        onClick={toggleDarkMode}
        aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
        className="absolute right-5 top-5 inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#E1E3EA] bg-white text-slate-600 transition-colors hover:bg-slate-50 dark:border-[#24284A] dark:bg-[#141836] dark:text-slate-300 dark:hover:bg-[#1E234B]"
      >
        {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
      </button>

      {/* Centered Brand Mark */}
      <div className="mb-7">
        <SunMedXLogo darkText subtitle="Biomedical Engineering CMMS" />
      </div>

      {/* Clean Single-Card Sign-In */}
      <div className="w-full max-w-[420px] overflow-hidden rounded-xl border border-[#E1E3EA] bg-white shadow-sm dark:border-[#24284A] dark:bg-[#141836]">
        <div className="h-1 w-full bg-[#211D70]" />
        <div className="p-8">
          {!statusLoaded ? (
            <div className="space-y-4 py-4">
              <div className="h-7 w-40 rounded bg-slate-100 dark:bg-[#1E234B]" />
              <div className="h-4 w-64 rounded bg-slate-100 dark:bg-[#1E234B]" />
              <div className="mt-4 h-10 w-full rounded bg-slate-100 dark:bg-[#1E234B]" />
              <div className="h-10 w-full rounded bg-slate-100 dark:bg-[#1E234B]" />
              <div className="h-10 w-full rounded bg-[#211D70]/15 dark:bg-[#1E234B]" />
            </div>
          ) : (
            <>
              <h1 className="font-display text-2xl font-bold tracking-tight text-[#211D70] dark:text-white">
                {isClaimMode ? 'Set up SunMedX' : 'Log in'}
              </h1>
              <p className="mt-1.5 text-sm text-slate-600 dark:text-slate-400">
                {isClaimMode
                  ? 'Create a workspace passcode (8+ characters) to get started.'
                  : 'Enter your email address and password to continue.'}
              </p>

              <form onSubmit={handleSubmit} className="mt-6 space-y-4">
                <div>
                  <label
                    htmlFor="login-email"
                    className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                  >
                    Email address
                  </label>
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@hospital.org"
                    className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none transition focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
                  />
                </div>

                <div>
                  <label
                    htmlFor="login-password"
                    className="block text-xs font-semibold text-[#1A1759] dark:text-slate-200"
                  >
                    {isClaimMode ? 'Workspace passcode' : 'Password'}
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
                      className="w-full rounded-md border border-[#CACDD8] bg-white py-2.5 pl-3.5 pr-10 text-sm text-[#1A1759] outline-none transition focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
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
                      Confirm passcode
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
                      className="mt-1.5 w-full rounded-md border border-[#CACDD8] bg-white px-3.5 py-2.5 text-sm text-[#1A1759] outline-none transition focus:border-[#211D70] focus:ring-2 focus:ring-[#211D70]/20 dark:border-[#2D325A] dark:bg-[#0D1025] dark:text-slate-100"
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
                  className="w-full rounded-md bg-[#D9232E] px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#B91C1C] disabled:opacity-60"
                >
                  {submitting ? 'Signing in...' : isClaimMode ? 'Activate & Continue' : 'Continue'}
                </button>
              </form>

              {/* Quiet Collapsible Role Account Picker */}
              {rolesSummary.length > 0 && (
                <div className="mt-6 border-t border-slate-100 pt-4 dark:border-[#24284A]">
                  <button
                    type="button"
                    onClick={() => setShowRoles((prev) => !prev)}
                    aria-expanded={showRoles}
                    className="flex w-full items-center justify-between text-xs font-medium text-slate-500 transition-colors hover:text-[#211D70] dark:text-slate-400 dark:hover:text-amber-400"
                  >
                    <span>Switch institutional role account</span>
                    <ChevronDown
                      className={`h-3.5 w-3.5 transition-transform duration-150 ${showRoles ? 'rotate-180' : ''}`}
                    />
                  </button>

                  {showRoles && (
                    <div className="mt-3 divide-y divide-slate-100 rounded-md border border-slate-200 dark:divide-[#24284A] dark:border-[#24284A]">
                      {rolesSummary.map((acct) => {
                        const selected = email === acct.email;
                        return (
                          <button
                            key={acct.email}
                            type="button"
                            onClick={() => {
                              setEmail(acct.email);
                              setShowRoles(false);
                            }}
                            className={`flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-xs transition-colors ${
                              selected
                                ? 'bg-indigo-50/70 text-[#211D70] dark:bg-indigo-950/40 dark:text-amber-400'
                                : 'hover:bg-slate-50 dark:hover:bg-[#1E234B]/50'
                            }`}
                          >
                            <span className="font-medium truncate">
                              {ROLE_LABELS[acct.role] ?? acct.role}
                            </span>
                            <span className="font-mono text-[11px] text-slate-500 truncate dark:text-slate-400">
                              {acct.email}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* Quiet Compliance Footer */}
      <p className="mt-6 text-center text-xs text-slate-500 dark:text-slate-400">
        SunMedX Biomedical Engineering CMMS · NABH · JCI · TJC · CDSCO
      </p>
    </div>
  );
};
