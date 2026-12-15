import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDoc } from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  fetchMySeasonStaffDoc,
  fetchUserDisplayName,
  getCachedLocalDisplayName,
  saveUserDisplayName,
} from '../services/staffService';
import { EffectiveRole, SeasonConfig, StaffRoleRecord, SUPER_ADMIN_EMAIL } from '../types/npl';

interface AuthContextValue {
  user: User | null;
  authReady: boolean;
  role: EffectiveRole;
  staffProfile: StaffRoleRecord | null;
  roleLoading: boolean;
  customDisplayName: string;
  needsDisplayName: boolean;
  displayNameLoading: boolean;
  effectiveDisplayName: string;
  saveDisplayName: (name: string) => Promise<void>;
  resolveSeasonRole: (season: SeasonConfig | null | undefined) => Promise<{
    role: EffectiveRole;
    profile: StaffRoleRecord | null;
  }>;
  signInWithGoogle: () => Promise<void>;
  logout: () => Promise<void>;
  refreshRole: () => Promise<void>;
  authError: string | null;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [role, setRole] = useState<EffectiveRole>('visitor');
  const [staffProfile, setStaffProfile] = useState<StaffRoleRecord | null>(null);
  const [roleLoading, setRoleLoading] = useState(false);
  const [customDisplayName, setCustomDisplayName] = useState('');
  const [needsDisplayName, setNeedsDisplayName] = useState(false);
  const [displayNameLoading, setDisplayNameLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const resolveUserRole = useCallback(async (firebaseUser: User | null) => {
    if (!firebaseUser || !firebaseUser.email || !firebaseUser.emailVerified) {
      setRole('visitor');
      setStaffProfile(null);
      setCustomDisplayName('');
      setNeedsDisplayName(false);
      setRoleLoading(false);
      setDisplayNameLoading(false);
      return;
    }

    const email = firebaseUser.email.toLowerCase();
    setRoleLoading(true);
    setDisplayNameLoading(true);

    const localName = getCachedLocalDisplayName(firebaseUser.uid);
    if (localName) {
      setCustomDisplayName(localName);
      setNeedsDisplayName(false);
    }

    try {
      const savedName = await fetchUserDisplayName(firebaseUser.uid);
      if (savedName) {
        setCustomDisplayName(savedName);
        setNeedsDisplayName(false);
      } else {
        setCustomDisplayName('');
        setNeedsDisplayName(true);
      }
    } catch {
      if (!localName) setNeedsDisplayName(true);
    } finally {
      setDisplayNameLoading(false);
    }

    if (email === SUPER_ADMIN_EMAIL) {
      setRole('super_admin');
      setStaffProfile({
        email,
        displayName: localName || firebaseUser.displayName || 'Super Admin',
        role: 'super_admin',
        assignedByEmail: SUPER_ADMIN_EMAIL,
      });
      setRoleLoading(false);
      return;
    }

    const path = `staffRoles/${email}`;
    try {
      const snap = await getDoc(doc(db, 'staffRoles', email));
      if (snap.exists()) {
        const data = snap.data() as StaffRoleRecord;
        setRole(data.role);
        setStaffProfile(data);
      } else {
        setRole('visitor');
        setStaffProfile(null);
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.GET, path);
    } finally {
      setRoleLoading(false);
    }
  }, []);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (firebaseUser) => {
      setUser(firebaseUser);
      setAuthReady(true);
      void resolveUserRole(firebaseUser);
    });
    return unsubscribe;
  }, [resolveUserRole]);

  const saveDisplayName = async (name: string) => {
    if (!user) throw new Error('লগইন করা নেই।');
    const saved = await saveUserDisplayName(user.uid, name);
    setCustomDisplayName(saved);
    setNeedsDisplayName(false);
    if (staffProfile) {
      setStaffProfile({ ...staffProfile, displayName: saved });
    }
  };

  const resolveSeasonRole = useCallback(
    async (
      season: SeasonConfig | null | undefined
    ): Promise<{ role: EffectiveRole; profile: StaffRoleRecord | null }> => {
      if (!user || !user.email || !user.emailVerified) {
        return { role: 'visitor', profile: null };
      }
      const email = user.email.toLowerCase();
      const chosenName = customDisplayName || staffProfile?.displayName || user.displayName || email;

      if (role === 'super_admin' || role === 'admin') {
        return { role, profile: staffProfile };
      }

      if (season && season.ownerUid && season.ownerUid === user.uid) {
        return {
          role: 'admin',
          profile: {
            email,
            displayName: chosenName,
            role: 'admin',
            seasonId: season.id,
            assignedByEmail: email,
          },
        };
      }

      if (season) {
        try {
          const seasonStaff = await fetchMySeasonStaffDoc(season.id, email);
          if (seasonStaff) {
            return { role: seasonStaff.role, profile: seasonStaff };
          }
        } catch {
          // ignore if not found
        }
      }

      return { role, profile: staffProfile };
    },
    [user, role, staffProfile, customDisplayName]
  );

  const signInWithGoogle = async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Google লগইন ব্যর্থ হয়েছে।';
      if (msg.includes('popup-closed-by-user')) {
        setAuthError('লগইন পপআপ বন্ধ করা হয়েছে। আবার চেষ্টা করুন।');
      } else {
        setAuthError('লগইন করতে সমস্যা হয়েছে। পপআপ ব্লকার চেক করে আবার চেষ্টা করুন।');
      }
    }
  };

  const logout = async () => {
    await signOut(auth);
    setRole('visitor');
    setStaffProfile(null);
    setCustomDisplayName('');
    setNeedsDisplayName(false);
  };

  const refreshRole = async () => {
    await resolveUserRole(user);
  };

  const effectiveDisplayName =
    customDisplayName || staffProfile?.displayName || user?.displayName || user?.email || '';

  return (
    <AuthContext.Provider
      value={{
        user,
        authReady,
        role,
        staffProfile,
        roleLoading,
        customDisplayName,
        needsDisplayName,
        displayNameLoading,
        effectiveDisplayName,
        saveDisplayName,
        resolveSeasonRole,
        signInWithGoogle,
        logout,
        refreshRole,
        authError,
        clearAuthError: () => setAuthError(null),
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
