import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Trash2, ShieldAlert, LogIn, UserCog, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';

export const PublicAccountDeletionInfoScreen: React.FC = () => {
  const { profile } = useAuth();
  const { bootstrap } = useBootstrap();
  const navigate = useNavigate();

  const domainText =
    bootstrap.allowedEmailDomains.length > 0
      ? bootstrap.allowedEmailDomains.map((d) => `@${d}`).join(', ')
      : 'institutional';

  return (
    <div className="min-h-screen flex flex-col">
      <header className="sticky top-0 z-40 frosted-chrome border-b border-[#D6E4EE]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="inline-flex items-center gap-2 text-xs font-bold text-[#0A2540] hover:text-[#1D63ED] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2">
            <Trash2 className="w-4 h-4 text-[#BE123C]" />
            <span className="text-sm font-extrabold text-[#0A2540]">Account &amp; Data Deletion</span>
          </div>

          <Link
            to="/privacy"
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1.5"
          >
            <ShieldCheck className="w-3.5 h-3.5 text-[#1D63ED]" />
            <span>Privacy Policy</span>
          </Link>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="rounded-2xl border border-[#FECDD3] bg-[#FFF1F2] p-6 sm:p-7 space-y-3">
          <div className="flex items-center gap-2 text-[#BE123C] font-extrabold text-base sm:text-lg">
            <ShieldAlert className="w-5 h-5" />
            <span>Delete Your TrackMent Account</span>
          </div>
          <p className="text-xs sm:text-sm text-[#0A2540] leading-relaxed">
            {profile
              ? `Signed in as ${profile.email}. Open Profile Settings to download your personal data archive (JSON) or permanently delete your account.`
              : `Sign in with your ${domainText} account to immediately download your personal data archive or permanently delete your TrackMent account online.`}
          </p>
          <div>
            <button
              type="button"
              onClick={() => navigate(profile ? '/profile/edit' : '/login')}
              className={`h-9 px-4 rounded-lg text-xs font-bold text-white inline-flex items-center gap-2 transition-colors ${
                profile ? 'bg-[#BE123C] hover:bg-rose-700' : 'bg-[#1D63ED] hover:bg-[#1752C9]'
              }`}
            >
              {profile ? <UserCog className="w-4 h-4" /> : <LogIn className="w-4 h-4" />}
              <span>{profile ? 'Go to Profile Settings → Delete Account' : 'Sign In to Delete Account'}</span>
            </button>
          </div>
        </section>

        <section className="surface-card rounded-xl p-6 space-y-2.5">
          <h2 className="text-[15px] font-bold text-[#0A2540]">What Gets Deleted Immediately</h2>
          <ul className="space-y-1.5 text-xs sm:text-[13px] text-slate-600 leading-relaxed list-disc pl-5">
            <li>Your authentication record (login credentials, password hash, OAuth tokens, active sessions).</li>
            <li>Your TrackMent profile (name, email, USN, skills, interests, and communication preferences).</li>
            <li>Your pending/draft contributions and their uploaded proof files in private cloud storage.</li>
            <li>Solo-team records and team report PDFs if you are the sole member of a team.</li>
          </ul>
        </section>

        <section className="surface-card rounded-xl p-6 space-y-2.5">
          <h2 className="text-[15px] font-bold text-[#0A2540]">How Shared Team Coursework Is Handled</h2>
          <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">
            If you belong to a multi-member project team, confirmed deliverables already accepted into your team&apos;s milestone record remain intact with authorship anonymized to &quot;Former Member&quot; so your teammates&apos; academic grading is preserved.
          </p>
        </section>
      </main>
    </div>
  );
};
