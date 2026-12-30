import test from "node:test";
import assert from "node:assert/strict";
import { manifestYolu, kisayolAdi, anaEkranAyarla, MANIFEST_MUSTERI, MANIFEST_PERSONEL } from "../src/lib/anaEkran.js";

test("musteri sayfalari musteri manifest'ini kullanir", () => {
  for (const p of ["/menu", "/menu/abc123", "/mutfak-rapor"]) assert.equal(manifestYolu(p), MANIFEST_MUSTERI, p);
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
