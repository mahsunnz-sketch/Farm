import { init, json, notifyBoost, safeEqual } from "../../src/lib/tg.js";

// Yönetici: daha önce 3 veya daha fazla arkadaş davet etmiş oyunculara (ve ilk 3 davetlisine) şimdi 24 saat altın yumurta verir.
// Daha önce boost almış olanlara dokunmaz (tekrar basılsa da süre uzamaz).
export async function onRequest({ request, env }) {
  if (!env.SECRET || !env.DB) return json({ error: "not_configured" }, 500);
  const url = new URL(request.url);
  if (!safeEqual(request.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.SECRET)) return json({ error: "forbidden" }, 403);
  await init(env);
  const until = Date.now() + 24 * 3600 * 1000;
  const inviters = (await env.DB.prepare("SELECT inviter FROM referrals GROUP BY inviter HAVING COUNT(*) >= 3").all()).results || [];
  let given = 0;
  for (const { inviter } of inviters) {
    const kids = (await env.DB.prepare("SELECT invitee FROM referrals WHERE inviter = ? ORDER BY at ASC LIMIT 3").bind(inviter).all()).results || [];
    for (const u of [inviter, ...kids.map((x) => x.invitee)]) {
      const r = await env.DB.prepare("INSERT OR IGNORE INTO boosts (uid, until) VALUES (?, ?)").bind(String(u), until).run();
      if (r.meta && r.meta.changes) { given++; await notifyBoost(env, u); await new Promise((ok) => setTimeout(ok, 60)); }
    }
  }
  return json({ ok: true, inviters: inviters.length, given });
}
