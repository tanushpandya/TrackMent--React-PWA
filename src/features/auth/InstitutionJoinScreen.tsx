import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, CheckCircle2, KeyRound, LogOut, RefreshCw } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import {
  getAcademicTermLabel,
  matchesStudentId,
} from '../../types/institution';
import { formatUserError } from '../../utils/errorSanitizer';

export const InstitutionJoinScreen: React.FC = () => {
  const { user, status, joinInstitution, signOut } = useAuth();
  const { bootstrap, loadBootstrap } = useBootstrap();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [slugInput, setSlugInput] = useState(bootstrap.slug || '');
  const [inviteCode, setInviteCode] = useState('');
  const [studentIdValue, setStudentIdValue] = useState('');
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [section, setSection] = useState('A');
  const [semester, setSemester] = useState<number>(4);

  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [joinedSummary, setJoinedSummary] = useState<string | null>(null);

  useEffect(() => {
    if (bootstrap.slug && !slugInput) {
      setSlugInput(bootstrap.slug);
    }
  }, [bootstrap.slug, slugInput]);

  useEffect(() => {
    if (status === 'ready') {
      navigate('/student', { replace: true });
    } else if (status === 'newUser') {
      navigate('/onboarding/role', { replace: true });
    } else if (status === 'guest') {
      navigate('/login', { replace: true });
    }
  }, [status, navigate]);

  const handleLookupInstitution = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const cleaned = slugInput.trim().toLowerCase();
    if (!cleaned) {
      setErrorMsg('Enter your institution slug (for example, your-university) to load enrollment rules.');
      return;
    }
    setLookingUp(true);
    setErrorMsg(null);
    const found = await loadBootstrap({ slug: cleaned });
    setLookingUp(false);
    if (!found) {
      setErrorMsg(`No active institution found for slug "${cleaned}".`);
    }
  };

  const handleJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (bootstrap.onboardingMode === 'invite_code' && !inviteCode.trim()) {
      setErrorMsg('Enter the invitation code provided by your institution administrator.');
      return;
    }

    if (studentIdValue.trim() && !matchesStudentId(bootstrap.studentIdRegex, studentIdValue)) {
      setErrorMsg(`Enter a valid ${bootstrap.studentIdLabel} matching your institution format.`);
      return;
    }

    setSubmitting(true);
    try {
      const res = await joinInstitution({
        institutionId: bootstrap.id || undefined,
        slug: slugInput.trim().toLowerCase() || bootstrap.slug,
        inviteCode: inviteCode.trim() || undefined,
        studentIdValue: studentIdValue.trim() || undefined,
        fullName: fullName.trim() || undefined,
        department: department.trim() || undefined,
        section: section.trim() || undefined,
        semester,
      });
      setJoinedSummary(`Linked to ${res.name}. Preparing your workspace...`);
      showToast(`Joined ${res.name}`, 'success');
    } catch (err) {
      setErrorMsg(formatUserError(err, 'Unable to join institution. Please verify your details.'));
    } finally {
      setSubmitting(false);
    }
  };

  const termLabel = getAcademicTermLabel(bootstrap.academicTermType);

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--text-primary)] px-4 py-8 sm:py-12 flex items-center justify-center">
      <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 surface-card rounded-[14px] p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] flex items-center justify-center text-[var(--accent)]">
              <Building2 className="w-5 h-5" strokeWidth={1.6} />
            </div>
            <div>
              <h1 className="text-lg font-medium text-[var(--text-primary)] leading-snug">
                Connect your institution
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                Signed in as {user?.email || 'verified account'}
              </p>
            </div>
          </div>

          <form onSubmit={handleLookupInstitution} className="space-y-3">
            <label className="block text-xs font-medium text-[var(--text-secondary)]">
              Institution workspace slug
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={slugInput}
                onChange={(e) => setSlugInput(e.target.value)}
                placeholder="e.g. your-university"
                className="flex-1 h-10 px-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm text-[var(--text-primary)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/30"
              />
              <button
                type="submit"
                disabled={lookingUp}
                className="h-10 px-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-elevated)] transition-colors inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${lookingUp ? 'animate-spin' : ''}`} />
                <span>Load</span>
              </button>
            </div>
          </form>

          <div className="rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4 space-y-2">
            <div className="text-sm font-medium text-[var(--text-primary)]">
              {bootstrap.slug ? bootstrap.name : 'Select an institution workspace'}
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {!bootstrap.slug
                ? 'Enter your institution workspace slug above to load its enrollment rules, email domains, and ID format.'
                : bootstrap.onboardingMode === 'invite_code'
                  ? 'Enrollment mode: Invite code required. Obtain an institutional invite code from your department coordinator.'
                  : bootstrap.onboardingMode === 'preseeded_roster'
                    ? `Enrollment mode: Pre-seeded roster. Verify using your registered email or ${bootstrap.studentIdLabel}.`
                    : `Enrollment mode: Verified domain (${bootstrap.allowedEmailDomains.join(', ') || 'institution email'}). Confirm your details to join.`}
            </p>
          </div>

          <button
            type="button"
            onClick={() => void signOut()}
            className="text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] inline-flex items-center gap-1.5 min-h-[44px]"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Switch account or sign out</span>
          </button>
        </div>

        <form onSubmit={handleJoin} className="lg:col-span-7 surface-card rounded-[14px] p-6 space-y-4">
          <div className="space-y-1">
            <h2 className="text-base font-medium text-[var(--text-primary)]">
              Membership verification
            </h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Provide only the fields required by {bootstrap.name}.
            </p>
          </div>

          {errorMsg && (
            <div className="p-3 rounded-[8px] border border-red-500/25 bg-red-500/8 text-xs text-red-700 dark:text-red-300">
              {errorMsg}
            </div>
          )}

          {joinedSummary && (
            <div className="p-3 rounded-[8px] border border-emerald-500/25 bg-emerald-500/8 text-xs text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{joinedSummary}</span>
            </div>
          )}

          {bootstrap.onboardingMode === 'invite_code' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Institution invite code *
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Paste institution invite code"
                  required
                  className="w-full h-10 pl-9 pr-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm font-mono text-[var(--text-primary)]"
                />
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                {bootstrap.studentIdLabel} (if student)
              </label>
              <input
                type="text"
                value={studentIdValue}
                onChange={(e) => setStudentIdValue(e.target.value.toUpperCase())}
                placeholder={`Enter ${bootstrap.studentIdLabel}`}
                className="w-full h-10 px-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm font-mono text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Full name
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Your full name"
                className="w-full h-10 px-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm text-[var(--text-primary)]"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                Department / Branch
              </label>
              <input
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. CSE"
                className="w-full h-10 px-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm text-[var(--text-primary)]"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  Section
                </label>
                <input
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value.toUpperCase())}
                  placeholder="A"
                  maxLength={10}
                  className="w-full h-10 px-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm text-[var(--text-primary)]"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1">
                  {termLabel}
                </label>
                <select
                  value={semester}
                  onChange={(e) => setSemester(Number(e.target.value))}
                  className="w-full h-10 px-2.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] text-sm text-[var(--text-primary)]"
                >
                  {Array.from({ length: bootstrap.maxTerms || 8 }, (_, idx) => idx + 1).map((n) => (
                    <option key={n} value={n}>
                      {termLabel} {n}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-11 rounded-[8px] bg-[var(--accent)] text-white text-sm font-medium hover:opacity-95 active:scale-[0.97] transition-all disabled:opacity-50"
          >
            {submitting ? 'Verifying membership...' : `Join ${bootstrap.name}`}
          </button>
        </form>
      </div>
    </div>
  );
};
