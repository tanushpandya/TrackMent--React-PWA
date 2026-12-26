import { ApiError } from '../lib/apiClient';

// Matches Studio lib/core/utils/error_sanitizer.dart

export function formatUserError(
  error: unknown,
  fallback = 'An unexpected error occurred. Please try again.'
): string {
  if (!error) return fallback;

  if (import.meta.env.DEV) {
    console.debug('[SecurityAudit/Error] Diagnostic details:', error);
  }

  if (error instanceof ApiError) {
    return error.userMessage;
  }

  const errObj = error as { code?: string; message?: string; status?: number } | null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const rawMessage =
    typeof error === 'string'
      ? error
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error);
  const message = rawMessage.toLowerCase();

  if (code === '23505') {
    if (message.includes('team_members')) return 'You are already a member of a team.';
    if (message.includes('faculty_code')) return 'This faculty code is already registered by another mentor.';
    if (message.includes('join_requests')) return 'You have already submitted a join request for this team.';
    if (message.includes('team_invitations')) return 'An invitation has already been sent to this student.';
    if (message.includes('team_code') || message.includes('teams_team_code_key')) {
      return 'Team code conflict. Please try creating the team again.';
    }
    if (message.includes('appointments')) return 'A meeting is already scheduled for that time slot.';
    if (
      message.includes('profiles_usn_key') ||
      (message.includes('usn') && (message.includes('key') || message.includes('unique')))
    ) {
      return 'This student ID is already registered to another student account.';
    }
    if (
      message.includes('profiles_email_key') ||
      (message.includes('email') && (message.includes('key') || message.includes('unique')))
    ) {
      return 'An account with this email address already exists.';
    }
    return 'A record with these details already exists.';
  }

  if (code === '42501') {
    return 'You do not have permission to perform this action.';
  }

  if (code === '23503') {
    return 'The referenced item or team no longer exists.';
  }

  if (code === '23514') {
    if (message.includes('chk_usn_format') || message.includes('usn')) {
      return 'Invalid student ID format. Please verify your institutional identifier.';
    }
    if (message.includes('chk_institution_email') || message.includes('email')) {
      return 'Only verified institutional email accounts are permitted.';
    }
    if (message.includes('chk_evaluation_configs_scope_key') || message.includes('scope_key')) {
      return 'Invalid evaluation scope key. Use "default", "SEM<1-8>", or "<BRANCH>_SEM<1-8>".';
    }
    if (message.includes('chk_role_attributes')) {
      return 'Please complete all required fields for your role.';
    }
    return 'Input does not meet requirements. Please verify the entered details.';
  }

  if (message.includes('verified faculty') || message.includes('faculty registry')) {
    return 'Your email was not found in the verified faculty registry. Please contact the administrator.';
  }
  if (message.includes('already registered to another student')) {
    return 'This student ID is already registered to another student account.';
  }
  if (message.includes('faculty / mentor accounts must use an official')) {
    return 'Faculty accounts must use an official institutional faculty email.';
  }
  if (message.includes('student accounts must use an')) {
    return 'Student accounts must use an official institutional student email.';
  }
  if (message.includes('decided democratically')) {
    return 'Team lead contributions are decided democratically by team members.';
  }
  if (message.includes('solo team leader')) {
    return 'You cannot perform this action while other members remain in the team.';
  }
  if (message.includes('only verified') || message.includes('verify your email')) {
    return 'Only verified accounts can update their student identifier. Please verify your email first.';
  }
  if (message.includes('usn is permanently bound') || message.includes('permanently bound')) {
    return 'Student identifier is locked after verification.';
  }

  // Auth messages
  if (message.includes('invalid login credentials') || message.includes('invalid grant')) {
    return 'Invalid email or password. Please try again.';
  }
  if (message.includes('user already registered')) {
    return 'An account with this email already exists.';
  }
  if (message.includes('password should be at least')) {
    return 'Password does not meet the minimum length requirement.';
  }
  if (message.includes('verify with google again') || message.includes('fresh login')) {
    return 'Recent Google verification required. Please verify your identity.';
  }
  if (message.includes('rate limit') || message.includes('too many requests')) {
    return 'Too many attempts. Please wait a minute and try again.';
  }
  if (message.includes('email not confirmed')) {
    return 'Please verify your institutional email address before continuing.';
  }

  if (message.includes('network') || message.includes('failed to fetch') || message.includes('connection')) {
    return 'Network connection issue. Please check your internet connection.';
  }
  if (message.includes('timeout')) {
    return 'The request timed out. Please try again.';
  }

  if (
    (code === 'P0001' || (rawMessage && typeof errObj?.message === 'string' && 'code' in (errObj || {}))) &&
    rawMessage.trim().length > 0 &&
    !/(sqlstate|pg_catalog|syntax error at or near|select\s+.*\s+from\s+)/i.test(rawMessage)
  ) {
    return rawMessage.trim();
  }

  if (
    error instanceof Error &&
    rawMessage &&
    !/(postgres|pg_|sql|relation "|column "|constraint "|violates )/i.test(rawMessage)
  ) {
    return rawMessage;
  }

  return fallback;
}
