import React, { useMemo } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Scale, Trash2 } from 'lucide-react';
import { useBootstrap } from '../../context/BootstrapContext';

export const PrivacyPolicyScreen: React.FC = () => {
  const navigate = useNavigate();
  const { bootstrap } = useBootstrap();

  const institutionName = bootstrap.slug ? bootstrap.name : 'your institution';
  const domainLabel =
    bootstrap.allowedEmailDomains.length > 0
      ? bootstrap.allowedEmailDomains.map((d) => `@${d}`).join(', ')
      : 'institutional';
  const studentIdLabel = bootstrap.studentIdLabel || 'Student ID';

  const privacySections = useMemo(
    () => [
      {
        heading: '1. What Personal Data We Collect',
        body: [
          `Account & Identity Data: Full name, ${domainLabel} email address (via Google Sign-In or institutional credentials), bcrypt-hashed password (if you set an app password), role (Student, Team Lead, Faculty Mentor, or Admin), ${studentIdLabel}, branch/department, academic term, section, optional skills and interests (students), or department and faculty code (faculty mentors).`,
          'Academic & Project Data: Team memberships, invitations, join requests, leadership votes/transfers, project titles/abstracts/objectives, uploaded contribution proof files (up to 35 MB) and proof links, PDF team reports (up to 10 MB), peer votes, lead reviews, mentor feedback, consultation appointments, meeting summaries, attendance records, and phase/rubric evaluation marks.',
          'Mentor AI Interaction Data: Prompts submitted by faculty mentors to TrackMent AI, recent chat context (up to 12 turns), and approval-gated task records.',
          'Technical & Security Data: Strictly necessary authentication session tokens, OAuth security verifiers, theme preference, rate-limit counters, and security audit logs (actor ID, role, action, timestamp, and team ID).',
        ],
      },
      {
        heading: '2. Why We Collect Your Data',
        body: [
          `Verify ${domainLabel} eligibility and secure student and faculty accounts.`,
          'Operate project teams, milestone tracking, deliverable reviews, mentor consultations, attendance, and institutional rubric evaluations.',
          'Send academic workflow notifications (such as Mentor "Meet Me" summons, appointment updates, and faculty announcements).',
          'Provide AI-assisted project summaries and draft actions to faculty mentors for their assigned teams.',
          'Maintain platform security, prevent abuse, and preserve tamper-evident audit logs.',
        ],
      },
      {
        heading: '3. Who We Share Your Data With',
        body: [
          'We NEVER sell your personal data and NEVER share it with advertisers or data brokers.',
          `Authorized Institutional Users: Teammates, team leads, and assigned/requested faculty mentors at ${institutionName} view project deliverables, attendance, and academic progress. Team-formation directory listings hide student email addresses and mask peer ${studentIdLabel} values.`,
          'Cloud Infrastructure Providers: Encrypted PostgreSQL database, authentication, private file storage, and API hosting.',
          `Google LLC: Authenticates ${domainLabel} Google Workspace sign-ins.`,
          `AI Inference Providers: Process faculty Mentor AI queries (student names, ${studentIdLabel} values, emails, and spreadsheet files are stripped or pseudonymized before leaving TrackMent).`,
          'Transactional Email Providers: Deliver academic notification emails.',
          'Vercel Inc.: Hosts the web application.',
        ],
      },
      {
        heading: '4. Cookies, Fonts & Local Storage',
        body: [
          'TrackMent uses ZERO advertising pixels, analytics cookies, or session-replay trackers.',
          'We store only strictly necessary authentication tokens, OAuth security verifiers, and UI preferences in browser storage.',
        ],
      },
      {
        heading: '5. How Long We Keep Your Data',
        body: [
          `Active Account & Coursework Data: Retained while your account is active and in accordance with ${institutionName} academic record rules.`,
          'Soft-Deleted Draft Contributions: Purged within 7 days.',
          'AI Task Approvals & Audit Logs: AI task records are purged after 30 days; de-identified security audit logs are retained up to 365 days.',
          'Backups: Encrypted database backups rotate out automatically on the hosting schedule.',
        ],
      },
      {
        heading: '6. Your Rights & How to Use Them',
        body: [
          'Download Your Data: Go to Profile Settings → Privacy, Permissions & Your Data → Download My Data (JSON) to export your personal data archive and signed file links.',
          `Correct Your Data: Update your profile in Profile Settings (contact your institutional Grievance Officer for locked identifiers like ${studentIdLabel}).`,
          'Delete Your Account: Go to Profile Settings → Danger Zone → Delete Account (or visit /delete-account). Deleting your account removes your login credentials, profile, and draft files; in multi-member teams, confirmed team deliverables remain attributed only to "Former Member" so teammates’ evaluations are preserved.',
          'Withdraw Optional Permissions: Toggle off Faculty Broadcast Emails, Directory Visibility, or Browser Notifications anytime in Profile Settings.',
          'Regulatory Escalation: We do not sell or share personal information. You may escalate unresolved privacy grievances to your applicable data protection authority.',
        ],
      },
      {
        heading: '7. Students Under 18',
        body: [
          `TrackMent requires an authorized ${domainLabel} account and is never directed to children under 13. Undergraduate students under 18 participate solely under ${institutionName} enrollment and guardian authorization, with zero targeted advertising.`,
        ],
      },
      {
        heading: '8. Contact & Grievance Officer',
        body: [
          bootstrap.slug
            ? `${bootstrap.name} — TrackMent Project Governance Grievance Desk`
            : 'TrackMent Project Governance Grievance Desk (administered by your institution)',
          ...(bootstrap.branding.supportEmail
            ? [`Support & Privacy Contact: ${bootstrap.branding.supportEmail}`]
            : ['Contact your institution’s academic project coordinator or IT administrator for institution-specific data requests.']),
        ],
      },
    ],
    [bootstrap.branding.supportEmail, bootstrap.name, bootstrap.slug, domainLabel, institutionName, studentIdLabel]
  );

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
            <ShieldCheck className="w-4 h-4 text-[#1D63ED]" />
            <span className="text-sm font-extrabold text-[#0A2540]">Privacy Policy</span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/terms"
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1.5"
            >
              <Scale className="w-3.5 h-3.5 text-[#1D63ED]" />
              <span>Terms</span>
            </Link>
            <Link
              to="/delete-account"
              className="h-8 px-3 rounded-lg border border-[#FECDD3] bg-[#FFF1F2] hover:bg-rose-100 text-xs font-semibold text-[#BE123C] inline-flex items-center gap-1.5"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span>Delete Account</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 space-y-6">
        <section className="surface-card rounded-2xl p-6 sm:p-8 space-y-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] text-[11px] font-bold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>India DPDP Act • GDPR • US Privacy</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0A2540]">
            TrackMent Privacy Policy
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
            Plain-language data protection notice explaining what academic and identity data TrackMent collects, how it is protected, and how you can export or delete it.
          </p>
        </section>

        <div className="space-y-4">
          {privacySections.map((sec) => (
            <section key={sec.heading} className="surface-card rounded-xl p-5 sm:p-6 space-y-2.5">
              <h2 className="text-[15px] font-bold text-[#0A2540]">{sec.heading}</h2>
              <ul className="space-y-1.5 text-xs sm:text-[13px] text-slate-600 leading-relaxed list-disc pl-5">
                {sec.body.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
};
