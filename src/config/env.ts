function normalizeBaseUrl(raw?: string): string {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  return trimmed || 'https://api.trackment.app';
}

export const ENV = {
  supabaseUrl: (import.meta.env.VITE_SUPABASE_URL || '').trim(),
  supabaseAnonKey: (import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim(),
  apiBaseUrl: normalizeBaseUrl(
    import.meta.env.VITE_API_BASE_URL ||
      (import.meta.env.DEV ? 'http://localhost:8000' : 'https://api.trackment.app')
  ),
  appUrl:
    (import.meta.env.VITE_APP_URL || '').trim() ||
    (typeof window !== 'undefined' ? window.location.origin : ''),
  turnstileSiteKey: (import.meta.env.VITE_TURNSTILE_SITE_KEY || '').trim(),
  enableMentorAi:
    (import.meta.env.VITE_ENABLE_MENTOR_AI ?? 'true').trim().toLowerCase() !== 'false',
  webPushPublicKey: (import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY || '').trim(),
} as const;
