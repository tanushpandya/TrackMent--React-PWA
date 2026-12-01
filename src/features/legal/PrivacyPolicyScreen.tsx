import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, ShieldCheck, Scale, Trash2 } from 'lucide-react';

const PRIVACY_SECTIONS = [
  {
    heading: '1. What Personal Data We Collect',
    body: [
      'Account & Identity Data: Full name, @rvce.edu.in email address (via Google Sign-In), bcrypt-hashed password (if you set an app password), role (Student, Team Lead, or Faculty Mentor), University Seat Number (USN), branch, semester, section, optional skills and interests (students), or department and 4-digit faculty code (faculty mentors).',
      'Academic & Project Data: Team memberships, invitations, join requests, leadership votes/transfers, project titles/abstracts/objectives, uploaded contribution proof files (up to 35 MB) and proof links, PDF team reports (up to 10 MB), peer votes, lead reviews, mentor feedback, consultation appointments, meeting summaries, attendance records, and phase/rubric evaluation marks.',
      'Mentor AI Interaction Data: Prompts submitted by faculty mentors to TrackMent AI, recent chat context (up to 12 turns), and approval-gated task records.',
      'Technical & Security Data: Strictly necessary authentication session tokens, OAuth security verifiers, theme preference, rate-limit counters, and security audit logs (actor ID, role, action, timestamp, and team ID).',
    ],
  },
  {
    heading: '2. Why We Collect Your Data',
    body: [
      'Verify @rvce.edu.in eligibility and secure student and faculty accounts.',
      'Operate project teams, milestone tracking, deliverable reviews, mentor consultations, attendance, and RVCE rubric evaluations.',
      'Send academic workflow notifications (such as Mentor "Meet Me" summons, appointment updates, and faculty announcements).',
      'Provide AI-assisted project summaries and draft actions to faculty mentors for their assigned teams.',
      'Maintain platform security, prevent abuse, and preserve tamper-evident audit logs.',
    ],
  },
  {
    heading: '3. Who We Share Your Data With',
    body: [
      'We NEVER sell your personal data and NEVER share it with advertisers or data brokers.',
      'Authorized RVCE Users: Teammates, team leads, and assigned/requested faculty mentors view project deliverables, attendance, and academic progress. Team-formation directory listings hide student email addresses and mask peer USNs.',
      'Supabase Inc.: Cloud PostgreSQL database, GoTrue authentication, private file storage, and serverless Edge Functions.',
      'Google LLC: Authenticates @rvce.edu.in Google Workspace sign-ins.',
      'Groq Inc.: Processes faculty Mentor AI queries (student names, USNs, emails, and spreadsheet files are stripped or pseudonymized before leaving TrackMent).',
      'Brevo / Resend: Delivers academic notification emails.',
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
      'Active Account & Coursework Data: Retained while your account is active and in accordance with RVCE academic record rules.',
      'Soft-Deleted Draft Contributions: Purged within 7 days.',
      'AI Task Approvals & Audit Logs: AI task records are purged after 30 days; de-identified security audit logs are retained up to 365 days.',
      'Backups: Encrypted database backups rotate out automatically on the hosting schedule.',
    ],
  },
  {
    heading: '6. Your Rights & How to Use Them',
    body: [
      'Download Your Data: Go to Profile Settings → Privacy, Permissions & Your Data → Download My Data (JSON) to export your personal data archive and signed file links.',
      'Correct Your Data: Update your profile in Profile Settings (contact the Grievance Officer for locked institutional identifiers like USN).',
      'Delete Your Account: Go to Profile Settings → Danger Zone → Delete Account (or visit /delete-account). Deleting your account removes your login credentials, profile, and draft files; in multi-member teams, confirmed team deliverables remain attributed only to "Former Member" so teammates’ evaluations are preserved.',
      'Withdraw Optional Permissions: Toggle off Faculty Broadcast Emails, Directory Visibility, or Browser Notifications anytime in Profile Settings.',
      'US CCPA/CPRA Notice & Regulatory Escalation: We do not sell or share personal information. You may escalate unresolved privacy grievances to the Data Protection Board of India or your local supervisory authority.',
    ],
  },
  {
    heading: '7. Students Under 18',
    body: [
      'TrackMent requires an @rvce.edu.in institutional account and is never directed to children under 13. First-year undergraduate students under 18 participate solely under RVCE institutional enrollment and guardian authorization, with zero targeted advertising.',
    ],
  },
  {
    heading: '8. Contact & Grievance Officer',
    body: [
      'R.V. College of Engineering (RVCE) — TrackMent Project Governance Grievance Desk',
      'Address: Mysore Rd, RV Vidyaniketan Post, Bengaluru, Karnataka 560059, India',
    ],
  },
];

export const PrivacyPolicyScreen: React.FC = () => {
  const navigate = useNavigate();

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
          {PRIVACY_SECTIONS.map((sec) => (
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
