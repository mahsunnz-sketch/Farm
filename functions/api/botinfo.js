import { json, safeEqual, tgApi } from "../../src/lib/tg.js";

// Yönetici: botun "hakkında" ve "açıklama" yazılarını dillere göre günceller (tr, en, ru, hi; varsayılan: İngilizce).
const ABOUT = {
  "": "Build your farm on Telegram: harvest, grow your animals, play with friends 🌾",
  en: "Build your farm on Telegram: harvest, grow your animals, play with friends 🌾",
  tr: "Telegram'da çiftlik kur: hasat et, hayvanlarını büyüt, arkadaşlarınla oyna 🌾",
  ru: "Строй ферму в Telegram: собирай урожай, разводи животных, играй с друзьями 🌾",
  hi: "Telegram पर अपना खेत बनाएँ: फसल काटें, जानवर बढ़ाएँ, दोस्तों के साथ खेलें 🌾",
};
const DESC = {
  "": "Welcome to Farm Valley! 🌾 Plant your field, harvest wheat, sell it at the market and grow your farm. Chickens, ducks, sheep, cows, bees and more are waiting for you. Invite a friend and you both get a free duck 🦆 Tap Start to play.",
  en: "Welcome to Farm Valley! 🌾 Plant your field, harvest wheat, sell it at the market and grow your farm. Chickens, ducks, sheep, cows, bees and more are waiting for you. Invite a friend and you both get a free duck 🦆 Tap Start to play.",
  tr: "Çiftlik Vadisi'ne hoş geldin! 🌾 Tarlanı ek, buğdayı hasat et, markette sat ve çiftliğini büyüt. Tavuk, ördek, koyun, inek, arı ve daha fazlası seni bekliyor. Arkadaşını davet et, ikinize de hediye ördek 🦆 Oynamak için Başlat'a dokun.",
  ru: "Добро пожаловать в Ферму-долину! 🌾 Засаживай поле, собирай пшеницу, продавай на рынке и развивай ферму. Тебя ждут куры, утки, овцы, коровы, пчёлы и многое другое. Пригласи друга — вы оба получите бесплатную утку 🦆 Нажми «Старт», чтобы играть.",
  hi: "फ़ार्म वैली में आपका स्वागत है! 🌾 अपना खेत बोएँ, गेहूँ काटें, बाज़ार में बेचें और खेत को बढ़ाएँ। मुर्गियाँ, बत्तख, भेड़, गाय, मधुमक्खियाँ और बहुत कुछ आपका इंतज़ार कर रहा है। दोस्त को बुलाएँ, आप दोनों को मुफ़्त बत्तख मिलेगी 🦆 खेलने के लिए Start दबाएँ।",
};

// Bot adı: Türkçe ve İngilizce (varsayılan) aynen kalır; diğer dillerde yerel ad.
const NAME = { ru: "Гусиная ферма", hi: "गूज़ फ़ार्म", ar: "مزرعة الإوز", es: "Granja de Gansos", de: "Gänsefarm", fr: "Ferme des Oies", pt: "Fazenda dos Gansos", id: "Peternakan Angsa", az: "Qaz Fermasi" };

export async function onRequest({ request, env }) {
  if (!env.SECRET || !env.BOT_TOKEN) return json({ error: "not_configured" }, 500);
  const url = new URL(request.url);
  if (!safeEqual(request.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.SECRET)) return json({ error: "forbidden" }, 403);
  const out = [];
  for (const lc of Object.keys(ABOUT)) {
    const a = await tgApi(env, "setMyShortDescription", lc ? { short_description: ABOUT[lc], language_code: lc } : { short_description: ABOUT[lc] });
    const d = await tgApi(env, "setMyDescription", lc ? { description: DESC[lc], language_code: lc } : { description: DESC[lc] });
    out.push({ lang: lc || "varsayılan", about: !!(a && a.ok), description: !!(d && d.ok), err: (a && !a.ok && a.description) || (d && !d.ok && d.description) || null });
  }
  const names = [];
  for (const lc of Object.keys(NAME)) {
    const n = await tgApi(env, "setMyName", { name: NAME[lc], language_code: lc });
    names.push({ lang: lc, ok: !!(n && n.ok), err: n && !n.ok ? n.description : null });
  }
  return json({ ok: out.every((x) => x.about && x.description) && names.every((x) => x.ok), results: out, names });
}
