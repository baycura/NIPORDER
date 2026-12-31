// Parti menusu — tek gercek kaynagi.
//
// Sahibin kurali: "Parti dugmesine bastigimizda sadece partide sattigimiz
// urunler listelensin, normal menu gozukmesin."
//
// SERT FILTRE: parti acikken YALNIZ show_in_party_menu isaretli urunler
// gorunur. Eski davranista "bu kategoride hic isaretli yoksa hepsini goster"
// diye bir taviz vardi (CustomerMenu.jsx) — o taviz kalkti, cunku bir
// kategoride unutulan tek isaret bütün kategoriyi geri getiriyordu ve
// "normal menu gozukmesin" kurali delinmis oluyordu.
//
// Menunun tamamen bosalmasi riskini SUNUCU kapatiyor: nip_parti_ac, satista
// isaretli urun yoksa partiyi acmayi reddediyor.

// Parti acikken bir urun listesi nasil suzulur. Tek satir ama iki ekranda
// (musteri menusu + kasa siparis ekrani) ayni davranmasi sart.
export const partiSuz = (urunler, partiAcik) =>
  partiAcik ? (urunler || []).filter(u => u.show_in_party_menu) : (urunler || []);

// Sunucudan gelen durumu tek yerde yorumla. RPC yoksa/hata verirse parti
// KAPALI sayilir — fail-safe yon budur: yanlislikla parti acik sanip menuyu
// bosaltmaktansa, normal menuyu gostermek zararsizdir.
export function partiDurumOku(data, error) {
  if (error || !data) return { aktif: false, kaynak: "kapali", biter: null, urunSayisi: 0 };
  const d = Array.isArray(data) ? data[0] : data;
  if (!d) return { aktif: false, kaynak: "kapali", biter: null, urunSayisi: 0 };
  return {
    aktif: !!d.aktif,
    kaynak: d.kaynak || "kapali",
    biter: d.biter || null,
    urunSayisi: Number(d.urun_sayisi || 0),
  };
}

// "05:00'te kapanir" — pencerenin bitisini insan diliyle yaz.
// Saat hep ISTANBUL saatiyle yazilir (cihazin saat dilimi yanlis olsa bile) ve
// Postgres'in metin bicimi de okunur (zamanOku; Safari "2027-01-01 02:00:00+00"
// icin Invalid Date verir).
export function biterYazi(biter) {
  const t = zamanOku(biter);
  if (t == null) return "";
  try {
    return new Date(t).toLocaleTimeString("tr-TR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
  } catch (e) {
    const d = new Date(t + 3 * 3600000);
    return String(d.getUTCHours()).padStart(2, "0") + ":" + String(d.getUTCMinutes()).padStart(2, "0");
  }
}

// ============================================================================
// PARTI ACIK MI — ayarlardan hesap (musteri menusu bunu kullanir)
// ============================================================================
// Sunucudaki fn_is_party_now / nip_parti_durum ile AYNI kural; biri degisirse
// oburu de degismeli (supabase/migrations/20261231_parti_anahtari.sql):
//   1. Elle ACILDI   : simdi < party_manual_until              -> acik
//   2. Elle KAPATILDI: simdi < party_manual_off_until          -> kapali
//      (program saatindeyken ana ekrandaki anahtarla kapatildi; o gecenin
//       sonuna kadar program yok sayilir)
//   3. PROGRAM       : party_mode_enabled + party_days + saat penceresi
// Saat ve gun HEP Istanbul'a gore okunur; telefonun kendi saat dilimi baska
// olsa da (turist) sonuc degismez.
//
// Eski hesap (CustomerMenu icinde) party_days'e HIC bakmiyordu: program acikken
// musteri menusu HER gece 22:00-04:00 parti menusune iniyordu, kasa ise yalniz
// secili gunlerde. Simdi ikisi ayni kurali okuyor.

// "2027-01-01 02:00:00+00" (Postgres metni) Safari'de Invalid Date verir:
// bosluk yerine T, "+00" yerine "+00:00" ister. Tek yerde duzeltip oku.
export function zamanOku(v) {
  if (v == null || v === "") return null;
  // Hazir an (ms) ya da Date de kabul edilir: manuelBitis sayi dondurur.
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : null;
  let s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}[ T]\d/.test(s)) {
    s = s.replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00").replace(/([+-]\d{2})(\d{2})$/, "$1:$2");
  }
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : null;
}

const dakika = (saat) => {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(saat || ""));
  if (!m) return null;
  const d = Number(m[1]) * 60 + Number(m[2]);
  return d >= 0 && d < 24 * 60 ? d : null;
};

// Istanbul duvar saati: gunun dakikasi + ISO haftanin gunu (Pzt=1 ... Paz=7).
// Turkiye'de yaz saati yok (UTC+3 sabit); Intl varsa onu, yoksa sabit kaymayi kullan.
export function istanbulAni(now) {
  const t = now instanceof Date ? now.getTime() : Number(now);
  let kayma = 180;
  try {
    const p = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Istanbul", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(new Date(t));
    const sa = Number(p.find((x) => x.type === "hour")?.value), dk = Number(p.find((x) => x.type === "minute")?.value);
    const utc = new Date(t).getUTCHours() * 60 + new Date(t).getUTCMinutes();
    if (Number.isFinite(sa) && Number.isFinite(dk)) kayma = (((sa * 60 + dk - utc) % 1440) + 1440) % 1440;
  } catch (e) { /* eski tarayici: UTC+3 */ }
  const yerel = new Date(t + kayma * 60000);           // UTC alanlari = Istanbul duvar saati
  const g = yerel.getUTCDay();
  return { dakika: yerel.getUTCHours() * 60 + yerel.getUTCMinutes(), gun: g === 0 ? 7 : g };
}

const acikDeger = (v) => v === true || v === "true";

// Yalniz PROGRAM (gun + saat). Gece yarisini asan pencerede (22:00-04:00)
// sabaha karsi saatler BIR ONCEKI gunun partisine sayilir (sunucuyla ayni).
export function partiProgramAcik(ayar, now = new Date()) {
  if (!ayar || !acikDeger(ayar.party_mode_enabled)) return false;
  const bas = dakika(ayar.party_mode_from), bit = dakika(ayar.party_mode_until);
  const gunler = Array.isArray(ayar.party_days) ? ayar.party_days.map(Number) : [];
  if (bas == null || bit == null || !gunler.length) return false;
  const { dakika: d, gun } = istanbulAni(now);
  const dun = gun === 1 ? 7 : gun - 1;
  let partiGunu;
  if (bas <= bit) {
    if (d >= bas && d < bit) partiGunu = gun; else return false;
  } else if (d >= bas) partiGunu = gun;
  else if (d < bit) partiGunu = dun;
  else return false;
  return gunler.includes(partiGunu);
}

// ELLE ACILAN PARTI NE ZAMAN KAPANIR — sunucudaki nip_parti_ac ile AYNI hesap
// (supabase/migrations/20261231_parti_anahtari.sql); biri degisirse oburu de.
// Onay sorusu dogru saati soylesin diye burada: Istanbul saatiyle 08:00'den
// once acildiysa O sabahin 05:00'i, sonrasinda acildiysa ertesi sabahin
// 05:00'i; her durumda en az 2 saat (03:52 -> 05:52). Sonuc: an (ms).
export function manuelBitis(now = new Date()) {
  const t = now instanceof Date ? now.getTime() : Number(now);
  const { dakika: d } = istanbulAni(t);
  const gunBasi = Math.floor(t / 60000) * 60000 - d * 60000;      // Istanbul'da bugun 00:00
  const sabah = gunBasi + (d < 8 * 60 ? 0 : 24 * 3600000) + 5 * 3600000;
  return Math.max(sabah, t + 2 * 3600000);
}

export function partiAcikMi(ayar, now = new Date()) {
  if (!ayar) return false;
  const t = now instanceof Date ? now.getTime() : Number(now);
  const ac = zamanOku(ayar.party_manual_until);
  if (ac != null && t < ac) return true;
  const kapa = zamanOku(ayar.party_manual_off_until);
  if (kapa != null && t < kapa) return false;
  return partiProgramAcik(ayar, now);
}
