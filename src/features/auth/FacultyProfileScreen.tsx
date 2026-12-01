import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { AuthService } from '../../services/auth.service';
import { AppCard } from '../../components/common/AppCard';
import { formatUserError } from '../../utils/errorSanitizer';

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

export const FacultyProfileScreen: React.FC = () => {
  const { user, profile, refreshProfile } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState(
    profile?.fullName ||
      (user?.user_metadata?.full_name as string) ||
      (user?.user_metadata?.name as string) ||
      user?.email?.split('@')[0] ||
      ''
  );
  const [department, setDepartment] = useState(
    profile?.department || 'Computer Science & Engineering'
  );
  const [facultyCode, setFacultyCode] = useState(profile?.facultyCode || '');
  const [privacyAccepted, setPrivacyAccepted] = useState(Boolean(profile?.privacyAccepted));
  const [emailBroadcastsEnabled, setEmailBroadcastsEnabled] = useState(
    profile?.emailBroadcastsEnabled ?? true
  );
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanCode = facultyCode.trim().toUpperCase();

    if (!/^\d{4}$/.test(cleanCode)) {
      setErrorMsg('Faculty code must be a valid 4-digit numeric code (e.g. 1042).');
      return;
    }
    if (!privacyAccepted) {
      setErrorMsg('Please accept the Privacy Policy and Terms of Service to continue.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      if (profile) {
        await AuthService.saveProfile({
          id: profile.id,
          role: 'MENTOR',
          fullName,
          department,
          facultyCode: cleanCode,
          privacyAccepted,
          emailBroadcastsEnabled,
        });
      } else {
        await AuthService.createFacultyProfile({
          fullName,
          department,
          facultyCode: cleanCode,
          privacyAccepted,
          emailBroadcastsEnabled,
        });
      }

      await refreshProfile();
      showToast('Faculty profile verified and saved.', 'success');
      navigate('/mentor/dashboard');
    } catch (err: any) {
      setErrorMsg(formatUserError(err, 'Failed to save faculty profile.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        maxWidth: 600,
        margin: '40px auto',
        padding: '0 16px',
        animation: 'pageIn 0.3s ease both',
      }}
    >
      <AppCard
        title="Faculty Mentor Verification"
        subtitle="Register your academic department and institutional faculty code to access the Faculty Portal."
      >
        {errorMsg && (
          <div
            style={{
              padding: '12px 14px',
              borderRadius: 12,
              background: '#FBECEB',
              border: '1px solid rgba(179, 79, 92, 0.4)',
              color: '#B34F5C',
              fontSize: 13,
              fontWeight: 650,
              marginBottom: 20,
            }}
          >
            {errorMsg}
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <div className="form-group">
            <label className="form-label" htmlFor="faculty-name">
              Full Name (with Title)
            </label>
            <input
              id="faculty-name"
              type="text"
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="form-input"
              placeholder="e.g. Dr. Neha Kulkarni"
            />
          </div>

          <div className="form-group">
            <label className="form-label" htmlFor="faculty-dept">
              Academic Department
            </label>
            <select
              id="faculty-dept"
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
            <label className="form-label" htmlFor="faculty-code">
              4-Digit Faculty Code
            </label>
            <input
              id="faculty-code"
              type="text"
              inputMode="numeric"
              maxLength={4}
              required
              value={facultyCode}
              onChange={(e) => setFacultyCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
              className="form-input"
              placeholder="e.g. 1042"
            />
            <div className="form-hint">
              Enter your 4-digit institutional faculty code registered in the verified faculty directory.
            </div>
          </div>

          <div className="mt-4 p-4 rounded-xl border border-[#D6E4EE] bg-slate-50/70 space-y-2.5 text-xs">
            <label className="flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={privacyAccepted}
                onChange={(e) => setPrivacyAccepted(e.target.checked)}
                className="mt-0.5"
              />
              <span className="text-slate-700 leading-relaxed">
                I have read and accept the{' '}
                <Link to="/privacy" className="text-[#1D63ED] font-semibold hover:underline">
                  Privacy Policy
                </Link>{' '}
                and{' '}
                <Link to="/terms" className="text-[#1D63ED] font-semibold hover:underline">
                  Terms of Service
                </Link>
                . *
              </span>
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <span className="text-slate-700">Receive system notifications &amp; broadcast confirmations by email</span>
              <input
                type="checkbox"
                checked={emailBroadcastsEnabled}
                onChange={(e) => setEmailBroadcastsEnabled(e.target.checked)}
              />
            </label>
          </div>

          <div style={{ marginTop: 24, display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
            <Link to="/profile/student" className="text-xs font-semibold text-[#1D63ED] hover:underline">
              Are you a student? Switch to Student Onboarding →
            </Link>
            <button
              type="submit"
              disabled={loading}
              className="btn btn-primary"
              style={{ padding: '12px 24px' }}
            >
              {loading ? 'Verifying...' : 'Complete Verification & Open Portal ↗'}
            </button>
          </div>
        </form>
      </AppCard>
    </div>
  );
};
