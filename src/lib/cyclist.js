// CYCLIST INDIRIMI — kasada tek dokunus (sahip 28.11.2026).
//
// "Uygulama kullanmayıp sipariş veren eski müşterilerimiz için ... indirim
// sekmesine cyclist beer ve cyclist filter seçenekli, sadece bira ve filtrede
// indirim yapma tuşu."
//
// NE YAPAR: uye OLMAYAN hesabin bira / filtre kalemini UYE FIYATINA indirir.
// Uye fiyati happy_hour_rules'tan gelir ve kasadaki happy hour hesabiyla AYNI
// fonksiyonla bulunur (lib/happyHour.js); burada ayri fiyat tutulmaz. Sahip
// Happy Hour sayfasinda uye fiyatini degistirince dugme de degisir.
//
// Canli kayitlar (Ekim–Kasim 2026) ayni seyi elle yapiyordu: kasiyer tutari
// dusurup "Happy hour" / "Bisikletçi" yaziyordu (Bud 50 cl ₺280 -> ₺200,
// Filtre ₺180 -> ₺150 / Pazar sabahi ₺120). O yol indirimi hesaptaki BUTUN
// kalemlere dagitiyordu; bu yol yalniz bira / filtre kalemine yazar.
//
// HANGI SAAT: kalemin SIPARIS EDILDIGI an (created_at). Uye de fiyati
// siparis aninda alir; 20:00'de icip 23:00'te odeyen ayni fiyati gorur.
//
// HANGI URUN: o an UYE FIYATI olan urunlerden
//   beer   -> kategorisinin adinda "bira" / "beer" gecen
//   filter -> adinda "filtre" / "filter" gecen
// Uye fiyati olmayan urune (sise bira, 33 cl) dokunulmaz.
import { happyHourPrices } from "./happyHour.js";
import { sadelestir } from "./stockCount.js";

export const CYCLIST_TURLERI = [
  { tur: "beer", ad: "Cyclist Beer" },
  { tur: "filter", ad: "Cyclist Filter" },
];
const adOf = (tur) => CYCLIST_TURLERI.find(t => t.tur === tur)?.ad || null;

export function cyclistTuru(urun, kategori) {
  if (!urun) return null;
  const ad = sadelestir(urun.name), kat = sadelestir(kategori?.name);
  if (/filtre|filter/.test(ad)) return "filter";
  if (/bira|beer/.test(kat)) return "beer";
  return null;
}

const yuv = (x) => Math.round(Number(x) || 0);

// kalemler : order_items satirlari (id, product_id, product_price, final_price,
//            manual_discount, discount_note, quantity, odenen_adet, is_treat, created_at)
// urunler  : { [id]: urun }   kategoriler : { [id]: kategori }   kurallar : happy_hour_rules
// Doner: { beer: {...}, filter: {...} } — her biri:
//   uygulanabilir : [{ id, indirim, adet }]  simdi yazilabilecek kalemler (adet basina TL)
//   toplam        : bu dokunusla hesaptan dusecek TL
//   uygulanmis    : [{ id, indirim, adet }]  bu adla zaten indirimli kalemler (geri alinabilir)
//   uygulanmisToplam
export function cyclistHesap(kalemler, urunler, kategoriler, kurallar) {
  const sonuc = {};
  CYCLIST_TURLERI.forEach(t => { sonuc[t.tur] = { ad: t.ad, uygulanabilir: [], toplam: 0, uygulanmis: [], uygulanmisToplam: 0 }; });
  (kalemler || []).forEach(k => {
    const urun = urunler?.[k.product_id];
    const tur = cyclistTuru(urun, kategoriler?.[urun?.category_id]);
    if (!tur) return;
    const adet = Number(k.quantity) || 0;
    // Ikram ve bir adedi bile odenmis kalem degismez (sunucu da atlar).
    if (k.is_treat || adet <= 0 || Number(k.odenen_adet) > 0) return;
    const h = sonuc[tur];
    const final = yuv(k.final_price), elle = yuv(k.manual_discount);
    if (elle > 0 && k.discount_note === adOf(tur)) {
      h.uygulanmis.push({ id: k.id, indirim: elle, adet });
      h.uygulanmisToplam += elle * adet;
      return;
    }
    if (final <= 0) return;
    const zaman = k.created_at ? new Date(k.created_at) : new Date();
    const uye = happyHourPrices([urun], kurallar || [], zaman)[urun.id];
    if (uye == null || !Number.isFinite(Number(uye))) return;
    const liste = yuv(k.product_price) || yuv(urun.price);
    const taban = final + elle;               // indirimsiz, siparis anindaki fiyat
    // Liste fiyatinin ALTINDA acilmis kalem zaten ozel fiyat almis (uye,
    // happy hour, kampanya): ikinci kez indirilmez.
    if (liste <= 0 || taban < liste) return;
    // Secenek farki (taban − liste) korunur; uye fiyati yalniz urunun kendisine.
    const yeniFinal = Math.max(0, yuv(uye) + (taban - liste));
    if (yeniFinal >= final) return;           // elle verilmis indirim daha buyuk
    const indirim = taban - yeniFinal;
    h.uygulanabilir.push({ id: k.id, indirim, adet });
    h.toplam += (final - yeniFinal) * adet;
  });
  return sonuc;
}
