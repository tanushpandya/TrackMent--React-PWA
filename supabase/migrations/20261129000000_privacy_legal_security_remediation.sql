-- ==============================================================================
-- TRACKMENT - PRIVACY, LEGAL & PRE-LAUNCH SECURITY REMEDIATION
-- Migration: 20261129000000_privacy_legal_security_remediation.sql
-- Description:
--   1. Reconciles missing columns (is_usn_locked, is_recruiting, max_size) &
--      adds privacy/age/terms/preference columns on profiles.
--   2. Enforces private storage buckets (project-proofs, team-reports) with
--      server-side size & MIME limits.
--   3. Fixes NO ACTION FK blockers on shared academic tables & preserves
--      CONFIRMED team contributions ('Former Team Member') on account deletion.
--   4. Fixes trg_protect_profile_identity BEFORE INSERT crash & trusted_update,
--      drops legacy 3-arg / 7-arg upsert_*_profile bypasses, and fixes
--      pre-seeded profile migration constraint crash.
--   5. Hardens search_available_students, get_recruiting_teams, and
--      get_team_directory (revokes PUBLIC/anon, strips emails & team_code,
--      masks peer USNs while preserving mentor USN lookup).
--   6. Tightens cross-team RLS, drops audit_logs_student_select leak, adds
--      controlled erasure redaction on audit_logs, and upgrades distributed
--      rate limiting with scope partitioning.
--   7. Adds content_reports, storage_cleanup_queue, execute_account_erasure,
--      updated delete_user, export_my_personal_data, and purge_expired_data.
-- ==============================================================================

BEGIN;

-- ------------------------------------------------------------------------------
-- 1. SCHEMA RECONCILIATION & PRIVACY / PREFERENCE COLUMNS
-- ------------------------------------------------------------------------------
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS is_usn_locked BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS privacy_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS terms_accepted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS age_or_guardian_verified BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS email_broadcasts_enabled BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS directory_discoverable BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE public.teams
  ADD COLUMN IF NOT EXISTS is_recruiting BOOLEAN NOT NULL DEFAULT TRUE,
  ADD COLUMN IF NOT EXISTS max_size INT NOT NULL DEFAULT 4;

-- Ensure both storage buckets exist and are strictly private with server limits
-- (Preserves 100% of existing uploaded files in both buckets)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'project-proofs',
  'project-proofs',
  false,
  36700160, -- 35 MB
  ARRAY[
    'application/pdf',
    'image/jpeg',
    'image/png',
    'video/mp4',
    'video/quicktime',
    'video/x-matroska',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'application/zip',
    'application/x-zip-compressed',
    'application/octet-stream'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'team-reports',
  'team-reports',
  false,
  10485760, -- 10 MB
  ARRAY['application/pdf', 'application/octet-stream']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

-- ------------------------------------------------------------------------------
-- 2. FOREIGN KEY REMEDIATION FOR ACCOUNT DELETION & SHARED TEAM DELIVERABLES
--    (Uses NOT VALID so existing college project / seeded rows are never rejected)
-- ------------------------------------------------------------------------------
-- Allow CONFIRMED contributions in multi-member teams to survive with NULL author_id
ALTER TABLE public.contributions ALTER COLUMN author_id DROP NOT NULL;
ALTER TABLE public.contributions DROP CONSTRAINT IF EXISTS contributions_author_id_fkey;
ALTER TABLE public.contributions
  ADD CONSTRAINT contributions_author_id_fkey
  FOREIGN KEY (author_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

-- Shared review / progress / appointment / feedback / evaluation FKs -> ON DELETE SET NULL
ALTER TABLE public.contribution_reviews ALTER COLUMN reviewer_id DROP NOT NULL;
ALTER TABLE public.contribution_reviews DROP CONSTRAINT IF EXISTS contribution_reviews_reviewer_id_fkey;
ALTER TABLE public.contribution_reviews
  ADD CONSTRAINT contribution_reviews_reviewer_id_fkey
  FOREIGN KEY (reviewer_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.progress_history ALTER COLUMN updated_by DROP NOT NULL;
ALTER TABLE public.progress_history DROP CONSTRAINT IF EXISTS progress_history_updated_by_fkey;
ALTER TABLE public.progress_history
  ADD CONSTRAINT progress_history_updated_by_fkey
  FOREIGN KEY (updated_by) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.appointments ALTER COLUMN requested_by DROP NOT NULL;
ALTER TABLE public.appointments ALTER COLUMN mentor_id DROP NOT NULL;
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_requested_by_fkey;
ALTER TABLE public.appointments DROP CONSTRAINT IF EXISTS appointments_mentor_id_fkey;
ALTER TABLE public.appointments
  ADD CONSTRAINT appointments_requested_by_fkey
  FOREIGN KEY (requested_by) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID,
  ADD CONSTRAINT appointments_mentor_id_fkey
  FOREIGN KEY (mentor_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.feedback ALTER COLUMN mentor_id DROP NOT NULL;
ALTER TABLE public.feedback DROP CONSTRAINT IF EXISTS feedback_mentor_id_fkey;
ALTER TABLE public.feedback
  ADD CONSTRAINT feedback_mentor_id_fkey
  FOREIGN KEY (mentor_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.team_evaluations ALTER COLUMN evaluator_id DROP NOT NULL;
ALTER TABLE public.team_evaluations DROP CONSTRAINT IF EXISTS team_evaluations_evaluator_id_fkey;
ALTER TABLE public.team_evaluations
  ADD CONSTRAINT team_evaluations_evaluator_id_fkey
  FOREIGN KEY (evaluator_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.teams DROP CONSTRAINT IF EXISTS teams_mentor_id_fkey;
ALTER TABLE public.teams
  ADD CONSTRAINT teams_mentor_id_fkey
  FOREIGN KEY (mentor_id) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE public.ai_task_approvals DROP CONSTRAINT IF EXISTS ai_task_approvals_approved_by_fkey;
ALTER TABLE public.ai_task_approvals DROP CONSTRAINT IF EXISTS ai_task_approvals_rejected_by_fkey;
ALTER TABLE public.ai_task_approvals
  ADD CONSTRAINT ai_task_approvals_approved_by_fkey
  FOREIGN KEY (approved_by) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID,
  ADD CONSTRAINT ai_task_approvals_rejected_by_fkey
  FOREIGN KEY (rejected_by) REFERENCES public.profiles(id) ON DELETE SET NULL NOT VALID;

-- Add explicit SET search_path to remaining SECURITY INVOKER trigger helpers
CREATE OR REPLACE FUNCTION public.trg_lock_contribution_team()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.team_id IS DISTINCT FROM OLD.team_id THEN
    RAISE EXCEPTION 'Contributions cannot be reassigned to another team.';
  END IF;
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. FIX PROFILE IDENTITY TRIGGER, ROLE TRANSITIONS & DROP LEGACY BYPASS RPCS
-- ------------------------------------------------------------------------------
-- Drop legacy 3-arg and 7-arg SECURITY DEFINER overloads (SEC-02)
DROP FUNCTION IF EXISTS public.upsert_faculty_profile(TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.upsert_student_profile(TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[]);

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
  -- Honor trusted server-side transitions (team creation, lead transfer, account erasure)
  IF current_setting('trackment.trusted_update', true) = 'true' THEN
    RETURN NEW;
  END IF;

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

  IF TG_OP = 'UPDATE' THEN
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

    IF COALESCE(OLD.is_usn_locked, FALSE) AND NEW.usn IS DISTINCT FROM OLD.usn THEN
      RAISE EXCEPTION 'Unauthorized: locked USN cannot be changed.';
    END IF;

    IF NEW.faculty_code IS DISTINCT FROM OLD.faculty_code AND OLD.faculty_code IS NOT NULL THEN
      RAISE EXCEPTION 'Unauthorized: faculty_code is immutable once assigned.';
    END IF;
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

-- Fix respond_lead_transfer to set trackment.trusted_update for role swaps
CREATE OR REPLACE FUNCTION public.respond_lead_transfer(
  p_request_id BIGINT,
  p_accept     BOOLEAN
)
RETURNS VOID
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

  PERFORM set_config('trackment.trusted_update', 'true', true);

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
REVOKE ALL ON FUNCTION public.respond_lead_transfer(BIGINT, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.respond_lead_transfer(BIGINT, BOOLEAN) TO authenticated;

-- Hardened upsert_faculty_profile (with optional consent & broadcast flags)
DROP FUNCTION IF EXISTS public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT);
DROP FUNCTION IF EXISTS public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.upsert_faculty_profile(
  p_user_id                  UUID,
  p_email                    TEXT,
  p_full_name                TEXT,
  p_department               TEXT,
  p_faculty_code             TEXT,
  p_privacy_accepted         BOOLEAN DEFAULT FALSE,
  p_email_broadcasts_enabled BOOLEAN DEFAULT TRUE
) RETURNS public.profiles
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_caller       UUID := auth.uid();
  v_email        TEXT := LOWER(TRIM(COALESCE(p_email, '')));
  v_full_name    TEXT := TRIM(COALESCE(p_full_name, ''));
  v_dept         TEXT := UPPER(TRIM(COALESCE(p_department, '')));
  v_fcode        TEXT := UPPER(TRIM(COALESCE(p_faculty_code, '')));
  v_auth_email   TEXT;
  v_confirmed_at TIMESTAMPTZ;
  v_vf_record    public.verified_faculty%ROWTYPE;
  v_old_id       UUID;
  v_profile      public.profiles;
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

  v_dept  := COALESCE(NULLIF(v_dept, ''), NULLIF(UPPER(TRIM(COALESCE(v_vf_record.department, ''))), ''));
  v_fcode := COALESCE(NULLIF(v_fcode, ''), NULLIF(UPPER(TRIM(COALESCE(v_vf_record.faculty_code, ''))), ''));

  IF v_fcode IS NULL OR v_dept IS NULL THEN
    RAISE EXCEPTION 'Faculty department and code are required.';
  END IF;

  PERFORM set_config('trackment.trusted_update', 'true', true);

  SELECT id INTO v_old_id
  FROM public.profiles
  WHERE (LOWER(email) = v_email OR (faculty_code IS NOT NULL AND UPPER(faculty_code) = v_fcode))
    AND id <> p_user_id
  LIMIT 1;

  IF v_old_id IS NOT NULL THEN
    UPDATE public.profiles
    SET email = 'migrating-' || SUBSTRING(REPLACE(v_old_id::TEXT, '-', '') FROM 1 FOR 16) || '@rvce.edu.in',
        faculty_code = 'MIG' || SUBSTRING(REPLACE(v_old_id::TEXT, '-', '') FROM 1 FOR 12)
    WHERE id = v_old_id;

    INSERT INTO public.profiles (
      id, email, full_name, role, department, faculty_code, skills, interests,
      privacy_accepted_at, terms_accepted_at, age_or_guardian_verified, email_broadcasts_enabled
    )
    VALUES (
      p_user_id, v_email,
      COALESCE(NULLIF(v_full_name, ''), v_vf_record.full_name, 'Faculty'),
      'MENTOR', v_dept, v_fcode, '{}', '{}',
      CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
      CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
      TRUE,
      COALESCE(p_email_broadcasts_enabled, TRUE)
    )
    ON CONFLICT (id) DO UPDATE SET
      email        = EXCLUDED.email,
      full_name    = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
      role         = 'MENTOR',
      department   = EXCLUDED.department,
      faculty_code = EXCLUDED.faculty_code,
      privacy_accepted_at = COALESCE(public.profiles.privacy_accepted_at, EXCLUDED.privacy_accepted_at),
      terms_accepted_at   = COALESCE(public.profiles.terms_accepted_at, EXCLUDED.terms_accepted_at),
      email_broadcasts_enabled = COALESCE(p_email_broadcasts_enabled, public.profiles.email_broadcasts_enabled),
      updated_at   = NOW();

    UPDATE public.teams SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.mentor_requests SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.appointments SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.feedback SET mentor_id = p_user_id WHERE mentor_id = v_old_id;
    UPDATE public.team_evaluations SET evaluator_id = p_user_id WHERE evaluator_id = v_old_id;
    UPDATE public.contribution_reviews SET reviewer_id = p_user_id WHERE reviewer_id = v_old_id;
    DELETE FROM public.profiles WHERE id = v_old_id;

    SELECT * INTO v_profile FROM public.profiles WHERE id = p_user_id;
    RETURN v_profile;
  END IF;

  INSERT INTO public.profiles (
    id, email, full_name, role, usn, branch, section, semester,
    department, faculty_code, skills, interests,
    privacy_accepted_at, terms_accepted_at, age_or_guardian_verified, email_broadcasts_enabled
  )
  VALUES (
    p_user_id, v_email,
    COALESCE(NULLIF(v_full_name, ''), v_vf_record.full_name, 'Faculty'),
    'MENTOR', NULL, NULL, NULL, NULL,
    v_dept, v_fcode, '{}', '{}',
    CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
    CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
    TRUE,
    COALESCE(p_email_broadcasts_enabled, TRUE)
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
    privacy_accepted_at = COALESCE(public.profiles.privacy_accepted_at, EXCLUDED.privacy_accepted_at),
    terms_accepted_at   = COALESCE(public.profiles.terms_accepted_at, EXCLUDED.terms_accepted_at),
    email_broadcasts_enabled = COALESCE(p_email_broadcasts_enabled, public.profiles.email_broadcasts_enabled),
    updated_at   = NOW()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_faculty_profile(UUID, TEXT, TEXT, TEXT, TEXT, BOOLEAN, BOOLEAN) TO authenticated;

-- Hardened upsert_student_profile (fixes @migrating.rvce.edu.in crash + stores consent/age/preferences)
DROP FUNCTION IF EXISTS public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[]);
DROP FUNCTION IF EXISTS public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[], BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN);
CREATE OR REPLACE FUNCTION public.upsert_student_profile(
  p_user_id                  UUID,
  p_email                    TEXT,
  p_full_name                TEXT,
  p_usn                      TEXT,
  p_branch                   TEXT,
  p_section                  TEXT DEFAULT 'A',
  p_semester                 INT DEFAULT 4,
  p_skills                   TEXT[] DEFAULT '{}',
  p_interests                TEXT[] DEFAULT '{}',
  p_privacy_accepted         BOOLEAN DEFAULT FALSE,
  p_age_verified             BOOLEAN DEFAULT FALSE,
  p_email_broadcasts_enabled BOOLEAN DEFAULT TRUE,
  p_directory_discoverable   BOOLEAN DEFAULT TRUE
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

  PERFORM set_config('trackment.trusted_update', 'true', true);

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

    -- Use constraint-compliant temporary @rvce.edu.in email and USN while re-homing FKs
    UPDATE public.profiles
    SET email = 'migrating-' || SUBSTRING(REPLACE(v_old_id::TEXT, '-', '') FROM 1 FOR 16) || '@rvce.edu.in',
        usn   = 'RVCE99ZZZ' || LPAD((ABS(HASHTEXT(v_old_id::TEXT)) % 1000)::TEXT, 3, '0')
    WHERE id = v_old_id;

    INSERT INTO public.profiles (
      id, email, full_name, role, usn, branch, section, semester,
      skills, interests, is_usn_locked,
      privacy_accepted_at, terms_accepted_at, age_or_guardian_verified,
      email_broadcasts_enabled, directory_discoverable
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
      COALESCE(v_old_profile.is_usn_locked, FALSE) OR (v_confirmed_at IS NOT NULL),
      CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE v_old_profile.privacy_accepted_at END,
      CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE v_old_profile.terms_accepted_at END,
      COALESCE(p_age_verified, FALSE) OR COALESCE(v_old_profile.age_or_guardian_verified, FALSE),
      COALESCE(p_email_broadcasts_enabled, v_old_profile.email_broadcasts_enabled, TRUE),
      COALESCE(p_directory_discoverable, v_old_profile.directory_discoverable, TRUE)
    )
    ON CONFLICT (id) DO UPDATE SET
      email         = EXCLUDED.email,
      full_name     = EXCLUDED.full_name,
      usn           = EXCLUDED.usn,
      branch        = EXCLUDED.branch,
      section       = EXCLUDED.section,
      semester      = EXCLUDED.semester,
      skills        = EXCLUDED.skills,
      interests     = EXCLUDED.interests,
      is_usn_locked = public.profiles.is_usn_locked OR EXCLUDED.is_usn_locked,
      privacy_accepted_at = COALESCE(public.profiles.privacy_accepted_at, EXCLUDED.privacy_accepted_at),
      terms_accepted_at   = COALESCE(public.profiles.terms_accepted_at, EXCLUDED.terms_accepted_at),
      age_or_guardian_verified = public.profiles.age_or_guardian_verified OR EXCLUDED.age_or_guardian_verified,
      email_broadcasts_enabled = EXCLUDED.email_broadcasts_enabled,
      directory_discoverable   = EXCLUDED.directory_discoverable,
      updated_at    = NOW();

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
    skills, interests, is_usn_locked,
    privacy_accepted_at, terms_accepted_at, age_or_guardian_verified,
    email_broadcasts_enabled, directory_discoverable
  )
  VALUES (
    p_user_id, v_email,
    COALESCE(NULLIF(v_full_name, ''), 'Student'),
    'STUDENT', v_usn, v_branch,
    COALESCE(NULLIF(TRIM(COALESCE(p_section, '')), ''), 'A'),
    COALESCE(p_semester, 4),
    COALESCE(p_skills, '{}'),
    COALESCE(p_interests, '{}'),
    v_lock_usn,
    CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
    CASE WHEN COALESCE(p_privacy_accepted, FALSE) THEN NOW() ELSE NULL END,
    COALESCE(p_age_verified, FALSE),
    COALESCE(p_email_broadcasts_enabled, TRUE),
    COALESCE(p_directory_discoverable, TRUE)
  )
  ON CONFLICT (id) DO UPDATE SET
    email         = EXCLUDED.email,
    full_name     = COALESCE(NULLIF(EXCLUDED.full_name, ''), public.profiles.full_name),
    usn           = CASE
                      WHEN public.profiles.is_usn_locked AND public.profiles.usn IS NOT NULL THEN public.profiles.usn
                      ELSE EXCLUDED.usn
                    END,
    branch        = EXCLUDED.branch,
    section       = EXCLUDED.section,
    semester      = EXCLUDED.semester,
    skills        = EXCLUDED.skills,
    interests     = EXCLUDED.interests,
    is_usn_locked = public.profiles.is_usn_locked OR EXCLUDED.is_usn_locked,
    privacy_accepted_at = COALESCE(public.profiles.privacy_accepted_at, EXCLUDED.privacy_accepted_at),
    terms_accepted_at   = COALESCE(public.profiles.terms_accepted_at, EXCLUDED.terms_accepted_at),
    age_or_guardian_verified = public.profiles.age_or_guardian_verified OR EXCLUDED.age_or_guardian_verified,
    email_broadcasts_enabled = COALESCE(p_email_broadcasts_enabled, public.profiles.email_broadcasts_enabled),
    directory_discoverable   = COALESCE(p_directory_discoverable, public.profiles.directory_discoverable),
    updated_at    = NOW()
  RETURNING * INTO v_profile;

  RETURN v_profile;
END;
$$;
REVOKE ALL ON FUNCTION public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[], BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_student_profile(UUID, TEXT, TEXT, TEXT, TEXT, TEXT, INT, TEXT[], TEXT[], BOOLEAN, BOOLEAN, BOOLEAN, BOOLEAN) TO authenticated;

-- ------------------------------------------------------------------------------
-- 4. HARDEN DIRECTORY RPCS (SEC-01: REVOKE ANON, MASK PII/TEAM_CODE, FIX OVERLOADS)
-- ------------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.search_available_students(TEXT);
DROP FUNCTION IF EXISTS public.search_available_students(TEXT, INT, TEXT);
DROP FUNCTION IF EXISTS public.search_available_students(TEXT, TEXT, TEXT, INT);
DROP FUNCTION IF EXISTS public.search_available_students(TEXT, TEXT, TEXT, INT, INT, INT);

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
  role      VARCHAR,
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
  v_uid     UUID := auth.uid();
  v_is_mntr BOOLEAN := FALSE;
  v_limit   INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset  INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF v_uid IS NULL OR NOT public.is_rvce_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_is_mntr := (public.current_user_role() = 'MENTOR');

  RETURN QUERY
  SELECT
    p.id,
    p.full_name,
    p.role,
    CASE
      WHEN v_is_mntr OR p.id = v_uid THEN p.usn
      WHEN p.usn IS NOT NULL AND LENGTH(p.usn) >= 6
        THEN (LEFT(p.usn, 3) || '****' || RIGHT(p.usn, 3))::VARCHAR
      ELSE NULL::VARCHAR
    END AS usn,
    ''::VARCHAR AS email,
    p.branch,
    p.section,
    p.semester,
    p.skills,
    p.interests
  FROM public.profiles p
  WHERE p.role = 'STUDENT'
    AND p.id <> v_uid
    AND COALESCE(p.directory_discoverable, TRUE) = TRUE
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
    AND (p_semester IS NULL OR p_semester = p_semester)
  ORDER BY p.full_name ASC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.search_available_students(TEXT, TEXT, TEXT, INT, INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_available_students(TEXT, TEXT, TEXT, INT, INT, INT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_recruiting_teams();
DROP FUNCTION IF EXISTS public.get_recruiting_teams(INT, INT);

CREATE OR REPLACE FUNCTION public.get_recruiting_teams(
  p_limit  INT DEFAULT 50,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id                   BIGINT,
  team_code            VARCHAR,
  team_name            VARCHAR,
  project_title        VARCHAR,
  project_gist         TEXT,
  abstract             TEXT,
  objectives           TEXT,
  theme                VARCHAR,
  branch               VARCHAR,
  leader_id            UUID,
  leader_name          VARCHAR,
  leader_usn           VARCHAR,
  leader_branch        VARCHAR,
  member_count         BIGINT,
  max_size             INT,
  mentor_id            UUID,
  current_progress_pct INT,
  is_recruiting        BOOLEAN,
  created_at           TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_is_mntr BOOLEAN := FALSE;
  v_limit   INT := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 100);
  v_offset  INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF v_uid IS NULL OR NOT public.is_rvce_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_is_mntr := (public.current_user_role() = 'MENTOR');

  RETURN QUERY
  SELECT
    t.id,
    CASE
      WHEN t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id)
        THEN t.team_code
      ELSE ''::VARCHAR
    END AS team_code,
    t.team_name,
    t.project_title,
    t.project_gist,
    t.abstract,
    t.objectives,
    t.theme,
    t.branch,
    t.leader_id,
    lp.full_name AS leader_name,
    CASE
      WHEN v_is_mntr OR t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id)
        THEN lp.usn
      WHEN lp.usn IS NOT NULL AND LENGTH(lp.usn) >= 6
        THEN (LEFT(lp.usn, 3) || '****' || RIGHT(lp.usn, 3))::VARCHAR
      ELSE NULL::VARCHAR
    END AS leader_usn,
    lp.branch AS leader_branch,
    COUNT(tm.user_id) AS member_count,
    t.max_size,
    t.mentor_id,
    t.current_progress_pct,
    t.is_recruiting,
    t.created_at,
    t.updated_at
  FROM public.teams t
  JOIN public.profiles lp ON lp.id = t.leader_id
  LEFT JOIN public.team_members tm ON tm.team_id = t.id
  WHERE COALESCE(t.is_recruiting, TRUE) = TRUE
  GROUP BY t.id, t.team_code, t.team_name, t.project_title, t.project_gist,
           t.abstract, t.objectives, t.theme, t.branch,
           t.leader_id, lp.full_name, lp.usn, lp.branch,
           t.max_size, t.mentor_id, t.current_progress_pct,
           t.is_recruiting, t.created_at, t.updated_at
  HAVING COUNT(tm.user_id) < COALESCE(t.max_size, 4)
  ORDER BY t.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.get_recruiting_teams(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_recruiting_teams(INT, INT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_team_directory();
DROP FUNCTION IF EXISTS public.get_team_directory(INT, INT);

CREATE OR REPLACE FUNCTION public.get_team_directory(
  p_limit  INT DEFAULT 100,
  p_offset INT DEFAULT 0
)
RETURNS TABLE (
  id                   BIGINT,
  team_code            VARCHAR,
  team_name            VARCHAR,
  project_title        VARCHAR,
  project_gist         TEXT,
  theme                VARCHAR,
  branch               VARCHAR,
  leader_id            UUID,
  leader_name          VARCHAR,
  leader_usn           VARCHAR,
  leader_email         VARCHAR,
  leader_branch        VARCHAR,
  member_count         BIGINT,
  max_size             INT,
  mentor_id            UUID,
  mentor_name          VARCHAR,
  current_progress_pct INT,
  is_recruiting        BOOLEAN,
  created_at           TIMESTAMPTZ,
  updated_at           TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid     UUID := auth.uid();
  v_is_mntr BOOLEAN := FALSE;
  v_limit   INT := LEAST(GREATEST(COALESCE(p_limit, 100), 1), 200);
  v_offset  INT := GREATEST(COALESCE(p_offset, 0), 0);
BEGIN
  IF v_uid IS NULL OR NOT public.is_rvce_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  v_is_mntr := (public.current_user_role() = 'MENTOR');

  RETURN QUERY
  SELECT
    t.id,
    CASE
      WHEN t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id)
        THEN t.team_code
      ELSE ''::VARCHAR
    END AS team_code,
    t.team_name,
    t.project_title,
    t.project_gist,
    t.theme,
    t.branch,
    t.leader_id,
    lp.full_name AS leader_name,
    CASE
      WHEN v_is_mntr OR t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id)
        THEN lp.usn
      WHEN lp.usn IS NOT NULL AND LENGTH(lp.usn) >= 6
        THEN (LEFT(lp.usn, 3) || '****' || RIGHT(lp.usn, 3))::VARCHAR
      ELSE NULL::VARCHAR
    END AS leader_usn,
    CASE
      WHEN t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id)
        THEN lp.email
      ELSE NULL::VARCHAR
    END AS leader_email,
    lp.branch AS leader_branch,
    COUNT(tm.user_id) AS member_count,
    t.max_size,
    t.mentor_id,
    mp.full_name AS mentor_name,
    t.current_progress_pct,
    t.is_recruiting,
    t.created_at,
    t.updated_at
  FROM public.teams t
  JOIN public.profiles lp ON lp.id = t.leader_id
  LEFT JOIN public.profiles mp ON mp.id = t.mentor_id
  LEFT JOIN public.team_members tm ON tm.team_id = t.id
  GROUP BY t.id, t.team_code, t.team_name, t.project_title, t.project_gist,
           t.theme, t.branch, t.leader_id, lp.full_name, lp.usn, lp.email,
           lp.branch, t.max_size, t.mentor_id, mp.full_name,
           t.current_progress_pct, t.is_recruiting, t.created_at, t.updated_at
  ORDER BY t.created_at DESC
  LIMIT v_limit
  OFFSET v_offset;
END;
$$;
REVOKE ALL ON FUNCTION public.get_team_directory(INT, INT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_team_directory(INT, INT) TO authenticated;

-- ------------------------------------------------------------------------------
-- 5. TIGHTEN CROSS-TEAM RLS, AUDIT LOGS & DISTRIBUTED SCOPED RATE LIMITING
-- ------------------------------------------------------------------------------
-- Scope mentor profile read to assigned teams, pending requests, or team leaders
DROP POLICY IF EXISTS mentor_read_assigned_students ON public.profiles;
CREATE POLICY mentor_read_assigned_students
  ON public.profiles
  FOR SELECT
  TO authenticated
  USING (
    public.current_user_role() = 'MENTOR'
    AND (
      EXISTS (
        SELECT 1
        FROM public.team_members tm
        JOIN public.teams t ON t.id = tm.team_id
        WHERE tm.user_id = public.profiles.id
          AND (
            t.mentor_id = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.mentor_requests mr
              WHERE mr.team_id = t.id
                AND mr.mentor_id = auth.uid()
                AND mr.status = 'PENDING'
            )
          )
      )
      OR EXISTS (
        SELECT 1 FROM public.teams t
        WHERE t.leader_id = public.profiles.id
          AND (
            t.mentor_id = auth.uid()
            OR EXISTS (
              SELECT 1 FROM public.mentor_requests mr
              WHERE mr.team_id = t.id
                AND mr.mentor_id = auth.uid()
                AND mr.status = 'PENDING'
            )
          )
      )
    )
  );

-- Require PENDING status on team_invitations for team_read
DROP POLICY IF EXISTS team_read ON public.teams;
CREATE POLICY team_read
  ON public.teams
  FOR SELECT
  TO authenticated
  USING (
    leader_id = auth.uid()
    OR mentor_id = auth.uid()
    OR public.is_team_member(id)
    OR EXISTS (
      SELECT 1 FROM public.mentor_requests mr
      WHERE mr.team_id = public.teams.id
        AND mr.mentor_id = auth.uid()
        AND mr.status = 'PENDING'
    )
    OR EXISTS (
      SELECT 1 FROM public.team_invitations ti
      WHERE ti.team_id = public.teams.id
        AND ti.student_id = auth.uid()
        AND ti.status = 'PENDING'
    )
  );

-- Harden mentor_requests INSERT & UPDATE policies
DROP POLICY IF EXISTS mentor_requests_insert ON public.mentor_requests;
CREATE POLICY mentor_requests_insert
  ON public.mentor_requests
  FOR INSERT
  TO authenticated
  WITH CHECK (
    public.is_team_leader(team_id)
    AND requested_by = auth.uid()
    AND status = 'PENDING'
  );

DROP POLICY IF EXISTS mentor_requests_update ON public.mentor_requests;
CREATE POLICY mentor_requests_update
  ON public.mentor_requests
  FOR UPDATE
  TO authenticated
  USING (
    mentor_id = auth.uid()
    OR (requested_by = auth.uid() AND status = 'PENDING')
  )
  WITH CHECK (
    (mentor_id = auth.uid() AND status IN ('ACCEPTED', 'REJECTED'))
    OR (requested_by = auth.uid() AND status = 'CANCELLED')
  );

REVOKE UPDATE ON public.mentor_requests FROM authenticated;
GRANT UPDATE (status, updated_at) ON public.mentor_requests TO authenticated;

REVOKE UPDATE ON public.lead_transfer_requests FROM authenticated;
GRANT UPDATE (status, updated_at) ON public.lead_transfer_requests TO authenticated;

-- Attach rvce_only restrictive guard to newer tables
DROP POLICY IF EXISTS rvce_only ON public.team_evaluations;
CREATE POLICY rvce_only ON public.team_evaluations
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

DROP POLICY IF EXISTS rvce_only ON public.mentor_requests;
CREATE POLICY rvce_only ON public.mentor_requests
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

DROP POLICY IF EXISTS rvce_only ON public.ai_task_approvals;
CREATE POLICY rvce_only ON public.ai_task_approvals
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

DROP POLICY IF EXISTS rvce_only ON public.mentor_notification_rate_limits;
CREATE POLICY rvce_only ON public.mentor_notification_rate_limits
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

DROP POLICY IF EXISTS rvce_only ON public.audit_logs;
CREATE POLICY rvce_only ON public.audit_logs
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

-- Audit logs: drop student leak policy & scope mentor select strictly to own actor_id
DROP POLICY IF EXISTS audit_logs_student_select ON public.audit_logs;
DROP POLICY IF EXISTS audit_logs_mentor_select ON public.audit_logs;
CREATE POLICY audit_logs_mentor_select
  ON public.audit_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.role = 'MENTOR'
    )
    AND actor_id = auth.uid()::TEXT
  );

-- Allow strictly controlled GDPR/DPDP PII scrubbing on audit_logs (never deletes rows)
CREATE OR REPLACE FUNCTION public.trg_enforce_audit_immutability()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'UPDATE'
     AND current_setting('trackment.audit_erasure_scrub', true) = 'true'
     AND NEW.id IS NOT DISTINCT FROM OLD.id
     AND NEW.created_at IS NOT DISTINCT FROM OLD.created_at
     AND NEW.actor_id IS NOT DISTINCT FROM OLD.actor_id
     AND NEW.action IS NOT DISTINCT FROM OLD.action
     AND NEW.capability_id IS NOT DISTINCT FROM OLD.capability_id
     AND NEW.outcome IS NOT DISTINCT FROM OLD.outcome
     AND NEW.actor_email = '[REDACTED]'
  THEN
    RETURN NEW;
  END IF;

  RAISE EXCEPTION 'Security Violation: Audit log entries are strictly immutable.';
END;
$$;

-- Scope-partitioned distributed rate limiter (SEC-07)
CREATE TABLE IF NOT EXISTS public.distributed_rate_limits (
  actor_key     TEXT NOT NULL,
  scope         TEXT NOT NULL,
  window_bucket TIMESTAMPTZ NOT NULL,
  request_count INT NOT NULL DEFAULT 1,
  PRIMARY KEY (actor_key, scope, window_bucket)
);

CREATE INDEX IF NOT EXISTS idx_distributed_rate_limits_window
  ON public.distributed_rate_limits(window_bucket);

ALTER TABLE public.distributed_rate_limits ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.distributed_rate_limits FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.distributed_rate_limits TO service_role;

CREATE OR REPLACE FUNCTION public.check_and_increment_rate_limit(
  p_actor_key      TEXT,
  p_scope          TEXT,
  p_max_requests   INT DEFAULT 20,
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
  IF COALESCE(TRIM(p_actor_key), '') = '' OR COALESCE(TRIM(p_scope), '') = '' THEN
    RAISE EXCEPTION 'actor_key and scope are required' USING ERRCODE = '22000';
  END IF;

  IF p_max_requests IS NULL OR p_max_requests < 1 OR p_window_seconds IS NULL OR p_window_seconds < 1 THEN
    RAISE EXCEPTION 'Invalid rate limit bounds' USING ERRCODE = '22000';
  END IF;

  v_bucket := to_timestamp(floor(extract(epoch from NOW()) / p_window_seconds) * p_window_seconds);
  v_reset  := v_bucket + (p_window_seconds || ' seconds')::INTERVAL;

  DELETE FROM public.distributed_rate_limits
  WHERE window_bucket < NOW() - INTERVAL '15 minutes';

  INSERT INTO public.distributed_rate_limits (actor_key, scope, window_bucket, request_count)
  VALUES (TRIM(p_actor_key), TRIM(p_scope), v_bucket, 1)
  ON CONFLICT (actor_key, scope, window_bucket)
  DO UPDATE SET request_count = public.distributed_rate_limits.request_count + 1
  RETURNING public.distributed_rate_limits.request_count INTO v_count;

  RETURN QUERY SELECT (v_count <= p_max_requests), v_count, v_reset;
END;
$$;
REVOKE ALL ON FUNCTION public.check_and_increment_rate_limit(TEXT, TEXT, INT, INT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.check_and_increment_rate_limit(TEXT, TEXT, INT, INT) TO service_role;

-- Fix fallback project ref in pg_net email triggers (cqpjehsbpjeqomwlshob)
CREATE OR REPLACE FUNCTION public.fn_notify_team_on_meet_me()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mentor_name TEXT;
  v_team_name   TEXT;
  v_recipients  TEXT[];
  v_edge_url    TEXT;
  v_secret      TEXT;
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
    v_edge_url := 'https://cqpjehsbpjeqomwlshob.supabase.co/functions/v1/send-team-notification';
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
    RAISE WARNING 'fn_notify_team_on_meet_me skipped: %', SQLERRM;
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
    v_edge_url := 'https://cqpjehsbpjeqomwlshob.supabase.co/functions/v1/send-team-notification';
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
    RAISE WARNING 'fn_notify_team_on_appointment_status skipped: %', SQLERRM;
    RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. USER CONTENT REPORTING (PRIV-07) & STORAGE CLEANUP OUTBOX (PRIV-01)
-- ------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.content_reports (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reporter_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  team_id     BIGINT REFERENCES public.teams(id) ON DELETE CASCADE,
  target_type VARCHAR(30) NOT NULL
              CHECK (target_type IN ('CONTRIBUTION', 'TEAM_REPORT', 'FEEDBACK', 'EXTERNAL_LINK')),
  target_ref  TEXT NOT NULL,
  reason      VARCHAR(50) NOT NULL
              CHECK (reason IN ('COPYRIGHT', 'INAPPROPRIATE', 'PLAGIARISM', 'PRIVACY_PII', 'MALICIOUS_LINK', 'OTHER')),
  details     TEXT,
  status      VARCHAR(20) NOT NULL DEFAULT 'OPEN'
              CHECK (status IN ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'DISMISSED')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

ALTER TABLE public.content_reports ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rvce_only ON public.content_reports;
CREATE POLICY rvce_only ON public.content_reports
  AS RESTRICTIVE FOR ALL TO authenticated
  USING (public.is_rvce_user()) WITH CHECK (public.is_rvce_user());

DROP POLICY IF EXISTS content_reports_insert ON public.content_reports;
CREATE POLICY content_reports_insert
  ON public.content_reports
  FOR INSERT
  TO authenticated
  WITH CHECK (
    reporter_id = auth.uid()
    AND (team_id IS NULL OR public.can_access_team(team_id))
  );

DROP POLICY IF EXISTS content_reports_select ON public.content_reports;
CREATE POLICY content_reports_select
  ON public.content_reports
  FOR SELECT
  TO authenticated
  USING (
    reporter_id = auth.uid()
    OR (team_id IS NOT NULL AND public.is_team_mentor(team_id))
  );

REVOKE UPDATE, DELETE ON public.content_reports FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.content_reports TO authenticated;
GRANT ALL ON public.content_reports TO service_role;

CREATE TABLE IF NOT EXISTS public.storage_cleanup_queue (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  bucket_id    TEXT NOT NULL,
  object_path  TEXT NOT NULL,
  queued_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  attempts     INT NOT NULL DEFAULT 0,
  last_error   TEXT
);

ALTER TABLE public.storage_cleanup_queue ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.storage_cleanup_queue FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.storage_cleanup_queue TO service_role;

-- ------------------------------------------------------------------------------
-- 7. PERSONAL DATA EXPORT & ATOMIC ACCOUNT ERASURE RPCS (BONUS PROMPT 5)
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.export_my_personal_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
STABLE
SET search_path = public
AS $$
DECLARE
  v_uid           UUID := auth.uid();
  v_profile       JSONB;
  v_teams         JSONB;
  v_memberships   JSONB;
  v_invitations   JSONB;
  v_join_requests JSONB;
  v_contributions JSONB;
  v_files         JSONB;
  v_reviews       JSONB;
  v_votes         JSONB;
  v_attendance    JSONB;
  v_evaluations   JSONB;
  v_appointments  JSONB;
  v_feedback      JSONB;
  v_mentor_reqs   JSONB;
  v_audit_events  JSONB;
BEGIN
  IF v_uid IS NULL OR NOT public.is_rvce_user() THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  SELECT to_jsonb(p.*) INTO v_profile
  FROM public.profiles p WHERE p.id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'team_id', tm.team_id,
    'joined_at', tm.joined_at
  )), '[]'::jsonb) INTO v_memberships
  FROM public.team_members tm WHERE tm.user_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', t.id,
    'team_name', t.team_name,
    'project_title', t.project_title,
    'theme', t.theme,
    'branch', t.branch,
    'current_progress_pct', t.current_progress_pct,
    'is_leader', (t.leader_id = v_uid),
    'is_mentor', (t.mentor_id = v_uid),
    'reports', COALESCE(t.reports, '[]'::jsonb)
  )), '[]'::jsonb) INTO v_teams
  FROM public.teams t
  WHERE t.leader_id = v_uid OR t.mentor_id = v_uid OR public.is_team_member(t.id);

  SELECT COALESCE(jsonb_agg(to_jsonb(ti.*)), '[]'::jsonb) INTO v_invitations
  FROM public.team_invitations ti WHERE ti.student_id = v_uid;

  SELECT COALESCE(jsonb_agg(to_jsonb(jr.*)), '[]'::jsonb) INTO v_join_requests
  FROM public.join_requests jr WHERE jr.student_id = v_uid;

  SELECT COALESCE(jsonb_agg(to_jsonb(c.*)), '[]'::jsonb) INTO v_contributions
  FROM public.contributions c WHERE c.author_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cf.id,
    'contribution_id', cf.contribution_id,
    'bucket', 'project-proofs',
    'storage_path', cf.storage_path,
    'file_name', cf.file_name,
    'file_type', cf.file_type,
    'file_size_bytes', cf.file_size_bytes,
    'created_at', cf.created_at
  )), '[]'::jsonb) INTO v_files
  FROM public.contribution_files cf
  JOIN public.contributions c ON c.id = cf.contribution_id
  WHERE c.author_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cr.id,
    'contribution_id', cr.contribution_id,
    'verdict', cr.verdict,
    'rejection_reason', cr.rejection_reason,
    'reviewed_at', cr.reviewed_at
  )), '[]'::jsonb) INTO v_reviews
  FROM public.contribution_reviews cr WHERE cr.reviewer_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', cv.id,
    'contribution_id', cv.contribution_id,
    'verdict', cv.verdict,
    'rejection_reason', cv.rejection_reason,
    'created_at', cv.created_at
  )), '[]'::jsonb) INTO v_votes
  FROM public.contribution_votes cv WHERE cv.voter_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'meeting_ledger_id', ma.meeting_ledger_id,
    'meeting_date', ml.meeting_date,
    'team_id', ml.team_id,
    'is_present', ma.is_present,
    'recorded_at', ma.created_at
  )), '[]'::jsonb) INTO v_attendance
  FROM public.meeting_attendance ma
  JOIN public.meeting_ledger ml ON ml.id = ma.meeting_ledger_id
  WHERE ma.student_id = v_uid;

  -- Project ONLY caller's own mark when marks are visible (or mentor's own authored evaluations)
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'id', te.id,
    'team_id', te.team_id,
    'phase_name', te.phase_name,
    'team_total_marks', te.total_marks,
    'max_marks', te.max_marks,
    'my_mark', te.member_marks -> (v_uid::TEXT),
    'remarks', te.remarks
  )), '[]'::jsonb) INTO v_evaluations
  FROM public.team_evaluations te
  WHERE te.phase_name <> '__MARKS_VISIBILITY__'
    AND (
      te.evaluator_id = v_uid
      OR (
        public.can_access_team(te.team_id)
        AND public.is_marks_visible(te.team_id)
      )
    );

  SELECT COALESCE(jsonb_agg(to_jsonb(a.*)), '[]'::jsonb) INTO v_appointments
  FROM public.appointments a
  WHERE a.requested_by = v_uid OR a.mentor_id = v_uid;

  SELECT COALESCE(jsonb_agg(to_jsonb(f.*)), '[]'::jsonb) INTO v_feedback
  FROM public.feedback f
  WHERE f.mentor_id = v_uid;

  SELECT COALESCE(jsonb_agg(to_jsonb(mr.*)), '[]'::jsonb) INTO v_mentor_reqs
  FROM public.mentor_requests mr
  WHERE mr.requested_by = v_uid OR mr.mentor_id = v_uid;

  SELECT COALESCE(jsonb_agg(jsonb_build_object(
    'created_at', al.created_at,
    'action', al.action,
    'capability_id', al.capability_id,
    'team_id', al.team_id,
    'outcome', al.outcome
  )), '[]'::jsonb) INTO v_audit_events
  FROM public.audit_logs al
  WHERE al.actor_id = v_uid::TEXT;

  RETURN jsonb_build_object(
    'exported_at', NOW(),
    'user_id', v_uid,
    'profile', v_profile,
    'team_memberships', v_memberships,
    'teams', v_teams,
    'team_invitations', v_invitations,
    'join_requests', v_join_requests,
    'contributions', v_contributions,
    'uploaded_files', v_files,
    'contribution_reviews_authored', v_reviews,
    'contribution_votes_cast', v_votes,
    'meeting_attendance', v_attendance,
    'evaluations', v_evaluations,
    'appointments', v_appointments,
    'mentor_feedback_authored', v_feedback,
    'mentor_requests', v_mentor_reqs,
    'security_audit_events', v_audit_events
  );
END;
$$;
REVOKE ALL ON FUNCTION public.export_my_personal_data() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.export_my_personal_data() TO authenticated;

-- Core atomic erasure helper (usable by delete-account Edge Function & delete_user fallback)
CREATE OR REPLACE FUNCTION public.execute_account_erasure(
  p_user_id          UUID,
  p_delete_auth_user BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_caller_role   TEXT := COALESCE(current_setting('request.jwt.claim.role', true), '');
  v_email         TEXT;
  v_full_name     TEXT;
  v_team_id       BIGINT;
  v_joined_at     TIMESTAMPTZ;
  v_member_count  INT := 0;
  v_contrib_count INT := 0;
  v_new_leader_id UUID;
  v_is_leader     BOOLEAN := FALSE;
  v_proof_paths   TEXT[] := '{}';
  v_report_paths  TEXT[] := '{}';
  v_path          TEXT;
BEGIN
  IF p_user_id IS NULL THEN
    RAISE EXCEPTION 'Target user ID is required';
  END IF;

  IF NOT (
    v_caller_role = 'service_role'
    OR current_user IN ('postgres', 'supabase_admin')
    OR auth.uid() = p_user_id
  ) THEN
    RAISE EXCEPTION 'Unauthorized account erasure request';
  END IF;

  PERFORM set_config('trackment.trusted_update', 'true', true);
  PERFORM set_config('trackment.trusted_contribution_status', 'true', true);
  PERFORM set_config('trackment.audit_erasure_scrub', 'true', true);

  SELECT COALESCE(p.email, u.email), COALESCE(p.full_name, 'TrackMent User')
  INTO v_email, v_full_name
  FROM auth.users u
  LEFT JOIN public.profiles p ON p.id = u.id
  WHERE u.id = p_user_id;

  SELECT tm.team_id, tm.joined_at
  INTO v_team_id, v_joined_at
  FROM public.team_members tm
  WHERE tm.user_id = p_user_id
  LIMIT 1;

  IF v_team_id IS NOT NULL THEN
    SELECT COUNT(*) INTO v_member_count
    FROM public.team_members
    WHERE team_id = v_team_id;

    SELECT (leader_id = p_user_id) INTO v_is_leader
    FROM public.teams
    WHERE id = v_team_id;

    IF v_member_count > 1 THEN
      -- Preserve CONFIRMED deliverables for remaining teammates as 'Former Team Member' (author_id = NULL)
      SELECT COALESCE(ARRAY_AGG(cf.storage_path), '{}')
      INTO v_proof_paths
      FROM public.contribution_files cf
      JOIN public.contributions c ON c.id = cf.contribution_id
      WHERE c.author_id = p_user_id
        AND c.status <> 'CONFIRMED'
        AND cf.storage_path IS NOT NULL;

      SELECT COUNT(*) INTO v_contrib_count
      FROM public.contributions
      WHERE team_id = v_team_id AND author_id = p_user_id AND status <> 'CONFIRMED';

      UPDATE public.contributions
      SET author_id = NULL, updated_at = NOW()
      WHERE team_id = v_team_id AND author_id = p_user_id AND status = 'CONFIRMED';

      DELETE FROM public.contributions
      WHERE team_id = v_team_id AND author_id = p_user_id AND status <> 'CONFIRMED';

      -- Strip deleted user's UUID from shared team reports metadata without deleting team PDFs
      UPDATE public.teams t
      SET reports = COALESCE((
        SELECT jsonb_agg(
          CASE
            WHEN (elem ->> 'uploaded_by') = p_user_id::TEXT
              THEN elem - 'uploaded_by'
            ELSE elem
          END
        )
        FROM jsonb_array_elements(COALESCE(t.reports, '[]'::jsonb)) elem
      ), '[]'::jsonb)
      WHERE t.id = v_team_id;
    ELSE
      -- Solo team being dissolved: purge all contribution proofs and team report PDFs
      SELECT COALESCE(ARRAY_AGG(cf.storage_path), '{}')
      INTO v_proof_paths
      FROM public.contribution_files cf
      JOIN public.contributions c ON c.id = cf.contribution_id
      WHERE c.author_id = p_user_id
        AND cf.storage_path IS NOT NULL;

      SELECT COALESCE(ARRAY(
        SELECT elem ->> 'storage_path'
        FROM public.teams t,
             jsonb_array_elements(COALESCE(t.reports, '[]'::jsonb)) elem
        WHERE t.id = v_team_id
          AND elem ->> 'storage_path' IS NOT NULL
      ), '{}')
      INTO v_report_paths;

      SELECT COUNT(*) INTO v_contrib_count
      FROM public.contributions
      WHERE team_id = v_team_id AND author_id = p_user_id;

      DELETE FROM public.contributions
      WHERE team_id = v_team_id AND author_id = p_user_id;
    END IF;

    INSERT INTO public.team_departures (
      team_id, user_id, full_name, usn, contributions_removed, joined_at
    )
    VALUES (
      v_team_id, NULL, 'Former Member', NULL, COALESCE(v_contrib_count, 0), COALESCE(v_joined_at, NOW())
    );

    DELETE FROM public.team_members WHERE user_id = p_user_id;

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
        DELETE FROM public.teams WHERE id = v_team_id;
      END IF;
    END IF;
  ELSE
    SELECT COALESCE(ARRAY_AGG(cf.storage_path), '{}')
    INTO v_proof_paths
    FROM public.contribution_files cf
    JOIN public.contributions c ON c.id = cf.contribution_id
    WHERE c.author_id = p_user_id
      AND cf.storage_path IS NOT NULL;

    DELETE FROM public.contributions WHERE author_id = p_user_id;
  END IF;

  -- Enqueue storage objects for guaranteed service_role S3 removal
  FOREACH v_path IN ARRAY v_proof_paths LOOP
    IF COALESCE(v_path, '') <> '' THEN
      INSERT INTO public.storage_cleanup_queue (bucket_id, object_path)
      VALUES ('project-proofs', v_path);
    END IF;
  END LOOP;

  FOREACH v_path IN ARRAY v_report_paths LOOP
    IF COALESCE(v_path, '') <> '' THEN
      INSERT INTO public.storage_cleanup_queue (bucket_id, object_path)
      VALUES ('team-reports', v_path);
    END IF;
  END LOOP;

  -- Scrub residual PII in historical departures, AI task approvals, appointments, and audit logs
  UPDATE public.team_departures
  SET full_name = 'Former Member', usn = NULL, user_id = NULL
  WHERE user_id = p_user_id;

  DELETE FROM public.ai_task_approvals
  WHERE student_id = p_user_id::TEXT;

  UPDATE public.appointments
  SET status = 'REJECTED',
      mentor_notes = COALESCE(mentor_notes, 'Cancelled due to account closure'),
      updated_at = NOW()
  WHERE (mentor_id = p_user_id OR (requested_by = p_user_id AND v_member_count <= 1))
    AND status IN ('REQUESTED', 'CONFIRMED', 'RESCHEDULED');

  UPDATE public.teams SET mentor_id = NULL WHERE mentor_id = p_user_id;

  UPDATE public.audit_logs
  SET actor_email = '[REDACTED]'
  WHERE actor_id = p_user_id::TEXT AND actor_email <> '[REDACTED]';

  DELETE FROM public.profiles WHERE id = p_user_id;

  IF p_delete_auth_user THEN
    DELETE FROM auth.users WHERE id = p_user_id;
  END IF;

  RETURN jsonb_build_object(
    'success', TRUE,
    'email', v_email,
    'full_name', v_full_name,
    'proof_paths', to_jsonb(v_proof_paths),
    'report_paths', to_jsonb(v_report_paths),
    'storage_paths', to_jsonb(v_proof_paths || v_report_paths)
  );
END;
$$;
REVOKE ALL ON FUNCTION public.execute_account_erasure(UUID, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_account_erasure(UUID, BOOLEAN) TO service_role;

-- Update authenticated fallback RPC delete_user() to perform full erasure including auth.users
CREATE OR REPLACE FUNCTION public.delete_user()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
  v_uid UUID := auth.uid();
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Not authenticated';
  END IF;

  RETURN public.execute_account_erasure(v_uid, TRUE);
END;
$$;
REVOKE ALL ON FUNCTION public.delete_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_user() TO authenticated;

-- ------------------------------------------------------------------------------
-- 8. NON-DESTRUCTIVE HOUSEKEEPING RPC (PRESERVES ALL COLLEGE PROJECT DATA)
-- ------------------------------------------------------------------------------
-- Cleans up only transient expired rate-limit window counters (> 15 minutes old).
-- Never deletes contributions, AI task approvals, teams, profiles, or audit logs.
CREATE OR REPLACE FUNCTION public.purge_expired_data()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_deleted_rate_buckets INT := 0;
BEGIN
  WITH del_rl AS (
    DELETE FROM public.distributed_rate_limits
    WHERE window_bucket < NOW() - INTERVAL '15 minutes'
    RETURNING 1
  )
  SELECT COUNT(*) INTO v_deleted_rate_buckets FROM del_rl;

  RETURN jsonb_build_object(
    'purged_expired_rate_limit_buckets', v_deleted_rate_buckets,
    'project_records_preserved', TRUE
  );
END;
$$;
REVOKE ALL ON FUNCTION public.purge_expired_data() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.purge_expired_data() TO service_role;

COMMIT;
