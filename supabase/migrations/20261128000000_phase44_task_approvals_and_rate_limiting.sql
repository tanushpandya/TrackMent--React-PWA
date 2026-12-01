-- ==============================================================================
-- TRACKMENT — PHASE 4.4: AI TASK APPROVALS & DISTRIBUTED RATE LIMITING (HARDENED)
-- Migration: 20261128000000_phase44_task_approvals_and_rate_limiting.sql
--
-- Security Properties:
--   1. public.ai_task_approvals: client SELECT-only RLS (auth.uid() = mentor_id
--      AND profiles.role IN ('MENTOR', 'ADMIN')). All writes are restricted to
--      service_role / SECURITY DEFINER RPCs.
--   2. public.claim_task_for_execution: SECURITY DEFINER, SET search_path = public,
--      REVOKE ALL FROM PUBLIC, anon, authenticated; GRANT EXECUTE TO service_role.
--      Atomically verifies status = 'APPROVED', expires_at > NOW(), and
--      canonical SHA-256 payload_hash before transitioning to 'EXECUTING'.
--   3. public.mentor_notification_rate_limits & check_and_increment_mentor_rate_limit:
--      client SELECT-only RLS, SET search_path = public, EXECUTE restricted
--      strictly to service_role.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. AI Task Approvals Table
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.ai_task_approvals (
    task_id          TEXT PRIMARY KEY,
    mentor_id        UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    mentor_email     TEXT NOT NULL,
    capability_id    TEXT NOT NULL,
    operation_type   TEXT NOT NULL,
    team_id          BIGINT REFERENCES public.teams(id) ON DELETE CASCADE,
    student_id       TEXT,
    payload          JSONB NOT NULL,
    payload_hash     TEXT NOT NULL,
    risk_level       TEXT NOT NULL,
    data_categories  TEXT[] NOT NULL DEFAULT '{}',
    status           TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
    plan_summary     JSONB,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at       TIMESTAMPTZ NOT NULL,
    approved_at      TIMESTAMPTZ,
    approved_by      UUID REFERENCES public.profiles(id),
    rejected_at      TIMESTAMPTZ,
    rejected_by      UUID REFERENCES public.profiles(id),
    rejection_reason TEXT,
    executed_at      TIMESTAMPTZ,
    execution_result JSONB,
    error_message    TEXT,
    CONSTRAINT chk_task_status CHECK (
        status IN (
            'PENDING_APPROVAL',
            'APPROVED',
            'REJECTED',
            'EXECUTING',
            'COMPLETED',
            'FAILED',
            'EXPIRED'
        )
    )
);

-- Ensure columns exist if upgrading an earlier draft schema
ALTER TABLE public.ai_task_approvals ADD COLUMN IF NOT EXISTS data_categories TEXT[] NOT NULL DEFAULT '{}';
ALTER TABLE public.ai_task_approvals ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ;
ALTER TABLE public.ai_task_approvals ADD COLUMN IF NOT EXISTS rejected_by UUID REFERENCES public.profiles(id);
ALTER TABLE public.ai_task_approvals ADD COLUMN IF NOT EXISTS execution_result JSONB;

CREATE INDEX IF NOT EXISTS idx_ai_task_approvals_mentor ON public.ai_task_approvals(mentor_id);
CREATE INDEX IF NOT EXISTS idx_ai_task_approvals_status ON public.ai_task_approvals(status);
CREATE INDEX IF NOT EXISTS idx_ai_task_approvals_team ON public.ai_task_approvals(team_id);
CREATE INDEX IF NOT EXISTS idx_ai_task_approvals_expiry ON public.ai_task_approvals(expires_at);
CREATE INDEX IF NOT EXISTS idx_approvals_mentor_status_exp ON public.ai_task_approvals(mentor_id, status, expires_at);

ALTER TABLE public.ai_task_approvals ENABLE ROW LEVEL SECURITY;

-- Drop any legacy permissive client write policies
DROP POLICY IF EXISTS "Mentors can view own task approvals" ON public.ai_task_approvals;
DROP POLICY IF EXISTS "Mentors can insert own task approvals" ON public.ai_task_approvals;
DROP POLICY IF EXISTS "Mentors can update own task approvals" ON public.ai_task_approvals;
DROP POLICY IF EXISTS "Mentors can delete own task approvals" ON public.ai_task_approvals;

CREATE POLICY "Mentors can view own task approvals"
    ON public.ai_task_approvals
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND (
                  (p.role = 'MENTOR' AND public.ai_task_approvals.mentor_id = auth.uid())
                  OR p.role = 'ADMIN'
              )
        )
    );

REVOKE INSERT, UPDATE, DELETE ON public.ai_task_approvals FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.ai_task_approvals TO authenticated;
GRANT ALL ON public.ai_task_approvals TO service_role;

-- ------------------------------------------------------------------------------
-- 2. Atomic Task Claim RPC (Single-Use Replay & Hash Protection)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_task_for_execution(
    p_task_id      TEXT,
    p_mentor_id    UUID,
    p_payload_hash TEXT
)
RETURNS public.ai_task_approvals
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_task public.ai_task_approvals%ROWTYPE;
BEGIN
    IF p_task_id IS NULL OR LENGTH(TRIM(p_task_id)) = 0 THEN
        RAISE EXCEPTION 'Task ID is required' USING ERRCODE = '22000';
    END IF;

    IF p_mentor_id IS NULL THEN
        RAISE EXCEPTION 'Mentor ID is required' USING ERRCODE = '22000';
    END IF;

    IF p_payload_hash IS NULL OR LENGTH(TRIM(p_payload_hash)) <> 64 THEN
        RAISE EXCEPTION 'Valid SHA-256 payload hash is required' USING ERRCODE = '22000';
    END IF;

    -- Atomic row-level lock and state transition
    UPDATE public.ai_task_approvals
    SET
        status      = 'EXECUTING',
        executed_at = NOW()
    WHERE
        task_id      = p_task_id
        AND mentor_id    = p_mentor_id
        AND status       = 'APPROVED'
        AND expires_at   > NOW()
        AND payload_hash = p_payload_hash
    RETURNING * INTO v_task;

    IF FOUND THEN
        RETURN v_task;
    END IF;

    -- Diagnose exact rejection reason
    SELECT * INTO v_task FROM public.ai_task_approvals WHERE task_id = p_task_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Task approval record "%" does not exist', p_task_id
            USING ERRCODE = 'P0002';
    END IF;

    IF v_task.mentor_id <> p_mentor_id THEN
        RAISE EXCEPTION 'Access denied: Task "%" does not belong to mentor %', p_task_id, p_mentor_id
            USING ERRCODE = '42501';
    END IF;

    IF v_task.status IN ('EXECUTING', 'COMPLETED') THEN
        RAISE EXCEPTION 'Replay attack prevented: Task "%" has already been executed (status: %)', p_task_id, v_task.status
            USING ERRCODE = '23505';
    END IF;

    IF v_task.status = 'REJECTED' THEN
        RAISE EXCEPTION 'Cannot execute rejected task "%"', p_task_id
            USING ERRCODE = '22000';
    END IF;

    IF v_task.status = 'PENDING_APPROVAL' THEN
        RAISE EXCEPTION 'Cannot execute task "%": Explicit mentor approval required prior to execution', p_task_id
            USING ERRCODE = '22000';
    END IF;

    IF v_task.expires_at <= NOW() THEN
        UPDATE public.ai_task_approvals
        SET status = 'EXPIRED'
        WHERE task_id = p_task_id AND status IN ('PENDING_APPROVAL', 'APPROVED');
        RAISE EXCEPTION 'Task approval expired: Task "%" approval window expired at %', p_task_id, v_task.expires_at
            USING ERRCODE = '22000';
    END IF;

    IF v_task.payload_hash <> p_payload_hash THEN
        UPDATE public.ai_task_approvals
        SET status = 'FAILED',
            error_message = 'Payload tamper detected: SHA-256 mismatch'
        WHERE task_id = p_task_id;
        RAISE EXCEPTION 'Security error: Payload tamper detected: Stored hash does not match execution payload'
            USING ERRCODE = '22000';
    END IF;

    RAISE EXCEPTION 'Cannot execute task "%": Current status is %', p_task_id, v_task.status
        USING ERRCODE = '22000';
END;
$$;

REVOKE ALL ON FUNCTION public.claim_task_for_execution(TEXT, UUID, TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_task_for_execution(TEXT, UUID, TEXT) TO service_role;

-- ------------------------------------------------------------------------------
-- 3. Distributed Per-Mentor Rate Limiting Table & RPC
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.mentor_notification_rate_limits (
    mentor_id     UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
    window_bucket TIMESTAMPTZ NOT NULL,
    request_count INT NOT NULL DEFAULT 1,
    PRIMARY KEY (mentor_id, window_bucket)
);

CREATE INDEX IF NOT EXISTS idx_mentor_notification_rate_limits_window
    ON public.mentor_notification_rate_limits(window_bucket);

ALTER TABLE public.mentor_notification_rate_limits ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Mentors can view own rate limits" ON public.mentor_notification_rate_limits;
CREATE POLICY "Mentors can view own rate limits"
    ON public.mentor_notification_rate_limits
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1 FROM public.profiles p
            WHERE p.id = auth.uid()
              AND (
                  (p.role = 'MENTOR' AND public.mentor_notification_rate_limits.mentor_id = auth.uid())
                  OR p.role = 'ADMIN'
              )
        )
    );

REVOKE INSERT, UPDATE, DELETE ON public.mentor_notification_rate_limits FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.mentor_notification_rate_limits TO authenticated;
GRANT ALL ON public.mentor_notification_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_and_increment_mentor_rate_limit(
    p_mentor_id      UUID,
    p_max_requests   INT DEFAULT 10,
    p_window_seconds INT DEFAULT 60
)
RETURNS TABLE (
    allowed       BOOLEAN,
    current_count INT,
    reset_at      TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_bucket TIMESTAMPTZ;
    v_count  INT;
    v_reset  TIMESTAMPTZ;
BEGIN
    IF p_mentor_id IS NULL THEN
        RAISE EXCEPTION 'Mentor ID is required' USING ERRCODE = '22000';
    END IF;

    IF p_max_requests IS NULL OR p_max_requests < 1 THEN
        RAISE EXCEPTION 'p_max_requests must be >= 1' USING ERRCODE = '22000';
    END IF;

    IF p_window_seconds IS NULL OR p_window_seconds < 1 THEN
        RAISE EXCEPTION 'p_window_seconds must be >= 1' USING ERRCODE = '22000';
    END IF;

    v_bucket := to_timestamp(floor(extract(epoch from NOW()) / p_window_seconds) * p_window_seconds);
    v_reset  := v_bucket + (p_window_seconds || ' seconds')::INTERVAL;

    -- Clean up expired rate limit buckets older than 10 minutes
    DELETE FROM public.mentor_notification_rate_limits
    WHERE window_bucket < NOW() - INTERVAL '10 minutes';

    INSERT INTO public.mentor_notification_rate_limits (mentor_id, window_bucket, request_count)
    VALUES (p_mentor_id, v_bucket, 1)
    ON CONFLICT (mentor_id, window_bucket)
    DO UPDATE SET request_count = public.mentor_notification_rate_limits.request_count + 1
    RETURNING public.mentor_notification_rate_limits.request_count INTO v_count;

    IF v_count > p_max_requests THEN
        RETURN QUERY SELECT FALSE, v_count, v_reset;
    ELSE
        RETURN QUERY SELECT TRUE, v_count, v_reset;
    END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.check_and_increment_mentor_rate_limit(UUID, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_mentor_rate_limit(UUID, INT, INT) TO service_role;

COMMIT;
