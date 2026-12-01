-- ==============================================================================
-- TRACKMENT — PHASE 4.7: IMMUTABLE AUDIT LOGS & MENTOR APPOINTMENT SCHEDULING
-- Migration: 20261128100000_phase47_audit_logs_and_mentor_schedule.sql
--
-- Security Properties:
--   1. public.audit_logs: append-only immutable table (BEFORE UPDATE OR DELETE
--      trigger), client SELECT-only RLS scoped to mentor/assigned teams/self,
--      and INSERT restricted strictly TO service_role WITH CHECK (true).
--   2. Explicitly omits the 7 destructive BEFORE DELETE triggers from
--      origin/ai_commandbot (and drops them if present) so leave_team(),
--      remove_team_member(), delete_user(), deleteContribution(), and
--      toggleContributionThumbsUp() continue functioning cleanly.
--   3. public.mentor_schedule_appointment: SECURITY DEFINER, SET search_path = public,
--      verifies mentor assignment on team, checks slot conflicts across active
--      appointments, and inserts a CONFIRMED appointment.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. Defensive Cleanup of Any Destructive Phase 4.7 Delete-Block Triggers
-- ------------------------------------------------------------------------------
DROP TRIGGER IF EXISTS trg_protect_feedback_deletion ON public.feedback;
DROP TRIGGER IF EXISTS trg_protect_contributions_deletion ON public.contributions;
DROP TRIGGER IF EXISTS trg_protect_attendance_deletion ON public.meeting_attendance;
DROP TRIGGER IF EXISTS trg_protect_appointments_deletion ON public.appointments;
DROP TRIGGER IF EXISTS trg_protect_profiles_deletion ON public.profiles;
DROP TRIGGER IF EXISTS trg_protect_team_members_deletion ON public.team_members;
DROP TRIGGER IF EXISTS trg_protect_ai_task_approvals_deletion ON public.ai_task_approvals;
DROP FUNCTION IF EXISTS public.prohibit_academic_record_deletion() CASCADE;
DROP FUNCTION IF EXISTS public.archive_expired_audit_logs(INT) CASCADE;

-- ------------------------------------------------------------------------------
-- 2. Immutable Audit Logs Table & Trigger
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_logs (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    actor_id         TEXT NOT NULL,
    actor_email      TEXT NOT NULL,
    actor_role       TEXT NOT NULL DEFAULT 'MENTOR',
    session_id       TEXT,
    correlation_id   TEXT,
    action           TEXT NOT NULL,
    capability_id    TEXT NOT NULL,
    team_id          BIGINT REFERENCES public.teams(id) ON DELETE SET NULL,
    student_id       TEXT,
    task_id          TEXT,
    approval_id      TEXT,
    outcome          TEXT NOT NULL CHECK (outcome IN ('SUCCESS', 'DENIED', 'FAILED', 'SUSPICIOUS')),
    reason           TEXT,
    execution_status TEXT,
    metadata         JSONB
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor ON public.audit_logs(actor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_team ON public.audit_logs(team_id, created_at DESC) WHERE team_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_logs_student ON public.audit_logs(student_id, created_at DESC) WHERE student_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON public.audit_logs(action, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_outcome ON public.audit_logs(outcome, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_task ON public.audit_logs(task_id) WHERE task_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.trg_enforce_audit_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RAISE EXCEPTION 'Security Violation: Audit log entries are strictly immutable. Updates and deletions are permanently prohibited.';
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_protect_audit_logs_immutable
    BEFORE UPDATE OR DELETE ON public.audit_logs
    FOR EACH ROW
    EXECUTE FUNCTION public.trg_enforce_audit_immutability();

ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_logs_mentor_select ON public.audit_logs;
CREATE POLICY audit_logs_mentor_select
    ON public.audit_logs
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role IN ('MENTOR', 'ADMIN')
        )
        AND (
            actor_id = auth.uid()::text
            OR (
                team_id IS NOT NULL
                AND team_id IN (
                    SELECT id FROM public.teams WHERE mentor_id = auth.uid()
                )
            )
            OR EXISTS (
                SELECT 1 FROM public.profiles p
                WHERE p.id = auth.uid() AND p.role = 'ADMIN'
            )
        )
    );

DROP POLICY IF EXISTS audit_logs_student_select ON public.audit_logs;
CREATE POLICY audit_logs_student_select
    ON public.audit_logs
    FOR SELECT
    TO authenticated
    USING (
        student_id = auth.uid()::text
        OR actor_id = auth.uid()::text
    );

DROP POLICY IF EXISTS audit_logs_service_insert ON public.audit_logs;
CREATE POLICY audit_logs_service_insert
    ON public.audit_logs
    FOR INSERT
    TO service_role
    WITH CHECK (true);

REVOKE INSERT, UPDATE, DELETE ON public.audit_logs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.audit_logs TO authenticated;
GRANT ALL ON public.audit_logs TO service_role;

-- ------------------------------------------------------------------------------
-- 3. Mentor-Initiated Appointment Scheduling RPC (Conflict-Checked)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mentor_schedule_appointment(
    p_team_id   BIGINT,
    p_slot      TIMESTAMPTZ,
    p_agenda    TEXT,
    p_location  TEXT DEFAULT NULL,
    p_mentor_id UUID DEFAULT NULL
)
RETURNS public.appointments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_caller_uid  UUID := auth.uid();
    v_jwt_role    TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
    v_mentor_id   UUID;
    v_team_mentor UUID;
    v_notes       TEXT;
    v_appt        public.appointments%ROWTYPE;
BEGIN
    IF v_caller_uid IS NOT NULL THEN
        IF p_mentor_id IS NOT NULL AND p_mentor_id <> v_caller_uid THEN
            RAISE EXCEPTION 'Unauthorized: caller does not match target mentor ID'
                USING ERRCODE = '42501';
        END IF;
        v_mentor_id := v_caller_uid;
    ELSIF v_jwt_role = 'service_role' OR current_user = 'postgres' THEN
        v_mentor_id := p_mentor_id;
    END IF;

    IF v_mentor_id IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;

    IF p_team_id IS NULL OR p_slot IS NULL THEN
        RAISE EXCEPTION 'Team ID and appointment slot are required' USING ERRCODE = '22000';
    END IF;

    IF NULLIF(TRIM(COALESCE(p_agenda, '')), '') IS NULL THEN
        RAISE EXCEPTION 'Appointment agenda is required' USING ERRCODE = '22000';
    END IF;

    IF NOT EXISTS (
        SELECT 1 FROM public.profiles p
        WHERE p.id = v_mentor_id AND p.role IN ('MENTOR', 'ADMIN')
    ) THEN
        RAISE EXCEPTION 'Only verified faculty mentors can schedule appointments'
            USING ERRCODE = '42501';
    END IF;

    SELECT mentor_id INTO v_team_mentor
    FROM public.teams
    WHERE id = p_team_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Team % not found', p_team_id USING ERRCODE = 'P0002';
    END IF;

    IF v_team_mentor IS DISTINCT FROM v_mentor_id THEN
        RAISE EXCEPTION 'Access denied: Team % is not assigned to this mentor', p_team_id
            USING ERRCODE = '42501';
    END IF;

    -- Prevent double-booking the mentor or team at the same slot
    IF EXISTS (
        SELECT 1
        FROM public.appointments a
        WHERE (a.mentor_id = v_mentor_id OR a.team_id = p_team_id)
          AND (a.confirmed_slot = p_slot OR a.requested_slot = p_slot)
          AND a.status IN ('REQUESTED', 'CONFIRMED', 'RESCHEDULED', 'IN_MEETING')
    ) THEN
        RAISE EXCEPTION 'Schedule conflict: an active appointment already exists at %', p_slot
            USING ERRCODE = '23505';
    END IF;

    v_notes := CASE
        WHEN NULLIF(TRIM(COALESCE(p_location, '')), '') IS NOT NULL
        THEN 'Venue: ' || TRIM(p_location)
        ELSE NULL
    END;

    INSERT INTO public.appointments (
        team_id,
        requested_by,
        mentor_id,
        requested_slot,
        confirmed_slot,
        status,
        agenda,
        mentor_notes
    )
    VALUES (
        p_team_id,
        v_mentor_id,
        v_mentor_id,
        p_slot,
        p_slot,
        'CONFIRMED',
        TRIM(p_agenda),
        v_notes
    )
    RETURNING * INTO v_appt;

    RETURN v_appt;
END;
$$;

REVOKE ALL ON FUNCTION public.mentor_schedule_appointment(BIGINT, TIMESTAMPTZ, TEXT, TEXT, UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.mentor_schedule_appointment(BIGINT, TIMESTAMPTZ, TEXT, TEXT, UUID) TO authenticated, service_role;

COMMIT;
