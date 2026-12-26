import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { User } from '@supabase/supabase-js';
import { supabase } from '../services/supabase';
import { AuthService } from '../services/auth.service';
import { ApiError, apiClient } from '../lib/apiClient';
import { useBootstrap } from './BootstrapContext';
import { ProfileModel, Role } from '../types';
import { JoinInstitutionResponse, MeResponse } from '../types/institution';
import { fastCache } from '../utils/cache';
import { formatUserError } from '../utils/errorSanitizer';
import { preserveActiveFormDrafts } from '../utils/sessionDraft';

export type AuthStatus = 'loading' | 'needsInstitution' | 'newUser' | 'ready' | 'guest' | 'error';

interface AuthContextType {
  status: AuthStatus;
  user: User | null;
  profile: ProfileModel | null;
  me: MeResponse | null;
  isAdmin: boolean;
  isMentor: boolean;
  isLead: boolean;
  isStudent: boolean;
  role: Role | null;
  authError?: string | null;
  signInWithPassword: (
    email: string,
    pass: string,
    turnstileToken?: string | null
  ) => Promise<ProfileModel | null>;
  joinInstitution: (params: {
    institutionId?: string;
    slug?: string;
    inviteCode?: string;
    studentIdValue?: string;
    fullName?: string;
    department?: string;
    section?: string;
    semester?: number;
  }) => Promise<JoinInstitutionResponse>;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  logoutAllDevices: () => Promise<void>;
  exportPersonalData: () => Promise<Record<string, unknown>>;
  deleteAccount: () => Promise<void>;
  retryAuth: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { applyFromMe, loadBootstrap, setActiveInstitutionId, clearInstitution } = useBootstrap();

  const [status, setStatus] = useState<AuthStatus>('loading');
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileModel | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [authError, setAuthError] = useState<string | null>(null);

  const resolveSeqRef = useRef(0);
  const signingOutRevokedRef = useRef(false);

  const clearAuthError = useCallback(() => setAuthError(null), []);

  const handleSessionRevoked = useCallback(async () => {
    if (signingOutRevokedRef.current) return;
    signingOutRevokedRef.current = true;
    try {
      const savedDrafts = preserveActiveFormDrafts();
      clearInstitution();
      await AuthService.signOut();
      setUser(null);
      setProfile(null);
      setMe(null);
      setStatus('guest');
      setAuthError(
        savedDrafts
          ? 'Your session expired or was revoked. Unsaved form fields were saved in this tab until you sign in again.'
          : 'Your session expired or was signed out on another device. Please sign in again.'
      );
    } finally {
      signingOutRevokedRef.current = false;
    }
  }, [clearInstitution]);

  useEffect(() => {
    apiClient.setOnSessionRevoked(handleSessionRevoked);
    return () => {
      apiClient.setOnSessionRevoked(() => {});
    };
  }, [handleSessionRevoked]);

  const tryAutoJoinDomain = useCallback(
    async (currentUser: User): Promise<boolean> => {
      const email = (currentUser.email || '').trim().toLowerCase();
      const atIdx = email.lastIndexOf('@');
      if (atIdx <= 0 || atIdx === email.length - 1) return false;
      const domain = email.slice(atIdx + 1);

      const matchedBootstrap = await loadBootstrap({ emailDomain: domain });
      if (!matchedBootstrap?.id || matchedBootstrap.onboardingMode === 'invite_code') {
        return false;
      }

      try {
        const joined = await AuthService.joinInstitution({
          institutionId: matchedBootstrap.id,
        });
        if (joined.institutionId) {
          setActiveInstitutionId(joined.institutionId);
        }
        return true;
      } catch {
        // Requires explicit student ID, invite code, or manual verification on /onboarding/institution
        return false;
      }
    },
    [loadBootstrap, setActiveInstitutionId]
  );

  const resolveUser = useCallback(
    async (currentUser: User | null): Promise<{ profile: ProfileModel | null; status: AuthStatus }> => {
      const seq = ++resolveSeqRef.current;
      setAuthError(null);

      if (!currentUser) {
        setUser(null);
        setProfile(null);
        setMe(null);
        setStatus('guest');
        return { profile: null, status: 'guest' };
      }

      setUser(currentUser);
      setStatus((prev) => (prev === 'ready' ? 'ready' : 'loading'));

      const resolveFromMe = async (meData: MeResponse) => {
        if (seq !== resolveSeqRef.current) {
          return { profile: null, status: 'loading' as AuthStatus };
        }
        setMe(meData);
        await applyFromMe(meData);
        if (seq !== resolveSeqRef.current) {
          return { profile: null, status: 'loading' as AuthStatus };
        }
        const prof = AuthService.profileFromMe(meData);
        setProfile(prof);
        const nextStatus: AuthStatus = prof ? 'ready' : 'newUser';
        setStatus(nextStatus);
        return { profile: prof, status: nextStatus };
      };

      try {
        const meData = await AuthService.fetchMe();
        return await resolveFromMe(meData);
      } catch (err) {
        if (seq !== resolveSeqRef.current) {
          return { profile: null, status: 'loading' };
        }

        if (err instanceof ApiError && err.isNoMembership) {
          const joined = await tryAutoJoinDomain(currentUser);
          if (joined) {
            try {
              const retriedMe = await AuthService.fetchMe();
              return await resolveFromMe(retriedMe);
            } catch (retryErr) {
              if (retryErr instanceof ApiError && !retryErr.isNoMembership) {
                setAuthError(retryErr.userMessage);
                setStatus('error');
                return { profile: null, status: 'error' };
              }
            }
          }
          setMe(null);
          setProfile(null);
          setStatus('needsInstitution');
          return { profile: null, status: 'needsInstitution' };
        }

        if (err instanceof ApiError && err.isInstitutionSuspended) {
          clearInstitution();
          await AuthService.signOut();
          setUser(null);
          setProfile(null);
          setMe(null);
          setAuthError(err.userMessage);
          setStatus('guest');
          return { profile: null, status: 'guest' };
        }

        if (err instanceof ApiError && err.isUnauthorized) {
          await handleSessionRevoked();
          return { profile: null, status: 'guest' };
        }

        if (err instanceof ApiError && err.isOffline) {
          const cachedProfile = AuthService.getOfflineCachedProfile(currentUser.id);
          if (cachedProfile) {
            setProfile(cachedProfile);
            setStatus('ready');
            return { profile: cachedProfile, status: 'ready' };
          }
        }

        setAuthError(formatUserError(err, 'Unable to verify your institution membership.'));
        setStatus('error');
        return { profile: null, status: 'error' };
      }
    },
    [applyFromMe, clearInstitution, handleSessionRevoked, tryAutoJoinDomain]
  );

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data: { session } }) => {
      if (mounted) void resolveUser(session?.user ?? null);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT') {
        AuthService.clearPasswordChangeVerification();
        void resolveUser(null);
        return;
      }
      if (
        event === 'INITIAL_SESSION' ||
        event === 'SIGNED_IN' ||
        event === 'USER_UPDATED' ||
        event === 'TOKEN_REFRESHED'
      ) {
        if (session?.user) {
          void resolveUser(session.user);
        }
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [resolveUser]);

  const signInWithPassword = useCallback(
    async (
      email: string,
      pass: string,
      turnstileToken?: string | null
    ): Promise<ProfileModel | null> => {
      const res = await AuthService.signInWithPassword(email, pass, turnstileToken);
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user) {
        const resolved = await resolveUser(session.user);
        return resolved.profile;
      }
      if (res.me) {
        setMe(res.me);
        await applyFromMe(res.me);
      }
      setProfile(res.profile);
      setStatus(res.profile ? 'ready' : 'newUser');
      return res.profile;
    },
    [applyFromMe, resolveUser]
  );

  const joinInstitution = useCallback(
    async (params: {
      institutionId?: string;
      slug?: string;
      inviteCode?: string;
      studentIdValue?: string;
      fullName?: string;
      department?: string;
      section?: string;
      semester?: number;
    }): Promise<JoinInstitutionResponse> => {
      const res = await AuthService.joinInstitution(params);
      if (res.institutionId) {
        setActiveInstitutionId(res.institutionId);
      }
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user) {
        await resolveUser(session.user);
      }
      return res;
    },
    [resolveUser, setActiveInstitutionId]
  );

  const refreshProfile = useCallback(async () => {
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) return;
    fastCache.invalidate(`profile_${session.user.id}`);
    await resolveUser(session.user);
  }, [resolveUser]);

  const retryAuth = useCallback(async () => {
    setStatus('loading');
    setAuthError(null);
    const {
      data: { session },
    } = await supabase.auth.getSession();
    await resolveUser(session?.user ?? null);
  }, [resolveUser]);

  const signOut = useCallback(async () => {
    clearInstitution();
    await AuthService.signOut();
    setUser(null);
    setProfile(null);
    setMe(null);
    setAuthError(null);
    setStatus('guest');
  }, [clearInstitution]);

  const logoutAllDevices = useCallback(async () => {
    clearInstitution();
    await AuthService.logoutAllDevices();
    setUser(null);
    setProfile(null);
    setMe(null);
    setAuthError(null);
    setStatus('guest');
  }, [clearInstitution]);

  const exportPersonalData = useCallback(() => AuthService.exportPersonalData(), []);

  const deleteAccount = useCallback(async () => {
    clearInstitution();
    await AuthService.deleteAccount();
    setUser(null);
    setProfile(null);
    setMe(null);
    setAuthError(null);
    setStatus('guest');
  }, [clearInstitution]);

  const value = useMemo<AuthContextType>(
    () => ({
      status,
      user,
      profile,
      me,
      isAdmin: profile?.role === 'ADMIN',
      isMentor: profile?.role === 'MENTOR',
      isLead: profile?.role === 'TEAM_LEAD',
      isStudent: profile?.role === 'STUDENT' || profile?.role === 'TEAM_LEAD',
      role: profile?.role ?? null,
      authError,
      signInWithPassword,
      joinInstitution,
      refreshProfile,
      signOut,
      logoutAllDevices,
      exportPersonalData,
      deleteAccount,
      retryAuth,
      clearAuthError,
    }),
    [
      status,
      user,
      profile,
      me,
      authError,
      signInWithPassword,
      joinInstitution,
      refreshProfile,
      signOut,
      logoutAllDevices,
      exportPersonalData,
      deleteAccount,
      retryAuth,
      clearAuthError,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = () => {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
};
