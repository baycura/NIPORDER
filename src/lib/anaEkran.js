// ANA EKRAN KISAYOLU: hangi sayfadan eklendiyse orayi acsin.
//
// Tek manifest vardi ve start_url'i "/menu" idi. Tarayici "Ana ekrana ekle"de
// bulunulan sayfayi degil manifest'teki start_url'i kaydeder; bu yuzden panel
// acikken eklenen kisayol da musteri menusunu aciyordu (sahip bildirimi, 31.12).
//
// Cozum: iki manifest. Musteri sayfalarinda /manifest.json (acilis /menu),
// personel ve yonetim sayfalarinda /manifest-personel.json (acilis "/": giris
// yapilmissa role gore ana sayfa, yapilmamissa giris ekrani).
//
// ASIL KARAR index.html'deki "ana-ekran" satirinda, sayfa OKUNURKEN verilir.
// Safari (15.4+) sayfadaki ilk manifest baglantisini sayfa okunurken bir kez
// yukler ve o sayfa boyunca saklar; href'i sonradan degistirmek ise yaramaz.
// Ilk duzeltme yalniz buradaki React etkisine dayaniyordu, iPad'de calismadi.
// Buradaki etki (anaEkranAyarla) Chrome/Android'de uygulama ici gecisler ve
// iPhone'un kisayol adi icin kalir. Kural iki yerde de AYNI olmali:
// tests/anaEkran.test.mjs ikisini karsilastirir.
//
// Onceden eklenmis kisayol kendi kaydini tasir: silinmeli, panel sayfasi
// Safari'de once YENILENMELI (ya da yeni sekmede acilmali), sonra kisayol
// yeniden eklenmeli. Guncellemeden once acik kalan sekme eski manifest'i
// tasir; uygulama icinde sayfa degistirmek yetmez.
//
// /mutfak-rapor kendi girisi olan ayri bir sayfa; eski davranisinda birakildi.
import { MARKA } from "./profil.js";

export const MANIFEST_MUSTERI = "/manifest.json";
export const MANIFEST_PERSONEL = "/manifest-personel.json";

// Kucuk harfe cevrilir: yonlendirici buyuk/kucuk harf ayirmaz ("/Menu" da
// musteri menusunu acar); index.html'deki satir da ayni seyi yapar.
const musteriYolu = (yol) => {
  const p = yol.toLowerCase();
  return p === "/menu" || p.startsWith("/menu/") || p === "/mutfak-rapor" || p.startsWith("/mutfak-rapor/");
};

// Saf karar (test edilir).
export function manifestYolu(pathname) {
  return musteriYolu(String(pathname || "/")) ? MANIFEST_MUSTERI : MANIFEST_PERSONEL;
}

export function kisayolAdi(pathname) {
  return manifestYolu(pathname) === MANIFEST_PERSONEL ? MARKA.kisa + " Panel" : MARKA.ad;
}

export function anaEkranAyarla(pathname, doc = typeof document !== "undefined" ? document : null) {
  if (!doc) return;
  const hedef = manifestYolu(pathname);
  const link = doc.querySelector('link[rel="manifest"]');
  if (link && link.getAttribute("href") !== hedef) link.setAttribute("href", hedef);
  const ad = doc.querySelector('meta[name="apple-mobile-web-app-title"]');
  if (ad) ad.setAttribute("content", kisayolAdi(pathname));
}
