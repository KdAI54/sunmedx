import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { AuthUser, AuthUserTenantBranding, SaasClient } from '../types/cmms';
import {
  enqueueOfflineMutation,
  flushOfflineMutations,
  getQueuedMutations,
} from '../utils/offlineQueue';

let staticFallbackActive = false;

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  route: string;
  darkMode: boolean;
  queuedCount: number;
  tenantBranding: AuthUserTenantBranding | null;
  previewClient: SaasClient | null;
  activeBranding: AuthUserTenantBranding | null;
  navigate: (to: string) => void;
  toggleDarkMode: () => void;
  setSession: (token: string, user: AuthUser, tenantBranding?: AuthUserTenantBranding | null) => void;
  startTenantPreview: (client: SaasClient) => void;
  exitTenantPreview: () => void;
  logout: (redirectTo?: string) => void;
  apiFetch: <T = unknown>(
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
      body?: unknown;
      queueWhenOffline?: boolean;
      signal?: AbortSignal;
      bypassCache?: boolean;
    }
  ) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const SESSION_STORAGE_KEY = 'sunmedx.session.v1';

interface PersistedSession {
  token: string;
  user: AuthUser;
  tenantBranding: AuthUserTenantBranding | null;
}

function readStoredSession(): PersistedSession | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedSession>;
    if (parsed && typeof parsed.token === 'string' && parsed.token && parsed.user && parsed.user.id) {
      return {
        token: parsed.token,
        user: parsed.user,
        tenantBranding: parsed.tenantBranding ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

function writeStoredSession(session: PersistedSession | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!session) {
      window.sessionStorage.removeItem(SESSION_STORAGE_KEY);
    } else {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(session));
    }
  } catch {
    // ignore restricted storage contexts
  }
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const initialSession = useMemo(() => readStoredSession(), []);
  const [token, setToken] = useState<string | null>(() => initialSession?.token ?? null);
  const [user, setUser] = useState<AuthUser | null>(() => initialSession?.user ?? null);
  const [tenantBranding, setTenantBranding] = useState<AuthUserTenantBranding | null>(
    () => initialSession?.tenantBranding ?? null
  );
  const [previewClient, setPreviewClient] = useState<SaasClient | null>(null);
  const [route, setRoute] = useState<string>(() =>
    typeof window !== 'undefined' ? `${window.location.pathname || '/'}${window.location.search || ''}` : '/'
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [queuedCount, setQueuedCount] = useState<number>(0);

  const tokenRef = useRef<string | null>(token);
  tokenRef.current = token;
  const getCacheRef = useRef<Map<string, { expiresAt: number; data: unknown }>>(new Map());
  const inFlightGetRef = useRef<Map<string, Promise<unknown>>>(new Map());

  const clearApiCache = useCallback(() => {
    getCacheRef.current.clear();
    inFlightGetRef.current.clear();
  }, []);

  useEffect(() => {
    const onPopState = () => {
      setRoute(`${window.location.pathname || '/'}${window.location.search || ''}`);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const activeBranding = useMemo<AuthUserTenantBranding | null>(() => {
    if (previewClient) {
      return {
        clientId: previewClient.id,
        brandName: previewClient.brandName,
        brandSubtitle: previewClient.brandSubtitle,
        logoUrl: previewClient.logoUrl,
        primaryColor: previewClient.primaryColor,
        accentColor: previewClient.accentColor,
        customDomain: previewClient.customDomain,
        enabledModules: previewClient.enabledModules,
        allowedRoles: previewClient.allowedRoles,
      };
    }
    if (user?.role === 'SUPER_ADMIN') {
      return null;
    }
    return tenantBranding;
  }, [previewClient, user?.role, tenantBranding]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.documentElement.style.setProperty('--brand-primary', activeBranding?.primaryColor || '#211D70');
    document.documentElement.style.setProperty('--brand-accent', activeBranding?.accentColor || '#D9232E');
  }, [activeBranding]);

  const navigate = useCallback((to: string) => {
    const [pathWithQuery, hashPart] = to.split('#');
    if (to === window.location.pathname + window.location.search + window.location.hash) return;
    window.history.pushState({}, '', to);
    setRoute(pathWithQuery || '/');
    if (hashPart) {
      setTimeout(() => {
        const el = document.getElementById(hashPart);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 150);
    } else {
      window.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, []);

  const toggleDarkMode = useCallback(() => {
    setDarkMode((prev) => !prev);
  }, []);

  const setSession = useCallback(
    (newToken: string, newUser: AuthUser, nextBranding: AuthUserTenantBranding | null = null) => {
      clearApiCache();
      tokenRef.current = newToken;
      setToken(newToken);
      setUser(newUser);
      setTenantBranding(nextBranding);
      setPreviewClient(null);
      writeStoredSession({ token: newToken, user: newUser, tenantBranding: nextBranding });
    },
    [clearApiCache]
  );

  const startTenantPreview = useCallback(
    (client: SaasClient) => {
      clearApiCache();
      setPreviewClient(client);
    },
    [clearApiCache]
  );

  const exitTenantPreview = useCallback(() => {
    clearApiCache();
    setPreviewClient(null);
  }, [clearApiCache]);

  const logout = useCallback(
    (redirectTo?: string) => {
      const target = typeof redirectTo === 'string' && redirectTo.startsWith('/') ? redirectTo : '/login';
      clearApiCache();
      tokenRef.current = null;
      setToken(null);
      setUser(null);
      setTenantBranding(null);
      setPreviewClient(null);
      writeStoredSession(null);
      navigate(target);
    },
    [clearApiCache, navigate]
  );

  const invokeStaticAdapter = useCallback(
    async <T = unknown>(
      relUrl: string,
      method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
      body: unknown
    ): Promise<T> => {
      const { handleStaticApiRequest, StaticApiError } = await import('../utils/staticApiAdapter');
      try {
        return await handleStaticApiRequest<T>(relUrl, method, body, tokenRef.current);
      } catch (err) {
        if (err instanceof StaticApiError && err.status === 401 && tokenRef.current) {
          tokenRef.current = null;
          setToken(null);
          setUser(null);
          setTenantBranding(null);
          setPreviewClient(null);
          writeStoredSession(null);
        }
        throw err;
      }
    },
    []
  );

  const apiFetch = useCallback(
    async <T = unknown>(
      path: string,
      options: {
        method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
        body?: unknown;
        queueWhenOffline?: boolean;
        signal?: AbortSignal;
        bypassCache?: boolean;
      } = {}
    ): Promise<T> => {
      const method = options.method ?? 'GET';
      const apiBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/$/, '');
      const relUrl = path.startsWith('/api/') ? path : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;
      const url = `${apiBase}${relUrl}`;

      if (method !== 'GET') {
        clearApiCache();
      }

      if (!apiBase && staticFallbackActive) {
        return invokeStaticAdapter<T>(relUrl, method, options.body);
      }

      if (
        typeof navigator !== 'undefined' &&
        !navigator.onLine &&
        method !== 'GET' &&
        options.queueWhenOffline
      ) {
        enqueueOfflineMutation(url, method, options.body);
        setQueuedCount(getQueuedMutations().length);
        return { offlineQueued: true } as T;
      }

      const isCacheableGet =
        method === 'GET' &&
        !options.signal &&
        !relUrl.startsWith('/api/v1/auth/') &&
        relUrl !== '/api/v1/health' &&
        relUrl !== '/api/v1/db-status';
      const cacheKey = `${tokenRef.current || 'anon'}::${url}`;

      if (isCacheableGet && !options.bypassCache) {
        const cached = getCacheRef.current.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          return cached.data as T;
        }
        const pending = inFlightGetRef.current.get(cacheKey);
        if (pending) {
          return pending as Promise<T>;
        }
      }

      const runNetworkRequest = async (): Promise<T> => {
        const headers: Record<string, string> = {};
        if (options.body !== undefined) {
          headers['Content-Type'] = 'application/json';
        }
        if (tokenRef.current) {
          headers['Authorization'] = `Bearer ${tokenRef.current}`;
        }

        const res = await fetch(url, {
          method,
          headers,
          signal: options.signal,
          body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
        });

        const contentType = res.headers.get('content-type') || '';
        const text = await res.text();
        const trimmed = text.trim();
        const isHtmlFallback =
          contentType.includes('text/html') || trimmed.startsWith('<!') || trimmed.startsWith('<html');
        const isStaticHostRejection =
          !apiBase &&
          (isHtmlFallback || res.status === 405 || (res.status === 404 && !contentType.includes('application/json')));

        if (isStaticHostRejection) {
          staticFallbackActive = true;
          return invokeStaticAdapter<T>(relUrl, method, options.body);
        }

        if (isHtmlFallback) {
          const htmlErr = new Error(
            'API server unreachable at this host (received HTML fallback instead of JSON). Deploy the Node server or set VITE_API_BASE_URL.'
          ) as Error & { status?: number };
          htmlErr.status = res.status || 502;
          throw htmlErr;
        }

        let data: unknown = {};
        try {
          data = text ? JSON.parse(text) : {};
        } catch {
          data = { message: text };
        }

        if (!res.ok) {
          if (res.status === 401 && tokenRef.current) {
            clearApiCache();
            tokenRef.current = null;
            setToken(null);
            setUser(null);
            setTenantBranding(null);
            setPreviewClient(null);
            writeStoredSession(null);
          }
          const errObj = data as { error?: string; code?: string };
          const error = new Error(errObj.error || `Request failed (${res.status})`) as Error & {
            status?: number;
            code?: string;
          };
          error.status = res.status;
          error.code = errObj.code;
          throw error;
        }

        if (isCacheableGet) {
          const ttlMs = relUrl === '/api/v1/openapi.json' || relUrl === '/api/v1/departments' ? 300_000 : 30_000;
          getCacheRef.current.set(cacheKey, {
            expiresAt: Date.now() + ttlMs,
            data,
          });
        }

        return data as T;
      };

      if (isCacheableGet) {
        const promise = runNetworkRequest().finally(() => {
          inFlightGetRef.current.delete(cacheKey);
        });
        inFlightGetRef.current.set(cacheKey, promise);
        return promise;
      }

      return runNetworkRequest();
    },
    [clearApiCache, invokeStaticAdapter]
  );

  useEffect(() => {
    const handleOnline = async () => {
      if (!tokenRef.current || getQueuedMutations().length === 0) return;
      try {
        await flushOfflineMutations(async (item) => {
          await apiFetch(item.path, { method: item.method, body: item.body });
        });
      } finally {
        setQueuedCount(getQueuedMutations().length);
      }
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [apiFetch]);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        route,
        darkMode,
        queuedCount,
        tenantBranding,
        previewClient,
        activeBranding,
        navigate,
        toggleDarkMode,
        setSession,
        startTenantPreview,
        exitTenantPreview,
        logout,
        apiFetch,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
