// E-posta gonderici (Brevo ya da Resend). konsinye-mail ve rez-bildirim ayni
// dosyayi kullanir; degisiklik iki klasorde de yapilir.
//
// Gizli degiskenler (Supabase > Edge Functions > Secrets):
//   BREVO_API_KEY  -> api.brevo.com  (ucretsiz; gonderici e-postasi dogrulanir)
//   RESEND_API_KEY -> api.resend.com (alan adi dogrulamasi ister)
//   MAIL_FROM      -> istege bagli: "Not in Paris <adres>". Yoksa Brevo
//                     hesabindaki dogrulanmis ilk gonderici kullanilir.
// Anahtar yoksa ya da saglayici anahtari reddederse MailHata("anahtar-yok")
// firlatilir; hicbir sey gonderilmez.
//
// Tercih edilen gonderici (secenek.gonderen, 03.12.2026): cagiran bir adres
// isteyebilir (rez-bildirim: bonjour@notinparis.me). Brevo'da bu adres YALNIZ
// hesapta dogrulanmis (active) gondericiyse kullanilir; degilse ya da liste
// okunamazsa bugunku sira gecerlidir: MAIL_FROM, o da yoksa dogrulanmis ilk
// gonderici. Secenegi vermeyen cagiran (konsinye-mail) icin hicbir sey degismez.

export type Ek = { ad: string; icerik: Uint8Array };
export type Gonderici = { ad: string; adres: string };

export class MailHata extends Error {
  kod: string;
  constructor(kod: string, mesaj: string) { super(mesaj); this.kod = kod; }
}

export const eposta = (s: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

export const b64 = (u8: Uint8Array) => {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
};

// "Ad <adres>" ya da yalniz "adres" -> gonderici; gecersizse null.
function gondericiCoz(ham: string | null | undefined): Gonderici | null {
  const raw = String(ham || "").trim();
  if (!raw) return null;
  const m = raw.match(/^(.*?)\s*<([^>]+)>$/);
  const adres = (m ? m[2] : raw).trim();
  if (!eposta(adres)) return null;
  return { ad: (m ? m[1].replace(/^"|"$/g, "").trim() : "") || "Not in Paris", adres };
}
const gondericiOku = (): Gonderici | null => gondericiCoz(Deno.env.get("MAIL_FROM"));

// Saglayici anahtari reddederse (401) bu da kurulum eksigidir: yeni anahtar
// girilene kadar deneme sayilmaz.
const GECERSIZ = "E-posta anahtarı geçersiz (sağlayıcı reddetti). Supabase > Edge Functions > Secrets bölümündeki BREVO_API_KEY yeniden girilmeli.";
// Brevo 401'i anahtar dogruyken de verir: istek hesabin tanimadigi bir IP'den
// geldiyse (Brevo "Authorized IPs"; Edge Functions'in sabit IP'si yok). Ileti
// iki nedeni de soyler; 160 karakteri gecmez (Telegram'a kesilerek gider).
const GECERSIZ_BREVO = "Brevo reddetti (401): anahtar geçersiz ya da IP engeli. BREVO_API_KEY'i denetle; Brevo > Settings > Security > Authorized IPs > Deactivate blocking.";

// Brevo: hesabin dogrulanmis (active) gonderici adresleri, hesaptaki sirayla.
// MAIL_FROM yoksa ilki kullanilir; tercih edilen adres bu listede aranir.
// Bulunan liste bu calisma ornegi boyunca saklanir (her postada yeniden sorulmaz);
// bos liste saklanmaz (adres dogrulaninca sonraki posta gorur).
// Liste okunamazsa (ag hatasi, 5xx) bu bir saglayici hatasidir;
// "gonderici yok" yalniz liste geldiginde ve dogrulanmis adres olmadiginda denir.
let bulunanGondericiler: { key: string; adresler: string[] } | null = null;
async function brevoGondericiler(key: string): Promise<string[]> {
  if (bulunanGondericiler && bulunanGondericiler.key === key) return bulunanGondericiler.adresler;
  let r: Response;
  try {
    r = await fetch("https://api.brevo.com/v3/senders", { headers: { "api-key": key, Accept: "application/json" } });
  } catch (e) {
    throw new MailHata("saglayici", `Brevo'ya ulaşılamadı: ${String((e as Error)?.message || e).slice(0, 200)}`);
  }
  if (r.status === 401) throw new MailHata("anahtar-yok", GECERSIZ_BREVO);
  if (!r.ok) throw new MailHata("saglayici", `Brevo ${r.status}: ${(await r.text()).slice(0, 300)}`);
  let j: Record<string, unknown> = {};
  try { j = await r.json(); } catch (_e) { j = {}; }
  const liste = (Array.isArray(j?.senders) ? j.senders : []) as Record<string, unknown>[];
  const adresler = liste.filter((x) => x.active && eposta(String(x.email || ""))).map((x) => String(x.email));
  if (adresler.length) bulunanGondericiler = { key, adresler };
  return adresler;
}
async function brevoGonderici(key: string): Promise<Gonderici | null> {
  const adresler = await brevoGondericiler(key);
  return adresler.length ? { ad: "Not in Paris", adres: adresler[0] } : null;
}
// Tercih edilen adres hesapta dogrulanmis mi? Evetse o gonderici, degilse null.
// MAIL_FROM varken liste okunamazsa hata yutulur (MAIL_FROM ile gonderilir:
// secenek verilmeden once de liste hic sorulmuyordu). MAIL_FROM yokken hata
// oldugu gibi cikar: ilk gondericiyi bulmak icin ayni liste gerekir.
async function brevoTercih(key: string, tercih: Gonderici, sabit: Gonderici | null): Promise<Gonderici | null> {
  let adresler: string[];
  try {
    adresler = await brevoGondericiler(key);
  } catch (e) {
    if (sabit) return null;
    throw e;
  }
  const aranan = tercih.adres.toLowerCase();
  return adresler.some((a) => a.toLowerCase() === aranan) ? tercih : null;
}

export const mailHazirMi = () => !!(Deno.env.get("BREVO_API_KEY") || Deno.env.get("RESEND_API_KEY"));

// Gonderir; donen: saglayici adi. Hata: MailHata.
// secenek.cc: kopya alicilar; secenek.yanit: "Yanitla" adresi (tedarikci e-postasi
// isletmenin kutusuna donsun diye); secenek.gonderen: tercih edilen gonderici
// ("adres" ya da "Ad <adres>"; yalniz Brevo'da ve yalniz dogrulanmissa kullanilir).
export type MailSecenek = { cc?: string[]; yanit?: string; gonderen?: string };
export async function mailGonder(alicilar: string[], konu: string, html: string, ekler: Ek[] = [], secenek: MailSecenek = {}): Promise<string> {
  const cc = (secenek.cc || []).filter(eposta);
  const yanit = secenek.yanit && eposta(secenek.yanit) ? secenek.yanit : null;
  const brevo = Deno.env.get("BREVO_API_KEY");
  const resend = Deno.env.get("RESEND_API_KEY");
  if (!brevo && !resend) {
    throw new MailHata("anahtar-yok", "E-posta anahtarı yok. Supabase > Edge Functions > Secrets bölümüne BREVO_API_KEY girilmeli.");
  }
  const sabit = gondericiOku();
  if (brevo) {
    const tercih = gondericiCoz(secenek.gonderen);
    const g = (tercih ? await brevoTercih(brevo, tercih, sabit) : null) || sabit || await brevoGonderici(brevo);
    if (!g) throw new MailHata("gonderici-yok", "Brevo'da doğrulanmış gönderici adresi yok. Brevo > Senders bölümünde bir adres doğrula.");
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": brevo, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        sender: { name: g.ad, email: g.adres },
        to: alicilar.map((email) => ({ email })),
        ...(cc.length ? { cc: cc.map((email) => ({ email })) } : {}),
        ...(yanit ? { replyTo: { email: yanit } } : {}),
        subject: konu,
        htmlContent: html,
        ...(ekler.length ? { attachment: ekler.map((e) => ({ name: e.ad, content: b64(e.icerik) })) } : {}),
      }),
    });
    if (res.status === 401) throw new MailHata("anahtar-yok", GECERSIZ_BREVO);
    if (!res.ok) throw new MailHata("saglayici", `Brevo ${res.status}: ${(await res.text()).slice(0, 300)}`);
    return "brevo";
  }
  const from = sabit ? `${sabit.ad} <${sabit.adres}>` : "Not in Paris <onboarding@resend.dev>";
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${resend}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from, to: alicilar, subject: konu, html,
      ...(cc.length ? { cc } : {}),
      ...(yanit ? { reply_to: yanit } : {}),
      ...(ekler.length ? { attachments: ekler.map((e) => ({ filename: e.ad, content: b64(e.icerik) })) } : {}),
    }),
  });
  if (res.status === 401) throw new MailHata("anahtar-yok", GECERSIZ);
  if (!res.ok) throw new MailHata("saglayici", `Resend ${res.status}: ${(await res.text()).slice(0, 300)}`);
  return "resend";
}
