import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Trash2, KeyRound, ShieldAlert, CheckCircle, ArrowLeft, LogOut, ShieldCheck, Download, Bell } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { getAcademicTermLabel } from '../../types/institution';
import { AuthService } from '../../services/auth.service';
import { AppCard } from '../../components/common/AppCard';
import { PageHeader } from '../../components/common/PageHeader';
import { Modal } from '../../components/common/Modal';
import { HoldToConfirmButton, TactileSwitch } from '../../components/common/MotionPrimitives';
import { PermissionDeniedNotice, SuccessNextStepBanner } from '../../components/common/StateViews';
import { validateStrongPassword } from '../../utils/auth-security';
import { formatUserError } from '../../utils/errorSanitizer';
import { clearNamedDraft, readNamedDraft, saveNamedDraft } from '../../utils/sessionDraft';
import { PushNotificationsService } from '../../services/pushNotifications.service';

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
const SEMESTERS = [1, 2, 3, 4, 5, 6, 7, 8];
const DEPARTMENTS = [
  'Computer Science & Engineering',
  'Information Science & Engineering',
  'Electronics & Communication',
  'Electrical & Electronics',
  'Mechanical Engineering',
  'Civil Engineering',
  'AI & Machine Learning',
  'Biotechnology',
  'Chemical Engineering',
  'Industrial Engineering & Management',
  'Telecommunication Engineering',
  'Computer Science & Design',
  'Cyber Security',
];

export const EditProfileScreen: React.FC = () => {
  const { user, profile, isMentor, refreshProfile, signOut, logoutAllDevices } = useAuth();
  const { bootstrap } = useBootstrap();
  const { showToast } = useToast();
  const [loggingOutAll, setLoggingOutAll] = useState(false);
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(profile?.fullName || '');
  const [usn, setUsn] = useState(profile?.usn || '');
  const [branch, setBranch] = useState(profile?.branch || 'CSE');
  const [section, setSection] = useState(profile?.section || 'A');
  const [semester, setSemester] = useState<number>(profile?.semester || 6);
  const [department, setDepartment] = useState(
    profile?.department || 'Computer Science & Engineering'
  );
  const [facultyCode, setFacultyCode] = useState(profile?.facultyCode || '');
  const [skills, setSkills] = useState<string[]>(profile?.skills || []);
  const [skillInput, setSkillInput] = useState('');
  const [interests, setInterests] = useState<string[]>(profile?.interests || []);
  const [interestInput, setInterestInput] = useState('');
  const [emailBroadcastsEnabled, setEmailBroadcastsEnabled] = useState<boolean>(
    profile?.emailBroadcastsEnabled ?? true
  );
  const [directoryDiscoverable, setDirectoryDiscoverable] = useState<boolean>(
    profile?.directoryDiscoverable ?? true
  );
  const [exportingData, setExportingData] = useState(false);

  const isUsnLocked = Boolean(profile?.usn && profile.usn.trim().length > 0);
  const isCodeFixed = Boolean(profile?.facultyCode && profile.facultyCode.trim().length > 0);

  const [restoredDraft, setRestoredDraft] = useState(false);
  const [pushPermissionDenied, setPushPermissionDenied] = useState(false);
  const [saving, setSaving] = useState(false);
  const [showDeleteModal, setShowDeleteModal] = useState(false);
  const [showPasswordModal, setShowPasswordModal] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordLoading, setPasswordLoading] = useState(false);
  const [stepUpVerified, setStepUpVerified] = useState(false);
  const [verifyingStepUp, setVerifyingStepUp] = useState(false);

  useEffect(() => {
    const saved = readNamedDraft<{
      fullName?: string;
      branch?: string;
      section?: string;
      semester?: number;
      department?: string;
      skills?: string[];
      interests?: string[];
      emailBroadcastsEnabled?: boolean;
      directoryDiscoverable?: boolean;
    }>('edit-profile');
    if (saved) {
      if (typeof saved.fullName === 'string') setFullName(saved.fullName);
      if (typeof saved.branch === 'string') setBranch(saved.branch);
      if (typeof saved.section === 'string') setSection(saved.section);
      if (typeof saved.semester === 'number') setSemester(saved.semester);
      if (typeof saved.department === 'string') setDepartment(saved.department);
      if (Array.isArray(saved.skills)) setSkills(saved.skills);
      if (Array.isArray(saved.interests)) setInterests(saved.interests);
      if (typeof saved.emailBroadcastsEnabled === 'boolean') {
        setEmailBroadcastsEnabled(saved.emailBroadcastsEnabled);
      }
      if (typeof saved.directoryDiscoverable === 'boolean') {
        setDirectoryDiscoverable(saved.directoryDiscoverable);
      }
      setRestoredDraft(true);
    }
  }, []);

  useEffect(() => {
    saveNamedDraft('edit-profile', {
      fullName,
      branch,
      section,
      semester,
      department,
      skills,
      interests,
      emailBroadcastsEnabled,
      directoryDiscoverable,
    });
  }, [
    fullName,
    branch,
    section,
    semester,
    department,
    skills,
    interests,
    emailBroadcastsEnabled,
    directoryDiscoverable,
  ]);

  useEffect(() => {
    let mounted = true;
    const checkStepUp = async () => {
      if (!showPasswordModal || !user?.id) {
        if (mounted) setStepUpVerified(false);
        return;
      }
      const ok = await AuthService.isPasswordChangeAuthorized(user.id);
      if (mounted) setStepUpVerified(ok);
    };
    checkStepUp();
    return () => {
      mounted = false;
    };
  }, [showPasswordModal, user?.id]);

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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!profile) return;

    setSaving(true);
    try {
      await AuthService.saveProfile({
        id: profile.id,
        role: profile.role,
        fullName,
        usn: isMentor ? undefined : usn.trim().toUpperCase(),
        branch: isMentor ? undefined : branch,
        section: isMentor ? undefined : section,
        semester: isMentor ? undefined : semester,
        department: isMentor ? department : undefined,
        facultyCode: isMentor ? facultyCode.trim().toUpperCase() : undefined,
        skills: isMentor ? [] : skills,
        interests: isMentor ? [] : interests,
        emailBroadcastsEnabled,
        directoryDiscoverable: isMentor ? undefined : directoryDiscoverable,
      });

      await refreshProfile();
      clearNamedDraft('edit-profile');
      setRestoredDraft(false);
      showToast('Profile updated successfully.', 'success');
    } catch (err: any) {
      showToast(formatUserError(err, 'Failed to update profile'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleDownloadPersonalData = async () => {
    setExportingData(true);
    try {
      const archive = await AuthService.exportPersonalData();
      const pretty = JSON.stringify(archive, null, 2);
      const blob = new Blob([pretty], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const dateStamp = new Date().toISOString().split('T')[0];
      const a = document.createElement('a');
      a.href = url;
      a.download = `trackment_personal_data_${dateStamp}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      showToast('Personal data archive exported.', 'success');
    } catch (err) {
      showToast(formatUserError(err, 'Could not export personal data. Please try again.'), 'error');
    } finally {
      setExportingData(false);
    }
  };

  const handleStartGoogleStepUp = async () => {
    if (!user?.id) {
      showToast('Not signed in.', 'error');
      return;
    }
    setVerifyingStepUp(true);
    try {
      const domainHint =
        bootstrap.allowedEmailDomains.length === 1 ? bootstrap.allowedEmailDomains[0] : undefined;
      await AuthService.beginPasswordChangeVerification(user.id, domainHint);
    } catch (err: any) {
      showToast(err?.message || 'Failed to launch Google verification.', 'error');
      setVerifyingStepUp(false);
    }
  };

  const handlePasswordUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepUpVerified) {
      showToast('Please verify with Google before changing your password.', 'error');
      return;
    }
    const policyError = validateStrongPassword(newPassword);
    if (policyError) {
      showToast(policyError, 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      showToast('Passwords do not match.', 'error');
      return;
    }

    setPasswordLoading(true);
    try {
      await AuthService.updatePassword(newPassword);
      showToast('Password updated successfully.', 'success');
      setShowPasswordModal(false);
      setNewPassword('');
      setConfirmPassword('');
      setStepUpVerified(false);
    } catch (err: any) {
      showToast(err?.message || 'Failed to update password', 'error');
    } finally {
      setPasswordLoading(false);
    }
  };

  const handleDeleteAccount = async () => {
    try {
      await AuthService.deleteAccount();
      showToast('Account permanently removed.', 'info');
      navigate('/login');
    } catch (err: any) {
      showToast(err?.message || 'Could not delete account. Team leads must transfer or leave team first.', 'error');
      setShowDeleteModal(false);
    }
  };

  return (
    <div style={{ maxWidth: 740, margin: '0 auto', animation: 'pageIn 0.3s ease both' }}>
      <PageHeader
        eyebrow="Account Settings"
        title="Edit Profile"
        subtitle="Manage your personal information, department details, and authentication settings."
        actions={
          <button
            onClick={() => navigate(-1)}
            className="btn btn-sm"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <ArrowLeft size={14} /> Back
          </button>
        }
      />

      <AppCard title="Identity Details" subtitle={`Email is locked to your verified ${bootstrap.name} account.`}>
        <form onSubmit={handleSave}>
          <div className="form-group">
            <label className="form-label" htmlFor="edit-email">
              Verified Institutional Email
            </label>
            <input
              id="edit-email"
              type="email"
              disabled
              value={profile?.email || ''}
              className="form-input"
              style={{ background: '#F1F6F8', color: '#5E788C', cursor: 'not-allowed' }}
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="edit-name">
              Full Name
            </label>
            <input
              id="edit-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="form-input"
            />
          </div>

          {!isMentor ? (
            <>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))',
                  gap: 16,
                }}
              >
                <div className="form-group">
                  <label className="form-label" htmlFor="edit-usn">
                    {bootstrap.studentIdLabel} {isUsnLocked ? '(Locked)' : ''}
                  </label>
                  <input
                    id="edit-usn"
                    type="text"
                    required
                    disabled={isUsnLocked}
                    value={usn}
                    onChange={(e) => setUsn(e.target.value.toUpperCase())}
                    className="form-input"
                    style={isUsnLocked ? { background: '#F1F6F8', color: '#5E788C', cursor: 'not-allowed' } : undefined}
                  />
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-branch">
                    Branch
                  </label>
                  <select
                    id="edit-branch"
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
                  <label className="form-label" htmlFor="edit-semester">
                    {getAcademicTermLabel(bootstrap.academicTermType)}
                  </label>
                  <select
                    id="edit-semester"
                    value={semester}
                    onChange={(e) => setSemester(Number(e.target.value))}
                    className="form-select"
                  >
                    {SEMESTERS.filter((s) => s <= (bootstrap.maxTerms || 8)).map((s) => (
                      <option key={s} value={s}>
                        {getAcademicTermLabel(bootstrap.academicTermType)} {s}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="form-group">
                  <label className="form-label" htmlFor="edit-section">
                    Section
                  </label>
                  <select
                    id="edit-section"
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

              {/* Skills */}
              <div className="form-group">
                <label className="form-label">Skills & Expertise</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <input
                    type="text"
                    value={skillInput}
                    onChange={(e) => setSkillInput(e.target.value)}
                    onKeyDown={addSkill}
                    placeholder="Add a skill (Press Enter)"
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
                        padding: '4px 10px',
                        borderRadius: 16,
                        background: '#E5F3FA',
                        color: '#0B4D88',
                        fontSize: 12,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {s}
                      <button
                        type="button"
                        onClick={() => removeSkill(s)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#0B4D88' }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>

              {/* Interests */}
              <div className="form-group">
                <label className="form-label">Project Interests</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                  <input
                    type="text"
                    value={interestInput}
                    onChange={(e) => setInterestInput(e.target.value)}
                    onKeyDown={addInterest}
                    placeholder="Add an interest (Press Enter)"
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
                        padding: '4px 10px',
                        borderRadius: 6,
                        background: 'var(--surface-subtle)',
                        border: '1px solid var(--border-subtle)',
                        color: 'var(--text-primary)',
                        fontSize: 12,
                        fontWeight: 500,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      {item}
                      <button
                        type="button"
                        onClick={() => removeInterest(item)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-secondary)' }}
                      >
                        ×
                      </button>
                    </span>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div className="form-group">
                <label className="form-label" htmlFor="edit-dept">
                  Department
                </label>
                <select
                  id="edit-dept"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  className="form-select"
                >
                  {DEPARTMENTS.map((dept) => (
                    <option key={dept} value={dept}>
                      {dept}
                    </option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" htmlFor="edit-faccode">
                  Faculty Code {isCodeFixed ? '(Locked)' : ''}
                </label>
                <input
                  id="edit-faccode"
                  type="text"
                  required
                  disabled={isCodeFixed}
                  value={facultyCode}
                  onChange={(e) => setFacultyCode(e.target.value.toUpperCase())}
                  className="form-input"
                  style={isCodeFixed ? { background: '#F1F6F8', color: '#5E788C', cursor: 'not-allowed' } : undefined}
                />
              </div>
            </>
          )}

          <div style={{ marginTop: 24, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" disabled={saving} className="btn btn-primary" style={{ padding: '10px 22px' }}>
              {saving ? 'Saving...' : 'Save Profile Changes'}
            </button>
          </div>
        </form>
      </AppCard>

      {/* Privacy, Permissions & Data Rights Card */}
      <AppCard
        title="Privacy, Permissions & Your Data"
        subtitle="Manage optional communications, directory visibility, and download a full copy of your TrackMent records."
      >
        <div className="space-y-3 text-xs">
          {restoredDraft && (
            <SuccessNextStepBanner
              message="Unsaved profile edits were restored from your last session."
              nextLabel="Dismiss notice"
              onNext={() => {
                clearNamedDraft('edit-profile');
                setRestoredDraft(false);
              }}
            />
          )}

          {!isMentor && (
            <div className="flex items-start justify-between gap-3 p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
              <div>
                <div className="font-medium text-[var(--text-primary)]">
                  Show in Team Formation directory
                </div>
                <div className="text-[var(--text-secondary)] mt-0.5">
                  Allows unteamed peers to invite you with masked student ID. Save profile changes to persist.
                </div>
              </div>
              <TactileSwitch
                checked={directoryDiscoverable}
                onChange={setDirectoryDiscoverable}
                ariaLabel="Toggle directory visibility"
              />
            </div>
          )}

          <div className="flex items-start justify-between gap-3 p-3.5 rounded-[10px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)]">
            <div>
              <div className="font-medium text-[var(--text-primary)]">
                Receive faculty announcements by email
              </div>
              <div className="text-[var(--text-secondary)] mt-0.5">
                Urgent consultation summons and appointment updates remain active. Save profile changes to persist.
              </div>
            </div>
            <TactileSwitch
              checked={emailBroadcastsEnabled}
              onChange={setEmailBroadcastsEnabled}
              ariaLabel="Toggle broadcast email alerts"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2.5 pt-1">
            <button
              type="button"
              disabled={exportingData}
              onClick={handleDownloadPersonalData}
              className="btn btn-sm"
            >
              <Download size={14} strokeWidth={1.6} />
              <span>{exportingData ? 'Preparing archive...' : 'Download my data (JSON)'}</span>
            </button>

            {!isMentor && (
              <button
                type="button"
                onClick={async () => {
                  try {
                    const res = await PushNotificationsService.subscribeWebPush();
                    if (res.permission === 'denied') {
                      setPushPermissionDenied(true);
                    } else {
                      setPushPermissionDenied(false);
                    }
                    showToast(
                      res.message || `Notification status: ${res.permission}`,
                      res.subscribed || res.permission === 'granted' ? 'success' : 'info'
                    );
                  } catch (err: unknown) {
                    showToast(
                      formatUserError(err, 'Failed to register push notifications.'),
                      'error'
                    );
                  }
                }}
                className="btn btn-sm"
              >
                <Bell size={14} strokeWidth={1.6} />
                <span>Enable push alerts</span>
              </button>
            )}
          </div>

          {pushPermissionDenied && (
            <PermissionDeniedNotice
              capability="Browser push notifications"
              reason="Required on this device to alert you when your mentor approves a submission or proposes a new consultation slot."
              settingsHint="Open the site permission icon beside the URL bar, change Notifications to Allow, and retry."
            />
          )}

          <div className="flex items-center gap-4 pt-1 text-[12px] font-medium">
            <Link to="/privacy" className="text-[var(--accent)] hover:underline inline-flex items-center gap-1">
              <ShieldCheck size={13} strokeWidth={1.6} />
              <span>Privacy policy</span>
            </Link>
            <Link to="/terms" className="text-[var(--accent)] hover:underline">
              Terms of service
            </Link>
          </div>
        </div>
      </AppCard>

      {/* Security & Password Card */}
      <AppCard title="Security & Credentials" subtitle="Manage your account password for direct credential login.">
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#102F48' }}>Account Password</div>
            <div style={{ fontSize: 12, color: '#5E788C', marginTop: 2 }}>
              Set a password to log in directly without requiring Google OAuth every session.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowPasswordModal(true)}
            className="btn"
            style={{ display: 'flex', alignItems: 'center', gap: 6 }}
          >
            <KeyRound size={15} /> Set / Change Password
          </button>
        </div>
      </AppCard>

      {/* Account Session / Logout */}
      <AppCard
        title="Account Session"
        subtitle="Manage your current session or revoke access across every signed-in browser and mobile device."
        accent={false}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>Sign Out of TrackMent</div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              Sign out from this browser or invalidate all active sessions globally.
            </div>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
            <button
              type="button"
              disabled={loggingOutAll}
              onClick={async () => {
                setLoggingOutAll(true);
                try {
                  await logoutAllDevices();
                  showToast('All active sessions revoked across devices.', 'info');
                  navigate('/login');
                } catch (err) {
                  showToast(formatUserError(err, 'Unable to revoke remote sessions.'), 'error');
                  setLoggingOutAll(false);
                }
              }}
              className="btn"
            >
              <ShieldCheck size={15} /> {loggingOutAll ? 'Revoking...' : 'Sign Out All Devices'}
            </button>
            <button
              type="button"
              onClick={async () => {
                await signOut();
                showToast('Logged out successfully.', 'info');
                navigate('/login');
              }}
              className="btn"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                background: '#F1F5F9',
                color: '#334155',
                fontWeight: 600,
                padding: '10px 18px',
                border: '1px solid #CBD5E1',
                borderRadius: 8,
                cursor: 'pointer',
              }}
            >
              <LogOut size={16} /> Log Out
            </button>
          </div>
        </div>
      </AppCard>

      {/* Danger Zone */}
      <AppCard
        title="Danger Zone"
        subtitle="Irreversible account actions."
        accent={false}
        style={{
          border: '1px solid color-mix(in oklch, var(--status-danger-text) 35%, transparent)',
          background: 'var(--status-danger-bg)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 500, color: 'var(--status-danger-text)' }}>
              Delete TrackMent account
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 2 }}>
              Permanently purges your profile, interests, and non-confirmed records from TrackMent.
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowDeleteModal(true)}
            className="btn btn-danger"
          >
            <Trash2 size={15} strokeWidth={1.6} /> Delete account
          </button>
        </div>
      </AppCard>

      {/* Set Password Modal */}
      <Modal
        isOpen={showPasswordModal}
        onClose={() => setShowPasswordModal(false)}
        title="Set / Update Password"
        subtitle="Create a secure password for your TrackMent account."
      >
        {!stepUpVerified ? (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: '8px',
              background: 'rgba(11, 77, 136, 0.06)',
              border: '1px solid rgba(11, 77, 136, 0.25)',
              marginBottom: '16px',
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 700, color: '#102F48', marginBottom: 4 }}>
              Google Verification Required
            </div>
            <div style={{ fontSize: 12, color: '#70899A', marginBottom: 10 }}>
              Confirm your {bootstrap.allowedEmailDomains[0] ? `@${bootstrap.allowedEmailDomains[0]}` : 'institutional'} Google session within the last 5 minutes to set or change your password.
            </div>
            <button
              type="button"
              onClick={handleStartGoogleStepUp}
              disabled={verifyingStepUp}
              className="btn btn-primary"
            >
              {verifyingStepUp ? 'Redirecting to Google...' : 'Verify with Google'}
            </button>
          </div>
        ) : (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: '8px',
              background: 'rgba(16, 124, 65, 0.08)',
              border: '1px solid rgba(16, 124, 65, 0.3)',
              color: '#107C41',
              fontSize: 12,
              fontWeight: 700,
              marginBottom: 14,
            }}
          >
            Google verification active.
          </div>
        )}
        <form onSubmit={handlePasswordUpdate}>
          <div className="form-group">
            <label className="form-label" htmlFor="new-pw">
              New Password (minimum 8 characters, include a letter and number)
            </label>
            <input
              id="new-pw"
              type="password"
              required
              minLength={8}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="form-input"
              placeholder="••••••••"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="confirm-pw">
              Confirm Password
            </label>
            <input
              id="confirm-pw"
              type="password"
              required
              minLength={8}
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              className="form-input"
              placeholder="••••••••"
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 20 }}>
            <button type="button" onClick={() => setShowPasswordModal(false)} className="btn">
              Cancel
            </button>
            <button type="submit" disabled={passwordLoading || !stepUpVerified} className="btn btn-primary">
              {passwordLoading ? 'Updating...' : 'Save Password'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal with Hold-to-Confirm Guard (Cystron #13) */}
      <Modal
        isOpen={showDeleteModal}
        onClose={() => setShowDeleteModal(false)}
        title="Confirm account deletion"
        subtitle="This action cannot be undone."
      >
        <div style={{ display: 'flex', gap: 14, alignItems: 'flex-start', marginBottom: 20 }}>
          <ShieldAlert size={32} strokeWidth={1.6} style={{ flexShrink: 0, color: 'var(--status-danger-text)' }} />
          <div style={{ fontSize: 13, color: 'var(--text-primary)', lineHeight: 1.5 }}>
            Press and hold the confirmation button below to permanently delete your TrackMent
            profile, skills, interests, and unconfirmed records.
          </div>
        </div>

        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" onClick={() => setShowDeleteModal(false)} className="btn">
            Cancel
          </button>
          <HoldToConfirmButton
            label="Hold to delete permanently"
            holdingLabel="Keep holding..."
            confirmDurationMs={1250}
            onConfirm={handleDeleteAccount}
          />
        </div>
      </Modal>
    </div>
  );
};
