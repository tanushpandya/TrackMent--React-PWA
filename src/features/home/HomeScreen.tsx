import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUpRight, BookOpen, CheckCircle2, FileCheck2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useBootstrap } from '../../context/BootstrapContext';
import { ThemeToggle } from '../../components/common/ThemeToggle';
import { MagneticButton, SegmentedTabPill } from '../../components/common/MotionPrimitives';

type PreviewRole = 'student' | 'lead' | 'mentor';

const ROLE_PREVIEWS: Record<
  PreviewRole,
  {
    subtitle: string;
    headline: string;
    summary: string;
    metrics: { label: string; value: string; tone: string }[];
    highlights: string[];
  }
> = {
  student: {
    subtitle: 'Individual contributor',
    headline: 'Submit weekly proofs and review faculty attendance logs',
    summary:
      'Attach repositories or verified documents to milestone contributions, track review status in real time, and inspect published rubric evaluations.',
    metrics: [
      { label: 'Verified proofs', value: '12', tone: 'text-[var(--status-confirmed-text)]' },
      { label: 'Checkpoint score', value: '44 / 50', tone: 'text-[var(--accent)]' },
      { label: 'Logged sessions', value: '100%', tone: 'text-[var(--text-primary)]' },
    ],
    highlights: [
      'Attach links or PDF deliverables under structured weekly deliverables',
      'Inspect published rubric scores across every evaluation phase',
      'Check scheduled consultation times and recorded mentor notes',
    ],
  },
  lead: {
    subtitle: 'Team coordinator',
    headline: 'Verify squad deliverables and publish official phase reports',
    summary:
      'Coordinate peer recruitment, sign off teammate submissions before faculty review, maintain milestone checklists, and submit phase PDFs.',
    metrics: [
      { label: 'Awaiting sign-off', value: '3', tone: 'text-[var(--status-pending-text)]' },
      { label: 'Objectives done', value: '4 / 5', tone: 'text-[var(--status-confirmed-text)]' },
      { label: 'Completion rate', value: '82%', tone: 'text-[var(--accent)]' },
    ],
    highlights: [
      'Approve or return teammate proofs with clear review remarks',
      'Invite unallocated classmates or process incoming team join requests',
      'Upload primary and supplementary phase reports for verification',
    ],
  },
  mentor: {
    subtitle: 'Faculty advisor',
    headline: 'Review cohort progress with timelines and in-app PDF inspection',
    summary:
      'Monitor assigned teams across table and timeline views, grade institutional rubrics, publish notices, and review submitted reports securely.',
    metrics: [
      { label: 'Assigned squads', value: '8', tone: 'text-[var(--accent)]' },
      { label: 'Phase average', value: '86%', tone: 'text-[var(--status-confirmed-text)]' },
      { label: 'Pending reviews', value: '2', tone: 'text-[var(--status-pending-text)]' },
    ],
    highlights: [
      'Switch cleanly between cohort table and institutional phase Gantt view',
      'Inspect submitted team PDFs in memory with structured export naming',
      'Download complete rubric spreadsheets in XLSX format',
    ],
  },
};

const CAPABILITIES = [
  {
    title: 'Phase timeline tracking',
    desc: 'Structured checkpoints across project phases with clear priority status and milestone completion percentages.',
  },
  {
    title: 'Configurable rubric scoring',
    desc: 'Institution-defined evaluation criteria with team and individual scoring plus faculty-controlled result visibility.',
  },
  {
    title: 'Isolated PDF inspection',
    desc: 'Phase reports render in-memory through signed short-lived URLs with consistent team-coded downloads.',
  },
  {
    title: 'Consultation & attendance ledger',
    desc: 'Schedule mentor appointments, mark per-member attendance, and preserve permanent advising remarks.',
  },
  {
    title: 'Structured team formation',
    desc: 'Browse available students by department and skills, issue invitations, manage requests, and pair with faculty mentors.',
  },
  {
    title: 'Objectives & report slots',
    desc: 'Checklist tracking mapped directly to dedicated Primary and Supplementary report submission slots.',
  },
];

const SNAPSHOT_ROWS = [
  {
    item: 'Phase 2 architecture specification',
    meta: 'PDF report · Uploaded 18m ago',
    status: 'Verified',
    pillClass: 'bg-[var(--status-confirmed-bg)] text-[var(--status-confirmed-text)]',
  },
  {
    item: 'Backend sync service pull-request',
    meta: 'Contribution proof · Lead sign-off',
    status: 'In review',
    pillClass: 'bg-[var(--status-pending-bg)] text-[var(--status-pending-text)]',
  },
  {
    item: 'Biweekly faculty consultation',
    meta: 'Official ledger · 4 / 4 attended',
    status: 'Recorded',
    pillClass: 'bg-[var(--accent-soft)] text-[var(--accent)]',
  },
];

export const HomeScreen: React.FC = () => {
  const { user, profile, isMentor, isLead, isAdmin } = useAuth();
  const { bootstrap } = useBootstrap();
  const navigate = useNavigate();
  const [activeRole, setActiveRole] = useState<PreviewRole>('mentor');

  const dashboardRoute = profile
    ? isAdmin
      ? '/admin'
      : isMentor
      ? '/mentor/dashboard'
      : isLead
      ? '/lead/dashboard'
      : '/student/dashboard'
    : '/login';

  const preview = ROLE_PREVIEWS[activeRole];

  return (
    <div className="min-h-[100dvh] flex flex-col bg-[var(--surface-canvas)] text-[var(--text-primary)]">
      {/* Top Navigation */}
      <header className="sticky top-0 z-40 border-b border-[var(--border-subtle)] bg-[var(--surface-nav)]/95 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link to="/home" className="flex items-center gap-2.5 min-w-0">
            <img
              src={bootstrap.branding.logoUrl || '/images/trackment_logo.png'}
              alt={bootstrap.name || 'TrackMent'}
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = '/images/trackment_logo.png';
              }}
              className="w-8 h-8 rounded-[8px] object-cover border border-[var(--border-subtle)] shrink-0"
            />
            <span className="text-[15px] font-medium tracking-tight text-[var(--text-primary)] truncate">
              {bootstrap.name || 'TrackMent'}
            </span>
          </Link>

          <nav
            aria-label="Landing sections"
            className="hidden md:flex items-center gap-6 text-[13px] font-normal text-[var(--text-secondary)]"
          >
            <a href="#preview" className="hover:text-[var(--text-primary)] transition-colors">
              Workspace preview
            </a>
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors">
              Capabilities
            </a>
            <Link to="/manual" className="hover:text-[var(--text-primary)] transition-colors">
              User manual
            </Link>
            <Link to="/terms" className="hover:text-[var(--text-primary)] transition-colors">
              Terms and privacy
            </Link>
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            <ThemeToggle compact />
            <Link
              to="/manual"
              className="hidden sm:inline-flex h-10 px-3.5 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[13px] font-medium text-[var(--text-primary)] items-center gap-1.5 transition-colors"
            >
              <BookOpen className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.6} />
              <span>Guide</span>
            </Link>
            <button
              type="button"
              onClick={() => navigate(user ? dashboardRoute : '/login')}
              className="btn btn-primary h-10 px-4 text-[13px]"
            >
              <span>{user ? 'Open workspace' : 'Sign in'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-12 sm:py-16 space-y-20 sm:space-y-24">
        {/* Hero Split Layout (Left copy + Right real product workspace snapshot) */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-12 items-center">
          <div className="lg:col-span-6 space-y-6 text-left">
            <h1 className="text-[32px] sm:text-[42px] font-medium tracking-tight text-[var(--text-primary)] leading-[1.15]">
              Academic project governance for students, leads, and faculty mentors.
            </h1>

            <p className="text-[15px] sm:text-[16px] text-[var(--text-secondary)] leading-relaxed max-w-xl">
              Record deliverable proofs, coordinate mentor consultations, keep verified attendance
              logs, and evaluate institutional rubrics from initial team formation to final defense.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <MagneticButton
                type="button"
                onClick={() => navigate(user ? dashboardRoute : '/login')}
                className="btn btn-primary h-[46px] px-5 rounded-[9px] text-[14px]"
              >
                <span>{user ? 'Open my dashboard' : 'Sign in with institution account'}</span>
                <ArrowUpRight className="w-4 h-4" strokeWidth={1.6} />
              </MagneticButton>
              <Link
                to="/manual"
                className="h-[46px] px-5 rounded-[9px] border border-[var(--border-subtle)] bg-[var(--surface-elevated)] hover:bg-[var(--surface-subtle)] text-[var(--text-primary)] text-[14px] font-medium inline-flex items-center gap-2 transition-colors"
              >
                <BookOpen className="w-4 h-4 text-[var(--text-muted)]" strokeWidth={1.6} />
                <span>Read manual</span>
              </Link>
            </div>
          </div>

          {/* Focal Moment 1: Grounded Product Checkpoint Snapshot */}
          <div className="lg:col-span-6">
            <div className="surface-card rounded-[14px] p-5 space-y-4">
              <div className="flex items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <FileCheck2 className="w-4 h-4 text-[var(--accent)] shrink-0" strokeWidth={1.6} />
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium text-[var(--text-primary)] truncate">
                      Cohort checkpoint overview
                    </div>
                    <div className="text-[12px] text-[var(--text-muted)] truncate">
                      Team TM-248 · Phase 2 verification
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[12px] px-2.5 py-1 rounded-[6px] bg-[var(--surface-subtle)] border border-[var(--border-subtle)] text-[var(--text-primary)] shrink-0">
                  44 / 50
                </span>
              </div>

              <div className="space-y-2.5">
                {SNAPSHOT_ROWS.map((row) => (
                  <div
                    key={row.item}
                    className="p-3 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {row.item}
                      </div>
                      <div className="text-[11.5px] text-[var(--text-muted)] mt-0.5 truncate">
                        {row.meta}
                      </div>
                    </div>
                    <span
                      className={`shrink-0 px-2 py-0.5 rounded-[6px] text-[11px] font-medium ${row.pillClass}`}
                    >
                      {row.status}
                    </span>
                  </div>
                ))}
              </div>

              <div className="pt-1 flex items-center justify-between text-[12px] text-[var(--text-muted)]">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-[var(--status-confirmed-text)]" strokeWidth={1.6} />
                  Signed PDF inspection active
                </span>
                <span className="font-mono text-[var(--text-secondary)]">Phase 2 of 3</span>
              </div>
            </div>
          </div>
        </section>

        {/* Focal Moment 2: Interactive Role Workspace Preview */}
        <section id="preview" className="space-y-6">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div>
              <h2 className="text-[22px] sm:text-[26px] font-medium text-[var(--text-primary)]">
                Workspace views by role
              </h2>
              <p className="text-[14px] text-[var(--text-secondary)] mt-1">
                Switch between student, team lead, and mentor views to see each workflow.
              </p>
            </div>

            <SegmentedTabPill
              ariaLabel="Preview role view"
              activeId={activeRole}
              onChange={(id) => setActiveRole(id as PreviewRole)}
              items={[
                { id: 'student', label: 'Student' },
                { id: 'lead', label: 'Team lead' },
                { id: 'mentor', label: 'Faculty mentor' },
              ]}
            />
          </div>

          <div className="surface-card rounded-[14px] p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-4">
              <span className="inline-block px-2.5 py-1 rounded-[6px] bg-[var(--accent-soft)] text-[var(--accent)] border border-[var(--border-subtle)] text-[12px] font-medium">
                {preview.subtitle}
              </span>
              <h3 className="text-[20px] sm:text-[24px] font-medium text-[var(--text-primary)] leading-snug">
                {preview.headline}
              </h3>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                {preview.summary}
              </p>
              <ul className="space-y-2.5 pt-1">
                {preview.highlights.map((item) => (
                  <li
                    key={item}
                    className="flex items-start gap-2.5 text-[13.5px] text-[var(--text-primary)]"
                  >
                    <CheckCircle2
                      className="w-4 h-4 text-[var(--status-confirmed-text)] shrink-0 mt-0.5"
                      strokeWidth={1.6}
                    />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="lg:col-span-5 grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-1 gap-3">
              {preview.metrics.map((m) => (
                <div
                  key={m.label}
                  className="p-4 rounded-[8px] border border-[var(--border-subtle)] bg-[var(--surface-subtle)] flex items-center justify-between"
                >
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {m.label}
                  </span>
                  <span className={`text-[18px] font-medium font-mono tabular-nums ${m.tone}`}>
                    {m.value}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Capabilities Grid (Clean typographic cards without repetitive icon boxes) */}
        <section id="features" className="space-y-6">
          <div>
            <h2 className="text-[22px] sm:text-[26px] font-medium text-[var(--text-primary)]">
              Built for verifiable project delivery
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-1">
              Structured workflows connecting weekly execution with institutional evaluation.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {CAPABILITIES.map((cap) => (
              <div key={cap.title} className="surface-card rounded-[14px] p-5 space-y-2">
                <h3 className="text-[15px] font-medium text-[var(--text-primary)]">
                  {cap.title}
                </h3>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">
                  {cap.desc}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>

      {/* Footer */}
      <footer className="border-t border-[var(--border-subtle)] bg-[var(--surface-nav)] py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-[12.5px] text-[var(--text-secondary)]">
          <div className="font-medium text-[var(--text-primary)]">
            {bootstrap.name || 'TrackMent'} — Academic project portal
          </div>
          <div className="flex items-center gap-6">
            <Link to="/manual" className="hover:text-[var(--text-primary)] transition-colors">
              User manual
            </Link>
            <Link to="/terms" className="hover:text-[var(--text-primary)] transition-colors">
              Terms and privacy
            </Link>
            <Link to="/login" className="font-medium text-[var(--accent)] hover:underline">
              Sign in
            </Link>
          </div>
        </div>
      </footer>
    </div>
  );
};
