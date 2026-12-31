import { sikSirasi, genelSikSirasi } from "../../lib/hizliKayit.js";
import { useEffect, useRef, useState } from "react";
import { onayla } from "../../lib/onayla.js";
import { useNavigate } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import Ikon from "../../components/Ikon.jsx";
import HaftalikLig from "../../components/HaftalikLig.jsx";
import { businessDayStart } from "../../lib/businessDay.js";
import { partiDurumOku, biterYazi, manuelBitis } from "../../lib/parti.js";
import { ozellik, PROFIL } from "../../lib/profil.js";
import TelegramBagla from "../../components/TelegramBagla.jsx";
import KasaSayKarti from "../../components/KasaSayKarti.jsx";
import Bildirim, { useSonListe } from "../../components/Bildirim.jsx";
import { misafirHesapAc } from "../../lib/misafirHesap.js";
import { useCanliYenile } from "../../lib/canliYenile.js";
import { tl, sure } from "../../lib/para.js";
import { BorcTahsilPenceresi, BorcEkstrePenceresi } from "../../components/BorcTahsil.jsx";
import KitchenPage from "./KitchenPage.jsx";
import { SERVIS_KALEMLERI, servisHesap, enSonOnce, aramaMetni } from "./servisHesap.js";
import "./ServiceHub.css";
import { personelHata } from "../../lib/errorText.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

const nip = PROFIL === "nip";
const MasaPaneli = nip ? "details" : "div";

export default function TablesPage() {
  const navigate = useNavigate();
  const { staffUser } = useAuth();
  const [diger, setDiger] = useState(false);
  const [sekme, setSekme] = useState("acik");
  const [ara, setAra] = useState("");
  const mutfakIzni = !["viewer", "parttime"].includes(staffUser?.role);
  const [borclar, setBorclar] = useState(null);
  const [borcHata, setBorcHata] = useState(false);
  const [borcKisi, setBorcKisi] = useState(null);
  const [tahsil, setTahsil] = useState(false);
  const [borcMesaj, setBorcMesaj] = useState(null);
  const borcNo = useRef(0);
  const borcYukle = async () => {
    if (!nip || !ozellik("uyeBorc")) return;
    const no = ++borcNo.current;
    const {data, error} = await supabase.rpc("nip_borclular");
    if (no !== borcNo.current) return;
    setBorcHata(!!error);
    if (!error) setBorclar((data || []).filter(b => Number(b.bakiye) > 0.005));
  };
  useEffect(() => {
    if (!nip || !ozellik("uyeBorc")) return;
    borcYukle();
    const yenile = () => {if (document.visibilityState === "visible") borcYukle();};
    document.addEventListener("visibilitychange", yenile);
    const timer = setInterval(yenile, 60000);
    return () => {
      ++borcNo.current;
      document.removeEventListener("visibilitychange", yenile);
      clearInterval(timer);
    };
  }, [staffUser?.id]);
  const sekmeAc = hedef => {
    setAra(""); setDiger(false); setSekme(hedef);
    if (hedef === "borc") borcYukle();
  };
  const [tables, setTables] = useState([]);
  const [orders, setOrders]  = useState([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("all");
  const [editTable, setEditTable] = useState(null);
  const [editName, setEditName] = useState("");
  const [walkinOpen, setWalkinOpen] = useState(false);
  const [walkinName, setWalkinName] = useState("");
  // Tezgah servisi: siparisi alan, hazirlayan ve odemeyi alan ayni kisi.
  // Her musteride isim yazdirmak siranin onunde kaybedilen saniyeler demek —
  // bu yuzden isimsiz acmak TEK DOKUNUS, isim yazmak istege bagli.
  const [uyeler, setUyeler] = useState([]);
  const [sonrakiMisafir, setSonrakiMisafir] = useState(1);
  useSonListe("/tables");
  const [secilenUye, setSecilenUye] = useState(null);
  const [aciliyor, setAciliyor] = useState(false);
  // Parti menusu: vardiyadaki calisan tek dokunusla acar. Ana ekranda duruyor
  // cunku parttime'in /hub'i yok — Ayarlar'a hic ulasamiyor.
  // 31.12.2026 (sahip): "ana ekrana bir switch koysak daha kolay olur, bazen
  // erken baslayabilir parti" — anahtar artik "•••" altinda degil, HEP gorunur.
  const [parti, setParti] = useState(null);
  const [partiBusy, setPartiBusy] = useState(false);
  // Ortak masada birden fazla hesap var; satira dokununca kisiler aciliyor.
  const [acikOrtak, setAcikOrtak] = useState({});
  // yukHata: liste cekilemedi (serit cikar, eski liste ekranda kalir).
  // hata: bir islem basarisiz oldu — { m: metin, n: sayac } kisa bildirim.
  const [yukHata, setYukHata] = useState(false);
  const [hata, setHata] = useState(null);
  const hataGoster = (err) => setHata({ m: personelHata(err), n: Date.now() });

  const kalemAdedi = (o) => nip ? (o.order_items?.length || 0) : Number(o.order_items?.[0]?.count || 0);

  // sessiz: arka planda tazeleme (useCanliYenile). "Yukleniyor" ekrani
  // gosterilmez; liste yerinde guncellenir. Ag hatasinda eski liste kalir.
  // Yalniz en son baslayan yukleme ekrana yazar.
  const yuklemeNo = useRef(0);
  const load = async (sessiz = false) => {
    const no = ++yuklemeNo.current;
    // Tam yuklemede ekran bastan cizilir; eski hata bildirimi yeniden cikmasin.
    if (!sessiz) { setLoading(true); setHata(null); }
    const [{data: tabs, error: masaHata}, {data: ords, error: hesapHata}] = await Promise.all([
      supabase.from("cafe_tables").select("*").in("store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"]).order("sort_order").order("name"),
      supabase.from("orders").select(`id, table_id, customer_name, total, status, created_at, origin_store_id, stores:origin_store_id(slug, name), staff:staff_id(name), ${nip ? SERVIS_KALEMLERI : "order_items(count)"}`).in("origin_store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"]).in("status", ["open","sent","preparing","ready"]),
    ]);
    if (no !== yuklemeNo.current) return;
    // Ilk yuklemede de: hata "0/0 dolu" gibi bos liste olarak gorunmesin.
    if (masaHata || hesapHata) { setYukHata(true); setLoading(false); return; }
    setYukHata(false);
    setTables(tabs || []);
    setOrders(nip ? (ords || []).map(servisHesap).sort(enSonOnce)
      : (ords || []).map(o => ({ ...o, kalan: Number(o.total || 0) })));
    setLoading(false);
  };

  useEffect(() => { load(); }, []);
  useEffect(() => {
    if (nip && staffUser?.id) {
      sikSirasi(supabase,staffUser.id,businessDayStart().toISOString());
      genelSikSirasi(supabase,staffUser.store_ids?.[0],businessDayStart().toISOString());
    }
  }, [staffUser?.id]);
  // Parti anahtari da ayni tazelemeyle okunur (22:00'de program acilir, sabah
  // kapanir, baska cihazdan cevrilir): tezgahta acik duran ekran eski durumu
  // gostermesin. load'un sozu DONMELI — kanca ust uste binmeyi onunla onluyor.
  useCanliYenile("masalar-canli", () => { partiOku(); return load(true); });

  // Üyeler bir kez çekilir. İsim yazarken öneri çıkar, seçilince
  // hesap bastan uyeye baglanir — puani kasada aramaya gerek kalmaz.
  useEffect(() => {
    supabase.from("customers").select("id,name,phone").order("name")
      .then(r => setUyeler(r.data || []));
  }, []);

  // Misafir numarasi isletme gunu icinde artar. Numara etiketten ibaret ama
  // tezgahta ise yarar: "3 numara hazir" diye seslenilebiliyor.
  useEffect(() => {
    const bas = businessDayStart().toISOString();
    supabase.from("orders").select("customer_name")
      .in("origin_store_id", staffUser?.store_ids?.length ? staffUser.store_ids : ["00000000-0000-0000-0000-000000000000"])
      .gte("created_at", bas).like("customer_name", "Misafir %")
      .then(({ data }) => {
        const enBuyuk = (data || []).reduce((m, o) => {
          const n = parseInt(String(o.customer_name).replace("Misafir ", ""), 10);
          return isFinite(n) && n > m ? n : m;
        }, 0);
        setSonrakiMisafir(enBuyuk + 1);
      });
  }, [staffUser?.id]);

  const partiMagaza = staffUser?.store_ids?.[0];
  // BILINEN DURUMUN USTUNE TAHMIN YAZILMAZ. partiDurumOku hatayi "kapali"ya
  // cevirir (musteri menusu icin guvenli yon), ama burada o sonuc bir ANAHTAR
  // olarak cizilir: ag bir an gittiginde acik parti "Kapali" gorunur, dokunan
  // da partiyi kapatacagini sanip YENIDEN ACAR. Bu yuzden:
  //  - hatali okuma bilinen durumu degistirmez; hic durum yoksa anahtar
  //    cizilmez, "okunamadi" satiri cikar,
  //  - okumalar sirali: yenisi basladiysa ya da arada anahtar cevrildiyse
  //    eski yanit atilir (gec gelen eski yanit yeni durumu ezmesin),
  //  - anahtar cevrilirken arka plan okumasi yapilmaz.
  const partiTur = useRef(0);
  const partiMesgul = useRef(false);
  const [partiOkunamadi, setPartiOkunamadi] = useState(false);
  const partiOku = () => {
    if (!partiMagaza || !ozellik("parti") || partiMesgul.current) return;
    const tur = ++partiTur.current;
    supabase.rpc("nip_parti_durum", { p_store_id: partiMagaza })
      .then(({ data, error }) => {
        if (tur !== partiTur.current) return;
        if (error || !(Array.isArray(data) ? data[0] : data)) { setPartiOkunamadi(true); return; }
        setPartiOkunamadi(false);
        setParti(partiDurumOku(data, null));
      }, () => { if (tur === partiTur.current) setPartiOkunamadi(true); });
  };
  useEffect(partiOku, [partiMagaza]);

  const partiDegistir = async () => {
    if (partiBusy || !parti || !partiMagaza) return;
    const ac = !parti.aktif;
    if (ac && !(await onayla(
      `Parti menüsüne geçilsin mi?\n\nMüşteri menüsünde ve sipariş ekranında sadece parti ürünleri (${parti.urunSayisi} ürün) görünecek.\nKendiliğinden normale dönüş: ${biterYazi(manuelBitis())}.`,
      { evet: "Başlat" }
    ))) return;
    // Program saatinde kapatmak o geceyi kapatir (sunucu: party_manual_off_until);
    // sonraki parti gecesinde program yine kendiliginden acar.
    if (!ac && !(await onayla(parti.kaynak === "program"
      ? "Parti menüsü bu gece için kapatılsın mı?\n\nNormal menüye dönülür. Sonraki parti gecesinde program yine kendiliğinden açar."
      : "Normal menüye dönülsün mü?", { evet: "Bitir" }))) return;
    setPartiBusy(true);
    partiMesgul.current = true;
    partiTur.current++;                       // yoldaki okumalar gecersiz
    let yanit;
    try { yanit = await supabase.rpc("nip_parti_ac", { p_store_id: partiMagaza, p_ac: ac }); }
    catch (e) { yanit = { data: null, error: e }; }
    partiTur.current++;                       // cevirme sirasinda baslayan da
    partiMesgul.current = false;
    setPartiBusy(false);
    if (yanit.error || !(Array.isArray(yanit.data) ? yanit.data[0] : yanit.data)) { hataGoster(yanit.error || new Error("Parti durumu okunamadı")); partiOku(); return; }
    setPartiOkunamadi(false);
    setParti(partiDurumOku(yanit.data, null));
  };

  // TEK DOKUNUS: modal yok, klavye yok, isim yok. Tezgahtaki normal hal bu.
  // Numara dokunus aninda sunucudan hesaplanir (lib/misafirHesap.js); dugmedeki
  // numara yalniz onizleme.
  const misafirAc = async (table = null) => {
    if (aciliyor) return;
    setAciliyor(true);
    const { data: newOrd, error, no } = await misafirHesapAc({ staffUser, table });
    setAciliyor(false);
    if (error || !newOrd) { hataGoster(error); return; }
    setSonrakiMisafir((no || 0) + 1);
    navigate("/orders/" + newOrd.id + (nip ? "?ekle=1" : ""));
  };

  const tableOrders = (tableId) => orders.filter(o => o.table_id === tableId);
  const tableHasOpenOrder = (tableId) => orders.find(o => o.table_id === tableId);

  const filtered = tables.filter(t => {
    if (filter === "all") return true;
    if (filter === "dis") return t.section === "Dış" || t.name?.toLowerCase().startsWith("dış");
    if (filter === "cam") return t.name?.toLowerCase().includes("cam");
    if (filter === "cowork") return t.name?.toLowerCase().includes("co-work");
    return true;
  });

  const openOrderForTable = async (table) => {
    // Ortak masada her kisi ayri hesap acar; normal masada acik hesap varsa ona gidilir
    const existing = table.shared ? null : tableHasOpenOrder(table.id);
    if (existing) { navigate("/orders/" + existing.id + (nip ? "?ekle=1" : "")); return; }
    // Cift dokunus ayni masaya ikinci hesabi acmasin (misafirAc ile ayni bayrak).
    if (aciliyor) return;
    setAciliyor(true);
    const { data: newOrd, error } = await supabase.from("orders").insert({
      table_id: table.id, origin_store_id: table.store_id, staff_id: staffUser?.id, status: "open", subtotal: 0, total: 0, discount_amount: 0,
    }).select().single();
    setAciliyor(false);
    if (error) { hataGoster(error); return; }
    navigate("/orders/" + newOrd.id + (nip ? "?ekle=1" : ""));
  };

  const createWalkinOrder = async () => {
    const name = walkinName.trim();
    // Isim ARTIK ZORUNLU DEGIL: bos birakilirsa misafir olarak acilir.
    // Eskiden burada "İsim giriniz" uyarisi cikip akisi kesiyordu.
    if (!name) { setWalkinOpen(false); misafirAc(); return; }
    if (aciliyor) return;
    setAciliyor(true);
    // Üye kimliği kesin eşleşmedir. Sadece benzer isimli hesapları asla birleştirme.
    if (nip && secilenUye?.id) {
      const { data: acik, error: kontrolHata } = await supabase.from("orders")
        .select("id").eq("customer_id", secilenUye.id).eq("origin_store_id", staffUser?.store_ids?.[0])
        .in("status", ["open", "sent", "preparing", "ready"]).order("created_at", { ascending: false }).limit(1);
      if (kontrolHata) { setAciliyor(false); hataGoster(kontrolHata); return; }
      if (acik?.length && await onayla(name + " adına açık bir hesap var. Bu hesaba gitmek ister misin?")) {
        setAciliyor(false); setWalkinOpen(false);
        navigate("/orders/" + acik[0].id + "?ekle=1");
        return;
      }
      if (acik?.length) { setAciliyor(false); return; }
    }
    const { data: newOrd, error } = await supabase.from("orders").insert({
      table_id: null, customer_name: name,
      customer_id: secilenUye?.id || null,
      origin_store_id: staffUser?.store_ids?.[0], staff_id: staffUser?.id,
      status: "open", subtotal: 0, total: 0, discount_amount: 0,
    }).select().single();
    setAciliyor(false);
    if (error) { hataGoster(error); return; }
    setWalkinOpen(false); setWalkinName(""); setSecilenUye(null);
    navigate("/orders/" + newOrd.id + (nip ? "?ekle=1" : ""));
  };

  // Yazdikca uye onerisi. Turkce karakter farki eslesmeyi bozmasin diye
  // sadelestirilerek karsilastirilir; en fazla 5 oneri, digerleri gurultu.
  const sadelestir = (s) => String(s || "")
    .replace(/[ıiİI]/g, "i").replace(/[şŞ]/g, "s").replace(/[ğĞ]/g, "g")
    .replace(/[üÜ]/g, "u").replace(/[öÖ]/g, "o").replace(/[çÇ]/g, "c").toLowerCase();
  const oneriler = walkinName.trim().length < 2 ? [] :
    uyeler.filter(u => sadelestir(u.name).includes(sadelestir(walkinName))).slice(0, 5);

  const saveTableName = async () => {
    if (!editTable) return;
    const newName = editName.trim();
    if (!newName) return;
    const { error } = await supabase.from("cafe_tables").update({ name: newName }).eq("id", editTable.id);
    if (error) { hataGoster(error); return; }
    setEditTable(null); setEditName("");
    load();
  };

  if (loading) return <div style={{color:"#888",fontFamily:cv,padding:20}}>Yükleniyor…</div>;

  const occupiedCount = tables.filter(t => tableHasOpenOrder(t.id)).length;
  const acikToplam = orders.reduce((s, o) => s + o.kalan, 0);

  // ACIK HESAPLAR TEK LISTE. Eskiden masasiz hesaplar ayri bir bolumdeydi ve
  // dolu masalar bos masalarla ayni izgarada duruyordu; garson servis sirasinda
  // hangi hesabin acik oldugunu izgarayi tarayarak buluyordu.
  const acikSatirlar = [];
  // (+) = acik hesaba urun ekle: siparis ekrani "Urun Ekle" alt sayfasi acik
  // gelir (?ekle=1). Satirin geri kalani eskisi gibi hesabi acar.
  const ekleGit = (id) => navigate("/orders/" + id + "?ekle=1");
  orders.filter(o => !o.table_id).forEach(o => acikSatirlar.push({
    key: "o" + o.id, ad: (o.customer_name || "İsimsiz"),
    alt: [o.sonUrun, "Masasız", sure(o.created_at)].filter(Boolean).join(" · "), tutar: o.kalan,
    magaza: o.stores?.slug, git: () => navigate("/orders/" + o.id), ekle: () => ekleGit(o.id),
  }));
  filtered.forEach(t => {
    const ords = tableOrders(t.id);
    if (!ords.length) return;
    const toplam = ords.reduce((s, o) => s + o.kalan, 0);
    if (ords.length === 1 && !t.shared) {
      const o = ords[0];
      const adet = kalemAdedi(o);
      acikSatirlar.push({
        key: "t" + t.id, ad: nip ? [t.name, o.customer_name].filter(Boolean).join(" · ") : t.name, tutar: toplam, magaza: o.stores?.slug,
        alt: [o.sonUrun, sure(o.created_at), o.staff?.name, adet ? adet + " ürün" : null].filter(Boolean).join(" · "),
        git: () => navigate("/orders/" + o.id), ekle: () => ekleGit(o.id),
      });
    } else {
      acikSatirlar.push({
        key: "t" + t.id, ad: t.name + " · " + ords.length + " kişi", tutar: toplam, masa: t, ords,
        alt: ords.map(o => (o.customer_name || "İsimsiz") + " " + tl(o.kalan)).join(" · "),
      });
    }
  });
  const masaAdlari = new Map(tables.map(t => [t.id, t.name]));
  const nerede = (o) => [masaAdlari.get(o.table_id), o.customer_name].filter(Boolean).join(" · ") || "Misafir";
  const aranan = aramaMetni(ara);
  const bulunan = nip && sekme === "acik" ? orders.filter(o => !aranan ||
    aramaMetni(nerede(o)).includes(aranan) ||
    o.order_items?.some(it => aramaMetni(it.product_name).includes(aranan))) : [];
  const kisiler = (borclar || []).filter(b => !aranan || aramaMetni(b.ad).includes(aranan));
  const kisiKapat = () => {setTahsil(false); setBorcKisi(null);};
  const arama = etiket => <label className="nip-servis-ara">
    <Ikon ad="ara" boy={17}/>
    <input type="search" aria-label={etiket} placeholder={etiket} value={ara} onChange={e=>setAra(e.target.value)}/>
  </label>;
  const bosMasalar = filtered.filter(t => tableOrders(t.id).length === 0);

  return (
    <div style={{fontFamily:cv,color:"#F0EDE8"}}>
      <Bildirim/>
      {/* Pencere acikken (klavye) bildirim ustte cikar: altta klavyenin arkasinda kalirdi. */}
      {hata && <Bildirim tur="hata" konum={(walkinOpen || editTable) ? "ust" : "alt"} metin={hata.m} key={hata.n}/>}
      {nip ? (
      <div className="nip-servis-ust">
        <h1>Sipariş</h1>
        <button type="button" aria-label="Diğer işlemler" aria-expanded={diger}
          onClick={() => setDiger(v => !v)}>{diger ? "Kapat" : "•••"}</button>
      </div>

      ) : (
      <div style={{marginBottom:14}}>
        <div style={{fontSize:24,fontWeight:800,color:"#F0EDE8",letterSpacing:"-0.4px"}}>Masalar</div>
        <div style={{fontSize:11,color:"#8A8580",letterSpacing:"1.5px",fontWeight:700,marginTop:3,textTransform:"uppercase"}}>
          {occupiedCount}/{tables.length} dolu{acikToplam > 0 ? " · " + tl(acikToplam) : ""}
        </div>
      </div>

      )}

      {yukHata && (
        <div role="alert" style={{display:"flex",alignItems:"center",gap:10,background:"#1A1A1A",border:"1px solid #C87A6A",borderRadius:12,padding:"10px 14px",fontSize:13,marginBottom:12}}>
          <Ikon ad="uyari" boy={16}/>
          <span style={{flex:1}}>Bağlantı kurulamadı — liste güncel olmayabilir.</span>
          <button onClick={() => load()} style={{minHeight:44,padding:"0 14px",background:"transparent",color:"#F0EDE8",border:"1px solid #3A3A3A",borderRadius:10,fontWeight:700,fontFamily:"inherit"}}>Tekrar dene</button>
        </div>
      )}

      {nip && diger && (
        <div className="nip-servis-kisayol">
          <button onClick={() => navigate("/orders")}>Sipariş geçmişi <Ikon ad="sag" boy={17}/></button>
          <button onClick={() => navigate("/payment")}>Ödemeler <Ikon ad="sag" boy={17}/></button>
        </div>
      )}
      {(!nip || diger) && <HaftalikLig compact />}

      {/* Gece kapanis karti: 21:00-07:00, kasa sayilmamissa. Hizli odeme
          siparis ekranina gelince kasa ekranina ugranmayabiliyor. */}
      {(!nip || diger) && <KasaSayKarti/>}

      {/* Telegram'i bagli olmayan personel (cogu part-time) QR siparisini
          kacirmasin: baglanti kutusu burada da cikar, baglaninca kaybolur. */}
      {(!nip || diger) && <TelegramBagla style={{marginBottom:12}}/>}

      {/* PARTI ANAHTARI. Hep gorunur: parti erken baslarsa aranan sey bu.
          Kapaliyken sakin tek satir (gunduz gozu tirmalamasin), acikken beyaz
          ve belirgin. Tum satir anahtardir; onay sorusu yanlis dokunusu tutar. */}
      {!parti && partiOkunamadi && ozellik("parti") && (
        <div role="status" style={{display:"flex",alignItems:"center",gap:11,padding:"9px 14px",borderRadius:12,marginBottom:12,
          background:"#161616",border:"1px solid #2A2A2A",color:"#888",fontSize:13,lineHeight:1.5}}>
          <Ikon ad="kampanya" boy={19} style={{flexShrink:0}}/>
          <span>Parti menüsünün durumu okunamadı. Bağlantı gelince anahtar burada görünür.</span>
        </div>
      )}
      {parti && ozellik("parti") && (
        <button type="button" role="switch" aria-checked={parti.aktif} disabled={partiBusy}
          aria-label={"Parti menüsü: " + (parti.aktif ? "açık" : "kapalı")}
          onClick={partiDegistir} style={{
          display:"flex",alignItems:"center",gap:11,width:"100%",textAlign:"left",fontFamily:"inherit",
          cursor:partiBusy?"default":"pointer",
          padding:parti.aktif?"12px 14px":"9px 14px",borderRadius:12,marginBottom:12,opacity:partiBusy?0.6:1,
          background: parti.aktif ? "#FFFFFF" : "#161616",
          border: "1px solid " + (parti.aktif ? "#FFFFFF" : "#2A2A2A"),
          color: parti.aktif ? "#000" : "#F0EDE8",
        }}>
          <Ikon ad="kampanya" boy={19} style={{flexShrink:0}}/>
          <span style={{flex:1,minWidth:0,display:"block"}}>
            <span style={{display:"block",fontSize:15,fontWeight:800}}>
              {parti.aktif ? "PARTİ MENÜSÜ AÇIK" : "Parti menüsü"}
            </span>
            <span style={{display:"block",fontSize:12,marginTop:2,lineHeight:1.5,
                         color: parti.aktif ? "#444" : "#888"}}>
              {parti.aktif
                ? `Sadece ${parti.urunSayisi} parti ürünü görünüyor${parti.kaynak === "manuel" && parti.biter ? ` · normale dönüş ${biterYazi(parti.biter)}` : parti.kaynak === "program" ? " · program saati" : ""}`
                : parti.urunSayisi > 0
                  ? `Kapalı · açınca menü ${parti.urunSayisi} parti ürününe iner`
                  : "Önce Parti Menüsü ekranından ürün seç"}
            </span>
          </span>
          {/* Anahtar gorseli: yalniz gosterge, dokunusu satir aliyor. */}
          <span aria-hidden="true" style={{
            flexShrink:0,width:50,height:30,borderRadius:15,position:"relative",
            background: parti.aktif ? "#111111" : "#2E2E2E",
            border: "1px solid " + (parti.aktif ? "#111111" : "#3A3A3A"),
            transition:"background .15s",
          }}>
            <span style={{
              position:"absolute",top:2,left:parti.aktif?22:2,width:24,height:24,borderRadius:12,
              background: parti.aktif ? "#D2FA65" : "#8A8580",
              transition:"left .15s",
            }}/>
          </span>
        </button>
      )}

      {!nip && <>
      {/* Sik olan is solda ve tek dokunus. Isim yazmak istege bagli bir yan
          yol — tezgahta sira varken klavye acilmiyor. */}
      <div style={{display:"flex",gap:8,marginBottom:16}}>
        <button onClick={() => misafirAc()} disabled={aciliyor} style={{flex:2,padding:"16px 14px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:12,fontSize:16,fontWeight:800,cursor:"pointer",boxShadow:"0 2px 8px rgba(255,255,255,0.3)",display:"flex",alignItems:"center",justifyContent:"center",gap:8,opacity:aciliyor?0.6:1}}>
          <Ikon ad="ekle" boy={17}/>Misafir {sonrakiMisafir}
        </button>
        <button onClick={() => { setWalkinName(""); setSecilenUye(null); setWalkinOpen(true); }} style={{flex:1,padding:"16px 12px",background:"transparent",color:"#F0EDE8",border:"1px solid #2A2A2A",borderRadius:12,fontSize:14,fontWeight:700,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",gap:7}}>
          <Ikon ad="kisi" boy={15}/>İsimle
        </button>
      </div>

      </>}

      {nip && <section className="nip-servis" aria-label="Servis">
        {sekme === "borc" ? <>
          <button className="nip-link" onClick={() => sekmeAc("acik")}><Ikon ad="oksol" boy={17}/>Açık hesaplara dön</button>
          <div className="nip-servis-ozet">
            <strong>Borçlular {borclar && !borcHata ? borclar.length : ""}</strong>
            {borclar && !borcHata && <strong>{tl(borclar.reduce((n,b)=>n+Number(b.bakiye),0))}</strong>}
          </div>
          {arama("Borçlu ara")}
          {borcHata ? <button role="alert" className="nip-link" onClick={borcYukle}>Borçlar alınamadı · Tekrar dene</button>
          : !borclar ? <p role="status">Yükleniyor…</p> : !kisiler.length ? <p>{aranan ? "Eşleşen kişi yok." : "Açık borç yok."}</p>
          : <div className="nip-hesaplar">{kisiler.map(b => {
            const kisi = {id:b.customer_id,ad:b.ad,telefon:b.telefon,bakiye:Number(b.bakiye)};
            return <div className="nip-adisyon" key={b.customer_id}>
              <button className="nip-ad" onClick={()=>setBorcKisi(kisi)}>
                <b>{b.ad}</b><small>Borç dökümü</small>
              </button>
              <button className="nip-ode" onClick={()=>{setBorcKisi(kisi);setTahsil(true);}} aria-label={b.ad+" · "+tl(b.bakiye)+" borç tahsil et"}>
                <b>{tl(b.bakiye)}</b><small>Tahsil et</small>
              </button>
            </div>;
          })}</div>}
          <button className="nip-link" onClick={()=>navigate("/payment")}>Tüm ödeme işlemleri <Ikon ad="sag" boy={15}/></button>
          {borcKisi && (tahsil
            ? <BorcTahsilPenceresi kisi={borcKisi} onKapat={kisiKapat} onBitti={({kalan,tutar,yontem})=>{
                setBorcMesaj({id:Date.now(),metin:borcKisi.ad+" · "+tl(tutar)+(yontem==="af"?" silindi. ":" alındı. ")+(kalan>0.005?tl(kalan)+" kaldı.":"Borç kapandı.")});
                kisiKapat();setBorclar(null);borcYukle();
              }}/>
            : <BorcEkstrePenceresi kisi={borcKisi} onKapat={kisiKapat} onDegisti={borcYukle}/>)}
          {borcMesaj && <Bildirim metin={borcMesaj.metin} key={borcMesaj.id}/>}
        </> : <>
          <div className="nip-servis-kisayol">
            <button className="nip-yeni" onClick={() => misafirAc()} disabled={aciliyor}>
              <Ikon ad="ekle" boy={20}/>{aciliyor ? "Açılıyor…" : "Yeni sipariş"}
            </button>
            <button onClick={() => { setWalkinName(""); setSecilenUye(null); setWalkinOpen(true); }} disabled={aciliyor}>
              <Ikon ad="kisi" boy={17}/> İsim / Üye
            </button>
          </div>
          <div className="nip-sekmeler" role="group" aria-label="Sipariş görünümü">
            <button onClick={() => sekmeAc("acik")} aria-pressed={sekme==="acik"}>Açık hesaplar <span>{yukHata ? "—" : orders.length}</span></button>
            <button onClick={() => sekmeAc("bos")} aria-pressed={sekme==="bos"}>Boş <span>{yukHata ? "—" : tables.length-occupiedCount}</span></button>
            {mutfakIzni && <button onClick={() => sekmeAc("mutfak")} aria-pressed={sekme==="mutfak"}>Mutfak</button>}
          </div>
          {sekme === "acik" && <>
            {arama("Masa, isim veya ürün ara")}
            <div className="nip-servis-ozet">
              <span>Kalan <b>{yukHata ? "—" : tl(acikToplam)}</b></span>
              {ozellik("uyeBorc") && <button className="nip-link" onClick={() => sekmeAc("borc")}>
                Borçlular {borclar && !borcHata ? borclar.length : "—"}<Ikon ad="sag" boy={14}/>
              </button>}
            </div>
            <div className="nip-hesaplar">
              {bulunan.map(o => {
                const ad = nerede(o);
                const eski = Date.now()-Date.parse(o.created_at) > 12*3600000;
                const not = [o.bolundu ? "Kısmi" : "", sure(o.created_at)+(eski ? " açık" : ""), o.sonUrun].filter(Boolean).join(" · ");
                return <div key={o.id} className="nip-adisyon">
                  <button className="nip-ad" onClick={() => ekleGit(o.id)}>
                    <b>{ad}</b>
                    <small className={eski || o.bolundu ? "nip-eski" : undefined}>{not}</small>
                  </button>
                  <button className="nip-ode" aria-label={ad+" · "+(o.kalan>0?"Ödeme "+tl(o.kalan):"Adisyon")}
                      onClick={() => navigate(o.kalan>0 ? "/payment?order="+o.id : "/orders/"+o.id)}>
                    <b>{tl(o.kalan)}</b><small>{o.kalan>0 ? "Ödeme" : "Adisyon"}</small>
                  </button>
                  <button className="nip-ekle" disabled={aciliyor} aria-label={ad+" için ürün ekle"} onClick={() => ekleGit(o.id)}>
                    <Ikon ad="ekle" boy={21}/>
                  </button>
                </div>;
              })}
              {!bulunan.length && !yukHata && <p>{aranan ? "Eşleşen hesap yok." : "Açık hesap yok."}</p>}
            </div>
          </>}
          {sekme==="bos" && <div className="nip-bos">
            <div className="nip-bolge" role="group" aria-label="Masa bölgesi">
              {[["all","Tümü"],["dis","Dış"],["cam","Ön cam"],["cowork","Co-work"]].map(([k,l])=>
                <button key={k} aria-pressed={filter===k} onClick={()=>setFilter(k)}>{l}</button>)}
            </div>
            <div className="nip-servis-kisayol">{bosMasalar.map(t=>
              <button key={t.id} disabled={aciliyor || yukHata} onClick={()=>openOrderForTable(t)}>
                {t.name}<Ikon ad="ekle" boy={17}/>
              </button>)}</div>
            {filtered.filter(t=>t.shared && tableHasOpenOrder(t.id)).map(t=>
              <button className="nip-link" key={t.id} disabled={aciliyor || yukHata} onClick={()=>openOrderForTable(t)}>
                <Ikon ad="ekle" boy={17}/>{t.name} · Yeni kişi
              </button>)}
            {!bosMasalar.length && !yukHata && <p>Burada boş masa yok.</p>}
          </div>}
          {sekme==="mutfak" && mutfakIzni && <KitchenPage/>}
        </>}
      </section>}

      {(!nip || diger) && <MasaPaneli className={nip ? "nip-masa-panel" : undefined}>
        {nip && <summary>
          Masalar <span>{occupiedCount}/{tables.length} dolu{acikToplam > 0 ? " · " + tl(acikToplam) + " kalan" : ""}</span>
        </summary>}
      <div style={{display:"flex",gap:8,marginBottom:16,overflowX:"auto"}}>
        {[["all","TÜMÜ"],["dis","DIŞ"],["cam","ÖN CAM"],["cowork","CO-WORK"]].map(([k,l]) => (
          <button key={k} onClick={() => setFilter(k)} aria-pressed={filter === k} style={{padding:"0 16px",minHeight:44,border:"none",borderRadius:22,fontSize:13,fontWeight:700,letterSpacing:"0.5px",background:filter===k?"#FFFFFF":"#222",color:filter===k?"#000":"#A8A39C",cursor:"pointer",whiteSpace:"nowrap",flexShrink:0}}>{l}</button>
        ))}
      </div>

      {acikSatirlar.length > 0 && (
        <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:20}}>
          <div style={{fontSize:11,color:"#8A8580",letterSpacing:"1.5px",fontWeight:700,textTransform:"uppercase"}}>
            Açık hesaplar — satıra dokun
          </div>
          {acikSatirlar.map((s) => {
            const ortak = !!s.ords;
            const acik = ortak && acikOrtak[s.key];
            return (
              <div key={s.key}>
                {/* KARTIN HER YERI hesabi aciyor. Eskiden yalnizca alttaki kucuk
                    dugme calisiyordu; servis sirasinda en cok iskalanan yer burasiydi. */}
                <div onClick={ortak ? () => setAcikOrtak(p => ({...p, [s.key]: !p[s.key]})) : s.git}
                  style={{background:"#1A1A1A",border:"1px solid #2A2A2A",borderRadius:12,
                          padding:"13px 15px",cursor:"pointer",display:"flex",alignItems:"center",gap:12}}>
                  <div style={{flex:1,minWidth:0}}>
                    {s.magaza && <div style={{display:"inline-block",background:s.magaza==="doner"?"#FFFFFF":"#222222",color:s.magaza==="doner"?"#000":"#F0EDE8",padding:"2px 8px",borderRadius:6,fontSize:12,fontWeight:600,letterSpacing:"0.2px",marginBottom:4}}>{s.magaza==="doner"?"MUTFAK":"PARIS"}</div>}
                    <div style={{fontSize:17,fontWeight:800,color:"#F0EDE8",overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.ad}</div>
                    <div style={{fontSize:12,color:"#888",marginTop:3,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{s.alt}</div>
                  </div>
                  <span style={{fontSize:18,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(s.tutar)}</span>
                  {/* Sahadaki en sik is: acik masaya bir urun daha. Tek dokunusla
                      ekleme katmani acik gelir; karta dokunmayi bozmaz. */}
                  {s.ekle && (
                    <button onClick={(e) => { e.stopPropagation(); s.ekle(); }} aria-label={"Ürün ekle: " + s.ad} title="Ürün ekle"
                      style={{width:44,height:44,flexShrink:0,background:"#FFFFFF",color:"#000",border:"none",borderRadius:"50%",cursor:"pointer",
                              display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"inherit"}}>
                      <Ikon ad="ekle" boy={18} kalin={2.4}/>
                    </button>
                  )}
                  <span style={{color:"#888888",display:"flex"}}><Ikon ad={ortak && acik ? "asagi" : "sag"} boy={14}/></span>
                </div>
                {acik && (
                  <div style={{display:"flex",flexDirection:"column",gap:6,padding:"8px 0 0 12px"}}>
                    {s.ords.map(o => (
                      <div key={o.id} onClick={() => navigate("/orders/" + o.id)}
                        style={{display:"flex",justifyContent:"space-between",alignItems:"center",background:"#0C0C0C",
                                border:"1px solid #2A2A2A",borderRadius:8,padding:"10px 12px",cursor:"pointer"}}>
                        <span style={{fontSize:13,fontWeight:700,color:"#F0EDE8",flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{o.customer_name || "İsimsiz"}</span>
                        <span style={{fontSize:13,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{tl(o.kalan)}</span>
                        <button onClick={(e) => { e.stopPropagation(); ekleGit(o.id); }} aria-label={"Ürün ekle: " + (o.customer_name || "İsimsiz")} title="Ürün ekle"
                          style={{width:44,height:44,marginLeft:8,flexShrink:0,background:"#FFFFFF",color:"#000",border:"none",borderRadius:"50%",cursor:"pointer",
                                  display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"inherit"}}>
                          <Ikon ad="ekle" boy={16} kalin={2.4}/>
                        </button>
                        <span style={{color:"#888888",display:"flex",marginLeft:6}}><Ikon ad="sag" boy={13}/></span>
                      </div>
                    ))}
                    <button onClick={() => openOrderForTable(s.masa)} disabled={aciliyor}
                      style={{padding:"10px",minHeight:44,background:"transparent",color:"#F0EDE8",border:"1px solid #2A2A2A",
                              borderRadius:8,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",opacity:aciliyor?0.6:1}}>
                      + Yeni kişi
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {bosMasalar.length > 0 && (
        <>
          <div style={{fontSize:11,color:"#8A8580",letterSpacing:"1.5px",fontWeight:700,textTransform:"uppercase",marginBottom:10}}>
            Boş masalar
          </div>
          {/* Bos masalar artik ekranin yarisini kaplayan kartlar degil, kucuk kutucuklar. */}
          <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
            {bosMasalar.map(t => (
              <div key={t.id} style={{display:"flex",alignItems:"center",border:"1px solid #2A2A2A",borderRadius:10,overflow:"hidden"}}>
                <button onClick={() => openOrderForTable(t)} disabled={aciliyor}
                  style={{padding:"11px 14px",minHeight:44,background:"transparent",color:"#F0EDE8",border:"none",
                          fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",opacity:aciliyor?0.6:1}}>
                  {t.name}{t.shared && <span style={{marginLeft:6,fontSize:12,color:"#8A8580",fontWeight:600,letterSpacing:"0.2px"}}>Ortak</span>}
                </button>
                <button onClick={(e) => {e.stopPropagation(); setEditTable(t); setEditName(t.name);}}
                  title="Adını değiştir" aria-label={"Masa adını değiştir: " + t.name}
                  style={{minWidth:44,minHeight:44,padding:0,background:"transparent",border:"none",borderLeft:"1px solid #2A2A2A",color:"#888888",
                          cursor:"pointer",fontFamily:"inherit",display:"flex",alignItems:"center",justifyContent:"center"}}><Ikon ad="kalem" boy={15}/></button>
              </div>
            ))}
          </div>
        </>
      )}

      </MasaPaneli>}

      {walkinOpen && (
        <div onClick={() => setWalkinOpen(false)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100,padding:20}}>
          <div onClick={e => e.stopPropagation()} style={{background:"#1A1A1A",border:"1px solid #2A2A2A",borderRadius:16,padding:24,width:"100%",maxWidth:400}}>
            <div style={{fontSize:20,fontWeight:800,color:"#F0EDE8",marginBottom:6}}>İsimle Hesap Aç</div>
            <div style={{fontSize:12,color:"#888",marginBottom:14}}>Tanıdığın biriyse adını yaz. Üyeyse listeden seç — puanı kasada aramana gerek kalmaz.</div>
            <input value={walkinName} onChange={e => { setWalkinName(e.target.value); setSecilenUye(null); }} autoFocus placeholder="Müşteri adı..."
              onKeyDown={e => e.key === "Enter" && createWalkinOrder()}
              style={{width:"100%",padding:"14px 16px",background:"#0C0C0C",border:"1px solid "+(secilenUye?"#FFFFFF":"#2A2A2A"),borderRadius:10,color:"#F0EDE8",fontSize:16,outline:"none",marginBottom:10}}/>

            {/* Uye onerileri: secilince hesap bastan uyeye baglanir. */}
            {oneriler.length > 0 && !secilenUye && (
              <div style={{display:"flex",flexDirection:"column",gap:6,marginBottom:12}}>
                {oneriler.map(u => (
                  <div key={u.id} onClick={() => { setSecilenUye(u); setWalkinName(u.name); }}
                    style={{display:"flex",alignItems:"center",gap:8,padding:"11px 12px",background:"#0C0C0C",border:"1px solid #2A2A2A",borderRadius:9,cursor:"pointer"}}>
                    <Ikon ad="yildiz" boy={13} style={{color:"#8A8580",flexShrink:0}}/>
                    <span style={{fontSize:14,fontWeight:700,color:"#F0EDE8",flex:1,minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{u.name}</span>
                    {u.phone && <span style={{fontSize:11,color:"#666"}}>{u.phone}</span>}
                  </div>
                ))}
              </div>
            )}
            {secilenUye && (
              <div style={{fontSize:12,color:"#F0EDE8",marginBottom:12,display:"flex",alignItems:"center",gap:6}}>
                <Ikon ad="onay" boy={13}/>Üye olarak açılacak · puan kazanacak
              </div>
            )}

            <div style={{display:"flex",gap:8,marginBottom:10}}>
              <button onClick={() => setWalkinOpen(false)} style={{flex:1,padding:"12px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer"}}>İptal</button>
              <button onClick={createWalkinOrder} disabled={aciliyor} style={{flex:2,padding:"12px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:"pointer",opacity:aciliyor?0.6:1}}>{aciliyor ? "Açılıyor…" : "Hesap Aç"}</button>
            </div>
            {/* Kacis yolu: modal acildi ama isim gerekmiyorsa akis kesilmesin. */}
            <button onClick={() => { setWalkinOpen(false); misafirAc(); }} style={{width:"100%",padding:"12px",background:"transparent",color:"#8A8580",border:"1px dashed #333",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
              İsim gerekmiyor — Misafir {sonrakiMisafir} olarak aç
            </button>
          </div>
        </div>
      )}

      {editTable && (
        <div onClick={() => setEditTable(null)} style={{position:"fixed",inset:0,background:"rgba(0,0,0,0.7)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:100,padding:20}}>
          <div onClick={e => e.stopPropagation()} style={{background:"#1A1A1A",border:"1px solid #2A2A2A",borderRadius:16,padding:24,width:"100%",maxWidth:400}}>
            <div style={{fontSize:18,fontWeight:800,color:"#F0EDE8",marginBottom:14}}>Masa adını değiştir</div>
            <input value={editName} onChange={e => setEditName(e.target.value)} autoFocus
              onKeyDown={e => e.key === "Enter" && saveTableName()}
              style={{width:"100%",padding:"14px 16px",background:"#0C0C0C",border:"1px solid #FFFFFF",borderRadius:10,color:"#F0EDE8",fontSize:16,outline:"none",marginBottom:14}}/>
            <div style={{display:"flex",gap:8}}>
              <button onClick={() => setEditTable(null)} style={{flex:1,padding:"12px",background:"transparent",color:"#888",border:"1px solid #333",borderRadius:10,fontSize:14,fontWeight:700,cursor:"pointer"}}>İptal</button>
              <button onClick={saveTableName} style={{flex:2,padding:"12px",background:"#FFFFFF",color:"#000",border:"none",borderRadius:10,fontSize:14,fontWeight:800,cursor:"pointer"}}>Kaydet</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
