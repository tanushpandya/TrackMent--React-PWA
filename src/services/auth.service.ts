import { supabase } from './supabase';
import { apiClient, ApiError } from '../lib/apiClient';
import { ProfileModel, Role } from '../types';
import {
  JoinInstitutionResponse,
  mapJoinInstitutionResponse,
  mapMeResponse,
  MeResponse,
} from '../types/institution';
import { fastCache } from '../utils/cache';
import { isRecentGoogleStepUpClaim, validateStrongPassword } from '../utils/auth-security';
import { detectDetailedEmailRole, parseStudentEmail, DetailedEmailRole } from '../utils/emailRole';

const PASSWORD_STEPUP_KEY = 'trackment_pw_stepup';

// Wire Supabase Auth strictly as the token & refresh provider for ApiClient.
apiClient.setAccessTokenProvider(async () => {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  return session?.access_token ?? null;
});

apiClient.setSessionRefreshHandler(async () => {
  const { data, error } = await supabase.auth.refreshSession();
  if (error || !data.session?.access_token) {
    return null;
  }
  return data.session.access_token;
});

function normalizeRole(rawRole: unknown): Role {
  const upper = String(rawRole ?? 'STUDENT').trim().toUpperCase();
  if (upper === 'INSTITUTION_ADMIN' || upper === 'SUPER_ADMIN' || upper === 'ADMIN') {
    return 'ADMIN';
  }
  if (upper === 'TEAM_LEAD') return 'TEAM_LEAD';
  if (upper === 'MENTOR') return 'MENTOR';
  return 'STUDENT';
}

export function mapProfileRowToModel(
  raw: Record<string, unknown>,
  fallbackRole?: Role
): ProfileModel {
  return {
    id: String(raw.id ?? raw.user_id ?? ''),
    email: String(raw.email ?? ''),
    fullName: String(raw.full_name ?? raw.fullName ?? ''),
    role: fallbackRole || normalizeRole(raw.role),
    usn: raw.usn ? String(raw.usn) : undefined,
    branch: raw.branch ? String(raw.branch) : undefined,
    section: raw.section ? String(raw.section) : undefined,
    semester: raw.semester != null ? Number(raw.semester) : undefined,
    department: raw.department ? String(raw.department) : undefined,
    facultyCode: raw.faculty_code ? String(raw.faculty_code) : undefined,
    isUsnLocked: Boolean(raw.is_usn_locked ?? (raw.usn && String(raw.usn).trim().length > 0)),
    skills: Array.isArray(raw.skills) ? raw.skills.map(String) : [],
    interests: Array.isArray(raw.interests) ? raw.interests.map(String) : [],
    privacyAccepted: Boolean(raw.privacy_accepted_at || raw.privacy_accepted),
    ageOrGuardianVerified: raw.age_or_guardian_verified !== false,
    emailBroadcastsEnabled: raw.email_broadcasts_enabled !== false,
    directoryDiscoverable: raw.directory_discoverable !== false,
    createdAt: raw.created_at ? String(raw.created_at) : undefined,
    updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
  };
}

let preSignOutHook: (() => Promise<void>) | null = null;

export class AuthService {
  static setPreSignOutHook(hook: () => Promise<void>): void {
    preSignOutHook = hook;
  }

  static isAllowedEmail(email?: string | null, allowedDomains?: string[]): boolean {
    if (!email) return false;
    const trimmed = email.trim().toLowerCase();
    const atIdx = trimmed.lastIndexOf('@');
    if (atIdx <= 0 || atIdx === trimmed.length - 1) return false;
    const domain = trimmed.slice(atIdx + 1);
    if (!allowedDomains || allowedDomains.length === 0) {
      return true;
    }
    return allowedDomains.some((allowed) => domain === allowed.trim().toLowerCase());
  }

  static detectDetailedEmailRole(email?: string | null): DetailedEmailRole {
    return detectDetailedEmailRole(email);
  }

  static parseStudentEmail(email?: string | null) {
    return parseStudentEmail(email);
  }

  static detectEmailRole(email?: string | null): 'STUDENT' | 'MENTOR' {
    const detailed = detectDetailedEmailRole(email);
    return detailed === 'MENTOR' ? 'MENTOR' : 'STUDENT';
  }

  static profileFromMe(me: MeResponse): ProfileModel | null {
    const membershipRole = normalizeRole(me.role);
    if (!me.profile) {
      if (membershipRole === 'ADMIN') {
        return {
          id: me.userId,
          email: me.email || '',
          fullName: me.email ? me.email.split('@')[0] : 'Institution Administrator',
          role: 'ADMIN',
          skills: [],
          interests: [],
          privacyAccepted: true,
          ageOrGuardianVerified: true,
          emailBroadcastsEnabled: true,
          directoryDiscoverable: false,
        };
      }
      return null;
    }

    const mapped = mapProfileRowToModel(
      me.profile,
      membershipRole === 'ADMIN' ? 'ADMIN' : undefined
    );
    if (typeof window !== 'undefined' && me.userId) {
      try {
        sessionStorage.setItem(`trackment_offline_profile_${me.userId}`, JSON.stringify(mapped));
      } catch {
        // Ignore storage errors
      }
    }
    return mapped;
  }

  static getOfflineCachedProfile(userId: string): ProfileModel | null {
    if (typeof sessionStorage === 'undefined') return null;
    try {
      const raw = sessionStorage.getItem(`trackment_offline_profile_${userId}`);
      return raw ? (JSON.parse(raw) as ProfileModel) : null;
    } catch {
      return null;
    }
  }

  static async fetchMe(institutionIdOverride?: string): Promise<MeResponse> {
    const raw = await apiClient.getJson<Record<string, unknown>>(
      '/api/v1/me',
      institutionIdOverride
        ? { headers: { 'X-Institution-Id': institutionIdOverride } }
        : undefined
    );
    return mapMeResponse(raw);
  }

  static async joinInstitution(params: {
    institutionId?: string;
    slug?: string;
    inviteCode?: string;
    studentIdValue?: string;
    fullName?: string;
    department?: string;
    section?: string;
    semester?: number;
  }): Promise<JoinInstitutionResponse> {
    const payload: Record<string, unknown> = {};
    if (params.institutionId) payload.institution_id = params.institutionId;
    if (params.slug) payload.slug = params.slug.trim().toLowerCase();
    if (params.inviteCode) payload.invite_code = params.inviteCode.trim();
    if (params.studentIdValue) payload.student_id_value = params.studentIdValue.trim().toUpperCase();
    if (params.fullName) payload.full_name = params.fullName.trim();
    if (params.department) payload.department = params.department.trim();
    if (params.section) payload.section = params.section.trim();
    if (params.semester != null) payload.semester = params.semester;

    const raw = await apiClient.postJson<Record<string, unknown>>(
      '/api/v1/institutions/join',
      payload,
      params.institutionId
        ? { headers: { 'X-Institution-Id': params.institutionId } }
        : { skipTenantHeader: true }
    );
    return mapJoinInstitutionResponse(raw);
  }

  static async signInWithGoogle(hostedDomainHint?: string): Promise<void> {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const redirectUrl = import.meta.env.VITE_APP_URL || origin;

    const queryParams: Record<string, string> = {
      prompt: 'select_account',
    };
    if (hostedDomainHint && hostedDomainHint.trim()) {
      queryParams.hd = hostedDomainHint.trim().toLowerCase();
    }

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${redirectUrl}/login-callback`,
        queryParams,
      },
    });
    if (error) throw error;
  }

  static async signInWithPassword(
    email: string,
    password: string,
    turnstileToken?: string | null
  ): Promise<{ user: { id: string; email?: string } | null; profile: ProfileModel | null; me?: MeResponse }> {
    const cleanEmail = email.trim().toLowerCase();
    const res = await apiClient.postJson<{
      access_token: string;
      refresh_token: string;
      user_id: string;
    }>(
      '/api/v1/auth/login',
      {
        email: cleanEmail,
        password,
        ...(turnstileToken ? { turnstile_token: turnstileToken } : {}),
      },
      { skipAuth: true, skipTenantHeader: true }
    );

    const { data, error } = await supabase.auth.setSession({
      access_token: res.access_token,
      refresh_token: res.refresh_token,
    });
    if (error) throw error;

    fastCache.invalidate('profile_');
    try {
      const me = await this.fetchMe();
      const profile = this.profileFromMe(me);
      return { user: data.user ?? { id: res.user_id, email: cleanEmail }, profile, me };
    } catch (err) {
      if (err instanceof ApiError && err.isNoMembership) {
        return { user: data.user ?? { id: res.user_id, email: cleanEmail }, profile: null };
      }
      throw err;
    }
  }

  static async signOut(): Promise<void> {
    if (preSignOutHook) {
      try {
        await preSignOutHook();
      } catch {
        // Ignore push token deregistration errors on sign-out
      }
    }

    fastCache.invalidate();
    if (typeof window !== 'undefined') {
      const themePref = localStorage.getItem('trackment_theme');
      const expiredNotice = sessionStorage.getItem('trackment_session_expired_notice');
      const draftEntries: Array<[string, string]> = [];
      if (expiredNotice) {
        for (let i = 0; i < sessionStorage.length; i++) {
          const k = sessionStorage.key(i);
          if (k && (k.startsWith('trackment_form_draft_') || k === 'trackment_session_expired_notice')) {
            const v = sessionStorage.getItem(k);
            if (v !== null) draftEntries.push([k, v]);
          }
        }
      }

      sessionStorage.clear();
      for (const [k, v] of draftEntries) {
        sessionStorage.setItem(k, v);
      }

      for (let i = localStorage.length - 1; i >= 0; i--) {
        const key = localStorage.key(i);
        if (key && key !== 'trackment_theme' && (key.startsWith('trackment_') || key.startsWith('sb-'))) {
          localStorage.removeItem(key);
        }
      }
      if (themePref) {
        localStorage.setItem('trackment_theme', themePref);
      }
    }

    await supabase.auth.signOut();
  }

  static async logoutAllDevices(): Promise<void> {
    await apiClient.postJson('/api/v1/me/logout-all');
    await this.signOut();
  }

  static async loadProfile(
    userId: string,
    _authUser?: {
      email?: string | null;
      app_metadata?: Record<string, unknown>;
      user_metadata?: Record<string, unknown>;
    } | null
  ): Promise<ProfileModel | null> {
    return fastCache.dedupe(`profile_${userId}`, async () => {
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user?.id === userId) {
        try {
          const me = await this.fetchMe();
          return this.profileFromMe(me);
        } catch (err) {
          if (err instanceof ApiError && err.isOffline) {
            return this.getOfflineCachedProfile(userId);
          }
          throw err;
        }
      }

      // Non-self lookup (e.g., TeamContext loading assigned mentor profile) -> FastAPI mentors directory
      return this.fetchProfile(userId);
    });
  }

  static async refreshProfile(userId: string): Promise<ProfileModel | null> {
    fastCache.invalidate(`profile_${userId}`);
    return this.loadProfile(userId);
  }

  static async fetchProfile(userId: string): Promise<ProfileModel | null> {
    const cached = fastCache.get<ProfileModel>(`profile_${userId}`);
    if (cached) return cached;

    try {
      const {
        data: { session },
      } = await supabase.auth.getSession();
      if (session?.user?.id === userId) {
        const me = await this.fetchMe();
        return this.profileFromMe(me);
      }

      // Try mentors directory via FastAPI
      const mentorsRes = await apiClient.getJson<{ mentors?: Record<string, unknown>[] } | Record<string, unknown>[]>(
        '/api/v1/mentors'
      );
      const mentorList = Array.isArray(mentorsRes) ? mentorsRes : mentorsRes.mentors || [];
      const foundMentor = mentorList.find((m) => String(m.id ?? '') === userId);
      if (foundMentor) {
        const mapped = mapProfileRowToModel(foundMentor, 'MENTOR');
        fastCache.set(`profile_${userId}`, mapped, 60_000);
        return mapped;
      }

      // Try active team's roster for student/teammate metadata
      const me = await this.fetchMe().catch(() => null);
      if (me?.teamId) {
        const teamDetail = await apiClient
          .getJson<{ roster?: Record<string, unknown>[] }>(`/api/v1/teams/${me.teamId}`)
          .catch(() => null);
        const member = teamDetail?.roster?.find((m) => String(m.id ?? m.user_id ?? '') === userId);
        if (member) {
          const mapped = mapProfileRowToModel(member);
          fastCache.set(`profile_${userId}`, mapped, 60_000);
          return mapped;
        }
      }
    } catch {
      // Fall through cleanly if lookup unavailable
    }
    return null;
  }

  static async createStudentProfile(data: {
    fullName: string;
    usn: string;
    branch: string;
    section?: string;
    semester?: number;
    skills: string[];
    interests: string[];
    privacyAccepted?: boolean;
    ageOrGuardianVerified?: boolean;
    emailBroadcastsEnabled?: boolean;
    directoryDiscoverable?: boolean;
  }): Promise<ProfileModel> {
    const cleanUsn = data.usn.trim().toUpperCase();
    const row = await apiClient.putJson<Record<string, unknown>>('/api/v1/me/profile', {
      profile_type: 'student',
      full_name: data.fullName.trim(),
      usn: cleanUsn,
      branch: data.branch.trim(),
      section: data.section?.trim() || 'A',
      semester: data.semester ?? 4,
      skills: data.skills,
      interests: data.interests,
      privacy_accepted: data.privacyAccepted ?? true,
      age_verified: data.ageOrGuardianVerified ?? true,
      email_broadcasts_enabled: data.emailBroadcastsEnabled ?? true,
      directory_discoverable: data.directoryDiscoverable ?? true,
    });

    const mapped = mapProfileRowToModel(row, 'STUDENT');
    if (mapped.id) fastCache.invalidate(`profile_${mapped.id}`);
    return mapped;
  }

  static async createFacultyProfile(data: {
    fullName: string;
    department: string;
    facultyCode: string;
    privacyAccepted?: boolean;
    emailBroadcastsEnabled?: boolean;
  }): Promise<ProfileModel> {
    const row = await apiClient.putJson<Record<string, unknown>>('/api/v1/me/profile', {
      profile_type: 'faculty',
      full_name: data.fullName.trim(),
      department: data.department.trim(),
      faculty_code: data.facultyCode.trim().toUpperCase(),
      privacy_accepted: data.privacyAccepted ?? true,
      age_verified: true,
      email_broadcasts_enabled: data.emailBroadcastsEnabled ?? true,
      directory_discoverable: false,
    });

    const mapped = mapProfileRowToModel(row, 'MENTOR');
    if (mapped.id) fastCache.invalidate(`profile_${mapped.id}`);
    return mapped;
  }

  static async saveProfile(profile: Partial<ProfileModel> & { id: string }): Promise<ProfileModel> {
    const isMentor = profile.role === 'MENTOR' || Boolean(profile.facultyCode);

    const payload: Record<string, unknown> = isMentor
      ? {
          profile_type: 'faculty',
          full_name: profile.fullName?.trim(),
          department: profile.department?.trim(),
          faculty_code: profile.facultyCode?.trim().toUpperCase(),
          privacy_accepted: profile.privacyAccepted ?? true,
          age_verified: true,
          email_broadcasts_enabled: profile.emailBroadcastsEnabled ?? true,
        }
      : {
          profile_type: 'student',
          full_name: profile.fullName?.trim(),
          usn: profile.usn?.trim().toUpperCase(),
          branch: profile.branch?.trim(),
          section: profile.section?.trim(),
          semester: profile.semester,
          skills: profile.skills,
          interests: profile.interests,
          privacy_accepted: profile.privacyAccepted ?? true,
          age_verified: profile.ageOrGuardianVerified ?? true,
          email_broadcasts_enabled: profile.emailBroadcastsEnabled ?? true,
          directory_discoverable: profile.directoryDiscoverable ?? true,
        };

    const row = await apiClient.putJson<Record<string, unknown>>('/api/v1/me/profile', payload);
    fastCache.invalidate(`profile_${profile.id}`);
    return mapProfileRowToModel(row);
  }

  static clearPasswordChangeVerification(): void {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.removeItem(PASSWORD_STEPUP_KEY);
  }

  static async beginPasswordChangeVerification(
    userId: string,
    hostedDomainHint?: string
  ): Promise<void> {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(
        PASSWORD_STEPUP_KEY,
        JSON.stringify({ userId, requestedAt: Date.now() })
      );
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const redirectUrl = import.meta.env.VITE_APP_URL || origin;

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${redirectUrl}/profile/edit?stepup=password`,
        queryParams: {
          prompt: 'select_account',
          ...(hostedDomainHint && hostedDomainHint.trim()
            ? { hd: hostedDomainHint.trim().toLowerCase() }
            : {}),
        },
      },
    });
    if (error) {
      this.clearPasswordChangeVerification();
      throw error;
    }
  }

  static async isPasswordChangeAuthorized(expectedUserId?: string): Promise<boolean> {
    if (typeof sessionStorage === 'undefined') return false;
    let raw: string | null;
    try {
      raw = sessionStorage.getItem(PASSWORD_STEPUP_KEY);
    } catch {
      return false;
    }
    if (!raw) return false;

    let marker: { userId?: string; requestedAt?: number };
    try {
      marker = JSON.parse(raw);
    } catch {
      this.clearPasswordChangeVerification();
      return false;
    }

    if (typeof marker.requestedAt !== 'number') {
      this.clearPasswordChangeVerification();
      return false;
    }

    if (expectedUserId && marker.userId !== expectedUserId) {
      return false;
    }

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.access_token || !session.user) return false;

    return isRecentGoogleStepUpClaim({
      accessToken: session.access_token,
      expectedUserId: session.user.id,
      requestedAtMs: marker.requestedAt,
    });
  }

  static async updatePassword(newPassword: string): Promise<void> {
    const pwError = validateStrongPassword(newPassword);
    if (pwError) throw new Error(pwError);

    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session?.user) {
      throw new Error('Authentication session required before updating password.');
    }

    const authorized = await this.isPasswordChangeAuthorized(session.user.id);
    if (!authorized) {
      throw new Error(
        'Recent Google verification required. Please verify with Google again before setting a new password.'
      );
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    this.clearPasswordChangeVerification();
  }

  static async exportPersonalData(): Promise<Record<string, unknown>> {
    return apiClient.postJson<Record<string, unknown>>('/api/v1/account/export');
  }

  static async deleteAccount(): Promise<void> {
    await apiClient.deleteJson('/api/v1/account');
    await this.signOut();
  }
}
