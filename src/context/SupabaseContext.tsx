import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import {
  checkSupabaseHealth,
  getSupabaseProfile,
  getSupabaseProjectRef,
  getSupabaseSession,
  isSupabaseConfigured,
  onSupabaseAuthStateChange,
  signInWithSupabase,
  signOutFromSupabase,
  signUpWithSupabase,
  updateSupabaseProfile,
} from '../lib/supabase';

export type SupabaseConnectionStatus = 'checking' | 'connected' | 'error' | 'unconfigured';

interface SupabaseContextValue {
  isConfigured: boolean;
  projectRef: string;
  connectionStatus: SupabaseConnectionStatus;
  latencyMs: number | null;
  connectionError: string | null;
  supabaseUser: User | null;
  supabaseSession: Session | null;
  fullName: string;
  isAuthLoading: boolean;
  authError: string | null;
  authNotice: string | null;
  checkConnection: () => Promise<void>;
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (
    email: string,
    password: string,
    fullName?: string
  ) => Promise<{ success: boolean; requiresEmailConfirmation?: boolean; error?: string }>;
  updateProfile: (fullName: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
  clearAuthMessages: () => void;
}

const SupabaseContext = createContext<SupabaseContextValue | null>(null);

export function SupabaseProvider({ children }: { children: ReactNode }) {
  const [connectionStatus, setConnectionStatus] = useState<SupabaseConnectionStatus>(
    isSupabaseConfigured ? 'checking' : 'unconfigured'
  );
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [connectionError, setConnectionError] = useState<string | null>(null);

  const [supabaseUser, setSupabaseUser] = useState<User | null>(null);
  const [supabaseSession, setSupabaseSession] = useState<Session | null>(null);
  const [fullName, setFullName] = useState<string>('');
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const projectRef = useMemo(() => getSupabaseProjectRef(), []);

  const checkConnection = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setConnectionStatus('unconfigured');
      setLatencyMs(null);
      setConnectionError('Supabase is not configured in environment variables.');
      return;
    }

    setConnectionStatus('checking');
    setConnectionError(null);

    const health = await checkSupabaseHealth();
    setLatencyMs(health.latencyMs);

    if (health.connected) {
      setConnectionStatus('connected');
      setConnectionError(null);
    } else {
      setConnectionStatus('error');
      setConnectionError(health.error ?? 'Unable to connect to Supabase database.');
    }
  }, []);

  const refreshProfile = useCallback(async (user: User | null) => {
    if (!user) {
      setFullName('');
      return;
    }
    const metaName = (user.user_metadata?.full_name as string) || '';
    setFullName(metaName);

    try {
      const profile = await getSupabaseProfile(user.id);
      if (profile?.fullName) {
        setFullName(profile.fullName);
      }
    } catch {
      // Keep metaName
    }
  }, []);

  // Initialize auth state and subscribe to auth changes
  useEffect(() => {
    if (!isSupabaseConfigured) {
      setIsAuthLoading(false);
      return;
    }

    // Check initial session
    getSupabaseSession()
      .then((session) => {
        setSupabaseSession(session);
        setSupabaseUser(session?.user ?? null);
        refreshProfile(session?.user ?? null);
        setIsAuthLoading(false);
      })
      .catch((err) => {
        console.warn('Supabase initial session fetch error:', err);
        setIsAuthLoading(false);
      });

    // Listen to real-time auth changes
    const unsubscribe = onSupabaseAuthStateChange((_event, session) => {
      setSupabaseSession(session);
      setSupabaseUser(session?.user ?? null);
      refreshProfile(session?.user ?? null);
    });

    // Run connection test
    checkConnection();

    return () => {
      if (unsubscribe) unsubscribe();
    };
  }, [checkConnection, refreshProfile]);

  const clearAuthMessages = useCallback(() => {
    setAuthError(null);
    setAuthNotice(null);
  }, []);

  const login = useCallback(
    async (email: string, password: string) => {
      setIsAuthLoading(true);
      setAuthError(null);
      setAuthNotice(null);

      try {
        const res = await signInWithSupabase(email, password);
        if (res.error) {
          setAuthError(res.error);
          setIsAuthLoading(false);
          return { success: false, error: res.error };
        }

        setSupabaseUser(res.user);
        setSupabaseSession(res.session);
        refreshProfile(res.user);
        setAuthNotice(`Signed in as ${res.user?.email}`);
        setIsAuthLoading(false);
        checkConnection();
        return { success: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Login failed.';
        setAuthError(msg);
        setIsAuthLoading(false);
        return { success: false, error: msg };
      }
    },
    [checkConnection, refreshProfile]
  );

  const register = useCallback(
    async (email: string, password: string, nameToRegister?: string) => {
      setIsAuthLoading(true);
      setAuthError(null);
      setAuthNotice(null);

      try {
        const res = await signUpWithSupabase(email, password, nameToRegister);
        if (res.error) {
          setAuthError(res.error);
          setIsAuthLoading(false);
          return { success: false, error: res.error };
        }

        if (res.session) {
          setSupabaseUser(res.user);
          setSupabaseSession(res.session);
          if (nameToRegister) setFullName(nameToRegister.trim());
          setAuthNotice(`Account created and signed in as ${res.user?.email}`);
          setIsAuthLoading(false);
          checkConnection();
          return { success: true, requiresEmailConfirmation: false };
        } else {
          // If email confirmation is enabled on Supabase project
          setAuthNotice(
            `Account created for ${email}. If email confirmation is enabled in your Supabase project, please check your inbox.`
          );
          setIsAuthLoading(false);
          return { success: true, requiresEmailConfirmation: true };
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Registration failed.';
        setAuthError(msg);
        setIsAuthLoading(false);
        return { success: false, error: msg };
      }
    },
    [checkConnection]
  );

  const updateProfile = useCallback(
    async (newFullName: string) => {
      setIsAuthLoading(true);
      setAuthError(null);
      setAuthNotice(null);

      try {
        const res = await updateSupabaseProfile({ fullName: newFullName });
        if (res.error) {
          setAuthError(res.error);
          setIsAuthLoading(false);
          return { success: false, error: res.error };
        }

        setFullName(newFullName.trim());
        setAuthNotice('Profile full name updated successfully.');
        setIsAuthLoading(false);
        return { success: true };
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to update profile name.';
        setAuthError(msg);
        setIsAuthLoading(false);
        return { success: false, error: msg };
      }
    },
    []
  );

  const logout = useCallback(async () => {
    setIsAuthLoading(true);
    setAuthError(null);
    try {
      await signOutFromSupabase();
      setSupabaseUser(null);
      setSupabaseSession(null);
      setFullName('');
      setAuthNotice('Signed out from Supabase Cloud.');
      checkConnection();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign out error.');
    } finally {
      setIsAuthLoading(false);
    }
  }, [checkConnection]);

  const value = useMemo<SupabaseContextValue>(
    () => ({
      isConfigured: isSupabaseConfigured,
      projectRef,
      connectionStatus,
      latencyMs,
      connectionError,
      supabaseUser,
      supabaseSession,
      fullName,
      isAuthLoading,
      authError,
      authNotice,
      checkConnection,
      login,
      register,
      updateProfile,
      logout,
      clearAuthMessages,
    }),
    [
      projectRef,
      connectionStatus,
      latencyMs,
      connectionError,
      supabaseUser,
      supabaseSession,
      fullName,
      isAuthLoading,
      authError,
      authNotice,
      checkConnection,
      login,
      register,
      updateProfile,
      logout,
      clearAuthMessages,
    ]
  );

  return <SupabaseContext.Provider value={value}>{children}</SupabaseContext.Provider>;
}

export function useSupabase() {
  const ctx = useContext(SupabaseContext);
  if (!ctx) {
    throw new Error('useSupabase must be used within a SupabaseProvider');
  }
  return ctx;
}
