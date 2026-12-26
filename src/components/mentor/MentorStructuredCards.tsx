import React from 'react';
import ReactMarkdown from 'react-markdown';
import remarkMath from 'remark-math';
import rehypeKatex from 'rehype-katex';
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  CartesianGrid,
} from 'recharts';
import {
  CheckCircle2,
  AlertTriangle,
  Calendar,
  FileText,
  Download,
  BarChart2,
  Award,
  Clock,
} from 'lucide-react';
import { exportStructuredTableToXlsx } from '../../services/mentor-ai.service';
import { MentorAiStructuredTable } from '../../types';
import { sanitizeExternalUrl } from '../../utils/url';

const CHART_COLORS = [
  '#0B4D88',
  '#328F81',
  '#A67827',
  '#0284C7',
  '#B34F5C',
  '#997027',
];

export const SafeFormattedMarkdown: React.FC<{ content: string; isUser?: boolean }> = ({
  content,
  isUser = false,
}) => {
  if (isUser) {
    return <div className="text-[13px] leading-relaxed whitespace-pre-wrap break-words">{content}</div>;
  }

  return (
    <div className="text-[13px] leading-relaxed space-y-2 break-words mentor-markdown">
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[rehypeKatex]}
        skipHtml
        components={{
          h1: ({ children }) => (
            <h3 className="text-[14px] font-extrabold text-[#0A2540] pt-1">{children}</h3>
          ),
          h2: ({ children }) => (
            <h3 className="text-[13.5px] font-extrabold text-[#0A2540] pt-1">{children}</h3>
          ),
          h3: ({ children }) => (
            <h4 className="text-xs font-extrabold uppercase tracking-wide text-[#0B4D88] pt-1">
              {children}
            </h4>
          ),
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => <ul className="list-disc pl-4 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal pl-4 space-y-1">{children}</ol>,
          li: ({ children }) => <li className="leading-relaxed">{children}</li>,
          strong: ({ children }) => (
            <strong className="font-bold text-[#0A2540]">{children}</strong>
          ),
          a: ({ href, children }) => {
            const safeHref = sanitizeExternalUrl(href);
            if (!safeHref) {
              return <span className="text-[var(--text-muted)]">{children}</span>;
            }
            return (
              <a
                href={safeHref}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#0B4D88] underline hover:opacity-80"
              >
                {children}
              </a>
            );
          },
          code: ({ className, children }) => {
            const isBlock = Boolean(className && className.includes('language-'));
            if (isBlock) {
              return (
                <pre className="p-2.5 rounded-lg bg-slate-900 text-slate-100 text-[11.5px] font-mono overflow-x-auto my-1.5">
                  <code>{children}</code>
                </pre>
              );
            }
            return (
              <code className="px-1 py-0.2 rounded bg-slate-100 border border-slate-200 font-mono text-[11.5px] text-[#0B4D88]">
                {children}
              </code>
            );
          },
        }}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
};

export const MentorStructuredCards: React.FC<{
  toolName?: string;
  data?: Record<string, unknown> | null;
  onExportComplete?: (fileName: string) => void;
}> = ({ toolName, data, onExportComplete }) => {
  if (!toolName || !data) return null;

  // 1. summarize_team_readiness
  if (toolName === 'summarize_team_readiness') {
    const status = String(data.evaluation_status || 'ON_TRACK');
    const progress = Number(data.progress_pct || 0);
    const teamName = String(data.team_name || 'Team');
    const teamCode = String(data.team_code || '');
    const redFlags = Array.isArray(data.red_flags) ? data.red_flags.map(String) : [];
    const rec = String(data.mentor_recommendation || '');
    const badgeCls =
      status === 'AT_RISK'
        ? 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
        : status === 'NEEDS_ATTENTION'
        ? 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
        : 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]';

    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2.5">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-extrabold text-[#0A2540]">
            {teamName} {teamCode ? `(${teamCode})` : ''} — Readiness
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeCls}`}>
            {status} • {progress}%
          </span>
        </div>
        {redFlags.length > 0 && (
          <div className="space-y-1">
            {redFlags.map((flag, i) => (
              <div key={i} className="text-[11px] text-[#BE123C] flex items-center gap-1.5">
                <AlertTriangle className="w-3 h-3 shrink-0" />
                <span>{flag}</span>
              </div>
            ))}
          </div>
        )}
        {rec && <p className="text-[11.5px] text-slate-600 bg-slate-50 p-2 rounded-lg">{rec}</p>}
      </div>
    );
  }

  // 2. get_pending_team_updates
  if (toolName === 'get_pending_team_updates') {
    const overdue = Array.isArray(data.overdue_teams) ? (data.overdue_teams as any[]) : [];
    const pendingReviews = Array.isArray(data.teams_with_pending_reviews)
      ? (data.teams_with_pending_reviews as any[])
      : [];

    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-[#0A2540] flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5 text-[#D97706]" />
          Pending Team Updates ({pendingReviews.length} review queues · {overdue.length} overdue)
        </div>
        {pendingReviews.map((t, idx) => (
          <div key={idx} className="text-[11.5px] px-2.5 py-1.5 rounded-lg bg-[#FFFBEB] border border-[#FDE68A] flex justify-between">
            <span className="font-semibold text-[#0A2540]">{t.team_name || `Team #${t.team_id}`}</span>
            <span className="font-mono text-[#B45309]">{t.pending_count ?? 0} pending</span>
          </div>
        ))}
      </div>
    );
  }

  // 3. get_team_absence_flags
  if (toolName === 'get_team_absence_flags') {
    const flagged = Array.isArray(data.flagged_students) ? (data.flagged_students as any[]) : [];
    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-[#0A2540] flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-[#BE123C]" />
          Attendance Flags — {String(data.team_name || 'Cohort')}
        </div>
        {flagged.length === 0 ? (
          <div className="text-[11.5px] text-[#15803D] flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> No students flagged for absences.
          </div>
        ) : (
          flagged.map((s, idx) => (
            <div key={idx} className="text-[11.5px] px-2.5 py-1.5 rounded-lg bg-[#FFF1F2] border border-[#FECDD3] flex justify-between">
              <span className="font-bold text-[#0A2540]">{s.full_name || s.name} ({s.usn || '—'})</span>
              <span className="font-mono text-[#BE123C]">{s.absences ?? s.attendance_pct ?? 'Flagged'}</span>
            </div>
          ))
        )}
      </div>
    );
  }

  // 4. get_meeting_history
  if (toolName === 'get_meeting_history') {
    const meetings = Array.isArray(data.meetings) ? (data.meetings as any[]) : [];
    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-[#0A2540] flex items-center gap-1.5">
          <Calendar className="w-3.5 h-3.5 text-[#1D63ED]" /> Recent Consultations ({meetings.length})
        </div>
        {meetings.slice(0, 5).map((m, idx) => (
          <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-200 text-[11.5px]">
            <div className="font-bold text-[#0A2540]">
              Meeting #{m.meeting_number ?? idx + 1} · {m.meeting_date ? new Date(m.meeting_date).toLocaleDateString() : ''}
            </div>
            {m.summary_notes && <div className="text-slate-600 mt-0.5">{m.summary_notes}</div>}
          </div>
        ))}
      </div>
    );
  }

  // 5. query_team_contributions
  if (toolName === 'query_team_contributions') {
    const contribs = Array.isArray(data.contributions) ? (data.contributions as any[]) : [];
    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2">
        <div className="text-xs font-extrabold text-[#0A2540] flex items-center gap-1.5">
          <FileText className="w-3.5 h-3.5 text-[#1D63ED]" /> Deliverables ({contribs.length})
        </div>
        {contribs.slice(0, 6).map((c, idx) => (
          <div key={idx} className="p-2 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between gap-2 text-[11.5px]">
            <span className="font-semibold text-[#0A2540] truncate">{c.title}</span>
            <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-white border">
              {c.status}
            </span>
          </div>
        ))}
      </div>
    );
  }

  // 6. generate_chart
  if (toolName === 'generate_chart') {
    const title = String(data.title || 'Cohort Metric Breakdown');
    const chartType = String(data.chart_type || data.chartType || 'bar').toLowerCase();
    const rawPoints = Array.isArray(data.data_points) ? (data.data_points as any[]) : [];
    const points = rawPoints.map((pt, idx) => ({
      name: String(pt.label || pt.name || `Item ${idx + 1}`),
      value: Number(pt.value || 0),
    }));

    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2.5">
        <div className="flex items-center justify-between text-xs font-extrabold text-[#0A2540]">
          <span className="flex items-center gap-1.5">
            <BarChart2 className="w-3.5 h-3.5 text-[#0B4D88]" /> {title}
          </span>
          {data.total_value != null && (
            <span className="font-mono text-[11px] text-[#0B4D88]">Total: {String(data.total_value)}</span>
          )}
        </div>
        {points.length === 0 ? (
          <div className="py-4 text-center text-xs text-slate-500">No chart data points available.</div>
        ) : chartType === 'pie' ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
            <div className="h-52 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={points}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    outerRadius={72}
                    innerRadius={36}
                    paddingAngle={2}
                  >
                    {points.map((_entry, idx) => (
                      <Cell key={`cell-${idx}`} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
            <div className="space-y-1.5">
              {points.map((pt, idx) => (
                <div key={idx} className="flex items-center justify-between text-xs">
                  <span className="inline-flex items-center gap-1.5 truncate text-[#0A2540] font-semibold">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ background: CHART_COLORS[idx % CHART_COLORS.length] }}
                    />
                    <span className="truncate">{pt.name}</span>
                  </span>
                  <span className="font-mono font-bold text-slate-600 shrink-0 ml-2">{pt.value}</span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="h-56 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={points} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" />
                <XAxis
                  dataKey="name"
                  tick={{ fontSize: 11, fill: '#475569' }}
                  interval={0}
                  angle={points.length > 5 ? -18 : 0}
                  textAnchor={points.length > 5 ? 'end' : 'middle'}
                />
                <YAxis tick={{ fontSize: 11, fill: '#475569' }} allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="value" radius={[4, 4, 0, 0]}>
                  {points.map((_entry, idx) => (
                    <Cell key={`bar-${idx}`} fill={CHART_COLORS[idx % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    );
  }

  // 7. export_academic_records
  if (toolName === 'export_academic_records') {
    const fileName = String(data.file_name || 'TrackMent_Academic_Report.xlsx');
    const columns = Array.isArray(data.columns) ? data.columns.map(String) : [];
    const rows = Array.isArray(data.preview_rows) ? (data.preview_rows as any[]) : [];
    const summary = String(data.summary || `${Number(data.total_records ?? rows.length)} records ready for export.`);

    const handleDownload = async () => {
      const table: MentorAiStructuredTable = {
        title: fileName.replace(/\.xlsx$/i, ''),
        fileName,
        columns,
        rows,
      };
      await exportStructuredTableToXlsx(table);
      onExportComplete?.(fileName);
    };

    return (
      <div className="mt-3 rounded-xl border border-[#A7F3D0] bg-[#ECFDF5]/60 p-3.5 flex items-center justify-between gap-3">
        <div>
          <div className="text-xs font-extrabold text-[#15803D]">{fileName}</div>
          <div className="text-[11px] text-slate-600">{summary}</div>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          className="h-8 px-3 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
        >
          <Download className="w-3.5 h-3.5" /> Download .xlsx
        </button>
      </div>
    );
  }

  // 8. get_student_marks
  if (toolName === 'get_student_marks') {
    const rawTeams = Array.isArray(data.teams) ? (data.teams as any[]) : [];
    return (
      <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white p-3.5 space-y-2.5">
        <div className="text-xs font-extrabold text-[#0A2540] flex items-center gap-1.5">
          <Award className="w-3.5 h-3.5 text-[#1D63ED]" />
          Academic Marks Summary ({Number(data.total_records ?? rawTeams.length)} records)
        </div>
        {rawTeams.map((t, idx) => (
          <div key={idx} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11.5px] space-y-1">
            <div className="font-bold text-[#0A2540]">
              {t.team_name || `Team #${t.team_id}`} {t.team_code ? `(${t.team_code})` : ''}
            </div>
            {Array.isArray(t.members) &&
              t.members.map((m: any, j: number) => (
                <div key={j} className="flex justify-between text-slate-600 font-mono text-[11px]">
                  <span>{m.full_name} ({m.usn || '—'})</span>
                  <span>
                    P1: {m.phase1 ?? '—'} · P2: {m.phase2 ?? '—'} · P3: {m.phase3 ?? '—'}
                  </span>
                </div>
              ))}
          </div>
        ))}
      </div>
    );
  }

  return null;
};
