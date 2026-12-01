// supabase/functions/delete-account/index.ts
// Server-side atomic account erasure + service_role S3 cleanup + confirmation email.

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
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

const SUPABASE_URL = Deno.env.get("SUPABASE_URL");
const SUPABASE_ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
const BREVO_API_KEY = Deno.env.get("BREVO_API_KEY");
const RESEND_API_KEY = Deno.env.get("RESEND_API_KEY");
const BREVO_SENDER_EMAIL = Deno.env.get("BREVO_SENDER_EMAIL") || "noreply@notify.rvce.edu.in";
const BREVO_SENDER_NAME = Deno.env.get("BREVO_SENDER_NAME") || "TrackMent Portal";
const RESEND_SENDER_EMAIL = Deno.env.get("RESEND_SENDER_EMAIL") || BREVO_SENDER_EMAIL;
const INSTITUTIONAL_POSTAL_ADDRESS =
  Deno.env.get("INSTITUTIONAL_POSTAL_ADDRESS") ||
  "R.V. College of Engineering, Mysore Rd, RV Vidyaniketan Post, Bengaluru, Karnataka 560059, India";

function escapeHtml(str: string): string {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

async function sendDeletionConfirmationEmail(email: string, fullName: string): Promise<void> {
  if (!email || !email.endsWith("@rvce.edu.in")) return;
  if (!BREVO_API_KEY && !RESEND_API_KEY) return;

  const subject = "[TrackMent] Your TrackMent Account Has Been Deleted";
  const htmlContent =
    `<div style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;max-width:560px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">` +
    `<h2 style="color:#0f172a;margin-top:0;">Account Deletion Confirmed</h2>` +
    `<p style="color:#334155;line-height:1.6;">Hello <b>${escapeHtml(fullName || "User")}</b>,</p>` +
    `<p style="color:#334155;line-height:1.6;">Your TrackMent portal account (<code>${escapeHtml(email)}</code>), profile, login credentials, and owned draft files have been permanently removed.</p>` +
    `<p style="color:#334155;line-height:1.6;">If you were part of a multi-member project team, confirmed team deliverables remain attributed only to <i>Former Team Member</i> so your teammates' academic evaluation is not disrupted.</p>` +
    `<hr style="border:none;border-top:1px solid #e2e8f0;margin:20px 0 12px;" />` +
    `<p style="font-size:11.5px;color:#64748b;margin:0;">${escapeHtml(INSTITUTIONAL_POSTAL_ADDRESS)}</p>` +
    `</div>`;

  try {
    if (BREVO_API_KEY) {
      await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "accept": "application/json",
          "content-type": "application/json",
          "api-key": BREVO_API_KEY,
        },
        body: JSON.stringify({
          sender: { name: BREVO_SENDER_NAME, email: BREVO_SENDER_EMAIL },
          to: [{ email }],
          subject,
          htmlContent,
        }),
      });
    } else if (RESEND_API_KEY) {
      await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${RESEND_API_KEY}`,
        },
        body: JSON.stringify({
          from: `${BREVO_SENDER_NAME} <${RESEND_SENDER_EMAIL}>`,
          to: [email],
          subject,
          html: htmlContent,
        }),
      });
    }
  } catch (err) {
    console.warn("[delete-account] Non-fatal email confirmation warning:", err);
  }
}

serve(async (req) => {
  const corsHeaders = buildCorsHeaders(req);
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
      return new Response(JSON.stringify({ error: "Server configuration error." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const authHeader = req.headers.get("Authorization");
    if (!authHeader || !authHeader.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Authentication required." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userErr } = await userClient.auth.getUser();
    if (userErr || !user) {
      return new Response(JSON.stringify({ error: "Invalid or expired session." }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

    // Rate limit account deletion attempts
    const { data: rlData, error: rlErr } = await adminClient.rpc(
      "check_and_increment_rate_limit",
      {
        p_actor_key: user.id,
        p_scope: "account_delete",
        p_max_requests: 3,
        p_window_seconds: 300,
      },
    );
    if (!rlErr && rlData) {
      const rlRow = Array.isArray(rlData) ? rlData[0] : rlData;
      if (!rlRow?.allowed) {
        return new Response(JSON.stringify({ error: "Too many requests. Please wait a few minutes." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    // Step 1: Execute atomic DB erasure & populate storage_cleanup_queue
    const { data: erasureResult, error: erasureErr } = await adminClient.rpc(
      "execute_account_erasure",
      {
        p_user_id: user.id,
        p_delete_auth_user: false,
      },
    );

    if (erasureErr) {
      console.error("[delete-account] execute_account_erasure failed:", erasureErr.message);
      return new Response(JSON.stringify({ error: "Could not complete account deletion. Please try again." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Step 2: Drain pending storage_cleanup_queue items via service_role Storage API
    const { data: queuedRows } = await adminClient
      .from("storage_cleanup_queue")
      .select("id, bucket_id, object_path, attempts")
      .is("processed_at", null)
      .lt("attempts", 5)
      .limit(200);

    if (queuedRows && queuedRows.length > 0) {
      const byBucket = new Map<string, { ids: number[]; paths: string[] }>();
      for (const row of queuedRows) {
        const bucket = String(row.bucket_id);
        if (!byBucket.has(bucket)) byBucket.set(bucket, { ids: [], paths: [] });
        byBucket.get(bucket)!.ids.push(Number(row.id));
        byBucket.get(bucket)!.paths.push(String(row.object_path));
      }

      for (const [bucket, batch] of byBucket.entries()) {
        const { error: rmErr } = await adminClient.storage.from(bucket).remove(batch.paths);
        if (!rmErr) {
          await adminClient
            .from("storage_cleanup_queue")
            .update({ processed_at: new Date().toISOString() })
            .in("id", batch.ids);
        } else {
          for (const id of batch.ids) {
            await adminClient
              .from("storage_cleanup_queue")
              .update({
                attempts: 1,
                last_error: rmErr.message.slice(0, 250),
              })
              .eq("id", id);
          }
        }
      }
    }

    // Step 3: Dispatch confirmation email prior to purging auth.users
    const confirmedEmail = String(erasureResult?.email || user.email || "");
    const confirmedName = String(erasureResult?.full_name || "User");
    await sendDeletionConfirmationEmail(confirmedEmail, confirmedName);

    // Step 4: Permanently delete user from Supabase GoTrue (auth.users, identities, sessions)
    const { error: authDelErr } = await adminClient.auth.admin.deleteUser(user.id);
    if (authDelErr) {
      console.error("[delete-account] auth.admin.deleteUser failed:", authDelErr.message);
      return new Response(JSON.stringify({ error: "Profile deleted, but authentication cleanup failed." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    console.error("[delete-account] Unhandled error:", error instanceof Error ? error.message : error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred during account deletion." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
