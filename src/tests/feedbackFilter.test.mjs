import assert from 'node:assert/strict';

const MEET_ME_EXPIRY_MS = 7 * 24 * 60 * 60 * 1000;

// Mirror of src/utils/feedbackFilter.ts logic for standalone Node verification
function filterTeamFeedback(feedbackList, ledgerEntries, nowMs = Date.now()) {
  const ledgerTimestamps = [];
  for (const entry of ledgerEntries) {
    const raw = entry.meeting_date ?? entry.meetingDate;
    if (!raw) continue;
    const ts = new Date(raw).getTime();
    if (!Number.isNaN(ts)) ledgerTimestamps.push(ts);
  }
  return feedbackList.filter((item) => {
    if (item.feedbackType !== 'MEET_ME') return true;
    const summonsTs = new Date(item.createdAt).getTime();
    if (Number.isNaN(summonsTs)) return true;
    if (nowMs - summonsTs >= MEET_ME_EXPIRY_MS) return false;
    for (const meetingTs of ledgerTimestamps) {
      if (meetingTs > summonsTs) return false;
    }
    return true;
  });
}

function selectActiveMeetMeSummons(filteredFeedback, upcomingAppointment) {
  const status = upcomingAppointment?.status;
  if (status === 'REQUESTED' || status === 'CONFIRMED') return null;
  return filteredFeedback.find((f) => f.feedbackType === 'MEET_ME') ?? null;
}

const now = Date.parse('2026-12-01T15:00:00Z');

// 1. Summons disappears when a meeting_ledger entry is strictly after summons.created_at
{
  const summons = { id: 1, feedbackType: 'MEET_ME', createdAt: '2026-12-01T10:00:00Z' };
  const ledger = [{ meeting_date: '2026-12-01T11:30:00Z' }];
  const res = filterTeamFeedback([summons], ledger, now);
  assert.equal(res.length, 0, 'Summons before a logged meeting must be filtered out');
}

// 2. New afternoon summons sent AFTER an earlier same-day morning meeting STILL displays
{
  const summons = { id: 2, feedbackType: 'MEET_ME', createdAt: '2026-12-01T14:00:00Z' };
  const ledger = [{ meeting_date: '2026-12-01T09:00:00Z' }];
  const res = filterTeamFeedback([summons], ledger, now);
  assert.equal(res.length, 1, 'Afternoon summons after morning meeting must remain visible');
  assert.equal(selectActiveMeetMeSummons(res, null)?.id, 2);
}

// 3. Summons 7+ days old disappears; summons < 7 days old displays; COMMENT unaffected
{
  const oldSummons = { id: 3, feedbackType: 'MEET_ME', createdAt: '2026-11-24T15:00:00Z' }; // exactly 7 days
  const freshSummons = { id: 4, feedbackType: 'MEET_ME', createdAt: '2026-11-25T15:00:00Z' }; // 6 days
  const oldComment = { id: 5, feedbackType: 'COMMENT', createdAt: '2026-10-01T10:00:00Z' };
  const res = filterTeamFeedback([oldSummons, freshSummons, oldComment], [], now);
  assert.deepEqual(res.map((r) => r.id), [4, 5], 'Only 7+ day old MEET_ME should be filtered out');
}

// 4. Active banner returns null when upcoming appointment is REQUESTED or CONFIRMED
{
  const filtered = [{ id: 6, feedbackType: 'MEET_ME', createdAt: '2026-12-01T14:00:00Z' }];
  assert.equal(selectActiveMeetMeSummons(filtered, { status: 'REQUESTED' }), null);
  assert.equal(selectActiveMeetMeSummons(filtered, { status: 'CONFIRMED' }), null);
  assert.equal(selectActiveMeetMeSummons(filtered, { status: 'CANCELLED' })?.id, 6);
  assert.equal(selectActiveMeetMeSummons(filtered, null)?.id, 6);
}

console.log('✓ ALL MEET_ME FILTERING TESTS PASSED (4/4) ✅');
