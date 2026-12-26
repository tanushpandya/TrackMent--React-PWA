import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldCheck, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { AuthService } from '../../services/auth.service';
import { AppCard } from '../../components/common/AppCard';
import { validateStrongPassword } from '../../utils/auth-security';

export const SetPasswordScreen: React.FC = () => {
  const { user } = useAuth();
  const { bootstrap } = useBootstrap();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [stepUpVerified, setStepUpVerified] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let mounted = true;
    const checkStepUp = async () => {
      if (!user?.id) {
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
  }, [user?.id]);

  const handleVerifyGoogle = async () => {
    if (!user?.id) {
      setError('Not signed in.');
      return;
    }
    setVerifying(true);
    setError(null);
    try {
      const domainHint =
        bootstrap.allowedEmailDomains.length === 1 ? bootstrap.allowedEmailDomains[0] : undefined;
      await AuthService.beginPasswordChangeVerification(user.id, domainHint);
    } catch (err: any) {
      setError(err?.message || 'Could not start Google verification.');
      setVerifying(false);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stepUpVerified) {
      setError('Please verify your identity with Google before setting a password.');
      return;
    }
    const policyError = validateStrongPassword(password);
    if (policyError) {
      setError(policyError);
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match');
      return;
    }

    setBusy(true);
    setError(null);
    try {
      await AuthService.updatePassword(password);
      showToast('Password saved. You can now log in with email and password.', 'success');
      navigate('/profile/edit');
    } catch (err: any) {
      setError(err?.message || 'Could not save password. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        padding: '40px 16px',
        display: 'flex',
        justifyContent: 'center',
        alignItems: 'center',
      }}
    >
      <div style={{ width: '100%', maxWidth: '420px' }}>
        <AppCard style={{ padding: '32px 24px', textAlign: 'center' }}>
          <div
            style={{
              width: '56px',
              height: '56px',
              borderRadius: '14px',
              background: 'var(--accent-soft)',
              border: '1px solid var(--border-subtle)',
              color: 'var(--accent)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              margin: '0 auto 16px',
            }}
          >
            <ShieldCheck size={28} strokeWidth={1.6} />
          </div>

          <h2
            style={{
              fontSize: '20px',
              fontWeight: 500,
              color: 'var(--text-primary)',
              margin: '0 0 6px 0',
            }}
          >
            Set account password
          </h2>
          <p
            style={{
              margin: '0 0 20px 0',
              fontSize: '13px',
              color: 'var(--text-secondary)',
              lineHeight: 1.5,
            }}
          >
            Choose a password to sign in directly with your {bootstrap.name} email address next time.
          </p>

          {!stepUpVerified ? (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: '10px',
                background: 'var(--accent-soft)',
                border: '1px solid var(--border-subtle)',
                marginBottom: '18px',
                textAlign: 'left',
              }}
            >
              <div
                style={{
                  fontSize: '12.5px',
                  fontWeight: 500,
                  color: 'var(--text-primary)',
                  marginBottom: '4px',
                }}
              >
                Google verification required
              </div>
              <div
                style={{
                  fontSize: '12px',
                  color: 'var(--text-secondary)',
                  marginBottom: '10px',
                  lineHeight: 1.4,
                }}
              >
                Re-verify with your institutional Google account within the last 5 minutes before changing your password.
              </div>
              <button
                type="button"
                onClick={handleVerifyGoogle}
                disabled={verifying}
                className="btn btn-primary"
                style={{ width: '100%' }}
              >
                {verifying ? 'Redirecting to Google...' : 'Verify with Google'}
              </button>
            </div>
          ) : (
            <div
              style={{
                padding: '8px 12px',
                borderRadius: '8px',
                background: 'var(--status-confirmed-bg)',
                border: '1px solid var(--border-subtle)',
                color: 'var(--status-confirmed-text)',
                fontSize: '12px',
                fontWeight: 500,
                marginBottom: '16px',
              }}
            >
              Google verification active for this session.
            </div>
          )}

          <form onSubmit={handleSave} style={{ textAlign: 'left' }}>
            <div style={{ marginBottom: '14px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '4px' }}>
                New Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters with letter & number"
                  required
                  style={{
                    width: '100%',
                    padding: '10px 38px 10px 12px',
                    borderRadius: '8px',
                    border: '1.5px solid var(--color-border)',
                    fontSize: '13.5px',
                    outline: 'none',
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  style={{
                    position: 'absolute',
                    right: '10px',
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: 'var(--color-text-secondary)',
                    cursor: 'pointer',
                  }}
                >
                  {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                </button>
              </div>
            </div>

            <div style={{ marginBottom: '16px' }}>
              <label style={{ display: 'block', fontSize: '12.5px', fontWeight: 700, marginBottom: '4px' }}>
                Confirm Password
              </label>
              <input
                type={showPassword ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your password"
                required
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: '8px',
                  border: '1.5px solid var(--color-border)',
                  fontSize: '13.5px',
                  outline: 'none',
                }}
              />
            </div>

            {error && (
              <div
                style={{
                  padding: '8px 12px',
                  borderRadius: '8px',
                  background: 'rgba(179, 79, 92, 0.08)',
                  border: '1px solid var(--color-danger)',
                  color: 'var(--color-danger)',
                  fontSize: '12.5px',
                  fontWeight: 600,
                  marginBottom: '16px',
                }}
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={busy || !stepUpVerified}
              style={{
                width: '100%',
                height: '44px',
                background: 'var(--color-primary)',
                color: 'white',
                border: 'none',
                borderRadius: '8px',
                fontSize: '14px',
                fontWeight: 700,
                cursor: busy || !stepUpVerified ? 'not-allowed' : 'pointer',
                opacity: busy || !stepUpVerified ? 0.65 : 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: '6px',
                boxShadow: '0 3px 0 #07335c',
                marginBottom: '10px',
              }}
            >
              {busy ? <Loader2 size={16} className="spin" /> : 'Save Password'}
            </button>

            <button
              type="button"
              onClick={() => navigate('/profile/edit')}
              style={{
                width: '100%',
                padding: '8px',
                background: 'transparent',
                border: 'none',
                color: 'var(--color-text-secondary)',
                fontSize: '13px',
                cursor: 'pointer',
                textAlign: 'center',
              }}
            >
              Cancel
            </button>
          </form>
        </AppCard>
      </div>
    </div>
  );
};
