import test from "node:test";
import assert from "node:assert/strict";
import { manifestYolu, kisayolAdi, anaEkranAyarla, MANIFEST_MUSTERI, MANIFEST_PERSONEL } from "../src/lib/anaEkran.js";

test("musteri sayfalari musteri manifest'ini kullanir", () => {
  for (const p of ["/menu", "/menu/abc123", "/mutfak-rapor", "/Menu", "/MENU/abc123"]) assert.equal(manifestYolu(p), MANIFEST_MUSTERI, p);
});

test("panel sayfalari personel manifest'ini kullanir", () => {
  for (const p of ["/", "/login", "/today", "/hub", "/menu-mgmt", "/menuler", "/reports/detail", "", undefined])
    assert.equal(manifestYolu(p), MANIFEST_PERSONEL, String(p));
});

test("kisayol adi tarafa gore degisir", () => {
  assert.equal(kisayolAdi("/menu"), "Not in Paris");
  assert.equal(kisayolAdi("/today"), "NIP Panel");
});

test("sayfadaki manifest baglantisi ve iPhone adi guncellenir", () => {
  const el = (v) => ({ v, getAttribute() { return this.v; }, setAttribute(_k, x) { this.v = x; } });
  const link = el("/manifest.json"), ad = el("Not in Paris");
  const doc = { querySelector: (q) => (q.includes("manifest") ? link : ad) };
  anaEkranAyarla("/today", doc);
  assert.equal(link.v, "/manifest-personel.json"); assert.equal(ad.v, "NIP Panel");
  anaEkranAyarla("/menu/xyz", doc);
  assert.equal(link.v, "/manifest.json"); assert.equal(ad.v, "Not in Paris");
});

test("manifest dosyalari: panel '/' ile, menu '/menu' ile acilir", async () => {
  const { readFile } = await import("node:fs/promises");
  for (const kok of ["public", "isletme/kafe/public"]) {
    const m = JSON.parse(await readFile(new URL("../" + kok + "/manifest.json", import.meta.url)));
    const p = JSON.parse(await readFile(new URL("../" + kok + "/manifest-personel.json", import.meta.url)));
    assert.equal(m.start_url, "/menu"); assert.equal(p.start_url, "/");
    assert.notEqual(p.short_name, m.short_name);
    assert.deepEqual(p.icons, m.icons);
  }
});

// ---------------------------------------------------------------------------
// index.html'deki "ana-ekran" satiri: sayfa OKUNURKEN, uygulama paketi inmeden
// calisir. Safari manifest'i sayfa okunurken bir kez yukledigi icin asil karar
// odur; kurali lib/anaEkran.js manifestYolu ile AYNI kalmali.
// ---------------------------------------------------------------------------
const htmlOku = async () => {
  const { readFile } = await import("node:fs/promises");
  return readFile(new URL("../index.html", import.meta.url), "utf8");
};
const satirKodu = (html) => {
  const m = html.match(/<script id="ana-ekran">([\s\S]*?)<\/script>/g) || [];
  assert.equal(m.length, 1, "index.html'de tek bir ana-ekran satiri olmali");
  return m[0].replace(/^<script id="ana-ekran">/, "").replace(/<\/script>$/, "");
};
// Satiri sahte location + document ile calistirir; sayfadaki manifest
// baglantilarini (once eklenen, sonra index.html'deki sabit olan) dondurur.
function satiriCalistir(kod, pathname, profil = "nip", { bozuk = null } = {}) {
  const sabit = { attrs: { rel: "manifest", href: "/manifest.json" }, parentNode: null };
  const baglantilar = [];            // agac sirasi: satirin ekledigi once gelir
  const dinleyiciler = [];
  const head = {
    appendChild(el) {
      // WebKit baglantiyi eklendigi AN isler: href o anda yerinde olmali.
      el.eklenirkenHref = el.attrs.href; el.eklenirkenRel = el.attrs.rel;
      el.parentNode = head; baglantilar.push(el);
    },
    removeChild(el) { baglantilar.splice(baglantilar.indexOf(el), 1); },
  };
  const document = {
    head,
    createElement(ad) {
      if (bozuk === "createElement") throw new Error("bozuk");
      return { ad, attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, parentNode: null };
    },
    addEventListener(tur, fn) { dinleyiciler.push([tur, fn]); },
    querySelectorAll() { return baglantilar.slice(); },
  };
  const location = bozuk === "location"
    ? { get pathname() { throw new Error("bozuk"); } }
    : { pathname };
  new Function("location", "document", kod.replace(/%VITE_PROFIL%/g, profil))(location, document);
  const okunurken = baglantilar.slice();
  // Ayristirici sabit <link>'i satirdan SONRA ekler.
  sabit.parentNode = head; baglantilar.push(sabit);
  const ilkOkunurken = baglantilar[0].attrs.href;         // WebKit ve Chrome ilkini kullanir
  for (const [tur, fn] of dinleyiciler) if (tur === "DOMContentLoaded") fn();
  return { okunurken, ilkOkunurken, sonunda: baglantilar.map((b) => b.attrs.href) };
}

const YOLLAR = ["/", "/login", "/today", "/hub", "/kitchen", "/kitchen-display", "/tables", "/orders/abc",
  "/menu-mgmt", "/menuler", "/menu.html", "/reports/detail", "/mutfak-raporu", "/qr-codes",
  "/menu", "/menu/", "/menu/abc123", "/menu/a/b", "/mutfak-rapor", "/mutfak-rapor/", "/mutfak-rapor/x",
  "/Menu", "/MENU/abc"];

test("index.html satiri ile manifestYolu ayni karari verir (nip ve temel)", async () => {
  const kod = satirKodu(await htmlOku());
  for (const profil of ["nip", "temel", "%VITE_PROFIL%"]) {   // sonuncusu: yer tutucu doldurulmamis build
    for (const p of YOLLAR) {
      const s = satiriCalistir(kod, p, profil);
      assert.equal(s.ilkOkunurken, manifestYolu(p), profil + " " + p + " (sayfa okunurken ilk baglanti)");
      assert.deepEqual(s.sonunda, [manifestYolu(p)], profil + " " + p + " (sayfa okununca tek baglanti)");
      for (const el of s.okunurken) {
        assert.equal(el.eklenirkenRel, "manifest", p);
        assert.equal(el.eklenirkenHref, MANIFEST_PERSONEL, p + ": href sayfaya eklenmeden ONCE yazilmali");
      }
    }
  }
});

test("index.html satiri musteri sayfalarinda ve doner kurulumunda hicbir sey yapmaz", async () => {
  const kod = satirKodu(await htmlOku());
  for (const p of ["/menu", "/menu/abc123", "/mutfak-rapor"]) {
    const s = satiriCalistir(kod, p, "nip");
    assert.equal(s.okunurken.length, 0, p); assert.deepEqual(s.sonunda, [MANIFEST_MUSTERI], p);
  }
  for (const p of ["/", "/giris", "/giderler", "/menu"]) {
    const s = satiriCalistir(kod, p, "doner");
    assert.equal(s.okunurken.length, 0, "doner " + p); assert.deepEqual(s.sonunda, [MANIFEST_MUSTERI], "doner " + p);
  }
});

test("index.html satiri hata verse de sayfa bozulmaz, musteri manifest'i yerinde kalir", async () => {
  const kod = satirKodu(await htmlOku());
  for (const bozuk of ["location", "createElement"]) {
    const s = satiriCalistir(kod, "/today", "nip", { bozuk });
    assert.deepEqual(s.sonunda, [MANIFEST_MUSTERI], bozuk);
  }
});

test("index.html: sabit musteri baglantisi durur, satir ondan once ve stil dosyalarindan once gelir", async () => {
  const html = await htmlOku();
  const kod = satirKodu(html);
  const sabit = '<link rel="manifest" href="/manifest.json" />';
  assert.equal(html.split(sabit).length - 1, 1, "sabit manifest baglantisi tek ve degismemis olmali");
  assert.equal((html.match(/rel=["']manifest["']/g) || []).length, 1 + 1, "biri sabit <link>, biri satirin icindeki secici");
  const iSatir = html.indexOf('<script id="ana-ekran">'), iSabit = html.indexOf(sabit);
  assert.ok(iSatir > 0 && iSatir < iSabit, "satir sabit baglantidan ONCE gelmeli");
  assert.ok(iSatir < html.indexOf('rel="stylesheet"'), "satir stil dosyalarindan once gelmeli");
  assert.ok(iSatir < html.indexOf('rel="preconnect"'));
  // Eski tarayici + Vite kurallari: ES5, yer tutucu yalniz VITE_PROFIL, doner girisi dizgisi yok.
  assert.ok(!/`|=>|\blet\b|\bconst\b|\bclass\b/.test(kod), "satir ES5 olmali");
  assert.deepEqual(kod.match(/%[^%\s]+%/g), ["%VITE_PROFIL%"]);
  assert.ok(!kod.includes("/src/main.jsx"));
  assert.ok(kod.includes(JSON.stringify(MANIFEST_PERSONEL)), "satirdaki yol MANIFEST_PERSONEL ile ayni olmali");
  assert.ok(sabit.includes(JSON.stringify(MANIFEST_MUSTERI)), "sabit baglanti MANIFEST_MUSTERI ile ayni olmali");
  // Aciklamadaki %...% de Vite uyarisi uretir: satirin ustundeki yorumda yer tutucu olmasin.
  const yorum = html.slice(html.lastIndexOf("<!--", iSatir), iSatir);
  assert.ok(!/%\S+?%/.test(yorum), "ana-ekran yorumunda %...% olmamali");
});

// Varsayilan process.env'e YAZILMAZ (Vite gercek ortam degiskenini .env
// dosyasinin onune koyar; oradaki VITE_PROFIL sessizce ezilirdi). Yer tutucuyu
// cozulmus ortamdan okuyan kucuk bir eklenti doldurur.
test("kok vite.config.js: profil yer tutucusu cozulmus ortamdan dolar, .env ezilmez", async () => {
  const { readFile } = await import("node:fs/promises");
  const cfg = await readFile(new URL("../vite.config.js", import.meta.url), "utf8");
  const varsayilan = cfg.slice(cfg.indexOf("const VARSAYILAN"), cfg.indexOf("};", cfg.indexOf("const VARSAYILAN")));
  assert.ok(!/VITE_PROFIL/.test(varsayilan), "VITE_PROFIL process.env varsayilanlarinda olmamali");
  assert.match(cfg, /c\.env\.VITE_PROFIL \|\| "nip"/);
  assert.match(cfg, /transformIndexHtml:\s*\{\s*order:\s*"pre"/);
  assert.match(cfg, /plugins:\s*\[react\(\),\s*profilHtml\(\)\]/);
});
