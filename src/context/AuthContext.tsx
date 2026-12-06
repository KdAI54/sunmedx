import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { AuthUser } from '../types/cmms';
import {
  enqueueOfflineMutation,
  flushOfflineMutations,
  getQueuedMutations,
} from '../utils/offlineQueue';
import { handleStaticApiRequest, StaticApiError } from '../utils/staticApiAdapter';

let staticFallbackActive = false;

interface AuthContextValue {
  user: AuthUser | null;
  token: string | null;
  route: string;
  darkMode: boolean;
  queuedCount: number;
  navigate: (to: string) => void;
  toggleDarkMode: () => void;
  setSession: (token: string, user: AuthUser) => void;
  logout: () => void;
  apiFetch: <T = unknown>(
    path: string,
    options?: {
      method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
      body?: unknown;
      queueWhenOffline?: boolean;
      signal?: AbortSignal;
    }
  ) => Promise<T>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [route, setRoute] = useState<string>(() =>
    typeof window !== 'undefined' ? window.location.pathname || '/' : '/'
  );
  const [darkMode, setDarkMode] = useState<boolean>(false);
  const [queuedCount, setQueuedCount] = useState<number>(0);

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = token;

  useEffect(() => {
    const onPopState = () => {
      setRoute(window.location.pathname || '/');
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const navigate = useCallback((to: string) => {
    const [pathPart, hashPart] = to.split('#');
    if (to === window.location.pathname + window.location.hash) return;
    window.history.pushState({}, '', to);
    setRoute(pathPart || '/');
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

  const setSession = useCallback((newToken: string, newUser: AuthUser) => {
    tokenRef.current = newToken;
    setToken(newToken);
    setUser(newUser);
  }, []);

  const logout = useCallback(() => {
    tokenRef.current = null;
    setToken(null);
    setUser(null);
    navigate('/login');
  }, [navigate]);

  const invokeStaticAdapter = useCallback(
    async <T = unknown>(
      relUrl: string,
      method: 'GET' | 'POST' | 'PUT' | 'DELETE',
      body: unknown
    ): Promise<T> => {
      try {
        return await handleStaticApiRequest<T>(relUrl, method, body, tokenRef.current);
      } catch (err) {
        if (err instanceof StaticApiError && err.status === 401 && tokenRef.current) {
          tokenRef.current = null;
          setToken(null);
          setUser(null);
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
        method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
        body?: unknown;
        queueWhenOffline?: boolean;
        signal?: AbortSignal;
      } = {}
    ): Promise<T> => {
      const method = options.method ?? 'GET';
      const apiBase = ((import.meta.env.VITE_API_BASE_URL as string | undefined) || '').replace(/\/$/, '');
      const relUrl = path.startsWith('/api/') ? path : `/api/v1${path.startsWith('/') ? path : `/${path}`}`;
      const url = `${apiBase}${relUrl}`;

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
        !apiBase && (isHtmlFallback || res.status === 405 || (res.status === 404 && !contentType.includes('application/json')));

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
          tokenRef.current = null;
          setToken(null);
          setUser(null);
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

      return data as T;
    },
    [invokeStaticAdapter]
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
        navigate,
        toggleDarkMode,
        setSession,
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
