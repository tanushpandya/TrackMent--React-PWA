import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { apiClient, ApiError } from '../lib/apiClient';
import {
  FALLBACK_BOOTSTRAP,
  InstitutionBootstrapModel,
  isInstitutionFeatureEnabled,
  mapBootstrapResponse,
  MeResponse,
} from '../types/institution';

const INSTITUTION_STORAGE_KEY = 'trackment_active_institution_id';

interface BootstrapContextType {
  bootstrap: InstitutionBootstrapModel;
  activeInstitutionId: string | null;
  isLoaded: boolean;
  isLoading: boolean;
  error: string | null;
  setActiveInstitutionId: (institutionId: string | null) => void;
  loadBootstrap: (opts?: {
    slug?: string;
    emailDomain?: string;
    institutionId?: string;
    persistInstitutionId?: boolean;
  }) => Promise<InstitutionBootstrapModel | null>;
  applyFromMe: (me: MeResponse) => Promise<void>;
  clearInstitution: () => void;
  isFeatureEnabled: (flagKey: string, defaultValue?: boolean) => boolean;
}

const BootstrapContext = createContext<BootstrapContextType | undefined>(undefined);

function readStoredInstitutionId(): string | null {
  try {
    const val = localStorage.getItem(INSTITUTION_STORAGE_KEY);
    return val && val.trim() ? val.trim() : null;
  } catch {
    return null;
  }
}

function writeStoredInstitutionId(val: string | null): void {
  try {
    if (val && val.trim()) {
      localStorage.setItem(INSTITUTION_STORAGE_KEY, val.trim());
    } else {
      localStorage.removeItem(INSTITUTION_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors in restricted contexts
  }
}

export const BootstrapProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [bootstrap, setBootstrap] = useState<InstitutionBootstrapModel>(FALLBACK_BOOTSTRAP);
  const [activeInstitutionId, setActiveInstitutionIdState] = useState<string | null>(() =>
    readStoredInstitutionId()
  );
  const [isLoaded, setIsLoaded] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeInstRef = useRef<string | null>(activeInstitutionId);
  activeInstRef.current = activeInstitutionId;

  useEffect(() => {
    apiClient.setInstitutionIdProvider(() => activeInstRef.current);
  }, []);

  const setActiveInstitutionId = useCallback((institutionId: string | null) => {
    const clean = institutionId && institutionId.trim() ? institutionId.trim() : null;
    activeInstRef.current = clean;
    setActiveInstitutionIdState(clean);
    writeStoredInstitutionId(clean);
  }, []);

  const loadBootstrap = useCallback(
    async (opts?: {
      slug?: string;
      emailDomain?: string;
      institutionId?: string;
      persistInstitutionId?: boolean;
    }): Promise<InstitutionBootstrapModel | null> => {
      setIsLoading(true);
      setError(null);
      try {
        const headers: Record<string, string> = {};
        const headerInst = opts?.institutionId || (!opts?.slug && !opts?.emailDomain ? activeInstRef.current : null);
        if (headerInst) {
          headers['X-Institution-Id'] = headerInst;
        }

        const raw = await apiClient.getJson<Record<string, unknown>>('/api/v1/bootstrap', {
          skipAuth: true,
          skipTenantHeader: true,
          queryParameters: {
            slug: opts?.slug?.trim() || undefined,
            email_domain: opts?.emailDomain?.trim().toLowerCase() || undefined,
          },
          headers: Object.keys(headers).length > 0 ? headers : undefined,
        });

        const parsed = mapBootstrapResponse(raw);
        setBootstrap(parsed);
        setIsLoaded(true);

        if (opts?.persistInstitutionId && parsed.id) {
          setActiveInstitutionId(parsed.id);
        }
        return parsed;
      } catch (err) {
        const msg = err instanceof ApiError ? err.userMessage : 'Could not load institution configuration.';
        setError(msg);
        setIsLoaded(true);
        return null;
      } finally {
        setIsLoading(false);
      }
    },
    [setActiveInstitutionId]
  );

  const applyFromMe = useCallback(
    async (me: MeResponse) => {
      if (me.institutionId) {
        setActiveInstitutionId(me.institutionId);
      }

      setBootstrap((prev) => ({
        ...prev,
        id: me.institutionId || prev.id,
        slug: me.institutionSlug || prev.slug,
        name: me.institutionName || prev.name,
        studentIdLabel: me.studentIdLabel || prev.studentIdLabel,
        featureFlags:
          Object.keys(me.featureFlags).length > 0 ? me.featureFlags : prev.featureFlags,
      }));

      // Silently refresh full bootstrap payload so branding, regex, and maxTerms are exact
      if (me.institutionId) {
        await loadBootstrap({ institutionId: me.institutionId, persistInstitutionId: true });
      }
    },
    [loadBootstrap, setActiveInstitutionId]
  );

  const clearInstitution = useCallback(() => {
    setActiveInstitutionId(null);
    setBootstrap(FALLBACK_BOOTSTRAP);
    setError(null);
  }, [setActiveInstitutionId]);

  const isFeatureEnabled = useCallback(
    (flagKey: string, defaultValue = false) =>
      isInstitutionFeatureEnabled(bootstrap, flagKey, defaultValue),
    [bootstrap]
  );

  useEffect(() => {
    const params =
      typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    const urlSlug = params?.get('institution')?.trim() || params?.get('slug')?.trim() || undefined;
    void loadBootstrap(urlSlug ? { slug: urlSlug } : undefined);
  }, [loadBootstrap]);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (bootstrap.slug && bootstrap.name && bootstrap.name !== 'TrackMent') {
      document.title = `${bootstrap.name} — TrackMent`;
    } else {
      document.title = 'TrackMent — Academic Project Portal';
    }
  }, [bootstrap.name, bootstrap.slug]);

  return (
    <BootstrapContext.Provider
      value={{
        bootstrap,
        activeInstitutionId,
        isLoaded,
        isLoading,
        error,
        setActiveInstitutionId,
        loadBootstrap,
        applyFromMe,
        clearInstitution,
        isFeatureEnabled,
      }}
    >
      {children}
    </BootstrapContext.Provider>
  );
};

export function useBootstrap(): BootstrapContextType {
  const ctx = useContext(BootstrapContext);
  if (!ctx) {
    throw new Error('useBootstrap must be used within a BootstrapProvider');
  }
  return ctx;
}
