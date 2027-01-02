import { useEffect, useRef, useState } from "react";
import { uyar } from "../../lib/uyar.js";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { hizliKayit, adetDegisebilir, tutarHesapla, kayitFarki, sikSirasi, genelSikSirasi, dilimSikSirasi } from "../../lib/hizliKayit.js";
import { happyHourPrices, hhSadeceUyeMi } from "../../lib/happyHour.js";
import { optionsText, optionMod } from "../../lib/productOptions.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import Ikon from "../../components/Ikon.jsx";
import HizliSiparis from "../../components/HizliSiparis.jsx";
import { PROFIL } from "../../lib/profil.js";
import UrunSecici from "../../components/UrunSecici.jsx";
import SayiGirisi from "../../components/SayiGirisi.jsx";
import PartiKasa from "../../components/PartiKasa.jsx";
import { partiDurumOku, istanbulAni } from "../../lib/parti.js";
import { SIK_DILIMLER, sikDilimi } from "../../lib/partiSik.js";
import { businessDayStart } from "../../lib/businessDay.js";
import { useMasaustu, useGenisEkran, useDokunmatik } from "../../lib/ekran.js";
import { misafirHesapAc } from "../../lib/misafirHesap.js";
import Bildirim, { sonListe } from "../../components/Bildirim.jsx";
import { IptalPenceresi, KaldirPenceresi, TasiPenceresi, MasaPenceresi, IkramKapatPenceresi } from "../../components/HesapDuzelt.jsx";
import { tl } from "../../lib/para.js";
import { HESAP_DURUM, KALEM_DURUM, buyuk } from "../../lib/durum.js";
import { personelHata } from "../../lib/errorText.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

export default function OrderDetailPage() {
  const { orderId } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const { staffUser } = useAuth(); // ikramda "kim verdi" kaydi icin

  const [order, setOrder] = useState(null);
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [takeawayMode, setTakeawayMode] = useState(false);
  const [optModal, setOptModal] = useState(null); // {p, sel} — secenekli urun secimi
  const [treatModal, setTreatModal] = useState(null); // ikramda "kim veriyor?" secimi
  const [indirimModal, setIndirimModal] = useState(null); // {it, tutar, not} — kalem indirimi (adet basina TL)
  // Hesabi iptal etmeden duzelt (20261013_hesap_duzeltme.sql): iptal nedeni,
  // mutfaga gitmis urunu kaldirma, baska hesaba tasima, masa degistirme.
  const [iptalAcik, setIptalAcik] = useState(false);
  const [ikramKapatAcik, setIkramKapatAcik] = useState(false);
  const [kaldirKalem, setKaldirKalem] = useState(null);
  const [tasiKalem, setTasiKalem] = useState(null);
  const [masaAcik, setMasaAcik] = useState(false);
  const [duzBilgi, setDuzBilgi] = useState(null); // {metin, id, konum?}
  const [bedenModal, setBedenModal] = useState(null);  // {p, selOpts} — bedenli raf urununde hangi beden
  const [fiyatModal, setFiyatModal] = useState(null);  // {p, selOpts, variantName, tutar} — fiyati kasada belirlenen urun
  const [staffList, setStaffList] = useState([]);
  const [customers, setCustomers] = useState([]);
  const [memberPrices, setMemberPrices] = useState({});
  const [tables, setTables] = useState({});
  const [loading, setLoading] = useState(true);
  const [yuklemeHatasi,setYuklemeHatasi] = useState(false);
  const [fiyatHatasi,setFiyatHatasi] = useState(false);
  const [fiyatDeneme,setFiyatDeneme] = useState(0);
  const [selectedCat, setSelectedCat] = useState(null);
  const [prodSearch, setProdSearch] = useState("");
  const [hhPrices, setHhPrices] = useState({}); // happy hour: { urun_id: fiyat }
  // Happy hour ve urun indirimi yalniz uyelere (sahip 24.10; app_settings
  // hh_sadece_uye, false = herkese). Kasada "uye" = hesaba bagli musteri; uye
  // urun eklenmeden ONCE baglanmali, sonradan baglaninca eski kalemler
  // yeniden fiyatlanmaz (uye fiyatiyla ayni kural).
  const [hhSadeceUye, setHhSadeceUye] = useState(true);
  const [sonEklenen, setSonEklenen] = useState(null); // { id, ad, adet } — "Geri al" icin
  const [customerNameEdit, setCustomerNameEdit] = useState("");
  const [orderNote, setOrderNote] = useState("");
  // URUN EKLE alt sayfasi. Menu eskiden sayfanin EN ALTINDA duruyordu: 6 kalemli
  // masaya bir urun eklemek icin uye kutusu, not, kalemler ve geri al seridi
  // gecilip listeye iniliyor, eklenen satir ve toplam 800px yukarida kaliyordu.
  // Simdi ekleme kendi katmaninda: acikken toplam ve son eklenen parmagin
  // dibinde. Ekledikten sonra KAPANMAZ (bir masaya art arda 3 urun girilir).
  const [ekleAcik, setEkleAcik] = useState(false);
  // Uye kutusu + siparis notu katlanir: kalemler basliga yaklassin. Bos
  // hesapta acik baslar — uye fiyati urun eklenmeden ONCE baglanmali.
  const [detayAcik, setDetayAcik] = useState(false);
  // Dokunusun alindigini gostermek icin eklenen urun satiri 150ms yanar.
  const [parlayan, setParlayan] = useState(null);
  const [hizliAdet, setHizliAdet] = useState(1);
  const [hizliKat, setHizliKat] = useState("sik");
  const [klasik, setKlasik] = useState(false);
  const [kayitSuruyor, setKayitSuruyor] = useState(false);
  const [fiyatSahibi, setFiyatSahibi] = useState(null);
  const kayitKilit = useRef(false);
  const yazici = useRef(null);
  const okuma = useRef(0);
  const geriBekliyor = useRef(false);
  const [donuluyor, setDonuluyor] = useState(false);
  const [stokBakiliyor, setStokBakiliyor] = useState(false);
  const [kayitUyari, setKayitUyari] = useState("");
  const guncelHesap = useRef(orderId);
  guncelHesap.current = orderId;

  const otoAcildi = useRef(false); // bos hesapta otomatik acilis TEK sefer
  // Partide tahsilattan sonra ACILMIS bos hesabin kimligi: ekran onunla zaten
  // cizildi, load() "Yükleniyor…" gostermeden yalniz menuyu tazeler.
  const hazirHesap = useRef(null);
  // Suren yazimlar (izle) ve kacinci yazimda oldugumuz. Okuma sirasinda yazim
  // baslarsa okunan liste eskidir: ekrana konursa adet geri duser, sonraki
  // dokunus eksik adedi yazar.
  const yazimlar = useRef(new Set());
  const yazimNo = useRef(0);

  // Sabit veriler (menü, kategoriler, masalar) yalniz ilk aciliste yuklenir;
  // siparis verisi hafif sorguyla tazelenir — her dokunusta tam yukleme YOK.
  const load = async () => {
    const sessiz = hazirHesap.current === orderId;
    hazirHesap.current = null;
    const tur = ++okuma.current;
    if (!sessiz) setLoading(true);
    setYuklemeHatasi(false);
    otoAcildi.current = sessiz;
    // BASKA BIR HESABA GECILDI: "son eklenen" onceki hesabin kalemini
    // gosteriyordu. Parti izgarasinda tahsilattan sonra siradaki hesap aynı
    // sayfada aciliyor; eski urun adi serit'te asili kalmasin.
    setSonEklenen(null);
    const [{data:o}, {data:its}, {data:cats}, {data:prods}, {data:tabs}, {data:custs}, {data:stf}, frequentIds, genelIds, dilimIds, {data:hhRules}, {data:hhAyar}] = await Promise.all([
      supabase.from("orders").select("*, stores:origin_store_id(slug, name)").eq("id", orderId).maybeSingle(),
      supabase.from("order_items").select("*").eq("order_id", orderId).order("created_at"),
      supabase.from("categories").select("*").eq("is_active", true).order("sort_order"),
      supabase.from("products").select("*").eq("is_available", true).order("sort_order"),
      supabase.from("cafe_tables").select("id, name"),
      supabase.from("customers").select("id, name, phone").order("name"),
      supabase.from("staff").select("id, name, role").eq("is_active", true),
      PROFIL==="nip" ? sikSirasi(supabase,staffUser?.id,businessDayStart().toISOString()) : [],
      PROFIL==="nip" ? genelSikSirasi(supabase,staffUser?.store_ids?.[0],businessDayStart().toISOString()) : [],
      // Saat dilimi (gunduz / aksam) hesap ACILIRKEN belirlenir; ekran 19:00'u
      // acik gecerse liste siradaki hesapta degisir.
      PROFIL==="nip" ? dilimSikSirasi(supabase,staffUser?.store_ids?.[0],businessDayStart().toISOString(),SIK_DILIMLER[sikDilimi(istanbulAni(Date.now()).dakika)]) : [],
      supabase.from("happy_hour_rules").select("*").eq("is_active", true),
      supabase.from("app_settings").select("value").eq("key", "hh_sadece_uye").order("updated_at", { ascending: false }).limit(1),
    ]);
    // SESSIZ gecis: kasiyer bu arada urun eklemis olabilir. Hesaba ve kalemlere
    // DOKUNULMAZ, yalniz menu / fiyat / siralama tazelenir (okuma sayaci da bu
    // yuzden sorulmaz: her hesapta hemen urun eklenirse menu gece boyu eski kalirdi).
    if (guncelHesap.current !== orderId || (!sessiz && tur !== okuma.current)) return;
    if (sessiz && (!prods?.length || !cats?.length)) return;
    if (!sessiz && (!Array.isArray(its) || !Array.isArray(prods) || !Array.isArray(cats))) {
      setYuklemeHatasi(true); setLoading(false); return;
    }
    // Happy hour kurallari: kasada da ayni indirimli fiyat uygulanir
    if (!sessiz && kayitUyari && o && !["paid","debt","cancelled"].includes(o.status) && Math.abs(tutarHesapla(its)-Number(o.total))>=0.005) {
      setYuklemeHatasi(true); setLoading(false); return;
    }
    setHhPrices(happyHourPrices(prods || [], hhRules || [], new Date()));
    setHhSadeceUye(hhSadeceUyeMi(hhAyar?.[0]?.value));
    if (sessiz) setOrder(prev => prev?.id === o?.id ? { ...prev, stores: o.stores } : prev);
    else { setOrder(o); setItems(its || []); }
    setCategories(cats || []);
    if (PROFIL==="nip") {
      setSikUrunler(frequentIds.slice(0,8).map(id=>prods.find(p=>p.id===id)).filter(Boolean));
      setSikSira(frequentIds);
      setGenelSira(genelIds);
      setDilimSira(dilimIds);
    }
    setProducts(prods || []);
    setCustomers(custs || []);
    setStaffList(stf || []);
    const tMap = {}; (tabs||[]).forEach(t => { tMap[t.id] = t.name; });
    setTables(tMap);
    // Ilk sekme: bos ust kategori degil, icinde urun olan ilk kategori
    if (cats && cats.length && !selectedCat) {
      const withProds = cats.find(c => (prods || []).some(p => p.category_id === c.id));
      setSelectedCat((withProds || cats[0]).id);
    }
    if (o && !sessiz) { setCustomerNameEdit(o.customer_name || ""); setOrderNote(o.note || ""); }
    // Uye fiyatlari: order.customer_id'yi izleyen effect okur (asagida).
    setLoading(false);
  };

  // Uyeye ozel fiyatlar: kasadan eklenen urunlerde de gecerli olmali
  const loadMemberPrices = async (customerId, active) => {
    const { data, error } = await supabase.from("member_discounts")
      .select("product_id, amount, price").eq("customer_id", customerId).eq("is_active", true);
    const map = {};
    (data || []).forEach(d => {
      if (d.price != null) map[d.product_id] = Number(d.price);
      else if (Number(d.amount) > 0) map[d.product_id] = { legacyAmount: Number(d.amount) };
    });
    if (!active()) return;
    if (error && PROFIL==="nip") {
      setFiyatHatasi(true); setFiyatSahibi(null);
      return;
    }
    setMemberPrices(map);
    setFiyatHatasi(false);
    setFiyatSahibi(customerId);
  };

  const memberPriceFor = (p) => {
    const v = memberPrices[p.id];
    if (v == null) return null;
    if (typeof v === "object") return Math.max(0, Math.round(Number(p.price) - v.legacyAmount));
    return Math.max(0, Math.round(Number(v)));
  };
  // Happy hour / urun indirimi bu hesapta gecerli mi: herkese acik ya da uye bagli
  const indirimAcik = () => !hhSadeceUye || !!order?.customer_id;

  const linkCustomer = async (custId) => {
    const c = customers.find(x => x.id === custId) || null;
    const patch = { customer_id: custId || null };
    if (c?.name) patch.customer_name = c.name;
    const { error } = await supabase.from("orders").update(patch).eq("id", orderId);
    if (error) { uyar("Üye bağlanamadı: " + error.message); return; }
    setOrder(prev => prev ? { ...prev, ...patch } : prev);
    if (c?.name) setCustomerNameEdit(c.name);
    // Fiyatlar customer_id degisince effect'te yeniden okunur.
  };

  const loadOrderOnly = async (force=false) => {
    if (!force && kayitKilit.current) return;
    const tur = okuma.current, yazim = yazimNo.current;
    const [{data: o}, {data: its}] = await Promise.all([
      supabase.from("orders").select("*, stores:origin_store_id(slug, name)").eq("id", orderId).maybeSingle(),
      supabase.from("order_items").select("*").eq("order_id", orderId).order("created_at"),
    ]);
    if (tur!==okuma.current || guncelHesap.current!==orderId || (!force && (kayitKilit.current || yazim!==yazimNo.current))) return false;
    if (o && Array.isArray(its)) {
      setOrder(o); setItems(its);
      const uyumlu=["paid","debt","cancelled"].includes(o.status) || Math.abs(tutarHesapla(its)-Number(o.total))<0.005;
      return uyumlu ? its : null;
    }
    if (force) setYuklemeHatasi(true);
    return false;
  };

  useEffect(() => {
    setKayitUyari(""); setDonuluyor(false); setKayitSuruyor(false); setStokBakiliyor(false);
    setOdemeBekleyen(null); setTakeawayMode(false);
    geriBekliyor.current=false; kayitKilit.current=false;
    guncelHesap.current = orderId;
    load();
    return () => {
      ++okuma.current;
      guncelHesap.current = null; // sayfadan cikildi (hesap degistiyse yukarida yeniden dolar)
      const onceki = yazici.current;
      yazici.current = null;
      onceki?.flush();
    };
  }, [orderId]);

  useEffect(() => {
    if (!kayitSuruyor) return;
    const flush = () => { if (document.hidden) yazici.current?.flush(); };
    const ayril = e => { if (kayitKilit.current) { yazici.current?.flush(); e.preventDefault(); e.returnValue=""; } };
    document.addEventListener("visibilitychange",flush);
    window.addEventListener("beforeunload",ayril);
    return () => {
      document.removeEventListener("visibilitychange",flush);
      window.removeEventListener("beforeunload",ayril);
    };
  }, [kayitSuruyor]);

  // Derin baglanti: Masalar'daki (+) ve baska girisler ?ekle=1 ile gelir. Yalniz
  // mount'ta okunur ve URL'den silinir — odeme sayfasindan geri donuste
  // alt sayfa yeniden acilmasin.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.get("ekle") === "1") {
      setEkleAcik(true);
      otoAcildi.current = true;
      navigate(location.pathname, { replace: true });
    }
  }, [orderId]);

  // Bos acik hesapta (masadan yeni acildi) alt sayfa kendiliginden acilir; bir
  // kez. Realtime tazelemesi items'i yeniden bos getirse bile acmaz.
  useEffect(() => {
    if (loading || !order || otoAcildi.current) return;
    otoAcildi.current = true;
    if (items.length === 0 && !["paid","cancelled","debt"].includes(order.status)) {
      setEkleAcik(true);
      setDetayAcik(true);
    }
  }, [loading]);

  // Alt sayfa acikken arkadaki sayfa kaymasin (iOS backdrop'tan kaydiriyor).
  useEffect(() => {
    if (!ekleAcik) return;
    const onceki = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = onceki; };
  }, [ekleAcik]);

  useEffect(() => {
    let t = null, bitti = false;
    const refresh = () => {
      clearTimeout(t);
      t = setTimeout(async () => {
        if (kayitKilit.current || yazimlar.current.size) { refresh(); return; }
        const yazim = yazimNo.current;
        await loadOrderOnly();
        if (!bitti && yazim !== yazimNo.current) refresh();
      }, 300);
    }; // art arda olaylari tek tazelemeye indir
    const ch = supabase.channel("order-detail-" + orderId)
      .on("postgres_changes", {event:"*", schema:"public", table:"order_items", filter:"order_id=eq."+orderId}, refresh)
      .on("postgres_changes", {event:"*", schema:"public", table:"orders", filter:"id=eq."+orderId}, refresh)
      .subscribe();
    return () => { bitti = true; clearTimeout(t); supabase.removeChannel(ch); };
  }, [orderId]);

  // Üye fiyatlarını üyelik değiştiğinde ve uygulama yeniden görünür olduğunda güncelle.
  useEffect(() => {
    const cid = order?.customer_id;
    if (!cid) { setMemberPrices({}); setFiyatSahibi(null); return; }
    let active = true;
    const yenile = () => loadMemberPrices(cid, () => active);
    yenile();
    const ch = supabase.channel("uye-fiyat-" + orderId)
      .on("postgres_changes", { event: "*", schema: "public", table: "member_discounts", filter: "customer_id=eq." + cid }, yenile)
      .subscribe();
    const gorunur = () => { if (document.visibilityState === "visible") yenile(); };
    document.addEventListener("visibilitychange", gorunur);
    window.addEventListener("focus", yenile);
    return () => {
      active = false;
      supabase.removeChannel(ch);
      document.removeEventListener("visibilitychange", gorunur);
      window.removeEventListener("focus", yenile);
    };
  }, [order?.customer_id, orderId, fiyatDeneme]);

  // Toplami yerel listeden hesapla, siparise arka planda yaz (UI beklemez)
  // İkram geri alınınca satırın kampanya ya da üye fiyatını koru.
  //
  // "Kim veriyor?" sorusu sart: sahipler (admin) siparis girmiyor ama kendi
  // misafirine ikram ediyor — cocuklar ikrami onlarin adina isaretleyebilsin.
  const ikramsizFiyat = (it) => {
    // product_price zaten happy hour ve secenek farkini icerir (addProduct);
    // ustune kampanya yuzdesi ve uye fiyati, eklerken oldugu sirayla.
    const p = products.find(x => x.id === it.product_id);
    let fp = Number(it.product_price) || 0;
    if (p) {
      fp = fp * (100 - (indirimAcik() ? Number(p.instant_discount_pct || 0) : 0)) / 100;
      const mp = memberPriceFor(p);
      if (mp != null) fp = Math.min(fp, mp);
    }
    // Kasada verilmis kalem indirimi de geri gelir.
    return Math.max(0, Math.round(fp) - Math.round(Number(it.manual_discount) || 0));
  };

  // Kalem indirimi: adet basina TL. Taban = indirimsiz fiyat (uye/kampanya/
  // happy hour dahil), final = taban − indirim. Kim verdi ve neden kalemde
  // kalir; sifir indirim kaydi temizler. Ikramli kalemde dugme yok (zaten 0).
  const applyDiscount = async (it, tutar, not) => {
    const taban = Math.max(0, Math.round(Number(it.final_price) + (Number(it.manual_discount) || 0)));
    const ind = Math.min(taban, Math.max(0, Math.round(Number(tutar) || 0)));
    const patch = {
      manual_discount: ind,
      final_price: Math.max(0, taban - ind),
      discount_note: ind > 0 ? (String(not || "").trim() || null) : null,
      // Kim verdi kalemde DURMAZ: order_items'i herkes okur. Izi sunucudaki
      // tetik (trg_indirim_denetim) auth.uid()'den alip discount_audit'e
      // yazar; onu yalniz sahip okur (20260906_indirim_denetimi).
    };
    const next = items.map(i => i.id === it.id ? { ...i, ...patch } : i);
    setItems(next); syncTotal(next);
    const { error } = await izle(supabase.from("order_items").update(patch).eq("id", it.id));
    if (error) { uyar("İndirim kaydedilemedi: " + error.message); loadOrderOnly(); toplamiDuzelt(orderId); }
  };
  const toggleTreat = (it) => {
    if (it.is_treat) { applyTreat(it, null); return; } // geri alma tek dokunus
    // Ikram SATIRIN TAMAMINI ₺0 yapar. Satirin bir adedi parayla odendiyse o
    // adedin fiyati da silinir, alinan para cirodan duserdi. Odenmis satir
    // ikram edilmez; kalan adet "Taşı" ile yeni hesaba alinir, orada ikram
    // edilir (kaldir + yeniden ekle mutfaga yeni siparis dusururdu).
    if (Number(it.odenen_adet) > 0) {
      const odenen = Number(it.odenen_adet), kalan = Math.max(0, Number(it.quantity || 0) - odenen);
      setDuzBilgi({ tur: "uyari", sure: 9000, id: Date.now(), metin: kalan > 0
        ? `${it.product_name}: ${odenen} adedi ödendi, bu satır ikram edilmez. Kalan ${kalan} adet için: satırdaki "Taşı" ile yeni hesaba al, orada ikram et.`
        : `${it.product_name} ödendi. Ödenmiş ürün ikram edilmez.` });
      return;
    }
    setTreatModal(it);
  };
  const applyTreat = async (it, verenId) => {
    const patch = verenId
      ? { is_treat: true, final_price: 0, treated_by: verenId }
      : { is_treat: false, final_price: ikramsizFiyat(it), treated_by: null };
    const next = items.map(i => i.id === it.id ? { ...i, ...patch } : i);
    setItems(next); syncTotal(next);
    const { error } = await izle(supabase.from("order_items").update(patch).eq("id", it.id));
    if (error) { uyar("İkram işaretlenemedi: " + error.message); load(); toplamiDuzelt(orderId); }
  };
  // Secim listesi: islemi yapan + sahipler (admin). Ayni kisi iki kez cikmasin.
  const treatVerenler = () => {
    const liste = [];
    if (staffUser) liste.push({ id: staffUser.id, ad: staffUser.name, ben: true });
    staffList.filter(s => s.role === "admin" && s.id !== staffUser?.id)
      .forEach(s => liste.push({ id: s.id, ad: s.name, ben: false }));
    return liste;
  };
  const verenAdi = (id) => {
    const s = staffList.find(x => x.id === id);
    return s ? s.name.split(" ")[0] : "";
  };

  // SUREN YAZIMLAR (izgara ve hesap detayi; siparis ekraninin kendi yazicisi
  // var). Tahsilat bunlar bitmeden yapilmaz — bkz. hesapHazir.
  const izle = (istek) => {
    const soz = Promise.resolve(istek).catch(error => ({ data: null, error }));
    ++yazimNo.current; yazimlar.current.add(soz);
    soz.then(() => yazimlar.current.delete(soz));
    return soz;
  };
  // HESAP TOPLAMI tek sirada yazilir, bekleyenlerden yalniz sonuncusu gider.
  // Her dokunus ayri istek atinca gec varan ESKI tutar yenisinin ustune
  // yaziyordu; kasa o eksik tutari tahsil edebilirdi.
  const toplamBekleyen = useRef(new Map()); // hesap -> tutar
  const toplamYaziyor = useRef(false);
  const toplamYaz = async () => {
    toplamYaziyor.current = true;
    while (toplamBekleyen.current.size) {
      const [id, tutar] = toplamBekleyen.current.entries().next().value;
      toplamBekleyen.current.delete(id);
      for (let n = 0; n < 2; n++) {
        // Asili kalan istek yeni toplami 20 sn bekletmesin; kapanmis hesabin
        // toplami da gec gelen yazimla degismesin.
        const kes = new AbortController();
        const sure = setTimeout(() => kes.abort(), 4000);
        const { error } = await supabase.from("orders").update({ subtotal: tutar, total: tutar }).eq("id", id)
          .in("status", ["open","sent","preparing","ready"]).abortSignal(kes.signal);
        clearTimeout(sure);
        if (!error || toplamBekleyen.current.has(id)) break;
      }
    }
    toplamYaziyor.current = false;
  };
  const syncTotal = (list) => {
    const sum = list.reduce((s,i) => s + (Number(i.final_price)||0) * (Number(i.quantity)||0), 0);
    setOrder(prev => prev ? { ...prev, subtotal: sum, total: sum } : prev);
    toplamBekleyen.current.set(orderId, sum);
    if (!toplamYaziyor.current) izle(toplamYaz());
    return sum;
  };
  // Kalem yazimi TUTMADI ama toplami yazilmis olabilir: toplami sunucudaki
  // kalemlerden yeniden yaz. Hesaptan cikilmis olsa da calisir; yoksa odeme
  // sayfasi hic kaydedilmemis urunun parasini isterdi.
  const toplamiDuzelt = async (id) => {
    for (let n = 0; n < 5; n++) {
      while (yazimlar.current.size) await Promise.all([...yazimlar.current]);
      const yazim = yazimNo.current;
      const { data } = await supabase.from("order_items").select("quantity, final_price").eq("order_id", id);
      if (yazim !== yazimNo.current) continue; // arada yazildi: okunan eski
      if (!Array.isArray(data)) { await new Promise(r => setTimeout(r, 1500)); continue; }
      toplamBekleyen.current.set(id, data.reduce((t, i) => t + (Number(i.final_price)||0) * (Number(i.quantity)||0), 0));
      if (!toplamYaziyor.current) await izle(toplamYaz());
      if (guncelHesap.current === id) loadOrderOnly();
      return;
    }
  };

  // ADET FARK OLARAK YAZILIR ("1 artir"), mutlak deger degil ("3 yap"): iki
  // cihaz ayni satira dokununca birinin dokunusu siliniyordu. Sunucu fonksiyonu
  // henuz kurulmadiysa (yayin ani) eski yol kullanilir.
  const adetYaz = async (id, fark, hedef) => {
    const sonuc = await supabase.rpc("nip_kalem_adet", { p_kalem: id, p_degisim: fark });
    return sonuc.error?.code === "PGRST202"
      ? supabase.from("order_items").update({ quantity: hedef }).eq("id", id)
      : sonuc;
  };

  // Baglanti koptuysa (sunucu kodu yok) artis sunucuya islenmis OLABILIR.
  // "Eklenemedi, tekrar dene" denirse kasiyer bir fazla ekler ve parasi alinir.
  const adetHatasi = (ne, hata) => uyar(hata.code ? ne + ": " + hata.message
    : "Bağlantı koptu, sonuç belli değil. Adede bak, yanlışsa düzelt.");

  // Take away: sicak icecek -> karton bardak, soguk -> pet. Sert alkolde yok.
  const canTakeaway = (p) => p?.takeaway_cup === "hot" || p?.takeaway_cup === "cold";

  const toggleItemTakeaway = async (it) => {
    const val = !it.is_takeaway;
    setItems(prev => prev.map(i => i.id === it.id ? { ...i, is_takeaway: val } : i));
    if (String(it.id).startsWith("temp-")) return;
    const { error } = await supabase.from("order_items").update({ is_takeaway: val }).eq("id", it.id);
    if (error) {
      setItems(prev => prev.map(i => i.id === it.id ? { ...i, is_takeaway: !val } : i));
      uyar("Değiştirilemedi: " + error.message);
    }
  };

  // SIK EKLEDIKLERIN: bu garsonun son 30 gunde en cok ekledigi alti urun.
  // Parti menusu acikken kasa listesi de kisilir. tumMenu = gecici cikis:
  // musteri parti disi bir sey isterse satis engellenmesin.
  const [partiAktif, setPartiAktif] = useState(false);
  const [partiAdet, setPartiAdet] = useState(0);
  const [tumMenu, setTumMenu] = useState(false);
  useEffect(() => {
    const magaza = staffUser?.store_ids?.[0];
    if (!magaza) return;
    let iptal = false;
    supabase.rpc("nip_parti_durum", { p_store_id: magaza }).then(({ data, error }) => {
      // Okunamazsa son bilinen durum kalir: bir anlik kopma partinin ortasinda
      // ekrani normal duzene dondurmesin (ilk aciliste zaten kapali).
      if (iptal || error) return;
      const d = partiDurumOku(data, error);
      setPartiAktif(d.aktif); setPartiAdet(d.urunSayisi);
    });
    return () => { iptal = true; };
    // Her hesapta yeniden sorulur: partide ekran gece boyu ayni sayfada kalir,
    // parti bitince (ya da baslayinca) siradaki hesapta duzen degissin.
  }, [staffUser?.id, orderId]);

  // PARTI IZGARASI — yatay tablette liste yerine serit duzeni (PartiKasa).
  // Uc kosul birden: genis ekran + parti modu acik + bu cihaz icin acik.
  //
  // CIHAZ TERCIHI neden ayri: genis ekran tek basina yetmiyor, mutfaktaki
  // dizustu de 1366px. Varsayilan kural "genis VE dokunmatik" — yani yatay
  // tablet kendiliginden izgaraya gecer, fareli ekran gecmez. Tercih
  // localStorage'da, yani CIHAZA ait: tablet izgarada kalirken ayni hesabi
  // telefondan acan garson listeyi gorur. Degistirmek: izgarada "Liste",
  // listede "Parti ızgarası" dugmesi.
  const masaustu = useMasaustu();
  const genisEkran = useGenisEkran();
  const dokunmatik = useDokunmatik();
  const [izgaraTercihi, setIzgaraTercihi] = useState(() => {
    try { return localStorage.getItem("nip_parti_izgara"); } catch (e) { return null; }
  });
  const izgaraSec = (deger) => {
    setIzgaraTercihi(deger);
    try { localStorage.setItem("nip_parti_izgara", deger); } catch (e) { /* gizli sekme: oturumluk kalsin */ }
  };
  const izgaraUygun = genisEkran && partiAktif;
  const partiKasaAcik = izgaraUygun && (izgaraTercihi === "acik" || (izgaraTercihi == null && dokunmatik));

  // Hızlı ekranda ürün girişi açık kalır. Tahsilat kayıt tamamlanınca açılır.
  const hizliMod = PROFIL === "nip" && !klasik;
  const hizliEkleme = hizliMod && ekleAcik && !partiKasaAcik;
  const fiyatBekle = !!order?.customer_id && fiyatSahibi !== order.customer_id;

  useEffect(() => {
    setHizliAdet(1);
    setHizliKat("sik");
    setProdSearch("");
    setKlasik(false);
  }, [orderId]);
  useEffect(() => {
    if (!ekleAcik || partiKasaAcik) setHizliAdet(1);
  }, [ekleAcik, partiKasaAcik]);

  const isimKaydet = async (id, ad) => {
    if (kayitUyari || kayitKilit.current || !ad) return;
    const patch = { customer_id: id, customer_name: ad };
    const { error, data } = await supabase.from("orders").update(patch).eq("id", orderId)
      .in("status", ["open","sent","preparing","ready"]).select("id").single();
    if (error || !data) throw error || new Error("Adisyon kapalı");
    if (guncelHesap.current !== orderId) return;
    setCustomerNameEdit(ad);
    setOrder(prev => ({ ...prev, ...patch }));
    setHizliKurulu(null);
  };

  const geriDon = () => {
    if (tahsilBusy || stokBakiliyor || kayitUyari) return;
    if (!kayitKilit.current) { navigate(sonListe(),{replace:true}); return; }
    if (!yazici.current || yazici.current.stopped) return;
    geriBekliyor.current=true; setDonuluyor(true);
    yazici.current.flush();
  };

  const hizliYaz = (it, ekle, delta) => {
    if (guncelHesap.current!==orderId || geriBekliyor.current || tahsilBusy ||
        (kayitKilit.current && !yazici.current) || kayitUyari) return;
    if (!yazici.current) {
      const aktif = () => guncelHesap.current===orderId && yazici.current===q;
      const bitir = () => {
        ++okuma.current;
        yazici.current=null;
        kayitKilit.current=false;
        setKayitSuruyor(false);
        setDonuluyor(false);
      };
      const q = hizliKayit({
        db:supabase, order, items,
        onView(rows,amount,focus) {
          if (!aktif()) return;
          setItems(rows);
          setOrder(prev=>({...prev,subtotal:amount,total:amount}));
          setSonEklenen(focus);
        },
        onDone() {
          if (!aktif()) return;
          const cik=geriBekliyor.current;
          geriBekliyor.current=false;
          bitir();
          if (cik) navigate(sonListe(),{replace:true});
        },
        async onError() {
          if (!aktif()) return;
          geriBekliyor.current=false; setDonuluyor(false);
          setSonEklenen(null);
          let ok=null;
          try { ok=await loadOrderOnly(true); } catch { /* Doğrulanana dek işlemleri durdur. */ }
          if (!aktif()) return;
          if (!ok) setYuklemeHatasi(true);
          setKayitUyari(kayitFarki(q.items,ok));
          bitir();
        }
      });
      yazici.current=q;
    }
    if (!yazici.current.change(it,ekle,delta)) {
      if (!kayitKilit.current) yazici.current=null;
      uyar("Adet değiştirilemedi. Adisyonu kontrol et.");
      return;
    }
    ++okuma.current;
    kayitKilit.current=true; setKayitSuruyor(true);
    setHizliKurulu(null);
    if (ekle) setHizliAdet(1);
  };

  const hizliDuzelt = (it,delta) => {
    if (!it || tahsilBusy || geriBekliyor.current || kayitUyari ||
        ["paid","debt","cancelled"].includes(order?.status)) return;
    if (!adetDegisebilir(it)) {
      if (delta<0 && !kayitKilit.current) setKaldirKalem(it);
      return;
    }
    hizliYaz(it,null,delta);
  };

  // Aksam trafiginde "latte" yazip aramak yerine tek dokunus.
  const [sikUrunler, setSikUrunler] = useState([]);
  // Tam siklik sirasi (urun id'leri). Parti menusunde sabitlerden sonraki
  // urunler buna gore dizilir — lib/partiSik.js.
  const [sikSira, setSikSira] = useState([]);
  // Mekanin genel cok satanlari (butun calisanlar). Parti kapaliyken Sik'ta
  // calisanin kendi gecmisinden sonra gelir; parti menusunde "kalanlar" buna
  // gore dizilir (parti tableti ortak hesap, kendi gecmisi neredeyse bos).
  const [genelSira, setGenelSira] = useState([]);
  // Mekanin BU SAAT DILIMINDE (gunduz / aksam) cok satanlari. Parti kapaliyken
  // Sik'in ilk kademesi — lib/partiSik.js normalSik.
  const [dilimSira, setDilimSira] = useState([]);
  const partiSira = genelSira.length ? genelSira : sikSira;
  useEffect(() => {
    if (!staffUser?.id || !products.length || PROFIL==="nip") return;
    const otuzGunOnce = new Date(Date.now() - 30 * 86400000).toISOString();
    supabase.from("order_items")
      .select("product_id, orders!inner(staff_id, created_at)")
      .eq("orders.staff_id", staffUser.id)
      .gte("orders.created_at", otuzGunOnce)
      .limit(2000)
      .then(({ data, error }) => {
        if (error || !data) return;
        const say = {};
        data.forEach(r => { if (r.product_id) say[r.product_id] = (say[r.product_id] || 0) + 1; });
        const ilk = Object.entries(say).sort((a, b) => b[1] - a[1]).slice(0, PROFIL==="nip" ? 8 : 6)
          .map(([id]) => products.find(p => p.id === id))
          .filter(p => p && p.is_available);
        setSikUrunler(ilk);
      });
  }, [staffUser?.id, products.length]);

  // ek = { variantName, price } — beden/tutar sayfasindan geri donerken dolu
  // gelir. Eskiden ikisi de tarayicinin prompt() kutusuyla soruluyordu: kasada,
  // musteri karsisinda, bedeni ELLE yazdiriyordu ("Gecersiz beden: M " diye
  // geri ceviriyordu). Simdi ikisi de alt sayfa; addProduct oradan AYNI
  // noktadan devam etsin diye yeniden girilebilir yazildi.
  const addProduct = async (p, selOpts = null, ek = null) => {
    if (["paid","debt","cancelled"].includes(order?.status) || order?.id!==orderId || tahsilBusy ||
        geriBekliyor.current || kayitUyari || (kayitKilit.current && !(hizliEkleme && yazici.current))) return;
    if (PROFIL==="nip" && fiyatBekle) { uyar("Üye fiyatları henüz yüklenmedi."); return; }
    // Secenekli urun (sarap kadeh/sise, doner malzemeleri...): musteri menusundeki
    // gibi secim sart — yoksa sise sarap kadeh fiyatindan yazilirdi
    if (!selOpts && p.has_options && p.options_config?.groups?.length) {
      setOptModal({ p, sel: {} });
      return;
    }
    // Bedenli raf urunu: hangi beden satildi?
    let variantName = ek?.variantName ?? null;
    const vs = Array.isArray(p.variants) ? p.variants.filter(v => v?.name) : [];
    if (vs.length) {
      if (!variantName) {
        const avail = vs.filter(v => Number(v.stock) > 0);
        if (!avail.length) { uyar(p.name + " — tüm bedenler tükendi"); return; }
        // Secenek penceresinde beden zaten secildiyse (Shop tisortleri: "Beden"
        // grubu ile variants ayni bedenleri tasir) ikinci kez sorulmaz. Secilen
        // beden tukendiyse yine sorulur ki stokta olana yonlendirsin.
        const secilenler = Object.values(selOpts || {}).flat().map(s => String(s ?? "").trim().toLowerCase());
        const hit = avail.find(v => secilenler.includes(v.name.toLowerCase()));
        if (!hit) { setBedenModal({ p, selOpts }); return; }
        variantName = hit.name;
      }
    } else if (!hizliEkleme && p.track_stock && Number(p.retail_stock) <= 0) {
      // Bilerek tarayici kutusu (confirm): bu soru JS'i DURDURMALI. Surekli
      // kamera okuyucu ya da el okuyucusu arkada urun eklemeye devam ederse
      // soru baska urunle karisir, hesap toplami eski listeyle yazilir.
      if (!window.confirm(p.name + " stokta görünmüyor. Yine de eklensin mi?")) return;
    }
    // Fiyati 0 olan urunler (magaza: tisort, seramik...) icin tutar kasada sorulur
    let price = Number(p.price) || 0;
    if (price <= 0) {
      if (ek?.price == null) { setFiyatModal({ p, selOpts, variantName, tutar: "" }); return; }
      price = Number(ek.price);
      if (!price || price <= 0) return;
    }
    // Happy hour saatindeyse taban fiyat indirimli fiyattir (menu ile ayni hesap);
    // yalniz uyelere acikken hesaba uye bagli degilse liste fiyati kalir.
    if (indirimAcik() && hhPrices[p.id] != null && Number(p.price) > 0) price = Number(hhPrices[p.id]);
    // Secenek fiyat farki indirim yuzdesinden ONCE eklenir — musteri menusundeki
    // calcPrice ile ayni sira, iki kanal ayni urune ayni fiyati yazsin
    price += optionMod(p, selOpts);
    // Kampanya fiyati ile uye fiyati karsilastirilir; musteri DUSUK olani oder
    let fp = price * (100 - (indirimAcik() ? Number(p.instant_discount_pct || 0) : 0)) / 100;
    const mp = memberPriceFor(p);
    if (mp != null) fp = Math.min(fp, mp);
    // Raf urunleri mutfaga gitmez, bildirim tetiklemez: yalniz personel
    // kategorisi, Shop kategorisi ya da stok takipli urun. Sunucu da ayni
    // kurali zorlar (20261013_izipizi_raf.sql); bu satir ekranin hemen dogru
    // gostermesi icin.
    const cat = categories.find(c => c.id === p.category_id);
    const isRetail = !!cat?.staff_only || !!cat?.show_in_shop || !!p.track_stock;
    const row = {
      order_id: orderId,
      product_id: p.id,
      product_name: p.name + (p.brand ? " (" + p.brand + ")" : "") + (variantName ? " · " + variantName : ""),
      variant_name: variantName,
      product_price: price,
      final_price: Math.round(fp),
      quantity: 1,
      kitchen_status: isRetail ? "served" : "pending",
      sent_to_kitchen: !isRetail,
      store_id: p.store_id || order?.origin_store_id,
      kitchen_destination_store_id: p.kitchen_destination_store_id || p.store_id || order?.origin_store_id,
      // "Paket" modu acikken eklenen icecekler gotur olarak isaretlenir
      is_takeaway: takeawayMode && canTakeaway(p),
      selected_options: selOpts || null,
      // Haftalik lig: kalemi kim ekledi. Siparisi baskasi acmis olabilir.
      added_by: staffUser?.id || null,
    };
    // AYNI KALEMI BIRLESTIR. Her dokunus yeni satir aciyordu: parti izgarasinda
    // uc bira icin karta uc kez dokunulunca hesapta uc ayri "Efes Fıçı" satiri
    // cikiyor, kasiyer bir bakista "kac bira?" sorusunu cevaplayamiyordu.
    // Garson zaten bugun de tek satir + adet uretiyor (listede ekleyip + ile
    // artirarak), yani bu veri sekli yeni degil — dokunarak eklemeyi ayni
    // sekle getiriyoruz.
    //
    // Birlesme KOSULLARI dar tutuldu, her biri bir seyi korur:
    //   kitchen_status "pending"  -> mutfaga gitmis/hazirlanan kalemi sessizce
    //                                degistirmeyelim; mutfak eski adedi gordu.
    //   odenen_adet 0             -> bolunmus odemede kismi odenmis satirin
    //                                adedini artirmak odenen/kalan hesabini bozar.
    //   fiyat + secenek + beden + paket ayni, ikram ve elle indirim yok
    //                             -> farkli fiyatli ya da ikram edilmis ayni
    //                                urun ayri satir kalmali.
    const ayniMi = (i) =>
      i.product_id === row.product_id &&
      i.product_name === row.product_name &&
      Number(i.final_price) === Number(row.final_price) &&
      (i.kitchen_status === "pending") &&
      !Number(i.odenen_adet) &&
      !i.is_treat &&
      !Number(i.manual_discount) &&
      !!i.is_takeaway === !!row.is_takeaway &&
      JSON.stringify(i.selected_options ?? null) === JSON.stringify(row.selected_options ?? null) &&
      String(i.id).slice(0, 5) !== "temp-"; // daha kaydedilmemis satira dokunma
    const mevcut = (yazici.current?.items || items).find(i=>ayniMi(i) && (!hizliEkleme || adetDegisebilir(i)));
    if (hizliEkleme) {
      if (variantName || p.track_stock) {
        if (kayitKilit.current) { uyar("Önceki kayıt bitince stoklu ürünü tekrar seç."); return; }
        ++okuma.current;
        setStokBakiliyor(true);
        // Raf stoğu kalem eklenince sunucuda düşer. Açık adisyondaki eski
        // satırları ikinci kez düşmeden güncel beden stoğunu denetle.
        kayitKilit.current = true;
        setKayitSuruyor(true);
        setHizliKurulu(null);
        try {
          const { data: raf, error } = await supabase.from("products")
            .select("retail_stock,variants,is_available").eq("id",p.id).single();
          if (guncelHesap.current !== orderId) return;
          if (error || !raf) throw error || new Error("Ürün okunamadı");
          if (!raf.is_available) { uyar("Ürün artık satışta değil."); return; }
          if (variantName) {
            const secilen = Array.isArray(raf.variants) && raf.variants.find(v => v?.name === variantName);
            if (!secilen || !(Number(secilen.stock) >= hizliAdet)) {
              uyar("Bu beden için stok yetersiz. Adedi kontrol et."); return;
            }
          } else if (Number(raf.retail_stock || 0) < hizliAdet &&
              !window.confirm(p.name + " için raftaki stok yetersiz. Yine de eklensin mi?")) return;
        } catch {
          uyar("Stok kontrol edilemedi. Ürün eklenmedi, tekrar dene."); return;
        } finally {
          if (guncelHesap.current===orderId) {
            kayitKilit.current = false;
            setStokBakiliyor(false);
            setKayitSuruyor(false);
          }
        }
      }
      return hizliYaz(mevcut, row, hizliAdet);
    }
    if (mevcut) {
      const yeni = Number(mevcut.quantity || 0) + 1;
      const iyimser = items.map(i => i.id === mevcut.id ? { ...i, quantity: yeni } : i);
      setItems(iyimser); syncTotal(iyimser);
      const { error: hata } = await izle(adetYaz(mevcut.id, 1, yeni));
      if (hata) {
        adetHatasi("Ürün eklenemedi", hata);
        // Yalniz BU dokunus geri alinir; gercek adet sunucudan okunur.
        if (guncelHesap.current === orderId) {
          setItems(prev => prev.map(i => i.id === mevcut.id ? { ...i, quantity: Math.max(1, Number(i.quantity) - 1) } : i));
          loadOrderOnly();
        }
        toplamiDuzelt(orderId);
        return;
      }
      setSonEklenen({ id: mevcut.id, ad: mevcut.product_name, adet: yeni });
      return;
    }

    // Once ekranda goster (aninda tepki), sonra kaydet
    const tempId = "temp-" + Date.now();
    const optimistic = [...items, { ...row, id: tempId, created_at: new Date().toISOString() }];
    setItems(optimistic);
    syncTotal(optimistic);
    const { data: saved, error } = await izle(supabase.from("order_items").insert(row).select().single());
    // Bu arada siradaki hesaba gecildiyse onun listesine dokunma.
    if (guncelHesap.current !== orderId) { if (error) { uyar("Ürün eklenemedi: " + error.message); toplamiDuzelt(orderId); } return; }
    if (error) {
      setItems(prev => { const back = prev.filter(i => i.id !== tempId); syncTotal(back); return back; });
      uyar("Ürün eklenemedi: " + error.message);
      return;
    }
    setItems(prev => prev.map(i => i.id === tempId ? saved : i));
    // GERI AL icin son eklenen kalem. Yanlis eklenen urunu silmenin tek yolu
    // adedi sifira indirmekti; mutfaga gitmisse hic silinmiyordu.
    setSonEklenen({ id: saved.id, ad: saved.product_name, adet: saved.quantity || 1 });
  };

  // Son eklenen kalemi geri al. Mutfaga gitmisse silmiyoruz — iptal/ikram yolu var.
  const sonEklenenGeriAl = async () => {
    if (!sonEklenen || kayitKilit.current || tahsilBusy) return;
    const it = items.find(i => i.id === sonEklenen.id);
    if (!it) { setSonEklenen(null); return; }
    // Mutfaga gitmis ya da odenmis kalem: neden sorulur (sunucu kaydeder).
    if (!adetDegisebilir(it)) {
      setSonEklenen(null);
      setKaldirKalem(it);
      return;
    }
    if (sonEklenen.sonAdet) {
      if (Number(it.quantity)!==Number(sonEklenen.adet)) {
        setSonEklenen(null); uyar("Adet değişti. Adisyonu kontrol et."); return;
      }
      return hizliYaz(it, null, -sonEklenen.sonAdet);
    }
    // "Geri al" = SON DOKUNUSU geri al, satiri silmek degil. Ayni kalem artik
    // birlestigi icin (ucuncu biranin adedi 3 olur) satiri komple silmek uc
    // birayi birden ucururdu — kasiyer bir fazla dokundugu icin. Adet 1'den
    // buyukse bir dusurulur, 1 ise satir silinir.
    if (Number(it.quantity) > 1) {
      const azalt = Number(it.quantity) - 1;
      const iyimser = items.map(i => i.id === it.id ? { ...i, quantity: azalt } : i);
      setItems(iyimser); syncTotal(iyimser);
      setSonEklenen({ id: it.id, ad: it.product_name, adet: azalt });
      const { error: hata } = await izle(adetYaz(it.id, -1, azalt));
      if (hata) { adetHatasi("Geri alınamadı", hata); loadOrderOnly(); toplamiDuzelt(orderId); }
      return;
    }
    const next = items.filter(i => i.id !== sonEklenen.id);
    setItems(next); syncTotal(next); setSonEklenen(null);
    const { error } = await izle(supabase.from("order_items").delete().eq("id", sonEklenen.id));
    if (error) { uyar("Geri alınamadı: " + error.message); loadOrderOnly(); toplamiDuzelt(orderId); }
  };

  const changeQty = async (itemId, delta) => {
    const it = items.find(i => i.id === itemId);
    if (!it || tahsilKilit.current) return; // odeme alinirken adet degismez
    const newQty = it.quantity + delta;
    // Mutfaga gitmis (ya da raf) ve odenmis kalem dogrudan azaltilmaz: neden
    // sorulur, sunucu kaydeder ve mutfak ekranini gunceller.
    if (delta < 0 && (it.kitchen_status !== "pending" || Number(it.odenen_adet) > 0)) {
      setKaldirKalem(it);
      return;
    }
    if (newQty <= 0) {
      const next = items.filter(i => i.id !== itemId);
      setItems(next); syncTotal(next);
      // Adet 1'de "−" kalemi SILER: sessiz olmasin, "son eklenen" seridi de
      // silinmis kalemi gostermeye devam etmesin.
      if (sonEklenen?.id === itemId) setSonEklenen(null);
      const { error } = await izle(supabase.from("order_items").delete().eq("id", itemId));
      if (error) { uyar("Silinemedi: " + error.message); loadOrderOnly(); toplamiDuzelt(orderId); }
      else setDuzBilgi({ metin: it.product_name + " silindi", id: Date.now() });
    } else {
      const next = items.map(i => i.id === itemId ? { ...i, quantity: newQty } : i);
      setItems(next); syncTotal(next);
      const { error } = await izle(adetYaz(itemId, delta, newQty));
      if (error) { adetHatasi("Güncellenemedi", error); loadOrderOnly(); toplamiDuzelt(orderId); }
    }
  };

  // Ikisi de kutudan cikinca (onBlur) calisir. Kayit tutmazsa SOYLER: eskiden
  // sessizdi, garson notu yazdim saniyor, mutfak gormuyordu. Dokunulmamis
  // kutudan cikista ses yok (kaybolan bir sey yok). Giden veri ayni.
  const saveCustomerName = async () => {
    const yeni = customerNameEdit.trim() || null;
    const degisti = yeni !== (order?.customer_name || null);
    if (!degisti) return;
    const { error } = await supabase.from("orders").update({ customer_name: yeni }).eq("id", orderId);
    if (error) { if (degisti) uyar("İsim kaydedilemedi: " + personelHata(error)); return; }
    loadOrderOnly();
  };
  const saveOrderNote = async () => {
    const yeni = orderNote.trim() || null;
    const degisti = yeni !== (order?.note || null);
    if (!degisti) return;
    const { error } = await supabase.from("orders").update({ note: yeni }).eq("id", orderId);
    if (error) { if (degisti) uyar("Not kaydedilemedi: " + personelHata(error)); return; }
    if (degisti) setDuzBilgi({ metin: yeni ? "Not kaydedildi" : "Not silindi", id: Date.now() });
    loadOrderOnly();
  };

  // Iptal nedeni zorunlu: sunucu dogrudan "cancelled" yazmayi reddeder.
  const cancelOrder = () => setIptalAcik(true);

  // Kasada devamlilik: bu siparisin odeme penceresi direkt acilir
  const goToPayment = async (method) => {
    if (kayitUyari || kayitKilit.current || tahsilBusy || tahsilKilit.current || ["paid","debt","cancelled"].includes(order?.status)) return;
    // Odeme sayfasi tutari sunucudan okur: yarim kalmis yazimla gidilmez.
    tahsilKilit.current = true; setTahsilBusy(true);
    try { if (!(await hesapDogrula(hizliTutar)) || guncelHesap.current !== orderId) return; }
    finally { tahsilKilit.current = false; setTahsilBusy(false); }
    const extra=method==="debt" || method==="split" ? "&method="+method : "";
    if (hizliEkleme) navigate("/payment?order="+orderId+extra+"&from=quick",{replace:true});
    else navigate("/payment?order=" + orderId + extra);
  };

  // HIZLI TAHSILAT — parti izgarasindan tek dokunusla tamamini al.
  // KENDI ODEME YOLUNU ACMIYOR: PaymentPage ile BIREBIR ayni nip_odeme_al
  // cagrisi, p_kalemler = null (= kalanin tamami, hesap kapanir). Defter,
  // puan, vardiya ozeti, borc — hepsi ayni transaction'da, tek kaynak.
  // Bolme / indirim / borc / puan gerekiyorsa "Diğer ödeme" ekranina gider.
  //
  // PARTI KASASI (izgara ya da parti acikken siparis ekrani) — sahip,
  // 31.12.2026: "Kart ya da nakite bir kere vurup onay istemeden direkt ödeme
  // almak ve aynı pencerede kalmak istiyorum." TEK dokunus tahsil eder,
  // ardindan siradaki musterinin bos hesabi ayni ekranda acilir. Gunduz
  // (parti kapali) ve hesap detayinda onay ve listeye donus aynen durur.
  const partiKasasi = partiKasaAcik || (partiAktif && hizliEkleme);
  const [tahsilBusy, setTahsilBusy] = useState(false);
  const tahsilKilit = useRef(false);   // ayni anda iki tahsilat baslamasin
  const [tahsilYontem, setTahsilYontem] = useState(null);
  // Urun hala kaydedilirken Kart/Nakit'e basildi: kayit bitince tahsil edilir.
  const [odemeBekleyen, setOdemeBekleyen] = useState(null); // {yontem, tutar, hesap}
  // Tahsil edilecek tutar: hesap daha once bolunmusse (biri kendi kalemini
  // odediyse) KALAN, degilse hesabin toplami. Sunucudaki kural (nip_odeme_al)
  // ile ayni; aksi halde "tutar farkli, neden yaz" hatasi alinirdi.
  const odenmisVar = items.some(i => Number(i.odenen_adet || 0) > 0);
  const hizliTutar = odenmisVar
    ? Math.round(items.reduce((t, i) => t + Number(i.final_price || 0) * Math.max(0, Number(i.quantity || 0) - Number(i.odenen_adet || 0)), 0) * 100) / 100
    : Number(order?.total || 0);
  // ₺0 HESAP: urun var ama tahsil edilecek tutar yok (hepsi ikram). Kart /
  // Nakit yerine "İkram olarak kapat" gorunur (sahip karari 11.11.2026).
  // Kalemlerden de bakilir: hesap satiri (order.total) kalemlerden gec gelirse
  // tutarli hesapta bir an "ikram" dugmesi gorunmesin.
  const kalemKalan = items.reduce((t, i) => t + Number(i.final_price || 0) * Math.max(0, Number(i.quantity || 0) - Number(i.odenen_adet || 0)), 0);
  const ikramKapanir = items.length > 0 && !(hizliTutar > 0) && !(kalemKalan > 0.005);
  const ikramBitti = async (sonuc) => {
    setIkramKapatAcik(false);
    if (partiKasasi) {
      // Siradaki hesap acilana dek ekran kilitli: o arada dokunulan urun
      // kapanmis hesaba yazilip kaybolurdu.
      tahsilKilit.current = true; setTahsilBusy(true);
      try { if (!(await yeniHesap("İkram olarak kapatıldı"))) navigate("/tables"); }
      finally { tahsilKilit.current = false; setTahsilBusy(false); }
      return;
    }
    const ad = order?.table_id ? (tables[order.table_id] || "Masa") : (order?.customer_name || "Hesap");
    navigate(sonListe(), { state: { bildirim: `${ad}: ikram olarak kapatıldı`
      + (Number(sonuc?.deger) > 0 ? ` · ${tl(sonuc.deger)}` : "")
      + (sonuc?.verenler ? ` · ${sonuc.verenler}` : "") } });
  };
  const hizliTahsil = async (yontem) => {
    if (tahsilKilit.current || tahsilBusy || kayitKilit.current || kayitUyari) return;
    // Toplam alani bos ama kalemler tutarliysa kalemler esastir (hesapHazir
    // sunucudaki toplami da duzeltir).
    const tutar = hizliTutar > 0 || !partiKasaAcik ? hizliTutar : kalemKalan;
    // Tahsil edilecek tutar yok: urunler ikramsa hesap ikram olarak kapanir.
    if (!(tutar > 0)) { if (items.length > 0) setIkramKapatAcik(true); return; }
    tahsilKilit.current = true;
    setTahsilYontem(yontem); setTahsilBusy(true);
    try { await tahsilEt(yontem, tutar); }
    finally { tahsilKilit.current = false; setTahsilBusy(false); setTahsilYontem(null); }
  };
  // ODEMEDEN ONCE (her odeme yolunda). Izgarada ve hesap detayinda urunler tek
  // tek, arkada yazilir. Son urun daha sunucuya varmadan hesap kapanabilirdi:
  // urun kapanmis hesaba yazilir ya da hic tahsil edilmezdi. Once suren yazimlar beklenir,
  // sonra sunucudaki KALEMLER ekrandaki tutarla karsilastirilir. Hesabin toplam
  // alani kalemlerden ayri dustuyse (yazimi kaybolmus) kalemlere gore duzeltilir;
  // eksik toplam asla tahsil edilmez.
  //   "tamam" | "suruyor" (yazim hala bitmedi) | "okunamadi" | "farkli"
  const hesapHazir = async (tutar) => {
    const bekle = (ms) => new Promise(r => setTimeout(r, ms));
    const sonAn = Date.now() + 8000;
    do {
      if (yazimlar.current.size) {
        const bitti = await Promise.race([
          Promise.all([...yazimlar.current]).then(() => true),
          bekle(Math.max(0, sonAn - Date.now())).then(() => false),
        ]);
        if (!bitti) return "suruyor";
      }
      await bekle(0); // hata dalindaki geri alma da yazim baslatabilir
    } while (yazimlar.current.size);
    const [{ data: o }, { data: its }] = await Promise.all([
      supabase.from("orders").select("total, status").eq("id", orderId).maybeSingle(),
      supabase.from("order_items").select("quantity, odenen_adet, final_price").eq("order_id", orderId),
    ]);
    if (!o || !Array.isArray(its)) return "okunamadi";
    if (["paid","debt","cancelled"].includes(o.status)) return "farkli";
    const topla = (adetOf) => its.reduce((t, i) => t + Number(i.final_price || 0) * Math.max(0, adetOf(i)), 0);
    const tam = topla(i => Number(i.quantity || 0));
    const kalan = topla(i => Number(i.quantity || 0) - Number(i.odenen_adet || 0));
    if (Math.abs(Number(o.total || 0) - tam) >= 0.005) {
      const { error } = await supabase.from("orders").update({ subtotal: tam, total: tam }).eq("id", orderId)
        .in("status", ["open","sent","preparing","ready"]);
      if (error) return "okunamadi";
    }
    const adet = (l) => l.reduce((t, i) => t + Number(i.quantity || 0), 0);
    return adet(its) === adet(items) && Math.abs(kalan - tutar) < 0.005 ? "tamam" : "farkli";
  };
  const hesapDogrula = async (tutar) => {
    const durum = await hesapHazir(tutar);
    if (durum === "tamam") return true;
    // Yazim surerken hesap YENIDEN OKUNMAZ: sunucudaki eski liste ekrandaki
    // urunu silerdi, sonraki dokunus eksik tutari alirdi.
    if (durum === "farkli") await loadOrderOnly();
    uyar(durum === "suruyor" ? "Bağlantı yavaş: ürünler kaydedilmedi, ödeme alınmadı. Birazdan tekrar dokun."
      : durum === "farkli" ? "Hesap yenilendi, ödeme alınmadı. Tutara bak, tekrar dokun."
      : "Bağlantı yok, ödeme alınmadı. Tekrar dokun.");
    return false;
  };
  const tahsilEt = async (yontem, tutar) => {
    if (!(await hesapDogrula(tutar))) return;
    const { data, error } = await supabase.rpc("nip_odeme_al", {
      p_order_id: orderId,
      p_method: yontem,
      p_amount: tutar,
      p_customer_id: order?.customer_id || null,
      p_use_points: false,
      p_fark_nedeni: null,
      p_fark_turu: null,
      p_kalemler: null,
    });
    // Hatada hesabi yeniden oku: cevap yolda kaybolduysa odeme alinmis olabilir,
    // ekran kapanmis hesabi gostersin, kasiyer ikinci kez cekmesin.
    if (error) { uyar("Tahsilat yapılamadı: " + error.message); loadOrderOnly(); return; }
    const sonuc = Array.isArray(data) ? data[0] : data;
    // Baska bir cihazdan kismi tahsilat yapilmissa hesap kapanmayabilir.
    // Kasiyer bunu MUTLAKA bilmeli, sessizce ilerlemeyelim.
    if (sonuc && sonuc.kapandi === false) {
      alert("₺" + Math.round(tutar) + " alındı.\n\nHESAP AÇIK KALDI — kalan ₺"
            + Math.round(Number(sonuc.kalan || 0)) + ".");
      return;
    }
    const ad = order?.table_id ? (tables[order.table_id] || "Masa") : (order?.customer_name || "Hesap");
    const alindi = `${ad}: ₺${Math.round(tutar).toLocaleString("tr-TR")} ${yontem === "card" ? "kart" : "nakit"} alındı`;
    // PARTI KASASI: tahsilattan sonra siradaki musteri icin bos hesap acip
    // AYNI EKRANDA KALIR. Masalara donup "+ Misafir"e basmak, pesi sira gelen
    // tezgah satisinda her seferinde iki ekran degisimi demekti. Acilamazsa
    // masalara doner — tahsilat zaten tamamlandi, kasiyer ortada kalmasin.
    if (partiKasasi) {
      if (!(await yeniHesap(alindi))) navigate("/tables", { state: { bildirim: alindi } });
      return;
    }
    // GUNDUZ: bos hesap ACILMAZ (gunduz bos hesaplar listeyi dolduruyordu).
    // Personel geldigi listeye doner; kisa bir yazi tahsilati onaylar.
    navigate(sonListe(), { state: { bildirim: alindi } });
  };

  // HIZLI ODEME DUGMELERI (gunduz alt cubugu). Iki asamali: ilk dokunus
  // KURAR, ikinci dokunus tahsil eder (PartiKasa ile ayni kalip). Hizli cift
  // dokunus kurulumu atlamasin diye ilk 450 ms icindeki dokunus sayilmaz.
  const [hizliKurulu, setHizliKurulu] = useState(null); // "card" | "cash" | null
  const hizliKurulumAni = useRef(0);
  useEffect(() => { setHizliKurulu(null); }, [hizliTutar, items.length, orderId]);
  useEffect(() => {
    if (!hizliKurulu) return;
    const z = setTimeout(() => setHizliKurulu(null), 4000);
    return () => clearTimeout(z);
  }, [hizliKurulu]);
  const hizliBas = (yontem) => {
    if (partiKasasi) {
      if (kayitUyari || tahsilBusy || stokBakiliyor || odemeBekleyen || !(hizliTutar > 0 || (partiKasaAcik && kalemKalan > 0.005)) || ["paid","debt","cancelled"].includes(order?.status)) return;
      // Urunler hala yaziliyorsa dokunus kaybolmasin: kaydi hizlandir, bitince al.
      if (kayitKilit.current) { setOdemeBekleyen({ yontem, tutar: hizliTutar, hesap: orderId }); yazici.current?.flush(); return; }
      hizliTahsil(yontem);
      return;
    }
    if (kayitUyari || tahsilBusy || kayitKilit.current || !(hizliTutar > 0) || ["paid","debt","cancelled"].includes(order?.status)) return;
    if (hizliKurulu === yontem) {
      if (Date.now() - hizliKurulumAni.current < 450) return;
      setHizliKurulu(null); hizliTahsil(yontem); return;
    }
    hizliKurulumAni.current = Date.now();
    setHizliKurulu(yontem);
  };
  useEffect(() => {
    if (!odemeBekleyen) return;
    if (odemeBekleyen.hesap !== orderId || kayitUyari || yuklemeHatasi) { setOdemeBekleyen(null); return; }
    if (kayitSuruyor) return;
    setOdemeBekleyen(null);
    // Dokunulan tutar neyse o alinir; kayit sirasinda degistiyse sorulur.
    if (Math.abs(hizliTutar - odemeBekleyen.tutar) >= 0.005) { uyar("Tutar değişti, ödeme alınmadı. Tekrar dokun."); return; }
    hizliTahsil(odemeBekleyen.yontem);
  }, [odemeBekleyen, kayitSuruyor, kayitUyari, yuklemeHatasi]);

  // YENI HESAP — parti izgarasindan cikmadan siradaki musteriyi ac.
  // Numaralama TablesPage ile AYNI kural: isletme gunu icindeki en buyuk
  // "Misafir N"in bir fazlasi. Numara etiketten ibaret ama tezgahta ise
  // yariyor ("3 numara hazır" diye seslenebiliyorlar).
  // Bos hesap hemen cizilir ("Yükleniyor…" yok), menu arkada tazelenir.
  const yeniHesap = async (bilgi = null) => {
    // Bu arada sayfadan cikildiysa hesap acma, kasiyeri de geri cekme.
    if (guncelHesap.current !== orderId) return true;
    const { data: yeni, error } = await misafirHesapAc({ staffUser });
    if (guncelHesap.current !== orderId) return true;
    if (error || !yeni) { uyar("Hesap açılamadı: " + (error?.message || "")); return false; }
    hazirHesap.current = yeni.id;
    setOrder(yeni); setItems([]); setSonEklenen(null);
    setCustomerNameEdit(yeni.customer_name || ""); setOrderNote("");
    // Siradaki musteri temiz urun ekraninda baslar: acik arama kapanir,
    // izgaradan listeye gecilirse detay degil urun ekrani acilir.
    setProdSearch(""); setHizliKat("sik"); setHizliAdet(1); setEkleAcik(true);
    if (!partiKasaAcik) setTumMenu(false);
    if (bilgi) setDuzBilgi({ metin: bilgi, id: Date.now(), konum: "ust" });
    navigate("/orders/" + yeni.id, { replace: hizliEkleme });
    return true;
  };

  useEffect(()=>{setHizliKurulu(null);},[ekleAcik, order?.customer_id, klasik]);
  const cikis = <button type="button" onClick={()=>navigate(sonListe(),{replace:true})} style={{minHeight:44,padding:"0 16px"}}>← Geri</button>;
  if (loading) return <div style={{fontFamily:cv,padding:20}}>{cikis} Yükleniyor…</div>;
  if (yuklemeHatasi) return <div role="alert" style={{padding:20}}>Adisyon doğrulanamadı. <button onClick={load}>Tekrar dene</button> {cikis}</div>;
  if (!order || order.id!==orderId) return <div style={{padding:20}}>{cikis} Sipariş bulunamadı</div>;

  const totalItems = items.reduce((s,i) => s + (i.quantity||0), 0);
  const anyPending = items.some(i => i.kitchen_status === "pending" || i.kitchen_status === "preparing");
  const allReady = items.length > 0 && items.every(i => i.kitchen_status === "ready" || i.kitchen_status === "served");
  // Filtreleme/arama turetimi UrunSecici'de (prop'lardan saf uretim).
  const where = order.table_id ? (tables[order.table_id] || "Masa") : null;
  const kapali = ["paid","debt","cancelled"].includes(order.status);
  const kapat = () => { setEkleAcik(false); setKlasik(false); setProdSearch(""); };
  const fiyatEtiketi = (p, opts=null, birim=Number(p.price)) => {
    if (!(birim>0)) return null;
    const normal = Number(indirimAcik() && Number(p.price)>0 ? hhPrices[p.id] ?? birim : birim) + optionMod(p,opts);
    const fiyat = normal*(100-(indirimAcik()?Number(p.instant_discount_pct || 0):0))/100;
    return Math.round(Math.min(fiyat, memberPriceFor(p) ?? Infinity));
  };
  // Masaustu: StaffLayout kenar menusu 240px ve alt tab bar yok. Mobilde sabit
  // cubuk tab barin USTUNE oturur (nav ~74px), icerigi ve sekmeleri ortmez.
  // (masaustu artik useMasaustu() ile yukarida; render sirasinda bir kez
  //  okunurken tablet cevrilince eski olcude kaliyordu.)
  const cubukAlt = masaustu ? 14 : 78;
  // Urun alt sayfasinin genisligi: telefonda tam, masaustunde 500px kolon.
  // Yatay tablette (>=1000px) 500'de kilitlemek ekranin yarisini bos
  // birakiyordu — orada alt sayfa da genisler.
  const sayfaEni = genisEkran ? 760 : (masaustu ? 500 : undefined);
  const uyeAdi = order.customer_id
    ? (customers.find(c => c.id === order.customer_id)?.name || order.customer_name || "Üye")
    : null;
  const ozelFiyatSayisi = Object.keys(memberPrices).length;

  // Dokunus geri bildirimi: satir 150ms beyaz yanar, titresim. Veri degismez;
  // addProduct oldugu gibi cagrilir (secenek penceresi acilirsa da yanar).
  const urunEkle = (p) => {
    if (!hizliEkleme) {
      setParlayan(p.id);
      setTimeout(() => setParlayan(cur => cur === p.id ? null : cur), 150);
    }
    try { navigator.vibrate?.(10); } catch (e) { /* yoksay */ }
    addProduct(p);
  };

  // Hızlı girişte satır henüz yerel olabilir. Kimlik eşlemesini yazıcı yapar.
  const sonKalem = sonEklenen ? items.find(i => i.id === sonEklenen.id) : null;
  const sonAdet = (delta) => {
    if (!sonKalem) return;
    if (sonKalem.quantity + delta <= 0) { sonEklenenGeriAl(); return; }
    changeQty(sonKalem.id, delta);
  };

  // GERI AL SERIDI — sayfada ve alt sayfanin altliginda ayni sey. Alt sayfada
  // yeni TOPLAM ve adet kontrolu de var: garsonun dogrulamak istedigi sey
  // hesabin degistigi; ikinci latte icin alt sayfayi kapatip kaleme inmesin.
  // Bilesen degil duz fonksiyon: render icinde tanimli bir bilesen her cizimde
  // yeni tip sayilir ve React alt agaci yeniden kurar.
  const geriAlSeridi = (sheet = false) => {
    if (!sonEklenen || kapali) return null;
    return (
      <div style={{background:"#161616",border:sheet?"none":"1px solid #2A2A2A",borderTop:sheet?"1px solid #2A2A2A":undefined,
                   borderRadius:sheet?0:12,padding:sheet?"10px 14px":"11px 14px",marginBottom:sheet?0:10,
                   display:"flex",alignItems:"center",gap:10,flexWrap:"wrap"}}>
        <span style={{flex:1,minWidth:120,fontSize:12,color:"#F0EDE8",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap",display:"inline-flex",alignItems:"center",gap:5}}>
          {sheet && <Ikon ad="onay" boy={13}/>}
          {sheet ? <>{sonEklenen.ad} eklendi · Toplam <b>{tl(order.total)}</b></> : <>Son eklenen: {sonEklenen.ad}{(sonKalem?.quantity || sonEklenen.adet) > 1 ? " ×" + (sonKalem?.quantity || sonEklenen.adet) : ""}</>}
        </span>
        {sheet && sonKalem && (
          <div style={{display:"flex",alignItems:"center",gap:4,background:"#0C0C0C",borderRadius:20,padding:"2px 4px",flexShrink:0}}>
            <button onClick={() => sonAdet(-1)} aria-label="Azalt" style={{width:40,height:40,background:"#2A2A2A",color:"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700}}>−</button>
            <div style={{minWidth:18,textAlign:"center",fontSize:13,fontWeight:800}}>{sonKalem.quantity}</div>
            <button onClick={() => sonAdet(+1)} aria-label="Artır" style={{width:40,height:40,background:"#2A2A2A",color:"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700}}>+</button>
          </div>
        )}
        <button onClick={sonEklenenGeriAl}
          style={{fontSize:12,fontWeight:700,border:"1px solid #2A2A2A",background:"transparent",color:"#F0EDE8",
                  padding:"7px 11px",minHeight:44,borderRadius:8,cursor:"pointer",fontFamily:"inherit",flexShrink:0}}>
          Geri al
        </button>
        {!sheet && (
          <button onClick={() => setSonEklenen(null)} aria-label="Kapat"
            style={{width:40,height:40,display:"flex",alignItems:"center",justifyContent:"center",background:"none",border:"none",color:"#888888",fontSize:16,lineHeight:1,cursor:"pointer",padding:0,flexShrink:0,fontFamily:"inherit"}}>×</button>
        )}
      </div>
    );
  };

  return (
    <div style={{fontFamily:cv,color:"#F0EDE8",paddingBottom:100}}>
      {/* PARTI IZGARASI — yatay tablette sayfa govdesinin YERINE gecer.
          Pencereler (secenek/ikram/indirim/beden/fiyat) asagida ortak kalir:
          izgaradaki kart da sayfadaki urunEkle'yi cagirdigi icin secenekli
          urun ayni pencereyi acar, ikinci bir akis yok. */}
      {partiKasaAcik && (
        <PartiKasa
          order={order} items={items} products={products} categories={categories} hhPrices={indirimAcik() ? hhPrices : {}} hhNot={hhSadeceUye && !order?.customer_id && Object.keys(hhPrices).length ? "Happy hour saati: indirim yalnız üyeye. Önce üyeyi bağla." : ""}
          onEkle={urunEkle} onAdet={changeQty} onOdeme={goToPayment} kapali={kapali}
          onTahsil={hizliBas} tahsilBusy={tahsilBusy} tahsilYontem={tahsilYontem} onYeniHesap={() => yeniHesap()}
          ikramKapanir={ikramKapanir} onIkramKapat={() => setIkramKapatAcik(true)}
          sonEklenen={sonEklenen} sonKalem={sonKalem} onSonAdet={sonAdet} onGeriAl={sonEklenenGeriAl}
          partiAdet={partiAdet} tumMenu={tumMenu} onTumMenu={setTumMenu} sikSira={partiSira}
          onListe={() => izgaraSec("kapali")}
          staffUser={staffUser} where={where} uyeAdi={uyeAdi}
        />
      )}

      {!partiKasaAcik && (<>
      {!hizliEkleme && (<>
      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10,flexWrap:"wrap",gap:8}}>
        <button onClick={() => navigate(-1)} style={{background:"none",border:"none",color:"#FFFFFF",fontSize:13,cursor:"pointer",padding:0,display:"inline-flex",alignItems:"center",gap:5}}><Ikon ad="oksol" boy={14}/>Geri</button>
        {izgaraUygun && (
          <button onClick={() => izgaraSec("acik")}
            style={{background:"none",border:"1px solid #2A2A2A",color:"#F0EDE8",fontSize:11,fontWeight:700,borderRadius:6,padding:"5px 10px",cursor:"pointer",fontFamily:"inherit"}}>
            Parti ızgarası
          </button>
        )}
        {order.status !== "cancelled" && order.status !== "paid" && (
          <button onClick={cancelOrder} style={{background:"none",border:"1px solid #2A2A2A",color:"#C87A6A",fontSize:11,borderRadius:6,padding:"5px 10px",cursor:"pointer"}}>İptal Et</button>
        )}
      </div>

      <div style={{marginBottom:14}}>
        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
          {order.stores?.slug && <span style={{display:"inline-block",background:order.stores.slug==="doner"?"#FFFFFF":"#222222",color:order.stores.slug==="doner"?"#000":"#F0EDE8",padding:"3px 10px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px"}}>{order.stores.slug==="doner"?"MUTFAK":"PARIS"}</span>}
          {where ? (
            <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}}>
              <div style={{fontSize:24,fontWeight:800}}>{where}</div>
              <input value={customerNameEdit} onChange={e=>setCustomerNameEdit(e.target.value)} onBlur={saveCustomerName} placeholder="İsim" style={{background:"#1A1A1A",border:"1px solid #2A2A2A",color:"#F0EDE8",fontSize:14,fontWeight:700,padding:"6px 10px",borderRadius:8,outline:"none",fontFamily:"inherit",width:130}}/>
            </div>
          ) : (
            <div style={{display:"flex",alignItems:"center",gap:6}}>
              <Ikon ad="kisi" boy={20}/>
              <input value={customerNameEdit} onChange={e=>setCustomerNameEdit(e.target.value)} onBlur={saveCustomerName} placeholder="Müşteri adı" style={{background:"#1A1A1A",border:"1px solid #2A2A2A",color:"#F0EDE8",fontSize:22,fontWeight:800,padding:"4px 10px",borderRadius:8,outline:"none",fontFamily:"inherit",width:220}}/>
            </div>
          )}
          <div style={{fontSize:12,padding:"3px 8px",background:"#2A2A2A",color:"#aaa",borderRadius:6,fontWeight:600,letterSpacing:"0.2px"}}>{buyuk(HESAP_DURUM[order.status] || order.status)}</div>
          {order.status !== "cancelled" && order.status !== "paid" && order.status !== "debt" && (
            <button onClick={() => setMasaAcik(true)}
              style={{display:"inline-flex",alignItems:"center",gap:5,minHeight:30,padding:"4px 10px",background:"transparent",border:"1px solid #3A3A3A",borderRadius:8,color:"#F0EDE8",fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
              <Ikon ad="masa" boy={13}/>{order.table_id ? "Masa değiştir" : "Masaya al"}
            </button>
          )}
        </div>
        <div style={{fontSize:11,color:"#888",marginTop:4}}>{totalItems} ürün · <span style={{fontSize:15,fontWeight:800,color:"#F0EDE8",fontVariantNumeric:"tabular-nums"}}>{tl(order.total)}</span></div>
      </div>

      {/* UYE + NOT, KATLANIR. Kapaliyken tek ozet satiri; uye bagliysa beyaz
          kenar (eski sinyal). Icerik ayni JSX — uye kutusu ve not silinmedi. */}
      <div style={{marginBottom:14,background:"#161616",border:"1px solid "+(order?.customer_id?"#FFFFFF":"#2A2A2A"),borderRadius:10}}>
        <button onClick={() => setDetayAcik(v => !v)}
          style={{width:"100%",display:"flex",alignItems:"center",gap:8,padding:"11px 12px",minHeight:44,background:"transparent",border:"none",
                  color:"#F0EDE8",cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}>
          <Ikon ad="kisi" boy={14} style={{flexShrink:0,color:order?.customer_id?"#FFFFFF":"#888"}}/>
          <span style={{flex:1,minWidth:0,fontSize:12.5,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
            <b style={{color:order?.customer_id?"#FFFFFF":"#F0EDE8"}}>Üye: {uyeAdi || "—"}</b>
            {order?.customer_id && <span style={{color:"#888"}}> · {ozelFiyatSayisi > 0 ? ozelFiyatSayisi + " özel fiyat" : "özel fiyat yok"}</span>}
            <span style={{color:"#888"}}> · Not: {order?.note ? order.note : "—"}</span>
          </span>
          <span style={{color:"#888888",display:"flex",flexShrink:0}}><Ikon ad={detayAcik ? "yukari" : "asagi"} boy={14}/></span>
        </button>
        {detayAcik && (
          <div style={{padding:"0 10px 10px"}}>
            {/* Uye bagla: bagli uyenin ozel fiyatlari eklenen urunlere otomatik uygulanir */}
            <div style={{fontSize:12,color:order?.customer_id?"#FFFFFF":"#888",letterSpacing:"0.2px",fontWeight:600,marginBottom:6}}>
              <span style={{display:"inline-flex",alignItems:"center",gap:5}}>{order?.customer_id ? "ÜYE HESABI BAĞLI" : "ÜYE HESABI"}</span>
            </div>
            <select value={order?.customer_id || ""} onChange={e => linkCustomer(e.target.value || null)}
              style={{width:"100%",padding:"10px 12px",background:"#0C0C0C",border:"1px solid "+(order?.customer_id?"#FFFFFF":"#2A2A2A"),borderRadius:8,color:"#F0EDE8",fontSize:14,outline:"none",fontFamily:"inherit"}}>
              <option value="">— Üye değil (misafir) —</option>
              {customers.map(c => (<option key={c.id} value={c.id}>{c.name}{c.phone ? " · " + c.phone : ""}</option>))}
            </select>
            <div style={{fontSize:12,color:"#888888",marginTop:6,lineHeight:1.5}}>
              {order?.customer_id
                ? (ozelFiyatSayisi > 0
                    ? "Bu üyenin " + ozelFiyatSayisi + " özel fiyatı var — eklediğin ürünlere otomatik uygulanır (kampanya daha ucuzsa kampanya)."
                    : "Bu üyeye tanımlı özel fiyat yok; liste fiyatı geçerli.")
                : "Üye seçersen özel fiyatları eklenen ürünlere otomatik iner. Ürünleri eklemeden ÖNCE bağla — eski kalemler yeniden fiyatlanmaz."}
            </div>
            <div style={{marginTop:10}}>
              <input value={orderNote} onChange={e=>setOrderNote(e.target.value)} onBlur={saveOrderNote} placeholder="+ Sipariş notu ekle (mutfak görecek)" style={{width:"100%",boxSizing:"border-box",padding:"10px 14px",background:"transparent",border:"1px dashed #444",color:"#ddd",borderRadius:10,fontSize:13,outline:"none",fontFamily:"inherit"}}/>
            </div>
          </div>
        )}
      </div>

      <div style={{marginBottom:14}}>
        {items.length === 0 && <div style={{color:"#888888",fontSize:12,textAlign:"center",padding:20}}>Henüz ürün yok. Aşağıdaki <b style={{color:"#F0EDE8"}}>+ Ürün Ekle</b>'ye dokun.</div>}
        {items.map(it => {
          const opts = optionsText(it.selected_options);
          const prod = products.find(p => p.id === it.product_id);
          const statusColor = it.kitchen_status === "ready" ? "#FFFFFF"
                            : it.kitchen_status === "preparing" ? "#FFFFFF"
                            : it.kitchen_status === "served" ? "#8A8580" : "#888";
          return (
            <div key={it.id} style={{background:"#1A1A1A",border:"1px solid #2A2A2A",borderRadius:10,padding:12,marginBottom:8,display:"flex",alignItems:"center",gap:10}}>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:14,fontWeight:700}}>{it.product_name}</div>
                {opts && <div style={{fontSize:11,color:"#FFFFFF",marginTop:2,fontWeight:600}}>{opts}</div>}
                {it.notes && <div style={{fontSize:11,color:"#aaa",fontStyle:"italic",marginTop:2}}>Not: {it.notes}</div>}
                <div style={{fontSize:11,marginTop:4}}>
                  {Number(it.final_price) < Number(it.product_price) && (
                    <span style={{color:"#888888",textDecoration:"line-through",marginRight:5}}>₺{Math.round(Number(it.product_price))}</span>
                  )}
                  {it.is_treat
                    ? <span style={{color:"#F0EDE8",fontWeight:800}}><Ikon ad="hediye" boy={13} style={{marginRight:4}}/>İKRAM{verenAdi(it.treated_by) ? " — " + verenAdi(it.treated_by) : ""} · </span>
                    : <span style={{color:"#888"}}>{tl(it.final_price)}{it.quantity > 1 ? " × " + it.quantity + " = " + tl(Number(it.final_price) * Number(it.quantity)) : ""} · </span>}
                  {!it.is_treat && Number(it.manual_discount) > 0 && (
                    <span style={{color:"#F0EDE8",fontWeight:700}}>
                      −₺{Math.round(Number(it.manual_discount))} indirim{it.discount_note ? " · " + it.discount_note : ""} ·{" "}
                    </span>
                  )}
                  <span style={{color:statusColor,fontWeight:700,letterSpacing:"0.2px"}}>{buyuk(KALEM_DURUM[it.kitchen_status] || it.kitchen_status)}</span>
                </div>
                <div style={{display:"flex",gap:6,flexWrap:"wrap"}}>
                {canTakeaway(prod) && (
                  <button onClick={() => toggleItemTakeaway(it)}
                    style={{marginTop:6,padding:"6px 12px",background:it.is_takeaway?"#FFFFFF":"transparent",color:it.is_takeaway?"#000":"#888",
                            border:"1px solid "+(it.is_takeaway?"#FFFFFF":"#3A3A3A"),borderRadius:20,minHeight:40,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                    {it.is_takeaway && <Ikon ad="onay" boy={12} style={{marginRight:4}}/>}<Ikon ad="bardak" boy={12} style={{marginRight:4}}/>Paket
                  </button>
                )}
                <button onClick={() => toggleTreat(it)}
                  style={{marginTop:6,padding:"6px 12px",background:it.is_treat?"#F0EDE8":"transparent",color:it.is_treat?"#000":"#888",
                          border:"1px solid "+(it.is_treat?"#F0EDE8":"#3A3A3A"),borderRadius:20,minHeight:40,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                  {it.is_treat && <Ikon ad="onay" boy={12} style={{marginRight:4}}/>}<Ikon ad="hediye" boy={12} style={{marginRight:4}}/>İkram
                </button>
                {/* Kalem indirimi: adet basina TL. Ikramli kalemde anlamsiz, gizli. */}
                {!it.is_treat && (() => {
                  const ind = Math.round(Number(it.manual_discount) || 0);
                  return (
                    <button onClick={() => setIndirimModal({ it, tutar: ind > 0 ? String(ind) : "", not: it.discount_note || "" })}
                      style={{marginTop:6,padding:"6px 12px",background:ind>0?"#F0EDE8":"transparent",color:ind>0?"#000":"#888",
                              border:"1px solid "+(ind>0?"#F0EDE8":"#3A3A3A"),borderRadius:20,minHeight:40,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                      <Ikon ad="kampanya" boy={12} style={{marginRight:4}}/>{ind > 0 ? "−₺" + ind + " indirim" : "İndirim"}
                    </button>
                  );
                })()}
                {/* Yanlis hesaba girilen urun: hesabi iptal etmeden tasinir. */}
                {order.status !== "cancelled" && order.status !== "paid" && order.status !== "debt" && Number(it.quantity) > Number(it.odenen_adet || 0) && String(it.id).slice(0, 5) !== "temp-" && (
                  <button onClick={() => setTasiKalem(it)}
                    style={{marginTop:6,padding:"6px 12px",background:"transparent",color:"#888",
                            border:"1px solid #3A3A3A",borderRadius:20,minHeight:40,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                    <Ikon ad="oksag" boy={12} style={{marginRight:4}}/>Taşı
                  </button>
                )}
                </div>
              </div>
              <div style={{display:"flex",alignItems:"center",gap:6,background:"#0C0C0C",borderRadius:20,padding:"3px 5px"}}>
                <button onClick={() => changeQty(it.id, -1)} aria-label={it.product_name + " azalt"} style={{width:44,height:44,background:"#2A2A2A",color:"#fff",border:"none",borderRadius:"50%",fontSize:20,cursor:"pointer",fontWeight:700}}>−</button>
                <div style={{minWidth:18,textAlign:"center",fontSize:13,fontWeight:800}}>{it.quantity}</div>
                <button onClick={() => changeQty(it.id, +1)} aria-label={it.product_name + " artır"} style={{width:44,height:44,background:"#2A2A2A",color:"#fff",border:"none",borderRadius:"50%",fontSize:20,cursor:"pointer",fontWeight:700}}>+</button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Son eklenen kalem — yanlis eklenen urun tek dokunusla geri aliniyor.
          Alt sayfa kapatildiysa ayni isi bu serit yapar. */}
      {geriAlSeridi()}

      {/* SABIT ALT CUBUK: sol "+ Urun Ekle" (birincil), sag "Odeme Al". Kalem
          yokken odeme yerine soluk "Sepet bos" — bos hesap yanlislikla kasaya
          gitmesin. Mobilde tab barin ustunde, masaustunde kenar menunun saginda. */}
      {!kapali && (
        <div style={{position:"fixed",bottom:cubukAlt,left:masaustu?240:0,right:0,zIndex:40,padding:"0 14px",pointerEvents:"none"}}>
          {/* Uyeye bagli hesap: kasiyer hizli odemede de kimin puan kazanacagini gorsun. */}
          {order.customer_id && items.length > 0 && (
            <div style={{maxWidth:sayfaEni,margin:"0 auto 6px",display:"flex",justifyContent:"flex-end"}}>
              <span style={{pointerEvents:"auto",fontSize:11.5,fontWeight:700,color:"#F0EDE8",background:"#161616",border:"1px solid #2A2A2A",borderRadius:20,padding:"4px 10px",display:"inline-flex",alignItems:"center",gap:4}}>
                <Ikon ad="yildiz" boy={11}/>{uyeAdi || order.customer_name || "Üye"} · puan kazanır
              </span>
            </div>
          )}
          {/* KURULU DURUM: ilk dokunustan sonra ne olacagi yaziyla da soylenir
              (yontem + tutar). Renk degisimi tek basina yeterli degildi; ekran
              okuyucu da duyar. Dokunusu yutmaz. */}
          {hizliKurulu && !ikramKapanir && (
            <div role="status" style={{maxWidth:sayfaEni,margin:"0 auto 6px",display:"flex",justifyContent:"center"}}>
              <span style={{fontSize:12.5,fontWeight:800,color:"#0C0C0C",background:"#C87A6A",borderRadius:20,padding:"5px 12px",fontVariantNumeric:"tabular-nums",boxShadow:"0 4px 16px rgba(0,0,0,0.5)"}}>
                {hizliKurulu === "card" ? "Kart" : "Nakit"} · {tl(hizliTutar)} — onaylamak için yeniden dokun
              </span>
            </div>
          )}
          <div style={{display:"flex",gap:8,maxWidth:sayfaEni,margin:"0 auto",pointerEvents:"auto"}}>
            <button onClick={() => setEkleAcik(true)}
              style={{flex:items.length > 0 ? 1.4 : 3,minWidth:0,padding:"14px 8px",minHeight:50,borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",
                      background:items.length > 0 ? "#2A2A2A" : "#FFFFFF",color:items.length > 0 ? "#F0EDE8" : "#000",border:"none",
                      boxShadow:"0 4px 16px rgba(0,0,0,0.5)",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:5,fontFamily:"inherit",whiteSpace:"nowrap"}}>
              <Ikon ad="ekle" boy={16}/>{items.length > 0 ? "Ürün" : "Ürün Ekle"}
            </button>
            {ikramKapanir ? (
              /* Urunlerin hepsi ikram: tahsil edilecek tutar yok. Tek dugme;
                 pencere ikram edeni gosterir, eksikse sorar. */
              <button onClick={() => setIkramKapatAcik(true)}
                style={{flex:5,minWidth:0,padding:"14px 8px",minHeight:50,border:"none",borderRadius:12,fontSize:13.5,fontWeight:800,cursor:"pointer",
                        background:"#FFFFFF",color:"#000",boxShadow:"0 4px 16px rgba(0,0,0,0.5)",
                        display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6,fontFamily:"inherit",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>
                <Ikon ad="hediye" boy={15}/>İkram olarak kapat
              </button>
            ) : items.length > 0 ? (<>
              {/* Kart (ana) · Nakit · Diger. Bolme, uye, puan, borc ve indirim
                  "Diger"de: bugunku Kasa ekrani. */}
              <button onClick={() => hizliBas("card")} disabled={tahsilBusy || !(hizliTutar > 0)}
                aria-label={(hizliKurulu === "card" ? "Kart tahsilatını onayla: " : "Kartla tahsil et: ") + tl(hizliTutar)}
                style={{flex:2.6,minWidth:0,padding:"14px 8px",minHeight:50,border:"none",borderRadius:12,fontSize:13.5,fontWeight:800,cursor:"pointer",
                        background:hizliKurulu==="card"?"#C87A6A":"#FFFFFF",color:"#000",opacity:(tahsilBusy || !(hizliTutar > 0))?0.45:1,
                        boxShadow:"0 4px 16px rgba(0,0,0,0.5)",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:5,fontFamily:"inherit",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",fontVariantNumeric:"tabular-nums"}}>
                {hizliKurulu === "card"
                  ? <>{masaustu && <Ikon ad="kart" boy={15}/>}Onayla ₺{Math.round(hizliTutar).toLocaleString("tr-TR")}</>
                  : <><Ikon ad="kart" boy={15}/>Kart ₺{Math.round(hizliTutar).toLocaleString("tr-TR")}</>}
              </button>
              <button onClick={() => hizliBas("cash")} disabled={tahsilBusy || !(hizliTutar > 0)}
                aria-label={(hizliKurulu === "cash" ? "Nakit tahsilatını onayla: " : "Nakit tahsil et: ") + tl(hizliTutar)}
                style={{flex:1.3,minWidth:0,padding:"14px 6px",minHeight:50,borderRadius:12,fontSize:13,fontWeight:800,cursor:"pointer",
                        background:hizliKurulu==="cash"?"#C87A6A":"#161616",color:hizliKurulu==="cash"?"#000":"#F0EDE8",
                        border:"1px solid "+(hizliKurulu==="cash"?"#C87A6A":"#3A3A3A"),opacity:(tahsilBusy || !(hizliTutar > 0))?0.45:1,
                        boxShadow:"0 4px 16px rgba(0,0,0,0.5)",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:4,fontFamily:"inherit",whiteSpace:"nowrap",overflow:"hidden"}}>
                {hizliKurulu === "cash" ? <>{masaustu && <Ikon ad="nakit" boy={14}/>}Onayla</> : <><Ikon ad="nakit" boy={14}/>Nakit</>}
              </button>
              <button onClick={goToPayment} aria-label="Diğer ödeme: bölme, üye, puan, borç, indirim"
                style={{flex:1.1,minWidth:0,padding:"14px 6px",minHeight:50,borderRadius:12,fontSize:12.5,fontWeight:700,cursor:"pointer",
                        background:"#161616",color:"#aaa",border:"1px solid #2A2A2A",
                        boxShadow:"0 4px 16px rgba(0,0,0,0.5)",display:"inline-flex",alignItems:"center",justifyContent:"center",fontFamily:"inherit",whiteSpace:"nowrap"}}>
                Diğer
              </button>
            </>) : (
              <div style={{flex:2,minWidth:0,padding:"14px 10px",minHeight:50,boxSizing:"border-box",background:"#161616",color:"#666",border:"1px solid #2A2A2A",borderRadius:12,fontSize:12.5,fontWeight:700,
                           display:"inline-flex",alignItems:"center",justifyContent:"center",whiteSpace:"nowrap"}}>
                Sepet boş · ₺0
              </div>
            )}
          </div>
        </div>
      )}
      </>)}

      {/* URUN EKLE ALT SAYFASI (z90). Secenek/ikram/indirim pencereleri z100'de
          ustune biner; ic tiklamalar stopPropagation ile kapatmayi tetiklemez.
          Ekledikten sonra ACIK KALIR; Bitti ya da backdrop kapatir. Baslik canli
          (ayni order/items state), altlik = son eklenen + geri al + adet. */}
      {hizliEkleme && (
        <HizliSiparis key={orderId}
          menu={{products,categories,hhPrices:indirimAcik()?hhPrices:{},
            hhNot:hhSadeceUye && !order.customer_id && Object.keys(hhPrices).length ? "Happy hour yalnız üyelere. Önce üyeyi bağla." : "",
            sikUrunler,sikSira,genelSira,dilimSira,partiSira,partiAktif,partiAdet,tumMenu,onTumMenu:setTumMenu,takeawayMode,onTakeaway:setTakeawayMode,
            prodSearch,onSearch:setProdSearch,selectedCat:hizliKat,onCat:setHizliKat,onAdd:urunEkle,
            kapali,parlayanId:parlayan}}
          {...{order,items,where,uyeAdi,customers}} storeIds={staffUser?.store_ids}
          onName={isimKaydet} onOpen={id=>navigate("/orders/"+id+"?ekle=1",{replace:true})}
          onClose={kapat} onLeave={geriDon}
          leaving={donuluyor} onStay={()=>{geriBekliyor.current=false;setDonuluyor(false);}}
          warning={kayitUyari} onReview={()=>setKayitUyari("")}
          overlay={!!(optModal || fiyatModal || bedenModal || kaldirKalem || ikramKapatAcik)}
          onDismissOverlay={()=>{setOptModal(null);setFiyatModal(null);setBedenModal(null);}}
          onAdjust={hizliDuzelt} undoCount={sonEklenen?.sonAdet || 0}
          onClassic={()=>{setHizliAdet(1);setKlasik(true);}} onNote={()=>setDetayAcik(true)}
          onPayment={goToPayment} onFast={hizliBas} onTreat={()=>setIkramKapatAcik(true)}
          undo={sonKalem} onUndo={sonEklenenGeriAl} busy={tahsilBusy || stokBakiliyor || !!odemeBekleyen}
          tekDokunus={partiKasasi} odeniyor={tahsilYontem || odemeBekleyen?.yontem || null}
          saving={kayitSuruyor} fiyatBekle={fiyatBekle} fiyatHatasi={fiyatHatasi}
          fiyatYenile={()=>{setFiyatHatasi(false);setFiyatDeneme(n=>n+1);}} ikram={ikramKapanir} tutar={hizliTutar}
          armed={hizliKurulu} adet={hizliAdet} setAdet={setHizliAdet} fiyat={fiyatEtiketi}
        />
      )}
      {ekleAcik && !hizliMod && (
        <div onClick={kapat}
          style={{position:"fixed",top:0,bottom:0,right:0,left:masaustu?240:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:90}}>
          <div onClick={e => e.stopPropagation()}
            style={{background:"#161616",border:"1px solid #2A2A2A",borderBottom:"none",borderRadius:"16px 16px 0 0",width:"100%",maxWidth:sayfaEni,
                    maxHeight:"88vh",display:"flex",flexDirection:"column",color:"#F0EDE8",fontFamily:cv}}>
            <div style={{display:"flex",alignItems:"center",flexWrap:"wrap",gap:10,padding:"12px 14px",borderBottom:"1px solid #2A2A2A",flexShrink:0}}>
              <div style={{flex:PROFIL==="nip" ? "1 1 190px" : 1,minWidth:0}}>
                <div style={{fontSize:15,fontWeight:800,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                  {where || order.customer_name || "Hesap"} · {totalItems} ürün · {tl(order.total)}
                </div>
                <div style={{fontSize:11,color:order.customer_id?"#FFFFFF":"#888",marginTop:2,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>
                  Üye: {uyeAdi || "—"}{order.customer_id && ozelFiyatSayisi > 0 ? " · " + ozelFiyatSayisi + " özel fiyat" : ""}{kapali ? " · " + buyuk(HESAP_DURUM[order.status] || order.status) : ""}
                </div>
              </div>
              <div style={{display:"flex",gap:8,flex:PROFIL==="nip" ? "1 1 245px" : "0 0 auto",maxWidth:320,marginLeft:"auto"}}>
                {PROFIL==="nip" && (
                  <button type="button" onClick={() => setKlasik(false)}
                    style={{flex:1,minWidth:0,minHeight:44,padding:"0 10px",background:"#242B1E",color:"#D2FA65",border:"1px solid #D2FA65",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:5}}>
                    <Ikon ad="oksol" boy={16}/>Hızlı görünüme dön
                  </button>
                )}
                <button onClick={kapat}
                  style={{flexShrink:0,minHeight:44,padding:"0 14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit",display:"inline-flex",alignItems:"center",gap:5}}>
                  <Ikon ad="onay" boy={14}/>Bitti
                </button>
              </div>
            </div>
            <div style={{flex:1,minHeight:0,overflowY:"auto",overscrollBehavior:"contain",padding:"0 14px 14px",WebkitOverflowScrolling:"touch"}}>
              <UrunSecici
                products={products} categories={categories} hhPrices={indirimAcik() ? hhPrices : {}} hhNot={hhSadeceUye && !order?.customer_id && Object.keys(hhPrices).length ? "Happy hour saati: indirim yalnız üyeye. Önce üyeyi bağla." : ""} sikUrunler={sikUrunler}
                partiAktif={partiAktif} partiAdet={partiAdet} tumMenu={tumMenu} onTumMenu={setTumMenu}
                takeawayMode={takeawayMode} onTakeaway={setTakeawayMode}
                prodSearch={prodSearch} onSearch={setProdSearch}
                selectedCat={selectedCat} onCat={setSelectedCat}
                onAdd={urunEkle} kapali={kapali} parlayanId={parlayan}
              />
            </div>
            {/* Hesap baska cihazdan odendiyse (realtime orders kanali) ekleme durur. */}
            {kapali ? (
              <div style={{padding:"12px 14px",borderTop:"1px solid #2A2A2A",fontSize:12,color:"#C87A6A",fontWeight:700,textAlign:"center",flexShrink:0}}>
                Bu hesap kapandı ({buyuk(HESAP_DURUM[order.status] || order.status)}) — ürün eklenemez.
              </div>
            ) : (
              <div style={{flexShrink:0}}>{geriAlSeridi(true)}</div>
            )}
          </div>
        </div>
      )}

      </>)}

      {/* Liste gorunumunde sabit alt cubugun USTUNDE: "X silindi" yazisi Kart/Nakit
          dugmesindeki tutari ortmesin. Parti izgarasinda varsayilan yer. */}
      {/* Yonlendirmeyle gelen yazi ("Masa 3: açık hesap vardı…"). */}
      {!duzBilgi && <Bildirim tur="uyari" alt={partiKasaAcik ? 96 : cubukAlt + 62}/>}
      {duzBilgi && <Bildirim key={duzBilgi.id} metin={duzBilgi.metin} tur={duzBilgi.tur} sure={duzBilgi.sure} konum={duzBilgi.konum} alt={partiKasaAcik ? 96 : cubukAlt + 62}/>}
      {ikramKapatAcik && !kapali && (
        <IkramKapatPenceresi order={order} staffUser={staffUser}
          ad={order.table_id ? (tables[order.table_id] || "Masa") : (order.customer_name || "Hesap")}
          onKapat={() => { setIkramKapatAcik(false); loadOrderOnly(); }}
          onBitti={ikramBitti}/>
      )}
      {iptalAcik && (
        <IptalPenceresi order={order} ad={order.table_id ? (tables[order.table_id] || "Masa") : (order.customer_name || "Hesap")}
          kalemSayisi={items.length}
          onKapat={() => setIptalAcik(false)}
          onBitti={() => {
            setIptalAcik(false);
            const ad = order.table_id ? (tables[order.table_id] || "Masa") : (order.customer_name || "Hesap");
            navigate(sonListe(), { state: { bildirim: `${ad}: hesap iptal edildi` } });
          }}/>
      )}
      {kaldirKalem && (
        <KaldirPenceresi kalem={kaldirKalem}
          onKapat={() => setKaldirKalem(null)}
          onBitti={(sonuc) => {
            const ad = kaldirKalem.product_name;
            setKaldirKalem(null);
            if (sonuc?.hesap_kapandi) {
              navigate(sonListe(), { state: { bildirim: `${ad} kaldırıldı · hesap ödendi, kapandı` } });
              return;
            }
            setDuzBilgi({ metin: `${ad} kaldırıldı`, id: Date.now() });
            loadOrderOnly();
          }}/>
      )}
      {tasiKalem && (
        <TasiPenceresi kalem={tasiKalem} order={order}
          onKapat={() => setTasiKalem(null)}
          onBitti={({ hedefAdi, adet }) => {
            const ad = tasiKalem.product_name;
            setTasiKalem(null);
            setDuzBilgi({ metin: `${adet} × ${ad} → ${hedefAdi}`, id: Date.now() });
            loadOrderOnly();
          }}/>
      )}
      {masaAcik && (
        <MasaPenceresi order={order}
          onKapat={() => setMasaAcik(false)}
          onBitti={(masaAdi) => {
            setMasaAcik(false);
            setDuzBilgi({ metin: masaAdi ? `Hesap ${masaAdi} masasına geçti` : "Hesap masasız oldu", id: Date.now() });
            load();
          }}/>
      )}
      {treatModal && (
        <div onClick={() => setTreatModal(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
          <div onClick={e => e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500}}>
            <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",marginBottom:2}}><Ikon ad="hediye" boy={16} style={{marginRight:6}}/>İkramı kim veriyor?</div>
            {/* Ikram SATIRIN TAMAMINA uygulanir (applyTreat final_price'i 0 yapar):
                3 × ₺280'de dusen ₺840'tir, birim fiyat degil. */}
            <div style={{fontSize:12,color:"#888",marginBottom:treatModal.quantity > 1 ? 4 : 14,fontVariantNumeric:"tabular-nums"}}>
              {treatModal.product_name}{treatModal.quantity > 1 ? " × " + treatModal.quantity : ""} · {tl(Number(treatModal.final_price) * Number(treatModal.quantity || 1))} hesaptan düşülecek
            </div>
            {treatModal.quantity > 1 && (
              <div style={{fontSize:12,color:"#F0EDE8",marginBottom:14}}>Satırdaki {treatModal.quantity} adedin tamamı ikram olur.</div>
            )}
            {treatVerenler().map(v => (
              <button key={v.id} onClick={() => { const it = treatModal; setTreatModal(null); applyTreat(it, v.id); }}
                style={{width:"100%",padding:"13px 14px",marginBottom:7,display:"flex",alignItems:"center",gap:10,
                        background: v.ben ? "#161616" : "#222", color: v.ben ? "#F0EDE8" : "#ddd",
                        border:"1px solid " + (v.ben ? "#FFFFFF" : "#333"), borderRadius:10,
                        fontSize:14, fontWeight:700, cursor:"pointer", fontFamily:cv, textAlign:"left"}}>
                <Ikon ad={v.ben ? "kisi" : "yildiz"} boy={14}/>{v.ben ? "Ben — " + v.ad : v.ad}
              </button>
            ))}
            <button onClick={() => setTreatModal(null)} style={{width:"100%",padding:"12px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:cv,marginTop:4}}>Vazgeç</button>
          </div>
        </div>
      )}

      {indirimModal && (() => {
        const it = indirimModal.it;
        const taban = Math.max(0, Math.round(Number(it.final_price) + (Number(it.manual_discount) || 0)));
        const tutar = Math.max(0, Math.round(Number(String(indirimModal.tutar).replace(",", ".")) || 0));
        const asiyor = tutar > taban;
        const yeni = Math.max(0, taban - tutar);
        const uygula = (t) => { const m = indirimModal; setIndirimModal(null); applyDiscount(m.it, t, m.not); };
        const kutu = {width:"100%",padding:"12px 14px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,color:"#F0EDE8",fontSize:16,outline:"none",fontFamily:cv,boxSizing:"border-box"};
        return (
          <div onClick={() => setIndirimModal(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
            <div onClick={e => e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500}}>
              <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",marginBottom:2}}>İndirim — {it.product_name}</div>
              <div style={{fontSize:11,color:"#888",marginBottom:12}}>
                Adet başına TL. Şu an ₺{taban}{it.quantity > 1 ? ` × ${it.quantity} adet` : ""}
              </div>
              <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:10}}>
                {[10, 20, 50, 100].filter(v => v <= taban).map(v => (
                  <button key={v} onClick={() => setIndirimModal(m => ({ ...m, tutar: String(v) }))}
                    style={{padding:"8px 12px",background:tutar === v ? "#F0EDE8" : "transparent",color:tutar === v ? "#000" : "#aaa",
                            border:"1px solid " + (tutar === v ? "#F0EDE8" : "#3A3A3A"),borderRadius:20,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:cv}}>
                    −₺{v}
                  </button>
                ))}
              </div>
              <SayiGirisi kip="tam" min={0} max={taban} autoFocus
                value={indirimModal.tutar} onChange={v => setIndirimModal(m => ({ ...m, tutar: v }))}
                placeholder="İndirim (₺)" style={{...kutu, marginBottom:8, fontWeight:800}} />
              <input value={indirimModal.not} onChange={e => setIndirimModal(m => ({ ...m, not: e.target.value }))}
                placeholder="Neden? (isteğe bağlı — hasar, gecikme, pazarlık…)" style={{...kutu, fontSize:13, marginBottom:12}} />
              <div style={{fontSize:13,color:asiyor ? "#C87A6A" : "#aaa",marginBottom:14,fontVariantNumeric:"tabular-nums"}}>
                {asiyor
                  ? `İndirim fiyatı aşamaz (en fazla ₺${taban})`
                  : <>₺{taban} → <b style={{color:"#F0EDE8"}}>₺{yeni}</b>{it.quantity > 1 ? ` · satır ₺${yeni * it.quantity}` : ""}</>}
              </div>
              <div style={{display:"flex",gap:8}}>
                <button onClick={() => uygula(tutar)} disabled={tutar <= 0 || asiyor}
                  style={{flex:2,padding:"13px",background:(tutar <= 0 || asiyor) ? "#333" : "#FFFFFF",color:(tutar <= 0 || asiyor) ? "#777" : "#000",
                          border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:(tutar <= 0 || asiyor) ? "not-allowed" : "pointer",fontFamily:cv}}>
                  Uygula
                </button>
                {Number(it.manual_discount) > 0 && (
                  <button onClick={() => uygula(0)}
                    style={{flex:1,padding:"13px",background:"transparent",color:"#F0EDE8",border:"1px solid #3A3A3A",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:cv}}>
                    Kaldır
                  </button>
                )}
                <button onClick={() => setIndirimModal(null)}
                  style={{flex:1,padding:"13px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:cv}}>
                  Vazgeç
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* BEDEN — eskiden prompt() kutusuydu, bedeni elle yazdiriyordu. Stogu
          sifir olan beden de gorunur ama basilamaz: "L yok" bilgisi, "L'yi
          yazdim kabul etmedi" deneyiminden iyi. */}
      {bedenModal && (() => {
        const p = bedenModal.p;
        const vs = (Array.isArray(p.variants) ? p.variants : []).filter(v => v?.name);
        const kapat = () => setBedenModal(null);
        const sec = (v) => { const m = bedenModal; kapat(); addProduct(m.p, m.selOpts, { variantName: v.name }); };
        return (
          <div onClick={kapat} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
            <div onClick={e => e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500,maxHeight:"80vh",overflowY:"auto"}}>
              <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",marginBottom:4}}>{p.name}{p.brand ? " · " + p.brand : ""}</div>
              <div style={{fontSize:11,color:"#888",marginBottom:14}}>Hangi beden satıldı?</div>
              <div style={{display:"flex",flexWrap:"wrap",gap:8,marginBottom:16}}>
                {vs.map(v => {
                  const kalan = Number(v.stock) || 0;
                  const yok = kalan <= 0;
                  return (
                    <button key={v.name} onClick={() => !yok && sec(v)} disabled={yok}
                      style={{minWidth:82,minHeight:62,padding:"10px 14px",borderRadius:10,cursor:yok?"not-allowed":"pointer",fontFamily:cv,
                              background:yok?"transparent":"#222",color:yok?"#555":"#F0EDE8",
                              border:"1px solid " + (yok?"#2A2A2A":"#3A3A3A"),display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:3}}>
                      <span style={{fontSize:17,fontWeight:800}}>{v.name}</span>
                      <span style={{fontSize:10,color:yok?"#555":"#8A8580"}}>{yok ? "tükendi" : kalan + " adet"}</span>
                    </button>
                  );
                })}
              </div>
              <button onClick={kapat} style={{width:"100%",padding:"13px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:cv}}>Vazgeç</button>
            </div>
          </div>
        );
      })()}

      {/* FIYATI KASADA BELIRLENEN URUN (tisort, seramik...) — eskiden prompt().
          Maliyet varsa altinda gosterilir: kasadaki kisi zarara satmasin. */}
      {fiyatModal && (() => {
        const p = fiyatModal.p;
        const tutar = Math.max(0, Number(String(fiyatModal.tutar).replace(",", ".")) || 0);
        const maliyet = Number(p.cost_price) || 0;
        const zarar = maliyet > 0 && tutar > 0 && tutar < maliyet;
        const kapat = () => setFiyatModal(null);
        const uygula = () => { const m = fiyatModal; kapat(); addProduct(m.p, m.selOpts, { variantName: m.variantName, price: tutar }); };
        return (
          <div onClick={kapat} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
            <div onClick={e => e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500}}>
              <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",marginBottom:4}}>{p.name}{p.brand ? " · " + p.brand : ""}</div>
              <div style={{fontSize:11,color:"#888",marginBottom:14}}>
                Fiyatı kasada belirlenir{fiyatModal.variantName ? " · beden " + fiyatModal.variantName : ""}
              </div>
              <SayiGirisi kip="para" autoFocus min={0} placeholder="₺ Tutar"
                value={fiyatModal.tutar}
                onChange={v => setFiyatModal(m => ({ ...m, tutar: v }))}
                onKeyDown={e => { if (e.key === "Enter" && tutar > 0) uygula(); }}
                style={{width:"100%",padding:"14px 16px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:10,color:"#F0EDE8",
                        fontSize:26,fontWeight:800,outline:"none",fontFamily:cv,boxSizing:"border-box",textAlign:"center",marginBottom:10}} />
              {maliyet > 0 && (
                <div style={{fontSize:12,color:zarar ? "#C87A6A" : "#8A8580",marginBottom:14,fontVariantNumeric:"tabular-nums"}}>
                  {zarar ? `Maliyetin altında — bu ürün ₺${Math.round(maliyet)}'ye alındı` : `Maliyet ₺${Math.round(maliyet)}`}
                </div>
              )}
              <div style={{display:"flex",gap:8}}>
                <button onClick={kapat} style={{flex:1,padding:"13px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:cv}}>Vazgeç</button>
                <button onClick={uygula} disabled={tutar <= 0}
                  style={{flex:2,padding:"13px",background:tutar <= 0 ? "#333" : "#FFFFFF",color:tutar <= 0 ? "#777" : "#000",
                          border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:tutar <= 0 ? "not-allowed" : "pointer",fontFamily:cv}}>
                  {tutar > 0 ? `Ekle · ${tl(fiyatEtiketi(p,fiyatModal.selOpts,tutar)*(hizliEkleme?hizliAdet:1))}` : "Tutar gir"}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {optModal && (() => {
        const gruplar = optModal.p.options_config?.groups || [];
        const sec = (g, opt) => setOptModal(m => {
          const sel = { ...m.sel };
          if (g.multi) {
            const cur = Array.isArray(sel[g.name]) ? sel[g.name] : [];
            sel[g.name] = cur.includes(opt) ? cur.filter(x => x !== opt) : [...cur, opt];
          } else sel[g.name] = sel[g.name] === opt ? undefined : opt;
          return { ...m, sel };
        });
        const secili = (g, opt) => g.multi
          ? (Array.isArray(optModal.sel[g.name]) && optModal.sel[g.name].includes(opt))
          : optModal.sel[g.name] === opt;
        const eksik = gruplar.some(g => g.required &&
          (g.multi ? !(optModal.sel[g.name]?.length) : !optModal.sel[g.name]));
        const toplam = fiyatEtiketi(optModal.p, optModal.sel);
        return (
          <div onClick={() => setOptModal(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.75)",display:"flex",alignItems:"flex-end",justifyContent:"center",zIndex:100}}>
            <div onClick={e => e.stopPropagation()} style={{background:"#161616",border:"1px solid #2A2A2A",borderRadius:"16px 16px 0 0",padding:20,width:"100%",maxWidth:500,maxHeight:"80vh",overflowY:"auto"}}>
              <div style={{fontSize:16,fontWeight:800,color:"#F0EDE8",marginBottom:4}}>{optModal.p.name}</div>
              <div style={{fontSize:11,color:"#888",marginBottom:14}}>Seçenekleri işaretle{gruplar.some(g=>g.multi) ? " (çoklu seçim olabilir)" : ""}</div>
              {gruplar.map(g => (
                <div key={g.name} style={{marginBottom:14}}>
                  <div style={{fontSize:12,letterSpacing:"0.2px",color:"#8A8580",fontWeight:600,marginBottom:6}}>
                    {g.name.toLocaleUpperCase("tr-TR")}{g.required ? " *" : ""}
                  </div>
                  <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                    {(g.options || []).map(opt => {
                      const fark = Number(g.price_modifiers?.[opt]) || 0;
                      return (
                        <button key={opt} onClick={() => sec(g, opt)}
                          style={{padding:"9px 13px",borderRadius:9,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:cv,
                                  background: secili(g,opt) ? "#FFFFFF" : "#222",
                                  color: secili(g,opt) ? "#000" : "#ccc",
                                  border: "1px solid " + (secili(g,opt) ? "#FFFFFF" : "#333")}}>
                          {opt}{fark ? ` +₺${fark}` : ""}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
              <div style={{display:"flex",gap:8,marginTop:6}}>
                <button onClick={() => setOptModal(null)} style={{flex:1,padding:"13px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:cv}}>Vazgeç</button>
                <button disabled={eksik}
                  onClick={() => { const m = optModal; setOptModal(null); addProduct(m.p, m.sel); }}
                  style={{flex:2,padding:"13px",background:eksik?"#333":"#FFFFFF",color:eksik?"#777":"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:eksik?"not-allowed":"pointer",fontFamily:cv}}>
                  {eksik ? "Zorunlu seçim var" : (toplam==null ? "Devam" : `${hizliEkleme ? hizliAdet+" × " : ""}Ekle · ${tl(toplam*(hizliEkleme?hizliAdet:1))}`)}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
