import React, { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { AuthService } from '../../services/auth.service';

export const LoginCallbackScreen: React.FC = () => {
  const { status, user, profile, isAdmin, isMentor, isLead, retryAuth } = useAuth();
  const { team, loading: teamLoading } = useTeam();

  useEffect(() => {
    if (status === 'loading') return;
    if (status === 'error') {
      retryAuth().catch(() => {});
    }
  }, [status, retryAuth]);

  if (status === 'loading' || (status === 'ready' && !isMentor && !isAdmin && teamLoading && team === null)) {
    return (
      <div className="min-h-[100dvh] grid place-items-center bg-[var(--surface-canvas)] text-[var(--text-primary)] px-4">
        <div className="surface-card rounded-[14px] p-8 text-center max-w-sm w-full space-y-3">
          <img
            src="/images/trackment_logo.png"
            alt="TrackMent"
            className="w-12 h-12 mx-auto rounded-[10px] object-cover border border-[var(--border-subtle)]"
          />
          <div className="text-[15px] font-medium text-[var(--text-primary)]">
            Completing sign-in
          </div>
          <div className="text-xs text-[var(--text-secondary)]">
            Verifying your institutional credentials
          </div>
        </div>
      </div>
    );
  }

  if (status === 'guest' || !user) {
    return <Navigate to="/login" replace />;
  }

  if (status === 'needsInstitution') {
    return <Navigate to="/onboarding/institution" replace />;
  }

  if (isAdmin) {
    return <Navigate to="/admin" replace />;
  }

  if (status === 'newUser') {
    const detected = AuthService.detectEmailRole(user.email);
    return <Navigate to={detected === 'MENTOR' ? '/profile/faculty' : '/profile/student'} replace />;
  }

  if (profile) {
    if (isMentor || profile.role === 'MENTOR') {
      return <Navigate to="/mentor/dashboard" replace />;
    }
    const isLeader = Boolean(isLead || (team && team.leaderId === profile.id) || profile.role === 'TEAM_LEAD');
    return <Navigate to={isLeader ? '/lead/dashboard' : '/student/dashboard'} replace />;
  }

  return <Navigate to="/login" replace />;
};
