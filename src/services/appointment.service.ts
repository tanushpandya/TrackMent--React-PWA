import { apiClient } from '../lib/apiClient';
import { fastCache } from '../utils/cache';
import { AppointmentModel, AppointmentStatus } from '../types';
import { TeamSyncBroadcaster } from './teamSyncBroadcaster';

const teamIdByAppointmentCache = new Map<number, number>();
const statusByAppointmentCache = new Map<number, AppointmentStatus>();
const requestedSlotByAppointmentCache = new Map<number, string>();

export class AppointmentService {
  private static isSlotPassed(apt: AppointmentModel): boolean {
    const slotStr = apt.confirmedSlot || apt.requestedSlot;
    if (!slotStr) return false;
    const slotTime = new Date(slotStr).getTime();
    if (Number.isNaN(slotTime)) return false;
    return slotTime < Date.now() - 2 * 60 * 60 * 1000;
  }

  private static async fetchMentorTeamList(): Promise<{ id: number; teamName: string }[]> {
    const res = await apiClient.getJson<{ items?: Record<string, unknown>[] }>(
      '/api/v1/teams',
      { queryParameters: { mode: 'default', limit: 100 } }
    );
    const items = Array.isArray(res?.items) ? res.items : [];
    return items.map((t) => ({
      id: Number(t.id),
      teamName: String(t.team_name ?? t.teamName ?? `Team #${t.id}`),
    }));
  }

  private static async resolveTeamId(appointmentId: number): Promise<number> {
    const cached = teamIdByAppointmentCache.get(appointmentId);
    if (cached) return cached;

    const teams = await this.fetchMentorTeamList();
    for (const t of teams) {
      await this.fetchAllForTeam(t.id, t.teamName);
      const hit = teamIdByAppointmentCache.get(appointmentId);
      if (hit) return hit;
    }

    throw new Error('Could not resolve team for appointment update.');
  }

  static async request(params: {
    teamId: number;
    requestedBy?: string;
    mentorId?: string;
    requestedSlot: string;
    agenda: string;
    location?: string;
    scheduleDirect?: boolean;
  }): Promise<AppointmentModel> {
    const data = await apiClient.postJson<Record<string, unknown>>(
      `/api/v1/teams/${params.teamId}/appointments`,
      {
        slot: params.requestedSlot,
        agenda: params.agenda.trim(),
        ...(params.location ? { location: params.location.trim() } : {}),
        schedule_direct: Boolean(params.scheduleDirect),
      }
    );

    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(params.teamId, 'appointments');
    return this.mapAppointment(data);
  }

  static async fetchUpcomingForTeam(teamId: number): Promise<AppointmentModel | null> {
    return fastCache.dedupe(`apt_upcoming_${teamId}`, async () => {
      const all = await this.fetchAllForTeam(teamId);
      if (all.length === 0) return null;
      const active = all.find((a) =>
        ['REQUESTED', 'CONFIRMED', 'RESCHEDULED', 'IN_MEETING'].includes(a.status)
      );
      return active || all[0];
    });
  }

  static async fetchLatestForTeam(teamId: number): Promise<AppointmentModel | null> {
    const all = await this.fetchAllForTeam(teamId);
    return all[0] ?? null;
  }

  static async fetchAllForTeam(teamId: number, knownTeamName?: string): Promise<AppointmentModel[]> {
    const rows = await apiClient.getJson<Record<string, unknown>[]>(
      `/api/v1/teams/${teamId}/appointments`
    );
    const list = Array.isArray(rows) ? rows : [];
    const mapped = list.map((r) => {
      const apt = this.mapAppointment(r);
      if (!apt.teamName && knownTeamName) apt.teamName = knownTeamName;
      return apt;
    });
    return mapped.sort(
      (a, b) =>
        new Date(b.createdAt || b.requestedSlot).getTime() -
        new Date(a.createdAt || a.requestedSlot).getTime()
    );
  }

  static async fetchPendingForMentor(_mentorId: string): Promise<AppointmentModel[]> {
    const teams = await this.fetchMentorTeamList();
    if (teams.length === 0) return [];
    const perTeam = await Promise.all(
      teams.map((t) => this.fetchAllForTeam(t.id, t.teamName).catch(() => [] as AppointmentModel[]))
    );
    return perTeam
      .flat()
      .filter((apt) => ['REQUESTED', 'RESCHEDULED'].includes(apt.status) && !this.isSlotPassed(apt))
      .sort(
        (a, b) => new Date(a.requestedSlot).getTime() - new Date(b.requestedSlot).getTime()
      );
  }

  static async fetchConfirmedForMentor(_mentorId: string): Promise<AppointmentModel[]> {
    const teams = await this.fetchMentorTeamList();
    if (teams.length === 0) return [];
    const perTeam = await Promise.all(
      teams.map((t) => this.fetchAllForTeam(t.id, t.teamName).catch(() => [] as AppointmentModel[]))
    );
    return perTeam
      .flat()
      .filter((apt) => ['CONFIRMED', 'IN_MEETING'].includes(apt.status) && !this.isSlotPassed(apt))
      .sort(
        (a, b) =>
          new Date(a.confirmedSlot || a.requestedSlot).getTime() -
          new Date(b.confirmedSlot || b.requestedSlot).getTime()
      );
  }

  static async confirm(id: number, confirmedSlot?: string, teamIdOverride?: number): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    const slot = confirmedSlot || requestedSlotByAppointmentCache.get(id);

    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'CONFIRMED',
      ...(slot ? { confirmed_slot: slot } : {}),
    });

    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  static async acceptReschedule(id: number, teamIdOverride?: number): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'CONFIRMED',
    });
    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  static async reject(id: number, mentorNotes?: string, teamIdOverride?: number): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'REJECTED',
      mentor_notes: mentorNotes || null,
    });
    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  static async cancel(id: number, teamIdOverride?: number): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'CANCELLED',
    });
    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  static async reschedule(
    id: number,
    newSlot: string,
    mentorNotes?: string,
    teamIdOverride?: number
  ): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'RESCHEDULED',
      confirmed_slot: newSlot,
      mentor_notes: mentorNotes || null,
    });
    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  static async complete(id: number, teamIdOverride?: number): Promise<void> {
    const teamId = teamIdOverride ?? (await this.resolveTeamId(id));
    const currentStatus = statusByAppointmentCache.get(id);
    if (currentStatus === 'CONFIRMED') {
      try {
        await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
          appointment_id: id,
          status: 'IN_MEETING',
        });
      } catch {
        // Proceed straight to COMPLETED if trigger allows or transition already advanced
      }
    }
    await apiClient.patchJson(`/api/v1/teams/${teamId}/appointments/${id}`, {
      appointment_id: id,
      status: 'COMPLETED',
    });
    fastCache.invalidate('apt_');
    TeamSyncBroadcaster.emit(teamId, 'appointments');
  }

  private static mapAppointment(raw: Record<string, unknown>): AppointmentModel {
    const id = Number(raw.id);
    const teamId = Number(raw.team_id);
    const status = String(raw.status ?? 'REQUESTED') as AppointmentStatus;
    const requestedSlot = String(raw.requested_slot ?? '');

    if (id && teamId) {
      teamIdByAppointmentCache.set(id, teamId);
      statusByAppointmentCache.set(id, status);
      if (requestedSlot) requestedSlotByAppointmentCache.set(id, requestedSlot);
    }

    const nestedTeam = raw.teams as { team_name?: string } | null | undefined;
    return {
      id,
      teamId,
      requestedBy: String(raw.requested_by ?? ''),
      mentorId: String(raw.mentor_id ?? ''),
      requestedSlot,
      confirmedSlot: raw.confirmed_slot ? String(raw.confirmed_slot) : undefined,
      status,
      agenda: String(raw.agenda ?? ''),
      mentorNotes: raw.mentor_notes ? String(raw.mentor_notes) : undefined,
      createdAt: raw.created_at ? String(raw.created_at) : undefined,
      updatedAt: raw.updated_at ? String(raw.updated_at) : undefined,
      teamName: raw.team_name ? String(raw.team_name) : nestedTeam?.team_name,
    };
  }
}
