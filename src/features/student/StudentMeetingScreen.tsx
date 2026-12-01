import React, { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Calendar,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  Users,
  Sparkles,
  Loader2,
  RefreshCw,
  MessageSquare,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useTeam } from '../../context/TeamContext';
import { useToast } from '../../context/ToastContext';
import { AppointmentService } from '../../services/appointment.service';
import { supabase } from '../../services/supabase';
import { AppointmentModel } from '../../types';
import { formatUserError } from '../../utils/errorSanitizer';
import { Modal } from '../../components/common/Modal';

const DEFAULT_TIME_SLOTS = [
  { label: '09:30 AM', hour: 9, minute: 30 },
  { label: '10:30 AM', hour: 10, minute: 30 },
  { label: '11:30 AM', hour: 11, minute: 30 },
  { label: '02:00 PM', hour: 14, minute: 0 },
  { label: '03:00 PM', hour: 15, minute: 0 },
  { label: '04:00 PM', hour: 16, minute: 0 },
];

const toLocalYyyyMmDd = (d: Date): string => {
  const yr = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const dy = String(d.getDate()).padStart(2, '0');
  return `${yr}-${mo}-${dy}`;
};

const formatSlotWindow = (isoString?: string | null): string => {
  if (!isoString) return 'Slot pending';
  const start = new Date(isoString);
  if (Number.isNaN(start.getTime())) return 'Slot pending';
  const end = new Date(start.getTime() + 30 * 60 * 1000);
  const fmtDate = start.toLocaleDateString([], {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
  const fmtStart = start.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  const fmtEnd = end.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  return `${fmtDate} · ${fmtStart} – ${fmtEnd}`;
};

export const StudentMeetingScreen: React.FC = () => {
  const { user } = useAuth();
  const { team, members, mentor } = useTeam();
  const { showToast } = useToast();
  const isLeader = Boolean(team && user && team.leaderId === user.id);

  const [upcomingMeeting, setUpcomingMeeting] = useState<AppointmentModel | null>(null);
  const [pastMeetings, setPastMeetings] = useState<AppointmentModel[]>([]);
  const [loading, setLoading] = useState(true);

  // Proposal form state
  const [agenda, setAgenda] = useState('');
  const [selectedDateStr, setSelectedDateStr] = useState<string>(() => {
    const tomorrow = new Date();
    tomorrow.setDate(tomorrow.getDate() + 1);
    return toLocalYyyyMmDd(tomorrow);
  });
  const [selectedSlotLabel, setSelectedSlotLabel] = useState<string>(DEFAULT_TIME_SLOTS[0].label);
  const [customTimeStr, setCustomTimeStr] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [processingAction, setProcessingAction] = useState(false);
  const [cancelConfirmOpen, setCancelConfirmOpen] = useState(false);

  // Lock booking while an active consultation's 30-minute window has not yet elapsed
  const isActiveBookingLocked = useMemo(() => {
    if (!upcomingMeeting) return false;
    const slotIso = upcomingMeeting.confirmedSlot || upcomingMeeting.requestedSlot;
    if (!slotIso) return true;
    const startMs = new Date(slotIso).getTime();
    if (Number.isNaN(startMs)) return true;
    const endMs = startMs + 30 * 60 * 1000;
    return Date.now() < endMs;
  }, [upcomingMeeting]);

  const dateBounds = useMemo(() => {
    const now = new Date();
    const minDate = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const maxDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3);
    const options: { value: string; weekday: string; day: string; month: string }[] = [];
    for (let offset = 1; offset <= 3; offset++) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
      options.push({
        value: toLocalYyyyMmDd(d),
        weekday: d.toLocaleDateString([], { weekday: 'short' }),
        day: String(d.getDate()),
        month: d.toLocaleDateString([], { month: 'short' }),
      });
    }
    return {
      minStr: toLocalYyyyMmDd(minDate),
      maxStr: toLocalYyyyMmDd(maxDate),
      options,
    };
  }, []);

  const loadMeetings = useCallback(async () => {
    if (!team) {
      setLoading(false);
      return;
    }
    try {
      setLoading(true);
      const [upcoming, all] = await Promise.all([
        AppointmentService.fetchUpcomingForTeam(team.id),
        AppointmentService.fetchAllForTeam(team.id),
      ]);
      setUpcomingMeeting(upcoming);
      setPastMeetings(
        all.filter((a: AppointmentModel) => !upcoming || a.id !== upcoming.id)
      );
    } catch (e) {
      console.error('Error loading mentor meetings:', e);
    } finally {
      setLoading(false);
    }
  }, [team]);

  useEffect(() => {
    loadMeetings();

    if (!team) return;
    const channel = supabase
      .channel(`realtime:student_appointments_${team.id}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'appointments', filter: `team_id=eq.${team.id}` },
        () => {
          loadMeetings();
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [team, loadMeetings]);

  const handleRequestAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!team || !user) return;
    if (isActiveBookingLocked) {
      showToast('You already have an active consultation booked. You can book again once its scheduled time is up.', 'error');
      return;
    }
    if (!isLeader) {
      showToast('Only the Team Lead can request official mentor appointments.', 'error');
      return;
    }
    if (!team.mentorId) {
      showToast('No faculty mentor is allocated to your team yet.', 'error');
      return;
    }
    if (!agenda.trim()) {
      showToast('Please enter a meeting agenda before submitting.', 'error');
      return;
    }

    // Validate 3-day date window
    if (selectedDateStr < dateBounds.minStr || selectedDateStr > dateBounds.maxStr) {
      showToast('Appointments can only be requested within a 3-day advance window.', 'error');
      return;
    }

    const [yr, mo, dy] = selectedDateStr.split('-').map(Number);
    let hour = DEFAULT_TIME_SLOTS[0].hour;
    let minute = DEFAULT_TIME_SLOTS[0].minute;

    if (customTimeStr) {
      const [hStr, mStr] = customTimeStr.split(':');
      hour = Number(hStr);
      minute = Number(mStr);
    } else {
      const preset = DEFAULT_TIME_SLOTS.find((s) => s.label === selectedSlotLabel);
      if (preset) {
        hour = preset.hour;
        minute = preset.minute;
      }
    }

    const slotLocal = new Date(yr, mo - 1, dy, hour, minute, 0, 0);
    if (slotLocal.getTime() < Date.now() - 5 * 60 * 1000) {
      showToast('Please choose a future date and time window.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await AppointmentService.request({
        teamId: team.id,
        requestedBy: user.id,
        mentorId: team.mentorId,
        requestedSlot: slotLocal.toISOString(),
        agenda: agenda.trim(),
      });
      showToast('Appointment requested! Your faculty mentor has been notified.', 'success');
      setAgenda('');
      await loadMeetings();
    } catch (err: any) {
      showToast(formatUserError(err, 'Could not submit appointment request.'), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAcceptReschedule = async () => {
    if (!upcomingMeeting || !isLeader) return;
    setProcessingAction(true);
    try {
      await AppointmentService.acceptReschedule(upcomingMeeting.id);
      showToast('Rescheduled slot accepted and confirmed!', 'success');
      await loadMeetings();
    } catch (err: any) {
      showToast(formatUserError(err, 'Failed to accept rescheduled slot.'), 'error');
    } finally {
      setProcessingAction(false);
    }
  };

  const handleCancelAppointment = async () => {
    if (!upcomingMeeting || !isLeader) return;
    setProcessingAction(true);
    try {
      await AppointmentService.cancel(upcomingMeeting.id);
      setCancelConfirmOpen(false);
      showToast('Appointment request cancelled.', 'info');
      await loadMeetings();
    } catch (err: any) {
      showToast(formatUserError(err, 'Could not cancel appointment.'), 'error');
    } finally {
      setProcessingAction(false);
    }
  };

  if (loading) {
    return (
      <div className="max-w-[1440px] mx-auto px-4 py-16 text-center text-slate-500">
        <Loader2 className="w-7 h-7 animate-spin mx-auto text-[#1D63ED] mb-2" />
        <p className="text-xs font-semibold">Loading mentor appointments...</p>
      </div>
    );
  }

  const mentorName = mentor
    ? mentor.fullName.toLowerCase().startsWith('prof')
      ? mentor.fullName
      : `Prof. ${mentor.fullName}`
    : team?.mentorId
    ? 'Assigned Faculty Mentor'
    : 'Not Yet Allocated';

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
      {/* Header Card */}
      <div className="surface-card p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EFF6FF] text-[#1D63ED] text-[10px] font-bold font-mono mb-1">
            MENTOR CONSULTATION WORKFLOW
          </span>
          <h1 className="text-xl font-bold text-[#0A2540] tracking-tight">
            Mentor Meeting Scheduler
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Faculty Mentor: <strong className="text-[#0A2540]">{mentorName}</strong>
            {mentor?.department ? ` · ${mentor.department}` : ''}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadMeetings}
            className="h-8 px-3 rounded-lg border border-[#D6E4EE] bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 flex items-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" /> Refresh
          </button>
        </div>
      </div>

      {/* No Mentor Warning */}
      {!team?.mentorId && (
        <div className="p-4 rounded-xl bg-[#FFFBEB] border border-[#FDE68A] text-[#92400E] flex items-center gap-3 text-xs font-semibold">
          <AlertCircle className="w-4 h-4 shrink-0 text-[#D97706]" />
          <span>
            Your team does not have a Faculty Mentor assigned yet. Request a mentor from the Team Info screen before booking consultations.
          </span>
        </div>
      )}

      {/* Active / Upcoming Appointment Status */}
      {upcomingMeeting ? (
        <div className="surface-card p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-100">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold font-mono border ${
                  upcomingMeeting.status === 'CONFIRMED'
                    ? 'bg-[#ECFDF5] text-[#15803D] border-[#A7F3D0]'
                    : upcomingMeeting.status === 'RESCHEDULED'
                    ? 'bg-[#EFF6FF] text-[#1D63ED] border-[#BFDBFE]'
                    : upcomingMeeting.status === 'IN_MEETING'
                    ? 'bg-indigo-50 text-indigo-700 border-indigo-200'
                    : 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]'
                }`}
              >
                {upcomingMeeting.status}
              </span>
              {upcomingMeeting.queuePosition != null && (
                <span className="px-2 py-0.5 rounded bg-slate-100 text-[#0A2540] text-[11px] font-bold font-mono">
                  Queue #{upcomingMeeting.queuePosition}
                </span>
              )}
            </div>

            <span className="text-xs font-semibold text-slate-500">
              {formatSlotWindow(upcomingMeeting.confirmedSlot || upcomingMeeting.requestedSlot)}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-1.5">
              <div className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                <MessageSquare className="w-3.5 h-3.5 text-[#1D63ED]" /> Meeting Agenda
              </div>
              <p className="text-xs font-semibold text-[#0A2540] leading-relaxed">
                {upcomingMeeting.agenda || 'Regular mentorship review'}
              </p>
              {upcomingMeeting.mentorNotes && (
                <div className="mt-2 pt-2 border-t border-slate-200 text-xs text-[#0F4C81]">
                  <strong>Mentor Notes:</strong> {upcomingMeeting.mentorNotes}
                </div>
              )}
            </div>

            {/* Team Roster */}
            <div className="p-3.5 rounded-xl bg-[#F8FAFC] border border-[#E2E8F0] space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wide text-slate-500 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-[#1D63ED]" /> Team Members
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {members.map((m) => (
                  <span
                    key={m.id}
                    className="px-2 py-0.5 rounded bg-white border border-[#E2E8F0] text-[11px] font-semibold text-[#0A2540]"
                  >
                    {m.fullName}
                    {m.id === team?.leaderId ? ' (Lead)' : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>

          {isLeader && (
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
              {upcomingMeeting.status === 'RESCHEDULED' && (
                <button
                  type="button"
                  disabled={processingAction}
                  onClick={handleAcceptReschedule}
                  className="h-8 px-4 rounded-lg bg-[#15803D] hover:bg-emerald-800 text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Accept Rescheduled Slot
                </button>
              )}
              {(upcomingMeeting.status === 'REQUESTED' ||
                (upcomingMeeting.status as string) === 'PENDING' ||
                upcomingMeeting.status === 'CONFIRMED' ||
                upcomingMeeting.status === 'RESCHEDULED') && (
                <button
                  type="button"
                  disabled={processingAction}
                  onClick={() => setCancelConfirmOpen(true)}
                  className="h-8 px-3.5 rounded-lg border border-[#FECDD3] bg-white hover:bg-[#FFF1F2] text-[#BE123C] text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel Request
                </button>
              )}
            </div>
          )}
        </div>
      ) : (
        <div className="surface-card p-6 text-center space-y-2">
          <span className="inline-block px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-500 text-[10px] font-bold font-mono">
            NO APPOINTMENT SCHEDULED
          </span>
          <h2 className="text-sm font-bold text-[#0A2540]">
            No Active Mentor Meeting Booked
          </h2>
          <p className="text-xs text-slate-500 max-w-md mx-auto">
            {isLeader
              ? 'Use the proposal form below to request a 30-minute consultation slot within the next 3 days.'
              : 'Your Team Lead can submit an official consultation slot request to your faculty mentor.'}
          </p>
        </div>
      )}

      {/* Stage 1 & 2 Proposal Form (Lead-only, hidden while an active booking's time is not yet up) */}
      {!isActiveBookingLocked && (
        <div className="surface-card p-5 space-y-4">
          <div className="pb-2 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h2 className="text-[14.5px] font-bold text-[#0A2540] flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-[#1D63ED]" />
                Propose Consultation Slot (3-Day Window)
              </h2>
              <p className="text-xs text-slate-500">
                Appointments are scheduled within the upcoming 3 days and sent to your faculty mentor for review.
              </p>
            </div>
          </div>

          {!isLeader ? (
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs text-slate-600">
              Only the Team Lead can submit official meeting requests to the faculty mentor.
            </div>
          ) : (
            <form onSubmit={handleRequestAppointment} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Meeting Agenda *
                </label>
                <textarea
                  rows={2}
                  required
                  value={agenda}
                  onChange={(e) => setAgenda(e.target.value)}
                  placeholder="e.g. Phase 2 architecture walkthrough & milestone verification..."
                  className="w-full p-2.5 rounded-lg border border-[#D6E4EE] bg-white text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                />
              </div>

              {/* Date Picker (Strict 3-day window) */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Select Date (Next 3 Days)
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {dateBounds.options.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => setSelectedDateStr(opt.value)}
                      className={`px-3 py-2 rounded-lg border text-left transition-colors ${
                        selectedDateStr === opt.value
                          ? 'bg-[#EFF6FF] border-[#1D63ED] text-[#0F4C81]'
                          : 'bg-white border-[#D6E4EE] text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-[10px] font-bold uppercase">{opt.weekday}</div>
                      <div className="text-xs font-extrabold">
                        {opt.day} {opt.month}
                      </div>
                    </button>
                  ))}

                  <div className="flex items-center gap-1.5 ml-auto">
                    <Calendar className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="date"
                      min={dateBounds.minStr}
                      max={dateBounds.maxStr}
                      value={selectedDateStr}
                      onChange={(e) => setSelectedDateStr(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                    />
                  </div>
                </div>
              </div>

              {/* Time Slot Selector */}
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Preferred 30-Minute Window
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {DEFAULT_TIME_SLOTS.map((slot) => {
                    const active = !customTimeStr && selectedSlotLabel === slot.label;
                    return (
                      <button
                        key={slot.label}
                        type="button"
                        onClick={() => {
                          setCustomTimeStr('');
                          setSelectedSlotLabel(slot.label);
                        }}
                        className={`h-8 px-3 rounded-lg border text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-[#0F4C81] border-[#0F4C81] text-white'
                            : 'bg-white border-[#D6E4EE] text-slate-600 hover:bg-slate-50'
                        }`}
                      >
                        {slot.label}
                      </button>
                    );
                  })}
                  <div className="flex items-center gap-1.5 ml-auto">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <input
                      type="time"
                      value={customTimeStr}
                      onChange={(e) => setCustomTimeStr(e.target.value)}
                      className="h-8 px-2.5 rounded-lg border border-[#D6E4EE] text-xs text-[#0A2540] outline-none focus:border-[#1D63ED]"
                    />
                  </div>
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={submitting || !team?.mentorId}
                  className="h-9 px-4 rounded-lg bg-[#0F4C81] hover:bg-[#1D63ED] text-white text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Submit Appointment Request</span>
                </button>
              </div>
            </form>
          )}
        </div>
      )}

      {/* Past Booked Sessions Log */}
      <div className="surface-card p-5 space-y-3">
        <h2 className="text-[14.5px] font-bold text-[#0A2540]">
          Past &amp; Historical Sessions ({pastMeetings.length})
        </h2>
        {pastMeetings.length === 0 ? (
          <p className="text-xs text-slate-500">No historical meeting records yet.</p>
        ) : (
          <div className="space-y-2">
            {pastMeetings.map((m) => (
              <div
                key={m.id}
                className="p-3 rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] flex flex-col sm:flex-row sm:items-center justify-between gap-2"
              >
                <div>
                  <div className="text-xs font-bold text-[#0A2540]">
                    {m.agenda || 'Mentorship Consultation'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {formatSlotWindow(m.confirmedSlot || m.requestedSlot)}
                  </div>
                </div>
                <span className="px-2 py-0.5 rounded bg-white border border-slate-200 text-[10.5px] font-bold font-mono text-slate-600 self-start sm:self-center">
                  {m.status}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Cancel Confirmation Modal */}
      <Modal
        isOpen={cancelConfirmOpen}
        onClose={() => !processingAction && setCancelConfirmOpen(false)}
        title="Cancel Appointment Request"
        maxWidth={420}
        footer={
          <>
            <button
              type="button"
              onClick={() => setCancelConfirmOpen(false)}
              disabled={processingAction}
              className="btn btn-sm"
            >
              Keep Request
            </button>
            <button
              type="button"
              onClick={handleCancelAppointment}
              disabled={processingAction}
              className="btn btn-danger btn-sm"
            >
              {processingAction ? 'Cancelling...' : 'Cancel Appointment'}
            </button>
          </>
        }
      >
        <p className="text-xs text-slate-600 leading-relaxed">
          Are you sure you want to cancel this mentor meeting request? You can propose a new slot afterwards.
        </p>
      </Modal>
    </div>
  );
};
