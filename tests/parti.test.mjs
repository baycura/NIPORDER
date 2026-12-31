import test from "node:test";
import assert from "node:assert/strict";
import { partiAcikMi, partiProgramAcik, zamanOku, istanbulAni, partiDurumOku, biterYazi, manuelBitis } from "../src/lib/parti.js";

// Istanbul duvar saatinden an uretir (UTC+3 sabit).
const tr = (y, a, g, sa, dk = 0) => new Date(Date.UTC(y, a - 1, g, sa - 3, dk));
// 31.12.2026 Persembe (ISO 4). Program: Per, Cum, Cmt 22:00-04:00.
const PROGRAM = { party_mode_enabled: true, party_mode_from: "22:00", party_mode_until: "04:00", party_days: [4, 5, 6] };

test("istanbulAni: gun ve dakika Istanbul'a gore", () => {
  assert.deepEqual(istanbulAni(tr(2026, 12, 31, 3, 18)), { dakika: 198, gun: 4 });
  assert.deepEqual(istanbulAni(tr(2026, 12, 31, 23, 59)), { dakika: 1439, gun: 4 });
  assert.deepEqual(istanbulAni(tr(2027, 1, 3, 0, 0)), { dakika: 0, gun: 7 });     // Pazar = 7
  assert.deepEqual(istanbulAni(tr(2027, 1, 4, 12, 30)), { dakika: 750, gun: 1 }); // Pazartesi = 1
});

test("program: Carsamba gecesi 03:18 kapali (sahibin fotografi), Persembe 22:00 acik", () => {
  assert.equal(partiProgramAcik(PROGRAM, tr(2026, 12, 31, 3, 18)), false, "Per 03:18 = Carsamba gecesi");
  assert.equal(partiProgramAcik(PROGRAM, tr(2026, 12, 31, 21, 59)), false);
  assert.equal(partiProgramAcik(PROGRAM, tr(2026, 12, 31, 22, 0)), true);
  assert.equal(partiProgramAcik(PROGRAM, tr(2027, 1, 1, 3, 59)), true, "Cuma 03:59 = Persembe gecesi");
  assert.equal(partiProgramAcik(PROGRAM, tr(2027, 1, 1, 4, 0)), false);
  assert.equal(partiProgramAcik(PROGRAM, tr(2027, 1, 3, 2, 0)), true, "Pazar 02:00 = Cumartesi gecesi");
  assert.equal(partiProgramAcik(PROGRAM, tr(2027, 1, 3, 23, 0)), false, "Pazar gecesi parti yok");
  assert.equal(partiProgramAcik(PROGRAM, tr(2027, 1, 4, 2, 0)), false, "Pazartesi 02:00 = Pazar gecesi");
});

test("program: kapaliysa, gun secilmediyse, saat bozuksa acilmaz", () => {
  const gece = tr(2026, 12, 31, 23, 0);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_mode_enabled: false }, gece), false);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_mode_enabled: "true" }, gece), true, "metin 'true' da acik sayilir");
  assert.equal(partiProgramAcik({ ...PROGRAM, party_days: [] }, gece), false);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_days: undefined }, gece), false);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_mode_from: "" }, gece), false);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_mode_until: "bozuk" }, gece), false);
  assert.equal(partiProgramAcik(null, gece), false);
  assert.equal(partiProgramAcik({ ...PROGRAM, party_days: ["4"] }, gece), true, "gunler metin gelse de");
});

test("program: ayni gun icindeki pencere (14:00-18:00)", () => {
  const p = { ...PROGRAM, party_mode_from: "14:00", party_mode_until: "18:00", party_days: [4] };
  assert.equal(partiProgramAcik(p, tr(2026, 12, 31, 13, 59)), false);
  assert.equal(partiProgramAcik(p, tr(2026, 12, 31, 14, 0)), true);
  assert.equal(partiProgramAcik(p, tr(2026, 12, 31, 18, 0)), false);
  assert.equal(partiProgramAcik(p, tr(2027, 1, 1, 15, 0)), false, "Cuma secili degil");
});

test("elle acma programi beklemez: parti erken baslar", () => {
  const erken = tr(2026, 12, 31, 20, 0);
  assert.equal(partiAcikMi(PROGRAM, erken), false);
  assert.equal(partiAcikMi({ ...PROGRAM, party_manual_until: "2027-01-01 02:00:00+00" }, erken), true, "Postgres metni (Safari'de de)");
  assert.equal(partiAcikMi({ ...PROGRAM, party_manual_until: "2027-01-01T02:00:00+00:00" }, erken), true);
  assert.equal(partiAcikMi({ party_manual_until: "2027-01-01 02:00:00+00" }, tr(2027, 1, 1, 5, 0)), false, "05:00'te biter");
  assert.equal(partiAcikMi({ party_manual_until: "bozuk" }, erken), false);
});

test("elle kapatma programi o gece icin susturur, elle acma hepsinden ustun", () => {
  const gece = tr(2026, 12, 31, 23, 30);
  const kapali = { ...PROGRAM, party_manual_off_until: "2027-01-01 01:00:00+00" };   // Cuma 04:00 TR
  assert.equal(partiAcikMi(PROGRAM, gece), true);
  assert.equal(partiAcikMi(kapali, gece), false);
  assert.equal(partiAcikMi(kapali, tr(2027, 1, 1, 22, 0)), true, "ertesi gece program yine acar");
  assert.equal(partiAcikMi({ ...kapali, party_manual_until: "2027-01-01 02:00:00+00" }, gece), true, "yeniden acildi");
  assert.equal(partiAcikMi(null, gece), false);
  assert.equal(partiAcikMi({}, gece), false);
});

test("zamanOku: Postgres ve ISO bicimleri ayni ani verir", () => {
  const beklenen = Date.UTC(2027, 0, 1, 2, 0, 0);
  for (const s of ["2027-01-01 02:00:00+00", "2027-01-01T02:00:00+00:00", "2027-01-01T02:00:00Z", "2027-01-01 05:00:00+03", "2027-01-01 05:00:00+0300", "2027-01-01T05:00:00+03:00"])
    assert.equal(zamanOku(s), beklenen, s);
  for (const s of [null, undefined, "", "bozuk", {}]) assert.equal(zamanOku(s), null);
});

test("partiDurumOku: hata ya da bos yanit = kapali", () => {
  assert.equal(partiDurumOku(null, null).aktif, false);
  assert.equal(partiDurumOku([{ aktif: true }], { message: "x" }).aktif, false);
  assert.deepEqual(partiDurumOku([{ aktif: true, kaynak: "program", biter: null, urun_sayisi: 46 }], null),
    { aktif: true, kaynak: "program", biter: null, urunSayisi: 46 });
});

test("biterYazi: Istanbul saati, cihazin saat diliminden bagimsiz; Postgres metni de okunur", () => {
  assert.equal(biterYazi("2027-01-01T02:00:00+00:00"), "05:00");
  assert.equal(biterYazi("2027-01-01 02:00:00+00"), "05:00");
  assert.equal(biterYazi("2027-01-01T01:30:00Z"), "04:30");
  assert.equal(biterYazi(null), "");
  assert.equal(biterYazi("bozuk"), "");
});

// Sunucudaki nip_parti_ac ile ayni tablo (20261231_parti_anahtari.sql; yerel
// Postgres'te sahte saatle olculen degerler).
test("manuelBitis: 08:00'den once o sabah 05:00, sonra ertesi sabah 05:00; en az 2 saat", () => {
  const s = (y, a, g, sa, dk = 0, sn = 0) => Date.UTC(y, a - 1, g, sa - 3, dk, sn);
  const esit = (simdi, beklenen, not) => assert.equal(manuelBitis(new Date(simdi)), beklenen, not);
  esit(s(2026, 12, 31, 20, 30), s(2027, 1, 1, 5, 0), "aksam erken baslayan parti");
  esit(s(2027, 1, 1, 0, 30), s(2027, 1, 1, 5, 0), "gece yarisindan sonra: ayni sabah");
  esit(s(2026, 12, 31, 3, 52, 4), s(2026, 12, 31, 5, 52, 4), "sahibin 03:52'de actigi parti: 2 saat, ertesi gun degil");
  esit(s(2027, 1, 1, 4, 59, 59), s(2027, 1, 1, 6, 59, 59));
  esit(s(2027, 1, 1, 5, 5), s(2027, 1, 1, 7, 5), "05:00'ten sonra yeniden acilan parti gune sarkmaz");
  esit(s(2027, 1, 1, 7, 59), s(2027, 1, 1, 9, 59));
  esit(s(2027, 1, 1, 8, 0), s(2027, 1, 2, 5, 0), "08:00 ve sonrasi: ertesi sabah");
  esit(s(2027, 1, 1, 14, 0), s(2027, 1, 2, 5, 0));
  assert.equal(manuelBitis(s(2026, 12, 31, 20, 30)), s(2027, 1, 1, 5, 0), "sayi (ms) da kabul edilir");
  assert.equal(biterYazi(manuelBitis(new Date(s(2026, 12, 31, 3, 52, 4)))), "05:52", "onay sorusundaki saat");
  assert.equal(biterYazi(new Date(s(2027, 1, 1, 5, 0))), "05:00", "Date de okunur");
  assert.equal(zamanOku(NaN), null);
});
