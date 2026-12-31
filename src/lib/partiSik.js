// ============================================================================
// PARTI "SIK" SIRASI — parti acikken Sik sekmesi / Sik seridi nasil dizilir.
// ============================================================================
// Sahibin kurali (31.12.2026): "Parti menusunde kahveler ve soguk icecekler
// daha geride, alkoller onde olsun. Sik ekraninda fici biralar, cin, Pornstar
// Martini, Green Jersey, shot, Heineken sise SABIT olsun; geri kalan icecekler
// ardindan sikliga gore degissin."
//
// Eski davranis: garsonun son 30 gunde en cok ekledigi sekiz urun + menunun
// basi. Gunduz kahve satan biri parti gecesi Sik'ta kahve goruyordu; parti
// tabletinin ("Parti Kasasi") gecmisi bos oldugu icin liste rastgeleydi.
//
// YENI SIRA, uc kademe:
//   1. SABITLER — products.parti_sabit_sira dolu olanlar, o sirayla. Yeri hic
//      oynamaz: gece yarisi el, goz bakmadan ayni yere gider. Liste Parti
//      Menusu ekranindan yonetilir; urun adi KODA YAZILMAZ.
//   2. KALANLAR, ust kategori sirasiyla — menude Alkol 1, Soguk Icecekler 2,
//      Sicak Icecekler 3. Kategori adina bakilmaz, menunun kendi sirasi
//      kullanilir (UrunSecici ve PartiKasa'daki cip/serit sirasiyla ayni).
//   3. Ayni ust kategorinin icinde SIKLIK — en cok eklenen once. Hic
//      eklenmemisler menu sirasinda (alt kategori, sonra urun sirasi) sona.
//
// Saf fonksiyon: ekran, veritabani, saat yok. Test: tests/partiSik.test.mjs.
// ============================================================================

// Urun sabit mi? null/undefined/"" sabit degil. 0 gecerli bir siradir.
export const sabitMi = (u) =>
  u != null && u.parti_sabit_sira != null && u.parti_sabit_sira !== "" && Number.isFinite(Number(u.parti_sabit_sira));

// Sabit urunler, yonetim ekraninda ve kasada ayni sirada.
export function sabitler(urunler) {
  return (urunler || [])
    .map((u, i) => ({ u, i }))
    .filter(x => sabitMi(x.u))
    .sort((a, b) => Number(a.u.parti_sabit_sira) - Number(b.u.parti_sabit_sira) || a.i - b.i)
    .map(x => x.u);
}

// urunler   : parti menusundeki urunler, menu sirasinda (products.sort_order)
// kategoriler: ekrana yuklu kategoriler ({ id, parent_id, sort_order })
// sikSira   : urun id'leri, en cok eklenenden aza. Kasa buraya MEKANIN genel
//             sirasini verir (hizliKayit.genelSikSirasi): parti tableti ortak
//             bir hesap, kendi gecmisi neredeyse bos. Genel sira okunamazsa
//             calisanin kendi sirasi (hizliKayit.sikSirasi).
export function partiSikSirala(urunler, kategoriler, sikSira) {
  const liste = urunler || [];
  const kat = new Map((kategoriler || []).map(c => [c.id, c]));
  // [ust kategori sirasi, alt kategori sirasi]. Ust kategori yuklu degilse
  // (kapatilmis) kategori kendi sirasiyla ust sayilir — UrunSecici ile ayni.
  const katSira = (id) => {
    const c = kat.get(id);
    if (!c) return [Number.MAX_SAFE_INTEGER, 0];
    const ust = c.parent_id ? kat.get(c.parent_id) : null;
    return ust ? [ust.sort_order || 0, c.sort_order || 0] : [c.sort_order || 0, 0];
  };
  const sik = new Map();
  (sikSira || []).forEach((id, i) => { if (!sik.has(id)) sik.set(id, i); });
  const sikYeri = (u) => (sik.has(u.id) ? sik.get(u.id) : Number.MAX_SAFE_INTEGER);

  const kalan = liste
    .map((u, i) => ({ u, i, k: katSira(u.category_id), s: sikYeri(u) }))
    .filter(x => !sabitMi(x.u))
    .sort((a, b) => a.k[0] - b.k[0] || a.s - b.s || a.k[1] - b.k[1] || a.i - b.i)
    .map(x => x.u);
  return [...sabitler(liste), ...kalan];
}

// PARTI "SIK" KAC URUN — listede 20, izgarada 15.
// Sahip (31.12.2026): "Tablette parti görünümünde soldan sağa 4 sütun,
// yukarıdan aşağı 5 sıra olsun." Yani liste gorunumunde (HizliSiparis) ekrana
// 20 kutu sigar; Sik da tam o kadar urun gosterir: sabitler + en cok satan
// kalanlar. Izgara gorunumunde (PartiKasa) Sik seridi 5 sutun x 3 satir = 15.
// Sabit urun bu sayidan fazlaysa hepsi gosterilir (sabit urun hic dusmez).
// Geri kalan parti urunleri "Tümü" sekmesinde ve kategori seritlerinde durur.
export const PARTI_SIK_LISTE = 20;
export const PARTI_SIK_IZGARA = 15;
export function partiSikIlk(urunler, kategoriler, sikSira, adet = PARTI_SIK_LISTE) {
  const hepsi = partiSikSirala(urunler, kategoriler, sikSira);
  return hepsi.slice(0, Math.max(Number(adet) || 0, sabitler(urunler).length));
}

// Ekrana tam `satir` sira sigsin diye kart boyu (px) — saf hesap, ekran olcumu
// disaridan gelir.
//   alan : kartlara kalan yukseklik   satir: kac sira sigacak   bosluk: sira araligi
//   enAz/enCok: kabul edilen kart boyu
// Sigmiyorsa (kart enAz'dan kucuk kalacaksa) null doner: kartlar CSS'teki
// boyunda kalir, liste kayar. Bos yer kalsa da kart enCok'tan fazla buyumez.
export function satirBoyu(alan, satir = 5, bosluk = 8, enAz = 58, enCok = 120) {
  const n = Math.floor(Number(satir) || 0);
  if (!(n > 0) || !(alan > 0)) return null;
  const boy = Math.floor((alan - (n - 1) * (Number(bosluk) || 0)) / n);
  if (!(boy >= enAz)) return null;
  return Math.min(boy, enCok);
}

// ============================================================================
// PARTI KAPALIYKEN "SIK" — ilk urunler nereden gelir (telefonda 8, yatay tablette 20)
// ============================================================================
// Eski davranis: garsonun kendi son 30 gunu + bos kalan yerler URUN LISTESININ
// BASINDAN dolduruluyordu. Listenin basi sira numarasi 0 olan urunlerdi, yani
// raf urunleri. Sahibin fotografi (31.12.2026, parti tableti, gecmisinde tek
// Cortado): "Cortado, Sarı Kantoron Sabunu, Pixel Kalp Kolye (stok 0), Katı
// Şampuan, Şort, Popcorn Bardak...". Sik ekrani sabun gosteriyordu.
//
// YENI SIRA, bes kademe (ilk `adet` tanesi gosterilir):
//   0. Mekanin BU SAAT DILIMINDE en cok satanlari        (dilimSira; asagida)
//   1. Bu calisanin kendi en cok ekledikleri            (kendiSira)
//   2. Mekanin son 30 gunde en cok satanlari            (genelSira)
//   3. Menunun kendisi: ust kategori, alt kategori, urun sirasi
//   4. Raf urunleri (stok takipli ya da Shop kategorisinde) — yalniz baska hic
//      bir sey yoksa. Stogu biten raf urunu en sonda.
// Raf urunu calisanin KENDI gecmisinde sik geciyorsa 1. kademeden girer; stogu
// bitmisse giremez (satilamayan sey "sik" degildir). Mekan siralarindan (0 ve
// 2) raf urunu GIRMEZ: yirmi kutuluk tablette tisortler icecegin yerini
// aliyordu; raf urunu barkodla ya da kendi sekmesinden eklenir.
//
// SAAT DILIMI — sahip, 31.12.2026: "Sık bölümü gündüz, akşam ve partide ayrı
// olmalı; gündüz filtre, americano, latte, cappuccino gidiyor." Son 60 gunun
// satisi: sicak icecek 19:00'a kadar onde, 20:00'den sonra alkol. Bu yuzden
// iki dilim: GUNDUZ 05:00-19:00, AKSAM 19:00-05:00 (Istanbul saati). Parti
// acikken liste zaten ayri (partiSikSirala). Dilim sirasi sunucuda sayilir
// (nip_cok_satanlar_dilim); gelmezse eski dort kademe aynen calisir.
export const SIK_DILIMLER = { gunduz: { bas: 5, bit: 19 }, aksam: { bas: 19, bit: 5 } };

// Istanbul'da gunun kacinci dakikasi -> "gunduz" | "aksam".
export function sikDilimi(dakika) {
  const s = Math.floor((((Number(dakika) || 0) % 1440) + 1440) % 1440 / 60);
  const { bas, bit } = SIK_DILIMLER.gunduz;
  return s >= bas && s < bit ? "gunduz" : "aksam";
}

export function normalSik(urunler, kategoriler, kendiSira, genelSira, adet = 8, dilimSira = null) {
  const liste = urunler || [];
  const kat = new Map((kategoriler || []).map(c => [c.id, c]));
  const katSira = (id) => {
    const c = kat.get(id);
    if (!c) return [Number.MAX_SAFE_INTEGER, 0];
    const ust = c.parent_id ? kat.get(c.parent_id) : null;
    return ust ? [ust.sort_order || 0, c.sort_order || 0] : [c.sort_order || 0, 0];
  };
  const yer = (sira) => {
    const m = new Map();
    (sira || []).forEach((id, i) => { if (!m.has(id)) m.set(id, i); });
    return m;
  };
  const kendi = yer(kendiSira), genel = yer(genelSira), dilim = yer(dilimSira);
  const raf = (u) => {
    const c = kat.get(u.category_id);
    const ust = c && c.parent_id ? kat.get(c.parent_id) : null;
    return !!u.track_stock || !!(c && c.show_in_shop) || !!(ust && ust.show_in_shop);
  };
  const bitti = (u) => !!u.track_stock && !(Number(u.retail_stock) > 0);
  const kademe = (u) => {
    if (bitti(u)) return [5, 0];
    const r = raf(u);
    if (!r && dilim.has(u.id)) return [0, dilim.get(u.id)];
    if (kendi.has(u.id)) return [1, kendi.get(u.id)];
    if (!r && genel.has(u.id)) return [2, genel.get(u.id)];
    return r ? [4, 0] : [3, 0];
  };
  return liste
    .map((u, i) => ({ u, i, t: kademe(u), k: katSira(u.category_id) }))
    .sort((a, b) => a.t[0] - b.t[0] || a.t[1] - b.t[1] || a.k[0] - b.k[0] || a.k[1] - b.k[1] || a.i - b.i)
    .slice(0, Math.max(0, adet))
    .map(x => x.u);
}

// YONETIM: sabit listesinde bir urunu yukari/asagi tasi, ekle ya da cikar;
// hangi urunun sirasinin NE olmasi gerektigini dondurur. Yalniz DEGISENLER
// doner ({ id, parti_sabit_sira }) — ekran onlari tek tek yazar.
// Sira 1'den baslar ve bosluksuzdur; boylece "en sona ekle" hep max+1 olur.
export function sabitSiraDegisiklikleri(urunler, yeniIdSirasi) {
  const eski = new Map((urunler || []).map(u => [u.id, sabitMi(u) ? Number(u.parti_sabit_sira) : null]));
  const yeni = new Map();
  (yeniIdSirasi || []).forEach((id, i) => { if (!yeni.has(id)) yeni.set(id, i + 1); });
  const fark = [];
  for (const [id, sira] of eski) {
    const hedef = yeni.has(id) ? yeni.get(id) : null;
    if (hedef !== sira) fark.push({ id, parti_sabit_sira: hedef });
  }
  return fark;
}
