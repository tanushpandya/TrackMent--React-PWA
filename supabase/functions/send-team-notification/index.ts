// supabase/functions/send-team-notification/index.ts

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") || "https://trackment.vercel.app,http://localhost:3000,http://localhost:8081")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

function buildCorsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get("Origin") || "";
  const allowedOrigin = ALLOWED_ORIGINS.includes(origin)
    ? origin
    : ALLOWED_ORIGINS[0] || "https://trackment.vercel.app";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-webhook-secret",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const BREVO_SENDER_EMAIL = Deno.env.get("BREVO_SENDER_EMAIL") || "noreply@notify.rvce.edu.in";
const BREVO_SENDER_NAME = Deno.env.get("BREVO_SENDER_NAME") || "TrackMent Portal";
const RESEND_SENDER_EMAIL = Deno.env.get("RESEND_SENDER_EMAIL") || BREVO_SENDER_EMAIL;
const APP_PUBLIC_URL = (Deno.env.get("APP_PUBLIC_URL") || "https://trackment.vercel.app").replace(/\/+$/, "");
const INSTITUTIONAL_POSTAL_ADDRESS =
  Deno.env.get("INSTITUTIONAL_POSTAL_ADDRESS") ||
  "R.V. College of Engineering, Mysore Rd, RV Vidyaniketan Post, Bengaluru, Karnataka 560059, India";
const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const INTERNAL_WEBHOOK_SECRET = Deno.env.get("INTERNAL_WEBHOOK_SECRET");

const MENTOR_ONLY_TEMPLATES = new Set([
  "MENTOR_FEEDBACK",
  "MEET_ME",
  "FACULTY_BROADCAST",
  "APPOINTMENT_STATUS",
]);

function escapeHtml(str: string): string {
  if (!str) return "";
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeMultilineHtml(str: string): string {
  return escapeHtml(str).replace(/\r?\n/g, "<br>");
}

function sanitizeSubject(str: string): string {
  return String(str || "")
    .replace(/[\r\n]+/g, " ")
    .trim()
    .slice(0, 200);
}

function constantTimeEqual(a: string, b: string): boolean {
  if (!a || !b || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

function appendComplianceFooter(html: string, isBroadcast: boolean): string {
  const safeAddr = escapeHtml(INSTITUTIONAL_POSTAL_ADDRESS);
  const safeSettingsUrl = escapeHtml(`${APP_PUBLIC_URL}/profile/edit`);
  const safePrivacyUrl = escapeHtml(`${APP_PUBLIC_URL}/privacy`);
  const optOutLine = isBroadcast
    ? `You can opt out of non-mandatory faculty broadcast emails anytime in <a href="${safeSettingsUrl}" style="color:#2563eb;">Profile &amp; Notification Settings</a>. `
    : `This is a transactional academic notification for your enrolled RVCE project team. `;
  return (
    `${html}` +
    `<hr style="border:none;border-top:1px solid #e2e8f0;margin:24px 0 12px;" />` +
    `<p style="font-size:11.5px;color:#64748b;line-height:1.5;margin:0;">` +
    `${optOutLine}` +
    `<a href="${safePrivacyUrl}" style="color:#2563eb;">Privacy Policy</a><br>` +
    `${safeAddr}` +
    `</p>`
  );
}

function renderMentorFeedbackTemplate(
  feedbackType: string,
  mentorName: string,
  teamName: string,
  message: string,
  aiAssisted = false,
): { subject: string; htmlContent: string } {
  const cleanMentor = sanitizeSubject(mentorName || "Faculty Mentor");
  const safeMentor = escapeHtml(mentorName || "Faculty Mentor");
  const safeTeam = escapeHtml(teamName || "your team");
  const aiBadge = aiAssisted
    ? `<p style="font-size:12px;color:#475569;"><i>Note: Drafted with TrackMent AI assistance and reviewed/approved by ${safeMentor}.</i></p>`
    : "";

  if (feedbackType === "MEET_ME") {
    const safeMsg = escapeMultilineHtml(
      message || "Please report to the faculty cabin immediately.",
    );
    return {
      subject: sanitizeSubject(`[TrackMent] Immediate Summon: COME MEET ME from ${cleanMentor}`),
      htmlContent:
        `<h3>Urgent Mentor Notification</h3>` +
        `<p>Your faculty mentor <b>${safeMentor}</b> has summoned <b>${safeTeam}</b> for an immediate meeting.</p>` +
        `<p><b>Notes from mentor:</b> ${safeMsg}</p>` +
        aiBadge,
    };
  }

  if (feedbackType === "THUMBS_UP") {
    const safeMsg = escapeMultilineHtml(message || "Great work team! Keep it up!");
    return {
      subject: sanitizeSubject(`[TrackMent] Milestone Acknowledged by ${cleanMentor}`),
      htmlContent:
        `<h3>Faculty Mentor Acknowledgement</h3>` +
        `<p>Your faculty mentor <b>${safeMentor}</b> sent a positive acknowledgement to <b>${safeTeam}</b>.</p>` +
        `<p><b>Message from mentor:</b> ${safeMsg}</p>` +
        aiBadge,
    };
  }

  const safeMsg = escapeMultilineHtml(
    message || "Please check your TrackMent dashboard for details.",
  );
  return {
    subject: sanitizeSubject(`[TrackMent] New Mentor Feedback from ${cleanMentor}`),
    htmlContent:
      `<h3>New Faculty Mentor Guidance</h3>` +
      `<p>Your faculty mentor <b>${safeMentor}</b> has shared new feedback and guidance for <b>${safeTeam}</b>.</p>` +
      `<p><b>Feedback from mentor:</b> ${safeMsg}</p>` +
      aiBadge,
  };
}

function renderSummonsAcknowledgedTemplate(
  acknowledgedByName: string,
  mentorName: string,
  teamName: string,
  summonsText: string,
  issuedText: string,
): { subject: string; htmlContent: string } {
  const cleanMentor = sanitizeSubject(mentorName || "your mentor");
  const safeAckBy = escapeHtml(acknowledgedByName || "A teammate");
  const safeMentor = escapeHtml(mentorName || "your mentor");
  const safeTeam = escapeHtml(teamName || "your team");
  const safeSummons = escapeMultilineHtml(summonsText || "");
  const safeIssued = escapeHtml(issuedText || "");

  return {
    subject: sanitizeSubject(`[TrackMent] Your team must meet ${cleanMentor}`),
    htmlContent:
      `<h3>Mentor Meeting &ndash; Action Required</h3>` +
      `<p><b>${safeAckBy}</b> has acknowledged the meeting summons from ` +
      `<b>${safeMentor}</b> for <b>${safeTeam}</b>. ` +
      `All team members are expected to meet the mentor.</p>` +
      `<p><b>Mentor's instructions (when &amp; where):</b><br>${safeSummons}</p>` +
      (safeIssued
        ? `<p style="color:#64748b;font-size:12px">Summons issued: ${safeIssued}</p>`
        : ""),
  };
}

function renderFacultyBroadcastTemplate(
  mentorName: string,
  mentorEmail: string,
  department: string,
  announcementSubject: string,
  message: string,
  aiAssisted = false,
): { subject: string; htmlContent: string } {
  const cleanSubject = sanitizeSubject(announcementSubject || "Announcement");
  const safeMentor = escapeHtml(mentorName || "Faculty Mentor");
  const safeEmail = escapeHtml(mentorEmail || "");
  const safeDept = escapeHtml(department || "");
  const safeTitle = escapeHtml(announcementSubject || "Announcement");
  const safeMessage = escapeMultilineHtml(message || "");
  const aiNote = aiAssisted
    ? `<p style="font-size:12px;color:#475569;margin-top:12px;"><i>AI-assisted draft reviewed and approved by ${safeMentor}.</i></p>`
    : "";

  return {
    subject: sanitizeSubject(`[TrackMent Broadcast] ${cleanSubject}`),
    htmlContent:
      `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;max-width:600px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;background-color:#ffffff;">` +
      `<div style="margin-bottom:20px;border-bottom:2px solid #2563eb;padding-bottom:12px;">` +
      `<h2 style="color:#1e3a8a;margin:0;font-size:20px;">Faculty Mentor Broadcast</h2>` +
      `</div>` +
      `<p style="font-size:15px;color:#334155;line-height:1.6;">` +
      `This is an official announcement from your Faculty Mentor <b>${safeMentor}</b>` +
      `${safeDept ? ` (${safeDept})` : ""} to assigned project teams.</p>` +
      `<div style="background-color:#f8fafc;border-left:4px solid #2563eb;padding:16px;margin:20px 0;border-radius:6px;">` +
      `<h3 style="margin-top:0;color:#0f172a;font-size:16px;">${safeTitle}</h3>` +
      `<p style="color:#334155;font-size:14.5px;white-space:pre-wrap;line-height:1.6;margin-bottom:0;">${safeMessage}</p>` +
      `</div>` +
      aiNote +
      `<p style="font-size:12.5px;color:#64748b;margin-top:24px;border-top:1px solid #e2e8f0;padding-top:14px;">` +
      `Sent via <b>TrackMent</b> by ${safeMentor}${safeEmail ? ` (${safeEmail})` : ""}. ` +
      `Please check your TrackMent dashboard for team deliverables.</p>` +
      `</div>`,
  };
}

function renderAppointmentStatusTemplate(
  status: string,
  mentorName: string,
  teamName: string,
  scheduledSlot: string,
  mentorNotes: string,
): { subject: string; htmlContent: string } {
  const cleanStatus = sanitizeSubject(status || "UPDATED");
  const safeStatus = escapeHtml(cleanStatus);
  const safeMentor = escapeHtml(mentorName || "Your Mentor");
  const safeTeam = escapeHtml(teamName || "your team");
  const safeSlot = escapeHtml(scheduledSlot || "");
  const safeNotes = escapeMultilineHtml(mentorNotes || "");

  return {
    subject: sanitizeSubject(`[TrackMent] Appointment ${cleanStatus}: ${teamName || "Your Team"}`),
    htmlContent:
      `<h3>Appointment Update: ${safeStatus}</h3>` +
      `<p>Your faculty mentor <b>${safeMentor}</b> marked your team (<b>${safeTeam}</b>) appointment as <b>${safeStatus}</b>.</p>` +
      (safeSlot ? `<p><b>Scheduled Slot:</b> ${safeSlot}</p>` : "") +
      (safeNotes ? `<p><b>Mentor Notes:</b> ${safeNotes}</p>` : ""),
  };
}

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    if (!BREVO_API_KEY && !RESEND_API_KEY) {
      console.error("[send-team-notification] Missing BREVO_API_KEY / RESEND_API_KEY");
      return new Response(JSON.stringify({ error: "Email notification service unavailable." }), {
        status: 503,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY) {
      console.error("[send-team-notification] Missing SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
      return new Response(JSON.stringify({ error: "Server configuration error." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization");
    const webhookSecret = req.headers.get("X-Webhook-Secret");

    let isInternalTrigger = false;
    let callerUserId: string | null = null;

    if (
      Boolean(INTERNAL_WEBHOOK_SECRET) &&
      webhookSecret &&
      constantTimeEqual(webhookSecret, INTERNAL_WEBHOOK_SECRET!)
    ) {
      isInternalTrigger = true;
    } else {
      if (!authHeader || !authHeader.startsWith("Bearer ")) {
        return new Response(JSON.stringify({ error: "Missing Authorization header" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
      if (!supabaseAnonKey) {
        return new Response(JSON.stringify({ error: "Server configuration error." }), {
          status: 500,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const userClient = createClient(SUPABASE_URL, supabaseAnonKey, {
        global: { headers: { Authorization: authHeader } },
      });
      const { data: { user }, error: userError } = await userClient.auth.getUser();
      if (userError || !user) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), {
          status: 401,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      callerUserId = user.id;
    }

    const body = await req.json();
    const {
      recipients: rawRecipients,
      subject: rawSubject,
      htmlContent: rawHtmlContent,
      teamId,
      teamIds,
      template,
      feedbackType,
      mentorName,
      mentorEmail,
      department,
      teamName,
      message,
      acknowledgedByName,
      summonsText,
      issuedText,
      status: appointmentStatus,
      scheduledSlot,
      mentorNotes,
      aiAssisted,
    } = body ?? {};

    if (!Array.isArray(rawRecipients) || rawRecipients.length === 0) {
      return new Response(JSON.stringify({ error: "No recipients provided" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let recipients = Array.from(
      new Set(
        rawRecipients
          .map((e: unknown) => (typeof e === "string" ? e.trim().toLowerCase() : ""))
          .filter((e: string) => e.length > 0),
      ),
    );

    if (recipients.length === 0 || recipients.length > 200) {
      return new Response(JSON.stringify({ error: "Invalid recipient count (must be 1..200)" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let callerProfile: { full_name?: string; email?: string; department?: string; role?: string } | null = null;
    let resolvedTeamName = String(teamName || "your team");
    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    if (!isInternalTrigger) {
      const targetTeamIds = Array.from(
        new Set(
          [
            ...(Array.isArray(teamIds) ? teamIds : []),
            ...(teamId !== undefined && teamId !== null ? [teamId] : []),
          ]
            .map((id) => Number(id))
            .filter((id) => Number.isInteger(id) && id > 0),
        ),
      );

      if (targetTeamIds.length === 0 || targetTeamIds.length > 50 || !callerUserId) {
        return new Response(JSON.stringify({ error: "A valid teamId/teamIds list is required" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      const [{ data: teamRows, error: teamsErr }, { data: memberRows, error: membersErr }, { data: callerRow }] =
        await Promise.all([
          adminClient
            .from("teams")
            .select("id, leader_id, mentor_id, team_name")
            .in("id", targetTeamIds),
          adminClient
            .from("team_members")
            .select("team_id, user_id")
            .in("team_id", targetTeamIds),
          adminClient
            .from("profiles")
            .select("full_name, email, department, role")
            .eq("id", callerUserId)
            .maybeSingle(),
        ]);

      if (teamsErr || membersErr || !teamRows || teamRows.length !== targetTeamIds.length) {
        return new Response(JSON.stringify({ error: "One or more target teams do not exist" }), {
          status: 403,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }

      callerProfile = callerRow;

      // Enforce strict role & mentorship ownership for mentor-only templates (SEC-06)
      if (typeof template === "string" && MENTOR_ONLY_TEMPLATES.has(template)) {
        const isAssignedMentorForAll =
          callerProfile?.role === "MENTOR" &&
          teamRows.every((team) => team.mentor_id === callerUserId);
        if (!isAssignedMentorForAll) {
          return new Response(
            JSON.stringify({ error: "Only the assigned faculty mentor may send this notification template." }),
            {
              status: 403,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      const membersByTeam = new Map<number, Set<string>>();
      for (const row of memberRows ?? []) {
        const tId = Number(row.team_id);
        if (!membersByTeam.has(tId)) membersByTeam.set(tId, new Set());
        if (row.user_id) membersByTeam.get(tId)!.add(String(row.user_id));
      }

      const allowedUserIds = new Set<string>();
      for (const team of teamRows) {
        const tMembers = membersByTeam.get(Number(team.id)) ?? new Set<string>();
        const isTeamAuthorized =
          team.mentor_id === callerUserId ||
          team.leader_id === callerUserId ||
          tMembers.has(callerUserId);

        if (!isTeamAuthorized) {
          return new Response(JSON.stringify({ error: "Not authorized for all target teams" }), {
            status: 403,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }

        if (team.leader_id) allowedUserIds.add(String(team.leader_id));
        if (team.mentor_id) allowedUserIds.add(String(team.mentor_id));
        for (const uid of tMembers) allowedUserIds.add(uid);
      }

      if (teamRows.length === 1 && teamRows[0].team_name) {
        resolvedTeamName = String(teamRows[0].team_name);
      }

      const { data: allowedProfiles } = await adminClient
        .from("profiles")
        .select("email, email_broadcasts_enabled")
        .in("id", Array.from(allowedUserIds));

      const allowedEmails = new Set<string>();
      const broadcastOptedOutEmails = new Set<string>();
      for (const p of allowedProfiles ?? []) {
        const em = (p.email || "").trim().toLowerCase();
        if (em.endsWith("@rvce.edu.in")) {
          allowedEmails.add(em);
          if (p.email_broadcasts_enabled === false) {
            broadcastOptedOutEmails.add(em);
          }
        }
      }

      for (const email of recipients) {
        if (!email.endsWith("@rvce.edu.in") || !allowedEmails.has(email)) {
          return new Response(
            JSON.stringify({ error: "One or more recipients do not belong to the authorized team(s)" }),
            {
              status: 403,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      if (template === "FACULTY_BROADCAST") {
        recipients = recipients.filter((email) => !broadcastOptedOutEmails.has(email));
        if (recipients.length === 0) {
          return new Response(
            JSON.stringify({ ok: true, delivered: 0, skipped_opted_out: true }),
            {
              status: 200,
              headers: { ...corsHeaders, "Content-Type": "application/json" },
            },
          );
        }
      }

      // Distributed per-user rate limit for ALL client callers (mentors, leads, and students)
      let rlAllowed = true;
      const { data: scopedRl, error: scopedRlErr } = await adminClient.rpc(
        "check_and_increment_rate_limit",
        {
          p_actor_key: callerUserId,
          p_scope: "email_notify",
          p_max_requests: callerProfile?.role === "MENTOR" ? 12 : 5,
          p_window_seconds: 60,
        },
      );
      if (!scopedRlErr && scopedRl) {
        const rlRow = Array.isArray(scopedRl) ? scopedRl[0] : scopedRl;
        rlAllowed = Boolean(rlRow?.allowed);
      } else {
        const { data: legacyRl, error: legacyErr } = await adminClient.rpc(
          "check_and_increment_mentor_rate_limit",
          {
            p_mentor_id: callerUserId,
            p_max_requests: 10,
            p_window_seconds: 60,
          },
        );
        const rlRow = Array.isArray(legacyRl) ? legacyRl[0] : legacyRl;
        if (legacyErr) {
          return new Response(JSON.stringify({ error: "Rate limit check unavailable." }), {
            status: 503,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
        rlAllowed = Boolean(rlRow?.allowed);
      }

      if (!rlAllowed) {
        return new Response(
          JSON.stringify({ error: "Rate limit exceeded. Please wait before sending more notifications." }),
          {
            status: 429,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          },
        );
      }
    }

    if (!isInternalTrigger && typeof rawHtmlContent === "string" && rawHtmlContent.trim()) {
      return new Response(
        JSON.stringify({ error: "Raw HTML payloads are not permitted from client callers; use a supported template." }),
        {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        },
      );
    }

    let subject = sanitizeSubject(String(rawSubject || "TrackMent Notification"));
    let htmlContent = "";

    const resolvedMentorName = callerProfile?.full_name || String(mentorName || "Faculty Mentor");
    const resolvedMentorEmail = callerProfile?.email || String(mentorEmail || "");
    const resolvedDepartment = callerProfile?.department || String(department || "");
    const isBroadcast = template === "FACULTY_BROADCAST";
    const isAiAssisted = Boolean(aiAssisted);

    if (template === "MENTOR_FEEDBACK" || template === "MEET_ME") {
      const rendered = renderMentorFeedbackTemplate(
        template === "MEET_ME" ? "MEET_ME" : String(feedbackType || "COMMENT"),
        resolvedMentorName,
        resolvedTeamName,
        String(message || ""),
        isAiAssisted,
      );
      subject = rendered.subject;
      htmlContent = rendered.htmlContent;
    } else if (template === "SUMMONS_ACKNOWLEDGED") {
      const rendered = renderSummonsAcknowledgedTemplate(
        callerProfile?.full_name || String(acknowledgedByName || "A teammate"),
        String(mentorName || "your mentor"),
        resolvedTeamName,
        String(summonsText || ""),
        String(issuedText || ""),
      );
      subject = rendered.subject;
      htmlContent = rendered.htmlContent;
    } else if (template === "FACULTY_BROADCAST") {
      const rendered = renderFacultyBroadcastTemplate(
        resolvedMentorName,
        resolvedMentorEmail,
        resolvedDepartment,
        String(rawSubject || "Announcement"),
        String(message || ""),
        isAiAssisted,
      );
      subject = rendered.subject;
      htmlContent = rendered.htmlContent;
    } else if (template === "APPOINTMENT_STATUS") {
      const rendered = renderAppointmentStatusTemplate(
        String(appointmentStatus || "UPDATED"),
        resolvedMentorName,
        resolvedTeamName,
        String(scheduledSlot || ""),
        String(mentorNotes || ""),
      );
      subject = rendered.subject;
      htmlContent = rendered.htmlContent;
    } else if (isInternalTrigger && typeof rawHtmlContent === "string" && rawHtmlContent.trim()) {
      htmlContent = rawHtmlContent;
    } else if (typeof message === "string" && message.trim()) {
      htmlContent = `<p>${escapeMultilineHtml(message)}</p>`;
    }

    const finalHtml = appendComplianceFooter(
      htmlContent || "<p>You have a new TrackMent notification.</p>",
      isBroadcast,
    );

    const listUnsubscribeHeaders = isBroadcast
      ? {
          "List-Unsubscribe": `<${APP_PUBLIC_URL}/profile/edit>`,
        }
      : undefined;

    const replyToEmail =
      resolvedMentorEmail && resolvedMentorEmail.endsWith("@rvce.edu.in")
        ? resolvedMentorEmail
        : undefined;

    if (BREVO_API_KEY) {
      // Individualized per-recipient envelopes via messageVersions (no shared To: leak!)
      const res = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "accept": "application/json",
          "content-type": "application/json",
          "api-key": BREVO_API_KEY,
        },
        body: JSON.stringify({
          sender: {
            name: BREVO_SENDER_NAME,
            email: BREVO_SENDER_EMAIL,
          },
          ...(replyToEmail ? { replyTo: { email: replyToEmail, name: resolvedMentorName } } : {}),
          ...(listUnsubscribeHeaders ? { headers: listUnsubscribeHeaders } : {}),
          subject,
          htmlContent: finalHtml,
          messageVersions: recipients.map((email: string) => ({
            to: [{ email }],
          })),
        }),
      });

      if (!res.ok) {
        console.error("[send-team-notification] Brevo upstream failure:", res.status);
        return new Response(JSON.stringify({ error: "Failed to deliver email notification." }), {
          status: 502,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    } else {
      // Resend batch endpoint (chunked at <= 100 individual messages; zero shared To: leak)
      for (let i = 0; i < recipients.length; i += 100) {
        const chunk = recipients.slice(i, i + 100);
        const batchPayload = chunk.map((email: string) => ({
          from: `${BREVO_SENDER_NAME} <${RESEND_SENDER_EMAIL}>`,
          to: [email],
          ...(replyToEmail ? { reply_to: replyToEmail } : {}),
          ...(listUnsubscribeHeaders ? { headers: listUnsubscribeHeaders } : {}),
          subject,
          html: finalHtml,
        }));

        const res = await fetch("https://api.resend.com/emails/batch", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${RESEND_API_KEY}`,
          },
          body: JSON.stringify(batchPayload),
        });

        if (!res.ok) {
          console.error("[send-team-notification] Resend upstream failure:", res.status);
          return new Response(JSON.stringify({ error: "Failed to deliver email notification." }), {
            status: 502,
            headers: { ...corsHeaders, "Content-Type": "application/json" },
          });
        }
      }
    }

    return new Response(
      JSON.stringify({ ok: true, delivered: recipients.length }),
      {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      },
    );
  } catch (error: unknown) {
    console.error("[send-team-notification] Unhandled error:", error instanceof Error ? error.message : error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred while sending notifications." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
