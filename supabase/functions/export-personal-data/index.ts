// supabase/functions/export-personal-data/index.ts
// GDPR Art. 15/20 & India DPDP Act personal data export with 15-minute signed Storage URLs.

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

    // Rate-limit personal data exports (5 per 5 minutes)
    const { data: rlData, error: rlErr } = await adminClient.rpc(
      "check_and_increment_rate_limit",
      {
        p_actor_key: user.id,
        p_scope: "data_export",
        p_max_requests: 5,
        p_window_seconds: 300,
      },
    );
    if (!rlErr && rlData) {
      const rlRow = Array.isArray(rlData) ? rlData[0] : rlData;
      if (!rlRow?.allowed) {
        return new Response(JSON.stringify({ error: "Please wait a few minutes before requesting another export." }), {
          status: 429,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
    }

    const { data: archive, error: exportErr } = await userClient.rpc("export_my_personal_data");
    if (exportErr || !archive) {
      console.error("[export-personal-data] RPC error:", exportErr?.message);
      return new Response(JSON.stringify({ error: "Unable to compile personal data export." }), {
        status: 500,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Attach 15-minute signed download URLs for caller's uploaded proof files
    const uploadedFiles = Array.isArray(archive.uploaded_files) ? archive.uploaded_files : [];
    const signedFiles = await Promise.all(
      uploadedFiles.map(async (f: Record<string, unknown>) => {
        const path = typeof f.storage_path === "string" ? f.storage_path : "";
        if (!path) return f;
        const { data: signed } = await adminClient.storage
          .from("project-proofs")
          .createSignedUrl(path, 900);
        return {
          ...f,
          signed_download_url_15m: signed?.signedUrl ?? null,
        };
      }),
    );

    const payload = {
      ...archive,
      auth_account: {
        id: user.id,
        email: user.email,
        email_confirmed_at: user.email_confirmed_at,
        created_at: user.created_at,
        last_sign_in_at: user.last_sign_in_at,
        providers: user.app_metadata?.providers ?? [],
      },
      uploaded_files: signedFiles,
    };

    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error: unknown) {
    console.error("[export-personal-data] Unhandled error:", error instanceof Error ? error.message : error);
    return new Response(JSON.stringify({ error: "An unexpected error occurred while exporting data." }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
