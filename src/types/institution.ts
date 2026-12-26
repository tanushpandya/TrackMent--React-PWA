export type AcademicTermType = 'semester' | 'trimester' | 'quarter' | 'year';
export type OnboardingMode = 'domain_match' | 'invite_code' | 'preseeded_roster';

export interface InstitutionBranding {
  logoUrl?: string;
  portalSubtitle?: string;
  primaryColor?: string;
  supportEmail?: string;
  [key: string]: unknown;
}

export interface InstitutionBootstrapModel {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  branding: InstitutionBranding;
  allowedEmailDomains: string[];
  studentIdLabel: string;
  studentIdRegex: string;
  academicTermType: AcademicTermType;
  maxTerms: number;
  onboardingMode: OnboardingMode;
  featureFlags: Record<string, boolean>;
  isActive: boolean;
  minSupportedAndroidVersion?: string;
  latestAndroidVersion?: string;
}

export interface MeResponse {
  userId: string;
  email: string | null;
  institutionId: string;
  institutionSlug: string;
  institutionName: string;
  role: string;
  studentIdLabel: string;
  featureFlags: Record<string, boolean>;
  teamId: number | null;
  profile: Record<string, unknown> | null;
  membership: Record<string, unknown> | null;
}

export interface JoinInstitutionResponse {
  institutionId: string;
  slug: string;
  name: string;
  role: string;
  status: string;
  studentIdValue: string | null;
}

export const DEFAULT_INSTITUTION_FEATURE_FLAGS: Record<string, boolean> = {
  ai_chat: true,
  idea_clustering: true,
  bulk_export: true,
  offline_sync: true,
  outbound_email: true,
};

export const FALLBACK_BOOTSTRAP: InstitutionBootstrapModel = {
  id: '00000000-0000-0000-0000-000000000001',
  slug: 'rvce',
  name: 'R.V. College of Engineering',
  timezone: 'Asia/Kolkata',
  branding: {
    portalSubtitle: 'Academic Project Mentorship Platform',
  },
  allowedEmailDomains: ['rvce.edu.in'],
  studentIdLabel: 'USN',
  studentIdRegex: '^(1R[VZ]|RVCE)\\d{2}[A-Z]{2,4}\\d{3}$',
  academicTermType: 'semester',
  maxTerms: 8,
  onboardingMode: 'domain_match',
  featureFlags: { ...DEFAULT_INSTITUTION_FEATURE_FLAGS },
  isActive: true,
};

function asBoolMap(raw: unknown): Record<string, boolean> {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_INSTITUTION_FEATURE_FLAGS };
  const result: Record<string, boolean> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    result[k] = Boolean(v);
  }
  return result;
}

function asBranding(raw: unknown): InstitutionBranding {
  if (!raw || typeof raw !== 'object') return {};
  const obj = raw as Record<string, unknown>;
  const logoRaw = typeof obj.logo_url === 'string' ? obj.logo_url.trim() : typeof obj.logoUrl === 'string' ? obj.logoUrl.trim() : undefined;
  const safeLogo = logoRaw && logoRaw.toLowerCase().startsWith('https://') ? logoRaw : undefined;
  const subtitle =
    typeof obj.subtitle === 'string' && obj.subtitle.trim()
      ? obj.subtitle.trim()
      : typeof obj.portal_subtitle === 'string' && obj.portal_subtitle.trim()
        ? obj.portal_subtitle.trim()
        : typeof obj.portalSubtitle === 'string' && obj.portalSubtitle.trim()
          ? obj.portalSubtitle.trim()
          : undefined;
  const primaryColor =
    typeof obj.primary_color === 'string'
      ? obj.primary_color.trim()
      : typeof obj.primaryColor === 'string'
        ? obj.primaryColor.trim()
        : undefined;
  const supportEmail =
    typeof obj.support_email === 'string'
      ? obj.support_email.trim()
      : typeof obj.supportEmail === 'string'
        ? obj.supportEmail.trim()
        : undefined;
  return {
    ...obj,
    logoUrl: safeLogo,
    portalSubtitle: subtitle,
    primaryColor,
    supportEmail,
  };
}

export function mapBootstrapResponse(raw: Record<string, unknown>): InstitutionBootstrapModel {
  const rawType = String(raw.academic_term_type ?? raw.academicTermType ?? 'semester').toLowerCase();
  const academicTermType: AcademicTermType =
    rawType === 'trimester' || rawType === 'quarter' || rawType === 'year' ? rawType : 'semester';

  const rawMode = String(raw.onboarding_mode ?? raw.onboardingMode ?? 'domain_match').toLowerCase();
  const onboardingMode: OnboardingMode =
    rawMode === 'invite_code' || rawMode === 'preseeded_roster' ? rawMode : 'domain_match';

  const rawMaxTerms = Number(raw.max_terms ?? raw.maxTerms ?? 8);
  const maxTerms = Number.isFinite(rawMaxTerms) && rawMaxTerms >= 1 && rawMaxTerms <= 12 ? Math.trunc(rawMaxTerms) : 8;

  const allowedRaw = raw.allowed_email_domains ?? raw.allowedEmailDomains;
  const allowedEmailDomains = Array.isArray(allowedRaw)
    ? allowedRaw.map((d) => String(d).trim().toLowerCase()).filter(Boolean)
    : [];

  return {
    id: String(raw.id ?? ''),
    slug: String(raw.slug ?? ''),
    name: String(raw.name ?? 'Institution'),
    timezone: String(raw.timezone ?? 'UTC'),
    branding: asBranding(raw.branding),
    allowedEmailDomains,
    studentIdLabel: String(raw.student_id_label ?? raw.studentIdLabel ?? 'Student ID'),
    studentIdRegex: String(raw.student_id_regex ?? raw.studentIdRegex ?? '^[A-Z0-9]{4,20}$'),
    academicTermType,
    maxTerms,
    onboardingMode,
    featureFlags: asBoolMap(raw.feature_flags ?? raw.featureFlags),
    isActive: raw.is_active === undefined ? true : Boolean(raw.is_active),
    minSupportedAndroidVersion:
      typeof raw.min_supported_android_version === 'string' ? raw.min_supported_android_version : undefined,
    latestAndroidVersion:
      typeof raw.latest_android_version === 'string' ? raw.latest_android_version : undefined,
  };
}

export function mapMeResponse(raw: Record<string, unknown>): MeResponse {
  return {
    userId: String(raw.user_id ?? raw.userId ?? ''),
    email: typeof raw.email === 'string' ? raw.email : null,
    institutionId: String(raw.institution_id ?? raw.institutionId ?? ''),
    institutionSlug: String(raw.institution_slug ?? raw.institutionSlug ?? ''),
    institutionName: String(raw.institution_name ?? raw.institutionName ?? ''),
    role: String(raw.role ?? 'student'),
    studentIdLabel: String(raw.student_id_label ?? raw.studentIdLabel ?? 'Student ID'),
    featureFlags: asBoolMap(raw.feature_flags ?? raw.featureFlags),
    teamId: raw.team_id != null && Number.isFinite(Number(raw.team_id)) ? Number(raw.team_id) : null,
    profile:
      raw.profile && typeof raw.profile === 'object' ? (raw.profile as Record<string, unknown>) : null,
    membership:
      raw.membership && typeof raw.membership === 'object'
        ? (raw.membership as Record<string, unknown>)
        : null,
  };
}

export function mapJoinInstitutionResponse(raw: Record<string, unknown>): JoinInstitutionResponse {
  return {
    institutionId: String(raw.institution_id ?? raw.institutionId ?? ''),
    slug: String(raw.slug ?? ''),
    name: String(raw.name ?? ''),
    role: String(raw.role ?? 'student'),
    status: String(raw.status ?? 'active'),
    studentIdValue:
      typeof raw.student_id_value === 'string' ? raw.student_id_value : null,
  };
}

export function getAcademicTermLabel(termType: AcademicTermType | string): string {
  switch (String(termType).toLowerCase()) {
    case 'trimester':
      return 'Trimester';
    case 'quarter':
      return 'Quarter';
    case 'year':
      return 'Year';
    default:
      return 'Semester';
  }
}

export function getAcademicTermShortLabel(termType: AcademicTermType | string): string {
  switch (String(termType).toLowerCase()) {
    case 'trimester':
      return 'Tri';
    case 'quarter':
      return 'Qtr';
    case 'year':
      return 'Yr';
    default:
      return 'Sem';
  }
}

export function matchesStudentId(regexSource: string, value: string): boolean {
  const normalized = value.trim().toUpperCase();
  if (!normalized) return false;
  try {
    const compiled = new RegExp(regexSource);
    return compiled.test(normalized);
  } catch {
    return /^[A-Z0-9_-]{4,32}$/.test(normalized);
  }
}

export function isInstitutionFeatureEnabled(
  bootstrap: InstitutionBootstrapModel | null | undefined,
  flagKey: string,
  defaultValue = false
): boolean {
  if (!bootstrap?.featureFlags) return defaultValue;
  if (Object.prototype.hasOwnProperty.call(bootstrap.featureFlags, flagKey)) {
    return Boolean(bootstrap.featureFlags[flagKey]);
  }
  return defaultValue;
}
