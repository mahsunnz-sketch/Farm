// Cloudflare Worker: /api/* isteklerini ilgili işleyiciye yönlendirir,
// geri kalan her şey (oyun sayfası) public/ klasöründen statik olarak sunulur.
import * as invoice from "../functions/api/invoice.js";
import * as status from "../functions/api/status.js";
import * as telegram from "../functions/api/telegram.js";
import * as setup from "../functions/api/setup.js";
import * as admin from "../functions/api/admin.js";
import * as admintest from "../functions/api/admintest.js";
import * as gold from "../functions/api/gold.js";
import * as withdraw from "../functions/api/withdraw.js";
import * as remind from "../functions/api/remind.js";
import * as botinfo from "../functions/api/botinfo.js";
import * as boostretro from "../functions/api/boostretro.js";
import * as campaign from "../functions/api/campaign.js";
import { remindUsers, runScheduledJobs } from "./lib/tg.js";
import * as adminwd from "../functions/api/adminwd.js";

const routes = {
  "/api/invoice": invoice,
  "/api/status": status,
  "/api/telegram": telegram,
  "/api/setup": setup,
  "/api/admin": admin,
  "/api/gold": gold,
  "/api/admintest": admintest,
  "/api/withdraw": withdraw,
  "/api/adminwd": adminwd,
  "/api/remind": remind,
  "/api/botinfo": botinfo,
  "/api/boostretro": boostretro,
  "/api/campaign": campaign,
};

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    const h = routes[pathname];
    if (h) return h.onRequest({ request, env, ctx });
    if (pathname.startsWith("/api/")) {
      return new Response(JSON.stringify({ error: "not_found" }), { status: 404, headers: { "content-type": "application/json" } });
    }
    return env.ASSETS.fetch(request);
  },
  // Her saat başı: 24 saattir girmeyen oyunculara hatırlatma gönder
  // Her 5 dakikada bir çağrılır: hatırlatma yalnızca saat başında, zamanlı işler (kampanya) her seferinde.
  async scheduled(event, env, ctx) {
    const minute = new Date(event.scheduledTime || Date.now()).getUTCMinutes();
    if (minute === 0) ctx.waitUntil(remindUsers(env).catch(() => {}));
    ctx.waitUntil(runScheduledJobs(env).catch(() => {}));
  },
};
