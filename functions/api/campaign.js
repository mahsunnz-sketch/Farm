import { campaignBatch, json, safeEqual } from "../../src/lib/tg.js";

// Yönetici: altın yumurta kampanya mesajını (fotoğraflı) tüm oyunculara parça parça gönderir.
// Her çağrı en fazla 40 kişiye gönderir; "left" 0 olana kadar tekrar çağrılır. Bir kişiye en fazla 1 kez gider.
export async function onRequest({ request, env }) {
  if (!env.SECRET || !env.BOT_TOKEN || !env.DB) return json({ error: "not_configured" }, 500);
  const url = new URL(request.url);
  if (!safeEqual(request.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.SECRET)) return json({ error: "forbidden" }, 403);
  return json({ ok: true, ...(await campaignBatch(env, 40)) });
}
