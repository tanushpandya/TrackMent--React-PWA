import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '../..');

async function importTsModule(relPath) {
  const fullPath = path.join(ROOT, relPath);
  const source = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
    },
    fileName: fullPath,
  });
  const encoded = Buffer.from(transpiled.outputText, 'utf8').toString('base64');
  return import(`data:text/javascript;base64,${encoded}`);
}

function collectNonTestSourceFiles(dir) {
  const results = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'tests' || entry.name === '__tests__') continue;
      results.push(...collectNonTestSourceFiles(full));
    } else if (
      (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) &&
      !entry.name.endsWith('.test.ts') &&
      !entry.name.endsWith('.test.tsx') &&
      !entry.name.endsWith('.spec.ts')
    ) {
      results.push(full);
    }
  }
  return results;
}

function makeUnsignedJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${header}.${body}.sig`;
}

async function run() {
  const spreadsheet = await importTsModule('src/utils/spreadsheet.ts');
  const urlUtils = await importTsModule('src/utils/url.ts');
  const authSec = await importTsModule('src/utils/auth-security.ts');

  // 1. Formula injection neutralization (CWE-1236) including leading whitespace triggers
  for (const payload of [
    '=CMD()',
    '+1+1',
    '-2+3',
    '@SUM(A1)',
    '\t=1',
    '\r=1',
    ' =1+1',
    '  +CMD()',
    ' -SUM(A1)',
    '  @evil()',
  ]) {
    const cleanCell = spreadsheet.sanitizeSpreadsheetCell(payload);
    assert.equal(cleanCell, `'${payload}`, `Expected leading apostrophe for ${JSON.stringify(payload)}`);
    assert.equal(spreadsheet.sanitizeSpreadsheetText(payload), `'${payload}`);
    const csv = spreadsheet.sanitizeCsvCell(payload);
    assert.ok(csv.startsWith(`"'`), `Expected RFC4180 quoted & neutralized CSV cell for ${csv}`);
  }
  assert.equal(spreadsheet.sanitizeSpreadsheetCell('1RV23CS001'), '1RV23CS001');
  assert.equal(spreadsheet.sanitizeCsvCell('Quote "Test"'), '"Quote ""Test"""');
  assert.equal(spreadsheet.sanitizeCsvCell(null), '""');

  // 2. Strict HTTPS external URL sanitization & trusted PDF fetch URI checks
  assert.equal(urlUtils.sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('data:text/html,<script>1</script>'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('file:///C:/Windows/win.ini'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('http://'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('http://rvce.edu.in/portal'), null, 'Plaintext http:// URLs must be rejected');
  assert.equal(urlUtils.sanitizeExternalUrl('ftp://files.rvce.edu.in/doc.pdf'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('https://github.com/rvce/trackment'), 'https://github.com/rvce/trackment');
  assert.equal(urlUtils.isTrustedPdfFetchUri('https://storage.example.com/report.pdf'), true);
  assert.equal(urlUtils.isTrustedPdfFetchUri('blob:https://trackment.app/abc-123'), true);
  assert.equal(urlUtils.isTrustedPdfFetchUri('http://insecure.example.com/report.pdf'), false);
  assert.equal(urlUtils.isTrustedPdfFetchUri('javascript:alert(1)'), false);

  // 3. Password policy, CSPRNG team code & Google step-up JWT checks
  assert.ok(authSec.validateStrongPassword('short7'));
  assert.ok(authSec.validateStrongPassword('onlyletters'));
  assert.ok(authSec.validateStrongPassword('12345678'));
  assert.equal(authSec.validateStrongPassword('RvcePass2026'), null);

  const generated = new Set();
  for (let i = 0; i < 50; i++) {
    const code = authSec.generateSecureTeamCode();
    assert.match(code, /^TM-[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{5}$/);
    generated.add(code);
  }
  assert.ok(generated.size >= 45, 'CSPRNG codes should not collapse');

  const nowMs = 1_750_000_000_800;
  const nowSec = Math.floor(nowMs / 1000);
  const validJwt = makeUnsignedJwt({
    sub: 'user-123',
    name: 'Ananya — RVCE',
    amr: [{ method: 'oauth', timestamp: nowSec }],
  });
  assert.equal(authSec.decodeJwtPayload(validJwt)?.name, 'Ananya — RVCE');
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: validJwt,
      expectedUserId: 'user-123',
      requestedAtMs: nowMs,
      nowMs: nowMs + 10_000,
    }),
    true
  );
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: validJwt,
      expectedUserId: 'user-999',
      requestedAtMs: nowMs,
      nowMs: nowMs + 10_000,
    }),
    false
  );
  const passwordOnlyJwt = makeUnsignedJwt({
    sub: 'user-123',
    amr: [{ method: 'password', timestamp: nowSec }],
  });
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: passwordOnlyJwt,
      expectedUserId: 'user-123',
      requestedAtMs: nowMs,
      nowMs: nowMs + 10_000,
    }),
    false
  );
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: validJwt,
      expectedUserId: 'user-123',
      requestedAtMs: nowMs,
      nowMs: nowMs + 6 * 60 * 1000,
    }),
    false
  );

  // 4. Phase 5 Gate B8 static invariants (zero direct Supabase PostgREST/RPC/Storage/Realtime)
  const nonTestFiles = collectNonTestSourceFiles(path.join(ROOT, 'src'));
  const forbiddenSupabaseRe = /supabase\.(from|rpc|storage|functions|channel|removeChannel)\b/;
  for (const filePath of nonTestFiles) {
    const content = fs.readFileSync(filePath, 'utf8');
    const rel = path.relative(ROOT, filePath);
    assert.equal(
      forbiddenSupabaseRe.test(content),
      false,
      `Gate B8 violation: direct Supabase non-auth call found in ${rel}`
    );
  }

  const supabaseSrc = fs.readFileSync(path.join(ROOT, 'src/services/supabase.ts'), 'utf8');
  assert.ok(supabaseSrc.includes("flowType: 'pkce'"), 'Supabase client must enforce PKCE');

  const apiClientSrc = fs.readFileSync(path.join(ROOT, 'src/lib/apiClient.ts'), 'utf8');
  assert.ok(apiClientSrc.includes('X-Institution-Id'), 'ApiClient must send tenant header X-Institution-Id');
  assert.ok(apiClientSrc.includes('Idempotency-Key'), 'ApiClient must send UUIDv4 Idempotency-Key on mutations');
  assert.ok(/session revoked/i.test(apiClientSrc), 'ApiClient must detect 401 Session revoked');

  const authSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/auth.service.ts'), 'utf8');
  assert.ok(authSvcSrc.includes('/api/v1/auth/login'), 'AuthService must support FastAPI login');
  assert.ok(authSvcSrc.includes('/api/v1/institutions/join'), 'AuthService must use /api/v1/institutions/join');
  assert.ok(authSvcSrc.includes('/api/v1/me/logout-all'), 'AuthService must support logout-all');
  assert.ok(authSvcSrc.includes('/api/v1/account/export'), 'AuthService must support personal data export');
  assert.ok(authSvcSrc.includes('/api/v1/account'), 'AuthService must support account deletion');

  const teamSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/team.service.ts'), 'utf8');
  assert.equal(teamSvcSrc.includes('Math.random('), false, 'Team code generation must not use Math.random()');
  assert.ok(teamSvcSrc.includes('/api/v1/teams'), 'TeamService must communicate with /api/v1/teams');

  const storageSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/storage.service.ts'), 'utf8');
  assert.ok(storageSvcSrc.includes("file.type !== 'application/pdf'"), 'Report validator must enforce application/pdf MIME type');
  assert.ok(storageSvcSrc.includes('file.size <= 0'), 'File validators must reject 0-byte uploads');
  assert.ok(storageSvcSrc.includes('/api/v1/storage/'), 'StorageService must use FastAPI /api/v1/storage/* signed endpoints');

  const browseStudentsSrc = fs.readFileSync(path.join(ROOT, 'src/features/team-formation/BrowseStudentsScreen.tsx'), 'utf8');
  assert.equal(browseStudentsSrc.includes('cand-1'), false, 'Mock student directory fallback must be removed');

  const extractMarksSrc = fs.readFileSync(path.join(ROOT, 'src/features/mentor/ExtractMarksDialog.tsx'), 'utf8');
  assert.ok(extractMarksSrc.includes('sanitizeSpreadsheetText'), 'Excel export must sanitize text cells');
  assert.ok(extractMarksSrc.includes('phase1Max || 40'), 'Phase 1 default max must be 40');
  assert.ok(extractMarksSrc.includes('phase2Max || 60'), 'Phase 2 default max must be 60');
  assert.ok(extractMarksSrc.includes('phase3Max || 100'), 'Phase 3 default max must be 100');

  const teamCtxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TeamContext.tsx'), 'utf8');
  assert.equal(teamCtxSrc.includes('postgres_changes'), false, 'Legacy Supabase postgres_changes must be removed from TeamContext');

  const mentorDashSrc = fs.readFileSync(path.join(ROOT, 'src/features/mentor/MentorDashboard.tsx'), 'utf8');
  assert.equal(mentorDashSrc.includes('postgres_changes'), false, 'Legacy Supabase postgres_changes must be removed from MentorDashboard');

  const ledgerSrc = fs.readFileSync(path.join(ROOT, 'src/services/ledger.service.ts'), 'utf8');
  assert.ok(ledgerSrc.includes('/api/v1/sync/push'), 'LedgerService must use FastAPI /api/v1/sync/push mutations');

  const vercelSrc = fs.readFileSync(path.join(ROOT, 'vercel.json'), 'utf8');
  assert.ok(vercelSrc.includes('https://api.trackment.app'), 'vercel.json CSP must allow FastAPI origin');
  assert.ok(vercelSrc.includes('https://challenges.cloudflare.com'), 'vercel.json CSP must allow Cloudflare Turnstile');
  assert.ok(vercelSrc.includes('.well-known'), 'vercel.json SPA rewrite must exclude /.well-known/*');
  assert.equal(vercelSrc.includes('railway.app'), false, 'Legacy Railway rewrite/CSP origin must be removed');

  console.log('Security hardening tests passed (all Phase 5 & Gate B8 client-side invariants verified).');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
