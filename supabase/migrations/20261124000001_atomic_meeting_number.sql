-- Atomically assign sequential meeting_number per team on insert.
-- Uses a transaction-scoped advisory lock keyed by team_id to prevent
-- concurrent client inserts from colliding on the same meeting_number.

CREATE OR REPLACE FUNCTION public.assign_atomic_meeting_number()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.meeting_number IS NULL OR NEW.meeting_number <= 0 THEN
    PERFORM pg_advisory_xact_lock(NEW.team_id);
    SELECT COALESCE(MAX(meeting_number), 0) + 1
      INTO NEW.meeting_number
      FROM public.meeting_ledger
     WHERE team_id = NEW.team_id;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_assign_atomic_meeting_number ON public.meeting_ledger;
CREATE TRIGGER trg_assign_atomic_meeting_number
  BEFORE INSERT ON public.meeting_ledger
  FOR EACH ROW
  EXECUTE FUNCTION public.assign_atomic_meeting_number();
