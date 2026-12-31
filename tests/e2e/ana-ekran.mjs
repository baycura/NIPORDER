// ANA EKRAN KISAYOLU — tarayici kontrolu (Chromium, Playwright).
//
//   npx vite build && node tests/e2e/ana-ekran.mjs dist
//   npx vite build --config isletme/kafe/vite.config.js  && node tests/e2e/ana-ekran.mjs isletme/kafe/dist
//   npx vite build --config isletme/doner/vite.config.js && node tests/e2e/ana-ekran.mjs isletme/doner/dist doner
//
// Neyi kanitlar:
//  1. Uygulama paketi (JS/CSS) ENGELLIYKEN de manifest baglantisi dogru: karar
//     index.html'deki satirdan gelir, React'ten degil.
//  2. Safari kuralinin benzetimi ("ilk gecerli manifest baglantisi islendigi an
//     kilitlenir, sonraki degisiklik yok sayilir": WebKit DocumentLoader::
//     loadApplicationManifest) dogru manifest'te kilitlenir.
//  3. Chromium'un kendi gordugu manifest (CDP Page.getAppManifest) dogru.
//  4. Paket acikken React etkisi (lib/anaEkran.js) sonucu bozmaz.
// Gercek Safari degildir; iPhone/iPad'de son kontrol yine elle yapilir.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";

const kok = path.resolve(process.argv[2] || "dist");
const doner = process.argv[3] === "doner";
const MUSTERI = "/manifest.json", PERSONEL = "/manifest-personel.json";
const beklenen = (yol) => {
  const p = yol.toLowerCase();
  return doner ? MUSTERI
    : (p === "/menu" || p.startsWith("/menu/") || p === "/mutfak-rapor" || p.startsWith("/mutfak-rapor/")) ? MUSTERI : PERSONEL;
};
const YOLLAR = doner ? ["/", "/giris", "/giderler"]
  : ["/", "/login", "/today", "/menu-mgmt", "/kitchen-display", "/reports/detail", "/menu", "/menu/abc123", "/Menu/abc123", "/mutfak-rapor"];

const TUR = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".png": "image/png", ".woff2": "font/woff2" };
const sunucu = http.createServer((req, res) => {
  const yol = decodeURIComponent(new URL(req.url, "http://x").pathname);
  let dosya = path.join(kok, yol);
  // vercel.json: dosya varsa o, yoksa her yol "/" (index.html)
  if (!dosya.startsWith(kok) || !fs.existsSync(dosya) || fs.statSync(dosya).isDirectory()) dosya = path.join(kok, "index.html");
  res.writeHead(200, { "content-type": TUR[path.extname(dosya)] || "application/octet-stream", "cache-control": "no-store" });
  fs.createReadStream(dosya).pipe(res);
});
await new Promise((r) => sunucu.listen(0, "127.0.0.1", r));
const taban = "http://127.0.0.1:" + sunucu.address().port;

// Sayfa betiklerinden ONCE kurulur. WebKit'in kuralini taklit eder: her manifest
// baglantisi islendiginde, daha once yukleyici yoksa <head>'in dogrudan cocuklari
// arasinda href'i dolu ILK rel=manifest baglantisi secilir ve kilitlenir.
const sonda = () => {
  const d = (window.__ae = { kilit: null, gunluk: [] });
  const manifestler = () => !document.head ? [] : Array.prototype.filter.call(document.head.children,
    (e) => e.tagName === "LINK" && /(^|\s)manifest(\s|$)/i.test(e.getAttribute("rel") || ""));
  const tara = (neden) => {
    const hrefler = manifestler().map((l) => l.getAttribute("href") || "");
    d.gunluk.push(neden + " [" + hrefler.join(" , ") + "]");
    if (d.kilit) return;
    const ilk = hrefler.find((h) => h);
    if (ilk) d.kilit = ilk;
  };
  new MutationObserver((kayitlar) => {
    for (const k of kayitlar) {
      const ilgili = k.type === "attributes" ? k.target.tagName === "LINK"
        : Array.prototype.some.call(k.addedNodes, (n) => n.tagName === "LINK") || Array.prototype.some.call(k.removedNodes, (n) => n.tagName === "LINK");
      if (ilgili) tara(k.type === "attributes" ? "nitelik" : "ekle/sil");
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["href", "rel", "media"] });
};

// Kurulu Chromium surumu Playwright'in bekledigiyle tutmuyorsa: CHROMIUM=/yol/chrome
const tarayici = await chromium.launch(process.env.CHROMIUM ? { executablePath: process.env.CHROMIUM } : {});
let hata = 0;
const yaz = (ok, satir) => { if (!ok) hata++; console.log((ok ? "  ok   " : "  HATA ") + satir); };

for (const paket of [false, true]) {
  console.log("\n== " + path.relative(process.cwd(), kok) + (paket ? " — paket ACIK (React calisir)" : " — paket ENGELLI (yalniz index.html)"));
  for (const yol of YOLLAR) {
    const baglam = await tarayici.newContext({ serviceWorkers: "block" });
    const sayfa = await baglam.newPage();
    await sayfa.addInitScript(sonda);
    const istenen = [];
    await sayfa.route("**/*", (rota) => {
      const u = new URL(rota.request().url());
      if (u.origin !== taban) return rota.abort();                       // fontlar, Supabase: disari cikis yok
      istenen.push(u.pathname);
      if (!paket && u.pathname.startsWith("/assets/")) return rota.abort(); // uygulama paketi engelli
      return rota.continue();
    });
    await sayfa.goto(taban + yol, { waitUntil: "domcontentloaded" });
    if (paket) await sayfa.waitForFunction(() => document.getElementById("root").childElementCount > 0, null, { timeout: 15000 })
      .catch(() => { throw new Error("Uygulama cizilmedi. Kok build icin: VITE_SUPABASE_URL=https://ornek.invalid VITE_SUPABASE_ANON_KEY=deneme npx vite build"); });
    await sayfa.waitForTimeout(paket ? 400 : 50);
    const durum = await sayfa.evaluate(() => ({
      yol: location.pathname,
      baglantilar: Array.prototype.map.call(document.querySelectorAll('link[rel="manifest"]'), (l) => l.getAttribute("href")),
      kilit: window.__ae.kilit, gunluk: window.__ae.gunluk,
      ad: (document.querySelector('meta[name="apple-mobile-web-app-title"]') || {}).content,
      kok: document.getElementById("root").childElementCount,
    }));
    const cdp = await baglam.newCDPSession(sayfa);
    const m = await cdp.send("Page.getAppManifest");
    let baslangic = null; try { baslangic = JSON.parse(m.data).start_url; } catch {}
    const b = beklenen(durum.yol);                 // paket acikken React yonlendirmis olabilir ("/" -> "/login")
    const tamam = durum.baglantilar.length === 1 && durum.baglantilar[0] === b
      && durum.kilit === beklenen(yol) && new URL(m.url).pathname === b
      && baslangic === (doner ? "/" : b === MUSTERI ? "/menu" : "/")
      && (paket ? durum.kok > 0 : durum.kok === 0);
    yaz(tamam, yol.padEnd(18) + (durum.yol !== yol ? "-> " + durum.yol + " " : "") + "sayfada=" + JSON.stringify(durum.baglantilar)
      + " safari-benzetimi=" + durum.kilit + " chromium=" + new URL(m.url).pathname + " start_url=" + baslangic
      + " ad=" + JSON.stringify(durum.ad) + (tamam ? "" : "\n         gunluk: " + durum.gunluk.join(" | ")));
    // Sayfa okunduktan sonra uygulama ici gecisle taraf degisti: Chromium yeni
    // manifest'i gorur, Safari sayfa okunurkenkini saklar (bilinen artik risk).
    if (beklenen(durum.yol) !== beklenen(yol))
      console.log("  not  " + yol + " -> " + durum.yol + ": taraf uygulama icinde degisti; Safari bu sayfada " + durum.kilit + " kullanir");
    await baglam.close();
  }
}
await tarayici.close();
sunucu.close();
console.log(hata ? "\n" + hata + " HATA" : "\nhepsi tamam");
process.exit(hata ? 1 : 0);
