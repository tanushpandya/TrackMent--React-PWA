import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { AuthService } from '../../services/auth.service';
import { AppCard } from '../../components/common/AppCard';
import { ProgressButton, TactileSwitch } from '../../components/common/MotionPrimitives';
import { PermissionDeniedNotice } from '../../components/common/StateViews';
import { parseStudentEmail } from '../../utils/emailRole';
import { formatUserError } from '../../utils/errorSanitizer';
import { BrowserNotificationService } from '../../utils/notifications';
import { getAcademicTermLabel, matchesStudentId } from '../../types/institution';

const BRANCHES = [
  'CSE',
  'ISE',
  'ECE',
  'EEE',
  'ME',
  'CV',
  'AIML',
  'BT',
  'CHEM',
  'IEM',
  'ETE',
  'CD',
  'CY',
];
const SECTIONS = ['A', 'B', 'C', 'D', 'E', 'F'];

export const StudentProfileScreen: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { bootstrap } = useBootstrap();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const emailInfo = parseStudentEmail(user?.email);
  const supportsRvcePrefixes =
    bootstrap.slug === 'rvce' || bootstrap.studentIdRegex.includes('1R');
  const termLabel = getAcademicTermLabel(bootstrap.academicTermType);
  const availableTerms = Array.from(
    { length: Math.max(1, bootstrap.maxTerms || 8) },
    (_, i) => i + 1
  );

  const [fullName, setFullName] = useState(
    profile?.fullName ||
      (user?.user_metadata?.full_name as string) ||
      (user?.user_metadata?.name as string) ||
      user?.email?.split('@')[0] ||
      ''
  );
  const [usnFormat, setUsnFormat] = useState<'1RV' | 'RVCE'>(() => {
    if (profile?.usn?.startsWith('RVCE')) return 'RVCE';
    return '1RV';
  });
  const [usn, setUsn] = useState(profile?.usn || emailInfo?.usnPrefix || '');
  const [branch, setBranch] = useState(profile?.branch || emailInfo?.branchLabel || 'CSE');
  const [section, setSection] = useState(profile?.section || 'A');
  const [semester, setSemester] = useState<number>(profile?.semester || 6);
  const [skills, setSkills] = useState<string[]>(profile?.skills || []);
  const [skillInput, setSkillInput] = useState('');
  const [interests, setInterests] = useState<string[]>(profile?.interests || []);
  const [interestInput, setInterestInput] = useState('');
  const [privacyAccepted, setPrivacyAccepted] = useState(Boolean(profile?.privacyAccepted));
  const [ageVerified, setAgeVerified] = useState(Boolean(profile?.ageOrGuardianVerified));
  const [directoryDiscoverable, setDirectoryDiscoverable] = useState(
    profile?.directoryDiscoverable ?? true
  );
  const [emailBroadcastsEnabled, setEmailBroadcastsEnabled] = useState(
    profile?.emailBroadcastsEnabled ?? true
  );
  const [browserAlertsOptIn, setBrowserAlertsOptIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [usnTouched, setUsnTouched] = useState(false);
  const [notifPermissionDenied, setNotifPermissionDenied] = useState(false);

  const cleanUsnDraft = usn.trim().toUpperCase();
  const usnInlineError = (() => {
    if (!usnTouched) return null;
    if (!cleanUsnDraft) return `Enter your ${bootstrap.studentIdLabel}.`;
    if (!matchesStudentId(bootstrap.studentIdRegex, cleanUsnDraft)) {
      return `Format does not match ${bootstrap.name} (${bootstrap.studentIdLabel}).`;
    }
    return null;
  })();

  const handleUsnFormatChange = (fmt: '1RV' | 'RVCE') => {
    setUsnFormat(fmt);
    const trimmed = usn.trim().toUpperCase();
    if (fmt === 'RVCE' && trimmed.startsWith('1RV')) {
      setUsn(`RVCE${trimmed.slice(3)}`);
    } else if (fmt === '1RV' && trimmed.startsWith('RVCE')) {
      setUsn(`1RV${trimmed.slice(4)}`);
    } else if (!trimmed && emailInfo) {
      setUsn(fmt === 'RVCE' ? emailInfo.rvcePrefix : emailInfo.usnPrefix);
    }
  };

  const addSkill = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();
    const clean = skillInput.trim();
    if (clean && !skills.includes(clean)) {
      setSkills([...skills, clean]);
      setSkillInput('');
    }
  };

  const removeSkill = (tag: string) => {
    setSkills(skills.filter((s) => s !== tag));
  };

  const addInterest = (e: React.KeyboardEvent | React.MouseEvent) => {
    if ('key' in e && e.key !== 'Enter') return;
    e.preventDefault();
    const clean = interestInput.trim();
    if (clean && !interests.includes(clean)) {
      setInterests([...interests, clean]);
      setInterestInput('');
    }
  };

  const removeInterest = (tag: string) => {
    setInterests(interests.filter((i) => i !== tag));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUsnTouched(true);
    const cleanUsn = usn.trim().toUpperCase();

    if (!cleanUsn) {
      setErrorMsg(`${bootstrap.studentIdLabel} is required.`);
      return;
    }

    if (!matchesStudentId(bootstrap.studentIdRegex, cleanUsn)) {
      setErrorMsg(`Invalid ${bootstrap.studentIdLabel} format for ${bootstrap.name}.`);
      return;
    }

    if (!privacyAccepted) {
      setErrorMsg('Please accept the Privacy Policy and Terms of Service to continue.');
      return;
    }
    if (!ageVerified) {
      setErrorMsg(
        `Please confirm that you are 18+ or have parent/guardian authorization as an enrolled ${bootstrap.name} student.`
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      if (browserAlertsOptIn) {
        const perm = await BrowserNotificationService.requestPermission();
        if (perm === 'denied') {
          setNotifPermissionDenied(true);
        }
      }
      if (profile) {
        await AuthService.saveProfile({
          id: profile.id,
          fullName,
          usn: cleanUsn,
          branch,
          section,
          semester,
          skills,
          interests,
          privacyAccepted,
          ageOrGuardianVerified: ageVerified,
          directoryDiscoverable,
          emailBroadcastsEnabled,
        });
      } else {
        await AuthService.createStudentProfile({
          fullName,
          usn: cleanUsn,
          branch,
          section,
          semester,
          skills,
          interests,
          privacyAccepted,
          ageOrGuardianVerified: ageVerified,
          directoryDiscoverable,
          emailBroadcastsEnabled,
        });
      }

      await refreshProfile();
      showToast('Profile saved successfully.', 'success');
      navigate('/team-formation/before-team');
    } catch (err: any) {
      setErrorMsg(formatUserError(err, 'Failed to save student profile.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        maxWidth: 680,
        margin: '40px auto',
        padding: '0 16px',
        animation: 'pageIn 0.3s ease both',
      }}
    >
      <AppCard
        title="Student Profile Onboarding"
        subtitle="Complete your academic details to get matched with project teams and faculty mentors."
      >
        {errorMsg && (
          <div
            key={errorMsg}
            role="alert"
            className="error-shake rounded-[10px] p-3.5 text-[13px] mb-5 bg-[var(--status-danger-bg)] text-[var(--status-danger-text)] border border-[var(--border-subtle)]"
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="full-name">
              Full Name
            </label>
            <input
              id="full-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="form-input"
              placeholder="e.g. Alex Morgan"
            />
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
              gap: 16,
            }}
          >
            <div className="form-group">
              <label className="form-label" htmlFor="usn">
                {bootstrap.studentIdLabel}
              </label>
              {supportsRvcePrefixes && (
                <div style={{ display: 'flex', gap: 6, marginBottom: 8 }}>
                  {(['1RV', 'RVCE'] as const).map((fmt) => (
                    <button
                      key={fmt}
                      type="button"
                      onClick={() => handleUsnFormatChange(fmt)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: 6,
                        border: usnFormat === fmt ? '1px solid var(--accent)' : '1px solid var(--border-subtle)',
                        background: usnFormat === fmt ? 'var(--surface-subtle)' : 'var(--surface-elevated)',
                        color: usnFormat === fmt ? 'var(--accent)' : 'var(--text-secondary)',
                        fontSize: 11.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {fmt === '1RV' ? '1RV... (VTU)' : 'RVCE...'}
                    </button>
                  ))}
                </div>
              )}
              <input
                id="usn"
                type="text"
                required
                value={usn}
                onChange={(e) => setUsn(e.target.value.toUpperCase())}
                onBlur={() => setUsnTouched(true)}
                aria-invalid={Boolean(usnInlineError)}
                className="form-input font-mono"
                style={{
                  borderColor: usnInlineError ? 'var(--status-danger-text)' : undefined,
                }}
                placeholder={
                  supportsRvcePrefixes
                    ? usnFormat === 'RVCE'
                      ? 'RVCE22CS045'
                      : '1RV22CS045'
                    : `Enter ${bootstrap.studentIdLabel}`
                }
              />
              {usnInlineError ? (
                <div className="text-[11.5px] text-[var(--status-danger-text)] mt-1">
                  {usnInlineError}
                </div>
              ) : (
                supportsRvcePrefixes && (
                  <div className="form-hint">Accepted: 1RV22CS045 or RVCE22CS045</div>
                )
              )}
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="branch">
                Branch / Department
              </label>
              <select
                id="branch"
                value={branch}
                onChange={(e) => setBranch(e.target.value)}
                className="form-select"
              >
                {BRANCHES.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fit, minmax(140px, 1fr))',
              gap: 16,
            }}
          >
            <div className="form-group">
              <label className="form-label" htmlFor="semester">
                {termLabel}
              </label>
              <select
                id="semester"
                value={semester}
                onChange={(e) => setSemester(Number(e.target.value))}
                className="form-select"
              >
                {availableTerms.map((s) => (
                  <option key={s} value={s}>
                    {termLabel} {s}
                  </option>
                ))}
              </select>
            </div>

            <div className="form-group">
              <label className="form-label" htmlFor="section">
                Section
              </label>
              <select
                id="section"
                value={section}
                onChange={(e) => setSection(e.target.value)}
                className="form-select"
              >
                {SECTIONS.map((sec) => (
                  <option key={sec} value={sec}>
                    Section {sec}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Skills Tag Input */}
          <div className="form-group">
            <label className="form-label">Skills & Technical Competencies</label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <input
                type="text"
                value={skillInput}
                onChange={(e) => setSkillInput(e.target.value)}
                onKeyDown={addSkill}
                placeholder="e.g. React, Flutter, Python, Figma (Press Enter)"
                className="form-input"
              />
              <button type="button" onClick={addSkill} className="btn btn-sm">
                Add
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {skills.map((s) => (
                <span
                  key={s}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px',
                    borderRadius: 16,
                    background: '#E5F3FA',
                    color: '#0B4D88',
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {s}
                  <button
                    type="button"
                    onClick={() => removeSkill(s)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#0B4D88',
                      cursor: 'pointer',
                      fontSize: 14,
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Interests Tag Input */}
          <div className="form-group">
            <label className="form-label">Research & Project Interests</label>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              <input
                type="text"
                value={interestInput}
                onChange={(e) => setInterestInput(e.target.value)}
                onKeyDown={addInterest}
                placeholder="e.g. Distributed Systems, HealthTech, IoT (Press Enter)"
                className="form-input"
              />
              <button type="button" onClick={addInterest} className="btn btn-sm">
                Add
              </button>
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {interests.map((item) => (
                <span
                  key={item}
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    padding: '4px 10px',
                    borderRadius: 6,
                    background: 'var(--surface-subtle)',
                    border: '1px solid var(--border-subtle)',
                    color: 'var(--text-primary)',
                    fontSize: 12,
                    fontWeight: 500,
                  }}
                >
                  {item}
                  <button
                    type="button"
                    onClick={() => removeInterest(item)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: 'var(--text-secondary)',
                      cursor: 'pointer',
                      fontSize: 14,
                      lineHeight: 1,
                    }}
                  >
                    ×
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* Consent & Privacy Preferences */}
          <div className="mt-5 p-4 rounded-[12px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] space-y-3 text-xs">
            <div className="font-medium text-[var(--text-primary)]">
              Privacy, consent and preferences
            </div>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-[var(--text-secondary)] leading-relaxed">
                I have read and accept the{' '}
                <Link to="/privacy" className="text-[var(--accent)] font-medium hover:underline">
                  Privacy policy
                </Link>{' '}
                and{' '}
                <Link to="/terms" className="text-[var(--accent)] font-medium hover:underline">
                  Terms of service
                </Link>
                . *
              </span>
            </label>

            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={ageVerified}
                onChange={(e) => setAgeVerified(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-[var(--text-secondary)] leading-relaxed">
                I confirm I am at least 18 years old or enrolled at {bootstrap.name} with parent/guardian authorization. *
              </span>
            </label>

            <div className="flex items-center justify-between gap-3 pt-2 border-t border-[var(--border-subtle)]">
              <span className="text-[var(--text-secondary)]">
                Show my profile in Team Formation directory
              </span>
              <TactileSwitch
                checked={directoryDiscoverable}
                onChange={setDirectoryDiscoverable}
                ariaLabel="Toggle directory visibility"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[var(--text-secondary)]">
                Receive faculty broadcast emails
              </span>
              <TactileSwitch
                checked={emailBroadcastsEnabled}
                onChange={setEmailBroadcastsEnabled}
                ariaLabel="Toggle email broadcasts"
              />
            </div>

            <div className="flex items-center justify-between gap-3">
              <span className="text-[var(--text-secondary)]">
                Enable browser alerts for mentor summons and meetings
              </span>
              <TactileSwitch
                checked={browserAlertsOptIn}
                onChange={setBrowserAlertsOptIn}
                ariaLabel="Toggle browser push alerts"
              />
            </div>

            {notifPermissionDenied && (
              <PermissionDeniedNotice
                capability="Browser notification access"
                reason="Browser alerts are currently blocked for this origin, so notifications will stay in-app until allowed."
                settingsHint="Allow Notifications from the site info icon beside the URL bar."
              />
            )}
          </div>

          <div className="mt-6 flex justify-between items-center flex-wrap gap-3">
            <Link to="/profile/faculty" className="text-xs font-medium text-[var(--accent)] hover:underline">
              Are you faculty? Switch to Faculty Onboarding
            </Link>
            <ProgressButton
              type="submit"
              busy={loading}
              progressLabel="Saving profile..."
              idleContent={<span>Save and continue to workspace</span>}
              className="btn btn-primary h-11 px-5 text-[13.5px]"
            />
          </div>
        </form>
      </AppCard>
    </div>
  );
};
