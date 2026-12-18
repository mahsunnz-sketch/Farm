// Cloudflare Pages Functions için ortak yardımcılar (D1 veritabanı + Telegram)

export const MAX_EXTRA = 3; // 1 ücretsiz + 3 ödemeli = 4 çiftçi
export const UNLOCK_ITEMS = { d: "Ördek", s: "Koyun", p: "Kovan", w: "İnek", z: "Domuz", e: "Keçi", o: "Kaz", t: "Hindi", Z: "Domuz", E: "Keçi", O: "Kaz", T: "Hindi" }; // Yıldızla açılan hayvanlar
export const UNLOCK_PRICE = { d: 100, s: 100, p: 100, w: 100, z: 150, e: 150, o: 150, t: 150 }; // Yıldız fiyatları

export function price(env) {
  const p = parseInt(env.STAR_PRICE || "100", 10);
  return Number.isFinite(p) && p > 0 ? p : 100;
}

export const EARLY = { Z: "z", E: "e", O: "o", T: "t" }; // erken açılış (gün şartını atlar)
// Ek hayvan adetleri (2., 3., 4. ...): her biri Yıldızla. Anahtar: "+<hayvan><adet>", örn. "+c2".
export const EX_PRICE = { c: 100, d: 100, s: 100, p: 100, w: 100, z: 150, e: 150, o: 150, t: 150 };
export const EX_MAX = { c: 5, d: 4, s: 3, p: 3, w: 3, z: 4, e: 4, o: 4, t: 4 };
export const EX_MIN = { c: 99 }; // yalnızca tavuk altınla; ek adedi Yıldızla satılmaz
// Yalnızca Yıldızla (altınsız) hayvan: domuz/keçi/kaz/hindi, adet başına 300 ⭐. Öğe: $z1, $z2 ...
export const SO_PRICE = 300;
export function isStarOnly(item) { const m = /^\$([zeot])([1-4])$/.exec(item || ""); return !!m && +m[2] <= EX_MAX[m[1]]; }
export function isExtra(item) { const m = /^\+([cdspwzeot])([2-9])$/.exec(item || ""); return !!m && +m[2] <= EX_MAX[m[1]] && +m[2] >= (EX_MIN[m[1]] || 2); }
export const ALL_PRICE = 2000; // tüm hayvanların kilidi + her hayvandan 1 hediye
export const ALL_KEYS = ["d","s","p","w","z","e","o","t","D","S","P","W","Z","E","O","T","ALL"];
export async function grantAll(env, uid, charge) { for (const k of ALL_KEYS) await recordUnlock(env, uid, k, charge); }
export async function recordStarOnly(env, uid, item, charge) {
  await recordUnlock(env, uid, item, charge);
  if (item[2] === "1") { await recordUnlock(env, uid, item[1], charge); await recordUnlock(env, uid, item[1].toUpperCase(), charge); }
}
export function unlockPrice(item) { return UNLOCK_PRICE[item] || 100; }
// Erken açılış: 200 Yıldız; normal 150 Yıldızı daha önce ödediyse sadece 50 fark.
export async function unlockAmount(env, uid, item) {
  if (item === "ALL") return ALL_PRICE;
  if (isStarOnly(item)) return SO_PRICE;
  if (isExtra(item)) return EX_PRICE[item[1]];
  if (EARLY[item]) {
    const have = await listUnlocks(env, uid);
    return have[EARLY[item]] ? 50 : 200;
  }
  return unlockPrice(item);
}

export const json = (obj, status = 200) =>
  new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });

function hex(buf) {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function safeEqual(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

async function hmac(keyBytes, msg) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
}

// Telegram Mini App initData doğrulaması (resmi yöntem)
export async function verifyInitData(initData, botToken, maxAgeSec = 86400) {
  if (typeof initData !== "string" || !initData || initData.length > 4096) return null;
  const params = new URLSearchParams(initData);
  const hash = params.get("hash");
  if (!hash) return null;
  params.delete("hash");
  const dcs = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), botToken);
  const calc = hex(await hmac(secret, dcs));
  if (!safeEqual(calc, hash)) return null;
  const authDate = parseInt(params.get("auth_date") || "0", 10);
  if (!authDate || Date.now() / 1000 - authDate > maxAgeSec) return null;
  try {
    const user = JSON.parse(params.get("user") || "null");
    if (!user || !Number.isInteger(user.id)) return null;
    return user;
  } catch { return null; }
}

export async function tgApi(env, method, body) {
  const r = await fetch(`https://api.telegram.org/bot${env.BOT_TOKEN}/${method}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body || {}),
  });
  return r.json();
}

// --- Veritabanı (D1) ---
let ready = false;
export async function init(env) {
  if (ready) return;
  await env.DB.batch([
    env.DB.prepare("CREATE TABLE IF NOT EXISTS farmers (charge TEXT PRIMARY KEY, uid TEXT NOT NULL, at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS farmers_uid ON farmers(uid)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS unlocks (uid TEXT NOT NULL, item TEXT NOT NULL, charge TEXT, at INTEGER NOT NULL, PRIMARY KEY (uid, item))"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS users (uid TEXT PRIMARY KEY, first INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS referrals (invitee TEXT PRIMARY KEY, inviter TEXT NOT NULL, at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS referrals_inviter ON referrals(inviter)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS boosts (uid TEXT PRIMARY KEY, until INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS gold (uid TEXT PRIMARY KEY, bal INTEGER NOT NULL DEFAULT 0, credit REAL NOT NULL DEFAULT 0, at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS withdrawals (id INTEGER PRIMARY KEY AUTOINCREMENT, uid TEXT NOT NULL, address TEXT NOT NULL, gold INTEGER NOT NULL, usd REAL NOT NULL, status TEXT NOT NULL, stats TEXT, at INTEGER NOT NULL, decided INTEGER, txid TEXT, credited INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE INDEX IF NOT EXISTS wd_uid ON withdrawals(uid)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS payments (charge TEXT PRIMARY KEY, uid TEXT NOT NULL, kind TEXT NOT NULL, item TEXT, amount INTEGER NOT NULL, at INTEGER NOT NULL)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS wallet (uid TEXT PRIMARY KEY, stars INTEGER NOT NULL DEFAULT 0)"),
    env.DB.prepare("CREATE TABLE IF NOT EXISTS wallet_log (charge TEXT PRIMARY KEY, uid TEXT NOT NULL, delta INTEGER NOT NULL, at INTEGER NOT NULL)"),
  ]);
  try { await env.DB.prepare("ALTER TABLE users ADD COLUMN seen INTEGER").run(); } catch {}
  for (const col of ["pend REAL DEFAULT 0", "earned INTEGER DEFAULT 0"]) {
    try { await env.DB.prepare("ALTER TABLE referrals ADD COLUMN " + col).run(); } catch {}
  }
  for (const col of ["lang TEXT", "reminded INTEGER", "rcount INTEGER DEFAULT 0", "blocked INTEGER DEFAULT 0", "camp INTEGER DEFAULT 0"]) {
    try { await env.DB.prepare("ALTER TABLE users ADD COLUMN " + col).run(); } catch {}
  }
  ready = true;
}

export async function listPaid(env, uid) {
  await init(env);
  const r = await env.DB.prepare("SELECT charge FROM farmers WHERE uid = ? ORDER BY at, charge").bind(String(uid)).all();
  return (r.results || []).map((x) => x.charge);
}

export async function recordPaid(env, uid, chargeId) {
  await init(env);
  await env.DB.prepare("INSERT OR IGNORE INTO farmers (charge, uid, at) VALUES (?, ?, ?)")
    .bind(String(chargeId), String(uid), Date.now()).run();
}

export async function listUnlocks(env, uid) {
  await init(env);
  const r = await env.DB.prepare("SELECT item FROM unlocks WHERE uid = ?").bind(String(uid)).all();
  const out = {};
  for (const x of r.results || []) out[x.item] = true;
  return out;
}

export async function recordUnlock(env, uid, item, chargeId) {
  await init(env);
  await env.DB.prepare("INSERT OR IGNORE INTO unlocks (uid, item, charge, at) VALUES (?, ?, ?, ?)")
    .bind(String(uid), item, String(chargeId), Date.now()).run();
}

// Oyuncunun ilk görüldüğü an (gün sayacı için, sunucu saatiyle)
export async function firstSeen(env, uid, lang) {
  await init(env);
  await env.DB.prepare("INSERT OR IGNORE INTO users (uid, first) VALUES (?, ?)").bind(String(uid), Date.now()).run();
  await env.DB.prepare("UPDATE users SET seen = ?, rcount = 0, blocked = 0, lang = COALESCE(?, lang) WHERE uid = ?").bind(Date.now(), lang ? String(lang).slice(0, 2).toLowerCase() : null, String(uid)).run();
  const row = await env.DB.prepare("SELECT first FROM users WHERE uid = ?").bind(String(uid)).first();
  return row ? row.first : Date.now();
}

// --- Yıldız cüzdanı: oyuncu Yıldız yükler, oyundaki Yıldızlı alımlar buradan düşer ---
export const DEPOSITS = [100, 200, 300, 400, 500, 1000];
export async function getStars(env, uid) {
  await init(env);
  const row = await env.DB.prepare("SELECT stars FROM wallet WHERE uid = ?").bind(String(uid)).first();
  return row ? row.stars : 0;
}
// Aynı ödeme iki kez yazılmasın diye charge benzersiz tutulur.
export async function addStars(env, uid, amount, charge) {
  await init(env);
  const r = await env.DB.prepare("INSERT OR IGNORE INTO wallet_log (charge, uid, delta, at) VALUES (?, ?, ?, ?)")
    .bind(String(charge), String(uid), amount, Date.now()).run();
  if (!r.meta || !r.meta.changes) return false;
  await env.DB.prepare("INSERT INTO wallet (uid, stars) VALUES (?, ?) ON CONFLICT(uid) DO UPDATE SET stars = stars + excluded.stars")
    .bind(String(uid), amount).run();
  return true;
}
// Yetiyorsa düşer (tek adımda, çift harcama olmaz).
export async function spendStars(env, uid, amount, charge) {
  await init(env);
  const r = await env.DB.prepare("UPDATE wallet SET stars = stars - ?1 WHERE uid = ?2 AND stars >= ?1").bind(amount, String(uid)).run();
  if (!r.meta || !r.meta.changes) return false;
  await env.DB.prepare("INSERT OR IGNORE INTO wallet_log (charge, uid, delta, at) VALUES (?, ?, ?, ?)")
    .bind(String(charge), String(uid), -amount, Date.now()).run();
  return true;
}
export async function refundStars(env, uid, amount) {
  await init(env);
  await env.DB.prepare("UPDATE wallet SET stars = stars + ? WHERE uid = ?").bind(amount, String(uid)).run();
}

// --- Arkadaş daveti: davet edilen yeni oyuncu bir kez sayılır ---
export async function userExists(env, uid) {
  await init(env);
  const row = await env.DB.prepare("SELECT 1 AS x FROM users WHERE uid = ?").bind(String(uid)).first();
  return !!row;
}
// Davet edilen daha önce hiç oynamadıysa, kendisi değilse ve daha önce davet edilmediyse kaydeder.
export async function recordReferral(env, inviter, invitee) {
  inviter = String(inviter); invitee = String(invitee);
  if (!/^\d+$/.test(inviter) || inviter === invitee) return false;
  if (await userExists(env, invitee)) return false;
  const r = await env.DB.prepare("INSERT OR IGNORE INTO referrals (invitee, inviter, at) VALUES (?, ?, ?)")
    .bind(invitee, inviter, Date.now()).run();
  const added = !!(r.meta && r.meta.changes);
  // 3. arkadaş katılınca: davet eden ve o 3 kişi 24 saat altın yumurta (ördek yumurtası 2 kat) kazanır.
  if (added) {
    try {
      const rows = (await env.DB.prepare("SELECT invitee FROM referrals WHERE inviter = ? ORDER BY at ASC").bind(inviter).all()).results || [];
      if (rows.length === 3) {
        const until = Date.now() + 24 * 3600 * 1000;
        for (const u of [inviter, ...rows.map((x) => x.invitee)]) {
          const g = await env.DB.prepare("INSERT OR IGNORE INTO boosts (uid, until) VALUES (?, ?)").bind(String(u), until).run();
          if (g.meta && g.meta.changes) await notifyBoost(env, u);
        }
      }
    } catch {}
  }
  return added;
}
export async function boostUntil(env, uid) {
  const r = await env.DB.prepare("SELECT until FROM boosts WHERE uid = ?").bind(String(uid)).first();
  return r ? Number(r.until) : 0;
}
export async function countReferrals(env, uid) {
  await init(env);
  const row = await env.DB.prepare("SELECT COUNT(*) AS n FROM referrals WHERE inviter = ?").bind(String(uid)).first();
  return row ? row.n : 0;
}
let botName = null, botMain = false, menuSet = false;
export async function botInfo(env, origin) {
  if (!botName) {
    try {
      const r = await tgApi(env, "getMe", {});
      if (r && r.ok && r.result.username) { botName = r.result.username; botMain = !!r.result.has_main_web_app; }
    } catch {}
  }
  // Sohbetin sol altındaki menü düğmesi doğrudan oyunu açsın (bir kez ayarlanır).
  if (!menuSet && origin) {
    menuSet = true;
    try { await tgApi(env, "setChatMenuButton", { menu_button: { type: "web_app", text: "🌾 Oyna", web_app: { url: origin } } }); } catch {}
  }
  return { name: botName, main: botMain };
}
export async function botUsername(env) { return (await botInfo(env)).name; }

// --- Yönetim paneli ---
export async function recordPayment(env, charge, uid, kind, item, amount) {
  await init(env);
  await env.DB.prepare("INSERT OR IGNORE INTO payments (charge, uid, kind, item, amount, at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(String(charge), String(uid), kind, item || null, amount, Date.now()).run();
}
export async function adminStats(env) {
  await init(env);
  const now = Date.now(), DAY = 86400000, q = async (sql, ...a) => (await env.DB.prepare(sql).bind(...a).all()).results || [];
  const one = async (sql, ...a) => (await q(sql, ...a))[0] || {};
  const day14 = now - 14 * DAY;
  const [users, new24, new7, act24, act7, elig, signups, pay, payKind, payDay, recent, w, wdep, wspent, refs, topRef, farmers, unl] = await Promise.all([
    one("SELECT COUNT(*) n FROM users"),
    one("SELECT COUNT(*) n FROM users WHERE first > ?", now - DAY),
    one("SELECT COUNT(*) n FROM users WHERE first > ?", now - 7 * DAY),
    one("SELECT COUNT(*) n FROM users WHERE seen > ?", now - DAY),
    one("SELECT COUNT(*) n FROM users WHERE seen > ?", now - 7 * DAY),
    one("SELECT COUNT(*) n FROM users WHERE first < ?", now - 30 * DAY),
    q("SELECT strftime('%Y-%m-%d', first/1000, 'unixepoch') d, COUNT(*) n FROM users WHERE first > ? GROUP BY d ORDER BY d", day14),
    one("SELECT COUNT(*) n, COALESCE(SUM(amount),0) s FROM payments"),
    q("SELECT kind, COUNT(*) n, SUM(amount) s FROM payments GROUP BY kind"),
    q("SELECT strftime('%Y-%m-%d', at/1000, 'unixepoch') d, SUM(amount) s FROM payments WHERE at > ? GROUP BY d ORDER BY d", day14),
    q("SELECT uid, kind, item, amount, at FROM payments ORDER BY at DESC LIMIT 15"),
    one("SELECT COALESCE(SUM(stars),0) s, COUNT(CASE WHEN stars>0 THEN 1 END) n FROM wallet"),
    one("SELECT COALESCE(SUM(delta),0) s, COUNT(*) n FROM wallet_log WHERE delta > 0"),
    one("SELECT COALESCE(-SUM(delta),0) s, COUNT(*) n FROM wallet_log WHERE delta < 0"),
    one("SELECT COUNT(*) n FROM referrals"),
    q("SELECT inviter uid, COUNT(*) n FROM referrals GROUP BY inviter ORDER BY n DESC LIMIT 5"),
    one("SELECT COUNT(*) n FROM farmers"),
    q("SELECT item, COUNT(*) n FROM unlocks WHERE item = lower(item) GROUP BY item"),
  ]);
  return {
    now,
    users: { total: users.n, new24: new24.n, new7: new7.n, active24: act24.n, active7: act7.n, eligible30: elig.n, signups },
    payments: { count: pay.n, stars: pay.s, byKind: payKind, byDay: payDay, recent },
    wallet: { balance: w.s, holders: w.n, deposited: wdep.s, deposits: wdep.n, spent: wspent.s, spends: wspent.n },
    referrals: { total: refs.n, top: topRef },
    shop: { paidFarmers: farmers.n, unlocks: unl },
    withdrawals: { enabled: false, requested: 0 },
  };
}
// --- Kripto çekim talepleri (USDT TRC20, elle ödenir) ---
export const WD_GOLD_PER_USD = 20000;  // 20.000 altın = 1 USDT (1.000.000 altın = 50 USDT)
export const STAR_USD = 0.013;         // 1 Star geliştiriciye ~0,013 $ bırakır
export const POOL_PCT = 0.30;          // toplam ödeme, net gelirin en çok %30'u
export const WD_MIN_GOLD = 1000000;    // en az 1 milyon altın
export const WD_DAYS = 30;
const UNLOCK_DAY = { c: 1, d: 2, s: 3, p: 3, w: 3, z: 45, e: 60, o: 75, t: 90 };
// Bütün hayvanların kilidi açık mı? (gün dolduysa ya da Stars ile erken açıldıysa)
export async function allAnimalsUnlocked(env, uid, first) {
  const day = Math.floor((Date.now() - first) / 86400000) + 1;
  const unl = await listUnlocks(env, uid);
  const missing = Object.keys(UNLOCK_DAY).filter((k) => day < UNLOCK_DAY[k] && !unl[k.toUpperCase()]);
  return missing;
}             // oynamaya başladıktan 30 gün sonra
export const WD_MAX_PER_DAY = 40000;  // bir oyuncunun gün başına kazanabileceği en çok altın (sunucu sınırı)
export const TRC20 = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
export async function createWithdrawal(env, uid, address, gold, stats) {
  await init(env);
  const first = await firstSeen(env, uid);
  if (Date.now() - first < WD_DAYS * 86400000) return { error: "locked", opensAt: first + WD_DAYS * 86400000 };
  const missing = await allAnimalsUnlocked(env, uid, first);
  if (missing.length) return { error: "animals_locked", missing };
  if (!TRC20.test(address || "")) return { error: "bad_address" };
  if (!Number.isInteger(gold) || gold < WD_MIN_GOLD || gold % WD_GOLD_PER_USD !== 0) return { error: "bad_amount" };
  const open = await env.DB.prepare("SELECT 1 AS x FROM withdrawals WHERE uid = ? AND status = 'pending'").bind(String(uid)).first();
  if (open) return { error: "pending_exists" };
  // Hile freni: altın telefonda tutulduğu için, geçen güne göre kazanılabilecek en çok altını sunucu sınırlar.
  const cap = Math.floor((Date.now() - first) / 86400000) * WD_MAX_PER_DAY;
  const used = await env.DB.prepare("SELECT COALESCE(SUM(gold),0) AS g FROM withdrawals WHERE uid = ? AND status IN ('pending','paid')").bind(String(uid)).first();
  if ((used ? used.g : 0) + gold > cap) return { error: "over_cap", max: Math.max(0, cap - (used ? used.g : 0)) };
  const usd = gold / WD_GOLD_PER_USD;
  const pool = await poolStatus(env);
  if (usd > pool.available) return { error: "pool_empty", available: Math.floor(pool.available) };
  const dd = await env.DB.prepare("UPDATE gold SET bal = bal - ? WHERE uid = ? AND bal >= ?").bind(gold, String(uid), gold).run();
  if (!(dd.meta && dd.meta.changes)) return { error: "no_gold", bal: await goldBal(env, uid) };
  const r = await env.DB.prepare("INSERT INTO withdrawals (uid, address, gold, usd, status, stats, at) VALUES (?, ?, ?, ?, 'pending', ?, ?)")
    .bind(String(uid), address, gold, usd, JSON.stringify(stats || {}).slice(0, 1000), Date.now()).run();
  return { ok: true, usd, id: r.meta && r.meta.last_row_id, bal: await goldBal(env, uid) };
}
export async function listWithdrawals(env, uid) {
  await init(env);
  const r = await env.DB.prepare("SELECT id, gold, usd, status, txid, credited, at FROM withdrawals WHERE uid = ? ORDER BY id DESC LIMIT 10").bind(String(uid)).all();
  return r.results || [];
}
export async function ackWithdrawals(env, uid, ids) {
  await init(env);
  for (const id of (ids || []).slice(0, 10)) {
    if (Number.isInteger(id)) await env.DB.prepare("UPDATE withdrawals SET credited = 1 WHERE id = ? AND uid = ? AND status = 'rejected'").bind(id, String(uid)).run();
  }
}
export async function adminWithdrawals(env) {
  await init(env);
  const r = await env.DB.prepare("SELECT w.id, w.uid, w.address, w.gold, w.usd, w.status, w.stats, w.at, w.decided, w.txid, u.first, g.bal AS srv FROM withdrawals w LEFT JOIN users u ON u.uid = w.uid LEFT JOIN gold g ON g.uid = w.uid ORDER BY (w.status = 'pending') DESC, w.id DESC LIMIT 40").all();
  return r.results || [];
}
export async function decideWithdrawal(env, id, action, txid) {
  await init(env);
  const st = action === "paid" ? "paid" : action === "rejected" ? "rejected" : null;
  if (!st || !Number.isInteger(id)) return false;
  if (st === "paid") {
    // Onay şartı: talep en az 1.000.000 altın ve bütün hayvanların kilidi açık olmalı
    const w0 = await env.DB.prepare("SELECT uid, gold, status FROM withdrawals WHERE id = ?").bind(id).first();
    if (!w0 || w0.status !== "pending" || w0.gold < WD_MIN_GOLD) return "conditions";
    const f0 = await firstSeen(env, w0.uid);
    if ((await allAnimalsUnlocked(env, w0.uid, f0)).length) return "conditions";
  }
  const r = await env.DB.prepare("UPDATE withdrawals SET status = ?, decided = ?, txid = ? WHERE id = ? AND status = 'pending'")
    .bind(st, Date.now(), String(txid || "").slice(0, 120) || null, id).run();
  const done = !!(r.meta && r.meta.changes);
  if (done && st === "rejected") {
    // Reddedilen talebin altını sunucu bakiyesine iade et
    const w = await env.DB.prepare("SELECT uid, gold FROM withdrawals WHERE id = ?").bind(id).first();
    if (w) await env.DB.prepare("UPDATE gold SET bal = bal + ? WHERE uid = ?").bind(w.gold, w.uid).run();
  }
  return done;
}

// --- Sunucu altın kasası: asıl bakiye burada, telefondaki rakam sadece kopya ---
export const GOLD_PER_HOUR = 1667;   // saatte kazanılabilecek en çok altın (günde ~40.000)
export const GOLD_MAX_CREDIT = 40000; // birikebilen en çok "kazanma hakkı"
export const GOLD_BURST = 500;
export async function goldSync(env, uid, coins, base) {
  await init(env);
  uid = String(uid);
  const now = Date.now();
  coins = Math.max(0, Math.floor(Number(coins) || 0));
  const row = await env.DB.prepare("SELECT bal, credit, at FROM gold WHERE uid = ?").bind(uid).first();
  if (!row) {
    const first = await firstSeen(env, uid);
    const cap = Math.floor((now - first) / 86400000) * WD_MAX_PER_DAY + GOLD_BURST;
    const bal = Math.min(coins, cap);
    await env.DB.prepare("INSERT OR IGNORE INTO gold (uid, bal, credit, at) VALUES (?, ?, ?, ?)").bind(uid, bal, GOLD_BURST, now).run();
    const r = await env.DB.prepare("SELECT bal FROM gold WHERE uid = ?").bind(uid).first();
    return r ? r.bal : bal;
  }
  let credit = Math.min(GOLD_MAX_CREDIT, row.credit + GOLD_PER_HOUR * Math.max(0, now - row.at) / 3600000);
  let bal = row.bal;
  if (base !== null && base !== undefined && Number.isFinite(Number(base))) {
    const delta = coins - Math.floor(Number(base));
    if (delta > 0) { const acc = Math.min(delta, Math.floor(credit)); credit -= acc; bal += acc; if (acc > 0) { try { await creditInviter(env, uid, acc); } catch {} } }
    else bal = Math.max(0, bal + delta);
  }
  await env.DB.prepare("UPDATE gold SET bal = ?, credit = ?, at = ? WHERE uid = ?").bind(bal, credit, now, uid).run();
  return bal;
}
export async function goldBal(env, uid) {
  const r = await env.DB.prepare("SELECT bal FROM gold WHERE uid = ?").bind(String(uid)).first();
  return r ? r.bal : 0;
}

// --- Ödeme havuzu: ödemeler gelirin belli bir yüzdesiyle sınırlı ---
export async function poolStatus(env) {
  await init(env);
  const p = await env.DB.prepare("SELECT COALESCE(SUM(amount),0) s FROM payments").first();
  const w = await env.DB.prepare("SELECT COALESCE(SUM(stars),0) s FROM wallet").first();
  const c = await env.DB.prepare("SELECT COALESCE(SUM(usd),0) u FROM withdrawals WHERE status IN ('pending','paid')").first();
  const stars = Math.max(0, (p ? p.s : 0) - (w ? w.s : 0));   // harcanmış (kazanılmış) Stars
  const net = stars * STAR_USD, pool = net * POOL_PCT, committed = c ? c.u : 0;
  return { stars, net, pool, committed, available: Math.max(0, pool - committed) };
}

// Yabancı oyunculara ödeme ekranı ve teşekkür mesajları kendi dilinde (tr dışı: ru, hi, diğerleri İngilizce)
const ANI = { c: ["Tavuk","Chicken","Курица","मुर्गी"], d: ["Ördek","Duck","Утка","बत्तख"], s: ["Koyun","Sheep","Овца","भेड़"], p: ["Kovan","Beehive","Улей","मधुमक्खी का छत्ता"], w: ["İnek","Cow","Корова","गाय"], z: ["Domuz","Pig","Свинья","सूअर"], e: ["Keçi","Goat","Коза","बकरी"], o: ["Kaz","Goose","Гусь","हंस"], t: ["Hindi","Turkey","Индейка","टर्की"] };
const LI = (lc) => { lc = String(lc || "tr").slice(0, 2).toLowerCase(); return lc === "tr" ? 0 : lc === "ru" ? 2 : lc === "hi" ? 3 : 1; };
export function aniName(lc, k) { const a = ANI[String(k).toLowerCase()]; return a ? a[LI(lc)] : String(k); }
const TXT = {
  dep: [(n) => [`${n} Yıldız yükle`, `Çiftlik Vadisi: oyun bakiyene ${n} Yıldız`], (n) => [`Add ${n} Stars`, `Farm Valley: ${n} Stars to your game balance`], (n) => [`Пополнить на ${n} звёзд`, `Ферма-долина: ${n} звёзд на игровой баланс`], (n) => [`${n} स्टार्स जोड़ें`, `फ़ार्म वैली: आपके गेम बैलेंस में ${n} स्टार्स`]],
  starter: [() => ["Başlangıç Paketi", "Çiftlik Vadisi: 1 ördek (ilk gün, tek seferlik)"], () => ["Starter Pack", "Farm Valley: 1 duck (first day, one time)"], () => ["Стартовый набор", "Ферма-долина: 1 утка (первый день, один раз)"], () => ["स्टार्टर पैक", "फ़ार्म वैली: 1 बत्तख (पहला दिन, एक बार)"]],
  farmer: [() => ["Yeni çiftçi", "Çiftlik Vadisi: tarlada çalışacak yeni bir çiftçi"], () => ["New farmer", "Farm Valley: a new farmer to work your field"], () => ["Новый фермер", "Ферма-долина: новый фермер для твоего поля"], () => ["नया किसान", "फ़ार्म वैली: आपके खेत पर काम करने वाला नया किसान"]],
  unlock: [(a, e) => [e ? `${a} erken açılış` : `${a} kilidi`, `Çiftlik Vadisi: ${a} satın alma hakkı`], (a, e) => [e ? `${a} early unlock` : `${a} unlock`, `Farm Valley: the right to buy ${a}`], (a, e) => [e ? `${a}: ранний доступ` : `${a}: открытие`, `Ферма-долина: право купить: ${a}`], (a, e) => [e ? `${a} जल्दी अनलॉक` : `${a} अनलॉक`, `फ़ार्म वैली: ${a} खरीदने का अधिकार`]],
  thxDep: [(n) => `Teşekkürler! Bakiyene ${n} ⭐ eklendi 🎉`, (n) => `Thank you! ${n} ⭐ added to your balance 🎉`, (n) => `Спасибо! На баланс добавлено ${n} ⭐ 🎉`, (n) => `धन्यवाद! आपके बैलेंस में ${n} ⭐ जुड़ गए 🎉`],
  thxStarter: [() => "Teşekkürler! Başlangıç paketin geldi: 1 ördek 🎁", () => "Thank you! Your starter pack arrived: 1 duck 🎁", () => "Спасибо! Твой стартовый набор пришёл: 1 утка 🎁", () => "धन्यवाद! आपका स्टार्टर पैक आ गया: 1 बत्तख 🎁"],
  thxFarmer: [() => "Teşekkürler! Yeni çiftçin tarlada işe başlıyor 🌾", () => "Thank you! Your new farmer is starting work in the field 🌾", () => "Спасибо! Твой новый фермер выходит на поле 🌾", () => "धन्यवाद! आपका नया किसान खेत में काम शुरू कर रहा है 🌾"],
  thxExtra: [(a) => `Teşekkürler! Yeni ${a} geliyor 🎉`, (a) => `Thank you! Your new ${a} is on its way 🎉`, (a) => `Спасибо! Твоё новое животное уже в пути: ${a} 🎉`, (a) => `धन्यवाद! आपका नया ${a} आ रहा है 🎉`],
  extra: [(a) => [`Ek ${a}`, `Çiftlik Vadisi: 1 adet ${a}`], (a) => [`Extra ${a}`, `Farm Valley: 1 more ${a}`], (a) => [`Ещё: ${a}`, `Ферма-долина: ещё одно животное — ${a}`], (a) => [`एक और ${a}`, `फ़ार्म वैली: 1 और ${a}`]],
  thxAll: [() => "Teşekkürler! Bütün hayvanların kilidi açıldı, her hayvandan 1 tane çiftliğine geliyor 🎉", () => "Thank you! All animals are unlocked and 1 of each is joining your farm 🎉", () => "Спасибо! Все животные открыты, по одному каждого уже едет на ферму 🎉", () => "धन्यवाद! सभी जानवर अनलॉक हो गए और हर जानवर में से 1 आपके खेत में आ रहा है 🎉"],
  all: [() => ["Tüm hayvanlar", "Çiftlik Vadisi: bütün hayvanların kilidi + her hayvandan 1 hediye"], () => ["All animals", "Farm Valley: unlock every animal + 1 of each as a gift"], () => ["Все животные", "Ферма-долина: открыть всех животных + по одному в подарок"], () => ["सभी जानवर", "फ़ार्म वैली: सभी जानवर अनलॉक + हर जानवर में से 1 तोहफ़ा"]],
  boost: [() => ["🥚✨ Altın yumurta etkinliği başladı!\n\nArkadaşların katıldı: 24 saat boyunca ördeklerin altın yumurtluyor, yumurtaların 2 kat değerli. Hemen çiftliğe gir ve topla! 🦆", "🥚 Yumurtaları topla"], () => ["🥚✨ Golden egg event started!\n\nYour friends joined: for 24 hours your ducks lay golden eggs worth double. Go to your farm and collect them! 🦆", "🥚 Collect the eggs"], () => ["🥚✨ Началось событие «Золотое яйцо»!\n\nДрузья присоединились: 24 часа твои утки несут золотые яйца, они стоят вдвое больше. Заходи на ферму и собирай! 🦆", "🥚 Собрать яйца"], () => ["🥚✨ गोल्डन अंडा इवेंट शुरू!\n\nदोस्त जुड़ गए: 24 घंटे तक आपकी बत्तखें सुनहरे अंडे देंगी, जिनकी कीमत दोगुनी है। अभी खेत पर जाएँ और इकट्ठा करें! 🦆", "🥚 अंडे इकट्ठा करें"]],
  thxUnlock: [(a) => `Teşekkürler! ${a} artık satın alınabilir 🎉`, (a) => `Thank you! You can now buy ${a} 🎉`, (a) => `Спасибо! Теперь можно купить: ${a} 🎉`, (a) => `धन्यवाद! अब आप ${a} खरीद सकते हैं 🎉`],
};
export function tx(lc, key, ...a) { return TXT[key][LI(lc)](...a); }

// Altın yumurta etkinliği başlayınca oyuncuya bot mesajı (botu hiç başlatmamışsa sessizce atlanır).
export async function notifyBoost(env, uid) {
  try {
    const row = await env.DB.prepare("SELECT lang FROM users WHERE uid = ?").bind(String(uid)).first();
    const [text, btn] = tx(row && row.lang, "boost");
    await tgApi(env, "sendMessage", { chat_id: Number(uid), text, reply_markup: { inline_keyboard: [[{ text: btn, web_app: { url: env.PUBLIC_URL || SITE } }]] } });
  } catch {}
}

// --- 24 saat girmeyen oyunculara hatırlatma (bot mesajı + fotoğraf + Oyna düğmesi) ---
const REMIND = {
  tr: ["🌾 24 saattir çiftliğini ziyaret etmedin!\n\nHasat ettiklerin seni bekliyor. Şimdi markette sat, altın kazan ve çiftliğini büyüt 🚜💰", "🌾 Çiftliğe git"],
  en: ["🌾 You haven't visited your farm for 24 hours!\n\nYour harvest is waiting. Sell it at the market now, earn gold and grow your farm 🚜💰", "🌾 Go to the farm"],
  ru: ["🌾 Ты не заходил на ферму уже 24 часа!\n\nУрожай ждёт тебя. Продай его на рынке, заработай золото и развивай ферму 🚜💰", "🌾 На ферму"],
  id: ["🌾 Sudah 24 jam kamu belum mengunjungi pertanianmu!\n\nPanenmu menunggu. Jual di pasar sekarang, dapatkan emas dan kembangkan pertanianmu 🚜💰", "🌾 Ke pertanian"],
  az: ["🌾 24 saatdır təsərrüfatına baş çəkmədin!\n\nMəhsulun səni gözləyir. İndi bazarda sat, qızıl qazan və təsərrüfatını böyüt 🚜💰", "🌾 Təsərrüfata get"],
  ar: ["🌾 لم تزر مزرعتك منذ 24 ساعة!\n\nمحصولك في انتظارك. بعه الآن في السوق واكسب الذهب ووسّع مزرعتك 🚜💰", "🌾 اذهب إلى المزرعة"],
  es: ["🌾 ¡Llevas 24 horas sin visitar tu granja!\n\nTu cosecha te espera. Véndela ahora en el mercado, gana oro y haz crecer tu granja 🚜💰", "🌾 Ir a la granja"],
  de: ["🌾 Du warst seit 24 Stunden nicht auf deiner Farm!\n\nDeine Ernte wartet. Verkaufe sie jetzt auf dem Markt, verdiene Gold und baue deine Farm aus 🚜💰", "🌾 Zur Farm"],
  fr: ["🌾 Tu n'as pas visité ta ferme depuis 24 heures !\n\nTa récolte t'attend. Vends-la au marché, gagne de l'or et fais grandir ta ferme 🚜💰", "🌾 Aller à la ferme"],
  hi: ["🌾 आपने 24 घंटे से अपने खेत का चक्कर नहीं लगाया!\n\nआपकी फसल इंतज़ार कर रही है। अभी बाज़ार में बेचें, सोना कमाएँ और अपना खेत बढ़ाएँ 🚜💰", "🌾 खेत पर जाएँ"],
  pt: ["🌾 Você não visita sua fazenda há 24 horas!\n\nSua colheita está esperando. Venda no mercado agora, ganhe ouro e faça sua fazenda crescer 🚜💰", "🌾 Ir à fazenda"],
};
export const SITE = "https://goosefarms.mahsunn-z.workers.dev";
export async function sendReminder(env, uid, lang) {
  const t = REMIND[String(lang || "tr").slice(0, 2)] || REMIND.en;
  const base = env.PUBLIC_URL || SITE;
  const markup = { inline_keyboard: [[{ text: t[1], web_app: { url: base } }]] };
  let r = await tgApi(env, "sendPhoto", { chat_id: uid, photo: base + "/welcome.jpg", caption: t[0], reply_markup: markup });
  if (r && !r.ok && r.error_code !== 403 && r.error_code !== 429) r = await tgApi(env, "sendMessage", { chat_id: uid, text: t[0], reply_markup: markup });
  return r || { ok: false };
}
export async function remindUsers(env, limit = 150) {
  await init(env);
  const now = Date.now(), cut = now - 86400000;
  const rows = (await env.DB.prepare("SELECT uid, lang FROM users WHERE seen IS NOT NULL AND seen < ? AND (reminded IS NULL OR reminded < ?) AND COALESCE(blocked,0) = 0 AND COALESCE(rcount,0) < 5 ORDER BY seen DESC LIMIT ?").bind(cut, cut, limit).all()).results || [];
  let sent = 0, blocked = 0, failed = 0;
  for (const u of rows) {
    await env.DB.prepare("UPDATE users SET reminded = ?, rcount = COALESCE(rcount,0) + 1 WHERE uid = ?").bind(Date.now(), u.uid).run();
    let r;
    try { r = await sendReminder(env, u.uid, u.lang); } catch { r = { ok: false }; }
    if (r.ok) sent++;
    else if (r.error_code === 403 || r.error_code === 400) { blocked++; await env.DB.prepare("UPDATE users SET blocked = 1 WHERE uid = ?").bind(u.uid).run(); }
    else if (r.error_code === 429) { failed++; await env.DB.prepare("UPDATE users SET reminded = NULL, rcount = MAX(0, COALESCE(rcount,1) - 1) WHERE uid = ?").bind(u.uid).run(); break; }
    else failed++;
    await new Promise((res) => setTimeout(res, 50));
  }
  return { due: rows.length, sent, blocked, failed };
}
// --- Kampanya mesajı (tek seferlik toplu duyuru, fotoğraflı): altın yumurta ---
export const CAMP_ID = 1;
const CAMP = {
  tr: ["🥚✨ ALTIN YUMURTA ETKİNLİĞİ!\n\n3 arkadaşını çiftliğe çağır: sen ve arkadaşların 24 saat boyunca altın yumurta kazanın, ördek yumurtaların 2 KAT değerli olsun 🦆\n\nDavet linkini Arkadaşlar ekranından paylaş!", "🌾 Çiftliğe git"],
  en: ["🥚✨ GOLDEN EGG EVENT!\n\nInvite 3 friends to your farm: you and your friends get golden eggs for 24 hours, and your duck eggs are worth DOUBLE 🦆\n\nShare your invite link from the Friends screen!", "🌾 Go to the farm"],
  ru: ["🥚✨ СОБЫТИЕ «ЗОЛОТОЕ ЯЙЦО»!\n\nПозови 3 друзей на ферму: ты и твои друзья получите золотые яйца на 24 часа, а яйца твоих уток будут стоить ВДВОЕ больше 🦆\n\nПоделись ссылкой-приглашением на экране «Друзья»!", "🌾 На ферму"],
  hi: ["🥚✨ गोल्डन अंडा इवेंट!\n\n3 दोस्तों को अपने खेत पर बुलाएँ: आपको और आपके दोस्तों को 24 घंटे सुनहरे अंडे मिलेंगे और आपकी बत्तख के अंडे की कीमत दोगुनी होगी 🦆\n\nदोस्तों वाली स्क्रीन से अपना इनवाइट लिंक शेयर करें!", "🌾 खेत पर जाएँ"],
};
export async function grantRetroBoost(env) {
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
  return { inviters: inviters.length, given };
}

// Zamanlı tek seferlik iş: 17 Aralık 2026 23:00 (İstanbul = 20:00 UTC): eski 3+ davetlilere altın yumurta, sonra herkese kampanya mesajı.
// Her 5 dakikada bir çağrılır, işi aşama aşama bitirir; 3 saatten fazla gecikirse atlar.
// Kampanya turları: tur 1 = 17 Aralık (yapıldı). Tur 2 = 18 Aralık 23:00 (İstanbul). Sonra her cumartesi 23:00, 26 Aralık'tan başlayarak.
const DAY = 86400000;
const CAMP_FIRST = Date.UTC(2026, 11, 18, 20, 0, 0);
const CAMP_WEEKLY = Date.UTC(2026, 11, 26, 20, 0, 0);
export function campTime(id) { return id === 2 ? CAMP_FIRST : CAMP_WEEKLY + (id - 3) * 7 * DAY; }
export function campRound(now) {
  if (now < CAMP_FIRST) return 1;
  if (now < CAMP_WEEKLY) return 2;
  return 3 + Math.floor((now - CAMP_WEEKLY) / (7 * DAY));
}
export async function runScheduledJobs(env) {
  const now = Date.now();
  const rid = campRound(now);
  if (rid < 2) return;
  await init(env);
  await env.DB.prepare("CREATE TABLE IF NOT EXISTS jobs (name TEXT PRIMARY KEY, state INTEGER NOT NULL DEFAULT 0)").run();
  await env.DB.prepare("INSERT OR IGNORE INTO jobs (name, state) VALUES ('camp', 1)").run();
  const j = await env.DB.prepare("SELECT state FROM jobs WHERE name = 'camp'").first();
  const done = j ? Number(j.state) : rid;
  if (done >= rid) return;
  // 3 saatten fazla gecikmişse o turu atla
  if (now > campTime(rid) + 3 * 3600 * 1000) { await env.DB.prepare("UPDATE jobs SET state = ? WHERE name = 'camp'").bind(rid).run(); return; }
  const r = await campaignBatch(env, 40, rid);
  if (r.left === 0) await env.DB.prepare("UPDATE jobs SET state = ? WHERE name = 'camp'").bind(rid).run();
}
export async function campaignBatch(env, limit = 40, id = Math.max(1, campRound(Date.now()))) {
  await init(env);
  const now = Date.now();
  const where = "FROM users WHERE COALESCE(camp,0) < ? AND COALESCE(blocked,0) = 0 AND uid NOT IN (SELECT uid FROM boosts WHERE until > ?)";
  const rows = (await env.DB.prepare("SELECT uid, lang " + where + " LIMIT ?").bind(id, now, limit).all()).results || [];
  let sent = 0, blocked = 0, failed = 0;
  const base = env.PUBLIC_URL || SITE;
  for (const u of rows) {
    await env.DB.prepare("UPDATE users SET camp = ? WHERE uid = ?").bind(id, u.uid).run();
    const t = CAMP[String(u.lang || "tr").slice(0, 2)] || CAMP.en;
    const markup = { inline_keyboard: [[{ text: t[1], web_app: { url: base } }]] };
    let r;
    try {
      // Kampanya fotoğrafı (golden.jpg); olmazsa düz mesaj.
      r = await tgApi(env, "sendPhoto", { chat_id: Number(u.uid), photo: base + "/golden.jpg", caption: t[0], reply_markup: markup });
      if (r && !r.ok && r.error_code !== 403 && r.error_code !== 429) r = await tgApi(env, "sendMessage", { chat_id: Number(u.uid), text: t[0], reply_markup: markup });
    } catch { r = { ok: false }; }
    if (r && r.ok) sent++;
    else if (r && (r.error_code === 403 || r.error_code === 400)) { blocked++; await env.DB.prepare("UPDATE users SET blocked = 1 WHERE uid = ?").bind(u.uid).run(); }
    else if (r && r.error_code === 429) { failed++; await env.DB.prepare("UPDATE users SET camp = 0 WHERE uid = ?").bind(u.uid).run(); break; }
    else failed++;
    await new Promise((res) => setTimeout(res, 60));
  }
  const left = await env.DB.prepare("SELECT COUNT(*) n " + where).bind(id, Date.now()).first();
  return { sent, blocked, failed, left: left ? left.n : 0 };
}
export async function remindStats(env) {
  await init(env);
  const now = Date.now();
  const a = await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE reminded > ?").bind(now - 86400000).first();
  const b = await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE COALESCE(blocked,0) = 1").first();
  const c = await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE seen < ? AND (reminded IS NULL OR reminded < ?) AND COALESCE(blocked,0) = 0 AND COALESCE(rcount,0) < 5").bind(now - 86400000, now - 86400000).first();
  return { sent24: a ? a.n : 0, blocked: b ? b.n : 0, due: c ? c.n : 0 };
}

// --- Başlangıç paketi: ilk 24 saat, tek seferlik, indirimli (50 ⭐: çiftçi + ördek + nakit) ---
export const STARTER_PRICE = 50;
export const STARTER_HOURS = 24;
export async function starterOffer(env, uid) {
  await init(env);
  const row = await env.DB.prepare("SELECT first FROM users WHERE uid = ?").bind(String(uid)).first();
  if (!row) return null;
  const left = row.first + STARTER_HOURS * 3600000 - Date.now();
  if (left <= 0) return null;
  const have = await listUnlocks(env, uid);
  if (have.X) return null;
  return { price: STARTER_PRICE, left };
}
export async function grantStarter(env, uid, charge) {
  await recordUnlock(env, uid, "X", charge);
}

// --- Davet: davet edilene hediye + arkadaş oynadıkça davet edene pay ---
export const REF_PCT = 0.05;
export async function inviterOf(env, uid) {
  await init(env);
  const r = await env.DB.prepare("SELECT inviter FROM referrals WHERE invitee = ?").bind(String(uid)).first();
  return r ? r.inviter : null;
}
export async function refEarned(env, uid) {
  await init(env);
  const r = await env.DB.prepare("SELECT COALESCE(SUM(earned),0) n FROM referrals WHERE inviter = ?").bind(String(uid)).first();
  return r ? r.n : 0;
}
// Davet edilenin kazandığı (sunucunun kabul ettiği) altından %5'i davet edenin sunucu bakiyesine eklenir.
async function creditInviter(env, invitee, acc) {
  const ref = await env.DB.prepare("SELECT inviter, pend FROM referrals WHERE invitee = ?").bind(invitee).first();
  if (!ref) return;
  const g = await env.DB.prepare("SELECT 1 AS x FROM gold WHERE uid = ?").bind(ref.inviter).first();
  const total = (ref.pend || 0) + acc * REF_PCT;
  if (!g) { await env.DB.prepare("UPDATE referrals SET pend = ? WHERE invitee = ?").bind(total, invitee).run(); return; }
  const whole = Math.floor(total);
  await env.DB.prepare("UPDATE referrals SET pend = ?, earned = COALESCE(earned,0) + ? WHERE invitee = ?").bind(total - whole, whole, invitee).run();
  if (whole > 0) await env.DB.prepare("UPDATE gold SET bal = bal + ? WHERE uid = ?").bind(whole, ref.inviter).run();
}
