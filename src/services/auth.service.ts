import { supabase, STUDENT_DOMAIN, FACULTY_DOMAIN } from './supabase';
import { ProfileModel, Role } from '../types';
import { fastCache } from '../utils/cache';
import { isRecentGoogleStepUpClaim, validateStrongPassword } from '../utils/auth-security';
import { detectDetailedEmailRole, parseStudentEmail, DetailedEmailRole } from '../utils/emailRole';

export class AuthService {
  private static readonly PASSWORD_STEPUP_KEY = 'trackment_pw_stepup';
  static isAllowedEmail(email?: string | null): boolean {
    if (!email) return false;
    const lower = email.toLowerCase().trim();
    return lower.endsWith(`@${STUDENT_DOMAIN}`) || lower.endsWith(`@${FACULTY_DOMAIN}`);
  }

  static detectDetailedEmailRole(email?: string | null): DetailedEmailRole {
    return detectDetailedEmailRole(email);
  }

  static parseStudentEmail(email?: string | null) {
    return parseStudentEmail(email);
  }

  static detectEmailRole(email?: string | null): 'STUDENT' | 'MENTOR' {
    const detailed = detectDetailedEmailRole(email);
    if (detailed === 'MENTOR') return 'MENTOR';
    if (detailed === 'STUDENT') return 'STUDENT';
    if (!email) return 'STUDENT';
    const local = email.split('@')[0].toLowerCase();
    return /\d/.test(local) ? 'STUDENT' : 'MENTOR';
  }

  static async signInWithGoogle(): Promise<void> {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const redirectUrl = import.meta.env.VITE_APP_URL || origin;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
        queryParams: {
          hd: STUDENT_DOMAIN, // Strictly restricts Google account picker to @rvce.edu.in
          prompt: 'select_account',
        },
      },
    });
    if (error) throw error;
  }

  static async signInWithPassword(
    email: string,
    password: string
  ): Promise<{ user: any; profile: ProfileModel | null }> {
    const cleanEmail = email.trim().toLowerCase();
    if (!this.isAllowedEmail(cleanEmail)) {
      throw new Error('Please use your official @rvce.edu.in institutional email.');
    }
    const { data, error } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    if (error) throw error;
    if (!data.user) throw new Error('Authentication failed.');

    const profile = await this.loadProfile(data.user.id, data.user);
    return { user: data.user, profile };
  }

  static async signOut(): Promise<void> {
    fastCache.invalidate();
    this.clearPasswordChangeVerification();
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.clear();
        for (let i = localStorage.length - 1; i >= 0; i--) {
          const key = localStorage.key(i);
          if (key && key.startsWith('trackment_')) {
            localStorage.removeItem(key);
          }
        }
      } catch (_) {}
    }
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
  }

  static async loadProfile(userId: string, authUser?: { email?: string | null; app_metadata?: Record<string, unknown>; user_metadata?: Record<string, unknown> } | null): Promise<ProfileModel | null> {
    return fastCache.dedupe(`profile_${userId}`, async () => {
      const { data: initialData, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', userId)
        .maybeSingle();

      // QA-004 Fix: Distinguish network/500 errors from "no row" (PGRST116)
      if (error) {
        if (typeof window !== 'undefined') {
          try {
            const cached = sessionStorage.getItem(`trackment_offline_profile_${userId}`);
            if (cached) return JSON.parse(cached);
          } catch (_) {}
        }
        throw error;
      }

      let data = initialData;
      if (!data) {
        try {
          const user = (await supabase.auth.getUser()).data.user;
          if (user?.email) {
            const byEmail = await supabase
              .from('profiles')
              .select('*')
              .ilike('email', user.email.trim())
              .maybeSingle();
            if (byEmail.error && byEmail.error.code !== 'PGRST116') {
              throw byEmail.error;
            }
            data = byEmail.data;
          }
        } catch (err) {
          console.warn('Fallback profile lookup by email failed:', err);
        }
      }

      const resolvedUser = authUser ?? (await supabase.auth.getUser()).data.user;
      const isAppMetaAdmin = String(resolvedUser?.app_metadata?.role || '').toUpperCase() === 'ADMIN';

      if (!data) {
        if (isAppMetaAdmin && resolvedUser) {
          const fallbackAdmin: ProfileModel = {
            id: userId,
            email: resolvedUser.email || '',
            fullName:
              (resolvedUser.user_metadata?.full_name as string) ||
              (resolvedUser.user_metadata?.name as string) ||
              resolvedUser.email?.split('@')[0] ||
              'College Admin',
            role: 'ADMIN',
            skills: [],
            interests: [],
            privacyAccepted: true,
            ageOrGuardianVerified: true,
          };
          return fallbackAdmin;
        }
        return null;
      }

      const rawRole = String(data.role || '').toUpperCase();
      const role: Role = isAppMetaAdmin || rawRole === 'ADMIN' ? 'ADMIN' : (rawRole as Role);

      const mapped: ProfileModel = {
        id: data.id,
        email: data.email || '',
        fullName: data.full_name || '',
        role,
        usn: data.usn,
        branch: data.branch,
        section: data.section,
        semester: data.semester,
        department: data.department,
        facultyCode: data.faculty_code,
        isUsnLocked: Boolean(data.usn && String(data.usn).trim().length > 0),
        skills: data.skills || [],
        interests: data.interests || [],
        privacyAccepted: Boolean(data.privacy_accepted_at || data.privacy_accepted),
        ageOrGuardianVerified: data.age_or_guardian_verified !== false,
        emailBroadcastsEnabled: data.email_broadcasts_enabled !== false,
        directoryDiscoverable: data.directory_discoverable !== false,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      };

      if (typeof window !== 'undefined') {
        try {
          sessionStorage.setItem(`trackment_offline_profile_${userId}`, JSON.stringify(mapped));
        } catch (_) {}
      }

      return mapped;
    });
  }

  static async refreshProfile(userId: string): Promise<ProfileModel | null> {
    // QA-011 Fix: Invalidate profile cache before refreshing profile
    fastCache.invalidate(`profile_${userId}`);
    return this.loadProfile(userId);
  }

  static async fetchProfile(userId: string): Promise<ProfileModel | null> {
    const { data } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (!data) return null;
    return {
      id: data.id,
      email: data.email || '',
      fullName: data.full_name || '',
      role: data.role as Role,
      usn: data.usn,
      branch: data.branch,
      section: data.section,
      semester: data.semester,
      skills: data.skills || [],
      interests: data.interests || [],
      department: data.department,
      facultyCode: data.faculty_code,
      privacyAccepted: Boolean(data.privacy_accepted_at || data.privacy_accepted),
      ageOrGuardianVerified: data.age_or_guardian_verified !== false,
      emailBroadcastsEnabled: data.email_broadcasts_enabled !== false,
      directoryDiscoverable: data.directory_discoverable !== false,
    };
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
    const authUser = (await supabase.auth.getUser()).data.user;
    if (!authUser?.id || !authUser.email || !this.isAllowedEmail(authUser.email)) {
      throw new Error('Authenticated @rvce.edu.in account required.');
    }

    const cleanUsn = data.usn.toUpperCase().trim();
    const cleanEmail = authUser.email.trim().toLowerCase();
    const fullArgs13 = {
      p_user_id: authUser.id,
      p_email: cleanEmail,
      p_full_name: data.fullName.trim(),
      p_usn: cleanUsn,
      p_branch: data.branch,
      p_section: data.section || null,
      p_semester: data.semester || null,
      p_skills: data.skills,
      p_interests: data.interests,
      p_privacy_accepted: data.privacyAccepted ?? true,
      p_age_verified: data.ageOrGuardianVerified ?? true,
      p_email_broadcasts_enabled: data.emailBroadcastsEnabled ?? true,
      p_directory_discoverable: data.directoryDiscoverable ?? true,
    };

    let { data: res, error } = await supabase.rpc('upsert_student_profile', fullArgs13);

    if (
      error &&
      (error.code === 'PGRST202' || error.code === '42883' || error.message?.includes('does not exist'))
    ) {
      const legacy9 = await supabase.rpc('upsert_student_profile', {
        p_user_id: authUser.id,
        p_email: cleanEmail,
        p_full_name: data.fullName.trim(),
        p_usn: cleanUsn,
        p_branch: data.branch,
        p_section: data.section || null,
        p_semester: data.semester || null,
        p_skills: data.skills,
        p_interests: data.interests,
      });
      res = legacy9.data;
      error = legacy9.error;
    }

    if (!error && res) {
      fastCache.invalidate(`profile_${authUser.id}`);
      return {
        id: res.id,
        email: res.email || '',
        fullName: res.full_name || data.fullName,
        role: 'STUDENT',
        usn: res.usn,
        branch: res.branch,
        section: res.section,
        semester: res.semester,
        skills: res.skills || [],
        interests: res.interests || [],
        privacyAccepted: Boolean(res.privacy_accepted_at || data.privacyAccepted),
        ageOrGuardianVerified: res.age_or_guardian_verified !== false,
        emailBroadcastsEnabled: res.email_broadcasts_enabled !== false,
        directoryDiscoverable: res.directory_discoverable !== false,
      };
    }

    throw error || new Error('Could not create student profile. Please ensure database migrations are applied.');
  }

  static async createFacultyProfile(data: {
    fullName: string;
    department: string;
    facultyCode: string;
    privacyAccepted?: boolean;
    emailBroadcastsEnabled?: boolean;
  }): Promise<ProfileModel> {
    const authUser = (await supabase.auth.getUser()).data.user;
    if (!authUser?.id || !authUser.email || !this.isAllowedEmail(authUser.email)) {
      throw new Error('Authenticated @rvce.edu.in account required.');
    }

    const cleanCode = data.facultyCode.toUpperCase().trim();
    const cleanEmail = authUser.email.trim().toLowerCase();
    let { data: res, error } = await supabase.rpc('upsert_faculty_profile', {
      p_user_id: authUser.id,
      p_email: cleanEmail,
      p_full_name: data.fullName.trim(),
      p_department: data.department,
      p_faculty_code: cleanCode,
      p_privacy_accepted: data.privacyAccepted ?? true,
      p_email_broadcasts_enabled: data.emailBroadcastsEnabled ?? true,
    });

    if (
      error &&
      (error.code === 'PGRST202' || error.code === '42883' || error.message?.includes('does not exist'))
    ) {
      const legacy5 = await supabase.rpc('upsert_faculty_profile', {
        p_user_id: authUser.id,
        p_email: cleanEmail,
        p_full_name: data.fullName.trim(),
        p_department: data.department,
        p_faculty_code: cleanCode,
      });
      res = legacy5.data;
      error = legacy5.error;
    }

    if (!error && res) {
      fastCache.invalidate(`profile_${authUser.id}`);
      return {
        id: res.id,
        email: res.email || '',
        fullName: res.full_name || data.fullName,
        role: 'MENTOR',
        department: res.department,
        facultyCode: res.faculty_code,
        skills: [],
        interests: [],
        privacyAccepted: Boolean(res.privacy_accepted_at || data.privacyAccepted),
        emailBroadcastsEnabled: res.email_broadcasts_enabled !== false,
      };
    }

    throw error || new Error('Could not create faculty profile. Verified faculty registration is required.');
  }

  static async saveProfile(profile: Partial<ProfileModel> & { id: string }): Promise<ProfileModel> {
    const existing = await this.loadProfile(profile.id);
    const isMentor = (existing?.role || profile.role) === 'MENTOR';
    const authUser = (await supabase.auth.getUser()).data.user;
    const userEmail = (authUser?.email || profile.email || existing?.email || '').trim().toLowerCase();

    if (isMentor) {
      const code = existing?.facultyCode || profile.facultyCode?.toUpperCase().trim() || '';
      if (authUser?.id && userEmail && code) {
        const { error: rpcErr } = await supabase.rpc('upsert_faculty_profile', {
          p_user_id: profile.id,
          p_email: userEmail,
          p_full_name: (profile.fullName || existing?.fullName || '').trim(),
          p_department: profile.department || existing?.department || 'RVCE',
          p_faculty_code: code,
          p_privacy_accepted: profile.privacyAccepted ?? existing?.privacyAccepted ?? true,
          p_email_broadcasts_enabled:
            profile.emailBroadcastsEnabled ?? existing?.emailBroadcastsEnabled ?? true,
        });
        if (!rpcErr) {
          fastCache.invalidate(`profile_${profile.id}`);
          const reloaded = await this.loadProfile(profile.id);
          if (reloaded) return reloaded;
        }
      }

      const payload: Record<string, any> = {
        full_name: profile.fullName?.trim(),
        department: profile.department,
      };
      if (profile.emailBroadcastsEnabled !== undefined) {
        payload.email_broadcasts_enabled = profile.emailBroadcastsEnabled;
      }
      if (!existing?.facultyCode && profile.facultyCode) {
        payload.faculty_code = profile.facultyCode.toUpperCase().trim();
      }

      const { error } = await supabase.from('profiles').update(payload).eq('id', profile.id);
      if (error) throw error;
    } else {
      const usn = (existing?.usn || profile.usn || '').toUpperCase().trim();
      if (authUser?.id && userEmail && usn) {
        const { error: rpcErr } = await supabase.rpc('upsert_student_profile', {
          p_user_id: profile.id,
          p_email: userEmail,
          p_full_name: (profile.fullName || existing?.fullName || '').trim(),
          p_usn: usn,
          p_branch: profile.branch || existing?.branch || 'CSE',
          p_section: profile.section ?? existing?.section ?? null,
          p_semester: profile.semester ?? existing?.semester ?? null,
          p_skills: profile.skills ?? existing?.skills ?? [],
          p_interests: profile.interests ?? existing?.interests ?? [],
          p_privacy_accepted: profile.privacyAccepted ?? existing?.privacyAccepted ?? true,
          p_age_verified: profile.ageOrGuardianVerified ?? existing?.ageOrGuardianVerified ?? true,
          p_email_broadcasts_enabled:
            profile.emailBroadcastsEnabled ?? existing?.emailBroadcastsEnabled ?? true,
          p_directory_discoverable:
            profile.directoryDiscoverable ?? existing?.directoryDiscoverable ?? true,
        });
        if (!rpcErr) {
          fastCache.invalidate(`profile_${profile.id}`);
          const reloaded = await this.loadProfile(profile.id);
          if (reloaded) return reloaded;
        }
      }

      const payload: Record<string, any> = {
        full_name: profile.fullName?.trim(),
        branch: profile.branch,
        section: profile.section,
        semester: profile.semester,
        skills: profile.skills,
        interests: profile.interests,
      };
      if (profile.emailBroadcastsEnabled !== undefined) {
        payload.email_broadcasts_enabled = profile.emailBroadcastsEnabled;
      }
      if (profile.directoryDiscoverable !== undefined) {
        payload.directory_discoverable = profile.directoryDiscoverable;
      }
      if (!existing?.usn && profile.usn) {
        payload.usn = profile.usn.toUpperCase().trim();
      }

      const { error } = await supabase.from('profiles').update(payload).eq('id', profile.id);
      if (error) throw error;
    }

    fastCache.invalidate(`profile_${profile.id}`);
    const reloaded = await this.loadProfile(profile.id);
    if (!reloaded) throw new Error('Could not reload profile after update');
    return reloaded;
  }

  static clearPasswordChangeVerification(): void {
    if (typeof window === 'undefined') return;
    try {
      sessionStorage.removeItem(this.PASSWORD_STEPUP_KEY);
    } catch (_) {}
  }

  static async beginPasswordChangeVerification(userId: string): Promise<void> {
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.setItem(
          this.PASSWORD_STEPUP_KEY,
          JSON.stringify({ userId, requestedAt: Date.now() })
        );
      } catch (_) {}
    }

    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const redirectUrl = import.meta.env.VITE_APP_URL || origin;
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: redirectUrl,
        queryParams: {
          hd: STUDENT_DOMAIN,
          prompt: 'select_account',
        },
      },
    });
    if (error) {
      this.clearPasswordChangeVerification();
      throw error;
    }
  }

  static async isPasswordChangeAuthorized(expectedUserId?: string): Promise<boolean> {
    if (typeof window === 'undefined') return false;
    let raw: string | null;
    try {
      raw = sessionStorage.getItem(this.PASSWORD_STEPUP_KEY);
    } catch (_) {
      return false;
    }
    if (!raw) return false;

    let marker: { userId?: string; requestedAt?: number };
    try {
      marker = JSON.parse(raw);
    } catch (_) {
      return false;
    }

    if (!marker.userId || typeof marker.requestedAt !== 'number') return false;
    if (expectedUserId && marker.userId !== expectedUserId) return false;

    const { data } = await supabase.auth.getSession();
    const session = data.session;
    if (!session?.access_token || !session.user?.id) return false;
    if (session.user.id !== marker.userId) return false;

    return isRecentGoogleStepUpClaim({
      accessToken: session.access_token,
      expectedUserId: session.user.id,
      requestedAtMs: marker.requestedAt,
    });
  }

  static async updatePassword(newPassword: string): Promise<void> {
    const policyError = validateStrongPassword(newPassword);
    if (policyError) {
      throw new Error(policyError);
    }

    const { data } = await supabase.auth.getSession();
    const sessionUserId = data.session?.user?.id;
    if (!sessionUserId) {
      throw new Error('Not authenticated.');
    }

    const authorized = await this.isPasswordChangeAuthorized(sessionUserId);
    if (!authorized) {
      throw new Error('Please verify your identity with Google before setting or updating a password.');
    }

    const { error } = await supabase.auth.updateUser({ password: newPassword });
    if (error) throw error;
    this.clearPasswordChangeVerification();
  }

  static async exportPersonalData(): Promise<Record<string, any>> {
    try {
      const edgeRes = await supabase.functions.invoke('export-personal-data', { method: 'POST' });
      if (!edgeRes.error && edgeRes.data && typeof edgeRes.data === 'object') {
        return edgeRes.data as Record<string, any>;
      }
    } catch (_) {}

    const { data, error } = await supabase.rpc('export_my_personal_data');
    if (error) throw error;
    if (data && typeof data === 'object') return data as Record<string, any>;
    throw new Error('Unable to export personal data archive.');
  }

  static async deleteAccount(): Promise<void> {
    let deletedViaEdge = false;
    try {
      const edgeRes = await supabase.functions.invoke('delete-account', { method: 'POST' });
      if (!edgeRes.error) {
        deletedViaEdge = true;
      }
    } catch (_) {}

    if (!deletedViaEdge) {
      const { error } = await supabase.rpc('delete_user');
      if (error) throw error;
    }

    try {
      await this.signOut();
    } catch (_) {}
  }
}
