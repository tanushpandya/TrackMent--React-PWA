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

function makeUnsignedJwt(payload) {
  const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' }), 'utf8').toString('base64url');
  const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  return `${header}.${body}.sig`;
}

async function run() {
  const spreadsheet = await importTsModule('src/utils/spreadsheet.ts');
  const urlUtils = await importTsModule('src/utils/url.ts');
  const authSec = await importTsModule('src/utils/auth-security.ts');

  // 1. Formula injection neutralization (CWE-1236)
  for (const payload of ['=CMD()', '+1+1', '-2+3', '@SUM(A1)', '\t=1', '\r=1']) {
    const clean = spreadsheet.sanitizeSpreadsheetText(payload);
    assert.equal(clean, `'${payload}`, `Expected leading apostrophe for ${JSON.stringify(payload)}`);
    const csv = spreadsheet.sanitizeCsvCell(payload);
    assert.ok(csv.startsWith(`"'`), `Expected RFC4180 quoted & neutralized CSV cell for ${csv}`);
  }
  assert.equal(spreadsheet.sanitizeSpreadsheetText('1RV23CS001'), '1RV23CS001');
  assert.equal(spreadsheet.sanitizeCsvCell('Quote "Test"'), '"Quote ""Test"""');
  assert.equal(spreadsheet.sanitizeCsvCell(null), '""');

  // 2. External URL sanitization
  assert.equal(urlUtils.sanitizeExternalUrl('javascript:alert(1)'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('data:text/html,<script>1</script>'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('file:///C:/Windows/win.ini'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('http://'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('ftp://files.rvce.edu.in/doc.pdf'), null);
  assert.equal(urlUtils.sanitizeExternalUrl('https://github.com/rvce/trackment'), 'https://github.com/rvce/trackment');
  assert.equal(urlUtils.sanitizeExternalUrl('http://rvce.edu.in/portal'), 'http://rvce.edu.in/portal');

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
  // Reject wrong user
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: validJwt,
      expectedUserId: 'user-999',
      requestedAtMs: nowMs,
      nowMs: nowMs + 10_000,
    }),
    false
  );
  // Reject password-only amr claim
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
  // Reject expired > 5 min
  assert.equal(
    authSec.isRecentGoogleStepUpClaim({
      accessToken: validJwt,
      expectedUserId: 'user-123',
      requestedAtMs: nowMs,
      nowMs: nowMs + 6 * 60 * 1000,
    }),
    false
  );

  // 4. Static client & migration security invariants
  const supabaseSrc = fs.readFileSync(path.join(ROOT, 'src/services/supabase.ts'), 'utf8');
  assert.ok(supabaseSrc.includes("flowType: 'pkce'"), 'Supabase client must enforce PKCE');

  const authSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/auth.service.ts'), 'utf8');
  assert.equal(authSvcSrc.includes(".from('profiles')\n        .upsert("), false, 'Unsafe direct profile upsert fallback must be removed');
  assert.equal(authSvcSrc.includes('.upsert(payload)'), false, 'Unsafe direct profile upsert fallback must be removed');
  assert.ok(authSvcSrc.includes('p_user_id: authUser.id'), 'Profile RPCs must bind authenticated user ID');
  assert.ok(authSvcSrc.includes('p_email: cleanEmail'), 'Profile RPCs must bind authenticated @rvce.edu.in email');

  const teamSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/team.service.ts'), 'utf8');
  assert.equal(teamSvcSrc.includes('Math.random('), false, 'Team code generation must not use Math.random()');
  assert.equal(teamSvcSrc.includes("from('teams')\n      .update({ mentor_id:"), false, 'Unsafe direct mentor claim fallback must be removed');
  assert.equal(teamSvcSrc.includes('p_verdict:'), false, 'p_verdict does not match respond_to_mentor_request SQL signature');
  assert.ok(teamSvcSrc.includes('p_accept: accept'), 'respondToMentorRequest and respondToLeadTransfer must pass p_accept boolean matching SQL schema');
  assert.ok(teamSvcSrc.includes('serializeTeamReportsPayload'), 'update_team_reports must serialize strict snake_case metadata');
  assert.equal(teamSvcSrc.includes('.update({ reports:'), false, 'Direct teams.reports fallback update must be removed');
  assert.equal(teamSvcSrc.includes("from('team_members')\n        .delete()"), false, 'Direct team_members delete fallback must be removed');
  assert.equal(teamSvcSrc.includes("from('team_members').upsert"), false, 'Unsafe direct join request team_members upsert bypass must be removed');
  assert.ok(teamSvcSrc.includes('p_limit: limit'), 'Directory RPCs must pass bounded p_limit pagination');

  const storageSvcSrc = fs.readFileSync(path.join(ROOT, 'src/services/storage.service.ts'), 'utf8');
  assert.ok(storageSvcSrc.includes("file.type !== 'application/pdf'"), 'Report validator must enforce application/pdf MIME type');
  assert.ok(storageSvcSrc.includes('file.size <= 0'), 'File validators must reject 0-byte uploads');
  assert.ok(storageSvcSrc.includes('seconds = 120'), 'Signed URLs must default to short-lived 120s expiry');

  const browseStudentsSrc = fs.readFileSync(path.join(ROOT, 'src/features/team-formation/BrowseStudentsScreen.tsx'), 'utf8');
  assert.equal(browseStudentsSrc.includes('cand-1'), false, 'Mock student directory fallback must be removed');

  const extractMarksSrc = fs.readFileSync(path.join(ROOT, 'src/features/mentor/ExtractMarksDialog.tsx'), 'utf8');
  assert.ok(extractMarksSrc.includes('sanitizeSpreadsheetText'), 'Excel export must sanitize text cells');
  assert.ok(extractMarksSrc.includes('phase1Max || 40'), 'Phase 1 default max must be 40');
  assert.ok(extractMarksSrc.includes('phase2Max || 60'), 'Phase 2 default max must be 60');
  assert.ok(extractMarksSrc.includes('phase3Max || 100'), 'Phase 3 default max must be 100');

  const teamCtxSrc = fs.readFileSync(path.join(ROOT, 'src/context/TeamContext.tsx'), 'utf8');
  const teamCtxEvents = teamCtxSrc.match(/postgres_changes',\s*\{[^}]+\}/g) || [];
  assert.ok(teamCtxEvents.length >= 2);
  for (const ev of teamCtxEvents) {
    assert.ok(ev.includes('filter:'), `Unfiltered TeamContext realtime subscription found: ${ev}`);
  }

  const mentorDashSrc = fs.readFileSync(path.join(ROOT, 'src/features/mentor/MentorDashboard.tsx'), 'utf8');
  const mentorDashEvents = mentorDashSrc.match(/postgres_changes',\s*\{[^}]+\}/g) || [];
  assert.ok(mentorDashEvents.length === 3);
  for (const ev of mentorDashEvents) {
    assert.ok(ev.includes('filter:'), `Unfiltered MentorDashboard realtime subscription found: ${ev}`);
  }

  const ledgerSrc = fs.readFileSync(path.join(ROOT, 'src/services/ledger.service.ts'), 'utf8');
  assert.ok(ledgerSrc.includes("supabase.rpc('log_mentor_meeting'"), 'LedgerService must use atomic log_mentor_meeting RPC');

  const feedbackSrc = fs.readFileSync(path.join(ROOT, 'src/services/feedback.service.ts'), 'utf8');
  assert.ok(feedbackSrc.includes("template: 'MENTOR_FEEDBACK'"), 'Broadcast email payload must match send-team-notification schema');
  assert.ok(feedbackSrc.includes('private: true'), 'Meeting acknowledgement broadcast must use private Realtime channel');

  console.log('Security hardening tests passed (all client-side security invariants verified).');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
