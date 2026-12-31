import test from "node:test";
import assert from "node:assert/strict";
import { partiSikSirala, sabitler, sabitMi, sabitSiraDegisiklikleri, normalSik, partiSikIlk, satirBoyu, PARTI_SIK_LISTE, PARTI_SIK_IZGARA, SIK_DILIMLER, sikDilimi } from "../src/lib/partiSik.js";

// Canli menunun kucuk bir kopyasi: Alkol (1) > Bira/Highball/Kokteyl/Shot,
// Soguk Icecekler (2) > Mesrubatlar, Sicak Icecekler (3) > Kahveler.
const kategoriler = [
  { id: "alkol", parent_id: null, sort_order: 1 },
  { id: "soguk", parent_id: null, sort_order: 2 },
  { id: "sicak", parent_id: null, sort_order: 3 },
  { id: "bira", parent_id: "alkol", sort_order: 10 },
  { id: "highball", parent_id: "alkol", sort_order: 20 },
  { id: "kokteyl", parent_id: "alkol", sort_order: 30 },
  { id: "shot", parent_id: "alkol", sort_order: 50 },
  { id: "mesrubat", parent_id: "soguk", sort_order: 20 },
  { id: "kahve", parent_id: "sicak", sort_order: 10 },
];
const u = (id, category_id, sort_order, parti_sabit_sira = null) => ({ id, name: id, category_id, sort_order, parti_sabit_sira });
// products.sort_order sirasinda, kasanin yukledigi gibi.
const urunler = [
  u("Budweiser", "bira", 0), u("Estrella", "bira", 0), u("Pornstar", "kokteyl", 0, 5),
  u("Americano", "kahve", 10), u("Beefeater", "highball", 10, 3), u("Fici33", "bira", 10, 1),
  u("HouseShot", "shot", 10, 7), u("Negroni", "kokteyl", 10), u("Fici50", "bira", 20, 2),
  u("Malfy", "highball", 20, 4), u("Heineken", "bira", 30, 8), u("Latte", "kahve", 50),
  u("GreenJersey", "kokteyl", 70, 6), u("Su", "mesrubat", 70), u("Soda", "mesrubat", 80),
];
const adlar = (l) => l.map(x => x.id);

test("sabitler sahibin verdigi sirayla en basta durur", () => {
  const sira = adlar(partiSikSirala(urunler, kategoriler, []));
  assert.deepEqual(sira.slice(0, 8), ["Fici33", "Fici50", "Beefeater", "Malfy", "Pornstar", "GreenJersey", "HouseShot", "Heineken"]);
});

test("siklik ne olursa olsun alkol once, sonra soguk icecek, en sonda kahve", () => {
  // Gunduz en cok kahve ve su satiliyor: yine de arkada kalirlar.
  const sira = adlar(partiSikSirala(urunler, kategoriler, ["Latte", "Americano", "Su", "Negroni"]));
  assert.deepEqual(sira.slice(8), ["Negroni", "Budweiser", "Estrella", "Su", "Soda", "Latte", "Americano"]);
});

test("kalanlar ayni ust kategoride sikliga gore degisir", () => {
  const once = adlar(partiSikSirala(urunler, kategoriler, ["Estrella", "Negroni", "Budweiser"]));
  assert.deepEqual(once.slice(8, 11), ["Estrella", "Negroni", "Budweiser"]);
  const sonra = adlar(partiSikSirala(urunler, kategoriler, ["Budweiser", "Estrella"]));
  assert.deepEqual(sonra.slice(8, 11), ["Budweiser", "Estrella", "Negroni"]);
});

test("hic satilmamislar menu sirasinda kalir: alt kategori, sonra urun sirasi", () => {
  const sira = adlar(partiSikSirala(urunler, kategoriler, []));
  assert.deepEqual(sira.slice(8), ["Budweiser", "Estrella", "Negroni", "Su", "Soda", "Americano", "Latte"]);
});

test("sabit urun sikliktan etkilenmez, listede bir kez gecer", () => {
  const sira = adlar(partiSikSirala(urunler, kategoriler, ["Heineken", "Latte", "Heineken"]));
  assert.equal(sira.indexOf("Heineken"), 7);
  assert.equal(sira.length, urunler.length);
  assert.equal(new Set(sira).size, urunler.length);
});

test("sabit yoksa liste yalniz kategori ve sikliga gore dizilir", () => {
  const sade = urunler.map(x => ({ ...x, parti_sabit_sira: null }));
  const sira = adlar(partiSikSirala(sade, kategoriler, ["Latte", "Heineken"]));
  assert.equal(sira[0], "Heineken");
  assert.equal(sira.at(-2), "Latte");
  assert.equal(sabitler(sade).length, 0);
});

test("ust kategorisi yuklu olmayan ve kategorisi bilinmeyen urun listeyi bozmaz", () => {
  const eksik = [{ id: "kahve", parent_id: "sicak", sort_order: 10 }, { id: "bira", parent_id: "alkol", sort_order: 10 }];
  const l = [u("Latte", "kahve", 1), u("Kayip", "yok", 0), u("Efes", "bira", 5), u("Fici", "bira", 9, 1)];
  assert.deepEqual(adlar(partiSikSirala(l, eksik, [])), ["Fici", "Latte", "Efes", "Kayip"]);
  assert.deepEqual(partiSikSirala(null, null, null), []);
});

test("sabit sirasi: bos deger sabit degildir, 0 sabittir, yazi sayiya cevrilir", () => {
  assert.equal(sabitMi({ parti_sabit_sira: null }), false);
  assert.equal(sabitMi({}), false);
  assert.equal(sabitMi({ parti_sabit_sira: "" }), false);
  assert.equal(sabitMi({ parti_sabit_sira: 0 }), true);
  assert.equal(sabitMi({ parti_sabit_sira: "3" }), true);
  assert.deepEqual(adlar(sabitler([u("b", "x", 0, "10"), u("a", "x", 0, 2), u("c", "x", 0)])), ["a", "b"]);
});

test("yonetim: yalniz sirasi degisen urunler yazilir", () => {
  const l = [u("a", "x", 0, 1), u("b", "x", 0, 2), u("c", "x", 0, 3), u("d", "x", 0)];
  // b bir yukari
  assert.deepEqual(sabitSiraDegisiklikleri(l, ["b", "a", "c"]), [{ id: "a", parti_sabit_sira: 2 }, { id: "b", parti_sabit_sira: 1 }]);
  // d sona eklenir
  assert.deepEqual(sabitSiraDegisiklikleri(l, ["a", "b", "c", "d"]), [{ id: "d", parti_sabit_sira: 4 }]);
  // a cikar: kalanlar bosluksuz yeniden numaralanir
  assert.deepEqual(sabitSiraDegisiklikleri(l, ["b", "c"]),
    [{ id: "a", parti_sabit_sira: null }, { id: "b", parti_sabit_sira: 1 }, { id: "c", parti_sabit_sira: 2 }]);
  assert.deepEqual(sabitSiraDegisiklikleri(l, ["a", "b", "c"]), []);
});

// ---------------------------------------------------------------------------
// PARTI KAPALIYKEN "SIK" (normalSik)
// ---------------------------------------------------------------------------
// Sahibin fotografindaki durum: urun listesinin basi sira numarasi 0 olan raf
// urunleri; parti tabletinin gecmisinde tek bir Cortado var.
const nKat = [
  ...kategoriler,
  { id: "cay", parent_id: "sicak", sort_order: 20 },
  { id: "urunler", parent_id: null, sort_order: 90 },                       // Shop isareti yok, stok takipli urunler
  { id: "keb", parent_id: null, sort_order: 115, show_in_shop: true },
];
const nu = (id, category_id, ek = {}) => ({ id, category_id, ...ek });
const tumMenu = [
  nu("budweiser", "bira"), nu("hibiskus", "cay"), nu("kati-sampuan", "keb"),
  nu("kolye", "urunler", { track_stock: true, retail_stock: 0 }), nu("popcorn", "keb"), nu("sabun", "keb"),
  nu("sort", "urunler", { track_stock: true, retail_stock: 3 }),
  nu("americano", "kahve"), nu("bud50", "bira"), nu("filtre", "kahve"), nu("latte", "kahve"),
  nu("cortado", "kahve"), nu("su", "mesrubat"), nu("tisort", "urunler", { track_stock: true, retail_stock: 5 }),
];

test("normal Sik: kendi gecmisi, sonra mekanin cok satanlari — raf urunu dolgu olmaz", () => {
  const s = normalSik(tumMenu, nKat, ["cortado"], ["filtre", "bud50", "latte", "americano", "cortado", "su"], 8);
  assert.deepEqual(adlar(s), ["cortado", "filtre", "bud50", "latte", "americano", "su", "budweiser", "hibiskus"]);
  for (const raf of ["sabun", "kolye", "kati-sampuan", "sort", "popcorn"]) assert.ok(!adlar(s).includes(raf), raf);
});

test("normal Sik: hic satis yoksa menu sirasi (alkol, soguk, sicak), raf en sonda", () => {
  const s = normalSik(tumMenu, nKat, [], [], 8);
  assert.deepEqual(adlar(s), ["budweiser", "bud50", "su", "americano", "filtre", "latte", "cortado", "hibiskus"]);
  const hepsi = adlar(normalSik(tumMenu, nKat, [], [], 99));
  assert.equal(hepsi.length, tumMenu.length);
  assert.equal(hepsi[hepsi.length - 1], "kolye", "stogu biten raf urunu en sonda");
  assert.deepEqual(hepsi.slice(8, 13).sort(), ["kati-sampuan", "popcorn", "sabun", "sort", "tisort"]);
});

test("normal Sik: sik satilan raf urunu girer, stogu biten giremez", () => {
  const s = normalSik(tumMenu, nKat, ["tisort", "kolye"], ["filtre"], 3);
  assert.deepEqual(adlar(s), ["tisort", "filtre", "budweiser"]);
});

test("normal Sik: tekrar yok, bos girdiler ve bilinmeyen kategori bozmaz", () => {
  const s = normalSik(tumMenu, nKat, ["cortado", "cortado", "yok"], ["cortado", "filtre"], 8);
  assert.equal(new Set(adlar(s)).size, s.length);
  assert.deepEqual(adlar(s).slice(0, 2), ["cortado", "filtre"]);
  assert.deepEqual(normalSik(null, null, null, null), []);
  assert.deepEqual(normalSik(tumMenu, nKat, [], [], 0), []);
  assert.deepEqual(adlar(normalSik([nu("x", "silinmis"), nu("y", "bira")], nKat, null, undefined, 8)), ["y", "x"]);
});

// ---------------------------------------------------------------------------
// SAAT DILIMI — sahip: "Sık gündüz, akşam ve partide ayrı olmalı"
// ---------------------------------------------------------------------------
test("saat dilimi: 05:00-19:00 gunduz, 19:00-05:00 aksam", () => {
  const d = (sa, dk = 0) => sikDilimi(sa * 60 + dk);
  assert.equal(d(5), "gunduz"); assert.equal(d(10, 30), "gunduz"); assert.equal(d(18, 59), "gunduz");
  assert.equal(d(19), "aksam"); assert.equal(d(23, 59), "aksam"); assert.equal(d(0), "aksam"); assert.equal(d(4, 59), "aksam");
  assert.equal(sikDilimi(1440 + 600), "gunduz", "gun asimi sarilir");
  assert.equal(sikDilimi(undefined), "aksam"); assert.equal(sikDilimi("x"), "aksam");
  assert.deepEqual(SIK_DILIMLER.gunduz, { bas: 5, bit: 19 });
  assert.deepEqual(SIK_DILIMLER.aksam, { bas: 19, bit: 5 }, "aksam gece yarisini asar; gunduzun bittigi saatte baslar");
});

test("normal Sik: saat diliminin cok satanlari en basta — gunduz kahve, aksam bira", () => {
  const kendi = ["cortado"], genel = ["filtre", "bud50", "latte", "americano", "cortado", "su"];
  const gunduz = normalSik(tumMenu, nKat, kendi, genel, 8, ["filtre", "latte", "americano"]);
  assert.deepEqual(adlar(gunduz), ["filtre", "latte", "americano", "cortado", "bud50", "su", "budweiser", "hibiskus"]);
  const aksam = normalSik(tumMenu, nKat, kendi, genel, 8, ["bud50", "budweiser", "su"]);
  assert.deepEqual(adlar(aksam), ["bud50", "budweiser", "su", "cortado", "filtre", "latte", "americano", "hibiskus"]);
  assert.equal(new Set(adlar(aksam)).size, 8, "dilimde ve genelde gecen urun bir kez");
});

test("normal Sik: dilim sirasi gelmediyse eski dort kademe aynen calisir", () => {
  const eski = adlar(normalSik(tumMenu, nKat, ["cortado"], ["filtre", "bud50"], 8));
  for (const bos of [null, undefined, []]) assert.deepEqual(adlar(normalSik(tumMenu, nKat, ["cortado"], ["filtre", "bud50"], 8, bos)), eski);
});

test("normal Sik: mekan siralarindan (dilim, genel) raf urunu girmez; calisanin kendi gecmisinden girer", () => {
  const s = adlar(normalSik(tumMenu, nKat, [], ["tisort", "filtre"], 20, ["sort", "sabun", "latte", "kolye"]));
  assert.deepEqual(s.slice(0, 2), ["latte", "filtre"]);
  const icecek = tumMenu.filter(u => ["bira", "kahve", "cay", "mesrubat"].includes(u.category_id)).length;
  for (const raf of ["tisort", "sort", "sabun"]) assert.ok(s.indexOf(raf) >= icecek, raf + " iceceklerden sonra");
  assert.equal(s[s.length - 1], "kolye", "stogu biten en sonda");
  assert.equal(adlar(normalSik(tumMenu, nKat, ["tisort"], [], 3, ["latte"]))[1], "tisort");
});

test("normal Sik: yatay tablette yirmi urun", () => {
  const cok = Array.from({ length: 30 }, (_, i) => nu("u" + i, "kahve"));
  assert.equal(normalSik(cok, nKat, [], [], PARTI_SIK_LISTE, ["u7", "u3"]).length, 20);
  assert.deepEqual(adlar(normalSik(cok, nKat, [], [], PARTI_SIK_LISTE, ["u7", "u3"])).slice(0, 3), ["u7", "u3", "u0"]);
});

// ---------------------------------------------------------------------------
// PARTI "SIK" KAC URUN (partiSikIlk) ve ekrana bes sira sigdirma (satirBoyu)
// ---------------------------------------------------------------------------
test("parti Sik: listede 20, izgarada 15; sabitler basta, kalan yerler ayni siradan dolar", () => {
  const cok = [];
  for (let i = 0; i < 24; i++) cok.push(u("bira" + i, "bira", i));
  for (let i = 0; i < 6; i++) cok.push(u("kahve" + i, "kahve", i));
  cok.push(u("sabit2", "kokteyl", 1, 2), u("sabit1", "shot", 1, 1), u("sabit3", "kahve", 9, 3));
  const tam = partiSikSirala(cok, kategoriler, ["bira7", "kahve2"]);
  assert.equal(PARTI_SIK_LISTE, 20);
  assert.equal(PARTI_SIK_IZGARA, 15);
  const liste = partiSikIlk(cok, kategoriler, ["bira7", "kahve2"]);
  const izgara = partiSikIlk(cok, kategoriler, ["bira7", "kahve2"], PARTI_SIK_IZGARA);
  assert.equal(liste.length, 20);
  assert.equal(izgara.length, 15);
  assert.deepEqual(liste.map(x => x.id), tam.slice(0, 20).map(x => x.id));
  assert.deepEqual(izgara.map(x => x.id), tam.slice(0, 15).map(x => x.id));
  assert.deepEqual(liste.slice(0, 4).map(x => x.id), ["sabit1", "sabit2", "sabit3", "bira7"]);
  assert.ok(!liste.some(x => x.id.startsWith("kahve")), "sabit olmayan kahve ilk yirmiye giremez (alkol once)");
});

test("parti Sik: urun azsa hepsi; sabit urun sayidan fazlaysa hicbiri dusmez", () => {
  const az = [u("a", "bira", 1), u("b", "kahve", 1, 1)];
  assert.deepEqual(partiSikIlk(az, kategoriler, []).map(x => x.id), ["b", "a"]);
  const cokSabit = [];
  for (let i = 0; i < 23; i++) cokSabit.push(u("s" + i, "bira", i, i + 1));
  cokSabit.push(u("x", "bira", 99));
  const l = partiSikIlk(cokSabit, kategoriler, ["x"]);
  assert.equal(l.length, 23);
  assert.ok(l.every(x => x.id.startsWith("s")));
  assert.deepEqual(partiSikIlk(null, null, null), []);
  assert.equal(partiSikIlk(cokSabit, kategoriler, [], 3).length, 23);
});

test("satirBoyu: bes sira sigiyorsa kart boyu, sigmiyorsa null", () => {
  // iPad 11" yatay: 527px alan, 8px aralik -> (527 - 32) / 5 = 99
  assert.equal(satirBoyu(527, 5, 8), 99);
  // Cok yuksek ekran: ust sinir
  assert.equal(satirBoyu(1200, 5, 8), 120);
  // Kisa ekran: 5 x 58 + 4 x 6 = 314 tam sinir; bir eksigi sigmaz
  assert.equal(satirBoyu(314, 5, 6), 58);
  assert.equal(satirBoyu(313, 5, 6), null);
  // Varsayilanlar: bes sira, 8px aralik
  assert.equal(satirBoyu(432), 80);
  // Bozuk girdi
  for (const g of [[0, 5], [-5, 5], [NaN, 5], [400, 0], [400, -1], [undefined, 5], [400, NaN]]) {
    assert.equal(satirBoyu(...g), null, JSON.stringify(g));
  }
  assert.equal(satirBoyu(400, 5, NaN), 80);
});
