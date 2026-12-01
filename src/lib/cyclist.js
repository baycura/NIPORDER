// CYCLIST INDIRIMI — kasada tek dokunus (sahip 28.11 ve 01.12.2026).
//
// "Uygulama kullanmayıp sipariş veren eski müşterilerimiz için ... indirim
// sekmesine cyclist beer ve cyclist filter seçenekli, sadece bira ve filtrede
// indirim yapma tuşu." — "Cyclist birayı 150'ye, filtreyi 120'ye içiyor."
// — "Bu indirimi kimse görmeyecek; sadece kasadaki kasiyer hızlı ödeme
// alırken kısayol tuşu olacak."
//
// NE YAPAR: Odeme al penceresinde kasiyer dokunur; hesaptaki bira / filtre
// kalemi SABIT Cyclist fiyatina iner. Musteri menusunde, sipariste, fiste bu
// dugme yoktur. Fiyat saatten bagimsizdir.
//
// Canli kayitlar (Ekim–Kasim 2026) ayni seyi elle yapiyordu: kasiyer tutari
// dusurup "Happy hour" / "Bisikletçi" yaziyordu. O yol indirimi hesaptaki
// BUTUN kalemlere dagitiyordu; bu yol yalniz bira / filtre kalemine yazar.
//
// HANGI URUN: uye fiyati tanimli urunler (Happy Hour sayfasindaki etkin bir
// kuralda ya da urunun kendi happy hour alaninda fiyati olan; saat onemli
// degil). 01.12.2026 itibariyla: Bud Fıçı 50 cl ve Filtre Kahve.
//   beer   -> kategorisinin adinda "bira" / "beer" gecen
//   filter -> adinda "filtre" / "filter" gecen
// Uye fiyati tanimsiz urune (sise bira, 33 cl, Specialty Filter) dokunulmaz.
//
// YENI FIYAT = Cyclist fiyati + secilmis seceneklerin fiyat farki.
//
// DOKUNULMAYAN KALEM: baska nedenle elle indirim almis kalem (kasiyerin ya da
// garsonun verdigi indirim silinmesin), ikram, bir adedi bile odenmis kalem,
// zaten Cyclist fiyatinda ya da daha ucuz olan kalem (uye, kampanya).
import { optionMod } from "./productOptions.js";
import { sadelestir } from "./stockCount.js";

// Fiyatlar sahibin karari (01.12.2026). Degisirse yalniz burasi degisir.
export const CYCLIST_TURLERI = [
  { tur: "beer", ad: "Cyclist Beer", fiyat: 150 },
  { tur: "filter", ad: "Cyclist Filter", fiyat: 120 },
];
const turOf = (tur) => CYCLIST_TURLERI.find(t => t.tur === tur) || null;

export function cyclistTuru(urun, kategori) {
  if (!urun) return null;
  const ad = sadelestir(urun.name), kat = sadelestir(kategori?.name);
  if (/filtre|filter/.test(ad)) return "filter";
  if (/bira|beer/.test(kat)) return "beer";
  return null;
}

// Urunun herhangi bir saatte uye fiyati var mi (etkin kural ya da urun alani).
export function uyeFiyatliMi(urun, kurallar) {
  if (!urun?.id) return false;
  const kuralda = (kurallar || []).some(r => {
    const v = r?.product_overrides?.[urun.id];
    return v != null && v !== "" && Number.isFinite(Number(v));
  });
  const alanda = !!urun.hh_enabled && urun.hh_price != null && urun.hh_price !== "";
  return kuralda || alanda;
}

const yuv = (x) => Math.round(Number(x) || 0);

// kalemler : order_items satirlari (id, product_id, final_price, manual_discount,
//            discount_note, quantity, odenen_adet, is_treat, selected_options)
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
    const h = sonuc[tur], t = turOf(tur);
    const final = yuv(k.final_price), elle = yuv(k.manual_discount);
    if (elle > 0) {
      if (k.discount_note === t.ad) {
        h.uygulanmis.push({ id: k.id, indirim: elle, adet });
        h.uygulanmisToplam += elle * adet;
      }
      // Baska nedenle verilmis indirim oldugu gibi kalir (sunucu da dokunmaz).
      return;
    }
    if (final <= 0 || !uyeFiyatliMi(urun, kurallar)) return;
    const yeniFinal = Math.max(0, Math.round(t.fiyat + optionMod(urun, k.selected_options)));
    // Kalem zaten Cyclist fiyatinda ya da daha ucuz (uye, kampanya, ozel fiyat).
    if (yeniFinal >= final) return;
    h.uygulanabilir.push({ id: k.id, indirim: final - yeniFinal, adet });
    h.toplam += (final - yeniFinal) * adet;
  });
  return sonuc;
}
