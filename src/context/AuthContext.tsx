import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { auth, googleProvider, testFirestoreConnection } from '../lib/firebase';
import { ensureUserWorkspace, updateOwnerNameInFirestore } from '../services/firestoreSync';
import type { UserProfile } from '../types/finance';

export type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated';

interface AuthContextValue {
  status: AuthStatus;
  user: UserProfile | null;
  firebaseEmail: string | null;
  firebasePhotoUrl: string | null;
  authPending: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  signInWithGoogle: () => Promise<UserProfile>;
  logout: () => Promise<void>;
  forceDropSession: (notice?: string) => void;
  updateTrackerOwnerName: (trackerOwnerName: string) => Promise<UserProfile>;
  setAuthenticatedUser: (user: UserProfile) => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

function mapFirebaseAuthError(err: unknown): string {
  const code = (err as { code?: string } | null)?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return 'Google sign-in was cancelled before completion.';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Please allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This domain is not yet authorized in Firebase Authentication. Add this domain under Authentication > Settings > Authorized domains in Firebase Console.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error during sign-in. Please check your internet connection and try again.';
  }
  return err instanceof Error && err.message
    ? err.message
    : 'Unable to sign in with Google. Please try again.';
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [firebaseEmail, setFirebaseEmail] = useState<string | null>(null);
  const [firebasePhotoUrl, setFirebasePhotoUrl] = useState<string | null>(null);
  const [authPending, setAuthPending] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  useEffect(() => {
    testFirestoreConnection().catch(() => {});

    let active = true;
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      if (!active) return;

      if (!firebaseUser) {
        setUser(null);
        setFirebaseEmail(null);
        setFirebasePhotoUrl(null);
        setStatus('unauthenticated');
        return;
      }

      try {
        setFirebaseEmail(firebaseUser.email ?? null);
        setFirebasePhotoUrl(firebaseUser.photoURL ?? null);
        const profile = await ensureUserWorkspace(firebaseUser);
        if (!active) return;
        setUser(profile);
        setSessionNotice(null);
        setStatus('authenticated');
      } catch (err) {
        if (!active) return;
        setSessionNotice(
          err instanceof Error && err.message
            ? err.message
            : 'Unable to initialize your cloud workspace. Please try signing in again.'
        );
        setUser(null);
        setStatus('unauthenticated');
      }
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);

  const signInWithGoogle = useCallback(async () => {
    setAuthPending(true);
    setSessionNotice(null);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      setFirebaseEmail(cred.user.email ?? null);
      setFirebasePhotoUrl(cred.user.photoURL ?? null);
      const profile = await ensureUserWorkspace(cred.user);
      setUser(profile);
      setStatus('authenticated');
      return profile;
    } catch (err) {
      const message = mapFirebaseAuthError(err);
      setSessionNotice(message);
      throw new Error(message);
    } finally {
      setAuthPending(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await signOut(auth);
    } catch {
      // Clear local state regardless of offline error
    }
    setUser(null);
    setFirebaseEmail(null);
    setFirebasePhotoUrl(null);
    setStatus('unauthenticated');
  }, []);

  const forceDropSession = useCallback((notice?: string) => {
    if (notice) setSessionNotice(notice);
    signOut(auth).catch(() => {});
    setUser(null);
    setFirebaseEmail(null);
    setFirebasePhotoUrl(null);
    setStatus('unauthenticated');
  }, []);

  const updateTrackerOwnerName = useCallback(async (trackerOwnerName: string) => {
    const currentUid = auth.currentUser?.uid;
    if (!currentUid) {
      throw new Error('You must be signed in to update your display name.');
    }
    const updated = await updateOwnerNameInFirestore(currentUid, trackerOwnerName);
    setUser(updated);
    return updated;
  }, []);

  const setAuthenticatedUser = useCallback((nextUser: UserProfile) => {
    setUser(nextUser);
  }, []);

  const value = useMemo<AuthContextValue>(
    () => ({
      status,
      user,
      firebaseEmail,
      firebasePhotoUrl,
      authPending,
      sessionNotice,
      clearSessionNotice,
      signInWithGoogle,
      logout,
      forceDropSession,
      updateTrackerOwnerName,
      setAuthenticatedUser,
    }),
    [
      status,
      user,
      firebaseEmail,
      firebasePhotoUrl,
      authPending,
      sessionNotice,
      clearSessionNotice,
      signInWithGoogle,
      logout,
      forceDropSession,
      updateTrackerOwnerName,
      setAuthenticatedUser,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
