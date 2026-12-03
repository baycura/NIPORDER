// Rezervasyon onayi -> musteriye e-posta.
//
// Sahip (10.11): "Rezervasyon onaylandiktan sonra da karsiya bildirim gitmeli."
//
// Akis: Order veritabani her 10 dakikada (ve panelde "Onayla"dan hemen sonra)
// RESERVE'den onaylanan rezervasyonlari ceker, nip_reserve_onay_bildirim
// tablosuna yazar ve gonderilecekleri bu fonksiyona yollar
// (nip_reserve_onay_gonder -> pg_net, x-nip-cron = bot_config.webhook_secret).
// Fonksiyon her kayit icin e-postayi gonderir ve sonucu ayni tabloya yazar:
//   gonderildi | eposta_yok | hata (anahtar-yok: deneme sayilmaz)
// Panel (Rezervasyon sayfasi) durumu karttan gosterir; e-postasi olmayan
// misafir icin "WhatsApp'tan haber ver" dugmesi vardir.
//
// Kaynak: talep musteri menusunden (uygulama) acildiysa e-postadaki dugme
// siteye degil menudeki "Rezervasyonlarim"a gider (kaynak = "uygulama").
//
// E-posta saglayicisi: mail.ts (BREVO_API_KEY). Dil: kayittaki dil (tr/en/ru;
// rezervasyonun kendi dili, yoksa uyenin dili).
//
// QR bilet (sahip, 03.12.2026: "QR bilet e-postayla otomatik gitsin,
// bonjour@notinparis.me adresinden"):
//   * E-postada QR gorseli vardir (<img>) ve ayni PNG "<KOD>.png" adiyla eke
//     konur: posta programi gorselleri kapatsa da bilet elde kalir.
//   * QR yalniz rezervasyon kodunu tasir (qr_id, ornek NIP-P854XJVK). Kapida
//     okutulan metin = panelde "Kapida: rezervasyon kodu" kutusuna yazilan metin.
//   * Gorselin adresi bu fonksiyondur: GET ?qr=KOD -> image/png. Bu yol
//     veritabanina BAKMAZ ve yetki istemez (posta programlarinin gorsel
//     vekilleri yetki basligi yollamaz; fonksiyon verify_jwt=false calisir).
//     Yalniz kod bicimine uyan metin cizilir (qr.ts: A-Z, 0-9, tire; 4-40).
//     Kodun var olup olmadigini soylemez: herkes her metnin QR'ini zaten
//     cizebilir; gecerlilik kapida, veritabaninda denetlenir.
//   * QR uretilemezse e-posta yine gider (gorselsiz, ek olmadan, kodla).
//   * Gonderen: bonjour@notinparis.me tercih edilir (REZ_MAIL_FROM ile
//     degisir); Brevo hesabinda dogrulanmamissa mail.ts eski siraya doner.
import { createClient } from "npm:@supabase/supabase-js@2";
import { eposta, MailHata, mailGonder } from "./mail.ts";
import { kodGecerli, qrPng } from "./qr.ts";

const SITE = "https://reservation.notinparis.me";
const UYGULAMA = (Deno.env.get("APP_URL") || "https://order.notinparis.me").replace(/\/+$/, "");
// QR gorselinin acik adresi: <SUPABASE_URL>/functions/v1/rez-bildirim?qr=KOD
const FONKSIYON = (Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
const YANIT = "bonjour@notinparis.me";
const GONDEREN = (Deno.env.get("REZ_MAIL_FROM") || "").trim() || "bonjour@notinparis.me";
const QR_KENAR = 220;   // e-postadaki gorselin kenari (px)
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
const esc = (s: unknown) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

// Kod bicime uymuyorsa ya da adres bilinmiyorsa bos doner (gorsel konmaz).
export const qrAdres = (kod: unknown): string =>
  FONKSIYON && kodGecerli(kod) ? `${FONKSIYON}/functions/v1/rez-bildirim?qr=${encodeURIComponent(kod)}` : "";

interface Kayit {
  rez_id: string; ad?: string | null; eposta?: string | null; dil?: string | null;
  etkinlik?: string | null; tarih?: string | null; saat?: string | null;
  kisi?: number | null; qr_id?: string | null; deneme?: number | null;
  kaynak?: string | null;   // "uygulama": musteri menusunden acilan talep
}

const YEREL: Record<string, string> = { tr: "tr-TR", en: "en-GB", ru: "ru-RU" };
function tarihYaz(tarih: string | null | undefined, dil: string): string {
  if (!tarih) return "";
  const d = new Date(tarih + "T12:00:00Z");
  if (isNaN(d.getTime())) return String(tarih);
  return new Intl.DateTimeFormat(YEREL[dil] || "tr-TR", { day: "numeric", month: "long", weekday: "long", timeZone: "UTC" }).format(d);
}

// selam + selamAra + ad + selamSon: "Merhaba Deniz," / "Здравствуйте, Денис!"
// (Rusca hitapta virgul gerekir).
// kapiQr: e-postada QR varken; kapiKod: QR konamadiysa (yalniz kod).
// yol: siteden gelen talep. Misafir de (hesapsiz) e-posta alir; bu yuzden
// "giris yap" cumlesi hesabi olana soylenir.
const METIN: Record<string, Record<string, string>> = {
  tr: {
    konu: "Rezervasyonun onaylandı", selam: "Merhaba", selamAra: " ", selamSon: ",", onay: "Rezervasyonun onaylandı.",
    etkinlik: "Etkinlik", tarih: "Tarih", kisi: "Kişi", kod: "Kod", kisiBirim: "kişi",
    qrAlt: "QR kod",
    kapiQr: "Kapıda bu QR kodunu göster. Görünmüyorsa ekteki görseli aç ya da kodu söyle. Bilet tek kullanımlıktır.",
    kapiKod: "Kapıda bu kodu göster. Kod tek kullanımlıktır.",
    dugme: "Biletini aç", yol: "Hesabın varsa biletin sitede de var: giriş yap, Biletlerim bölümünü aç.",
    dugmeUyg: "Rezervasyonunu aç", yolUyg: "Rezervasyonun menüde: Etkinlik sekmesi, Rezervasyonlarım.",
    iptal: "Gelemeyeceksen lütfen bize haber ver.",
  },
  en: {
    konu: "Your reservation is confirmed", selam: "Hello", selamAra: " ", selamSon: ",", onay: "Your reservation is confirmed.",
    etkinlik: "Event", tarih: "Date", kisi: "Guests", kod: "Code", kisiBirim: "",
    qrAlt: "QR code",
    kapiQr: "Show this QR code at the door. If it does not load, open the attached image or tell us the code. The ticket is single-use.",
    kapiKod: "Show this code at the door. The code is single-use.",
    dugme: "Open your ticket", yol: "If you have an account, the ticket is also on the site: sign in and open My Tickets.",
    dugmeUyg: "Open your reservation", yolUyg: "Your reservation is in the menu: Events tab, My reservations.",
    iptal: "If you cannot come, please let us know.",
  },
  ru: {
    konu: "Ваша бронь подтверждена", selam: "Здравствуйте", selamAra: ", ", selamSon: "!", onay: "Ваша бронь подтверждена.",
    etkinlik: "Событие", tarih: "Дата", kisi: "Гостей", kod: "Код", kisiBirim: "",
    qrAlt: "QR-код",
    kapiQr: "Покажите этот QR-код на входе. Если он не отображается, откройте изображение во вложении или назовите код. Билет одноразовый.",
    kapiKod: "Покажите этот код на входе. Код одноразовый.",
    dugme: "Открыть билет", yol: "Если у вас есть аккаунт, билет доступен и на сайте: войдите и откройте раздел «Мои билеты».",
    dugmeUyg: "Открыть бронь", yolUyg: "Бронь в меню: вкладка «События», «Мои брони».",
    iptal: "Если не сможете прийти, пожалуйста, сообщите нам.",
  },
};

// secenek.qr = false: QR uretilemedi; gorsel konmaz, metin yalniz koddan soz eder.
export function rezPosta(k: Kayit, secenek: { qr?: boolean } = {}): { konu: string; html: string } {
  const dil = METIN[String(k.dil || "tr")] ? String(k.dil || "tr") : "tr";
  const m = METIN[dil];
  const tarih = [tarihYaz(k.tarih, dil), k.saat].filter(Boolean).join(" · ");
  const kisi = Math.max(1, Number(k.kisi) || 1);
  const uyg = k.kaynak === "uygulama";
  const kod = String(k.qr_id || "");
  const adres = uyg ? `${UYGULAMA}/menu?rez=${encodeURIComponent(kod)}` : SITE;
  const gorsel = secenek.qr === false ? "" : qrAdres(kod);
  const ilkAd = String(k.ad || "").trim().split(/\s+/)[0] || "";
  const satir = (ad: string, deger: string) => deger
    ? `<tr><td style="padding:7px 14px 7px 0;color:#777;font-size:13px;white-space:nowrap;vertical-align:top">${esc(ad)}</td><td style="padding:7px 0;font-size:15px;font-weight:700;color:#111;word-break:break-word;overflow-wrap:anywhere">${esc(deger)}</td></tr>`
    : "";
  const konu = `${m.konu} — ${k.etkinlik || "Not in Paris"}${tarih ? " · " + tarihYaz(k.tarih, dil) : ""}`
    .replace(/\s+/g, " ").trim();
  // QR kutusu: gorsel + kod + "kapida goster". Gorsel kapaliysa posta programi
  // alt metnini (kod) gosterir; ayni PNG ektedir. Gorselin kendi beyaz kenari
  // (4 modul) vardir; kutunun ust boslugu bu yuzden kucuktur.
  const qrKutu = gorsel
    ? `<div style="margin:0 0 18px;padding:6px 12px 14px;border:1px solid #e3e3e0;border-radius:10px;text-align:center">
      <img src="${esc(gorsel)}" width="${QR_KENAR}" height="${QR_KENAR}" alt="${esc(m.qrAlt)}: ${esc(kod)}" style="display:inline-block;width:${QR_KENAR}px;height:${QR_KENAR}px;max-width:100%;border:0;outline:none;text-decoration:none;font-size:15px;font-weight:700;color:#111">
      <p style="margin:0;font-family:'Courier New',Courier,monospace;font-size:17px;font-weight:700;letter-spacing:2px;color:#111;word-break:break-all">${esc(kod)}</p>
      <p style="margin:10px 0 0;font-size:13px;color:#444;line-height:1.5">${esc(m.kapiQr)}</p>
    </div>`
    : "";
  // Dugmenin altindaki satirlar. QR varken "kapida goster" cumlesi kutudadir.
  const notlar = [gorsel ? "" : m.kapiKod, uyg ? m.yolUyg : m.yol, m.iptal].filter(Boolean)
    .map((t, i, hepsi) => `<p style="margin:${i === 0 ? "18px" : "0"} 0 ${i === hepsi.length - 1 ? "0" : "4px"};font-size:13px;color:#444;line-height:1.5">${esc(t)}</p>`)
    .join("\n    ");
  const html = `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f2;font-family:Arial,Helvetica,sans-serif;color:#111">
<div style="max-width:520px;margin:0 auto;padding:24px 16px">
  <div style="background:#000;color:#fff;padding:18px 20px;border-radius:10px 10px 0 0;font-size:18px;font-weight:700;letter-spacing:2px">NOT IN PARIS</div>
  <div style="background:#fff;padding:22px 20px;border-radius:0 0 10px 10px;border:1px solid #e3e3e0;border-top:none">
    <p style="margin:0 0 6px;font-size:15px">${esc(m.selam)}${ilkAd ? esc(m.selamAra + ilkAd) : ""}${esc(m.selamSon)}</p>
    <p style="margin:0 0 16px;font-size:20px;font-weight:700;color:#1a7f37">✓ ${esc(m.onay)}</p>
    <table style="border-collapse:collapse;margin:0 0 18px">
      ${satir(m.etkinlik, String(k.etkinlik || ""))}
      ${satir(m.tarih, tarih)}
      ${satir(m.kisi, `${kisi}${m.kisiBirim ? " " + m.kisiBirim : ""}`)}
      ${satir(m.kod, kod)}
    </table>
    ${qrKutu}
    <a href="${esc(adres)}" style="display:inline-block;background:#000;color:#fff;text-decoration:none;padding:13px 22px;border-radius:8px;font-weight:700;font-size:14px">${esc(uyg ? m.dugmeUyg : m.dugme)}</a>
    ${notlar}
  </div>
  <p style="margin:12px 4px 0;font-size:11px;color:#999">Not in Paris · Fethiye · ${uyg ? UYGULAMA.replace(/^https?:\/\//, "") : "reservation.notinparis.me"}</p>
</div></body></html>`;
  return { konu, html };
}

// GET ?qr=KOD -> QR gorseli. Veritabani yok, yetki yok; yalniz bicime uyan kod.
// Ayni kod hep ayni gorseli verir: bir yil onbellekte kalabilir.
async function qrYaniti(kod: string | null): Promise<Response> {
  if (!kodGecerli(kod)) return json({ error: "Geçersiz kod" }, 400);
  let png: Uint8Array;
  try { png = await qrPng(kod); } catch (_e) { return json({ error: "QR üretilemedi" }, 500); }
  return new Response(png as BodyInit, {
    status: 200,
    headers: {
      "Content-Type": "image/png",
      "Content-Length": String(png.length),
      "Content-Disposition": `inline; filename="${kod}.png"`,
      "Cache-Control": "public, max-age=31536000, immutable",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "GET") {
    let parametre: URLSearchParams | null = null;
    try { parametre = new URL(req.url).searchParams; } catch (_e) { parametre = null; }
    if (parametre?.has("qr")) return await qrYaniti(parametre.get("qr"));
  }
  if (req.method !== "POST") return json({ error: "POST bekleniyor" }, 405);
  const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Yetki: yalniz veritabani (cron / RPC) cagirir
  const cronHeader = req.headers.get("x-nip-cron") || "";
  const { data: cfg } = await supa.from("bot_config").select("value").eq("key", "webhook_secret").maybeSingle();
  if (!cronHeader || !cfg?.value || cronHeader !== cfg.value) return json({ error: "Yetkisiz" }, 401);

  let body: Record<string, unknown> = {};
  try { body = await req.json(); } catch { body = {}; }
  const kayitlar = (Array.isArray(body.kayitlar) ? body.kayitlar : []) as Kayit[];
  const sonuc = { gonderildi: 0, eposta_yok: 0, hata: 0 };

  // Kayit yazilamazsa bir kez daha dener (yazilamayan basarili gonderim
  // sonraki turda yeniden postalanirdi).
  const yaz = async (id: string, alan: Record<string, unknown>) => {
    for (let i = 0; i < 2; i++) {
      try {
        const { error } = await supa.from("nip_reserve_onay_bildirim")
          .update({ ...alan, son: new Date().toISOString() }).eq("rez_id", id);
        if (!error) return;
      } catch (_e) { /* bir kez daha dene */ }
    }
  };
  // Deneme veritabaninda, gonderim aninda sayilir (nip_reserve_onay_gonder).
  // Kurulum eksikse (anahtar ya da gonderici yok) o deneme geri verilir:
  // anahtar girilince posta kendiliginden gider.
  const geriVer = (k: Kayit) => Math.max(0, (Number(k.deneme) || 1) - 1);

  let kurulumEksik = "";
  for (const k of kayitlar.slice(0, 50)) {
    if (!k?.rez_id) continue;
    const adres = String(k.eposta || "").trim().toLowerCase();
    if (!eposta(adres)) { await yaz(k.rez_id, { durum: "eposta_yok", hata: null }); sonuc.eposta_yok++; continue; }
    if (kurulumEksik) { await yaz(k.rez_id, { durum: "hata", hata: kurulumEksik, deneme: geriVer(k) }); sonuc.hata++; continue; }
    try {
      // QR uretilemezse (ya da kod bicime uymuyorsa) e-posta gorselsiz gider.
      const kod = String(k.qr_id || "");
      let png: Uint8Array | null = null;
      if (kodGecerli(kod)) { try { png = await qrPng(kod); } catch (_e) { png = null; } }
      const { konu, html } = rezPosta(k, { qr: !!png });
      await mailGonder([adres], konu, html, png ? [{ ad: `${kod}.png`, icerik: png }] : [], { gonderen: GONDEREN, yanit: YANIT });
      await yaz(k.rez_id, { durum: "gonderildi", hata: null });
      sonuc.gonderildi++;
    } catch (e) {
      const kod = e instanceof MailHata ? e.kod : "hata";
      if (kod === "anahtar-yok" || kod === "gonderici-yok") {
        kurulumEksik = kod;
        await yaz(k.rez_id, { durum: "hata", hata: kod, deneme: geriVer(k) });
      } else {
        await yaz(k.rez_id, { durum: "hata", hata: String((e as Error).message || e).slice(0, 300) });
      }
      sonuc.hata++;
    }
  }
  return json({ ok: true, ...sonuc });
});
