import React, { useEffect, useState, useCallback, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  Loader2,
  RefreshCw,
  ArrowLeft,
  Users,
  ClipboardCheck,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useToast } from '../../context/ToastContext';
import { AppointmentService } from '../../services/appointment.service';
import { TeamService } from '../../services/team.service';
import { AppointmentModel, ProfileModel, TeamModel } from '../../types';
import { Modal } from '../../components/common/Modal';
import { formatUserError } from '../../utils/errorSanitizer';

const HOURS = Array.from({ length: 11 }, (_, i) => 8 + i); // 8 AM .. 6 PM

const toLocalYyyyMmDd = (d: Date): string => {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
};

const formatHour = (h: number): string => {
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${String(h12).padStart(2, '0')}:00 ${period}`;
};

export const QueueMonitorScreen: React.FC = () => {
  const { user } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [teams, setTeams] = useState<TeamModel[]>([]);
  const [rostersByTeam, setRostersByTeam] = useState<Record<number, ProfileModel[]>>({});
  const [confirmedApts, setConfirmedApts] = useState<AppointmentModel[]>([]);
  const [pendingApts, setPendingApts] = useState<AppointmentModel[]>([]);
  const [loading, setLoading] = useState(true);
  const [actingId, setActingId] = useState<number | null>(null);

  const [selectedDayStr, setSelectedDayStr] = useState<string>(() => toLocalYyyyMmDd(new Date()));
  const [selectedAptModal, setSelectedAptModal] = useState<AppointmentModel | null>(null);

  // Dynamic day options around today (-1 .. +3 days)
  const dayOptions = useMemo(() => {
    const now = new Date();
    const list: { key: string; label: string; tag: string }[] = [];
    for (let offset = -1; offset <= 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      list.push({
        key: toLocalYyyyMmDd(d),
        label: d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }),
        tag: offset === 0 ? 'Today' : offset === 1 ? 'Tomorrow' : offset === -1 ? 'Yesterday' : '',
      });
    }
    return list;
  }, []);

  const loadQueueData = useCallback(async () => {
    if (!user) return;
    try {
      setLoading(true);
      const [mentorTeams, confirmed, pending] = await Promise.all([
        TeamService.fetchMentorTeams(user.id),
        AppointmentService.fetchConfirmedForMentor(user.id),
        AppointmentService.fetchPendingForMentor(user.id),
      ]);
      setTeams(mentorTeams);
      setConfirmedApts(confirmed);
      setPendingApts(pending);

      if (mentorTeams.length > 0) {
        const rosters = await TeamService.fetchBatchRosters(mentorTeams.map((t) => t.id));
        setRostersByTeam(rosters);
      }
    } catch (e) {
      console.error('Error loading queue monitor:', e);
      showToast('Could not load consultation queue', 'error');
    } finally {
      setLoading(false);
    }
  }, [user, showToast]);

  useEffect(() => {
    loadQueueData();
  }, [loadQueueData]);

  const handleConfirm = async (aptId: number) => {
    setActingId(aptId);
    try {
      await AppointmentService.confirm(aptId);
      showToast('Appointment confirmed!', 'success');
      setSelectedAptModal(null);
      await loadQueueData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not confirm appointment.'), 'error');
    } finally {
      setActingId(null);
    }
  };

  const handleReject = async (aptId: number) => {
    setActingId(aptId);
    try {
      await AppointmentService.reject(aptId, 'Mentor unavailable at requested slot.');
      showToast('Appointment request declined.', 'info');
      setSelectedAptModal(null);
      await loadQueueData();
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not decline appointment.'), 'error');
    } finally {
      setActingId(null);
    }
  };

  const handleCompleteAndLog = async (apt: AppointmentModel) => {
    setActingId(apt.id);
    try {
      await AppointmentService.complete(apt.id);
      setSelectedAptModal(null);
      navigate(`/mentor/ledger?teamId=${apt.teamId}&appointmentId=${apt.id}`);
    } catch (e: any) {
      showToast(formatUserError(e, 'Could not complete consultation.'), 'error');
    } finally {
      setActingId(null);
    }
  };

  const allDayAppointments = useMemo(() => {
    const combined = [...confirmedApts, ...pendingApts];
    return combined
      .filter((a) => {
        const slot = new Date(a.confirmedSlot || a.requestedSlot);
        return toLocalYyyyMmDd(slot) === selectedDayStr;
      })
      .sort(
        (a, b) =>
          new Date(a.confirmedSlot || a.requestedSlot).getTime() -
          new Date(b.confirmedSlot || b.requestedSlot).getTime()
      );
  }, [confirmedApts, pendingApts, selectedDayStr]);

  // Consultation number chips (#1 .. #N) ordered chronologically for selected day
  const consultationOrderMap = useMemo(() => {
    const map = new Map<number, number>();
    allDayAppointments.forEach((a, idx) => map.set(a.id, idx + 1));
    return map;
  }, [allDayAppointments]);

  const getTeam = (tid: number) => teams.find((t) => t.id === tid);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header Bar */}
      <div className="surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => navigate('/mentor/dashboard')}
              className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-[#0A2540] inline-flex items-center gap-1"
            >
              <ArrowLeft className="w-3.5 h-3.5" /> Dashboard
            </button>
            <span className="px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold font-mono">
              LIVE QUEUE MONITOR
            </span>
          </div>
          <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
            Consultation Schedule &amp; Queue Monitor
          </h1>
          <p className="text-xs text-slate-500">
            Real-time confirmed slots, pending requests, and one-click session logging.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => navigate('/mentor/triage')}
            className="h-8 px-3 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#1D63ED] text-xs font-semibold"
          >
            Open Split Triage ({pendingApts.length})
          </button>
          <button
            type="button"
            onClick={loadQueueData}
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Date Selector + Consultation Chips */}
      <div className="surface-card p-4 space-y-3">
        <div className="flex items-center gap-2 overflow-x-auto pb-1">
          {dayOptions.map((d) => (
            <button
              key={d.key}
              type="button"
              onClick={() => setSelectedDayStr(d.key)}
              className={`px-3.5 py-2 rounded-lg border text-xs font-semibold whitespace-nowrap transition-colors ${
                selectedDayStr === d.key
                  ? 'bg-[#0F4C81] border-[#0F4C81] text-white'
                  : 'bg-white border-[#D6E4EE] text-[#0A2540] hover:bg-slate-50'
              }`}
            >
              <span>{d.label}</span>
              {d.tag && (
                <span
                  className={`ml-1.5 px-1.5 py-0.2 rounded text-[10px] font-bold ${
                    selectedDayStr === d.key
                      ? 'bg-white/20 text-white'
                      : 'bg-[#EFF6FF] text-[#1D63ED]'
                  }`}
                >
                  {d.tag}
                </span>
              )}
            </button>
          ))}
        </div>

        {/* #1 .. #N Consultation Chips */}
        {allDayAppointments.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-slate-100">
            <span className="text-[11px] font-bold uppercase text-slate-500">Queue Order:</span>
            {allDayAppointments.map((apt, idx) => {
              const t = getTeam(apt.teamId);
              const isConfirmed = apt.status === 'CONFIRMED' || apt.status === 'IN_MEETING';
              return (
                <button
                  key={apt.id}
                  type="button"
                  onClick={() => setSelectedAptModal(apt)}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border inline-flex items-center gap-1.5 transition-colors ${
                    isConfirmed
                      ? 'bg-[#ECFDF5] border-[#A7F3D0] text-[#15803D]'
                      : 'bg-[#FFFBEB] border-[#FDE68A] text-[#B45309]'
                  }`}
                >
                  <span>#{idx + 1}</span>
                  <span>{t?.teamName || apt.teamName || `Team #${apt.teamId}`}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Main Split: Hourly Timeline + Pending Triage Sidebar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left 8 Cols: Hourly Timeline */}
        <div className="lg:col-span-8 surface-card p-5 space-y-3">
          <h2 className="text-[14.5px] font-bold text-[#0A2540] flex items-center gap-2">
            <Calendar className="w-4 h-4 text-[#1D63ED]" />
            Hourly Timeline ({selectedDayStr})
          </h2>

          {loading ? (
            <div className="py-16 text-center text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin mx-auto text-[#1D63ED]" />
            </div>
          ) : (
            <div className="divide-y divide-slate-100 border border-[#D6E4EE] rounded-xl overflow-hidden">
              {HOURS.map((hour) => {
                const hourApts = allDayAppointments.filter((a) => {
                  const dt = new Date(a.confirmedSlot || a.requestedSlot);
                  return dt.getHours() === hour;
                });

                return (
                  <div key={hour} className="flex min-h-[58px] bg-white">
                    <div className="w-24 px-3 py-3 bg-slate-50/80 border-r border-slate-100 text-[11px] font-mono font-bold text-slate-500 shrink-0">
                      {formatHour(hour)}
                    </div>
                    <div className="flex-1 p-2 flex flex-wrap gap-2 items-center">
                      {hourApts.length === 0 ? (
                        <span className="text-[11px] text-slate-300 font-medium px-2">Open window</span>
                      ) : (
                        hourApts.map((apt) => {
                          const teamObj = getTeam(apt.teamId);
                          const isConfirmed =
                            apt.status === 'CONFIRMED' || apt.status === 'IN_MEETING';
                          const orderNum = consultationOrderMap.get(apt.id);
                          return (
                            <button
                              key={apt.id}
                              type="button"
                              onClick={() => setSelectedAptModal(apt)}
                              className={`flex-1 min-w-[220px] text-left p-2.5 rounded-lg border transition-colors ${
                                isConfirmed
                                  ? 'bg-[#ECFDF5]/70 border-[#A7F3D0] hover:bg-[#ECFDF5]'
                                  : 'bg-[#FFFBEB]/80 border-[#FDE68A] hover:bg-[#FFFBEB]'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-extrabold text-[#0A2540]">
                                  #{orderNum} · {teamObj?.teamName || apt.teamName || `Team #${apt.teamId}`}
                                </span>
                                <span
                                  className={`text-[10px] font-bold font-mono uppercase ${
                                    isConfirmed ? 'text-[#15803D]' : 'text-[#B45309]'
                                  }`}
                                >
                                  {apt.status}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-600 truncate mt-0.5">
                                {new Date(apt.confirmedSlot || apt.requestedSlot).toLocaleTimeString([], {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                })}
                                {apt.agenda ? ` · ${apt.agenda}` : ''}
                              </div>
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right 4 Cols: All Pending Requests */}
        <div className="lg:col-span-4 surface-card p-5 space-y-3">
          <h2 className="text-[14.5px] font-bold text-[#0A2540] flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#D97706]" />
            Pending Requests ({pendingApts.length})
          </h2>

          {pendingApts.length === 0 ? (
            <p className="text-xs text-slate-500 py-6 text-center">
              All consultation requests have been reviewed.
            </p>
          ) : (
            <div className="space-y-2.5">
              {pendingApts.map((apt) => {
                const t = getTeam(apt.teamId);
                return (
                  <div
                    key={apt.id}
                    className="p-3.5 rounded-xl border border-[#D6E4EE] bg-white space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-extrabold text-[#0A2540]">
                        {t?.teamName || apt.teamName || `Team #${apt.teamId}`}
                      </span>
                      <span className="text-[10px] font-mono text-slate-500">
                        {new Date(apt.requestedSlot).toLocaleDateString([], {
                          month: 'short',
                          day: 'numeric',
                        })}{' '}
                        {new Date(apt.requestedSlot).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    {apt.agenda && <p className="text-[11.5px] text-slate-600">{apt.agenda}</p>}
                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        disabled={actingId === apt.id}
                        onClick={() => handleReject(apt.id)}
                        className="h-7 px-2.5 rounded-md border border-[#FECDD3] text-[#BE123C] text-[11px] font-semibold hover:bg-[#FFF1F2]"
                      >
                        Decline
                      </button>
                      <button
                        type="button"
                        disabled={actingId === apt.id}
                        onClick={() => handleConfirm(apt.id)}
                        className="h-7 px-3 rounded-md bg-[#15803D] text-white text-[11px] font-semibold hover:bg-emerald-800"
                      >
                        Confirm
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Slot Detail Modal */}
      {selectedAptModal && (
        <Modal
          isOpen={Boolean(selectedAptModal)}
          onClose={() => setSelectedAptModal(null)}
          title={
            getTeam(selectedAptModal.teamId)?.teamName ||
            selectedAptModal.teamName ||
            `Team #${selectedAptModal.teamId}`
          }
          subtitle={`${selectedAptModal.status} · ${new Date(
            selectedAptModal.confirmedSlot || selectedAptModal.requestedSlot
          ).toLocaleString()}`}
          maxWidth={500}
        >
          <div className="space-y-4">
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-700">
              <strong>Agenda:</strong> {selectedAptModal.agenda || 'General consultation'}
            </div>

            <div>
              <div className="text-[11px] font-bold uppercase text-slate-500 mb-1.5 flex items-center gap-1">
                <Users className="w-3.5 h-3.5 text-[#1D63ED]" /> Team Roster
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(rostersByTeam[selectedAptModal.teamId] || []).map((m) => (
                  <span
                    key={m.id}
                    className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[11px] font-semibold text-[#0A2540]"
                  >
                    {m.fullName} {m.usn ? `(${m.usn})` : ''}
                  </span>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-slate-100">
              {(selectedAptModal.status === 'REQUESTED' || (selectedAptModal.status as string) === 'PENDING') && (
                <>
                  <button
                    type="button"
                    disabled={actingId === selectedAptModal.id}
                    onClick={() => handleReject(selectedAptModal.id)}
                    className="h-8 px-3 rounded-lg border border-[#FECDD3] text-[#BE123C] text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <XCircle className="w-3.5 h-3.5" /> Decline
                  </button>
                  <button
                    type="button"
                    disabled={actingId === selectedAptModal.id}
                    onClick={() => handleConfirm(selectedAptModal.id)}
                    className="h-8 px-3.5 rounded-lg bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" /> Confirm Slot
                  </button>
                </>
              )}

              {(selectedAptModal.status === 'CONFIRMED' ||
                selectedAptModal.status === 'IN_MEETING') && (
                <button
                  type="button"
                  disabled={actingId === selectedAptModal.id}
                  onClick={() => handleCompleteAndLog(selectedAptModal)}
                  className="h-8 px-4 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" /> Complete &amp; Log Attendance
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const tid = selectedAptModal.teamId;
                  setSelectedAptModal(null);
                  navigate(`/mentor/team-info?teamId=${tid}`);
                }}
                className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white text-xs font-semibold text-[#0A2540]"
              >
                Open Workspace
              </button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
};
