import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Lock, LogIn, Mail } from 'lucide-react';
import { AuthService } from '../../services/auth.service';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { useToast } from '../../context/ToastContext';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { TurnstileWidget } from '../../components/auth/TurnstileWidget';
import { ProgressButton, SegmentedTabPill } from '../../components/common/MotionPrimitives';
import { useTheme } from '../../theme/ThemeProvider';
import { formatUserError } from '../../utils/errorSanitizer';

export const LoginScreen: React.FC = () => {
  const [isLoginMode, setIsLoginMode] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [emailTouched, setEmailTouched] = useState(false);
  const [passwordTouched, setPasswordTouched] = useState(false);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileResetNonce, setTurnstileResetNonce] = useState(0);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const { status, profile, user, isAdmin, authError, signInWithPassword } = useAuth();
  const { bootstrap, loadBootstrap } = useBootstrap();
  const { resolvedTheme } = useTheme();
  const { showToast } = useToast();
  const navigate = useNavigate();

  useEffect(() => {
    if (status === 'needsInstitution') {
      navigate('/onboarding/institution', { replace: true });
      return;
    }
    if (isAdmin && status === 'ready') {
      navigate('/admin', { replace: true });
      return;
    }
    if (status === 'ready' && profile) {
      if (profile.role === 'ADMIN') {
        navigate('/admin', { replace: true });
      } else if (profile.role === 'MENTOR') {
        navigate('/mentor/dashboard', { replace: true });
      } else if (profile.role === 'TEAM_LEAD') {
        navigate('/lead/dashboard', { replace: true });
      } else {
        navigate('/student/dashboard', { replace: true });
      }
    } else if (status === 'newUser') {
      const detected = AuthService.detectEmailRole(user?.email);
      navigate(detected === 'MENTOR' ? '/profile/faculty' : '/profile/student', { replace: true });
    }
  }, [status, profile, user, isAdmin, navigate]);

  const singleAllowedDomain =
    bootstrap.allowedEmailDomains.length === 1 ? bootstrap.allowedEmailDomains[0] : undefined;

  const cleanEmail = email.trim().toLowerCase();
  const emailFieldError = (() => {
    if (!emailTouched) return null;
    if (!cleanEmail) return 'Enter your institutional email address.';
    if (!cleanEmail.includes('@')) return 'Include the full @domain email address.';
    if (
      bootstrap.allowedEmailDomains.length > 0 &&
      !AuthService.isAllowedEmail(cleanEmail, bootstrap.allowedEmailDomains)
    ) {
      return `Use an allowed domain (${bootstrap.allowedEmailDomains.map((d) => `@${d}`).join(', ')}).`;
    }
    return null;
  })();

  const passwordFieldError = (() => {
    if (!passwordTouched) return null;
    if (!password) return 'Enter your account password.';
    return null;
  })();

  const handleGoogleLogin = async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      await AuthService.signInWithGoogle(singleAllowedDomain);
    } catch (e: unknown) {
      setErrorMsg(formatUserError(e, 'Google sign-in failed. Please try again.'));
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailTouched(true);
    setPasswordTouched(true);

    if (!cleanEmail || !password) {
      setErrorMsg('Please enter both your institutional email and password.');
      return;
    }

    if (
      bootstrap.allowedEmailDomains.length > 0 &&
      !AuthService.isAllowedEmail(cleanEmail, bootstrap.allowedEmailDomains)
    ) {
      setErrorMsg(
        `Access restricted to authorized accounts (${bootstrap.allowedEmailDomains
          .map((d) => `@${d}`)
          .join(', ')}).`
      );
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    try {
      const prof = await signInWithPassword(cleanEmail, password, turnstileToken);
      showToast('Signed in successfully.', 'success');
      if (prof?.role === 'ADMIN') {
        navigate('/admin', { replace: true });
      } else if (prof?.role === 'MENTOR') {
        navigate('/mentor/dashboard', { replace: true });
      } else if (prof?.role === 'TEAM_LEAD') {
        navigate('/lead/dashboard', { replace: true });
      } else if (prof?.role === 'STUDENT') {
        navigate('/student/dashboard', { replace: true });
      }
    } catch (e: unknown) {
      setTurnstileToken(null);
      setTurnstileResetNonce((n) => n + 1);
      const formatted = formatUserError(e, 'Login failed. Please check your credentials.');
      if (formatted.toLowerCase().includes('invalid email or password')) {
        setErrorMsg(
          'Invalid email or password. If you have not set a password yet, sign in with Google first.'
        );
      } else {
        setErrorMsg(formatted);
      }
    } finally {
      setLoading(false);
    }
  };

  const activeError = errorMsg || authError;

  return (
    <div className="min-h-[100dvh] bg-[var(--surface-canvas)] text-[var(--text-primary)] flex items-center justify-center px-4 py-8 relative">
      <div className="fixed top-4 right-4 z-20">
        <ThemeToggle compact />
      </div>

      <div className="surface-card rounded-[14px] w-full max-w-[440px] p-7 sm:p-8 text-center page-animate">
        <div className="flex justify-center mb-4">
          <img
            src={bootstrap.branding.logoUrl || '/images/trackment_logo.png'}
            alt={bootstrap.name || 'TrackMent'}
            className="w-16 h-16 object-cover rounded-[12px] border border-[var(--border-subtle)]"
            onError={(e) => {
              e.currentTarget.src = '/images/trackment_logo.png';
            }}
          />
        </div>

        <h1 className="text-[24px] font-medium tracking-tight text-[var(--text-primary)]">
          TrackMent
        </h1>

        <p className="text-[13.5px] text-[var(--text-secondary)] mt-1">
          Academic project governance
        </p>

        <div className="mt-3 mb-6 inline-flex items-center px-3 py-1 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[12px] font-medium text-[var(--accent)]">
          {bootstrap.slug
            ? `${bootstrap.name} — ${bootstrap.branding.portalSubtitle || 'Project portal'}`
            : bootstrap.branding.portalSubtitle || 'Academic Project Portal'}
        </div>

        <div className="mb-5">
          <SegmentedTabPill
            ariaLabel="Authentication mode"
            activeId={isLoginMode ? 'login' : 'signup'}
            onChange={(id) => {
              setIsLoginMode(id === 'login');
              setErrorMsg(null);
            }}
            className="w-full justify-between"
            items={[
              { id: 'login', label: 'Sign in' },
              { id: 'signup', label: 'First-time setup' },
            ]}
          />
        </div>

        {activeError && (
          <div
            key={activeError}
            role="alert"
            aria-live="assertive"
            className="error-shake flex items-start gap-2.5 px-3.5 py-3 rounded-[8px] bg-[var(--status-danger-bg)] border border-[var(--border-subtle)] text-[var(--status-danger-text)] text-[12.5px] text-left mb-5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" strokeWidth={1.6} />
            <div>{activeError}</div>
          </div>
        )}

        {isLoginMode ? (
          <div>
            <form onSubmit={handlePasswordLogin} className="text-left space-y-4" noValidate>
              <div>
                <label className="form-label" htmlFor="email-input">
                  Institutional email
                </label>
                <div className="relative">
                  <input
                    id="email-input"
                    type="email"
                    required
                    placeholder={
                      singleAllowedDomain ? `your.name@${singleAllowedDomain}` : 'you@institution.edu'
                    }
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    onBlur={() => {
                      setEmailTouched(true);
                      const atIdx = cleanEmail.lastIndexOf('@');
                      if (!bootstrap.slug && atIdx > 0 && atIdx < cleanEmail.length - 1) {
                        const domain = cleanEmail.slice(atIdx + 1);
                        if (domain.includes('.')) {
                          void loadBootstrap({ emailDomain: domain });
                        }
                      }
                    }}
                    aria-invalid={Boolean(emailFieldError)}
                    className="form-input"
                    style={{
                      paddingLeft: 36,
                      borderColor: emailFieldError ? 'var(--status-danger-text)' : undefined,
                    }}
                  />
                  <Mail
                    size={16}
                    strokeWidth={1.6}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                </div>
                {emailFieldError && (
                  <p className="text-[11.5px] text-[var(--status-danger-text)] mt-1">
                    {emailFieldError}
                  </p>
                )}
              </div>

              <div>
                <label className="form-label" htmlFor="password-input">
                  Password
                </label>
                <div className="relative">
                  <input
                    id="password-input"
                    type={showPassword ? 'text' : 'password'}
                    required
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorMsg) setErrorMsg(null);
                    }}
                    onBlur={() => setPasswordTouched(true)}
                    aria-invalid={Boolean(passwordFieldError)}
                    className="form-input"
                    style={{
                      paddingLeft: 36,
                      paddingRight: 38,
                      borderColor: passwordFieldError ? 'var(--status-danger-text)' : undefined,
                    }}
                  />
                  <Lock
                    size={16}
                    strokeWidth={1.6}
                    className="absolute left-3 top-1/2 -translate-y-1/2 text-[var(--text-muted)]"
                  />
                  <button
                    type="button"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    onClick={() => setShowPassword((p) => !p)}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
                  >
                    {showPassword ? <EyeOff size={16} strokeWidth={1.6} /> : <Eye size={16} strokeWidth={1.6} />}
                  </button>
                </div>
                {passwordFieldError && (
                  <p className="text-[11.5px] text-[var(--status-danger-text)] mt-1">
                    {passwordFieldError}
                  </p>
                )}
              </div>

              <TurnstileWidget
                onVerify={(tok) => setTurnstileToken(tok)}
                onExpire={() => setTurnstileToken(null)}
                onError={() => setTurnstileToken(null)}
                theme={resolvedTheme}
                resetNonce={turnstileResetNonce}
              />

              <ProgressButton
                type="submit"
                busy={loading}
                progressLabel="Signing in..."
                idleContent={
                  <>
                    <LogIn size={16} strokeWidth={1.6} />
                    <span>Sign in with password</span>
                  </>
                }
                className="btn btn-primary w-full h-11 text-[13.5px]"
              />
            </form>

            <div className="flex items-center my-5 text-[var(--text-muted)] text-xs">
              <div className="flex-1 h-px bg-[var(--border-subtle)]" />
              <span className="px-3">or</span>
              <div className="flex-1 h-px bg-[var(--border-subtle)]" />
            </div>

            <button
              type="button"
              onClick={handleGoogleLogin}
              disabled={loading}
              className="btn w-full h-11 text-[13.5px]"
            >
              {singleAllowedDomain ? `Sign in with Google (@${singleAllowedDomain})` : 'Sign in with Google'}
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
              First-time users sign in with their official{' '}
              <span className="font-medium text-[var(--text-primary)]">
                {singleAllowedDomain ? `@${singleAllowedDomain}` : 'institutional Google'}
              </span>{' '}
              account. Your workspace membership and role are verified automatically.
            </p>

            <ProgressButton
              type="button"
              busy={loading}
              onClick={handleGoogleLogin}
              progressLabel="Connecting to Google..."
              idleContent={
                <span>
                  {singleAllowedDomain ? `Continue with Google (@${singleAllowedDomain})` : 'Continue with Google'}
                </span>
              }
              className="btn btn-primary w-full h-11 text-[13.5px]"
            />
          </div>
        )}

        <p className="mt-6 text-[11.5px] text-[var(--text-muted)] leading-relaxed">
          Protected by institution-scoped authentication and session security.
        </p>

        <div className="mt-4 space-y-2 text-center">
          <Link
            to="/manual"
            className="text-xs font-medium text-[var(--accent)] hover:underline inline-block"
          >
            Read user manual and grading rubrics
          </Link>
          <div className="flex items-center justify-center gap-4 text-[11.5px] text-[var(--text-secondary)]">
            <Link to="/privacy" className="hover:text-[var(--text-primary)] hover:underline">
              Privacy
            </Link>
            <Link to="/terms" className="hover:text-[var(--text-primary)] hover:underline">
              Terms
            </Link>
            <Link to="/delete-account" className="hover:text-[var(--status-danger-text)] hover:underline">
              Account deletion
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
