import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Sparkles,
  ShieldAlert,
  Send,
  Square,
  RefreshCw,
  AlertTriangle,
  WifiOff,
  Clock,
  Lock,
  CheckCircle2,
  XCircle,
  Download,
  Bot,
  User,
  Users,
  ArrowLeft,
  Loader2,
  FileSpreadsheet,
  RotateCcw,
  BookOpen,
} from 'lucide-react';
import { MentorCommandsGuide } from '../../components/mentor/MentorCommandsGuide';
import {
  MentorStructuredCards,
  SafeFormattedMarkdown,
} from '../../components/mentor/MentorStructuredCards';
import { MentorCommandCatalogue } from '../../utils/mentorCommandCatalogue';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { TeamService } from '../../services/team.service';
import {
  MentorAiService,
  isMentorAiFeatureEnabled,
  exportStructuredTableToXlsx,
} from '../../services/mentor-ai.service';
import {
  isActionCardExpired,
  classifyAiHttpError,
} from '../../utils/mentor-ai-security';
import { sanitizeSpreadsheetText } from '../../utils/spreadsheet';
import {
  TeamModel,
  MentorAiChatMessage,
  MentorAiActionCard,
  MentorAiStructuredTable,
  AiTaskStatus,
} from '../../types';
import { PageHeader } from '../../components/common/PageHeader';

interface StatusBannerState {
  kind: 'RATE_LIMITED' | 'EXPIRED' | 'DISABLED' | 'AUTH' | 'ERROR';
  title: string;
  message: string;
}

const QUICK_PROMPTS: Array<{ label: string; prompt: string }> = [
  ...MentorCommandCatalogue.initialSuggestions.map((prompt) => ({
    label: prompt.split('.')[0],
    prompt,
  })),
];

function formatCountdown(expiresAtIso: string, nowMs: number): { expired: boolean; label: string } {
  const targetMs = Date.parse(expiresAtIso);
  if (Number.isNaN(targetMs)) {
    return { expired: true, label: 'Expired' };
  }
  const diffMs = targetMs - nowMs;
  if (diffMs <= 0) {
    return { expired: true, label: '00:00' };
  }
  const totalSeconds = Math.floor(diffMs / 1000);
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return {
    expired: false,
    label: `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`,
  };
}

function formatParamValue(value: unknown): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function getRiskBadgeStyle(riskLevel?: MentorAiActionCard['riskLevel']): string {
  switch (riskLevel) {
    case 'CRITICAL':
      return 'bg-rose-100 text-rose-800 border border-rose-300';
    case 'HIGH':
      return 'bg-rose-50 text-rose-700 border border-rose-200';
    case 'MEDIUM':
      return 'bg-amber-50 text-amber-800 border border-amber-200';
    case 'LOW':
    default:
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200';
  }
}

function getStatusBadge(status: AiTaskStatus): { label: string; style: string } {
  switch (status) {
    case 'COMPLETED':
      return { label: 'COMPLETED', style: 'bg-emerald-50 text-emerald-700 border border-emerald-200' };
    case 'EXECUTING':
    case 'APPROVED':
      return { label: 'EXECUTING', style: 'bg-blue-50 text-[#1D63ED] border border-blue-200' };
    case 'REJECTED':
      return { label: 'REJECTED', style: 'bg-slate-100 text-slate-600 border border-slate-200' };
    case 'EXPIRED':
      return { label: 'EXPIRED', style: 'bg-amber-50 text-amber-800 border border-amber-200' };
    case 'FAILED':
      return { label: 'FAILED', style: 'bg-rose-50 text-rose-700 border border-rose-200' };
    case 'PENDING_APPROVAL':
    default:
      return { label: 'PENDING APPROVAL', style: 'bg-[#EFF6FF] text-[#1D63ED] border border-[#BFDBFE]' };
  }
}

interface ActionConfirmationCardProps {
  card: MentorAiActionCard;
  isOnline: boolean;
  onApprove: (card: MentorAiActionCard) => void;
  onReject: (card: MentorAiActionCard) => void;
  onExpire: (taskId: string) => void;
}

const ActionConfirmationCard: React.FC<ActionConfirmationCardProps> = ({
  card,
  isOnline,
  onApprove,
  onReject,
  onExpire,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  const isTerminal =
    card.status === 'COMPLETED' ||
    card.status === 'REJECTED' ||
    card.status === 'EXPIRED';

  useEffect(() => {
    if (isTerminal) return;
    const interval = window.setInterval(() => {
      const current = Date.now();
      setNowMs(current);
      if (isActionCardExpired(card.expiresAt, current)) {
        onExpire(card.taskId);
      }
    }, 1000);
    return () => window.clearInterval(interval);
  }, [card.expiresAt, card.taskId, isTerminal, onExpire]);

  const countdown = formatCountdown(card.expiresAt, nowMs);
  const effectiveStatus: AiTaskStatus =
    !isTerminal && countdown.expired ? 'EXPIRED' : card.status;
  const statusInfo = getStatusBadge(effectiveStatus);
  const canAct =
    isOnline &&
    (effectiveStatus === 'PENDING_APPROVAL' || effectiveStatus === 'FAILED') &&
    !countdown.expired;
  const isBusy = effectiveStatus === 'EXECUTING' || effectiveStatus === 'APPROVED';

  const paramEntries = Object.entries(card.parameters || {});

  return (
    <div className="mt-3 rounded-xl border border-[#BFDBFE] bg-[#F8FBFF] p-4 shadow-2xs">
      <div className="flex flex-wrap items-start justify-between gap-2 pb-3 border-b border-[#D6E4EE]">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#1D63ED]">
              Proposed Action
            </span>
            <span className="px-2 py-0.5 rounded-md bg-white border border-[#D6E4EE] text-[10.5px] font-mono font-semibold text-[#0A2540]">
              {card.capabilityId}
            </span>
            {card.riskLevel && (
              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase ${getRiskBadgeStyle(card.riskLevel)}`}>
                {card.riskLevel} RISK
              </span>
            )}
          </div>
          <h3 className="text-[14px] font-bold text-[#0A2540] mt-1">{card.title}</h3>
          {card.subtitle && (
            <p className="text-[12px] text-slate-500 mt-0.5">{card.subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!isTerminal && (
            <span
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-mono font-semibold ${
                countdown.expired
                  ? 'bg-amber-50 text-amber-800 border border-amber-200'
                  : 'bg-white text-slate-600 border border-[#D6E4EE]'
              }`}
              title={`Expires at ${card.expiresAt}`}
            >
              <Clock className="w-3 h-3" />
              {countdown.expired ? 'Expired' : countdown.label}
            </span>
          )}
          <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${statusInfo.style}`}>
            {statusInfo.label}
          </span>
        </div>
      </div>

      {/* Target Team & Parameters */}
      <div className="mt-3 space-y-2.5">
        <div className="flex items-center gap-2 text-[12px] text-[#0A2540]">
          <Users className="w-3.5 h-3.5 text-[#1D63ED] shrink-0" />
          <span className="font-semibold text-slate-500">Target Team:</span>
          <span className="font-bold">
            {card.teamName || `Team #${card.teamId}`}
            {card.teamCode ? ` (${card.teamCode})` : ''}
          </span>
          <span className="text-[11px] font-mono text-slate-400">ID: {card.teamId}</span>
        </div>

        {paramEntries.length > 0 && (
          <div className="rounded-lg border border-[#D6E4EE] bg-white p-2.5">
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
              Action Parameters
            </div>
            <dl className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[12px]">
              {paramEntries.map(([key, val]) => (
                <div key={key} className="flex items-baseline gap-1.5 min-w-0">
                  <dt className="font-mono text-[11px] text-slate-500 shrink-0">{key}:</dt>
                  <dd className="font-medium text-[#0A2540] truncate" title={formatParamValue(val)}>
                    {formatParamValue(val)}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        )}

        {card.errorMessage && (effectiveStatus === 'FAILED' || effectiveStatus === 'EXPIRED') && (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-[12px] text-rose-700 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{card.errorMessage}</span>
          </div>
        )}
      </div>

      {/* Explicit Approval Controls */}
      <div className="mt-3.5 pt-3 border-t border-[#D6E4EE] flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-slate-500">
          {effectiveStatus === 'COMPLETED'
            ? 'Verified and executed by TrackMent backend.'
            : effectiveStatus === 'REJECTED'
            ? 'Action cancelled — no changes were applied.'
            : effectiveStatus === 'EXPIRED'
            ? 'Approval window elapsed. Ask the assistant to regenerate if still needed.'
            : effectiveStatus === 'FAILED'
            ? 'Execution failed. Review details and retry or reject.'
            : 'Requires explicit mentor approval before execution.'}
        </span>

        {(effectiveStatus === 'PENDING_APPROVAL' || effectiveStatus === 'FAILED' || isBusy) && (
          <div className="flex items-center gap-2 ml-auto">
            <button
              type="button"
              onClick={() => onReject(card)}
              disabled={!canAct || isBusy}
              className="btn btn-sm text-rose-700 border-rose-200 hover:bg-rose-50"
            >
              <XCircle className="w-3.5 h-3.5" />
              <span>Reject</span>
            </button>

            <button
              type="button"
              onClick={() => onApprove(card)}
              disabled={!canAct || isBusy}
              className="btn btn-sm btn-primary"
            >
              {isBusy ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Executing...</span>
                </>
              ) : effectiveStatus === 'FAILED' ? (
                <>
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Retry Approve &amp; Execute</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Approve &amp; Execute</span>
                </>
              )}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

interface StructuredTableReportCardProps {
  tableReport: MentorAiStructuredTable;
  onExport: (table: MentorAiStructuredTable) => Promise<void>;
}

const StructuredTableReportCard: React.FC<StructuredTableReportCardProps> = ({
  tableReport,
  onExport,
}) => {
  const [exporting, setExporting] = useState(false);

  const handleDownload = async () => {
    try {
      setExporting(true);
      await onExport(tableReport);
    } finally {
      setExporting(false);
    }
  };

  const columns = tableReport.columns || [];
  const rows = tableReport.rows || [];

  const getCellDisplay = (
    row: Record<string, unknown> | Array<string | number | boolean | null>,
    col: string,
    colIdx: number
  ): string => {
    const raw = Array.isArray(row) ? row[colIdx] : row[col];
    if (raw === null || raw === undefined) return '—';
    if (typeof raw === 'string' || typeof raw === 'number') {
      return sanitizeSpreadsheetText(raw);
    }
    if (typeof raw === 'boolean') return raw ? 'Yes' : 'No';
    return sanitizeSpreadsheetText(formatParamValue(raw));
  };

  return (
    <div className="mt-3 rounded-xl border border-[#D6E4EE] bg-white overflow-hidden shadow-2xs">
      <div className="px-4 py-3 bg-[#F8FAFC] border-b border-[#D6E4EE] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <FileSpreadsheet className="w-4 h-4 text-[#15803D] shrink-0" />
          <div className="min-w-0">
            <h3 className="text-[13px] font-bold text-[#0A2540] truncate">
              {tableReport.title || 'Structured Report Preview'}
            </h3>
            <p className="text-[11px] text-slate-500">
              {rows.length} {rows.length === 1 ? 'row' : 'rows'} &middot; {columns.length} columns
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleDownload}
          disabled={exporting || columns.length === 0}
          className="btn btn-sm"
        >
          {exporting ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Exporting...</span>
            </>
          ) : (
            <>
              <Download className="w-3.5 h-3.5 text-[#15803D]" />
              <span>Download Excel (.xlsx)</span>
            </>
          )}
        </button>
      </div>

      {columns.length > 0 ? (
        <div className="overflow-x-auto max-h-72">
          <table className="w-full text-left border-collapse text-[12px]">
            <thead className="bg-[#F1F5F9] sticky top-0 z-10 border-b border-[#D6E4EE]">
              <tr>
                {columns.map((col) => (
                  <th
                    key={col}
                    className="px-3 py-2 font-bold text-[#0A2540] whitespace-nowrap"
                  >
                    {col}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length}
                    className="px-3 py-6 text-center text-slate-400 italic"
                  >
                    No rows returned in this report.
                  </td>
                </tr>
              ) : (
                rows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-slate-50/80">
                    {columns.map((col, cIdx) => (
                      <td key={`${rIdx}-${col}`} className="px-3 py-2 text-slate-700 whitespace-nowrap">
                        {getCellDisplay(row, col, cIdx)}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-4 text-[12px] text-slate-500">No columns available to display.</div>
      )}
    </div>
  );
};

export const MentorAiAssistantScreen: React.FC = () => {
  const { user, profile, isMentor } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const featureEnabled = isMentorAiFeatureEnabled();
  const hasMentorAccess = Boolean(user && isMentor && profile?.role === 'MENTOR' && featureEnabled);

  const [teams, setTeams] = useState<TeamModel[]>([]);
  const [teamsLoading, setTeamsLoading] = useState(false);
  const [teamsError, setTeamsError] = useState<string | null>(null);
  const [selectedTeamId, setSelectedTeamId] = useState<number | undefined>(undefined);

  const [messages, setMessages] = useState<MentorAiChatMessage[]>([]);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [statusBanner, setStatusBanner] = useState<StatusBannerState | null>(null);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [slashDismissed, setSlashDismissed] = useState(false);
  const [slashHighlightIdx, setSlashHighlightIdx] = useState(0);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const slashSuggestions = useMemo(() => {
    if (!inputText.startsWith('/') || inputText.includes('\n')) return [];
    const q = inputText.slice(1).trim().toLowerCase();
    const all = MentorCommandCatalogue.getAllCommands();
    if (!q) return all;
    return all.filter(
      (c) => c.command.toLowerCase().includes(q) || c.description.toLowerCase().includes(q)
    );
  }, [inputText]);

  const showSlashPopup = !slashDismissed && slashSuggestions.length > 0;
  const [backendStatus, setBackendStatus] = useState<{
    online: boolean;
    mode: 'express' | 'edge';
    label: string;
  } | null>(null);

  useEffect(() => {
    if (!hasMentorAccess) return;
    MentorAiService.checkHealth().then(setBackendStatus).catch(() => {});
  }, [hasMentorAccess]);

  const abortControllerRef = useRef<AbortController | null>(null);
  const activeRequestIdRef = useRef<number>(0);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  // Live online/offline listener
  useEffect(() => {
    const handleOnline = () => setIsOnline(true);
    const handleOffline = () => setIsOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  // Load real assigned teams from Supabase (zero mock fallback)
  const loadAssignedTeams = useCallback(async () => {
    if (!user || !hasMentorAccess) return;
    try {
      setTeamsLoading(true);
      setTeamsError(null);
      const assignedTeams = await TeamService.fetchMentorTeams(user.id);
      setTeams(assignedTeams);
      setSelectedTeamId((prev) => {
        if (prev && assignedTeams.some((t) => t.id === prev)) return prev;
        return undefined;
      });
    } catch (err: any) {
      setTeamsError(err?.message || 'Unable to load your assigned teams.');
    } finally {
      setTeamsLoading(false);
    }
  }, [user, hasMentorAccess]);

  useEffect(() => {
    loadAssignedTeams();
  }, [loadAssignedTeams]);

  // Auto-scroll chat to newest message
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isSending]);

  // Abort any in-flight request on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  const surfaceHttpOrServiceError = useCallback((err: unknown) => {
    const anyErr = err as { status?: number; httpStatus?: number; code?: string; message?: string };
    const httpStatus = anyErr?.status ?? anyErr?.httpStatus;

    if (typeof httpStatus === 'number') {
      const classified = classifyAiHttpError(httpStatus, anyErr?.message);
      if (httpStatus === 429) {
        setStatusBanner({
          kind: 'RATE_LIMITED',
          title: 'Rate-Limit Cooldown Active (429)',
          message: classified.message,
        });
        return classified.message;
      }
      if (httpStatus === 410) {
        setStatusBanner({
          kind: 'EXPIRED',
          title: 'Task Window Expired (410)',
          message: classified.message,
        });
        return classified.message;
      }
      if (httpStatus === 503) {
        setStatusBanner({
          kind: 'DISABLED',
          title: 'AI Service Temporarily Disabled (503)',
          message: classified.message,
        });
        return classified.message;
      }
      if (httpStatus === 401 || httpStatus === 403) {
        setStatusBanner({
          kind: 'AUTH',
          title: `Authorization Error (${httpStatus})`,
          message: classified.message,
        });
        return classified.message;
      }
      setStatusBanner({
        kind: 'ERROR',
        title: `Request Error (${httpStatus})`,
        message: classified.message,
      });
      return classified.message;
    }

    const msg = anyErr?.message || 'Unable to reach Mentor AI service.';
    if (anyErr?.code === 'FEATURE_DISABLED' || anyErr?.code === 'SERVICE_UNAVAILABLE') {
      setStatusBanner({ kind: 'DISABLED', title: 'AI Assistant Disabled', message: msg });
    } else if (anyErr?.code === 'FORBIDDEN_ROLE' || anyErr?.code === 'FORBIDDEN' || anyErr?.code === 'UNAUTHORIZED') {
      setStatusBanner({ kind: 'AUTH', title: 'Access Denied', message: msg });
    } else if (anyErr?.code === 'RATE_LIMITED') {
      setStatusBanner({ kind: 'RATE_LIMITED', title: 'Rate-Limit Cooldown Active', message: msg });
    } else if (anyErr?.code === 'EXPIRED' || anyErr?.code === 'TASK_EXPIRED') {
      setStatusBanner({ kind: 'EXPIRED', title: 'Task Expired', message: msg });
    } else {
      setStatusBanner({ kind: 'ERROR', title: 'Assistant Error', message: msg });
    }
    return msg;
  }, []);

  const updateActionCardInMessages = useCallback(
    (taskId: string, updater: (card: MentorAiActionCard) => MentorAiActionCard) => {
      setMessages((prev) =>
        prev.map((m) =>
          m.actionCard && m.actionCard.taskId === taskId
            ? { ...m, actionCard: updater(m.actionCard) }
            : m
        )
      );
    },
    []
  );

  const handleCardExpire = useCallback(
    (taskId: string) => {
      updateActionCardInMessages(taskId, (card) => {
        if (card.status === 'COMPLETED' || card.status === 'REJECTED' || card.status === 'EXPIRED') {
          return card;
        }
        return {
          ...card,
          status: 'EXPIRED',
          errorMessage: 'Approval window expired before execution.',
        };
      });
    },
    [updateActionCardInMessages]
  );

  const handleSendMessage = async (promptOverride?: string) => {
    const text = (promptOverride ?? inputText).trim();
    if (!text || isSending || !hasMentorAccess || !profile) return;

    if (!isOnline) {
      showToast('You are offline. Reconnect before sending a prompt.', 'error');
      return;
    }

    const userMsg: MentorAiChatMessage = {
      id: `user-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      role: 'user',
      content: text,
      timestamp: new Date().toISOString(),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!promptOverride) setInputText('');
    setStatusBanner(null);
    setIsSending(true);

    abortControllerRef.current?.abort();
    const controller = new AbortController();
    abortControllerRef.current = controller;
    const reqId = ++activeRequestIdRef.current;

    try {
      const result = await MentorAiService.sendChat({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        activeTeamId: selectedTeamId,
        role: profile.role,
        signal: controller.signal,
      });

      if (reqId !== activeRequestIdRef.current || controller.signal.aborted) {
        return;
      }

      setMessages((prev) => [...prev, result.message]);
    } catch (err: any) {
      if (reqId !== activeRequestIdRef.current || controller.signal.aborted || err?.name === 'AbortError') {
        return;
      }
      const friendlyMsg = surfaceHttpOrServiceError(err);
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          content: friendlyMsg,
          timestamp: new Date().toISOString(),
          error: friendlyMsg,
        },
      ]);
    } finally {
      if (reqId === activeRequestIdRef.current) {
        setIsSending(false);
        abortControllerRef.current = null;
      }
    }
  };

  const handleCancelSend = () => {
    activeRequestIdRef.current += 1;
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsSending(false);
    showToast('Request cancelled.', 'info');
  };

  const handleApproveAction = async (card: MentorAiActionCard) => {
    if (!profile || !hasMentorAccess) return;

    if (!isOnline) {
      showToast('Cannot execute actions while offline.', 'error');
      return;
    }

    if (isActionCardExpired(card.expiresAt)) {
      handleCardExpire(card.taskId);
      setStatusBanner({
        kind: 'EXPIRED',
        title: 'Task Window Expired',
        message: 'This action card has expired and can no longer be approved.',
      });
      return;
    }

    updateActionCardInMessages(card.taskId, (c) => ({
      ...c,
      status: 'EXECUTING',
      errorMessage: undefined,
    }));

    try {
      const res = await MentorAiService.confirmAndExecuteAction({
        card,
        role: profile.role,
      });

      if (res.success && res.status === 'COMPLETED') {
        updateActionCardInMessages(card.taskId, (c) => ({
          ...c,
          status: 'COMPLETED',
          errorMessage: undefined,
        }));
        showToast(`${card.title} completed.`, 'success');
      } else if (res.status === 'EXPIRED') {
        updateActionCardInMessages(card.taskId, (c) => ({
          ...c,
          status: 'EXPIRED',
          errorMessage: res.error || 'Action task expired before execution.',
        }));
        setStatusBanner({
          kind: 'EXPIRED',
          title: 'Task Window Expired (410)',
          message: res.error || 'Action task expired before execution.',
        });
      } else {
        const errMsg = res.error || 'Backend execution did not return COMPLETED status.';
        updateActionCardInMessages(card.taskId, (c) => ({
          ...c,
          status: 'FAILED',
          errorMessage: errMsg,
        }));
        showToast(errMsg, 'error');
      }
    } catch (err: any) {
      const friendlyMsg = surfaceHttpOrServiceError(err);
      const anyErr = err as { status?: number; httpStatus?: number; code?: string };
      const code = anyErr?.status ?? anyErr?.httpStatus;
      updateActionCardInMessages(card.taskId, (c) => ({
        ...c,
        status: code === 410 || anyErr?.code === 'EXPIRED' ? 'EXPIRED' : 'FAILED',
        errorMessage: friendlyMsg,
      }));
      showToast(friendlyMsg, 'error');
    }
  };

  const handleRejectAction = async (card: MentorAiActionCard) => {
    if (!profile || !hasMentorAccess) return;

    if (!isOnline) {
      showToast('Cannot reject action while offline.', 'error');
      return;
    }

    try {
      await MentorAiService.rejectAction({
        taskId: card.taskId,
        reason: 'Rejected by faculty mentor in AI CommandBot.',
        role: profile.role,
      });
      updateActionCardInMessages(card.taskId, (c) => ({
        ...c,
        status: 'REJECTED',
        errorMessage: undefined,
      }));
      showToast('Proposed action rejected.', 'info');
    } catch (err: any) {
      const friendlyMsg = surfaceHttpOrServiceError(err);
      showToast(friendlyMsg, 'error');
    }
  };

  const handleExportTable = async (table: MentorAiStructuredTable) => {
    try {
      await exportStructuredTableToXlsx(table);
      showToast('Excel report downloaded safely.', 'success');
    } catch (err: any) {
      showToast(err?.message || 'Failed to export Excel report.', 'error');
    }
  };

  // Defensive Role & Feature Gate
  if (!isMentor || profile?.role !== 'MENTOR' || !featureEnabled) {
    return (
      <div className="page-animate py-8">
        <div className="surface-card max-w-lg mx-auto p-8 text-center">
          <div className="w-12 h-12 rounded-xl bg-rose-50 border border-rose-200 text-rose-600 flex items-center justify-center mx-auto mb-4">
            <Lock className="w-6 h-6" />
          </div>
          <h2 className="text-lg font-bold text-[#0A2540] mb-2">
            {!featureEnabled ? 'AI CommandBot Disabled' : 'Access Restricted'}
          </h2>
          <p className="text-[13px] text-slate-500 leading-relaxed mb-6">
            {!featureEnabled
              ? 'The Mentor AI CommandBot feature is currently disabled by environment policy.'
              : 'This workspace is restricted strictly to verified Faculty Mentors.'}
          </p>
          <button
            type="button"
            onClick={() => navigate(isMentor ? '/mentor/dashboard' : '/')}
            className="btn btn-primary"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Dashboard</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="page-animate space-y-4">
      <PageHeader
        eyebrow="FACULTY AI WORKSPACE"
        title="AI CommandBot"
        subtitle="Query assigned project cohorts, preview structured reports, and review mentor-approved actions."
        actions={
          <div className="flex items-center gap-2 flex-wrap">
            <div className="flex items-center gap-2 bg-white border border-[#D6E4EE] rounded-lg px-2.5 py-1.5 shadow-2xs">
              <Users className="w-3.5 h-3.5 text-[#1D63ED] shrink-0" />
              <label htmlFor="mentor-ai-team-scope" className="sr-only">
                Team scope
              </label>
              <select
                id="mentor-ai-team-scope"
                value={selectedTeamId ?? ''}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedTeamId(val ? Number(val) : undefined);
                }}
                disabled={teamsLoading}
                className="bg-transparent text-xs font-semibold text-[#0A2540] focus:outline-none max-w-[220px]"
              >
                <option value="">All Assigned Teams ({teams.length})</option>
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.teamCode ? `${t.teamCode} — ` : ''}
                    {t.teamName}
                  </option>
                ))}
              </select>
            </div>

            {backendStatus && (
              <span
                className={`px-2 py-1 rounded-full text-[11px] font-bold border ${
                  backendStatus.online
                    ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                    : 'bg-[#FFF1F2] text-[#BE123C] border-[#FECDD3]'
                }`}
              >
                {backendStatus.label}
              </span>
            )}

            <button
              type="button"
              onClick={() => setIsGuideOpen(true)}
              className="btn btn-sm"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#1D63ED]" />
              <span>Commands Guide</span>
            </button>

            <button
              type="button"
              onClick={loadAssignedTeams}
              disabled={teamsLoading}
              title="Refresh assigned teams"
              className="btn btn-sm"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${teamsLoading ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Refresh Teams</span>
            </button>
          </div>
        }
      />

      {/* Mandatory Prompt-Injection & Verification Disclaimer Banner */}
      <div
        role="note"
        className="rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 flex items-start gap-3 text-[12.5px] text-amber-950"
      >
        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
        <div>
          <span className="font-bold">Security &amp; Verification Notice: </span>
          AI output may reflect student-submitted data — always review action cards, target teams,
          and parameters before confirming.
        </div>
      </div>

      {/* Offline Status Banner */}
      {!isOnline && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center gap-3 text-[12.5px] text-rose-800"
        >
          <WifiOff className="w-4 h-4 text-rose-600 shrink-0" />
          <span>
            <strong>Offline detected:</strong> Network connectivity is unavailable. AI prompts and
            action approvals are paused until your connection is restored.
          </span>
        </div>
      )}

      {/* Teams Loading Error Banner */}
      {teamsError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 text-[12.5px] text-rose-800"
        >
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{teamsError}</span>
          </div>
          <button type="button" onClick={loadAssignedTeams} className="btn btn-sm">
            Retry
          </button>
        </div>
      )}

      {/* API / Rate-Limit / Auth / Expired / Disabled Status Banner */}
      {statusBanner && (
        <div
          role="alert"
          className={`rounded-xl border px-4 py-3 flex items-start justify-between gap-3 text-[12.5px] ${
            statusBanner.kind === 'RATE_LIMITED' || statusBanner.kind === 'EXPIRED'
              ? 'border-amber-200 bg-amber-50 text-amber-900'
              : 'border-rose-200 bg-rose-50 text-rose-800'
          }`}
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <div className="font-bold">{statusBanner.title}</div>
              <div className="mt-0.5">{statusBanner.message}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setStatusBanner(null)}
            className="text-xs font-semibold underline shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* Main Chat Container */}
      <div className="surface-card flex flex-col min-h-[540px] max-h-[calc(100vh-290px)] overflow-hidden">
        {/* Message Stream */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-5 space-y-4">
          {messages.length === 0 ? (
            <div className="py-8 max-w-2xl mx-auto text-center space-y-5">
              <div className="w-12 h-12 rounded-2xl bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] flex items-center justify-center mx-auto">
                <Sparkles className="w-6 h-6" />
              </div>
              <div>
                <h2 className="text-[16px] font-bold text-[#0A2540]">
                  Ask TrackMent AI CommandBot
                </h2>
                <p className="text-[13px] text-slate-500 mt-1 leading-relaxed">
                  Scoped strictly to your {teams.length} assigned{' '}
                  {teams.length === 1 ? 'team' : 'teams'}. Write actions always generate a
                  confirmation card requiring your explicit approval.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-left">
                {QUICK_PROMPTS.map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    disabled={isSending || !isOnline}
                    onClick={() => handleSendMessage(item.prompt)}
                    className="p-3 rounded-xl border border-[#D6E4EE] bg-white hover:bg-[#F8FBFF] hover:border-[#93C5FD] transition-colors text-left group disabled:opacity-50"
                  >
                    <div className="text-[12px] font-bold text-[#0A2540] group-hover:text-[#1D63ED]">
                      {item.label}
                    </div>
                    <div className="text-[11.5px] text-slate-500 mt-0.5 line-clamp-2">
                      {item.prompt}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <div
                  key={msg.id}
                  className={`flex gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-3xl rounded-2xl px-4 py-3 ${
                      isUser
                        ? 'bg-[#1D63ED] text-white shadow-2xs'
                        : msg.error
                        ? 'bg-rose-50 border border-rose-200 text-rose-900'
                        : 'bg-[#F8FAFC] border border-[#D6E4EE] text-[#0A2540]'
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1 flex-wrap">
                      <span
                        className={`text-[11px] font-bold ${
                          isUser ? 'text-blue-100' : 'text-slate-500'
                        }`}
                      >
                        {isUser ? profile?.fullName || 'Mentor' : 'AI CommandBot'}
                      </span>
                      {!isUser && msg.toolName && (
                        <span className="px-1.5 py-0.5 rounded bg-white border border-[#D6E4EE] text-[10px] font-mono text-slate-600">
                          {msg.toolName}
                        </span>
                      )}
                      <span
                        className={`text-[10px] ml-auto ${
                          isUser ? 'text-blue-100/80' : 'text-slate-400'
                        }`}
                      >
                        {new Date(msg.timestamp).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>

                    <SafeFormattedMarkdown content={msg.content} isUser={isUser} />

                    {!isUser && msg.structuredData && msg.toolName && (
                      <MentorStructuredCards
                        toolName={msg.toolName}
                        data={msg.structuredData}
                        onExportComplete={(fileName) =>
                          showToast(`Downloaded ${fileName}`, 'success')
                        }
                      />
                    )}

                    {!isUser && msg.tableReport && (
                      <StructuredTableReportCard
                        tableReport={msg.tableReport}
                        onExport={handleExportTable}
                      />
                    )}

                    {!isUser && msg.actionCard && (
                      <ActionConfirmationCard
                        card={msg.actionCard}
                        isOnline={isOnline}
                        onApprove={handleApproveAction}
                        onReject={handleRejectAction}
                        onExpire={handleCardExpire}
                      />
                    )}
                  </div>

                  {isUser && (
                    <div className="w-8 h-8 rounded-lg bg-[#0F4C81] text-white flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-4 h-4" />
                    </div>
                  )}
                </div>
              );
            })
          )}

          {isSending && (
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1D63ED] flex items-center justify-center shrink-0">
                <Loader2 className="w-4 h-4 animate-spin" />
              </div>
              <div className="rounded-2xl bg-[#F8FAFC] border border-[#D6E4EE] px-4 py-2.5 text-[12.5px] text-slate-600 flex items-center gap-3">
                <span>Analyzing assigned cohort context...</span>
                <button
                  type="button"
                  onClick={handleCancelSend}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-rose-200 bg-white text-rose-700 hover:bg-rose-50 text-[11px] font-semibold"
                >
                  <Square className="w-3 h-3 fill-current" />
                  <span>Cancel</span>
                </button>
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Composer with / Slash Command Popup */}
        <div className="relative border-t border-[#D6E4EE] bg-white">
          {showSlashPopup && (
            <div
              role="listbox"
              aria-label="Slash command suggestions"
              className="absolute bottom-full left-3 right-3 mb-2 rounded-xl border border-[#D6E4EE] bg-white shadow-lg max-h-64 overflow-y-auto z-20 divide-y divide-slate-100"
            >
              <div className="px-3.5 py-2 bg-[#F8FAFC] flex items-center justify-between text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <span>Slash Commands ({slashSuggestions.length})</span>
                <span className="font-normal normal-case text-slate-400">
                  Arrow keys to navigate · Enter to insert · Esc to close
                </span>
              </div>
              {slashSuggestions.map((item, idx) => {
                const active = idx === slashHighlightIdx;
                return (
                  <button
                    key={item.command}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onMouseEnter={() => setSlashHighlightIdx(idx)}
                    onClick={() => {
                      setInputText(item.command);
                      setSlashDismissed(false);
                      composerRef.current?.focus();
                    }}
                    className={`w-full px-3.5 py-2.5 text-left transition-colors ${
                      active ? 'bg-[#EFF6FF]' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="text-xs font-bold text-[#0A2540]">{item.command}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5">{item.description}</div>
                  </button>
                );
              })}
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendMessage();
            }}
            className="p-3 sm:p-4 flex items-end gap-2.5"
          >
            <button
              type="button"
              onClick={() => {
                setInputText('/');
                setSlashDismissed(false);
                setSlashHighlightIdx(0);
                composerRef.current?.focus();
              }}
              disabled={!isOnline || isSending}
              title="Insert / slash command"
              className="h-[46px] px-3 rounded-lg border border-[#D6E4EE] bg-slate-50 hover:bg-slate-100 text-xs font-mono font-bold text-[#0B4D88] shrink-0 disabled:opacity-50"
            >
              /
            </button>

            <textarea
              ref={composerRef}
              value={inputText}
              onChange={(e) => {
                setInputText(e.target.value);
                setSlashDismissed(false);
                setSlashHighlightIdx(0);
              }}
              onKeyDown={(e) => {
                if (showSlashPopup) {
                  if (e.key === 'ArrowDown') {
                    e.preventDefault();
                    setSlashHighlightIdx((i) => (i + 1) % slashSuggestions.length);
                    return;
                  }
                  if (e.key === 'ArrowUp') {
                    e.preventDefault();
                    setSlashHighlightIdx(
                      (i) => (i - 1 + slashSuggestions.length) % slashSuggestions.length
                    );
                    return;
                  }
                  if (e.key === 'Escape') {
                    e.preventDefault();
                    setSlashDismissed(true);
                    return;
                  }
                  if (e.key === 'Tab' || (e.key === 'Enter' && !e.shiftKey)) {
                    e.preventDefault();
                    const picked = slashSuggestions[slashHighlightIdx] || slashSuggestions[0];
                    if (picked) setInputText(picked.command);
                    return;
                  }
                }
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSendMessage();
                }
              }}
              placeholder={
                isOnline
                  ? 'Type / for commands, or ask about team progress, deliverables, marks, or exports...'
                  : 'Offline — reconnect to send prompts'
              }
              disabled={!isOnline || isSending}
              rows={2}
              className="form-textarea !min-h-[46px] max-h-32 flex-1 resize-none"
            />

            {isSending ? (
              <button
                type="button"
                onClick={handleCancelSend}
                className="btn btn-danger h-[46px] shrink-0"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>Cancel</span>
              </button>
            ) : (
              <button
                type="submit"
                disabled={!isOnline || !inputText.trim()}
                className="btn btn-primary h-[46px] shrink-0"
              >
                <Send className="w-4 h-4" />
                <span>Send</span>
              </button>
            )}
          </form>
        </div>
      </div>

      <MentorCommandsGuide
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        onCommandSelected={(cmd) => handleSendMessage(cmd)}
      />
    </div>
  );
};
