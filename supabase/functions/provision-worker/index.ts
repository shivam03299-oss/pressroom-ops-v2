// provision-worker — create a worker login (auth user) + fix the profile to
// role='worker' and drop the orphan tenant the signup trigger mints. Token-gated
// (app_config.provision_worker_token). Admin-only internal tool.
//
// POST { token, workers: [{ email, password, name, worker_id }] }
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

Deno.serve(async (req) => {
  try {
    const body = await req.json().catch(() => ({}));
    const token = body.token || "";
    const { data: cfg } = await sb.from("app_config").select("value").eq("key", "provision_worker_token").single();
    if (!cfg?.value || token !== cfg.value) return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });

    const results: any[] = [];
    for (const w of (body.workers || [])) {
      try {
        const email = String(w.email || "").trim().toLowerCase();
        const name = String(w.name || "").trim();
        const { data: created, error } = await sb.auth.admin.createUser({
          email, password: String(w.password || ""), email_confirm: true,
          user_metadata: { full_name: name },
        });
        if (error || !created?.user) { results.push({ email, ok: false, error: error?.message || "create failed" }); continue; }
        const uid = created.user.id;
        // Signup trigger made this a client + minted t-<name>; fix to worker.
        const { error: pErr } = await sb.from("profiles")
          .update({ role: "worker", worker_id: w.worker_id, tenant_id: null, name }).eq("id", uid);
        if (pErr) { results.push({ email, ok: false, id: uid, error: "profile: " + pErr.message }); continue; }
        // Best-effort: drop the orphan tenant the trigger created.
        const slug = "t-" + name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
        const { error: tErr } = await sb.from("tenants").delete().eq("id", slug);
        results.push({ email, ok: true, id: uid, worker_id: w.worker_id, tenant_dropped: !tErr });
      } catch (e) { results.push({ email: w.email, ok: false, error: String(e) }); }
    }
    return new Response(JSON.stringify({ results }), { headers: { "content-type": "application/json" } });
  } catch (e) {
    return new Response(JSON.stringify({ error: String(e) }), { status: 500 });
  }
});
