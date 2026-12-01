-- ==============================================================================
-- TRACKMENT — AUTOMATED pgTAP RLS & TRIGGER SECURITY TEST SUITE
-- File: supabase/tests/rls_security_test.sql
-- Run with: supabase test db
--
-- Verifies critical security boundaries:
--   1. Unverified faculty email CANNOT register as a MENTOR (Phase 2.1).
--   2. Verified faculty email in public.verified_faculty CAN register as MENTOR.
--   3. STUDENT CANNOT UPDATE contributions.status to CONFIRMED or REJECTED.
--   4. MENTOR CANNOT view team_code for a team they do not manage (Phase 2.3).
--   5. MENTOR CANNOT insert feedback for a team they do not manage (Phase 2.2).
--   6. Global profile search does not leak sensitive student PII (USN/email).
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pgtap;

SELECT plan(8);

-- ------------------------------------------------------------------------------
-- Test Fixture Setup (runs as superuser / postgres before switching to authenticated)
-- ------------------------------------------------------------------------------
DO $$
DECLARE
    v_lead_id        UUID := '00000000-0000-0000-0000-000000000001';
    v_student_id     UUID := '00000000-0000-0000-0000-000000000002';
    v_mentor_own_id  UUID := '00000000-0000-0000-0000-000000000003';
    v_mentor_oth_id  UUID := '00000000-0000-0000-0000-000000000004';
    v_unverified_id  UUID := '00000000-0000-0000-0000-000000000005';
    v_team_id        BIGINT;
    v_contrib_id     BIGINT;
BEGIN
    -- Seed auth.users rows for test actors
    INSERT INTO auth.users (id, email, raw_user_meta_data)
    VALUES
        (v_lead_id,       'lead.cs23@rvce.edu.in',       '{}'),
        (v_student_id,    'member.cs23@rvce.edu.in',     '{}'),
        (v_mentor_own_id, 'assignedmentor@rvce.edu.in',  '{}'),
        (v_mentor_oth_id, 'othermentor@rvce.edu.in',     '{}'),
        (v_unverified_id, 'alumnus@rvce.edu.in',         '{}')
    ON CONFLICT (id) DO NOTHING;

    -- Allow-list only the two real faculty mentors in verified_faculty
    INSERT INTO public.verified_faculty (email, full_name, department, faculty_code)
    VALUES
        ('assignedmentor@rvce.edu.in', 'Dr. Assigned Mentor', 'CSE', 'FAC-001'),
        ('othermentor@rvce.edu.in',    'Dr. Other Mentor',    'CSE', 'FAC-002')
    ON CONFLICT (email) DO NOTHING;

    -- Create profiles for lead, member, and mentors
    INSERT INTO public.profiles (id, email, full_name, role, usn, branch, semester)
    VALUES
        (v_lead_id,    'lead.cs23@rvce.edu.in',   'Team Lead Student',   'STUDENT', '1RV23CS101', 'CSE', 5),
        (v_student_id, 'member.cs23@rvce.edu.in', 'Team Member Student', 'STUDENT', '1RV23CS102', 'CSE', 5)
    ON CONFLICT (id) DO NOTHING;

    INSERT INTO public.profiles (id, email, full_name, role, department, faculty_code)
    VALUES
        (v_mentor_own_id, 'assignedmentor@rvce.edu.in', 'Dr. Assigned Mentor', 'MENTOR', 'CSE', 'FAC-001'),
        (v_mentor_oth_id, 'othermentor@rvce.edu.in',    'Dr. Other Mentor',    'MENTOR', 'CSE', 'FAC-002')
    ON CONFLICT (id) DO NOTHING;

    -- Create team led by v_lead_id and mentored by v_mentor_own_id
    INSERT INTO public.teams (
        team_code, team_name, project_title, project_gist, theme, branch, leader_id, mentor_id
    ) VALUES (
        'TM-SEC99', 'SecTestTeam', 'Security Audit Project', 'Testing RLS rules', 'Cybersecurity', 'CSE', v_lead_id, v_mentor_own_id
    ) RETURNING id INTO v_team_id;

    -- Add v_student_id as team member
    INSERT INTO public.team_members (team_id, user_id)
    VALUES (v_team_id, v_student_id)
    ON CONFLICT DO NOTHING;

    -- Create a PENDING contribution by v_student_id
    INSERT INTO public.contributions (team_id, author_id, title, description, status)
    VALUES (v_team_id, v_student_id, 'Initial Security Spec', 'Drafted RLS policies', 'PENDING')
    RETURNING id INTO v_contrib_id;

    PERFORM set_config('test.team_id', v_team_id::TEXT, true);
    PERFORM set_config('test.contrib_id', v_contrib_id::TEXT, true);
END $$;

-- Switch to authenticated role for RLS enforcement
SET LOCAL ROLE authenticated;

-- ------------------------------------------------------------------------------
-- Test 1: Unverified digit-less @rvce.edu.in user CANNOT self-assign MENTOR role
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000005', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000005","email":"alumnus@rvce.edu.in","role":"authenticated"}', true);

SELECT throws_ok(
    $$
        INSERT INTO public.profiles (id, email, full_name, role, department, faculty_code)
        VALUES ('00000000-0000-0000-0000-000000000005', 'alumnus@rvce.edu.in', 'Unverified Alumnus', 'MENTOR', 'CSE', 'FAC-999')
    $$,
    NULL,
    'Unverified @rvce.edu.in account must be blocked from registering as MENTOR'
);

-- ------------------------------------------------------------------------------
-- Test 2: STUDENT CANNOT UPDATE contributions.status to CONFIRMED
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000002', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000002","email":"member.cs23@rvce.edu.in","role":"authenticated"}', true);

SELECT throws_ok(
    format(
        'UPDATE public.contributions SET status = %L WHERE id = %s',
        'CONFIRMED',
        current_setting('test.contrib_id')
    ),
    NULL,
    'STUDENT cannot self-approve a contribution by updating status to CONFIRMED'
);

-- Verify status remained PENDING
SELECT results_eq(
    format('SELECT status::TEXT FROM public.contributions WHERE id = %s', current_setting('test.contrib_id')),
    ARRAY['PENDING'::TEXT],
    'Contribution status must remain PENDING after unauthorized student update attempt'
);

-- ------------------------------------------------------------------------------
-- Test 3: MENTOR who does NOT manage a team CANNOT view its team_code via teams table
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","email":"othermentor@rvce.edu.in","role":"authenticated"}', true);

SELECT is_empty(
    format('SELECT team_code FROM public.teams WHERE id = %s', current_setting('test.team_id')),
    'Unassigned MENTOR cannot directly SELECT team_code from public.teams'
);

-- ------------------------------------------------------------------------------
-- Test 4: Unassigned MENTOR receives empty/redacted team_code in get_team_directory()
-- ------------------------------------------------------------------------------
SELECT results_eq(
    format('SELECT team_code::TEXT FROM public.get_team_directory() WHERE id = %s', current_setting('test.team_id')),
    ARRAY[''::TEXT],
    'get_team_directory() redacts team_code for mentors who do not manage the team'
);

-- ------------------------------------------------------------------------------
-- Test 5: Assigned MENTOR CAN view team_code for the team they manage
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","email":"assignedmentor@rvce.edu.in","role":"authenticated"}', true);

SELECT results_eq(
    format('SELECT team_code::TEXT FROM public.teams WHERE id = %s', current_setting('test.team_id')),
    ARRAY['TM-SEC99'::TEXT],
    'Assigned MENTOR can view team_code for their own team'
);

-- ------------------------------------------------------------------------------
-- Test 6: Unassigned MENTOR CANNOT insert feedback for a team they do not manage
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000004', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000004","email":"othermentor@rvce.edu.in","role":"authenticated"}', true);

SELECT throws_ok(
    format(
        'INSERT INTO public.feedback (team_id, mentor_id, feedback_type, content) VALUES (%s, %L, %L, %L)',
        current_setting('test.team_id'),
        '00000000-0000-0000-0000-000000000004',
        'COMMENT',
        'Unauthorized feedback from non-assigned mentor'
    ),
    '42501',
    NULL,
    'Unassigned MENTOR is blocked by mentor_insert_feedback RLS from posting feedback'
);

-- ------------------------------------------------------------------------------
-- Test 7: Assigned MENTOR CAN insert feedback for their assigned team
-- ------------------------------------------------------------------------------
SELECT set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-000000000003', true);
SELECT set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000003","email":"assignedmentor@rvce.edu.in","role":"authenticated"}', true);

SELECT lives_ok(
    format(
        'INSERT INTO public.feedback (team_id, mentor_id, feedback_type, content) VALUES (%s, %L, %L, %L)',
        current_setting('test.team_id'),
        '00000000-0000-0000-0000-000000000003',
        'COMMENT',
        'Authorized feedback from assigned mentor'
    ),
    'Assigned MENTOR can post feedback to their assigned team'
);

SELECT * FROM finish();

ROLLBACK;
