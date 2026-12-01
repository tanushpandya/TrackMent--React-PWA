-- ==============================================================================
-- TRACKMENT SECURITY & SCALE HARDENING MIGRATION
-- Migration: 20261127000000_security_audit_phase2_hardening.sql
-- Purpose:
--   Phase 1 (Critical & High Security):
--     1. Drop unauthenticated admin helper RPCs & restore @rvce.edu.in email checks.
--     2. Harden verified_faculty allow-list & upsert_faculty_profile (no digit-less bypass).
--     3. Remove spoofable raw_user_meta_data->>'email_verified' trust & fix upsert_student_profile.
--     4. Scope OAuth step-up password-change trigger strictly to auth.uid()/NEW.id session.
--     5. Enforce unconditional atomic meeting_number assignment under advisory lock.
--     6. Harden 'team-reports' storage bucket/policies & validate update_team_reports JSONB.
--     7. Add lead_cancel_invitation policies, respond_lead_transfer membership check,
--        drop direct team_member_delete RLS policy, require request/code on claim_team_by_id,
--        and return cleanup storage paths with anonymized departure log in delete_user().
--     8. Remove fabricated fallback JWT in DB notification triggers & emit structured JSON.
--   Phase 2 (Scale & Realtime for 2,000+ Students):
--     9. Add bounded pagination (p_limit, p_offset) with backward-compatible DEFAULTS
--        to search_available_students, get_recruiting_teams, and get_team_directory.
--    10. Add composite/covering indexes & private realtime.messages authorization policy.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. DROP ADMIN HELPER RPCs & RESTORE STRICT @rvce.edu.in CONSTRAINTS
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.add_teacher(TEXT, TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_teacher(TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_teacher(TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_teacher(TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_teacher() CASCADE;

DROP FUNCTION IF EXISTS public.add_student(TEXT, TEXT, TEXT, TEXT, TEXT, INT) CASCADE;
DROP FUNCTION IF EXISTS public.add_student(TEXT, TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_student(TEXT, TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_student(TEXT, TEXT, TEXT) CASCADE;
DROP FUNCTION IF EXISTS public.add_student() CASCADE;

ALTER TABLE public.profiles
  DROP CONSTRAINT IF EXISTS chk_institution_email;
ALTER TABLE public.profiles
  ADD CONSTRAINT chk_institution_email
  CHECK (split_part(LOWER(email), '@', 2) = 'rvce.edu.in');

ALTER TABLE public.verified_faculty
  DROP CONSTRAINT IF EXISTS verified_faculty_email_check;
ALTER TABLE public.verified_faculty
  ADD CONSTRAINT verified_faculty_email_check
  CHECK (split_part(LOWER(email), '@', 2) = 'rvce.edu.in');

-- ------------------------------------------------------------------------------
-- 2. VERIFIED FACULTY ALLOW-LIST & MENTOR ONBOARDING HARDENING
-- ------------------------------------------------------------------------------
-- Preserve every existing mentor already onboarded before locking down enrollment.
INSERT INTO public.verified_faculty (email, full_name, department, faculty_code)
SELECT
  LOWER(TRIM(email)),
  full_name,
  department,
  faculty_code
FROM public.profiles
WHERE role = 'MENTOR'
  AND split_part(LOWER(TRIM(email)), '@', 2) = 'rvce.edu.in'
ON CONFLICT (email) DO NOTHING;

REVOKE INSERT, UPDATE, DELETE ON public.verified_faculty FROM anon, authenticated;

-- Strict allow-list check ONLY (removes digit-less local-part bypass).
CREATE OR REPLACE FUNCTION public.is_verified_faculty(p_email TEXT DEFAULT NULL)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_email TEXT := LOWER(TRIM(COALESCE(p_email, auth.jwt() ->> 'email', '')));
BEGIN
  IF v_email = '' OR split_part(v_email, '@', 2) <> 'rvce.edu.in' THEN
    RETURN FALSE;
  END IF;

  RETURN EXISTS (
    SELECT 1
    FROM public.verified_faculty vf
    WHERE LOWER(vf.email) = v_email
  );
END;
$$;
GRANT EXECUTE ON FUNCTION public.is_verified_faculty(TEXT) TO authenticated;

-- Never auto-insert unverified digit-less emails into verified_faculty.
CREATE OR REPLACE FUNCTION public.enforce_profile_email_role()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_email            TEXT := LOWER(TRIM(COALESCE(NEW.email, '')));
  v_local            TEXT := split_part(v_email, '@', 1);
  v_domain           TEXT := split_part(v_email, '@', 2);
  v_is_verified_prof BOOLEAN := FALSE;
BEGIN
  IF v_domain <> 'rvce.edu.in' OR v_local = '' THEN
    RAISE EXCEPTION 'Only @rvce.edu.in email addresses are permitted.';
  END IF;

  v_is_verified_prof := EXISTS (
    SELECT 1 FROM public.verified_faculty vf WHERE LOWER(vf.email) = v_email
  );

  IF NEW.role = 'MENTOR' OR v_is_verified_prof THEN
    IF NOT v_is_verified_prof AND NOT (TG_OP = 'UPDATE' AND OLD.role = 'MENTOR') THEN
      RAISE EXCEPTION 'Faculty email % is not registered in the verified_faculty allow-list.', v_email;
    END IF;
    NEW.role := 'MENTOR';
    NEW.usn := NULL;
    NEW.branch := NULL;
    NEW.section := NULL;
    NEW.semester := NULL;
  ELSE
    IF TG_OP = 'INSERT' THEN
      NEW.role := 'STUDENT';
    ELSIF TG_OP = 'UPDATE' AND NEW.role = 'MENTOR' AND OLD.role <> 'MENTOR' THEN
      RAISE EXCEPTION 'Student accounts cannot be assigned the MENTOR role.';
    END IF;
    NEW.faculty_code := NULL;
  END IF;

  NEW.email := v_email;
  RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT);
CREATE OR REPLACE FUNCTION public.upsert_faculty_profile(
  p_user_id      UUID,
  p_email        TEXT,
  p_full_name    TEXT,
  p_department   TEXT,
  p_faculty_code TEXT
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller         UUID := auth.uid();
  v_email          TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_full_name      TEXT := TRIM(COALESCE(p_full_name, ''));
  v_dept           TEXT := UPPER(TRIM(COALESCE(p_department, '')));
  v_fcode          TEXT := UPPER(TRIM(COALESCE(p_faculty_code, '')));
  v_auth_email     TEXT;
  v_confirmed_at   TIMESTAMPTZ;
  v_vf_record      public.verified_faculty%ROWTYPE;
  v_old_id         UUID;
  v_profile        public.profiles;
BEGIN
  IF v_caller IS NULL OR v_caller <> p_user_id THEN
    RAISE EXCEPTION 'Unauthorized: caller does not match target user ID.';
  END IF;

  SELECT LOWER(TRIM(email)), email_confirmed_at
  INTO v_auth_email, v_confirmed_at
  FROM auth.users
  WHERE id = v_caller;

  IF v_auth_email IS NULL OR v_auth_email <> v_email THEN
    RAISE EXCEPTION 'Unauthorized: email mismatch with authenticated user.';
  END IF;

  IF v_confirmed_at IS NULL THEN
    RAISE EXCEPTION 'Email address must be verified before faculty onboarding.';
  END IF;

  IF split_part(v_email, '@', 2) <> 'rvce.edu.in' OR split_part(v_email, '@', 1) = '' THEN
    RAISE EXCEPTION 'Only official @rvce.edu.in faculty emails are allowed.';
  END IF;

  SELECT * INTO v_vf_record
  FROM public.verified_faculty
  WHERE LOWER(email) = v_email;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Faculty email % is not registered in the verified_faculty allow-list.', v_email;
  END IF;

  v_dept := COALESCE(NULLIF(v_dept, ''), NULLIF(UPPER(TRIM(COALESCE(v_vf_record.department, ''))), ''));
  v_fcode := COALESCE(NULLIF(v_fcode, ''), NULLIF(UPPER(TRIM(COALESCE(v_vf_record.faculty_code, ''))), ''));

  IF v_fcode IS NULL OR v_dept IS NULL THEN
    RAISE EXCEPTION 'Faculty department and code are required.';
  END IF;

  SELECT id INTO v_old_id
  FROM public.profiles
  WHERE (LOWER(email) = v_email OR (faculty_code IS NOT NULL AND UPPER(faculty_code) = v_fcode))
    AND id <> p_user_id
  LIMIT 1;

  IF v_old_id IS NOT NULL THEN
    UPDATE public.teams SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.mentor_requests SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.appointments SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.feedback SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.team_evaluations SET evaluator_id = p_user_id WHERE evaluator_id = v_old_id;
    DELETE FROM public.profiles WHERE id = v_old_id;
  END IF;

  INSERT INTO public.profiles (
    id, email, full_name, role, usn, branch, section, semester,
    department, faculty_code, skills, interests
  )
  VALUES (
    p_user_id, v_email,
    COALESCE(NULLIF(v_full_name, ''), v_vf_record.full_name, 'Faculty'),
    'MENTOR', NULL, NULL, NULL, NULL,
    v_dept, v_fcode, '{}', '{}'
  )
  ON CONFLICT (id) DO UPDATE SET
    email        = EXCLUDED.email,
    full_name    = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    role         = 'MENTOR',
    usn          = NULL,
    branch       = NULL,
    section      = NULL,
    semester     = NULL,
    department   = EXCLUDED.department,
    faculty_code = EXCLUDED.faculty_code,
    updated_at   = NOW()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 3. REMOVE SPOOFABLE email_verified METADATA TRUST & FIX upsert_student_profile
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_protect_profile_identity()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller_role TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_is_verified BOOLEAN := FALSE;
BEGIN
  IF auth.uid() IS NULL AND (
    current_user IN ('postgres', 'supabase_auth_admin')
    OR v_caller_role = 'service_role'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT (u.email_confirmed_at IS NOT NULL)
  INTO v_is_verified
  FROM auth.users u
  WHERE u.id = NEW.id;

  IF NEW.email IS DISTINCT FROM OLD.email THEN
    RAISE EXCEPTION 'Unauthorized: email cannot be changed directly.';
  END IF;

  IF NEW.role IS DISTINCT FROM OLD.role THEN
    IF COALESCE(v_is_verified, FALSE) AND OLD.role = 'STUDENT' AND NEW.role IN ('STUDENT', 'TEAM_LEAD') THEN
      NULL;
    ELSE
      RAISE EXCEPTION 'Unauthorized: role cannot be escalated.';
    END IF;
  END IF;

  IF OLD.is_usn_locked AND NEW.usn IS DISTINCT FROM OLD.usn THEN
    RAISE EXCEPTION 'Unauthorized: locked USN cannot be changed.';
  END IF;

  IF NEW.faculty_code IS DISTINCT FROM OLD.faculty_code AND OLD.faculty_code IS NOT NULL THEN
    RAISE EXCEPTION 'Unauthorized: faculty_code is immutable once assigned.';
  END IF;

  IF NEW.usn IS NOT NULL AND NEW.usn <> '' THEN
    NEW.usn := UPPER(TRIM(NEW.usn));
    IF NEW.usn !~ '^(1R[VZ]|RVCE)[0-9]{2}[A-Z]{2,4}[0-9]{3}$' THEN
      RAISE EXCEPTION 'Invalid USN format: %', NEW.usn;
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP FUNCTION IF EXISTS public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[]);
CREATE OR REPLACE FUNCTION public.upsert_student_profile(
  p_user_id   UUID,
  p_email     TEXT,
  p_full_name TEXT,
  p_usn       TEXT,
  p_branch    TEXT,
  p_section   TEXT DEFAULT 'A',
  p_semester  INT DEFAULT 4,
  p_skills    TEXT[] DEFAULT '{}',
  p_interests TEXT[] DEFAULT '{}'
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller        UUID := auth.uid();
  v_email         TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_usn           TEXT := UPPER(TRIM(COALESCE(p_usn, '')));
  v_full_name     TEXT := TRIM(COALESCE(p_full_name, ''));
  v_branch        TEXT := TRIM(COALESCE(p_branch, ''));
  v_auth_email    TEXT;
  v_confirmed_at  TIMESTAMPTZ;
  v_old_id        UUID;
  v_old_profile   public.profiles%ROWTYPE;
  v_profile       public.profiles;
  v_target_role   TEXT := 'STUDENT';
  v_lock_usn      BOOLEAN := FALSE;
BEGIN
  IF v_caller IS NULL OR v_caller <> p_user_id THEN
    RAISE EXCEPTION 'Unauthorized: caller does not match target user ID.';
  END IF;

  SELECT LOWER(TRIM(email)), email_confirmed_at
  INTO v_auth_email, v_confirmed_at
  FROM auth.users
  WHERE id = v_caller;

  IF v_auth_email IS NULL OR v_auth_email <> v_email THEN
    RAISE EXCEPTION 'Unauthorized: email mismatch with authenticated user.';
  END IF;

  IF split_part(v_email, '@', 2) <> 'rvce.edu.in' OR split_part(v_email, '@', 1) = '' THEN
    RAISE EXCEPTION 'Only @rvce.edu.in student emails are permitted.';
  END IF;

  IF v_usn !~ '^(1R[VZ]|RVCE)[0-9]{2}[A-Z]{2,4}[0-9]{3}$' THEN
    RAISE EXCEPTION 'Invalid USN format: %', v_usn;
  END IF;

  SELECT * INTO v_old_profile
  FROM public.profiles
  WHERE (LOWER(email) = v_email OR UPPER(COALESCE(usn, '')) = v_usn)
    AND id <> p_user_id
  LIMIT 1;

  IF FOUND THEN
    IF NOT COALESCE(v_confirmed_at IS NOT NULL, FALSE) THEN
      RAISE EXCEPTION 'Verify your @rvce.edu.in email before linking an existing student account.';
    END IF;
    v_old_id := v_old_profile.id;
    v_target_role := CASE WHEN v_old_profile.role = 'TEAM_LEAD' THEN 'TEAM_LEAD' ELSE 'STUDENT' END;

    -- Free unique email/usn on legacy row temporarily to avoid conflict during FK migration.
    UPDATE public.profiles
    SET email = v_old_id::TEXT || '@migrating.rvce.edu.in',
        usn = NULL
    WHERE id = v_old_id;

    INSERT INTO public.profiles (
      id, email, full_name, role, usn, branch, section, semester,
      skills, interests, is_usn_locked
    )
    VALUES (
      p_user_id, v_email,
      COALESCE(NULLIF(v_full_name, ''), v_old_profile.full_name),
      v_target_role, v_usn,
      COALESCE(NULLIF(v_branch, ''), v_old_profile.branch),
      COALESCE(NULLIF(TRIM(COALESCE(p_section, '')), ''), v_old_profile.section, 'A'),
      COALESCE(p_semester, v_old_profile.semester, 4),
      COALESCE(p_skills, v_old_profile.skills, '{}'),
      COALESCE(p_interests, v_old_profile.interests, '{}'),
      COALESCE(v_old_profile.is_usn_locked, FALSE) OR (v_confirmed_at IS NOT NULL)
    )
    ON CONFLICT (id) DO UPDATE SET
      email        = EXCLUDED.email,
      full_name    = EXCLUDED.full_name,
      usn          = EXCLUDED.usn,
      branch       = EXCLUDED.branch,
      section      = EXCLUDED.section,
      semester     = EXCLUDED.semester,
      skills       = EXCLUDED.skills,
      interests    = EXCLUDED.interests,
      is_usn_locked = public.profiles.is_usn_locked OR EXCLUDED.is_usn_locked,
      updated_at   = NOW();

    -- Re-home all student FK references cleanly using actual schema tables/columns.
    UPDATE public.teams SET leader_id = p_user_id WHERE leader_id = v_old_id;
    UPDATE public.team_members SET user_id = p_user_id WHERE user_id = v_old_id;
    UPDATE public.team_invitations SET student_id = p_user_id WHERE student_id = v_old_id;
    UPDATE public.join_requests SET student_id = p_user_id WHERE student_id = v_old_id;
    UPDATE public.lead_transfer_requests SET from_user_id = p_user_id WHERE from_user_id = v_old_id;
    UPDATE public.lead_transfer_requests SET to_user_id = p_user_id WHERE to_user_id = v_old_id;
    UPDATE public.contributions SET author_id = p_user_id WHERE author_id = v_old_id;
    UPDATE public.contribution_reviews SET reviewer_id = p_user_id WHERE reviewer_id = v_old_id;
    UPDATE public.contribution_votes SET voter_id = p_user_id WHERE voter_id = v_old_id;
    UPDATE public.progress_history SET updated_by = p_user_id WHERE updated_by = v_old_id;
    UPDATE public.appointments SET requested_by = p_user_id WHERE requested_by = v_old_id;
    UPDATE public.meeting_attendance SET student_id = p_user_id WHERE student_id = v_old_id;
    UPDATE public.team_departures SET user_id = p_user_id WHERE user_id = v_old_id;
    UPDATE public.mentor_requests SET requested_by = p_user_id WHERE requested_by = v_old_id;

    DELETE FROM public.profiles WHERE id = v_old_id;
    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
    RETURN v_profile;
  END IF;

  v_lock_usn := (v_confirmed_at IS NOT NULL);

  INSERT INTO public.profiles (
    id, email, full_name, role, usn, branch, section, semester,
    skills, interests, is_usn_locked
  )
  VALUES (
    p_user_id, v_email,
    COALESCE(NULLIF(v_full_name, ''), 'Student'),
    'STUDENT', v_usn, v_branch,
    COALESCE(NULLIF(TRIM(COALESCE(p_section, '')), ''), 'A'),
    COALESCE(p_semester, 4),
    COALESCE(p_skills, '{}'),
    COALESCE(p_interests, '{}'),
    v_lock_usn
  )
  ON CONFLICT (id) DO UPDATE SET
    email        = EXCLUDED.email,
    full_name    = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    usn          = CASE
                     WHEN public.profiles.is_usn_locked AND public.profiles.usn IS NOT NULL THEN public.profiles.usn
                     ELSE EXCLUDED.usn
                   END,
    branch       = EXCLUDED.branch,
    section      = EXCLUDED.section,
    semester     = EXCLUDED.semester,
    skills       = EXCLUDED.skills,
    interests    = EXCLUDED.interests,
    is_usn_locked = public.profiles.is_usn_locked OR EXCLUDED.is_usn_locked,
    updated_at   = NOW()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[]) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. STEP-UP OAUTH PASSWORD-CHANGE TRIGGER SCOPED TO CALLER SESSION
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.trg_enforce_recent_oauth_for_password_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_target_uid      UUID := COALESCE(auth.uid(), NEW.id);
  v_has_fresh_oauth BOOLEAN := FALSE;
BEGIN
  -- Bypass only for admin/service operations without an active end-user context.
  IF auth.uid() IS NULL AND current_user NOT IN ('authenticated', 'supabase_auth_admin') THEN
    RETURN NEW;
  END IF;

  IF NEW.encrypted_password IS DISTINCT FROM OLD.encrypted_password THEN
    SELECT EXISTS (
      SELECT 1
      FROM auth.mfa_amr_claims c
      JOIN auth.sessions s ON s.id = c.session_id
      WHERE s.user_id = v_target_uid
        AND LOWER(c.authentication_method) = 'oauth'
        AND c.updated_at >= NOW() - INTERVAL '15 minutes'
    ) INTO v_has_fresh_oauth;

    IF NOT v_has_fresh_oauth THEN
      RAISE EXCEPTION 'Step-up re-authentication with Google OAuth in the last 15 minutes is required before setting or changing your password.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. ATOMIC MEETING NUMBER ASSIGNMENT (UNCONDITIONAL UNDER ADVISORY LOCK)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.assign_atomic_meeting_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(NEW.team_id);

  SELECT COALESCE(MAX(meeting_number), 0) + 1
  INTO NEW.meeting_number
  FROM public.meeting_ledger
  WHERE team_id = NEW.team_id;

  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. HARDENED STORAGE BUCKET, ANCHORED POLICIES, & update_team_reports VALIDATION
-- ------------------------------------------------------------------------------
UPDATE storage.buckets
SET file_size_limit = 10485760,
    allowed_mime_types = ARRAY['application/pdf']
WHERE id = 'team-reports';

DROP POLICY IF EXISTS "team reports leader upload" ON storage.objects;
CREATE POLICY "team reports leader upload"
ON storage.objects
FOR INSERT TO authenticated
WITH CHECK (
  bucket_id = 'team-reports'
  AND LOWER(storage.extension(name)) = 'pdf'
  AND (storage.foldername(name))[1] = 'reports'
  AND (storage.foldername(name))[2] ~ '^team_[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = (SUBSTRING((storage.foldername(name))[2] FROM '^team_([0-9]+)$'))::BIGINT
      AND t.leader_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "team reports leader update" ON storage.objects;
CREATE POLICY "team reports leader update"
ON storage.objects
FOR UPDATE TO authenticated
USING (
  bucket_id = 'team-reports'
  AND (storage.foldername(name))[1] = 'reports'
  AND (storage.foldername(name))[2] ~ '^team_[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = (SUBSTRING((storage.foldername(name))[2] FROM '^team_([0-9]+)$'))::BIGINT
      AND t.leader_id = auth.uid()
  )
)
WITH CHECK (
  bucket_id = 'team-reports'
  AND LOWER(storage.extension(name)) = 'pdf'
  AND (storage.foldername(name))[1] = 'reports'
  AND (storage.foldername(name))[2] ~ '^team_[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = (SUBSTRING((storage.foldername(name))[2] FROM '^team_([0-9]+)$'))::BIGINT
      AND t.leader_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "team reports leader delete" ON storage.objects;
CREATE POLICY "team reports leader delete"
ON storage.objects
FOR DELETE TO authenticated
USING (
  bucket_id = 'team-reports'
  AND (storage.foldername(name))[1] = 'reports'
  AND (storage.foldername(name))[2] ~ '^team_[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = (SUBSTRING((storage.foldername(name))[2] FROM '^team_([0-9]+)$'))::BIGINT
      AND t.leader_id = auth.uid()
  )
);

DROP POLICY IF EXISTS "team reports team and mentor read" ON storage.objects;
CREATE POLICY "team reports team and mentor read"
ON storage.objects
FOR SELECT TO authenticated
USING (
  bucket_id = 'team-reports'
  AND (storage.foldername(name))[1] = 'reports'
  AND (storage.foldername(name))[2] ~ '^team_[0-9]+$'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = (SUBSTRING((storage.foldername(name))[2] FROM '^team_([0-9]+)$'))::BIGINT
      AND (
        public.can_access_team(t.id)
        OR t.mentor_id = auth.uid()
        OR EXISTS (
          SELECT 1 FROM public.mentor_requests mr
          WHERE mr.team_id = t.id
            AND mr.mentor_id = auth.uid()
            AND mr.status = 'PENDING'
        )
      )
  )
);

CREATE OR REPLACE FUNCTION public.update_team_reports(
  p_team_id BIGINT,
  p_reports JSONB
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_leader        UUID;
  v_reports       JSONB := COALESCE(p_reports, '[]'::jsonb);
  v_item          JSONB;
  v_keys          TEXT[];
  v_expected_pfx  TEXT := 'reports/team_' || p_team_id::TEXT || '/';
  v_storage_path  TEXT;
  v_slot          TEXT;
  v_size_bytes    BIGINT;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT leader_id INTO v_leader
  FROM public.teams
  WHERE id = p_team_id;

  IF v_leader IS DISTINCT FROM v_uid THEN
    RAISE EXCEPTION 'Only the team leader can update team reports';
  END IF;

  IF jsonb_typeof(v_reports) <> 'array' THEN
    RAISE EXCEPTION 'Reports payload must be a JSON array';
  END IF;

  IF jsonb_array_length(v_reports) > 2 THEN
    RAISE EXCEPTION 'At most 2 team reports are allowed';
  END IF;

  IF octet_length(v_reports::TEXT) > 4096 THEN
    RAISE EXCEPTION 'Reports payload exceeds maximum allowed size (4 KB)';
  END IF;

  FOR v_item IN SELECT * FROM jsonb_array_elements(v_reports) LOOP
    IF jsonb_typeof(v_item) <> 'object' THEN
      RAISE EXCEPTION 'Each report entry must be a JSON object';
    END IF;

    SELECT ARRAY(SELECT jsonb_object_keys(v_item)) INTO v_keys;
    IF NOT (v_keys <@ ARRAY['slot', 'file_name', 'storage_path', 'file_size_bytes', 'description', 'uploaded_at', 'uploaded_by']) THEN
      RAISE EXCEPTION 'Report entry contains unsupported metadata keys';
    END IF;

    v_slot := COALESCE(v_item ->> 'slot', '');
    IF v_slot NOT IN ('primary', 'supplementary') THEN
      RAISE EXCEPTION 'Invalid report slot: %', v_slot;
    END IF;

    v_storage_path := COALESCE(v_item ->> 'storage_path', '');
    IF LEFT(v_storage_path, LENGTH(v_expected_pfx)) <> v_expected_pfx
       OR v_storage_path ~ '\.\.'
       OR LOWER(RIGHT(v_storage_path, 4)) <> '.pdf' THEN
      RAISE EXCEPTION 'Invalid report storage_path for team %', p_team_id;
    END IF;

    IF v_item ? 'file_size_bytes' AND v_item ->> 'file_size_bytes' IS NOT NULL THEN
      v_size_bytes := (v_item ->> 'file_size_bytes')::BIGINT;
      IF v_size_bytes <= 0 OR v_size_bytes > 10485760 THEN
        RAISE EXCEPTION 'Report file_size_bytes must be between 1 and 10485760 bytes';
      END IF;
    END IF;
  END LOOP;

  UPDATE public.teams
  SET reports = v_reports,
      updated_at = NOW()
  WHERE id = p_team_id;
END;
$$;
REVOKE ALL ON FUNCTION public.update_team_reports(BIGINT, JSONB) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_team_reports(BIGINT, JSONB) TO authenticated;

-- ------------------------------------------------------------------------------
-- 7. INVITATION, LEAD TRANSFER, TEAM MEMBER & CLAIM AUTHORIZATION + DELETE USER
-- ------------------------------------------------------------------------------
DROP POLICY IF EXISTS lead_cancel_invitation_update ON public.team_invitations;
CREATE POLICY lead_cancel_invitation_update
ON public.team_invitations
FOR UPDATE TO authenticated
USING (
  status = 'PENDING'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = team_invitations.team_id
      AND t.leader_id = auth.uid()
  )
)
WITH CHECK (
  status = 'CANCELLED'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = team_invitations.team_id
      AND t.leader_id = auth.uid()
  )
);

DROP POLICY IF EXISTS lead_cancel_invitation_delete ON public.team_invitations;
CREATE POLICY lead_cancel_invitation_delete
ON public.team_invitations
FOR DELETE TO authenticated
USING (
  status = 'PENDING'
  AND EXISTS (
    SELECT 1 FROM public.teams t
    WHERE t.id = team_invitations.team_id
      AND t.leader_id = auth.uid()
  )
);

-- Drop direct DELETE bypass on team_members so removals use leave_team() / remove_team_member().
DROP POLICY IF EXISTS team_member_delete ON public.team_members;

CREATE OR REPLACE FUNCTION public.respond_lead_transfer(
  p_request_id BIGINT,
  p_accept     BOOLEAN
) RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_req public.lead_transfer_requests%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT * INTO v_req
  FROM public.lead_transfer_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lead transfer request not found';
  END IF;

  IF v_req.to_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only the target team member can respond to this request';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.team_members tm
    WHERE tm.team_id = v_req.team_id
      AND tm.user_id = v_uid
  ) THEN
    RAISE EXCEPTION 'Target user is no longer an active member of this team';
  END IF;

  IF v_req.status <> 'PENDING' THEN
    RAISE EXCEPTION 'Request is already %', v_req.status;
  END IF;

  IF NOT p_accept THEN
    UPDATE public.lead_transfer_requests
    SET status = 'REJECTED', updated_at = NOW()
    WHERE id = p_request_id;
    RETURN;
  END IF;

  UPDATE public.lead_transfer_requests
  SET status = 'ACCEPTED', updated_at = NOW()
  WHERE id = p_request_id;

  UPDATE public.teams
  SET leader_id = v_req.to_user_id, updated_at = NOW()
  WHERE id = v_req.team_id;

  UPDATE public.profiles
  SET role = 'STUDENT', updated_at = NOW()
  WHERE id = v_req.from_user_id;

  UPDATE public.profiles
  SET role = 'TEAM_LEAD', updated_at = NOW()
  WHERE id = v_req.to_user_id;

  UPDATE public.lead_transfer_requests
  SET status = 'CANCELLED', updated_at = NOW()
  WHERE team_id = v_req.team_id AND status = 'PENDING' AND id <> p_request_id;
END;
$$;
GRANT EXECUTE ON FUNCTION public.respond_lead_transfer(BIGINT, BOOLEAN) TO authenticated;

-- Require either a PENDING mentor_request OR matching team_code to claim a team.
DROP FUNCTION IF EXISTS public.claim_team_by_id(BIGINT);
CREATE OR REPLACE FUNCTION public.claim_team_by_id(
  p_team_id   BIGINT,
  p_team_code TEXT DEFAULT NULL
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid               UUID := auth.uid();
  v_team_code         TEXT;
  v_current_mentor    UUID;
  v_has_pending_req   BOOLEAN := FALSE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = v_uid AND role = 'MENTOR') THEN
    RAISE EXCEPTION 'Only verified faculty mentors can claim teams';
  END IF;

  SELECT mentor_id, team_code
  INTO v_current_mentor, v_team_code
  FROM public.teams
  WHERE id = p_team_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Team not found';
  END IF;

  IF v_current_mentor IS NOT NULL THEN
    IF v_current_mentor = v_uid THEN
      RETURN TRUE;
    END IF;
    RAISE EXCEPTION 'Team already has an assigned mentor';
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM public.mentor_requests mr
    WHERE mr.team_id = p_team_id
      AND mr.mentor_id = v_uid
      AND mr.status = 'PENDING'
  ) INTO v_has_pending_req;

  IF NOT v_has_pending_req THEN
    IF NULLIF(TRIM(COALESCE(p_team_code, '')), '') IS NULL
       OR UPPER(TRIM(p_team_code)) <> UPPER(v_team_code) THEN
      RAISE EXCEPTION 'A pending mentor request from this team or a valid team code is required to claim the team';
    END IF;
  END IF;

  UPDATE public.teams
  SET mentor_id = v_uid, updated_at = NOW()
  WHERE id = p_team_id AND mentor_id IS NULL;

  UPDATE public.mentor_requests
  SET status = 'ACCEPTED', updated_at = NOW()
  WHERE team_id = p_team_id AND mentor_id = v_uid AND status = 'PENDING';

  RETURN FOUND;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_team_by_id(BIGINT, TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.claim_team_by_id(BIGINT, TEXT) TO authenticated;

-- Allow anonymized departure log rows to survive profile deletion.
ALTER TABLE public.team_departures ALTER COLUMN user_id DROP NOT NULL;
ALTER TABLE public.team_departures DROP CONSTRAINT IF EXISTS team_departures_user_id_fkey;
ALTER TABLE public.team_departures
  ADD CONSTRAINT team_departures_user_id_fkey
  FOREIGN KEY (user_id) REFERENCES public.profiles(id) ON DELETE SET NULL;

DROP FUNCTION IF EXISTS public.delete_user();
CREATE OR REPLACE FUNCTION public.delete_user()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_team_id       BIGINT;
  v_joined_at     TIMESTAMPTZ;
  v_contrib_count INT := 0;
  v_new_leader_id UUID;
  v_is_leader     BOOLEAN := FALSE;
  v_storage_paths JSONB := '[]'::jsonb;
  v_owned_paths   TEXT[] := '{}';
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  SELECT COALESCE(ARRAY_AGG(cf.storage_path), '{}')
  INTO v_owned_paths
  FROM public.contribution_files cf
  JOIN public.contributions c ON c.id = cf.contribution_id
  WHERE c.author_id = v_uid
    AND cf.storage_path IS NOT NULL;

  SELECT tm.team_id, tm.joined_at
  INTO v_team_id, v_joined_at
  FROM public.team_members tm
  WHERE tm.user_id = v_uid
  LIMIT 1;

  IF v_team_id IS NOT NULL THEN
    SELECT (leader_id = v_uid) INTO v_is_leader
    FROM public.teams
    WHERE id = v_team_id;

    SELECT COUNT(*) INTO v_contrib_count
    FROM public.contributions
    WHERE team_id = v_team_id AND author_id = v_uid;

    -- Record an anonymized departure audit log (no PII stored).
    INSERT INTO public.team_departures (
      team_id, user_id, full_name, usn, contributions_removed, joined_at
    )
    VALUES (
      v_team_id, NULL, 'Former Member', NULL, COALESCE(v_contrib_count, 0), v_joined_at
    );

    DELETE FROM public.contributions
    WHERE team_id = v_team_id AND author_id = v_uid;

    DELETE FROM public.team_members
    WHERE user_id = v_uid;

    IF v_is_leader THEN
      SELECT user_id INTO v_new_leader_id
      FROM public.team_members
      WHERE team_id = v_team_id
      ORDER BY joined_at ASC
      LIMIT 1;

      IF v_new_leader_id IS NOT NULL THEN
        UPDATE public.teams
        SET leader_id = v_new_leader_id, updated_at = NOW()
        WHERE id = v_team_id;

        UPDATE public.profiles
        SET role = 'TEAM_LEAD', updated_at = NOW()
        WHERE id = v_new_leader_id AND role = 'STUDENT';
      ELSE
        -- Collect report storage paths before dissolving the empty team.
        SELECT v_owned_paths || COALESCE(ARRAY(
          SELECT elem ->> 'storage_path'
          FROM public.teams t,
               jsonb_array_elements(COALESCE(t.reports, '[]'::jsonb)) elem
          WHERE t.id = v_team_id
            AND elem ->> 'storage_path' IS NOT NULL
        ), '{}')
        INTO v_owned_paths;

        DELETE FROM public.teams WHERE id = v_team_id;
      END IF;
    END IF;
  END IF;

  -- Unassign teams if this deleting user is a mentor.
  UPDATE public.teams SET mentor_id = NULL WHERE mentor_id = v_uid;

  DELETE FROM public.profiles WHERE id = v_uid;

  SELECT COALESCE(jsonb_agg(p), '[]'::jsonb)
  INTO v_storage_paths
  FROM unnest(v_owned_paths) p
  WHERE p IS NOT NULL AND p <> '';

  RETURN jsonb_build_object(
    'success', TRUE,
    'storage_paths', v_storage_paths
  );
END;
$$;
REVOKE ALL ON FUNCTION public.delete_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user() TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. DB NOTIFICATION TRIGGERS: NO HARDCODED FALLBACK JWT & STRUCTURED TEMPLATES
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.fn_notify_team_on_meet_me()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mentor_name  TEXT;
  v_team_name    TEXT;
  v_recipients   TEXT[];
  v_edge_url     TEXT;
  v_secret       TEXT;
BEGIN
  IF NEW.feedback_type <> 'MEET_ME' THEN
    RETURN NEW;
  END IF;

  SELECT full_name INTO v_mentor_name FROM public.profiles WHERE id = NEW.mentor_id;
  SELECT team_name INTO v_team_name FROM public.teams WHERE id = NEW.team_id;

  SELECT ARRAY_AGG(DISTINCT p.email)
  INTO v_recipients
  FROM public.team_members tm
  JOIN public.profiles p ON p.id = tm.user_id
  WHERE tm.team_id = NEW.team_id
    AND p.email IS NOT NULL;

  IF v_recipients IS NULL OR array_length(v_recipients, 1) IS NULL THEN
    RETURN NEW;
  END IF;

  v_edge_url := NULLIF(current_setting('app.settings.supabase_functions_url', true), '');
  IF v_edge_url IS NULL THEN
    v_edge_url := 'https://kthqxojqznwhbvxixqdb.supabase.co/functions/v1/send-team-notification';
  ELSE
    v_edge_url := RTRIM(v_edge_url, '/') || '/send-team-notification';
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'INTERNAL_WEBHOOK_SECRET'
  LIMIT 1;

  IF COALESCE(v_secret, '') = '' THEN
    v_secret := NULLIF(current_setting('app.settings.internal_webhook_secret', true), '');
  END IF;

  IF COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'fn_notify_team_on_meet_me skipped: INTERNAL_WEBHOOK_SECRET not configured';
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := v_edge_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    body := jsonb_build_object(
      'teamId', NEW.team_id,
      'recipients', to_jsonb(v_recipients),
      'template', 'MEET_ME',
      'mentorName', COALESCE(v_mentor_name, 'Your Mentor'),
      'teamName', COALESCE(v_team_name, 'Your Team'),
      'message', COALESCE(NEW.content, '')
    )
  );

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'fn_notify_team_on_meet_me failed silently: %', SQLERRM;
    RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.fn_notify_team_on_appointment_status()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mentor_name   TEXT;
  v_team_name     TEXT;
  v_recipients    TEXT[];
  v_edge_url      TEXT;
  v_secret        TEXT;
  v_scheduled_str TEXT;
BEGIN
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  IF NEW.status NOT IN ('CONFIRMED', 'RESCHEDULED', 'REJECTED', 'IN_MEETING') THEN
    RETURN NEW;
  END IF;

  SELECT full_name INTO v_mentor_name FROM public.profiles WHERE id = NEW.mentor_id;
  SELECT team_name INTO v_team_name FROM public.teams WHERE id = NEW.team_id;

  SELECT ARRAY_AGG(DISTINCT p.email)
  INTO v_recipients
  FROM public.team_members tm
  JOIN public.profiles p ON p.id = tm.user_id
  WHERE tm.team_id = NEW.team_id
    AND p.email IS NOT NULL;

  IF v_recipients IS NULL OR array_length(v_recipients, 1) IS NULL THEN
    RETURN NEW;
  END IF;

  v_scheduled_str := TO_CHAR(
    COALESCE(NEW.confirmed_slot, NEW.requested_slot) AT TIME ZONE 'Asia/Kolkata',
    'Mon DD, YYYY "at" HH12:MI AM "IST"'
  );

  v_edge_url := NULLIF(current_setting('app.settings.supabase_functions_url', true), '');
  IF v_edge_url IS NULL THEN
    v_edge_url := 'https://kthqxojqznwhbvxixqdb.supabase.co/functions/v1/send-team-notification';
  ELSE
    v_edge_url := RTRIM(v_edge_url, '/') || '/send-team-notification';
  END IF;

  SELECT decrypted_secret INTO v_secret
  FROM vault.decrypted_secrets
  WHERE name = 'INTERNAL_WEBHOOK_SECRET'
  LIMIT 1;

  IF COALESCE(v_secret, '') = '' THEN
    v_secret := NULLIF(current_setting('app.settings.internal_webhook_secret', true), '');
  END IF;

  IF COALESCE(v_secret, '') = '' THEN
    RAISE WARNING 'fn_notify_team_on_appointment_status skipped: INTERNAL_WEBHOOK_SECRET not configured';
    RETURN NEW;
  END IF;

  PERFORM net.http_post(
    url := v_edge_url,
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-webhook-secret', v_secret
    ),
    body := jsonb_build_object(
      'teamId', NEW.team_id,
      'recipients', to_jsonb(v_recipients),
      'template', 'APPOINTMENT_STATUS',
      'status', NEW.status,
      'mentorName', COALESCE(v_mentor_name, 'Your Mentor'),
      'teamName', COALESCE(v_team_name, 'Your Team'),
      'scheduledSlot', v_scheduled_str,
      'mentorNotes', COALESCE(NEW.mentor_notes, '')
    )
  );

  RETURN NEW;
EXCEPTION
  WHEN OTHERS THEN
    RAISE WARNING 'fn_notify_team_on_appointment_status failed silently: %', SQLERRM;
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 9. SCALE PAGINATION (BACKWARD-COMPATIBLE DEFAULTS FOR WEB & MOBILE) & INDEXES
-- ------------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS idx_team_members_user_id ON public.team_members(user_id);
CREATE INDEX IF NOT EXISTS idx_profiles_role_full_name ON public.profiles(role, full_name);

DROP FUNCTION IF EXISTS public.search_available_students(TEXT, TEXT, TEXT, INT);
CREATE OR REPLACE FUNCTION public.search_available_students(
  p_query    TEXT DEFAULT NULL,
  p_branch   TEXT DEFAULT NULL,
  p_section  TEXT DEFAULT NULL,
  p_semester INT DEFAULT NULL,
  p_limit    INT DEFAULT 50,
  p_offset   INT DEFAULT 0
)
RETURNS TABLE (
  id        UUID,
  full_name VARCHAR,
  usn       VARCHAR,
  email     VARCHAR,
  branch    VARCHAR,
  section   VARCHAR,
  semester  INT,
  skills    TEXT[],
  interests TEXT[]
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_limit  INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  RETURN QUERY
  SELECT
    p.id, p.full_name, p.usn, p.email,
    p.branch, p.section, p.semester,
    p.skills, p.interests
  FROM public.profiles p
  WHERE p.role = 'STUDENT'
    AND NOT EXISTS (
      SELECT 1 FROM public.team_members tm WHERE tm.user_id = p.id
    )
    AND (
      p_query IS NULL OR TRIM(p_query) = ''
      OR p.full_name ILIKE '%' || TRIM(p_query) || '%'
      OR p.usn       ILIKE '%' || TRIM(p_query) || '%'
    )
    AND (p_branch   IS NULL OR p_branch   = '' OR p.branch   = p_branch)
    AND (p_section  IS NULL OR p_section  = '' OR p.section  = p_section)
    AND (p_semester IS NULL OR p.semester = p_semester)
  ORDER BY p.full_name ASC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
GRANT EXECUTE ON FUNCTION public.search_available_students(TEXT, TEXT, TEXT, INT, INT, INT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_recruiting_teams();
CREATE OR REPLACE FUNCTION public.get_recruiting_teams(
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id             BIGINT,
  team_code      VARCHAR,
  team_name      VARCHAR,
  project_title  VARCHAR,
  leader_id      UUID,
  leader_name    VARCHAR,
  leader_usn     VARCHAR,
  leader_branch  VARCHAR,
  member_count   BIGINT,
  max_size       INT,
  mentor_id      UUID,
  created_at     TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_limit  INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  RETURN QUERY
  SELECT
    t.id,
    t.team_code,
    t.team_name,
    t.project_title,
    t.leader_id,
    lp.full_name AS leader_name,
    lp.usn       AS leader_usn,
    lp.branch    AS leader_branch,
    COUNT(tm.user_id) AS member_count,
    t.max_size,
    t.mentor_id,
    t.created_at
  FROM public.teams t
  JOIN public.profiles lp ON lp.id = t.leader_id
  LEFT JOIN public.team_members tm ON tm.team_id = t.id
  WHERE t.is_recruiting = TRUE
  GROUP BY t.id, t.team_code, t.team_name, t.project_title,
           t.leader_id, lp.full_name, lp.usn, lp.branch,
           t.max_size, t.mentor_id, t.created_at
  HAVING COUNT(tm.user_id) < t.max_size
  ORDER BY t.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_recruiting_teams(INT, INT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_team_directory();
CREATE OR REPLACE FUNCTION public.get_team_directory(
  p_limit  INT DEFAULT 100,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id            BIGINT,
  team_code     VARCHAR,
  team_name     VARCHAR,
  project_title VARCHAR,
  leader_id     UUID,
  leader_name   VARCHAR,
  leader_usn    VARCHAR,
  leader_branch VARCHAR,
  member_count  BIGINT,
  max_size      INT,
  mentor_id     UUID,
  mentor_name   VARCHAR,
  is_recruiting BOOLEAN,
  created_at    TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_limit  INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_offset INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  RETURN QUERY
  SELECT
    t.id,
    t.team_code,
    t.team_name,
    t.project_title,
    t.leader_id,
    lp.full_name  AS leader_name,
    lp.usn        AS leader_usn,
    lp.branch     AS leader_branch,
    COUNT(tm.user_id) AS member_count,
    t.max_size,
    t.mentor_id,
    mp.full_name  AS mentor_name,
    t.is_recruiting,
    t.created_at
  FROM public.teams t
  JOIN public.profiles lp ON lp.id = t.leader_id
  LEFT JOIN public.profiles mp ON mp.id = t.mentor_id
  LEFT JOIN public.team_members tm ON tm.team_id = t.id
  GROUP BY t.id, t.team_code, t.team_name, t.project_title,
           t.leader_id, lp.full_name, lp.usn, lp.branch,
           t.max_size, t.mentor_id, mp.full_name, t.is_recruiting, t.created_at
  ORDER BY t.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
GRANT EXECUTE ON FUNCTION public.get_team_directory(INT, INT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 10. PRIVATE REALTIME BROADCAST AUTHORIZATION FOR meeting_ack_team_<id>
-- ------------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'realtime' AND table_name = 'messages'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS "team members and mentor ack channel" ON realtime.messages';
    EXECUTE $policy$
      CREATE POLICY "team members and mentor ack channel"
      ON realtime.messages
      FOR ALL TO authenticated
      USING (
        (realtime.topic()) ~ '^meeting_ack_team_[0-9]+$'
        AND (
          public.can_access_team((SUBSTRING(realtime.topic() FROM '^meeting_ack_team_([0-9]+)$'))::BIGINT)
          OR public.is_team_mentor((SUBSTRING(realtime.topic() FROM '^meeting_ack_team_([0-9]+)$'))::BIGINT)
        )
      )
      WITH CHECK (
        (realtime.topic()) ~ '^meeting_ack_team_[0-9]+$'
        AND (
          public.can_access_team((SUBSTRING(realtime.topic() FROM '^meeting_ack_team_([0-9]+)$'))::BIGINT)
          OR public.is_team_mentor((SUBSTRING(realtime.topic() FROM '^meeting_ack_team_([0-9]+)$'))::BIGINT)
        )
      )
    $policy$;
  END IF;
EXCEPTION
  WHEN insufficient_privilege OR undefined_table OR undefined_function THEN
    RAISE NOTICE 'Skipped realtime.messages policy creation (insufficient privilege or unavailable in this environment): %', SQLERRM;
END $$;

COMMIT;
