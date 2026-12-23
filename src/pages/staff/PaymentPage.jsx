import { useEffect, useState, useRef } from "react";
import { uyar } from "../../lib/uyar.js";
import { useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import Ikon from "../../components/Ikon.jsx";
import SayiGirisi from "../../components/SayiGirisi.jsx";
import { ozellik } from "../../lib/profil.js";
import { BorclularPaneli } from "../../components/BorcTahsil.jsx";
import { tl } from "../../lib/para.js";
import { telefonNormalize } from "../../lib/telefon.js";
import KasaSayKarti from "../../components/KasaSayKarti.jsx";
import { IptalPenceresi, IkramKapatPenceresi } from "../../components/HesapDuzelt.jsx";
import Bildirim from "../../components/Bildirim.jsx";
import { useCanliYenile } from "../../lib/canliYenile.js";
import { cyclistHesap, CYCLIST_TURLERI } from "../../lib/cyclist.js";

// BOLUNMUS ODEME — kasadan gelen ihtiyac (20.09.2026):
// "Masaya kalabalik oturup siparis veriyorlar, sonra ayri ayri odemek
//  istiyorlar; kimisi oturmaya devam ediyor, kimisi gidiyor."
// Sahip karari: bolme KALEM SECEREK ("kim ne yedi"). Sunucu tarafi
// nip_odeme_al'in p_kalemler parametresi (20260920_bolunmus_odeme.sql).
const BOL = ozellik("bolunmusOdeme");
const misafirEtiketi = ad => /^misafir(?:\s*#?\s*\d+)?$/i.test((ad || "").trim());

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

// Hesabin ne kadar suredir acik oldugu. 12 saati gecen hesap "unutulmus" sayilir.
const BAYAT_SAAT = 12;
const saatFarki = (iso) => {
  const dk = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  if (dk < 60) return dk + " dk önce açıldı";
  const sa = Math.floor(dk / 60);
  if (sa < 24) return sa + " saat önce açıldı";
  return Math.floor(sa / 24) + " gün önce açıldı";
};
const bayatMi = (iso) => (Date.now() - new Date(iso).getTime()) > BAYAT_SAAT * 3600 * 1000;

// Masasiz, adi yazilmis ve bir gunden uzun acik hesap fiilen veresiyedir ama
// borc defterinde gorunmez (canli: Ilya 28 gun, Devo 14 gun). "Misafir N"
// parti hesabidir, veresiye degil.
const veresiyeMi = (o) => !o.table_id && !!o.customer_name && !/^misafir\b/i.test(o.customer_name.trim())
  && Number(o.total || 0) > 0 && (Date.now() - new Date(o.created_at).getTime()) > 24 * 3600 * 1000;

export default function PaymentPage() {
  const { staffUser } = useAuth();
  const [orders, setOrders] = useState([]);
  const [tables, setTables] = useState({});
  const [loading, setLoading] = useState(true);
  // Liste cekilemedi: bos liste "bekleyen hesap yok" demek DEGIL. Eski liste
  // ekranda kalir, ustte uyari seridi cikar.
  const [yukHata, setYukHata] = useState(false);
  const [modal, setModal] = useState(null);
  // Kart varsayilan: parti saatinde odemelerin %86'si (120/140) kart, gun
  // genelinde de kart basta. Varsayilan "cash" iken her tahsilatta bir fazla
  // dokunus gerekiyordu.
  const [method, setMethod] = useState("card");
  const [amount, setAmount] = useState("");
  // Tutar kilidi: hesap toplamindan farkli tutar ancak gerekceyle gecer.
  // Canli olcum: ciro (orders.total) ile kasa (payments.amount) tum zamanlarda
  // TL 5.370 ayrismis, 19 siparis. Atomik RPC odeme kaydinin KAYBOLMASINI
  // cozdu ama tutar alani serbest kaldigi icin bu sinif devam ediyordu.
  const [farkNedeni, setFarkNedeni] = useState("");
  // Farkin NE oldugu: 'indirim' hesabi gercekten dusurur (kalemlere dagitilir,
  // orders.total odenen olur); 'eksik'/'bahsis'/'diger' hesabi dokunmaz, yalniz
  // not duser. Canli veride notlarin cogu indirimdi ama "Euro alindi",
  // "210t odendi" gibi indirim OLMAYANLAR da vardi — ayrim kasiyerden alinir.
  const [farkTuru, setFarkTuru] = useState(null);
  const [customerId, setCustomerId] = useState(null);
  // Uyesiz borc: bazi komsular uye degil ama hesabi borca yaziliyor. Ad yeter;
  // telefon istege bagli. Satir customers'a provider 'kasa' ile girer.
  const [yeniKisi, setYeniKisi] = useState(null); // null | {ad, tel}
  const [yeniBusy, setYeniBusy] = useState(false);
  const [customerSearch, setCustomerSearch] = useState("");
  const [uyeAcik, setUyeAcik] = useState(false); // nakit/kartta uye secici kapali baslar
  const [customers, setCustomers] = useState([]);
  const [busy, setBusy] = useState(false);
  // Bolunmus odeme: listedeki her hesabin kalani ve kac odeme alindigi
  const [bolum, setBolum] = useState({});   // { order_id: {kalan, odemeSayisi} }
  // Acik penceredeki hesabin kalemleri ve kasiyerin sectikleri
  const [kalemler, setKalemler] = useState([]);
  const [bolmeModu, setBolmeModu] = useState(false);
  const [kalemHata, setKalemHata] = useState(false);
  const [secim, setSecim] = useState({});   // { order_item_id: adet }
  // CYCLIST INDIRIMI (sahip 28.11 / 01.12): kasiyerin kisayolu. Hesaptaki bira /
  // filtre kalemini tek dokunusla sabit Cyclist fiyatina indirir (bira 150,
  // filtre 120). Urun, kategori ve uye fiyati kurallari bir kez okunur; hesap
  // lib/cyclist.js icinde. Musteri bu dugmeyi hicbir yerde gormez.
  const [cyc, setCyc] = useState({ urunler: {}, kategoriler: {}, kurallar: [] });
  const [cycBusy, setCycBusy] = useState(false);
  const cycSonAn = useRef({});  // { tur: son yazimin bittigi an (ms) } — tur basina
  // Acik odeme penceresinin hesabi. Ag cevabi geldiginde pencere degismisse
  // (Vazgeç + baska masa) eski cevap yeni pencereye yazilmaz.
  const acikHesap = useRef(null);
  useEffect(() => { acikHesap.current = modal?.id || null; }, [modal]);
  // Borclular: tahsilat kasada alinir (20261013_borc_tahsilat.sql).
  const [bildirim, setBildirim] = useState(null);   // { metin, id } — kisa yazi
  const [acikKaldi, setAcikKaldi] = useState(null); // { ad, alinan, kalan } — kalici serit
  const [borclular, setBorclular] = useState([]);
  const [borcHata, setBorcHata] = useState(false);
  const [borcPaneli, setBorcPaneli] = useState(false);
  // Hata bos liste sayilmaz: "kimsenin borcu yok" yazip borclu musteriye
  // yanlis bilgi verdirmesin.
  const borclulariYukle = () => supabase.rpc("nip_borclular")
    .then(({ data, error }) => {
      setBorcHata(!!error);
      if (!error) setBorclular(Array.isArray(data) ? data : []);
    });
  const borcAcik = borclular.filter(b => Number(b.bakiye) > 0.005);

  // Cyclist indirimi icin urun / kategori / uye fiyati kurallari. Hata sessiz:
  // dugmeler cikmaz, tahsilat eskisi gibi calisir. Kurallar yalniz "bu urunun
  // uye fiyati var mi" sorusu icin okunur (Siparis ekraniyla ayni sorgu).
  const cyclistYukle = () => Promise.all([
    supabase.from("products").select("id, name, price, category_id, options_config, hh_enabled, hh_price"),
    supabase.from("categories").select("id, name"),
    supabase.from("happy_hour_rules").select("*").eq("is_active", true),
  ]).then(([u, k, r]) => {
    if (u.error || k.error || r.error) return;
    const es = (liste) => Object.fromEntries((liste || []).map(x => [x.id, x]));
    setCyc({ urunler: es(u.data), kategoriler: es(k.data), kurallar: r.data || [] });
  }).catch(() => {});

  // sessiz: arka planda tazeleme (useCanliYenile). "Yukleniyor" ekrani acik
  // odeme penceresini de kapatirdi; sessiz turda gosterilmez ve ag hatasinda
  // eski liste kalir. Uye listesi ve borclular yalniz tam yuklemede cekilir.
  // Yalniz en son baslayan yukleme ekrana yazar.
  const yuklemeNo = useRef(0);
  const load = async (sessiz = false) => {
    const no = ++yuklemeNo.current;
    if (!sessiz) { setLoading(true); borclulariYukle(); cyclistYukle(); }
    const [{data: ords, error: hesapHata}, {data: tabs, error: masaHata}, custRes] = await Promise.all([
      supabase.from("orders").select("id, table_id, customer_name, customer_id, use_points, staff_id, total, status, created_at, origin_store_id, stores:origin_store_id(slug, name)").in("origin_store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"]).in("status", ["open","sent","preparing","ready"]).order("created_at", { ascending: false }),
      supabase.from("cafe_tables").select("id, name").in("store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"]),
      sessiz ? null : supabase.from("customers").select("id, name, phone, points, outstanding_balance").order("name"),
    ]);
    if (no !== yuklemeNo.current) return;
    if (hesapHata || masaHata) {
      // Uye listesi ayri sorgu: geldiyse kaybolmasin (borc icin kisi secimi).
      if (custRes?.data) setCustomers(custRes.data);
      setYukHata(true); setLoading(false); return;
    }
    setYukHata(false);
    const tabMap = {};
    (tabs || []).forEach(t => { tabMap[t.id] = t.name; });
    setTables(tabMap);
    setOrders(ords || []);
    if (custRes) setCustomers(custRes.data || []);
    setLoading(false);

    // Kalan tutarlar TEK sorguda: her hesap icin ayri RPC cagirmak 20 masali
    // aksamda 20 gidis-donus ederdi. Hesap sunucudakiyle ayni (nip_kalan_tutar):
    // odenmemis kalemlerin toplami.
    if (BOL && (ords || []).length) {
      const ids = ords.map(o => o.id);
      const [{ data: its }, { data: pays }] = await Promise.all([
        supabase.from("order_items").select("order_id, final_price, quantity, odenen_adet").in("order_id", ids),
        supabase.from("payments").select("order_id").in("order_id", ids),
      ]);
      if (no !== yuklemeNo.current) return;
      const m = {};
      for (const id of ids) m[id] = { kalan: 0, odemeSayisi: 0, acikKalem: 0 };
      for (const i of its || []) {
        const kalanAdet = Math.max(0, Number(i.quantity || 0) - Number(i.odenen_adet || 0));
        if (m[i.order_id]) {
          m[i.order_id].kalan += Number(i.final_price || 0) * kalanAdet;
          if (kalanAdet > 0) m[i.order_id].acikKalem += 1;
        }
      }
      for (const p of pays || []) if (m[p.order_id]) m[p.order_id].odemeSayisi += 1;
      setBolum(m);
    }
  };
  useEffect(() => { load(); }, []);
  useCanliYenile("kasa-canli", () => load(true));

  // Unutulmus hesap: gun icinde kapatilmayip ekranda kalan siparis. Odeme
  // alinmadigi icin "tahsil et" yanlis olur; kasa gecmisine sahte ciro yazmasin
  // diye iptal ediyoruz. Silmiyoruz — kalemler ve saat kaydi duruyor.
  // Iptal nedeni zorunlu (20261013_hesap_duzeltme.sql): neden penceresi acilir.
  const [iptalHesap, setIptalHesap] = useState(null);
  // ₺0 hesap (urunlerin hepsi ikram): "Tahsil Et" yerine "İkram kapat".
  const [ikramHesap, setIkramHesap] = useState(null);
  const cancelOrder = (o) => setIptalHesap(o);

  // {points, name, borc} — modal acilinca cekilir. Borcu olan kisi puan
  // HARCAYAMAZ (20261013_borc_puan.sql); dugme gizlenir, sunucu da reddeder.
  const [memberPts, setMemberPts] = useState(null);
  const uyeOf = (c) => c ? { name: c.name, points: Number(c.points || 0), borc: Number(c.outstanding_balance || 0) } : null;
  const [usePoints, setUsePoints] = useState(false);
  // yontem: "Borca aktar" pencereyi Borc secili acar. Varsayilan kart
  // (20261002 karari); eskiden burada "cash" yaziliyordu ve useState'teki
  // kart varsayilanini her pencerede eziyordu.
  const KALEM_ALANLARI = "id, product_id, product_name, variant_name, product_price, final_price, manual_discount, discount_note, quantity, odenen_adet, is_treat, selected_options, created_at";
  const kalemleriOku = (orderId) => supabase.from("order_items").select(KALEM_ALANLARI)
    .eq("order_id", orderId).order("created_at")
    .then(({ data, error }) => (error ? null : (data || [])));

  const openPay = (o, yontem = "card") => {
    // Tutar kutusu KALAN ile acilir: yarim odenmis masada tam tutari istemek
    // kasiyerin en kolay yaptigi hata olurdu.
    const kalan = BOL && bolum[o.id] ? bolum[o.id].kalan : null;
    setKalemler([]); setSecim({}); setKalemHata(false);
    setBolmeModu(BOL && yontem === "split");
    // Kalemler her zaman okunur: bolunmus odeme kapali olsa da Cyclist
    // indirimi kalemlere bakar. Bolme arayuzu yine BOL'a baglidir.
    // Cevap geldiginde pencere hala bu hesapsa yazilir (hizli masa degisimi).
    acikHesap.current = o.id;
    kalemleriOku(o.id).then(liste => {
      if (acikHesap.current !== o.id) return;
      if (liste?.length) setKalemler(liste);
      else setKalemHata(true);
    });
    setModal(o); setMethod(yontem === "split" ? "card" : yontem);
    setAmount(String(kalan != null && kalan > 0 ? Math.round(kalan) : (o.total || 0)));
    // Borca aktarirken kisi aramasi hesabin adiyla baslar: kisi kayitliysa
    // tek dokunusla secilir, degilse "+ Yeni kisi" adi hazir getirir.
    setCustomerId(null); setCustomerSearch(yontem === "debt" && !misafirEtiketi(o.customer_name) ? (o.customer_name || "") : ""); setUyeAcik(false);
    setUsePoints(yontem === "card" && !!o.use_points); setMemberPts(null); setFarkNedeni(""); setFarkTuru(null);
    setYeniKisi(null);
    // Uyeye bagli siparis: cuzdan bakiyesi gosterilir, kasiyer puanla kapatabilir
    if (o.customer_id) {
      supabase.from("customers").select("name, points, outstanding_balance").eq("id", o.customer_id).maybeSingle()
        .then(({ data }) => { if (acikHesap.current === o.id) setMemberPts(uyeOf(data)); });
    }
  };

  // Siparise bagli uye. QR'dan uye olarak acildiysa modal.customer_id dolu gelir
  // ve kasiyer degistiremez; degilse kasiyer tahsilat aninda secebilir.
  const uyeId = modal?.customer_id || customerId;
  const uyeKilitli = !!modal?.customer_id;

  // ---- BOLUNMUS ODEME ----------------------------------------------------
  const kalanAdet = (k) => Math.max(0, Number(k.quantity || 0) - Number(k.odenen_adet || 0));
  const secilenAdet = (k) => Number(secim[k.id] || 0);
  // Kalemin uzerine dokunmak: hic secili degilse TAMAMINI sec (en sik hal),
  // seciliyse birak. Adet ayari icin satirdaki −/+ var.
  // ₺0'LIK SATIR (ikram, %100 indirim) SECILMEZ: odenecek para yok. Secilirse
  // sunucu satiri "0 TL ile odendi" diye isaretler; ikram raporu ve "ikram
  // olarak kapat" penceresi bu adedi farkli sayardi (inceleme 12.11).
  const ucretsiz = (k) => !(Number(k.final_price) > 0);
  const kalemTikla = (k) => setSecim(s => {
    if (ucretsiz(k) || cycBusy || busy) return s;
    const y = { ...s };
    if (y[k.id]) delete y[k.id]; else y[k.id] = kalanAdet(k);
    return y;
  });
  const adetSec = (k, adet) => setSecim(s => {
    if (ucretsiz(k) || cycBusy || busy) return s;
    const yeni = Math.min(kalanAdet(k), Math.max(0, adet));
    const y = { ...s };
    if (yeni <= 0) delete y[k.id]; else y[k.id] = yeni;
    return y;
  });
  const secimListesi = kalemler.filter(k => secim[k.id] > 0)
    .map(k => ({ id: k.id, adet: secim[k.id] }));
  const secilenTL = kalemler.reduce((t, k) => t + Number(k.final_price || 0) * secilenAdet(k), 0);
  const odenmemisTL = kalemler.reduce((t, k) => t + Number(k.final_price || 0) * kalanAdet(k), 0);
  const odenenTLOnce = kalemler.reduce(
    (t, k) => t + Number(k.final_price || 0) * Number(k.odenen_adet || 0), 0);
  const bolunmus = BOL && kalemler.length > 0 && odenenTLOnce > 0.005;
  // Bu odemeden SONRA kalan: hesap kapanacak mi onu soyler.
  const kalacakTL = secimListesi.length ? odenmemisTL - secilenTL : 0;
  const kismiOlacak = BOL && secimListesi.length > 0 && kalacakTL > 0.005;
  const secimGerekli = bolmeModu && !secimListesi.length;
  const kalemBekle = BOL && (bolmeModu || method === "debt") && !kalemler.length;

  // Beklenen tutar sunucudaki kuralla BIREBIR ayni olmali (nip_odeme_al):
  // kalem secildiyse secilenler, hesap zaten bolunmusse kalan, yoksa toplam.
  const beklenenTL = secimListesi.length ? secilenTL
                   : bolunmus            ? odenmemisTL
                   : Number(modal?.total || 0);

  // Fark tespiti sunucudaki kuralla BIREBIR ayni olmali, yoksa ekran "tamam"
  // derken sunucu reddeder: karsilastirma hesap toplamiyla (puan dusumuyle
  // degil), puanli odemede kural atlanir.
  const farkTutari = modal ? Number(amount || 0) - beklenenTL : 0;
  const farkVar = !!modal && Number(amount || 0) > 0
                  && !(usePoints && uyeId)
                  && Math.abs(farkTutari) > 0.005;
  // Tur secenekleri farkin yonune bagli; secim yonle uyusmuyorsa (tutar
  // degistirildi) ilk secenek varsayilir — sunucu da ayni varsayimi yapar.
  // Bolunmus hesapta INDIRIM YOK: dagitim tabani tum kalemler oldugu icin
  // once tam fiyattan odeyenin kalemi de geriye donuk ucuzlardi. Sunucu da
  // reddediyor; secenegi hic gostermiyoruz ki kasiyer duvara toslamasin.
  const farkTurleri = farkTutari < 0
    ? (kismiOlacak || bolunmus
        ? [["eksik", "Eksik tahsilat / diğer"]]
        : [["indirim", "İndirim"], ["eksik", "Eksik tahsilat / diğer"]])
    : [["bahsis", "Bahşiş"], ["diger", "Diğer"]];
  const farkTuruEtkin = farkTurleri.some(([k]) => k === farkTuru) ? farkTuru : farkTurleri[0][0];
  const farkMutlak = Math.abs(Math.round(farkTutari));
  const hesapTL = Math.round(beklenenTL);
  const odenenTL = Math.round(Number(amount || 0));
  const farkOnizleme = farkTuruEtkin === "indirim"
    ? `Hesap ₺${hesapTL} → ₺${odenenTL} yazılacak · −₺${farkMutlak} indirim (ürünlere dağıtılır)`
    : farkTuruEtkin === "eksik"
      ? `Hesap ₺${hesapTL} kalır, ₺${farkMutlak} açık not düşülür`
      : farkTuruEtkin === "bahsis"
        ? `Hesap ₺${hesapTL}, ₺${farkMutlak} bahşiş`
        : `Hesap ₺${hesapTL} kalır, ₺${farkMutlak} fark not düşülür`;
  const farkHizliNedenler = {
    indirim: ["Happy hour", "Komşu", "Hasar", "Pazarlık"],
    eksik:   ["Eksik tahsilat", "Kur farkı"],
    bahsis:  ["Bahşiş", "Üstü kalsın"],
    diger:   ["Kur farkı", "Yuvarlama"],
  }[farkTuruEtkin] || [];

  // Kalem secimi degisince tutar kutusu kendiliginden dolar. Kasiyer isterse
  // uzerine yazar (bahsis); sunucu secilenin ALTINA inmeyi reddeder.
  useEffect(() => {
    if (!BOL || !modal) return;
    if (secimListesi.length) setAmount(String(Math.round(secilenTL * 100) / 100));
    else if (!usePoints && kalemler.length) setAmount(String(Math.round(beklenenTL * 100) / 100));
  }, [JSON.stringify(secim), kalemler.length]);

  // Kasada secilen uyenin puani da cekilir ki "puanla ode" onun icin de calissin.
  const secUye = (id) => {
    const yeni = customerId === id ? null : id;
    setCustomerId(yeni);
    if (!yeni) { setMemberPts(null); setUsePoints(false); return; }
    const c = customers.find(x => x.id === yeni);
    setMemberPts(uyeOf(c));
  };
  // Yeni acilan ya da telefondan bulunan kisiyi listeye koyup dogrudan secer
  // (secUye toggle'dir; burada "kaldir" anlami istenmez).
  const kisiSecDirekt = (row) => {
    setCustomers(prev => prev.some(c => c.id === row.id) ? prev : [...prev, row].sort((a, b) => String(a.name).localeCompare(String(b.name), "tr")));
    setCustomerId(row.id);
    setMemberPts(uyeOf(row));
    setYeniKisi(null); setCustomerSearch("");
  };

  const yeniKisiAc = () => {
    // Arama kutusuna yazilan sey forma tasinir: ad ise ad, tam bir numara ise
    // telefon. "Son 4 hane" araması telefon sanilip kaydedilmesin.
    const q = customerSearch.trim();
    const rakam = q.replace(/\D/g, "");
    const numaraMi = rakam && rakam.length === q.replace(/[\s+()-]/g, "").length;
    setYeniKisi(numaraMi ? { ad: "", tel: rakam.length >= 10 ? q : "" } : { ad: q, tel: "" });
  };

  const kisiEkle = async () => {
    if (yeniBusy || !yeniKisi) return;
    const ad = yeniKisi.ad.trim();
    const tel = telefonNormalize(yeniKisi.tel);
    if (ad.length < 2) { uyar("Ad gir (en az 2 harf)"); return; }
    if (misafirEtiketi(ad)) { uyar("Borç kaydı için kişinin adını yaz."); return; }
    if (tel && tel.replace(/\D/g, "").length < 10) { uyar("Telefon eksik görünüyor — boş bırak ya da tam numarayı yaz"); return; }
    setYeniBusy(true);
    const { data, error } = await supabase.from("customers")
      .insert({ name: ad, phone: tel || null, provider: "kasa", store_id: staffUser?.store_ids?.[0] })
      .select("id, name, phone, points, outstanding_balance").single();
    if (error) {
      // Telefon UNIQUE: numara zaten kayitliysa yeni satir yerine o kisi secilir.
      if (error.code === "23505" && tel) {
        const { data: mevcut } = await supabase.from("customers")
          .select("id, name, phone, points, outstanding_balance").eq("phone", tel).maybeSingle();
        setYeniBusy(false);
        if (mevcut) { kisiSecDirekt(mevcut); uyar("Bu numara zaten kayıtlı: " + mevcut.name); return; }
      } else {
        setYeniBusy(false);
      }
      uyar("Kişi eklenemedi: " + error.message);
      return;
    }
    setYeniBusy(false);
    kisiSecDirekt(data);
  };

  // Puan onizlemesi: dusum sunucuda (tetikleyici) yapilir, bu yalnizca kasiyerin
  // musteriden isteyecegi NAKIT tutari gosterir.
  const ptsCover = (o) => Math.min(Number(memberPts?.points || 0), Math.floor(Number(o?.total || 0)));

  // Siparis ekranindaki "Odeme Al" butonundan gelindi: ?order=<id> ile modali direkt ac
  const [searchParams] = useSearchParams();
  const autoOpened = useRef(false);
  useEffect(() => {
    const oid = searchParams.get("order");
    if (!oid || autoOpened.current || !orders.length) return;
    const o = orders.find(x => x.id === oid);
    if (o) {
      const istek = searchParams.get("method");
      autoOpened.current = true;
      openPay(o, istek === "debt" || (BOL && istek === "split") ? istek : "card");
    }
  }, [orders, searchParams]);

  // Puan anahtari acilip kapandiginda odenecek tutar yeniden hesaplanir.
  useEffect(() => {
    if (!modal) return;
    const kalan = usePoints ? Math.max(0, Number(modal.total || 0) - ptsCover(modal)) : Math.round(beklenenTL * 100) / 100;
    setAmount(String(kalan));
  }, [usePoints]);

  // Borçta veya kısmi ödemede puan düşülmez.
  useEffect(() => {
    if ((method === "debt" || kismiOlacak || bolunmus) && usePoints) setUsePoints(false);
  }, [method, kismiOlacak, bolunmus, usePoints]);

  // Bakiye modal acildiktan sonra gelirse ya da kasada uye secilirse tutar
  // YALNIZCA puan kullaniliyorken guncellenir. Aksi halde kasiyerin elle
  // yazdigi tutar, uye secildigi anda sessizce siparis toplamina donerdi.
  useEffect(() => {
    // Musteri QR'dan "puanla ode" isaretlemis olabilir; borcu varsa kapatilir.
    if (memberPts?.borc > 0.005 && usePoints) { setUsePoints(false); return; }
    if (!modal || !usePoints) return;
    setAmount(String(Math.max(0, Number(modal.total || 0) - ptsCover(modal))));
  }, [memberPts]);

  // Cyclist yazimindan sonra tutar kutusu. Bir sonraki cizimde, GUNCEL
  // degerlerle hesaplanir (puan anahtari, uye puani, secim, yeni toplam):
  // istek surerken degisen bir deger eski haliyle yazilmasin (inceleme 01.12).
  // Kural yukaridaki ikisiyle ayni: secim varsa secilen, bolunmusse kalan,
  // yoksa toplam (puan kullaniliyorsa puan dusulur).
  const [cycTazeTik, setCycTazeTik] = useState(0);
  useEffect(() => {
    if (!cycTazeTik || !modal) return;
    let hedef;
    if (BOL && secimListesi.length) hedef = secilenTL;
    else if (bolunmus) hedef = odenmemisTL;
    else hedef = usePoints ? Math.max(0, Number(modal.total || 0) - ptsCover(modal)) : Number(modal.total || 0);
    setAmount(String(Math.round(hedef)));
    setFarkNedeni(""); setFarkTuru(null);
  }, [cycTazeTik]);

  // Tahsilat TEK islemde: nip_odeme_al payments satirini, siparis kapatmayi ve
  // borc bakiyesini ayni transaction'da yazar. Eskiden bunlar iki ayri istekti
  // ve ilki dusunce siparis kapaniyor ama tahsilat kaydi yazilmiyordu — canli
  // veride 6 siparis boyle olusmus. Fonksiyon siparisi de kilitliyor, ayni
  // hesap iki kez tahsil edilemiyor.
  const completePayment = async () => {
    if (busy || cycBusy || kalemBekle || secimGerekli) return;
    const amt = Number(amount);
    // Puan tum tutari karsiliyorsa nakit 0 olabilir
    if ((!amt || amt <= 0) && !(usePoints && ptsCover(modal) >= Number(modal.total || 0))) { uyar("Geçerli tutar gir"); return; }
    if (method === "debt" && !uyeId) { uyar("Borç için kişi seç — üye olması gerekmez, ad yeter"); return; }
    if (farkVar && farkNedeni.trim().length < 2) {
      uyar("Girilen tutar hesaptan farklı — nedenini yaz (bahşiş, indirim, eksik tahsilat…)");
      return;
    }

    setBusy(true);
    const { data, error } = await supabase.rpc("nip_odeme_al", {
      p_order_id: modal.id,
      p_method: method,
      p_amount: amt > 0 ? amt : 0,
      p_customer_id: customerId || null,
      p_use_points: !!(usePoints && uyeId),
      p_fark_nedeni: farkVar ? farkNedeni.trim() : null,
      p_fark_turu: farkVar ? farkTuruEtkin : null,
      // Kalem secilmediyse null gonderilir: sunucu bugunku yolu izler
      // (kalan ne ise hepsi tahsil edilir, hesap kapanir).
      p_kalemler: secimListesi.length ? secimListesi : null,
    });
    setBusy(false);
    if (error) { uyar("Tahsilat yapılamadı: " + error.message); return; }

    const sonuc = Array.isArray(data) ? data[0] : data;
    // Indirimde hesap odenen tutara iner; puan da o tutardan hesaplanir.
    const indirimli = farkVar && farkTuruEtkin === "indirim";
    const hesap = indirimli ? amt : Number(modal.total || 0);
    const indirimNotu = indirimli ? ` · ₺${farkMutlak} indirim` : "";
    // Onay "Tamam" penceresi DEGIL, kisa yazi (components/Bildirim). Pencere
    // her tahsilatta bir dokunus daha istiyordu.
    const ad = modal.table_id ? (tables[modal.table_id] || "Masa") : (modal.customer_name || "Misafir");
    let yazi;
    if (method === "debt") {
      yazi = `${ad}: ₺${Math.round(amt)} borca yazıldı · ${memberPts?.name || "kişi"} borcu ₺${Math.round(Number(sonuc?.kalan_borc || 0))}` + indirimNotu;
    } else {
      const kazanilan = uyeId ? Math.floor((hesap - Number(sonuc?.puan || 0)) / 20) : 0;
      yazi = `${ad}: ₺${Math.round(amt)} ${method === "cash" ? "nakit" : method === "card" ? "kart" : ""} alındı` + indirimNotu
        + (uyeId && kazanilan > 0 ? ` · ${memberPts?.name || "Üye"} +${kazanilan} puan` : "");
    }
    setBildirim({ metin: yazi, id: Date.now() });
    // Hesap kapanmadiysa kasiyer bunu MUTLAKA bilmeli: masa listede kalacak.
    // Kisa yazi kaybolur; bu uyari KALICI serittir, kasiyer kapatir.
    if (sonuc && sonuc.kapandi === false) {
      setAcikKaldi({ ad, alinan: Math.round(amt), kalan: Math.round(Number(sonuc.kalan || 0)) });
    }
    setModal(null); load();
  };

  if (loading) return (<div style={{color:"#888",fontFamily:cv,padding:20}}>Yükleniyor…</div>);

  // Isimle ya da telefonun son haneleriyle aranir — kasada en hizli yol
  // "telefonunuzun son 4 hanesi?" diye sorup yazmak.
  const filteredCustomers = customers.filter(c => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return true;
    if (c.name?.toLowerCase().includes(q)) return true;
    const rakam = q.replace(/\D/g, "");
    if (!rakam) return false;
    return String(c.phone || "").replace(/\D/g, "").includes(rakam);
  });

  // "KALAN" KISAYOLU kutuya sunucunun BEKLEDIGI tutari yazar (nip_odeme_al,
  // v_beklenen): kalem secildiyse secilenler, hesap bolunmusse odenmemis kalan,
  // yoksa hesap toplami — yani yukaridaki beklenenTL. Eskiden hep hesap
  // toplamini yaziyordu: kalem seciliyken ya da yarim odenmis hesapta "fazla"
  // farki cikiyor, kasiyerden neden isteniyordu. Kurusa yuvarlanir (kayan
  // nokta artigi kutuya dusmesin); sunucunun esigi 0,005 oldugu icin fark
  // cikmaz. Puan dali bugunku davranis: sunucu puanli odemede kilidi atlar.
  const kalanKisayol = (usePoints && uyeId)
    ? Math.max(0, Number(modal?.total || 0) - ptsCover(modal))
    : (secimListesi.length || bolunmus)
      ? Math.round(beklenenTL * 100) / 100
      : Number(modal?.total || 0);

  // ---- CYCLIST INDIRIMI ---------------------------------------------------
  // Kanca DEGIL, duz hesap: bu satir sayfanin erken donuslerinden ("Yükleniyor")
  // sonra gelir; burada kanca cagirmak cizim sirasini bozar. Hesap ucuzdur.
  const cyclist = cyclistHesap(kalemler, cyc.urunler, cyc.kategoriler, cyc.kurallar);
  const cyclistGorunur = !!modal && CYCLIST_TURLERI.some(t =>
    cyclist[t.tur].uygulanabilir.length > 0 || cyclist[t.tur].uygulanmis.length > 0);
  // Dokunus: uygulanabilir kalem varsa indirimi YAZAR; yoksa (hepsi yazilmis)
  // GERI ALIR. Sunucu kalemleri ve hesap toplamini tek islemde yazar.
  // Ag askida kalirsa pencere sonsuza kadar kilitli kalmasin: her istek en cok
  // 10 sn beklenir.
  const zamanli = (is, ms) => Promise.race([is, new Promise((_, red) =>
    setTimeout(() => red(new Error("bağlantı zaman aşımına uğradı")), ms))]);
  const cyclistUygula = async (tur) => {
    if (cycBusy || busy || !modal) return;
    // Dugme ac/kapa calisir: ayni dugmeye cift dokunus indirimi yazip hemen
    // geri alirdi. Ayni turun yaziminden sonraki kisa surede gelen dokunus
    // sayilmaz; obur tur etkilenmez (bira yazildi, hemen filtre: calisir).
    if (Date.now() - (cycSonAn.current[tur] || 0) < 1200) return;
    const h = cyclist[tur], hesapId = modal.id;
    const geriAl = h.uygulanabilir.length === 0;
    const liste = geriAl
      ? h.uygulanmis.map(k => ({ id: k.id, indirim: 0 }))
      : h.uygulanabilir.map(k => ({ id: k.id, indirim: k.indirim }));
    if (!liste.length) return;
    setCycBusy(true);
    let sonuc = null, hata = null, yeniKalemler = null, sunucuToplam = NaN;
    try {
      try {
        const { data, error } = await zamanli(supabase.rpc("nip_kalem_indirim_toplu", {
          p_order_id: hesapId, p_kalemler: liste, p_not: h.ad,
        }), 10000);
        if (error) hata = error.message; else sonuc = Array.isArray(data) ? data[0] : data;
      } catch (e) { hata = e?.message || String(e); }
      // Her cikista (hata dahil) kalemler ve hesap toplami YENIDEN OKUNUR:
      // istek sunucuda yazilmis ama cevap kaybolmus olabilir. Toplam
      // sunucudakidir (tahsilat onu bekler); istemcide hesaplanmaz.
      try {
        const [k, o] = await zamanli(Promise.all([
          kalemleriOku(hesapId),
          supabase.from("orders").select("total").eq("id", hesapId).maybeSingle(),
        ]), 10000);
        yeniKalemler = k;
        if (!o?.error && o?.data && o.data.total != null) sunucuToplam = Number(o.data.total);
      } catch (_) { /* okunamadi: asagida eldeki bilgiyle devam */ }
      if (!Number.isFinite(sunucuToplam) && Number.isFinite(Number(sonuc?.toplam))) sunucuToplam = Number(sonuc.toplam);
    } finally {
      cycSonAn.current = { ...cycSonAn.current, [tur]: Date.now() };
      setCycBusy(false);
    }
    load(true);
    if (acikHesap.current !== hesapId) return;   // pencere degisti: yazma
    if (yeniKalemler) {
      setKalemler(yeniKalemler);
      // Kasiyerin kalem secimi korunur; yalniz artik odenemeyen adet kirpilir.
      setSecim(s => {
        const y = {};
        for (const [id, n] of Object.entries(s)) {
          const k = yeniKalemler.find(x => x.id === id);
          if (k && Number(k.final_price) > 0 && kalanAdet(k) > 0) y[id] = Math.min(Number(n) || 0, kalanAdet(k));
        }
        return y;
      });
    }
    if (Number.isFinite(sunucuToplam)) setModal(m => (m && m.id === hesapId ? { ...m, total: sunucuToplam } : m));
    // Tutar kutusu bir sonraki cizimde guncel degerlerle yazilir (yukaridaki etki).
    if (yeniKalemler || Number.isFinite(sunucuToplam)) setCycTazeTik(n => n + 1);
    if (hata) { uyar(h.ad + " yazılamadı: " + hata + (yeniKalemler ? " Liste yenilendi." : "")); return; }
    if (Number(sonuc?.uygulanan) === 0) uyar(h.ad + ": kalem değişmedi (ödenmiş, ikram ya da başka indirimli olabilir). Liste yenilendi.");
  };

  // Dugme neden basilmiyor: completePayment'taki uc kontrolun AYNISI, sirasi
  // da ayni. Eskiden dugme etkin gorunuyor, basinca uyari penceresi cikiyordu.
  // (completePayment'taki uyarilar yedek olarak duruyor.)
  const tutarYok = !(Number(amount) > 0) && !(usePoints && ptsCover(modal) >= Number(modal?.total || 0));
  const kisiYok = method === "debt" && !uyeId;
  const nedenYok = farkVar && farkNedeni.trim().length < 2;
  const engel = kalemBekle ? (kalemHata ? "Ürünler okunamadı" : "Ürünler yükleniyor…")
              : secimGerekli ? "Ödenecek ürünü seç"
              : tutarYok ? "Tutar gir" : kisiYok ? "Önce kişi seç" : nedenYok ? "Fark nedenini yaz" : null;

  const kalemSecici = BOL && kalemler.length > 0 &&
    (bolmeModu || bolunmus || kalemler.length > 1 || kalanAdet(kalemler[0]) > 1) && (
    <div style={{marginBottom:12,background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,overflow:"hidden"}}>
      <div style={{padding:"9px 13px",borderBottom:"1px solid #1E1E1E",fontSize:12,color:"#888",fontWeight:600}}>
        Ödenecek ürünleri seç
      </div>

      <div style={{maxHeight:210,overflowY:"auto"}}>
        {kalemler.map(k => {
          const kalanA = kalanAdet(k);
          const secA = secilenAdet(k);
          const bitti = kalanA <= 0;
          const bedava = !bitti && ucretsiz(k);   // odenecek para yok
          const secilmez = bitti || bedava;
          return (
            <div key={k.id}>
            <div
              onClick={() => !secilmez && kalemTikla(k)}
              role={secilmez ? undefined : "button"}
              tabIndex={secilmez ? undefined : 0}
              onKeyDown={e => { if (e.target === e.currentTarget && !secilmez && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); kalemTikla(k); } }}
              style={{display:"flex",alignItems:"center",gap:10,padding:"10px 13px",minHeight:44,
                      borderBottom:"1px solid #161616",cursor:secilmez?"default":"pointer",
                      background: secA > 0 ? "#1C1C1C" : "transparent", opacity: bitti ? 0.45 : bedava ? 0.7 : 1}}>
              <span style={{width:18,flexShrink:0,color:secA>0?"#FFFFFF":"#3A3A3A",display:"flex"}}>
                <Ikon ad={secA > 0 ? "onayli" : "bos"} boy={17}/>
              </span>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:13,fontWeight:700,color:bitti?"#666":"#F0EDE8",textDecoration:bitti?"line-through":"none"}}>
                  {k.product_name}{k.quantity > 1 ? ` ×${k.quantity}` : ""}
                </div>
                <div style={{fontSize:11,color:"#888",marginTop:1}}>
                  {bitti ? "ödendi" : bedava ? (k.is_treat ? "ikram · ödeme gerekmez" : "₺0 · ödeme gerekmez")
                    : (k.odenen_adet > 0 ? `${k.odenen_adet} ödendi · ${kalanA} kaldı` : `₺${Math.round(k.final_price)}`)}
                  {secA > 0 && kalanA > 1 && <> · seçilen {secA}</>}
                </div>
              </div>
              {/* Adet>1 olan satirda kac adedinin odendigini secmek sart:
                  6 biralik tek satirda gidenin 1 birasi odenebilmeli. */}
              {!secilmez && kalanA > 5 && secA > 0 && (
                <div onClick={e => e.stopPropagation()} style={{display:"flex",alignItems:"center",gap:4,flexShrink:0}}>
                  <button onClick={() => adetSec(k, secA - 1)} aria-label="Azalt" style={{width:40,height:40,flexShrink:0,borderRadius:8,background:"#222",color:"#fff",border:"1px solid #333",fontSize:16,fontWeight:800,cursor:"pointer",lineHeight:1}}>−</button>
                  <span style={{minWidth:16,textAlign:"center",fontSize:13,fontWeight:800}}>{secA}</span>
                  <button onClick={() => adetSec(k, secA + 1)} aria-label="Artır" style={{width:40,height:40,flexShrink:0,borderRadius:8,background:"#222",color:"#fff",border:"1px solid #333",fontSize:16,fontWeight:800,cursor:"pointer",lineHeight:1}}>+</button>
                </div>
              )}
              <span style={{fontSize:13,fontWeight:800,color:bitti?"#555":"#F0EDE8",flexShrink:0,fontVariantNumeric:"tabular-nums"}}>
                ₺{Math.round(Number(k.final_price) * (secA > 0 ? secA : kalanA || k.quantity))}
              </span>
            </div>
            {!secilmez && kalanA > 1 && (
              <div role="group" aria-label={k.product_name + " adedi"} style={{display:"flex",gap:5,padding:"0 10px 9px",flexWrap:"wrap"}}>
                {Array.from({length:Math.min(5, kalanA)}, (_, i) => i + 1).map(n => (
                  <button type="button" key={n} aria-label={k.product_name + " · " + n + " adet"}
                    aria-pressed={n === secA} disabled={cycBusy || busy}
                    onClick={() => adetSec(k, n)}
                    style={{minHeight:44,minWidth:44,flex:"1 0 44px",maxWidth:70,border:"1px solid #333",borderRadius:10,
                            background:n===secA?"#D2FA65":"#222",color:n===secA?"#101111":"#fff",cursor:"pointer",fontSize:16,fontWeight:700}}>
                    {n}
                  </button>
                ))}
              </div>
            )}
            </div>
          );
        })}
      </div>

      <div style={{padding:"9px 13px",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,flexWrap:"wrap",borderTop:"1px solid #1E1E1E"}}>
        <span aria-live="polite" style={{fontSize:13,color:"#BBB"}}>
          {secimListesi.length
            ? <>Seçilen <b style={{color:"#F0EDE8"}}>₺{Math.round(secilenTL)}</b>{kismiOlacak && <> · sonra ₺{Math.round(kalacakTL)} kalacak</>}</>
            : bolmeModu ? "Adede dokun veya satıra basarak tamamını seç." : "Kalem seçmezsen kalanın tamamı tahsil edilir."}
        </span>
        {bolmeModu && !secimListesi.length && (
          <button onClick={() => setBolmeModu(false)} style={{padding:"8px 12px",borderRadius:8,border:"1px solid #444",background:"transparent",color:"#eee",cursor:"pointer"}}>Tüm hesabı öde</button>
        )}
        {secimListesi.length > 0 && (
          <button onClick={() => setSecim({})} style={{padding:"6px 10px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>Seçimi temizle</button>
        )}
      </div>
    </div>
  );

  return (
    <div style={{fontFamily:cv,color:"#F0EDE8"}}>
      <div style={{fontSize:24,fontWeight:800,marginBottom:4}}>Kasa</div>
      <div style={{fontSize:11,color:"#888",letterSpacing:"1px",marginBottom:18}}>
        {/* Ilk yukleme basarisizsa "0 hesap" denmez: liste hic okunmadi. */}
        {yukHata && orders.length === 0 ? "HESAPLAR YÜKLENEMEDİ" : orders.length + " BEKLEYEN HESAP"}
        {orders.filter(o => bayatMi(o.created_at)).length > 0 &&
          <span style={{color:"#FFFFFF"}}> · {orders.filter(o => bayatMi(o.created_at)).length} UNUTULMUŞ</span>}
      </div>

      {yukHata && (
        <div role="alert" style={{display:"flex",alignItems:"center",gap:10,background:"#1A1A1A",border:"1px solid #C87A6A",borderRadius:12,padding:"10px 14px",fontSize:13,marginBottom:12}}>
          <span style={{color:"#C87A6A",display:"flex",flexShrink:0}}><Ikon ad="uyari" boy={16}/></span>
          <span style={{flex:1,lineHeight:1.4}}>Bağlantı kurulamadı — liste güncel olmayabilir.</span>
          <button onClick={() => { setBildirim(null); load(); }} style={{minHeight:44,padding:"0 14px",flexShrink:0,background:"transparent",color:"#F0EDE8",border:"1px solid #3A3A3A",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>Tekrar dene</button>
        </div>
      )}

      {bildirim && <Bildirim metin={bildirim.metin} key={bildirim.id}/>}
      {ikramHesap && (() => {
        const o = ikramHesap;
        const nerede = o.table_id ? (tables[o.table_id] || "Masa") : (o.customer_name || "Misafir");
        return (
          <IkramKapatPenceresi order={o} ad={nerede} staffUser={staffUser}
            onKapat={() => { setIkramHesap(null); load(true); }}
            onBitti={(sonuc) => {
              setOrders(prev => prev.filter(x => x.id !== o.id));
              setIkramHesap(null);
              setBildirim({ metin: `${nerede}: ikram olarak kapatıldı`
                + (Number(sonuc?.deger) > 0 ? ` · ${tl(sonuc.deger)}` : "")
                + (sonuc?.verenler ? ` · ${sonuc.verenler}` : ""), id: Date.now() });
            }}/>
        );
      })()}
      {iptalHesap && (() => {
        const o = iptalHesap;
        const nerede = o.table_id ? (tables[o.table_id] || "Masa") : (o.customer_name || "Misafir");
        return (
          <IptalPenceresi order={o} ad={`${nerede} · ${saatFarki(o.created_at)}`}
            varsayilanNeden="Unutulmuş / eski hesap"
            uyari={o.customer_id ? "Bu hesap bir üyeye bağlı. İptal edilirse puan kazanmaz. Ödeme alındıysa iptal etme: \"Tahsil Et\" kullan." : "Ödeme alındıysa iptal etme: \"Tahsil Et\" kullan."}
            onKapat={() => setIptalHesap(null)}
            onBitti={() => {
              setOrders(prev => prev.filter(x => x.id !== o.id));
              setIptalHesap(null);
              setBildirim({ metin: `${nerede}: hesap iptal edildi`, id: Date.now() });
            }}/>
        );
      })()}

      {acikKaldi && (
        <div role="alert" style={{display:"flex",alignItems:"center",gap:10,padding:"12px 14px",marginBottom:12,border:"1px solid #C87A6A",borderRadius:12,fontSize:13,background:"#161616"}}>
          <span style={{color:"#C87A6A",display:"flex"}}><Ikon ad="uyari" boy={17}/></span>
          <span style={{flex:1,lineHeight:1.45}}>
            <b>{acikKaldi.ad}: hesap açık kaldı.</b> ₺{acikKaldi.alinan} alındı, ₺{acikKaldi.kalan} kaldı.
            <span style={{color:"#888",display:"block",fontSize:12}}>Diğerleri ödeyince hesap kapanır.</span>
          </span>
          <button onClick={() => setAcikKaldi(null)} aria-label="Kapat"
            style={{width:34,height:34,flexShrink:0,borderRadius:9,background:"transparent",border:"1px solid #2A2A2A",color:"#888",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center"}}>
            <Ikon ad="kapat" boy={14}/>
          </button>
        </div>
      )}

      {/* Gece kapanis karti: Masalar ve Siparisler'de de ayni kart var. */}
      <KasaSayKarti/>

      {(borclular.length > 0 || borcHata || orders.some(veresiyeMi)) && (() => {
        const toplam = borcAcik.reduce((t, b) => t + Number(b.bakiye || 0), 0);
        return (
          <button onClick={() => { borclulariYukle(); setBorcPaneli(true); }}
            style={{width:"100%",background:"#161616",border:"1px solid #2A2A2A",borderRadius:12,padding:"12px 14px",
                    marginBottom:12,cursor:"pointer",display:"flex",alignItems:"center",gap:10,fontSize:13,
                    color:"#F0EDE8",fontFamily:"inherit",textAlign:"left"}}>
            <Ikon ad="veresiye" boy={17}/>
            <span style={{flex:1}}>
              <b>Borçlular</b>
              <span style={{color:"#888",display:"block",fontSize:12,marginTop:2}}>
                {borcAcik.length ? `${borcAcik.length} kişi · borcunu ödeyen buradan tahsil edilir`
                  : borclular.length ? "Bugün borcunu kapatanlar" : "Uzun süredir açık hesaplar var"}
              </span>
            </span>
            {toplam > 0 && <span style={{fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(toplam)}</span>}
            <Ikon ad="oksag" boy={13}/>
          </button>
        );
      })()}

      {orders.length === 0 && !yukHata && <div style={{textAlign:"center",padding:40,color:"#888888",fontSize:13}}>Bekleyen hesap yok</div>}

      {orders.map(o => {
        const where = o.table_id ? (tables[o.table_id] || "Masa") + (o.customer_name ? " · " + o.customer_name : "") : (o.customer_name || "Misafir");
        const storeSlug = o.stores?.slug;
        const storeBadge = storeSlug === "doner" ? "DÖNER" : storeSlug === "paris" ? "PARIS" : null;
        const storeBadgeColor = storeSlug === "doner" ? "#FFFFFF" : "#222222";
        const eski = bayatMi(o.created_at);
        // Yarim odenmis masa: kasiyer listeye bakinca gormeli, yoksa tam
        // tutari ister. Kalan ve kac odeme alindigi yan yana.
        const b = BOL ? bolum[o.id] : null;
        const yarim = !!b && b.odemeSayisi > 0 && b.kalan > 0.005;
        // Urun var ama tahsil edilecek tutar yok: hepsi ikram. Bolme kapaliysa
        // (b yok) hesabin toplamina bakilir; pencere kalemleri kendi okur.
        const ikramlik = b ? (b.acikKalem > 0 && !(b.kalan > 0.005)) : !(Number(o.total || 0) > 0);
        return (
          <div key={o.id} style={{background:"#1A1A1A",border:"1px solid "+(eski?"#FFFFFF":"#2A2A2A"),borderRadius:10,padding:14,marginBottom:8,display:"flex",alignItems:"center",gap:12}}>
            <div style={{flex:1,minWidth:0}}>
              {storeBadge && <div style={{display:"inline-block",background:storeBadgeColor,color:"#000",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:4,marginRight:4}}>{storeBadge}</div>}
              {o.customer_id && <div style={{background:"#000",color:"#8A8580",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:4,display:"inline-flex",alignItems:"center",gap:4}}><Ikon ad="yildiz" boy={11}/>ÜYE · puan kazanacak</div>}
              <div style={{fontSize:14,fontWeight:700,color:"#F0EDE8"}}>{where}</div>
              <div style={{fontSize:11,color: eski ? "#FFFFFF" : "#888",marginTop:2}}>
                {new Date(o.created_at).toLocaleTimeString("tr-TR", {hour:"2-digit", minute:"2-digit"})}
                {eski && <> · <Ikon ad="bekleme" boy={11} style={{margin:"0 3px"}}/>{saatFarki(o.created_at)}</>}
              </div>
            </div>
            <div style={{textAlign:"right",flexShrink:0}}>
              <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",fontVariantNumeric:"tabular-nums"}}>
                {tl(yarim ? b.kalan : o.total)}
              </div>
              {yarim && (
                <div style={{fontSize:12,color:"#C87A6A",fontWeight:700,marginTop:2,whiteSpace:"nowrap"}}>
                  kaldı · {b.odemeSayisi} ödeme
                </div>
              )}
            </div>
            <div style={{display:"flex",flexDirection:"column",gap:5}}>
              {ikramlik
                ? <button onClick={() => setIkramHesap(o)} style={{minHeight:44,padding:"10px 16px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:8,fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>İkram kapat</button>
                : <button onClick={() => openPay(o)} style={{minHeight:44,padding:"10px 16px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:8,fontSize:13,fontWeight:800,cursor:"pointer"}}>Tahsil Et</button>}
              {eski && <button onClick={() => cancelOrder(o)} style={{minHeight:40,padding:"6px 14px",background:"transparent",color:"#C87A6A",border:"1px solid #2A2A2A",borderRadius:8,fontSize:11,fontWeight:700,cursor:"pointer"}}>İptal</button>}
            </div>
          </div>
        );
      })}

      {modal && (
        <div onClick={() => {
            // Dolu formu karartiya dokunmak SILMEZ (secili kalemler, fark nedeni,
            // secilen kisi, yarim yazilmis yeni kisi); onu yalniz "Vazgeç" kapatir.
            const kirli = secimListesi.length > 0 || !!farkNedeni.trim() || !!customerId || !!yeniKisi;
            if (!kirli && !busy && !cycBusy) setModal(null);
          }} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
          <div onClick={e=>e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500,maxHeight:"90vh",overflowY:"auto"}}>
            <div style={{fontSize:18,fontWeight:800,color:"#F0EDE8",marginBottom:16}}>{method === "debt" ? "Hesaba yaz" : bolmeModu ? "Hesabı böl" : "Ödeme al"}</div>

            <div style={{background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,padding:14,marginBottom:14}}>
              {modal.stores?.slug && <div style={{display:"inline-block",background:modal.stores.slug==="doner"?"#FFFFFF":"#222222",color:modal.stores.slug==="doner"?"#000":"#F0EDE8",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:6}}>{modal.stores.slug==="doner"?"DÖNER":"PARIS"}</div>}
              <div style={{fontSize:15,fontWeight:700,color:"#F0EDE8",marginBottom:8}}>{modal.table_id ? (tables[modal.table_id] || "Masa") + (modal.customer_name ? " · " + modal.customer_name : "") : (modal.customer_name || "Misafir")}</div>
              {/* Puan kullanilinca hesap toplami ile kasada alinacak tutar ayrisir;
                  kasiyerin bakmasi gereken KALAN, en buyuk rakam olmali. */}
              {usePoints && uyeId && ptsCover(modal) > 0 ? (
                <>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",fontSize:12,color:"#888"}}>
                    <span>Hesap toplamı</span><span style={{fontVariantNumeric:"tabular-nums"}}>{tl(modal.total)}</span>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",fontSize:12,color:"#888",marginTop:4}}>
                    <span>Puandan düşen</span><span style={{fontVariantNumeric:"tabular-nums"}}>−{tl(ptsCover(modal))}</span>
                  </div>
                  <div style={{height:1,background:"#2A2A2A",margin:"10px 0"}}></div>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
                    <span style={{fontSize:15,fontWeight:800}}>Kalan</span>
                    <span style={{fontSize:30,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(Math.max(0, Number(modal.total||0) - ptsCover(modal)))}</span>
                  </div>
                </>
              ) : bolunmus ? (
                /* Yarim odenmis masada basliktaki EN BUYUK rakam hesabin
                   toplamini gosterirse kasiyer tam tutari ister. Kalan ne
                   ise o buyuk yazilir, odenen ustte kucuk durur. */
                <>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",fontSize:12,color:"#888"}}>
                    <span>Hesap toplamı</span><span style={{fontVariantNumeric:"tabular-nums"}}>{tl(odenenTLOnce + odenmemisTL)}</span>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline",fontSize:12,color:"#7FA88A",marginTop:4}}>
                    <span>Daha önce ödenen</span><span style={{fontVariantNumeric:"tabular-nums"}}>−{tl(odenenTLOnce)}</span>
                  </div>
                  <div style={{height:1,background:"#2A2A2A",margin:"10px 0"}}></div>
                  <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
                    <span style={{fontSize:15,fontWeight:800}}>Kalan</span>
                    <span style={{fontSize:30,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(odenmemisTL)}</span>
                  </div>
                </>
              ) : (
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"baseline"}}>
                  <span style={{fontSize:15,fontWeight:800}}>Kalan</span>
                  <span style={{fontSize:30,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(modal.total)}</span>
                </div>
              )}
            </div>

            {kalemBekle && kalemHata && (
              <div role="alert" style={{paddingBottom:12,color:"#F0EDE8"}}>Ürünler okunamadı. Pencereyi kapatıp tekrar dene.</div>
            )}
            {bolmeModu && kalemSecici}

            <div style={{display:"flex",gap:6,marginBottom:14}}>
              {[["cash","nakit","Nakit"],["card","kart","Kart"],["debt","veresiye","Borç"]].map(([k,ik,l]) => (
                <button key={k} onClick={()=>setMethod(k)} style={{flex:1,padding:"14px 10px",background:method===k?"#FFFFFF":"#222",color:method===k?"#000":"#888",border:"1px solid "+(method===k?"#FFFFFF":"#333"),borderRadius:10,fontSize:12,fontWeight:700,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:6}}><Ikon ad={ik} boy={15}/>{l}</button>
              ))}
            </div>

            {/* UYE. Bu kutu eskiden yalniz "Borc" secilince cikiyordu; nakit ve
                kartta hesap hicbir uyeye baglanmadigi icin ciro isimsiz gidiyor
                ve kimse puan kazanmiyordu. Artik her yontemde secilebiliyor —
                borcta zorunlu, nakit/kartta istege bagli ve kapali baslar. */}
            {uyeKilitli ? (
              <div style={{marginBottom:12,padding:"11px 13px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
                <span style={{fontSize:13,color:"#FFFFFF",fontWeight:700,display:"flex",alignItems:"center",gap:5}}><Ikon ad="yildiz" boy={13}/>{memberPts?.name || modal.customer_name || "Üye"}</span>
                <span style={{fontSize:11,color:"#888"}}>siparişe bağlı</span>
              </div>
            ) : (method === "debt" || uyeAcik) ? (
              <div style={{marginBottom:12,background:method==="debt"?"#161616":"#0C0C0C",border:"1px solid "+"#2A2A2A",borderRadius:10,padding:12}}>
                <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,marginBottom:8}}>
                  <div style={{fontSize:12,color:method==="debt"?"#C87A6A":"#888",letterSpacing:"0.2px",fontWeight:600}}>
                    {method==="debt" ? "KİŞİ SEÇ · ZORUNLU" : "ÜYE SEÇ · İSTEĞE BAĞLI"}
                  </div>
                  {method==="debt" && !yeniKisi && (
                    <button onClick={yeniKisiAc}
                      style={{padding:"6px 10px",background:"transparent",color:"#F0EDE8",border:"1px solid #3A3A3A",
                              borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit",whiteSpace:"nowrap"}}>
                      + Yeni kişi
                    </button>
                  )}
                </div>
                {method==="debt" && (
                  <div style={{fontSize:11,color:"#888",marginBottom:8,lineHeight:1.4}}>
                    Üye olması gerekmez — borç kaydı için ad yeter.
                  </div>
                )}
                {/* Uyesiz kisi formu: ad zorunlu, telefon istege bagli. Telefon
                    UNIQUE oldugu icin var olan numarada o kisi secilir. */}
                {method==="debt" && yeniKisi && (
                  <div style={{marginBottom:10,padding:"10px 12px",background:"#0C0C0C",border:"1px solid #3A3A3A",borderRadius:10}}>
                    <div style={{fontSize:11,color:"#888",fontWeight:600,letterSpacing:"0.2px",marginBottom:6}}>YENİ KİŞİ</div>
                    <input value={yeniKisi.ad} onChange={e=>setYeniKisi({...yeniKisi, ad:e.target.value})} placeholder="Ad (zorunlu)" autoFocus
                           style={{width:"100%",padding:"10px 12px",background:"#161616",border:"1px solid #2A2A2A",borderRadius:8,color:"#F0EDE8",fontSize:14,outline:"none",marginBottom:6,fontFamily:"inherit",boxSizing:"border-box"}}/>
                    <input value={yeniKisi.tel} onChange={e=>setYeniKisi({...yeniKisi, tel:e.target.value.replace(/[^\d+ ]/g, "")})} placeholder="Telefon (isteğe bağlı)" inputMode="tel"
                           style={{width:"100%",padding:"10px 12px",background:"#161616",border:"1px solid #2A2A2A",borderRadius:8,color:"#F0EDE8",fontSize:14,outline:"none",marginBottom:8,fontFamily:"inherit",boxSizing:"border-box"}}/>
                    <div style={{display:"flex",gap:6}}>
                      <button onClick={()=>setYeniKisi(null)} style={{flex:1,padding:"10px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:8,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>Vazgeç</button>
                      <button onClick={kisiEkle} disabled={yeniBusy || yeniKisi.ad.trim().length < 2}
                        style={{flex:2,padding:"10px",background:yeniKisi.ad.trim().length < 2?"#242424":"#FFFFFF",color:yeniKisi.ad.trim().length < 2?"#666":"#000",border:"none",borderRadius:8,fontSize:12,fontWeight:800,cursor:"pointer",fontFamily:"inherit",opacity:yeniBusy?0.6:1}}>
                        {yeniBusy ? "Kaydediliyor…" : "Kaydet ve seç"}
                      </button>
                    </div>
                  </div>
                )}
                <input value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)} placeholder="İsim ya da telefonun son haneleri..." style={{width:"100%",padding:"10px 12px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:8,color:"#F0EDE8",fontSize:13,outline:"none",marginBottom:8,fontFamily:"inherit"}}/>
                <div style={{maxHeight:160,overflowY:"auto"}}>
                  {filteredCustomers.slice(0,30).map(c => (
                    <button type="button" key={c.id} onClick={()=>secUye(c.id)} aria-pressed={customerId === c.id}
                      style={{width:"100%",minHeight:44,boxSizing:"border-box",textAlign:"left",fontFamily:"inherit",padding:"8px 10px",background:customerId===c.id?"rgba(255,255,255,0.2)":"transparent",border:"1px solid "+(customerId===c.id?"#FFFFFF":"transparent"),borderRadius:6,cursor:"pointer",marginBottom:4,display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                      <span style={{fontSize:13,color:"#F0EDE8",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{c.name}</span>
                      <span style={{display:"flex",gap:8,alignItems:"center",flexShrink:0}}>
                        {Number(c.points) > 0 && <span style={{fontSize:11,color:"#8A8580",fontWeight:700}}>{c.points} puan</span>}
                        {Number(c.outstanding_balance) > 0 && <span style={{fontSize:11,color:"#C87A6A",fontWeight:700}}>borç {tl(c.outstanding_balance)}</span>}
                      </span>
                    </button>
                  ))}
                  {filteredCustomers.length === 0 && (
                    method==="debt"
                      ? <div style={{fontSize:12,color:"#888888",padding:"10px 2px",display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
                          <span>Eşleşen kişi yok —</span>
                          <button onClick={yeniKisiAc} style={{padding:"6px 10px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:8,fontSize:12,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>+ Yeni kişi</button>
                        </div>
                      : <div style={{fontSize:12,color:"#888888",padding:"10px 2px"}}>Eşleşen üye yok</div>
                  )}
                </div>
                <div style={{fontSize:12,color:"#888",marginTop:6,lineHeight:1.45}}>
                  {method==="debt"
                    ? "NOT: Ödeme alınmaz, tutar bu kişinin borcuna yazılır. Kişi ödeyince Kasa > Borçlular'dan tahsil et."
                    : "Üye seçilirse bu hesap ona yazılır ve puan kazanır. En hızlısı: “telefonunuzun son 4 hanesi?”"}
                </div>
              </div>
            ) : customerId ? (
              <div style={{marginBottom:12,padding:"11px 13px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,display:"flex",alignItems:"center",justifyContent:"space-between",gap:10}}>
                <span style={{fontSize:13,color:"#FFFFFF",fontWeight:700,display:"flex",alignItems:"center",gap:5}}><Ikon ad="yildiz" boy={13}/>{memberPts?.name || "Üye"}</span>
                <button onClick={()=>secUye(customerId)} style={{padding:"5px 10px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:7,fontSize:11,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>Kaldır</button>
              </div>
            ) : (
              <button onClick={()=>setUyeAcik(true)} style={{width:"100%",marginBottom:12,padding:"11px 13px",background:"transparent",color:"#888",border:"1px dashed #3A3A3A",borderRadius:10,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                <Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>Üye bağla — puan kazansın
              </button>
            )}

            {uyeId && memberPts && memberPts.borc > 0.005 && method !== "debt" && (
              <div style={{marginBottom:12,padding:"10px 12px",border:"1px solid #2A2A2A",borderRadius:10,fontSize:12,color:"#aaa",lineHeight:1.5}}>
                <Ikon ad="veresiye" boy={13} style={{marginRight:5}}/>{memberPts.name} kişisinin ₺{Math.round(memberPts.borc)} borcu var.
                Borcunu ödemeden puan kullanamaz. Bu hesaptan kazandığı puan birikir.
              </div>
            )}
            {!kismiOlacak && !bolunmus && uyeId && memberPts && memberPts.points > 0 && !(memberPts.borc > 0.005) && method !== "debt" && (
              <button onClick={() => { if (!cycBusy) setUsePoints(!usePoints); }} disabled={cycBusy}
                style={{width:"100%",marginBottom:12,padding:"12px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",
                        background:usePoints?"#000":"#161616",color:"#FFFFFF",
                        border:"1px solid "+(usePoints?"#FFFFFF":"#2A2A2A"),borderRadius:10,fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                <span>{usePoints && <Ikon ad="onay" boy={14} style={{marginRight:5}}/>}<Ikon ad="puan" boy={14} style={{marginRight:5}}/>Puanla öde — {memberPts.name}</span>
                <span>{memberPts.points} puan</span>
              </button>
            )}
            {uyeId && usePoints && memberPts && (
              <div style={{marginBottom:12,padding:"10px 12px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,fontSize:12,color:"#aaa",display:"flex",justifyContent:"space-between"}}>
                <span><Ikon ad="puan" boy={13} style={{marginRight:5}}/>Puan: −₺{ptsCover(modal)}</span>
                <span style={{color:"#FFFFFF",fontWeight:800}}>Nakit/kart: ₺{Math.max(0, Number(modal.total||0) - ptsCover(modal))}</span>
              </div>
            )}
            {/* ---- CYCLIST INDIRIMI: kasiyer kisayolu, yalniz bira / filtre kalemi ---- */}
            {cyclistGorunur && (
              <div data-cyclist style={{marginBottom:12,padding:"11px 13px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10}}>
                <div style={{fontSize:12,color:"#888",fontWeight:600,marginBottom:8}}>Cyclist indirimi — bira ₺{CYCLIST_TURLERI.find(t => t.tur === "beer").fiyat}, filtre ₺{CYCLIST_TURLERI.find(t => t.tur === "filter").fiyat}</div>
                <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                  {CYCLIST_TURLERI.map(t => {
                    const h = cyclist[t.tur];
                    const var_ = h.uygulanabilir.length > 0, yazili = h.uygulanmis.length > 0;
                    if (!var_ && !yazili) return null;
                    const geriAl = !var_;
                    return (
                      <button key={t.tur} onClick={() => cyclistUygula(t.tur)} disabled={cycBusy || busy}
                        aria-pressed={geriAl}
                        style={{flex:"1 1 150px",minHeight:48,padding:"10px 12px",borderRadius:10,cursor:cycBusy?"wait":"pointer",fontFamily:"inherit",
                                fontSize:14,fontWeight:800,textAlign:"left",lineHeight:1.3,
                                background:geriAl?"#FFFFFF":"#161616",color:geriAl?"#000":"#F0EDE8",
                                border:"1px solid "+(geriAl?"#FFFFFF":"#3A3A3A"),opacity:cycBusy?0.6:1}}>
                        {geriAl && <Ikon ad="onay" boy={14} style={{marginRight:5}}/>}{t.ad}
                        <span style={{display:"block",fontSize:12,fontWeight:700,color:geriAl?"#444":"#8A8580",fontVariantNumeric:"tabular-nums"}}>
                          {geriAl ? `−₺${Math.round(h.uygulanmisToplam)} yazıldı · geri al` : `−₺${Math.round(h.toplam)}`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {!bolmeModu && kalemSecici}

            <div style={{marginBottom:12}}>
              <div style={{fontSize:12,color:"#888",letterSpacing:"0.2px",fontWeight:600,marginBottom:5}}>Tutar (₺)</div>
              <SayiGirisi kip="para" value={amount} onChange={v=>setAmount(v)} style={{width:"100%",padding:"14px 16px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,color:"#F0EDE8",fontSize:20,fontWeight:700,outline:"none",fontFamily:"inherit"}}/>
              {/* Hizli tutar: parca odemede tus tus yazmak yerine tek dokunus. */}
              <div style={{display:"flex",gap:8,marginTop:8}}>
                {[100, 200, 500].map(v => (
                  <button key={v} onClick={()=>setAmount(String(v))}
                    style={{flex:1,padding:"12px 0",background:"transparent",color:"#F0EDE8",border:"1px solid #2A2A2A",
                            borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit",fontVariantNumeric:"tabular-nums"}}>
                    ₺{v}
                  </button>
                ))}
                <button onClick={()=>{setAmount(String(kalanKisayol)); setFarkNedeni(""); setFarkTuru(null);}}
                  style={{flex:1.3,padding:"12px 0",background:"#FFFFFF",color:"#0C0C0C",border:"1px solid #FFFFFF",
                          borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                  Kalan
                </button>
              </div>

              {/* TUTAR KILIDI: hesaptan farkli tutar sessizce gecmez. Fark
                  tespiti degil BEYAN istiyoruz — 40 lira fazlanin bahsis mi
                  yanlis tus mu oldugunu ancak o an kasadaki kisi bilir. */}
              {farkVar && (
                <div style={{marginTop:10,padding:"11px 13px",background:"#0C0C0C",
                             border:"1px solid #C87A6A",borderRadius:10}}>
                  <div style={{fontSize:13,fontWeight:800,color:"#C87A6A",marginBottom:2}}>
                    {secimListesi.length ? "Seçilen" : bolunmus ? "Kalan" : "Hesap"} ₺{hesapTL} — {farkTutari > 0 ? "fazla" : "eksik"} ₺{farkMutlak}
                  </div>
                  <div style={{fontSize:12,color:"#888",marginBottom:9,lineHeight:1.5}}>
                    Yanlış yazdıysan "Kalan"a bas. Doğruysa bu fark ne? Seç ve nedenini yaz.
                  </div>
                  {/* Farkin turu: indirim hesabi gercekten dusurur (rapor, karlilik,
                      lig, hakedis ayni sayiyi gorur); digerleri yalniz not duser. */}
                  <div style={{display:"flex",gap:6,marginBottom:8}}>
                    {farkTurleri.map(([k, l]) => (
                      <button key={k} onClick={()=>setFarkTuru(k)}
                        style={{flex:1,minHeight:40,padding:"8px 10px",borderRadius:9,cursor:"pointer",fontFamily:"inherit",
                                fontSize:13,fontWeight:800,
                                background:farkTuruEtkin===k?"#FFFFFF":"#161616",
                                color:farkTuruEtkin===k?"#000":"#aaa",
                                border:"1px solid "+(farkTuruEtkin===k?"#FFFFFF":"#333")}}>{l}</button>
                    ))}
                  </div>
                  <div style={{fontSize:12,color:"#F0EDE8",marginBottom:9,lineHeight:1.5,fontVariantNumeric:"tabular-nums"}}>
                    {farkOnizleme}
                  </div>
                  <div style={{display:"flex",gap:6,marginBottom:8,flexWrap:"wrap"}}>
                    {farkHizliNedenler.map(s => (
                      <button key={s} onClick={()=>setFarkNedeni(s)}
                        style={{minHeight:34,padding:"7px 12px",borderRadius:8,cursor:"pointer",fontFamily:"inherit",
                                fontSize:12,fontWeight:700,
                                background:farkNedeni===s?"#FFFFFF":"transparent",
                                color:farkNedeni===s?"#000":"#aaa",
                                border:"1px solid "+(farkNedeni===s?"#FFFFFF":"#333")}}>{s}</button>
                    ))}
                  </div>
                  <input value={farkNedeni} onChange={e=>setFarkNedeni(e.target.value)}
                         placeholder="Neden? (hh, komşu, hasar, pazarlık…)"
                         style={{width:"100%",padding:"11px 12px",background:"#161616",border:"1px solid #2A2A2A",
                                 borderRadius:9,color:"#F0EDE8",fontSize:14,outline:"none",fontFamily:"inherit",
                                 boxSizing:"border-box"}}/>
                </div>
              )}
            </div>


            {method === "debt" && uyeId && !kalemBekle && !secimGerekli && (
              <div aria-live="polite" style={{marginBottom:14,padding:"12px",background:"#0C0C0C",borderRadius:10,lineHeight:1.7,fontSize:14}}>
                <b>{memberPts?.name || modal.customer_name || "Seçili kişi"}</b>
                {memberPts && Number.isFinite(memberPts.borc) && Number(amount) > 0 && (
                  <>
                    <div style={{display:"flex",justifyContent:"space-between",color:"#bbb"}}><span>Önceki borç</span><span>{tl(memberPts.borc)}</span></div>
                    <div style={{display:"flex",justifyContent:"space-between"}}><span>Yeni toplam borç</span><strong style={{color:"#D2FA65"}}>{tl(memberPts.borc + Number(amount))}</strong></div>
                  </>
                )}
                <div style={{color:"#bbb",fontSize:12}}>Tahsilat yapılmayacak.</div>
              </div>
            )}
            <div style={{display:"flex",gap:8}}>
              <button onClick={() => setModal(null)} disabled={cycBusy || busy} style={{flex:1,padding:"14px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:cycBusy?"wait":"pointer",opacity:cycBusy?0.6:1}}>Vazgeç</button>
              <button onClick={completePayment} disabled={busy || cycBusy || !!engel}
                style={{flex:2,padding:"14px",border:"none",borderRadius:10,fontSize:14,fontWeight:800,
                        fontFamily:"inherit",opacity:(busy||cycBusy)?0.6:1,
                        background:engel?"#242424":"#FFFFFF",
                        color:engel?"#8A8580":"#000",
                        cursor:engel?"default":"pointer"}}>
                {busy?"Kaydediliyor…"
                  :engel || (method==="debt"?"Borca yaz · "+tl(amount):bolmeModu?"Onayla · "+tl(amount):"Tahsilat")}</button>
            </div>
          </div>
        </div>
      )}

      {borcPaneli && (
        <BorclularPaneli
          borclular={borclular}
          hata={borcHata}
          acikHesaplar={orders.filter(veresiyeMi).map(o => ({ ...o, ad: o.customer_name }))}
          onKapat={() => setBorcPaneli(false)}
          onYenile={borclulariYukle}
          onBorcaAktar={(o) => { setBorcPaneli(false); openPay(o, "debt"); }}/>
      )}
    </div>
  );
}
