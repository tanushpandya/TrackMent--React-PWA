// Environment configuration aligned with Section 12 of REACT_REBUILD_AUDIT_AND_PROMPT.md

export const ENV = {
  supabaseUrl: import.meta.env.VITE_SUPABASE_URL || '',
  supabaseAnonKey: import.meta.env.VITE_SUPABASE_ANON_KEY || '',
  appUrl:
    import.meta.env.VITE_APP_URL ||
    (typeof window !== 'undefined' ? window.location.origin : ''),
  enableMentorAi: (import.meta.env.VITE_ENABLE_MENTOR_AI ?? 'true').toLowerCase() !== 'false',
  mentorAiBaseUrl:
    import.meta.env.VITE_MENTOR_AI_BASE_URL ||
    import.meta.env.VITE_AI_BASE_URL ||
    (import.meta.env.PROD ? '/api/mentor-ai' : 'http://127.0.0.1:3001'),
  webPushPublicKey: import.meta.env.VITE_WEB_PUSH_PUBLIC_KEY || '',
} as const;
