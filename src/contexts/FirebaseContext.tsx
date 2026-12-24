import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
  persistenceReady,
  testConnection,
} from '../firebase';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  signingIn: boolean;
  authError: string;
  signInWithGoogle: () => Promise<User | null>;
  signInWithEmail: (email: string, password: string) => Promise<User | null>;
  signUpWithEmail: (email: string, password: string, displayName?: string) => Promise<User | null>;
  signInAsGuest: () => Promise<User | null>;
  signOutUser: () => Promise<void>;
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);
const inFlightProfileSync = new Map<string, Promise<void>>();

async function upsertUserProfile(user: User): Promise<void> {
  const uid = user.uid;
  const existingPromise = inFlightProfileSync.get(uid);
  if (existingPromise) return existingPromise;

  const task = (async () => {
    const profilePath = `users/${uid}`;
    const privatePath = `users/${uid}/private/info`;

    const displayName = (
      user.displayName ||
      user.email?.split('@')[0] ||
      (user.isAnonymous ? 'Guest Auctioneer' : 'Auctioneer')
    )
      .trim()
      .slice(0, 80);
    const photoURL = (user.photoURL || '').slice(0, 512);
    const email = (user.email || '').trim().slice(0, 160);

    try {
      const profileRef = doc(db, 'users', uid);
      const snap = await getDoc(profileRef);
      if (!snap.exists()) {
        await setDoc(profileRef, {
          uid,
          displayName,
          ...(photoURL ? { photoURL } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        const cur = snap.data();
        if (cur?.displayName !== displayName || (photoURL && cur?.photoURL !== photoURL)) {
          await updateDoc(profileRef, {
            displayName,
            ...(photoURL ? { photoURL } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, profilePath);
    }

    if (email && email.length >= 3) {
      try {
        const privateRef = doc(db, 'users', uid, 'private', 'info');
        const privSnap = await getDoc(privateRef);
        if (!privSnap.exists()) {
          await setDoc(privateRef, {
            uid,
            email,
            updatedAt: serverTimestamp(),
          });
        } else if (privSnap.data()?.email !== email) {
          await updateDoc(privateRef, {
            email,
            updatedAt: serverTimestamp(),
          });
        }
      } catch (error) {
        handleFirestoreError(error, OperationType.WRITE, privatePath);
      }
    }
  })().finally(() => {
    inFlightProfileSync.delete(uid);
  });

  inFlightProfileSync.set(uid, task);
  return task;
}

function mapAuthError(error: unknown, providerLabel: string): string {
  const code = (error as { code?: string })?.code || '';
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return '';
  }
  if (code === 'auth/popup-blocked') {
    return 'Popup was blocked by your browser. Allow popups for this site and try again.';
  }
  if (code === 'auth/unauthorized-domain') {
    return `This domain (${window.location.hostname}) is not authorized in Firebase Authentication. Add it under Authentication → Settings → Authorized domains.`;
  }
  if (code === 'auth/operation-not-allowed') {
    return `${providerLabel} sign-in is not enabled yet in Firebase Console → Authentication → Sign-in method.`;
  }
  if (code === 'auth/admin-restricted-operation') {
    return `${providerLabel} sign-in is currently disabled in Firebase Console. Enable it under Authentication → Sign-in method.`;
  }
  if (code === 'auth/invalid-email') {
    return 'Please enter a valid email address.';
  }
  if (code === 'auth/missing-password') {
    return 'Please enter your password.';
  }
  if (code === 'auth/weak-password') {
    return 'Password should be at least 6 characters long.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'An account with this email already exists. Try signing in instead.';
  }
  if (code === 'auth/invalid-credential' || code === 'auth/wrong-password' || code === 'auth/user-not-found') {
    return 'Incorrect email or password. Please check and try again.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error during sign-in. Check your connection and try again.';
  }
  return `Could not sign in with ${providerLabel}. Please try again.`;
}

export function FirebaseProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [signingIn, setSigningIn] = useState<boolean>(false);
  const [authError, setAuthError] = useState<string>('');

  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;
    void testConnection();
    void persistenceReady.finally(() => {
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, (nextUser) => {
        if (!active) return;
        setUser(nextUser);
        setAuthReady(true);
        if (nextUser) {
          void upsertUserProfile(nextUser).catch((err) => {
            console.error('Failed to sync user profile:', err);
          });
        }
      });
    });
    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
  }, []);

  const signInWithGoogle = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError('');
    try {
      const result = await signInWithPopup(auth, googleProvider);
      await upsertUserProfile(result.user).catch(() => {});
      return result.user;
    } catch (error) {
      const msg = mapAuthError(error, 'Google');
      if (msg) setAuthError(msg);
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signInWithEmail = useCallback(async (email: string, password: string): Promise<User | null> => {
    setSigningIn(true);
    setAuthError('');
    try {
      const result = await signInWithEmailAndPassword(auth, email.trim(), password);
      await upsertUserProfile(result.user).catch(() => {});
      return result.user;
    } catch (error) {
      const msg = mapAuthError(error, 'Email');
      if (msg) setAuthError(msg);
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signUpWithEmail = useCallback(
    async (email: string, password: string, displayName?: string): Promise<User | null> => {
      setSigningIn(true);
      setAuthError('');
      try {
        const result = await createUserWithEmailAndPassword(auth, email.trim(), password);
        const cleanName = (displayName || '').trim().slice(0, 80);
        if (cleanName) {
          await updateProfile(result.user, { displayName: cleanName }).catch(() => {});
        }
        await upsertUserProfile(result.user).catch(() => {});
        return result.user;
      } catch (error) {
        const msg = mapAuthError(error, 'Email');
        if (msg) setAuthError(msg);
        return null;
      } finally {
        setSigningIn(false);
      }
    },
    [],
  );

  const signInAsGuest = useCallback(async (): Promise<User | null> => {
    setSigningIn(true);
    setAuthError('');
    try {
      const result = await signInAnonymously(auth);
      await upsertUserProfile(result.user).catch(() => {});
      return result.user;
    } catch (error) {
      const msg = mapAuthError(error, 'Anonymous');
      if (msg) setAuthError(msg);
      return null;
    } finally {
      setSigningIn(false);
    }
  }, []);

  const signOutUser = useCallback(async (): Promise<void> => {
    setAuthError('');
    await signOut(auth);
  }, []);

  const getIdToken = useCallback(async (forceRefresh = false): Promise<string | null> => {
    const current = auth.currentUser;
    if (!current) return null;
    try {
      return await current.getIdToken(forceRefresh);
    } catch {
      return null;
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        signingIn,
        authError,
        signInWithGoogle,
        signInWithEmail,
        signUpWithEmail,
        signInAsGuest,
        signOutUser,
        getIdToken,
        clearAuthError: () => setAuthError(''),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside FirebaseProvider');
  }
  return ctx;
}
