import { json, safeEqual, sendReminder, remindStats, remindUsers } from "../../src/lib/tg.js";

// Yönetici: tek bir oyuncuya hemen test hatırlatması gönderir (uid=...), ya da şimdi toplu çalıştırır (run=1).
export async function onRequest({ request, env }) {
  if (!env.SECRET || !env.DB || !env.BOT_TOKEN) return json({ error: "not_configured" }, 500);
  const url = new URL(request.url);
  if (!safeEqual(request.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.SECRET)) return json({ error: "forbidden" }, 403);
  const uid = String(url.searchParams.get("uid") || "").replace(/\D/g, "");
  if (uid) {
    const row = await env.DB.prepare("SELECT lang FROM users WHERE uid = ?").bind(uid).first();
    const r = await sendReminder(env, uid, row ? row.lang : "tr");
    return json({ ok: !!r.ok, error: r.ok ? null : (r.description || "gönderilemedi") });
  }
  if (url.searchParams.get("run")) return json({ ok: true, ...(await remindUsers(env)) });
  return json({ ok: true, ...(await remindStats(env)) });
}
