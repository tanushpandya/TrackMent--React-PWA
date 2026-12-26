import { ENV } from '../config/env';

export interface ApiErrorInit {
  statusCode: number;
  message: string;
  detail?: unknown;
  body?: unknown;
  retryAfterSeconds?: number;
  isOffline?: boolean;
}

export class ApiError extends Error {
  readonly statusCode: number;
  readonly detail: unknown;
  readonly body: unknown;
  readonly retryAfterSeconds?: number;
  readonly isOffline: boolean;

  constructor(init: ApiErrorInit) {
    super(init.message);
    this.name = 'ApiError';
    this.statusCode = init.statusCode;
    this.detail = init.detail;
    this.body = init.body;
    this.retryAfterSeconds = init.retryAfterSeconds;
    this.isOffline = Boolean(init.isOffline);
  }

  get detailText(): string {
    if (typeof this.detail === 'string') return this.detail.trim();
    if (Array.isArray(this.detail) && this.detail.length > 0) {
      const first = this.detail[0];
      if (first && typeof first === 'object' && 'msg' in first) {
        return String((first as { msg: unknown }).msg);
      }
      return String(first);
    }
    if (this.detail && typeof this.detail === 'object' && 'message' in this.detail) {
      return String((this.detail as { message: unknown }).message);
    }
    return this.message;
  }

  get isUnauthorized(): boolean {
    return this.statusCode === 401;
  }

  get isSessionRevoked(): boolean {
    if (this.statusCode !== 401) return false;
    const lowered = this.detailText.toLowerCase();
    return lowered.includes('session revoked') || lowered.includes('token revoked');
  }

  get isForbidden(): boolean {
    return this.statusCode === 403;
  }

  get isConflict(): boolean {
    return this.statusCode === 409;
  }

  get isValidationError(): boolean {
    return this.statusCode === 422 || this.statusCode === 400;
  }

  get isRateLimited(): boolean {
    return this.statusCode === 429;
  }

  get isInstitutionSuspended(): boolean {
    if (this.statusCode !== 403) return false;
    const lowered = this.detailText.toLowerCase();
    return lowered.includes('suspended') || lowered.includes('membership is not active');
  }

  get isNoMembership(): boolean {
    if (this.statusCode !== 403) return false;
    const lowered = this.detailText.toLowerCase();
    return (
      lowered.includes('no active institution membership') ||
      lowered.includes('active institution membership required')
    );
  }

  get isFeatureDisabled(): boolean {
    if (this.statusCode !== 403) return false;
    const lowered = this.detailText.toLowerCase();
    return lowered.includes('disabled for this institution') || lowered.includes('feature is disabled');
  }

  get userMessage(): string {
    if (this.isOffline) {
      return 'You appear to be offline. Reconnect to sync changes with the server.';
    }
    if (this.isSessionRevoked) {
      return 'Your session was signed out on all devices. Please sign in again.';
    }
    if (this.isUnauthorized) {
      return 'Your session expired. Sign in again to continue.';
    }
    if (this.isRateLimited) {
      if (this.retryAfterSeconds && this.retryAfterSeconds > 0) {
        return `Too many requests right now. Wait ${this.retryAfterSeconds}s and try again.`;
      }
      return 'Too many requests right now. Please wait a moment before retrying.';
    }
    if (this.isInstitutionSuspended) {
      return 'This institution workspace is currently suspended or inactive. Contact your administrator.';
    }
    if (this.isNoMembership) {
      return 'Your account is not linked to an institution workspace yet.';
    }
    if (this.isFeatureDisabled) {
      return 'This capability is disabled for your institution by workspace policy.';
    }
    if (this.isConflict) {
      return this.detailText || 'Another change updated this record first. Refresh and retry.';
    }
    if (this.isValidationError) {
      return this.detailText || 'Check the highlighted fields and try again.';
    }
    if (this.isForbidden) {
      return this.detailText || 'You do not have permission to perform this action.';
    }
    if (this.statusCode >= 500) {
      return 'Server error while processing your request. Please retry shortly.';
    }
    return this.detailText || this.message || 'Request could not be completed.';
  }
}

export interface ApiRequestOptions {
  queryParameters?: Record<string, string | number | boolean | null | undefined>;
  headers?: Record<string, string>;
  skipAuth?: boolean;
  skipTenantHeader?: boolean;
  idempotencyKey?: string;
  accept?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
}

export interface ApiBinaryResult {
  bytes: Uint8Array;
  contentType: string | null;
  contentDisposition: string | null;
  filename: string | null;
}

export interface ApiClientDeps {
  baseUrl?: string;
  fetchFn?: typeof fetch;
  isDev?: boolean;
  getAccessToken?: () => Promise<string | null> | string | null;
  refreshSession?: () => Promise<string | null>;
  getInstitutionId?: () => string | null;
  onSessionRevoked?: () => Promise<void> | void;
  generateIdempotencyKey?: () => string;
}

export function parseRetryAfterHeader(raw: string | null): number | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  const asInt = Number.parseInt(trimmed, 10);
  if (/^\d+$/.test(trimmed) && Number.isFinite(asInt) && asInt >= 0) {
    return asInt;
  }
  const asDateMs = Date.parse(trimmed);
  if (Number.isFinite(asDateMs)) {
    const diffSec = Math.ceil((asDateMs - Date.now()) / 1000);
    return diffSec > 0 ? diffSec : 1;
  }
  return undefined;
}

export function parseContentDispositionFilename(raw: string | null): string | null {
  if (!raw) return null;
  const utfMatch = raw.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utfMatch?.[1]) {
    try {
      return decodeURIComponent(utfMatch[1].trim().replace(/^"|"$/g, ''));
    } catch {
      return utfMatch[1].trim().replace(/^"|"$/g, '');
    }
  }
  const basicMatch = raw.match(/filename\s*=\s*"?([^";]+)"?/i);
  return basicMatch?.[1] ? basicMatch[1].trim() : null;
}

function defaultUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  // Fallback RFC 4122 v4 using getRandomValues when available
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const buf = new Uint8Array(16);
    crypto.getRandomValues(buf);
    buf[6] = (buf[6] & 0x0f) | 0x40;
    buf[8] = (buf[8] & 0x3f) | 0x80;
    const hex = Array.from(buf, (b) => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return '00000000-0000-4000-8000-000000000000';
}

export function isAllowedSignedUploadUrl(rawUrl: string, allowLoopbackHttp = false): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol === 'https:') return Boolean(parsed.hostname);
    if (
      allowLoopbackHttp &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}

export class ApiClient {
  private baseUrl: string;
  private fetchFn: typeof fetch;
  private isDev: boolean;
  private getAccessToken: () => Promise<string | null> | string | null;
  private refreshSessionFn?: () => Promise<string | null>;
  private getInstitutionId: () => string | null;
  private onSessionRevoked?: () => Promise<void> | void;
  private generateKey: () => string;
  private refreshInFlight: Promise<string | null> | null = null;

  constructor(deps: ApiClientDeps = {}) {
    this.baseUrl = (deps.baseUrl || ENV.apiBaseUrl).trim().replace(/\/+$/, '');
    this.fetchFn = deps.fetchFn || ((input, init) => globalThis.fetch(input, init));
    this.isDev = deps.isDev ?? Boolean(import.meta.env?.DEV);
    this.getAccessToken = deps.getAccessToken || (() => null);
    this.refreshSessionFn = deps.refreshSession;
    this.getInstitutionId = deps.getInstitutionId || (() => null);
    this.onSessionRevoked = deps.onSessionRevoked;
    this.generateKey = deps.generateIdempotencyKey || defaultUuidV4;
  }

  setBaseUrl(url: string): void {
    this.baseUrl = url.trim().replace(/\/+$/, '');
  }

  setAccessTokenProvider(provider: () => Promise<string | null> | string | null): void {
    this.getAccessToken = provider;
  }

  setSessionRefreshHandler(handler: () => Promise<string | null>): void {
    this.refreshSessionFn = handler;
  }

  setInstitutionIdProvider(provider: () => string | null): void {
    this.getInstitutionId = provider;
  }

  setOnSessionRevoked(handler: () => Promise<void> | void): void {
    this.onSessionRevoked = handler;
  }

  private buildUrl(
    path: string,
    queryParameters?: Record<string, string | number | boolean | null | undefined>
  ): string {
    const cleanPath = path.startsWith('http://') || path.startsWith('https://')
      ? path
      : `${this.baseUrl}${path.startsWith('/') ? path : `/${path}`}`;

    const url = new URL(cleanPath);
    if (queryParameters) {
      for (const [key, value] of Object.entries(queryParameters)) {
        if (value !== undefined && value !== null && String(value) !== '') {
          url.searchParams.set(key, String(value));
        }
      }
    }
    return url.toString();
  }

  private async runSerializedRefresh(): Promise<string | null> {
    if (!this.refreshSessionFn) return null;
    if (this.refreshInFlight) {
      return this.refreshInFlight;
    }
    this.refreshInFlight = (async () => {
      try {
        return await this.refreshSessionFn!();
      } catch {
        return null;
      } finally {
        this.refreshInFlight = null;
      }
    })();
    return this.refreshInFlight;
  }

  private async notifyRevoked(): Promise<void> {
    if (this.onSessionRevoked) {
      try {
        await this.onSessionRevoked();
      } catch {
        // Ignore handler errors so caller still gets ApiError
      }
    }
  }

  private async buildErrorFromResponse(res: Response): Promise<ApiError> {
    const retryAfterSeconds = parseRetryAfterHeader(res.headers.get('Retry-After'));
    const contentType = res.headers.get('Content-Type') || '';
    let body: unknown = null;
    let detail: unknown = undefined;
    let message = `HTTP ${res.status}`;

    try {
      if (contentType.toLowerCase().includes('application/json')) {
        body = await res.json();
        if (body && typeof body === 'object') {
          const obj = body as Record<string, unknown>;
          detail = obj.detail ?? obj.message ?? obj.error ?? body;
          if (typeof obj.detail === 'string') message = obj.detail;
          else if (typeof obj.message === 'string') message = obj.message;
        }
      } else {
        const text = (await res.text()).trim();
        body = text || null;
        if (text) {
          detail = text;
          message = text.slice(0, 300);
        }
      }
    } catch {
      // Preserve HTTP status fallback
    }

    return new ApiError({
      statusCode: res.status,
      message,
      detail,
      body,
      retryAfterSeconds,
    });
  }

  private async requestRaw(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    options: ApiRequestOptions = {}
  ): Promise<Response> {
    const isMutation = method !== 'GET';
    const idempotencyKey = isMutation ? options.idempotencyKey || this.generateKey() : undefined;
    const url = this.buildUrl(path, options.queryParameters);

    const buildHeaders = async (overrideToken?: string | null): Promise<Record<string, string>> => {
      const headers: Record<string, string> = {
        Accept: options.accept || 'application/json',
        ...(options.headers || {}),
      };

      if (body !== undefined && !headers['Content-Type']) {
        headers['Content-Type'] = 'application/json';
      }

      if (!options.skipAuth) {
        const token = overrideToken !== undefined ? overrideToken : await this.getAccessToken();
        if (token && token.trim()) {
          headers.Authorization = `Bearer ${token.trim()}`;
        }
      }

      if (!options.skipTenantHeader && !headers['X-Institution-Id']) {
        const instId = this.getInstitutionId();
        if (instId && instId.trim()) {
          headers['X-Institution-Id'] = instId.trim();
        }
      }

      if (isMutation && idempotencyKey) {
        headers['Idempotency-Key'] = idempotencyKey;
      }

      return headers;
    };

    const execFetch = async (headers: Record<string, string>): Promise<Response> => {
      const controller = new AbortController();
      const timeoutMs = options.timeoutMs ?? 25_000;
      const timer = setTimeout(() => controller.abort(), timeoutMs);

      const onExternalAbort = () => controller.abort();
      if (options.signal) {
        if (options.signal.aborted) {
          clearTimeout(timer);
          throw new DOMException('Aborted', 'AbortError');
        }
        options.signal.addEventListener('abort', onExternalAbort, { once: true });
      }

      try {
        return await this.fetchFn(url, {
          method,
          headers,
          body: body !== undefined ? JSON.stringify(body) : undefined,
          signal: controller.signal,
        });
      } catch (err) {
        if (typeof navigator !== 'undefined' && navigator.onLine === false) {
          throw new ApiError({
            statusCode: 0,
            message: 'Offline',
            isOffline: true,
          });
        }
        throw new ApiError({
          statusCode: 0,
          message: err instanceof Error ? err.message : 'Network error',
          detail: err instanceof Error ? err.message : String(err),
        });
      } finally {
        clearTimeout(timer);
        options.signal?.removeEventListener('abort', onExternalAbort);
      }
    };

    const headers = await buildHeaders();
    let res = await execFetch(headers);

    if (res.status === 401 && !options.skipAuth) {
      const initialErr = await this.buildErrorFromResponse(res);
      if (initialErr.isSessionRevoked) {
        await this.notifyRevoked();
        throw initialErr;
      }

      const freshToken = await this.runSerializedRefresh();
      if (!freshToken) {
        await this.notifyRevoked();
        throw initialErr;
      }

      const retryHeaders = await buildHeaders(freshToken);
      res = await execFetch(retryHeaders);

      if (res.status === 401) {
        const secondErr = await this.buildErrorFromResponse(res);
        await this.notifyRevoked();
        throw secondErr;
      }
    }

    if (!res.ok) {
      throw await this.buildErrorFromResponse(res);
    }

    return res;
  }

  private async requestJson<T>(
    method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE',
    path: string,
    body?: unknown,
    options?: ApiRequestOptions
  ): Promise<T> {
    const res = await this.requestRaw(method, path, body, options);
    if (res.status === 204) {
      return undefined as T;
    }
    const text = await res.text();
    if (!text.trim()) {
      return undefined as T;
    }
    return JSON.parse(text) as T;
  }

  getJson<T = Record<string, unknown>>(path: string, options?: ApiRequestOptions): Promise<T> {
    return this.requestJson<T>('GET', path, undefined, options);
  }

  postJson<T = Record<string, unknown>>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions
  ): Promise<T> {
    return this.requestJson<T>('POST', path, body, options);
  }

  putJson<T = Record<string, unknown>>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions
  ): Promise<T> {
    return this.requestJson<T>('PUT', path, body, options);
  }

  patchJson<T = Record<string, unknown>>(
    path: string,
    body?: unknown,
    options?: ApiRequestOptions
  ): Promise<T> {
    return this.requestJson<T>('PATCH', path, body, options);
  }

  deleteJson<T = Record<string, unknown>>(
    path: string,
    bodyOrOptions?: unknown,
    maybeOptions?: ApiRequestOptions
  ): Promise<T> {
    const hasRequestBody =
      maybeOptions !== undefined ||
      (bodyOrOptions !== undefined &&
        bodyOrOptions !== null &&
        typeof bodyOrOptions === 'object' &&
        !('queryParameters' in (bodyOrOptions as Record<string, unknown>)) &&
        !('skipAuth' in (bodyOrOptions as Record<string, unknown>)) &&
        !('skipTenantHeader' in (bodyOrOptions as Record<string, unknown>)));

    if (hasRequestBody) {
      return this.requestJson<T>('DELETE', path, bodyOrOptions, maybeOptions);
    }
    return this.requestJson<T>('DELETE', path, undefined, bodyOrOptions as ApiRequestOptions | undefined);
  }

  async getBytes(path: string, options: ApiRequestOptions = {}): Promise<ApiBinaryResult> {
    const res = await this.requestRaw('GET', path, undefined, {
      ...options,
      accept: options.accept || 'application/octet-stream',
    });
    const buffer = await res.arrayBuffer();
    const contentDisposition = res.headers.get('Content-Disposition');
    return {
      bytes: new Uint8Array(buffer),
      contentType: res.headers.get('Content-Type'),
      contentDisposition,
      filename: parseContentDispositionFilename(contentDisposition),
    };
  }

  async putBinaryToSignedUrl(
    signedUrl: string,
    bytes: Blob | Uint8Array | ArrayBuffer,
    contentType: string
  ): Promise<void> {
    if (!isAllowedSignedUploadUrl(signedUrl, this.isDev)) {
      throw new ApiError({
        statusCode: 400,
        message: 'Refusing non-HTTPS signed upload URL.',
        detail: 'Signed upload target must use HTTPS.',
      });
    }

    const bodyPayload: BodyInit =
      bytes instanceof Uint8Array
        ? new Blob([bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer], {
            type: contentType,
          })
        : bytes instanceof ArrayBuffer
          ? new Blob([bytes], { type: contentType })
          : bytes;

    let res: Response;
    try {
      // CRITICAL: Never send Authorization, X-Institution-Id, or Idempotency-Key to third-party/signed URLs.
      res = await this.fetchFn(signedUrl, {
        method: 'PUT',
        headers: {
          'Content-Type': contentType,
        },
        body: bodyPayload,
      });
    } catch (err) {
      throw new ApiError({
        statusCode: 0,
        message: err instanceof Error ? err.message : 'Upload transfer failed',
        detail: err instanceof Error ? err.message : String(err),
        isOffline: typeof navigator !== 'undefined' && navigator.onLine === false,
      });
    }

    if (!res.ok) {
      throw new ApiError({
        statusCode: res.status,
        message: `Storage upload failed (${res.status})`,
        detail: `Storage upload failed with HTTP ${res.status}`,
      });
    }
  }
}

export function createApiClient(deps: ApiClientDeps = {}): ApiClient {
  return new ApiClient(deps);
}

export const apiClient = createApiClient();
