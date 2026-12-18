import { isStarOnly, SO_PRICE, recordStarOnly, grantAll, ALL_PRICE, isExtra, EX_PRICE, tx, aniName, json, verifyInitData, tgApi, listPaid, listUnlocks, price, unlockAmount, EARLY, MAX_EXTRA, UNLOCK_ITEMS, DEPOSITS, getStars, spendStars, refundStars, recordPaid, recordUnlock, starterOffer, grantStarter, STARTER_PRICE } from "../../src/lib/tg.js";

export async function onRequest({ request, env }) {
  if (request.method !== "POST") return json({ error: "method" }, 405);
  if (!env.BOT_TOKEN || !env.DB) return json({ error: "not_configured" }, 500);
  let body;
  try { body = await request.json(); } catch { return json({ error: "bad_request" }, 400); }
  const user = await verifyInitData(body && body.initData, env.BOT_TOKEN);
  if (!user) return json({ error: "unauthorized" }, 401);

  const lc = user.language_code || "tr";
  const item = body.item || "farmer";
  let title, description, payload, amount = price(env), wallet = false;
  const dep = /^D(\d+)$/.exec(item);
  if (dep) {
    amount = parseInt(dep[1], 10);
    if (!DEPOSITS.includes(amount)) return json({ error: "bad_item" }, 400);
    [title, description] = tx(lc, "dep", amount);
    payload = `dep:${amount}:${user.id}`;
  } else if (item === "S0") {
    wallet = true;
    if (!(await starterOffer(env, user.id))) return json({ error: "not_available" }, 409);
    amount = STARTER_PRICE;
    [title, description] = tx(lc, "starter");
    payload = `starter:${user.id}`;
  } else if (item === "farmer") {
    wallet = true;
    const paid = await listPaid(env, user.id);
    if (paid.length >= MAX_EXTRA) return json({ error: "full", count: paid.length }, 409);
    [title, description] = tx(lc, "farmer");
    payload = `farmer:${user.id}`;
  } else if (item === "ALL") {
    wallet = true;
    const have = await listUnlocks(env, user.id);
    if (have.ALL) return json({ error: "owned" }, 409);
    [title, description] = tx(lc, "all");
    payload = `unlock:ALL:${user.id}`;
    amount = ALL_PRICE;
  } else if (isStarOnly(item)) {
    wallet = true;
    const have = await listUnlocks(env, user.id);
    if (have[item]) return json({ error: "owned" }, 409);
    [title, description] = tx(lc, "extra", aniName(lc, item[1]));
    payload = `unlock:${item}:${user.id}`;
    amount = SO_PRICE;
  } else if (isExtra(item)) {
    wallet = true;
    const have = await listUnlocks(env, user.id);
    if (have[item]) return json({ error: "owned" }, 409);
    [title, description] = tx(lc, "extra", aniName(lc, item[1]));
    payload = `unlock:${item}:${user.id}`;
    amount = EX_PRICE[item[1]];
  } else if (Object.prototype.hasOwnProperty.call(UNLOCK_ITEMS, item)) {
    wallet = true;
    const have = await listUnlocks(env, user.id);
    if (have[item]) return json({ error: "owned" }, 409);
    [title, description] = tx(lc, "unlock", aniName(lc, item), !!EARLY[item]);
    payload = `unlock:${item}:${user.id}`;
    amount = await unlockAmount(env, user.id, item);
  } else {
    return json({ error: "bad_item" }, 400);
  }

  // Bakiye yetiyorsa Telegram ödemesine gerek yok: cüzdandan düş ve hemen ver.
  if (wallet && (await getStars(env, user.id)) >= amount) {
    const charge = `w:${user.id}:${Date.now()}:${Math.random().toString(36).slice(2, 8)}`;
    if (await spendStars(env, user.id, amount, charge)) {
      try {
        if (item === "S0") await grantStarter(env, user.id, charge);
        else if (item === "farmer") await recordPaid(env, user.id, charge);
        else if (item === "ALL") await grantAll(env, user.id, charge);
        else if (isStarOnly(item)) await recordStarOnly(env, user.id, item, charge);
        else {
          await recordUnlock(env, user.id, item, charge);
          if (EARLY[item]) await recordUnlock(env, user.id, EARLY[item], charge);
        }
      } catch (e) {
        await refundStars(env, user.id, amount);
        return json({ error: "store" }, 500);
      }
      return json({ paid: true, stars: await getStars(env, user.id) });
    }
  }

  const r = await tgApi(env, "createInvoiceLink", {
    title,
    description,
    payload,
    provider_token: "",
    currency: "XTR",
    prices: [{ label: title, amount }],
  });
  if (!r || !r.ok) return json({ error: "telegram", detail: r && r.description }, 502);
  return json({ link: r.result });
}
