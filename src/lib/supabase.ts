import {
  createClient,
  type AuthChangeEvent,
  type Session,
  type SupabaseClient,
  type User,
} from '@supabase/supabase-js';

function getEnvVar(key: string): string | undefined {
  if (typeof import.meta !== 'undefined' && import.meta && import.meta.env && typeof import.meta.env[key] === 'string') {
    return import.meta.env[key];
  }
  if (typeof process !== 'undefined' && process.env && typeof process.env[key] === 'string') {
    return process.env[key];
  }
  return undefined;
}

const supabaseUrl = getEnvVar('VITE_SUPABASE_URL')?.trim();
const supabaseAnonKey = getEnvVar('VITE_SUPABASE_ANON_KEY')?.trim();

function isPlaceholderConfig(url?: string, key?: string): boolean {
  if (!url || !key) return true;
  const lowerUrl = url.toLowerCase();
  const lowerKey = key.toLowerCase();
  if (
    lowerUrl.includes('your-project-ref') ||
    lowerUrl.includes('example.supabase.co') ||
    lowerUrl.includes('placeholder') ||
    lowerKey.includes('your-anon-public-key') ||
    lowerKey.includes('placeholder')
  ) {
    return true;
  }
  try {
    const parsed = new URL(url);
    return parsed.protocol !== 'https:' && parsed.protocol !== 'http:';
  } catch {
    return true;
  }
}

export const isSupabaseConfigured = !isPlaceholderConfig(supabaseUrl, supabaseAnonKey);

export function getSupabaseProjectRef(): string {
  if (!isSupabaseConfigured || !supabaseUrl) return '';
  try {
    const parsed = new URL(supabaseUrl);
    return parsed.hostname.split('.')[0] || '';
  } catch {
    return '';
  }
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured || !supabaseUrl || !supabaseAnonKey) {
    return null;
  }
  if (!cachedClient) {
    try {
      cachedClient = createClient(supabaseUrl, supabaseAnonKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: true,
          detectSessionInUrl: true,
        },
        realtime: {
          params: {
            eventsPerSecond: 10,
          },
        },
      });
    } catch {
      return null;
    }
  }
  return cachedClient;
}

export interface SupabaseHealthResult {
  connected: boolean;
  latencyMs: number;
  projectRef: string;
  error?: string;
  authenticatedUserId?: string;
}

/**
 * Performs a live ping against the Supabase database to verify connectivity and latency.
 * Safe to execute at any time; respects RLS policies.
 */
export async function checkSupabaseHealth(): Promise<SupabaseHealthResult> {
  const client = getSupabaseClient();
  const projectRef = getSupabaseProjectRef();

  if (!client) {
    return {
      connected: false,
      latencyMs: 0,
      projectRef,
      error: 'Supabase credentials are not configured in environment variables.',
    };
  }

  const start = performance.now();
  try {
    // Ping public.financial_accounts with limit 1
    const { data: sessionData } = await client.auth.getSession();
    const { error } = await client.from('financial_accounts').select('id').limit(1);

    const latencyMs = Math.round(performance.now() - start);

    if (error) {
      return {
        connected: false,
        latencyMs,
        projectRef,
        error: error.message,
        authenticatedUserId: sessionData?.session?.user?.id,
      };
    }

    return {
      connected: true,
      latencyMs,
      projectRef,
      authenticatedUserId: sessionData?.session?.user?.id,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    return {
      connected: false,
      latencyMs,
      projectRef,
      error: err instanceof Error ? err.message : 'Network error communicating with Supabase.',
    };
  }
}

/**
 * Supabase Auth Methods
 */
export async function signUpWithSupabase(
  email: string,
  password: string,
  fullName?: string
): Promise<{
  user: User | null;
  session: Session | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const trimmedName = fullName?.trim() || '';

  const { data, error } = await client.auth.signUp({
    email: email.trim().toLowerCase(),
    password,
    options: {
      data: trimmedName ? { full_name: trimmedName } : undefined,
    },
  });

  if (error) {
    return { user: null, session: null, error: error.message };
  }

  // If user is created and session is active, attempt to populate user_profiles table if present
  if (data.user && trimmedName && data.session) {
    try {
      await client.from('user_profiles').upsert({
        id: data.user.id,
        full_name: trimmedName,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Graceful fallback to user_metadata
    }
  }

  return { user: data.user, session: data.session };
}

export async function updateSupabaseProfile({ fullName }: { fullName: string }): Promise<{
  user: User | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const trimmed = fullName.trim();
  const { data, error } = await client.auth.updateUser({
    data: { full_name: trimmed },
  });

  if (error) {
    return { user: null, error: error.message };
  }

  if (data.user) {
    try {
      await client.from('user_profiles').upsert({
        id: data.user.id,
        full_name: trimmed,
        updated_at: new Date().toISOString(),
      });
    } catch {
      // Gracefully continue with auth user_metadata
    }
  }

  return { user: data.user };
}

export async function getSupabaseProfile(userId: string): Promise<{ fullName: string } | null> {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('user_profiles')
      .select('full_name')
      .eq('id', userId)
      .maybeSingle();

    if (!error && data?.full_name) {
      return { fullName: data.full_name };
    }
  } catch {
    // fallback to user_metadata
  }

  const { data: userData } = await client.auth.getUser();
  if (userData.user?.user_metadata?.full_name) {
    return { fullName: userData.user.user_metadata.full_name };
  }

  return null;
}

export async function signInWithSupabase(email: string, password: string): Promise<{
  user: User | null;
  session: Session | null;
  error?: string;
}> {
  const client = getSupabaseClient();
  if (!client) throw new Error('Supabase is not configured.');

  const { data, error } = await client.auth.signInWithPassword({
    email: email.trim().toLowerCase(),
    password,
  });

  if (error) {
    return { user: null, session: null, error: error.message };
  }

  return { user: data.user, session: data.session };
}

export async function signOutFromSupabase(): Promise<{ error?: string }> {
  const client = getSupabaseClient();
  if (!client) return {};

  const { error } = await client.auth.signOut();
  if (error) {
    return { error: error.message };
  }
  return {};
}

export async function getSupabaseSession(): Promise<Session | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  try {
    const { data } = await client.auth.getSession();
    return data.session ?? null;
  } catch {
    return null;
  }
}

export function onSupabaseAuthStateChange(
  callback: (event: AuthChangeEvent, session: Session | null) => void
): (() => void) | null {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data } = client.auth.onAuthStateChange(callback);
    return () => {
      data.subscription.unsubscribe();
    };
  } catch {
    return null;
  }
}
