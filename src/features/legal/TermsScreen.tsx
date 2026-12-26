import React, { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Scale,
  ShieldCheck,
  Sparkles,
  ArrowLeft,
  CheckCircle2,
  Lock,
  FileText,
  Users,
  BookOpen,
} from 'lucide-react';
import { useBootstrap } from '../../context/BootstrapContext';

interface TldrTopic {
  id: string;
  label: string;
  question: string;
  answer: string;
  keyPoints: string[];
}

export const TermsScreen: React.FC = () => {
  const { bootstrap } = useBootstrap();
  const institutionName = bootstrap.slug ? bootstrap.name : 'TrackMent';
  const domainLabel =
    bootstrap.allowedEmailDomains.length > 0
      ? bootstrap.allowedEmailDomains.map((d) => `@${d}`).join(', ')
      : 'institutional';
  const studentIdLabel = bootstrap.studentIdLabel || 'Student ID';

  const tldrTopics = useMemo<TldrTopic[]>(
    () => [
      {
        id: 'auth',
        label:
          bootstrap.allowedEmailDomains.length === 1
            ? `Account & @${bootstrap.allowedEmailDomains[0]}`
            : 'Institutional Account',
        question: 'Who can sign in to TrackMent?',
        answer: `Only verified students, faculty mentors, and administrators with an authorized ${domainLabel} account can authenticate and access ${institutionName} project workspaces.`,
        keyPoints: [
          `Google OAuth and email sign-in enforce your institution's configured onboarding and domain rules (${domainLabel}).`,
          'Your role (Student, Team Lead, Mentor, or Admin) is automatically verified.',
          'Never share your account credentials or session tokens with others.',
        ],
      },
      {
        id: 'files',
        label: 'PDFs & Proof Uploads',
        question: 'How are our project reports and PDFs handled?',
        answer:
          'Uploaded reports and contribution proofs are stored privately in cloud storage and rendered inside TrackMent’s isolated in-app Blob PDF viewer via short-lived signed URLs.',
        keyPoints: [
          'Only authorized team members and assigned faculty mentors can view files.',
          'Downloaded PDFs are automatically named <team_name>_<submission_number>.pdf.',
          'Do not upload copyrighted third-party material or sensitive personal data.',
        ],
      },
      {
        id: 'marks',
        label: 'CIE Marks & Ledger',
        question: 'Are marks and attendance records official?',
        answer:
          'TrackMent records continuous evaluations, rubric scores, and consultation ledger attendance entered by your assigned faculty mentor.',
        keyPoints: [
          'Mentors control when evaluation marks become visible to students.',
          'Individual member scores are isolated so you only see your own marks.',
          'In case of any discrepancy, contact your faculty mentor directly.',
        ],
      },
      {
        id: 'privacy',
        label: 'Data & Privacy',
        question: 'What data does TrackMent store?',
        answer: `TrackMent stores only academic profile information (name, ${studentIdLabel}, branch, academic term), team membership, contribution logs, meeting remarks, and rubric evaluations.`,
        keyPoints: [
          'Zero third-party advertising or external data selling.',
          'Tenant-scoped security isolates data strictly by institution, team, and mentor assignment.',
          'Data is retained strictly for institutional project evaluation.',
        ],
      },
    ],
    [bootstrap.allowedEmailDomains, domainLabel, institutionName, studentIdLabel]
  );

  const [selectedTopicId, setSelectedTopicId] = useState<string>('auth');
  const activeTopic = tldrTopics.find((t) => t.id === selectedTopicId) || tldrTopics[0];

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 frosted-chrome border-b border-[#D6E4EE]">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link
            to="/home"
            className="inline-flex items-center gap-2 text-xs font-bold text-[#0A2540] hover:text-[#1D63ED] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>

          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-[#1D63ED]" />
            <span className="text-sm font-extrabold text-[#0A2540]">Terms &amp; Privacy</span>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to="/privacy"
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1.5"
            >
              <ShieldCheck className="w-3.5 h-3.5 text-[#1D63ED]" />
              <span>Privacy</span>
            </Link>
            <Link
              to="/manual"
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1.5"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#1D63ED]" />
              <span>User Manual</span>
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
        {/* Hero */}
        <section className="surface-card rounded-2xl p-6 sm:p-8 space-y-2">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] text-[11px] font-bold uppercase tracking-wider">
            <ShieldCheck className="w-3.5 h-3.5" />
            <span>Institutional Policy • {institutionName}</span>
          </span>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[#0A2540]">
            Terms of Use &amp; Privacy Notice
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 max-w-2xl leading-relaxed">
            Clear, student-friendly guidelines governing institutional access, document security,
            and academic evaluation records on TrackMent.
          </p>
        </section>

        {/* Interactive TL;DR Resolver */}
        <section className="surface-card rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#1D63ED]" />
            <div>
              <h2 className="text-base sm:text-lg font-extrabold text-[#0A2540]">
                Interactive TL;DR Resolver
              </h2>
              <p className="text-xs text-slate-500">
                Select a topic below for an instant plain-English summary.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {tldrTopics.map((topic) => {
              const active = topic.id === activeTopic.id;
              return (
                <button
                  key={topic.id}
                  type="button"
                  onClick={() => setSelectedTopicId(topic.id)}
                  className={`h-9 px-3.5 rounded-lg text-xs font-bold border transition-colors ${
                    active
                      ? 'bg-[#1D63ED] text-white border-[#1D63ED] shadow-sm'
                      : 'bg-white text-slate-600 border-[#D6E4EE] hover:border-[#1D63ED] hover:text-[#0A2540]'
                  }`}
                >
                  {topic.label}
                </button>
              );
            })}
          </div>

          <div className="p-5 rounded-xl bg-slate-50/90 border border-[#D6E4EE] space-y-3">
            <h3 className="text-sm sm:text-base font-bold text-[#0A2540]">
              {activeTopic.question}
            </h3>
            <p className="text-xs sm:text-sm text-slate-700 leading-relaxed">
              {activeTopic.answer}
            </p>
            <ul className="space-y-2 pt-1">
              {activeTopic.keyPoints.map((pt) => (
                <li key={pt} className="flex items-start gap-2 text-xs text-slate-700">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                  <span>{pt}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Full Policy Sections */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="surface-card rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0A2540] font-bold text-sm">
              <Lock className="w-4 h-4 text-[#1D63ED]" />
              <span>1. Authentication &amp; Role Access</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Access is restricted to authorized {domainLabel} accounts. Attempting to bypass role
              guards, impersonate another student or faculty member, or tamper with team records
              violates institutional conduct policies.
            </p>
          </div>

          <div className="surface-card rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0A2540] font-bold text-sm">
              <FileText className="w-4 h-4 text-[#1D63ED]" />
              <span>2. Academic Submissions &amp; Proofs</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              All uploaded PDFs, reports, and contribution proofs must represent authentic student
              work. Team Leads and Mentors may review, verify, or request revisions on submitted
              deliverables.
            </p>
          </div>

          <div className="surface-card rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0A2540] font-bold text-sm">
              <Users className="w-4 h-4 text-[#1D63ED]" />
              <span>3. Team Membership &amp; Mentorship</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Students may join one active project team at a time. Faculty mentors may accept or
              relinquish team supervision in accordance with department allocation rules.
            </p>
          </div>

          <div className="surface-card rounded-xl p-5 space-y-2">
            <div className="flex items-center gap-2 text-[#0A2540] font-bold text-sm">
              <ShieldCheck className="w-4 h-4 text-[#1D63ED]" />
              <span>4. Reporting Content &amp; AI-Assisted Mentorship</span>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Any student or faculty member can report a deliverable, link, or report for copyright,
              plagiarism, privacy/PII, or abuse. TrackMent AI assists mentors in summarizing progress
              and drafting actions; mentors review and approve every write action.
            </p>
          </div>

          <div className="surface-card rounded-xl p-5 space-y-2 md:col-span-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-[#0A2540] font-bold text-sm">
                <ShieldCheck className="w-4 h-4 text-[#1D63ED]" />
                <span>5. Account Termination &amp; Data Rights</span>
              </div>
              <div className="flex items-center gap-3 text-xs font-semibold">
                <Link to="/privacy" className="text-[#1D63ED] hover:underline">
                  Read Full Privacy Policy →
                </Link>
                <Link to="/delete-account" className="text-[#BE123C] hover:underline">
                  Account Deletion Portal →
                </Link>
              </div>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              You may export your personal data archive (JSON) or delete your TrackMent account at any
              time from Profile Settings. Misuse, unauthorized access attempts, or academic dishonesty
              may result in suspension under {bootstrap.slug ? `${bootstrap.name}` : 'institutional'} regulations.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
};
