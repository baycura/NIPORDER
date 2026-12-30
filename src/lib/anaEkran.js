// ANA EKRAN KISAYOLU: hangi sayfadan eklendiyse orayi acsin.
//
// Tek manifest vardi ve start_url'i "/menu" idi. Tarayici "Ana ekrana ekle"de
// bulunulan sayfayi degil manifest'teki start_url'i kaydeder; bu yuzden panel
// acikken eklenen kisayol da musteri menusunu aciyordu (sahip bildirimi, 31.12).
//
// Cozum: iki manifest. Musteri sayfalarinda /manifest.json (acilis /menu),
// personel ve yonetim sayfalarinda /manifest-personel.json (acilis "/": giris
// yapilmissa role gore ana sayfa, yapilmamissa giris ekrani). Sayfa degistikce
// <link rel="manifest"> ve iPhone'un kisayol adi guncellenir; tarayici manifest'i
// kisayol eklenirken okur.
//
// Onceden eklenmis kisayol kendi kaydini tasir: silinip panelden yeniden
// eklenmesi gerekir.
//
// /mutfak-rapor kendi girisi olan ayri bir sayfa; eski davranisinda birakildi.
import { MARKA } from "./profil.js";

export const MANIFEST_MUSTERI = "/manifest.json";
export const MANIFEST_PERSONEL = "/manifest-personel.json";

const musteriYolu = (p) => p === "/menu" || p.startsWith("/menu/") || p === "/mutfak-rapor" || p.startsWith("/mutfak-rapor/");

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
