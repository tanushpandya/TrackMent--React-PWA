import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, isAllowedSignedUploadUrl, parseRetryAfterHeader } from '../lib/apiClient';

function jsonResponse(status: number, body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json',
      ...headers,
    },
  });
}

describe('Phase 5 ApiClient', () => {
  it('attaches Authorization, X-Institution-Id, and fresh Idempotency-Key on mutations', async () => {
    const capturedHeaders: HeadersInit[] = [];
    const seenKeys = new Set<string>();
    let keyCounter = 0;

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      if (init?.headers) capturedHeaders.push(init.headers);
      return jsonResponse(200, { ok: true });
    });

    const client = createApiClient({
      baseUrl: 'https://api.trackment.app',
      fetchFn: fetchMock as unknown as typeof fetch,
      getAccessToken: async () => 'jwt-initial',
      getInstitutionId: () => 'inst-123',
      generateIdempotencyKey: () => `uuid-v4-${++keyCounter}`,
    });

    await client.getJson('/api/v1/me', { queryParameters: { include: 'full' } });
    await client.postJson('/api/v1/teams', { team_name: 'Alpha' });
    await client.patchJson('/api/v1/teams/1/project', { project_title: 'Beta' });

    const getHdrs = capturedHeaders[0] as Record<string, string>;
    expect(getHdrs.Authorization).toBe('Bearer jwt-initial');
    expect(getHdrs['X-Institution-Id']).toBe('inst-123');
    expect(getHdrs['Idempotency-Key']).toBeUndefined();

    const postHdrs = capturedHeaders[1] as Record<string, string>;
    const patchHdrs = capturedHeaders[2] as Record<string, string>;
    expect(postHdrs['Idempotency-Key']).toBe('uuid-v4-1');
    expect(patchHdrs['Idempotency-Key']).toBe('uuid-v4-2');
    seenKeys.add(postHdrs['Idempotency-Key']);
    seenKeys.add(patchHdrs['Idempotency-Key']);
    expect(seenKeys.size).toBe(2);
  });

  it('serializes concurrent 401 refresh calls to a single refresh and retries once', async () => {
    let token = 'expired-token';
    const refreshMock = vi.fn(async () => {
      await new Promise((r) => setTimeout(r, 20));
      token = 'fresh-token';
      return token;
    });

    const fetchMock = vi.fn(async (_input: RequestInfo | URL, init?: RequestInit) => {
      const auth = (init?.headers as Record<string, string> | undefined)?.Authorization;
      if (auth === 'Bearer expired-token') {
        return jsonResponse(401, { detail: 'Token expired' });
      }
      return jsonResponse(200, { ok: true, auth });
    });

    const client = createApiClient({
      baseUrl: 'https://api.trackment.app',
      fetchFn: fetchMock as unknown as typeof fetch,
      getAccessToken: () => token,
      refreshSession: refreshMock,
    });

    const [a, b, c] = await Promise.all([
      client.getJson<{ ok: boolean }>('/api/v1/me'),
      client.getJson<{ ok: boolean }>('/api/v1/teams'),
      client.getJson<{ ok: boolean }>('/api/v1/mentors'),
    ]);

    expect(a.ok && b.ok && c.ok).toBe(true);
    expect(refreshMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(6);
  });

  it('immediately calls onSessionRevoked without refreshing on 401 Session revoked', async () => {
    const refreshMock = vi.fn(async () => 'should-not-run');
    const revokedMock = vi.fn(async () => {});

    const fetchMock = vi.fn(async () => jsonResponse(401, { detail: 'Session revoked' }));

    const client = createApiClient({
      baseUrl: 'https://api.trackment.app',
      fetchFn: fetchMock as unknown as typeof fetch,
      getAccessToken: () => 'revoked-token',
      refreshSession: refreshMock,
      onSessionRevoked: revokedMock,
    });

    await expect(client.getJson('/api/v1/me')).rejects.toMatchObject({
      statusCode: 401,
      isSessionRevoked: true,
    });

    expect(refreshMock).not.toHaveBeenCalled();
    expect(revokedMock).toHaveBeenCalledTimes(1);
  });

  it('maps 403, 409, 422, and 429 Retry-After responses cleanly', async () => {
    const responses = [
      jsonResponse(403, { detail: 'Institution is suspended' }),
      jsonResponse(409, { detail: 'Version conflict' }),
      jsonResponse(422, { detail: 'Invalid USN format' }),
      jsonResponse(429, { detail: 'Rate limit exceeded' }, { 'Retry-After': '42' }),
    ];

    const fetchMock = vi.fn(async () => responses.shift()!);
    const client = createApiClient({
      baseUrl: 'https://api.trackment.app',
      fetchFn: fetchMock as unknown as typeof fetch,
      getAccessToken: () => 'token',
    });

    try {
      await client.getJson('/api/v1/me');
    } catch (e) {
      expect(e).toBeInstanceOf(ApiError);
      expect((e as ApiError).isInstitutionSuspended).toBe(true);
    }

    try {
      await client.postJson('/api/v1/sync/push', {});
    } catch (e) {
      expect((e as ApiError).isConflict).toBe(true);
    }

    try {
      await client.putJson('/api/v1/me/profile', {});
    } catch (e) {
      expect((e as ApiError).isValidationError).toBe(true);
    }

    try {
      await client.postJson('/api/v1/auth/login', {});
    } catch (e) {
      const apiErr = e as ApiError;
      expect(apiErr.isRateLimited).toBe(true);
      expect(apiErr.retryAfterSeconds).toBe(42);
      expect(apiErr.userMessage).toContain('42s');
    }
  });

  it('enforces HTTPS signed upload URLs and strips TrackMent auth/tenant headers', async () => {
    const fetchMock = vi.fn(
      async (_input: RequestInfo | URL, _init?: RequestInit) => new Response(null, { status: 200 })
    );
    const client = createApiClient({
      baseUrl: 'https://api.trackment.app',
      fetchFn: fetchMock as unknown as typeof fetch,
      isDev: false,
      getAccessToken: () => 'secret-jwt',
      getInstitutionId: () => 'inst-999',
    });

    await expect(
      client.putBinaryToSignedUrl(
        'http://storage.example.com/upload',
        new Uint8Array([1, 2, 3]),
        'application/pdf'
      )
    ).rejects.toThrow(/HTTPS/i);

    await client.putBinaryToSignedUrl(
      'https://storage.supabase.co/signed-upload',
      new Uint8Array([1, 2, 3]),
      'application/pdf'
    );

    const signedCallInit = fetchMock.mock.calls[0]?.[1];
    const hdrs = (signedCallInit?.headers || {}) as Record<string, string>;
    expect(hdrs.Authorization).toBeUndefined();
    expect(hdrs['X-Institution-Id']).toBeUndefined();
    expect(hdrs['Idempotency-Key']).toBeUndefined();
    expect(hdrs['Content-Type']).toBe('application/pdf');
    expect(isAllowedSignedUploadUrl('https://storage.supabase.co/x', false)).toBe(true);
    expect(parseRetryAfterHeader('15')).toBe(15);
  });
});
