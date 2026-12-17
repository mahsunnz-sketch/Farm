import { grantRetroBoost, json, safeEqual } from "../../src/lib/tg.js";

// Yönetici: daha önce 3 veya daha fazla arkadaş davet etmiş oyunculara (ve ilk 3 davetlisine) şimdi 24 saat altın yumurta verir.
// Daha önce boost almış olanlara dokunmaz (tekrar basılsa da süre uzamaz).
export async function onRequest({ request, env }) {
  if (!env.SECRET || !env.DB) return json({ error: "not_configured" }, 500);
  const url = new URL(request.url);
  if (!safeEqual(request.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.SECRET)) return json({ error: "forbidden" }, 403);
  return json({ ok: true, ...(await grantRetroBoost(env)) });
}
