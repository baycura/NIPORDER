import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { supabase } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import FormPencere, { altlikStil } from "../../components/FormPencere.jsx";
import { useServiceTasks } from "../../components/ServiceTasks.jsx";
import Ikon from "../../components/Ikon.jsx";
import SayiGirisi from "../../components/SayiGirisi.jsx";
import { sonListe } from "../../components/Bildirim.jsx";
import { personelHata } from "../../lib/errorText.js";
import { KUPURLER, BOZUKLAR, kupurToplam, fmtTL, NOT_ESIGI, farkRengi, TASLAK_KEY, denomsTemizle,
  toplamDenoms } from "../../lib/cashCount.js";
import { PARIS_STORE_ID } from "../../lib/stores.js";
import { GIDER_KATEGORILERI } from "../../lib/gider.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
const hv = "'Bebas Neue','Barlow Condensed','Coolvetica Condensed',sans-serif";

const C = {
  card: "#161616", line: "#2A2A2A", ink: "#F0EDE8", muted: "#8A8A86",
  faint: "#8A8A86", accent: "#FFFFFF", down: "#C87A6A", up: "#7FA88A",
};

// Kasa Sayimi — kapanista cekmecedeki nakdi sayip "olmasi gereken" ile
// karsilastirir ve muhurler.
//
// Ekranin tek isi dogru sayiyi gostermek DEGIL, yanlis sayiyi gostermemek:
// beklenen tutar sunucudan gelmiyorsa fark HIC gosterilmez. Sifiri gercek
// sanmak, sayilan paranin tamamini "fazla" gostermek demektir.
export default function CashCountPage() {
  const { staffUser } = useAuth();
  const navigate = useNavigate();
  const storeIds = staffUser?.store_ids || [];
  const [params] = useSearchParams();
  const { count } = useServiceTasks();
  const requestedMode = params.get("mode");
  const serviceFlow = ["handoff","closing"].includes(requestedMode);
  const [receiver, setReceiver] = useState("");
  const [receivers, setReceivers] = useState([]);
  const [review, setReview] = useState(null);
  const [fullCount, setFullCount] = useState(false);
  const [refetch, setRefetch] = useState(0);
  const [storeError, setStoreError] = useState("");
  const [readyDraft, setReadyDraft] = useState("");
  const entryId = useRef(null);
  const countId = useRef(null);
  const requestNo = useRef(0);

  const [stores, setStores] = useState([]);
  const [storeId, setStoreId] = useState(storeIds.length === 1 ? storeIds[0] : serviceFlow && storeIds.includes(PARIS_STORE_ID) ? PARIS_STORE_ID : null);
  const [ozet, setOzet] = useState(null);        // null = henuz gelmedi
  const [ozetHata, setOzetHata] = useState(null);
  const [adetler, setAdetler] = useState({});
  const [bozukAcik, setBozukAcik] = useState(false);
  // "Toplami yaz" varsayilan: gece yorgun personel 9 kupur alani yerine tek
  // sayi girer. Kupur kupur saymak isteyen ikinci kipi secer.
  const [kip, setKip] = useState("toplam");
  const [toplamElle, setToplamElle] = useState("");
  // Yeniden baslangic (nip_kasa_durumu). undefined = yukleniyor; null =
  // alinamadi, ekran eski kurallarla calisir.
  const [durum, setDurum] = useState(undefined);
  // "+ Gider": kasadan odenen gideri sayim ekranindan cikmadan girmek.
  const [giderAcik, setGiderAcik] = useState(false);
  const [gider, setGider] = useState({ tutar: "", aciklama: "", kategori: "gida" });
  const [giderBusy, setGiderBusy] = useState(false);
  const [giderBilgi, setGiderBilgi] = useState(null);
  const [cekilen, setCekilen] = useState("");
  // POS cihazinin gunsonu (Z) kart toplami — kartin BAGIMSIZ dogrulamasi.
  // Kasa sayimi nakdi dogruluyor, stok sayimi tuketimi; kart tarafinda
  // sistemin kendi kaydindan baska kaynak yoktu.
  const [pos, setPos] = useState("");
  const [sayan, setSayan] = useState(staffUser?.name || "");
  const [not, setNot] = useState("");
  const [busy, setBusy] = useState(false);
  const [bitti, setBitti] = useState(null);
  // Kapanis vardiyasi: "sayan kisi" tek dokunusla bu listeden secilir.
  // Kural sahibin agzindan: dukkani kapatan vardiyada kim varsa o sayar.
  const [vardiya, setVardiya] = useState([]);
  // Iki sayim turu: 17:00 vardiya DEVRI (cekmece fotografi, gunde birden cok
  // olabilir) ve gece KAPANISI (gunde tek, acilis zincirini besler). Saatten
  // tahmin edilir, elle degistirilebilir: aksam 20'den sabah 7'ye kapanis —
  // 03:00'ten sonraki gec kapanista da sunucu "kasa gunu" ile dune yazar.
  const [tur, setTur] = useState(() => {
    if (serviceFlow) return requestedMode === "handoff" ? "devir" : "kapanis";
    const saat = new Date().getHours();
    return saat >= 20 || saat < 7 ? "kapanis" : "devir";
  });
  const kapanis = tur === "kapanis";

  useEffect(() => {
    if (serviceFlow) setTur(requestedMode === "handoff" ? "devir" : "kapanis");
    setReview(null);
  }, [requestedMode]);
  useEffect(() => {
    setReceiver(""); setReceivers([]);
    if (kapanis || !storeId) return;
    let cancelled = false;
    supabase.from("staff").select("id,name").eq("is_active",true)
      .contains("store_ids",[storeId]).neq("role","viewer").neq("id",staffUser.id).order("name")
      .then(({data}) => {
        if (cancelled || !data) return;
        setReceivers(data);
        const name = params.get("receiver")?.trim().toLocaleLowerCase("tr-TR");
        const matches = data.filter(person => (person.name || "").toLocaleLowerCase("tr-TR").split(" ")[0] === name);
        if (matches.length === 1) setReceiver(matches[0].id);
      });
    return () => { cancelled = true; };
  }, [storeId, kapanis, staffUser.id, params]);
  const recipient = receivers.find(item => item.id === receiver)?.name;
  useEffect(() => {
    if (!storeIds.length) { setStoreError("Hesabına bağlı mağaza yok."); return; }
    supabase.from("stores").select("id,name,slug").in("id", storeIds).order("slug")
      .then(r => {
        setStores(r.data || []);
        if ((r.error || !r.data?.length) && storeIds.length > 1) setStoreError("Mağazalar yüklenemedi. Sayfayı yenile.");
        if (r.data?.length===1 && storeIds.length>1) setStoreId(r.data[0].id);
      });
  }, [staffUser?.id]);
  // Beklenen tutar ve kapanış aynı kasa gününe ait olmalı.
  useEffect(() => {
    if (!storeId) return;
    const n = ++requestNo.current;
    setOzet(null); setDurum(undefined); setOzetHata(null);
    Promise.all([
      supabase.rpc("kasa_gun_ozeti",{p_store_id:storeId}),
      supabase.rpc("nip_kasa_durumu",{p_store_id:storeId})
    ]).then(([summary,status]) => {
      if (n !== requestNo.current) return;
      const row = a => Array.isArray(a.data) ? a.data[0] : a.data;
      const o = row(summary), d = row(status);
      if (summary.error || status.error || !o?.isletme_gunu || d?.isletme_gunu !== o.isletme_gunu || o.beklenen == null) {
        setOzetHata("Güncel kasa ve sayım bilgileri eşleşmedi.");
        return;
      }
      setOzet(o); setDurum(d);
    }).catch(() => { if(n === requestNo.current) setOzetHata("Kasa bilgileri alınamadı."); });
    return () => { ++requestNo.current; };
  }, [storeId, refetch]);

  useEffect(() => {
    if (!storeId) return;
    // iptal bayragi: magaza A→B gecisinde A'nin gec gelen cevabi B'nin
    // ekranina yazilmasin (inceleme bulgusu).
    let iptal = false;
    supabase.rpc("nip_kapanis_vardiyasi", { p_store_id: storeId })
      .then(({ data }) => { if (!iptal) setVardiya(data || []); });
    return () => { iptal = true; };
  }, [storeId]);

  // Taslak: her tusa basista yazilir. Gece yarisi ekran kapanirsa sayim
  // bastan girilmesin.
  const gun = ozet?.isletme_gunu || "";
  const draftKey = storeId && gun ? TASLAK_KEY(storeId,gun) + "_" + staffUser.id + "_" + tur : "";
  useEffect(() => {
    if (!draftKey) return;
    let t = {};
    try {
      const legacy = JSON.parse(localStorage.getItem(TASLAK_KEY(storeId,gun)) || "null");
      const saved = localStorage.getItem(draftKey);
      t = saved ? JSON.parse(saved) : (legacy?.sayan === staffUser.name ? legacy : {});
      if (!saved && t === legacy) localStorage.removeItem(TASLAK_KEY(storeId,gun));
    } catch { /* Bozuk taslak sayımı engellemez. */ }
    setAdetler(t?.adetler || {});
    setBozukAcik(BOZUKLAR.some(k => t?.adetler?.[k]));
    setKip(t?.kip === "kupur" ? "kupur" : "toplam");
    setToplamElle(t?.toplamElle || "");
    setCekilen(t?.cekilen || ""); setNot(t?.not || ""); setPos(t?.pos || "");
    setSayan(t?.sayan || staffUser.name || "");
    countId.current = t?.submissionId || null;
    setReadyDraft(draftKey);
  }, [draftKey]);
  useEffect(() => {
    if (!draftKey || draftKey !== readyDraft || bitti) return;
    try {
      localStorage.setItem(draftKey, JSON.stringify({ adetler, kip, toplamElle, cekilen, not, sayan, pos, submissionId:countId.current }));
    } catch { /* Tarayıcıda boş alan olmayabilir. */ }
  }, [adetler, kip, toplamElle, cekilen, not, sayan, pos, draftKey, readyDraft, bitti, busy]);

  const sayilan = useMemo(
    () => kip === "toplam" ? (Number(toplamElle) || 0) : kupurToplam(adetler),
    [kip, toplamElle, adetler]);
  const yeniden = !!durum?.yeniden;
  // Yeni baslangicta beklenen bilinmez: fark hic hesaplanmaz, gosterilmez.
  const beklenen = ozet && !yeniden ? Number(ozet.beklenen || 0) : null;
  // Sayi girilmeden fark gosterilmez: bos kutu "−₺10.440 eksik" diye korkutmasin.
  const sayimGirildi = kip === "toplam"
    ? String(toplamElle).trim() !== ""
    : Object.values(adetler).some(v => v !== "" && v != null);
  const fark = beklenen === null || !sayimGirildi ? null : Math.round((sayilan - beklenen)*100)/100;
  const notGerekli = fark !== null && Math.abs(fark) > NOT_ESIGI;
  // KAPANIS SONRASI kurali — YALNIZ kapanis sayiminda: gunun acik hesabi
  // varsa servis bitmemis demektir; o hesabin nakdi henuz kayitlarda olmadigi
  // icin beklenen EKSIK hesaplanir. Devirde (17:00) acik hesap isin dogasi.
  // Sunucu da ayni kurali zorlar (fn_kasa_sayimi_doldur): gerekcesiz gecmez.
  const acikVar = kapanis && ozet ? Number(ozet.acik_bugun_adet || 0) > 0 : false;
  // Acik hesap varken "nakitsiz gece" kestirmesi guvenilmez: o hesap nakit
  // kapanabilirdi. Devirde de anlamsiz. Tam form acilir.
  const nakitsizGun = ozet && kapanis && !fullCount && !yeniden && !acikVar && !sayimGirildi && !cekilen && !pos
                          && Number(ozet.nakit || 0) === 0
                          && Number(ozet.nakit_gider || 0) === 0
                          && Number(ozet.acilis || 0) === 0;

  // DUGME NEDEN BASILMIYOR: kaydet'in denetimleriyle AYNI sirada tek cumle.
  // Eskiden dugme etkin gorunuyor, basinca tarayicinin uyari kutusu cikiyordu
  // (dokuz ayri kutu); mühür dugmesi soluk gorunup yine de tiklaniyordu.
  const engelBul = (bosOnay) => {
    if (!storeId) return "Önce mağaza seç";
    if (!sayan.trim() || sayan.trim().length < 2) return "Sayan kişinin adını yaz";
    if (!gun || readyDraft !== draftKey || !durum || ozetHata) return "Güncel kasa bilgileri bekleniyor";
    if (durum.sayildi) return "Bu günün kasası kapalı";
    if (giderBusy || giderAcik) return "Önce gideri kaydet veya iptal et";
    if (!Number.isFinite(sayilan) || sayilan < 0) return "Sayılan tutarı kontrol et";
    if (kapanis && (!Number.isFinite(+cekilen) || +cekilen < 0 || +cekilen > sayilan)) return "Alınan tutar sayılan nakdi aşamaz";
    if (kapanis && (!Number.isFinite(+pos) || +pos < 0)) return "POS tutarını kontrol et";
    if (!bosOnay && !sayimGirildi) return kip === "toplam" ? "Çekmecedeki toplam nakdi yaz (boşsa 0)" : "Kupür adetlerini gir";
    if (acikVar && not.trim().length < 3) return `Önce ${ozet.acik_bugun_adet} açık hesabı kapat — ya da açıklama yaz`;
    if (!bosOnay && notGerekli && not.trim().length < 3) return fmtTL(Math.abs(fark)) + " fark var — kısa bir açıklama yaz";
    return null;
  };
  const engel = engelBul(false);
  const engelBos = engelBul(true);
  const [hata, setHata] = useState(null);       // sunucu hatasi (sayim)
  const [giderHata, setGiderHata] = useState(null);

  const kaydet = async (bosOnay = false) => {
    if (busy) return;
    if (engelBul(bosOnay)) return;               // dugme zaten kapali; emniyet
    setHata(null);
    setBusy(true);
    countId.current ||= crypto.randomUUID();
    const { data, error } = await supabase.from("cash_counts").insert({
      id:countId.current,
      business_day:gun,
      store_id: storeId,
      tur,
      denoms: bosOnay ? {} : kip === "toplam" ? toplamDenoms(toplamElle) : denomsTemizle(adetler),
      // Devirde para cekmecede kalir; "cekmeceden alinan" yalniz kapanista.
      withdrawn: kapanis ? Number(cekilen) || 0 : 0,
      // POS gunsonu yalniz kapanista anlamli (Z raporu gun sonu isi).
      pos_gunsonu: kapanis && pos !== "" && isFinite(Number(pos)) ? Number(pos) : null,
      counted_by_person: sayan.trim(),
      note: [not.trim(), !kapanis && recipient ? "Teslim alan " + recipient : ""].filter(Boolean).join(" · ") || null,
    }).select("counted_total,expected_cash,difference,business_day,tur,pos_gunsonu,kart_satis,yeniden_baslangic").single();
    setBusy(false); setReview(null);
    if (error) { setHata(error.code === "23505" ? "Bu sayım kaydedilmiş olabilir. Yenile ve kaydı kontrol et." : "Kaydedilemedi. " + personelHata(error)); return; }
    try { localStorage.removeItem(draftKey); } catch { /* Tarayıcı depolaması kapalı. */ }
    setBitti(data);
  };

  const giderKaydet = async () => {
    if (giderBusy) return;
    const tutar = Number(String(gider.tutar).replace(",", "."));
    if (!tutar || tutar <= 0) { setGiderHata("Gider tutarını yaz."); return; }
    if (gider.aciklama.trim().length < 2) { setGiderHata("Ne aldığını yaz (örn. Süt 12 lt)."); return; }
    setGiderBusy(true); setGiderHata(null);
    entryId.current ||= crypto.randomUUID();
    const { error } = await supabase.from("expenses").insert({
      id:entryId.current,
      store_id: storeId, staff_id: staffUser.id, category: gider.kategori,
      description: gider.aciklama.trim(), amount: tutar, payment_method: "kasa",
      // Gider sayilan kasa gunune yazilir (gece 01:00'de girilse de).
      ...(gun ? { expense_date: gun } : {}),
    });
    setGiderBusy(false);
    if (error) { setGiderHata("Gider kaydedilemedi: " + personelHata(error)); return; }
    setGiderAcik(false);
    setGider(g => ({ tutar: "", aciklama: "", kategori: g.kategori }));
    entryId.current=null;
    setGiderBilgi(fmtTL(tutar) + " kasa gideri kaydedildi.");
    setRefetch(n => n+1);
  };

  const kart = { background: C.card, border: `1px solid ${C.line}`, borderRadius: 12, padding: 14 };
  const etiket = { fontSize: 12, color: C.muted, letterSpacing: "0.2px", fontWeight: 600 };
  const inputS = {
    minWidth: 0, width: "100%", minHeight: 44, padding: "10px 12px", background: "#0C0C0C",
    border: `1px solid ${C.line}`, borderRadius: 10, color: C.ink, fontSize: 16,
    outline: "none", fontFamily: cv, boxSizing: "border-box",
  };

  // "+ Gider": kasadan odenen alisveris sayim ekranindan girilir. Girilmeyen
  // gider gece "eksik" olarak cikiyordu.
  const giderAlani = (
    <div style={{ marginTop: 12 }}>
      {giderBilgi && !giderAcik && (
        <div style={{ fontSize: 12.5, color: C.up, marginBottom: 8, lineHeight: 1.5 }}>{giderBilgi}</div>
      )}
      {!giderAcik ? (
        <button onClick={() => { setGiderAcik(true); setGiderBilgi(null); }} style={{
          width: "100%", minHeight: 44, background: "transparent", color: C.ink,
          border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 13, fontWeight: 700,
          cursor: "pointer", fontFamily: cv, display: "flex", alignItems: "center",
          justifyContent: "center", gap: 7,
        }}><Ikon ad="ekle" boy={14} />Gider ekle — kasadan ödenen</button>
      ) : (
        <div style={{ border: `1px solid ${C.line}`, borderRadius: 10, padding: 12 }}>
          <div style={{ ...etiket, marginBottom: 8 }}>Kasadan ödenen gider</div>
          <SayiGirisi kip="para" min={0} value={gider.tutar}
                 onChange={v => setGider(g => ({ ...g, tutar: v }))} placeholder="Tutar"
                 style={{ ...inputS, marginBottom: 8 }} />
          <input value={gider.aciklama} onChange={e => setGider(g => ({ ...g, aciklama: e.target.value }))}
                 placeholder="Ne aldın? Örn. Süt 12 lt" style={{ ...inputS, marginBottom: 8 }} />
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
            {GIDER_KATEGORILERI.map(c => (
              <button key={c.key} onClick={() => setGider(g => ({ ...g, kategori: c.key }))} style={{
                minHeight: 36, padding: "7px 11px", borderRadius: 9, cursor: "pointer", fontFamily: cv,
                fontSize: 12.5, fontWeight: 700,
                background: gider.kategori === c.key ? C.accent : "transparent",
                color: gider.kategori === c.key ? "#000" : C.muted,
                border: `1px solid ${gider.kategori === c.key ? C.accent : C.line}`,
              }}>{c.label}</button>
            ))}
          </div>
          {giderHata && <div role="alert" style={{ color: C.down, fontSize: 13, lineHeight: 1.5, marginBottom: 10 }}>{giderHata}</div>}
          <div style={{ display: "flex", gap: 8 }}>
            <button onClick={() => { setGiderAcik(false); setGiderHata(null); }} style={{
              flex: 1, minHeight: 44, background: "transparent", color: C.muted,
              border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 13, fontWeight: 700,
              cursor: "pointer", fontFamily: cv,
            }}>Vazgeç</button>
            <button onClick={giderKaydet} disabled={giderBusy} style={{
              flex: 2, minHeight: 44, background: C.accent, color: "#000", border: "none",
              borderRadius: 10, fontSize: 13, fontWeight: 800, cursor: "pointer", fontFamily: cv,
              opacity: giderBusy ? 0.6 : 1,
            }}>{giderBusy ? "Kaydediliyor…" : "Gideri kaydet"}</button>
          </div>
        </div>
      )}
    </div>
  );

  if (bitti) {
    return (
      <div style={{ fontFamily: cv, color: C.ink, maxWidth: 520, margin: "0 auto", padding: "40px 16px", textAlign: "center" }}>
        <Ikon ad="onayli" boy={64} kalin={1.3} style={{ display: "block", margin: "0 auto 16px" }} />
        <div style={{ fontSize: 22, fontWeight: 800, marginBottom: 6 }}>
          {bitti.tur === "devir" ? "Devir sayımı kaydedildi"
            : bitti.yeniden_baslangic ? "Kasa kapandı · yeni başlangıç" : "Kasa kapandı"}
        </div>
        {bitti.tur !== "devir" && (
          <div style={{ fontSize: 13, color: C.muted, marginBottom: 8 }}>
            Günün vardiyaları da kapatıldı. İyi geceler.
          </div>
        )}
        {bitti.yeniden_baslangic ? (
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.7 }}>
            Sayılan {fmtTL(bitti.counted_total)}
            <br />
            Önceki geceler sayılmadığı için fark hesaplanmadı.
            {bitti.tur !== "devir" && <><br />Yarından itibaren fark bu sayıma göre hesaplanır.</>}
          </div>
        ) : (
          <div style={{ fontSize: 14, color: C.muted, lineHeight: 1.7 }}>
            Sayılan {fmtTL(bitti.counted_total)} · beklenen {fmtTL(bitti.expected_cash)}
            <br />
            Fark <span style={{ color: farkRengi(bitti.difference), fontWeight: 800 }}>
              {Number(bitti.difference) > 0 ? "+" : ""}{fmtTL(bitti.difference)}
            </span>
          </div>
        )}
        <div style={{ fontSize: 12, color: C.faint, marginTop: 14, lineHeight: 1.6 }}>
          Kayıt mühürlendi — silinemez. Yanlış saydıysan aynı gece üstüne
          gerekçeli düzeltme girebilirsin.
        </div>
        <button onClick={() => navigate(serviceFlow ? "/today" : sonListe())} style={{
          marginTop: 22, minHeight: 44, padding: "12px 24px", background: C.accent, color: "#000",
          border: "none", borderRadius: 12, fontSize: 14, fontWeight: 800, cursor: "pointer", fontFamily: cv,
        }}>Tamam</button>
      </div>
    );
  }

  const title = kapanis ? "Kasa kapanışı" : "Kasa devri";
  const storeName = store => store?.slug === "paris" ? "Paris" : /d[oö]ner/i.test(store?.name || "") ? "Mutfak" : store?.name;
  const line = (name, val) => <div style={{display:"flex",justifyContent:"space-between",gap:10,padding:"8px 0",fontSize:14}}>
    <span style={{color:"#b9bcba"}}>{name}</span><b style={{textAlign:"right",overflowWrap:"anywhere"}}>{val}</b>
  </div>;
  const taskReminder = count > 0 && <div style={{fontSize:14,color:"#f4bd7f",padding:"8px 0 12px"}}>{count} görev hâlâ açık.</div>;
  const primary = {width:"100%",minHeight:50,borderRadius:12,background:"#d2fa65",color:"#131711",border:0,fontWeight:750,fontSize:16,cursor:"pointer"};
  return (
    <div style={{ fontFamily: cv, color: C.ink, maxWidth: 520, margin: "0 auto", paddingBottom: 40 }}>
      <div style={{display:"flex",gap:10,alignItems:"center",justifyContent:"space-between"}}>
        <h1 style={{fontSize:25,margin:"0 0 5px"}}>{title}</h1>
        {serviceFlow && <button style={{minHeight:44,color:"#d2fa65",background:"none",border:0,cursor:"pointer"}} onClick={()=>navigate("/today")}>Bugün</button>}
      </div>
      <div style={{ fontSize: 12, color: C.faint, marginBottom: 12 }}>
        {gun ? new Date(gun + "T12:00").toLocaleDateString("tr-TR", { weekday: "long", day: "numeric", month: "long" }) : "…"}
        {storeIds.length===1 && stores.length===1 && " · " + storeName(stores[0])}
      </div>
      {taskReminder}
      {storeError && <div role="alert" style={{...kart,color:C.down}}>{storeError}</div>}
      {!serviceFlow && (
      <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {[["devir", "Vardiya devri"], ["kapanis", "Kapanış sayımı"]].map(([k, l]) => (
          <button key={k} disabled={busy || giderBusy} onClick={() => { setTur(k); setHata(null); }} style={{
            flex: 1, minHeight: 44, padding: "10px 8px", borderRadius: 10, cursor: "pointer",
            fontFamily: cv, fontSize: 13, fontWeight: 800,
            background: tur === k ? C.accent : "transparent",
            color: tur === k ? "#000" : C.muted,
            border: `1px solid ${tur === k ? C.accent : C.line}`,
          }}>{l}</button>
        ))}
      </div>
      )}

      {/* Bugün bağlantısı Paris ile açılır. Diğer sayım yollarında çekmece seçimi korunur. */}
      {stores.length > 1 && (
        <div style={{ ...kart, marginBottom: 10 }}>
          <div style={{ ...etiket, marginBottom: 8 }}>Hangi çekmece sayılıyor?</div>
          <div style={{ display: "flex", gap: 8 }}>
            {stores.map(s => (
              <button key={s.id} disabled={busy || giderBusy} onClick={() => {
                if (s.id === storeId) return;
                setOzet(null); setDurum(undefined); setVardiya([]); setStoreId(s.id);
                setFullCount(false); setHata(null); setGiderAcik(false); setGiderHata(null);
                setGider({tutar:"",aciklama:"",kategori:"gida"}); entryId.current=null; setGiderBilgi(null);
              }} style={{
                flex: 1, minHeight: 44, padding: "12px 10px", borderRadius: 10, cursor: "pointer",
                fontFamily: cv, fontSize: 14, fontWeight: 800,
                background: storeId === s.id ? C.accent : "transparent",
                color: storeId === s.id ? "#000" : C.muted,
                border: `1px solid ${storeId === s.id ? C.accent : C.line}`,
              }}>{storeName(s)}</button>
            ))}
          </div>
        </div>
      )}

      {!storeId && stores.length > 1 && (
        <div style={{ ...kart, color: C.muted, fontSize: 13 }}>Devam etmek için çekmeceyi seç.</div>
      )}

      {storeId && ozetHata && (
        <div style={{ ...kart, borderColor: C.down, color: C.down, fontSize: 13, lineHeight: 1.6 }}>
          <Ikon ad="uyari" boy={15} style={{ marginRight: 6 }} />
          {ozetHata}
          <button style={{...inputS,marginTop:7}} onClick={()=>setRefetch(n=>n+1)}>Tekrar dene</button>
        </div>
      )}

      {storeId && !ozetHata && (!ozet || durum === undefined) && (
        <div style={{ ...kart, color: C.muted, fontSize: 13 }}>Gün özeti alınıyor…</div>
      )}

      {durum?.sayildi && <div style={kart}>Kasa kapalı. Bu gün için kapanış sayımı zaten kaydedildi.</div>}
      {storeId && ozet && durum && !durum.sayildi && !ozetHata && (<>
        {/* Nakitsiz gece: 9 alanlik form yerine tek dugme. */}
        {nakitsizGun ? (
          <div style={{ ...kart, marginBottom: 10 }}>
            <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 6 }}>Bugün çekmeceden hiç nakit geçmedi</div>
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.6, marginBottom: 12 }}>
              Ne nakit tahsilat ne kasadan gider var, devreden açılış da yok.
              Kupür saymana gerek yok.
            </div>
            <input value={sayan} onChange={e => setSayan(e.target.value)}
                   placeholder="Sayan kişi" style={{ ...inputS, marginBottom: 10 }} />
            {hata && <div role="alert" style={{ color: C.down, fontSize: 13, lineHeight: 1.5, marginBottom: 10 }}>{hata}</div>}
            <button onClick={() => setReview(true)} disabled={busy || !!engelBos} style={{
              width: "100%", minHeight: 48, border: "none",
              borderRadius: 12, fontSize: 15, fontWeight: 800, fontFamily: cv,
              cursor: engelBos ? "default" : "pointer", opacity: busy ? 0.6 : 1,
              background: engelBos ? "#242424" : C.accent, color: engelBos ? C.faint : "#000",
            }}>{busy ? "Kaydediliyor…" : engelBos || "Boş kasayı kontrol et"}</button>
            <button style={{...inputS,marginTop:10}} onClick={()=>setFullCount(true)}>Nakit veya POS tutarı gir</button>
          </div>
        ) : (<>
          {/* Yeni baslangic: onceki gece(ler) sayilmadi, acilis bilinmiyor.
              Beklenen ve fark gosterilmez; bosluk yalniz sahibe gorunur. */}
          {yeniden ? (
          <div style={{ ...kart, marginBottom: 10, borderColor: "#3A3A3A" }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Yeni başlangıç sayımı</div>
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.65 }}>
              Önceki kapanış eksik. Bugünkü sayım yarının açılışını belirler. Fark hesaplanmaz.
            </div>
            {durum?.son_kapanis && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px solid ${C.line}`,
                            fontSize: 12.5, color: C.muted, lineHeight: 1.65 }}>
                <b style={{ color: C.ink }}>Kasa geçmişi ·</b>{" "}
                son kapanış sayımı {new Date(durum.son_kapanis + "T12:00").toLocaleDateString("tr-TR", { day: "numeric", month: "long" })}.
                {" "}Arada {durum.bosluk_gece} gece sayılmadı. Bu gecelerde {fmtTL(durum.bosluk_nakit)} nakit tahsilat var.
              </div>
            )}
            {giderAlani}
          </div>
          ) : (
          <div style={{ ...kart, marginBottom: 10 }}>
            <details>
              <summary style={{fontWeight:700,fontSize:15,cursor:"pointer",padding:"4px 0"}}>Beklenen nakit · {fmtTL(beklenen)}</summary>
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.9 }}>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Dünden devreden</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtTL(ozet.acilis)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between" }}>
                <span>Nakit tahsilat</span><span style={{ fontVariantNumeric: "tabular-nums" }}>+{fmtTL(ozet.nakit)}</span>
              </div>
              <div style={{ display: "flex", justifyContent: "space-between",
                            color: Number(ozet.gider_adet) === 0 ? C.faint : C.muted }}>
                <span>Kasadan gider{Number(ozet.gider_adet) > 0 ? ` (${ozet.gider_adet})` : ""}</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>−{fmtTL(ozet.nakit_gider)}</span>
              </div>
            </div>
            </details>
            {giderAlani}
          </div>
          )}

          {/* Sayim: varsayilan "Toplami yaz" (tek kutu). Kupur izgarasi ikinci
              kip. Buyuk dokunma hedefleri: gece, tek elle. */}
          <div style={{ ...kart, marginBottom: 10 }}>
            <div style={{ display: "flex", gap: 6, marginBottom: 12 }}>
              {[["toplam", "Toplamı yaz"], ["kupur", "Kupür say"]].map(([k, l]) => (
                <button key={k} onClick={() => setKip(k)} style={{
                  flex: 1, minHeight: 40, padding: "8px 6px", borderRadius: 9, cursor: "pointer",
                  fontFamily: cv, fontSize: 13, fontWeight: 800,
                  background: kip === k ? C.accent : "transparent",
                  color: kip === k ? "#000" : C.muted,
                  border: `1px solid ${kip === k ? C.accent : C.line}`,
                }}>{l}</button>
              ))}
            </div>
            {kip === "toplam" ? (<>
              <div style={{ ...etiket, marginBottom: 8 }}>Çekmecedeki toplam nakit</div>
              <SayiGirisi kip="para" min={0} value={toplamElle} className="nip-buyuk-rakam"
                     onChange={v => setToplamElle(v)} placeholder="Örn. 6450"
                     style={{ ...inputS, minHeight: 56, fontSize: 24, fontWeight: 800, textAlign: "center" }} />
              <div style={{ fontSize: 12, color: C.faint, marginTop: 7, lineHeight: 1.5 }}>
                Banknotların ve bozuk paraların hepsini say. Toplamı yaz.
              </div>
            </>) : (<>
            <div style={{ ...etiket, marginBottom: 10 }}>Çekmecedeki kupürler</div>
            {[...KUPURLER, ...(bozukAcik ? BOZUKLAR : [])].map(k => (
              <div key={k} style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 8 }}>
                <div style={{ width: 62, fontSize: 15, fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>
                  ₺{k % 1 === 0 ? k : k.toFixed(2)}
                </div>
                <SayiGirisi
                  kip="tam" min={0}
                  value={adetler[k] ?? ""}
                  onChange={v => {
                    setAdetler(a => ({ ...a, [k]: v === "" ? "" : Math.max(0, Math.trunc(Number(v) || 0)) }));
                  }}
                  placeholder="0"
                  style={{ ...inputS, flex: 1, textAlign: "center", fontWeight: 700 }} />
                <div style={{ width: 92, textAlign: "right", fontSize: 14, color: C.muted,
                              fontVariantNumeric: "tabular-nums" }}>
                  {Number(adetler[k]) > 0 ? fmtTL(k * Number(adetler[k])) : "—"}
                </div>
              </div>
            ))}
            {!bozukAcik && (
              <button onClick={() => setBozukAcik(true)} style={{
                width: "100%", minHeight: 44, marginTop: 4, background: "transparent", color: C.muted,
                border: `1px solid ${C.line}`, borderRadius: 10, fontSize: 13, fontWeight: 700,
                cursor: "pointer", fontFamily: cv, display: "flex", alignItems: "center",
                justifyContent: "center", gap: 7,
              }}><Ikon ad="ekle" boy={14} />Bozuk para</button>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline",
                          marginTop: 12, paddingTop: 12, borderTop: `1px solid ${C.line}` }}>
              <span style={{ fontSize: 14, fontWeight: 700 }}>Sayılan</span>
              <span style={{ fontSize: 24, fontWeight: 900, fontVariantNumeric: "tabular-nums" }}>{fmtTL(sayilan)}</span>
            </div>
            </>)}
          </div>

          {/* FARK — ekranin karar noktasi. Yeni baslangicta ve sayi
              girilmeden fark yok. */}
          {fark !== null && (
          <div style={{ ...kart, marginBottom: 10, borderColor: notGerekli ? "#3A2E2A" : C.line }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}>
              <span style={etiket}>Fark</span>
              <span style={{ fontSize: 30, fontWeight: 900, fontFamily: hv,
                             color: farkRengi(fark), fontVariantNumeric: "tabular-nums" }}>
                {fark > 0 ? "+" : ""}{fmtTL(fark)}
              </span>
            </div>
            {notGerekli && (
              <div style={{ fontSize: 13, color: C.muted, marginTop: 10, lineHeight: 1.7 }}>
                {fark > 0
                  ? "Fazla var. Borç ödemesi alındıysa Sipariş > Borçlular'dan tahsil et. Yarına para bırakıyorsan aşağıdaki \"çekmeceden alınan\" alanını kullan."
                  : "Eksik var. Bir hesap yanlış yöntemle mi kapandı, kasadan gider girmeyi mi unuttun?"}
              </div>
            )}
          </div>
          )}

          {/* Fiste yazandan az tahsil edilmis siparisler farka karismaz ama
              gorunmezse gercek bir acik "kasa farki" sanilir. */}
          {Number(ozet.eksik_adet) > 0 && (
            <div style={{ ...kart, marginBottom: 10, fontSize: 13, color: C.muted, lineHeight: 1.6 }}>
              <Ikon ad="uyari" boy={13} style={{ marginRight: 6 }} />
              {ozet.eksik_adet} siparişte fişte yazandan {fmtTL(ozet.eksik_tutar)} az tahsil edilmiş.
              Farka karışmaz, ayrı bir konu.
            </div>
          )}

          {(acikVar || Number(ozet.acik_eski_adet) > 0) && (
            <div onClick={() => navigate("/tables")} style={{ ...kart, marginBottom: 10, cursor: "pointer",
                          borderColor: acikVar ? C.down : C.line,
                          fontSize: 13, color: acikVar ? C.ink : C.muted, lineHeight: 1.6,
                          display: "flex", alignItems: "center", gap: 8 }}>
              <Ikon ad={acikVar ? "uyari" : "bekleme"} boy={14} style={acikVar ? { color: C.down } : undefined} />
              <span style={{ flex: 1 }}>
                {acikVar && (<>
                  <b>Bu gece {ozet.acik_bugun_adet} hesap hâlâ açık · {fmtTL(ozet.acik_bugun_tutar)}</b>
                  <br />
                  <span style={{ color: C.muted }}>
                    Hesapları kapat veya neden açık kaldıklarını yaz.
                  </span>
                </>)}
                {acikVar && Number(ozet.acik_eski_adet) > 0 && <br />}
                {Number(ozet.acik_eski_adet) > 0 &&
                  <span style={{ color: C.faint }}>Eskiden kalan {ozet.acik_eski_adet} hesap · {fmtTL(ozet.acik_eski_tutar)} — farka karışmaz</span>}
              </span>
              <Ikon ad="oksag" boy={14} />
            </div>
          )}

          {/* Cekmecede olmayanlar: farka karismadigi acikca yaziyor. */}
          <details style={{ ...kart, marginBottom: 10 }}>
            <summary style={{ ...etiket, cursor:"pointer",fontSize:14 }}>Diğer tahsilatlar · Kart {fmtTL(ozet.kart)}</summary>
            <div style={{ fontSize: 13, color: C.muted, lineHeight: 1.9 }}>
              {[["Kart", ozet.kart], ["Online", ozet.online], ["Havale", ozet.havale],
                ["Borç", ozet.borc], ["Puan", ozet.puan]]
                .filter(([, v]) => Number(v) > 0)
                .map(([l, v]) => (
                  <div key={l} style={{ display: "flex", justifyContent: "space-between" }}>
                    <span>{l}</span><span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtTL(v)}</span>
                  </div>
                ))}
              {[ozet.kart, ozet.online, ozet.havale, ozet.borc, ozet.puan].every(v => !Number(v)) &&
                <div style={{ color: C.faint }}>Bugün kart/online/borç/puan yok.</div>}
            </div>
          </details>
          {/* POS gunsonu: kartin bagimsiz dogrulamasi. Istege bagli —
              girilmezse kapanis engellenmez, yorgun geceyi kilitlemek
              kurali oldurur. Girilirse fark aninda gorunur. */}
          {kapanis && (
            <div style={{ ...kart, marginBottom: 10 }}>
              <div style={{ ...etiket, marginBottom: 8 }}>POS cihazı gün sonu (Z raporu)</div>
              <SayiGirisi kip="para" min={0} value={pos}
                     onChange={v => setPos(v)} placeholder="Cihazın yazdığı kart toplamı"
                     style={inputS} />
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13,
                            color: C.muted, marginTop: 9, lineHeight: 1.8 }}>
                <span>Sistemdeki kart tahsilatı</span>
                <span style={{ fontVariantNumeric: "tabular-nums" }}>{fmtTL(ozet.kart)}</span>
              </div>
              {pos !== "" && isFinite(Number(pos)) && (() => {
                const f = Number(pos) - Number(ozet.kart || 0);
                const tuttu = Math.abs(f) < 0.005;
                return (
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14,
                                fontWeight: 800, marginTop: 4, color: tuttu ? C.up : C.down }}>
                    <span>{tuttu ? "Tuttu" : "Fark"}</span>
                    <span style={{ fontVariantNumeric: "tabular-nums" }}>
                      {tuttu ? "✓" : (f > 0 ? "+" : "") + fmtTL(f)}
                    </span>
                  </div>
                );
              })()}
              <div style={{ fontSize: 12, color: C.faint, marginTop: 8, lineHeight: 1.5 }}>
                POS tutarını yazarsan farkı görebilirsin.
              </div>
            </div>
          )}

          {/* Cekmeceden para alma yalniz kapanista: devirde para cekmecede
              kalir, gelen vardiya sayilmis cekmeceyi teslim alir. */}
          {kapanis && (
            <div style={{ ...kart, marginBottom: 10 }}>
              <div style={{ ...etiket, marginBottom: 8 }}>Çekmeceden alınan (bankaya/kasaya)</div>
              <SayiGirisi kip="para" min={0} value={cekilen}
                     onChange={v => setCekilen(v)} placeholder="0"
                     style={inputS} />
              <div style={{fontSize:13,color:"#b8bcb9",marginTop:6}}>
                {sayimGirildi && Number(cekilen)<=sayilan ? "Yarına kalan " + fmtTL(sayilan - Number(cekilen)) : "Çekmecede kalan nakit yarına devredilir."}
              </div>
            </div>
          )}
          {!kapanis && receivers.length > 0 && <label style={{...kart,display:"block",fontSize:14,marginBottom:10}}>
            Teslim alan · İsteğe bağlı
            <select style={{...inputS,marginTop:8}} value={receiver} onChange={e=>setReceiver(e.target.value)}>
              <option value="">Seçilmedi</option>
              {receivers.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </label>}
          <div style={{ ...kart, marginBottom: 10 }}>
            <details>
              <summary style={{...etiket,fontSize:14,cursor:"pointer",paddingBottom:7}}>Sayan · {sayan || "Adını yaz"}</summary>
            {/* Gunun vardiyasi tek dokunusla secilir; aktif vardiyadakiler belirgin.
                Yazmak serbest kalir: vardiya kaydi acilmamis biri de sayabilmeli. */}
            {vardiya.length > 0 && (
              <div style={{ display: "flex", gap: 7, flexWrap: "wrap", marginBottom: 10 }}>
                {vardiya.map(v => (
                  <button key={v.ad} onClick={() => setSayan(v.ad)} style={{
                    minHeight: 38, padding: "8px 13px", borderRadius: 9, cursor: "pointer",
                    fontFamily: cv, fontSize: 13, fontWeight: 700,
                    background: sayan === v.ad ? C.accent : "transparent",
                    color: sayan === v.ad ? "#000" : v.aktif ? C.ink : C.faint,
                    border: `1px solid ${sayan === v.ad ? C.accent : C.line}`,
                  }}>{v.ad}{v.aktif ? "" : " (çıktı)"}</button>
                ))}
              </div>
            )}
            <input value={sayan} onChange={e => setSayan(e.target.value)}
                   placeholder="Adı soyadı" style={inputS} />
            </details>
            <div style={{ ...etiket, margin: "14px 0 8px" }}>
              Açıklama{notGerekli || acikVar ? " (zorunlu)" : " (opsiyonel)"}
            </div>
            <textarea value={not} onChange={e => setNot(e.target.value)} rows={2}
                      placeholder={acikVar ? "Hesaplar neden açık kaldı?" : notGerekli ? "Fark neden çıktı?" : "Not bırakmak istersen"}
                      style={{ ...inputS, resize: "vertical", minHeight: 60 }} />
          </div>

          {hata && <div role="alert" style={{ color: C.down, fontSize: 13, lineHeight: 1.5, marginBottom: 10 }}>{hata}</div>}
          <button style={{...primary,...(engel ? {background:"#272827",color:"#d2d6d2",fontSize:14,padding:"10px"} : {})}} disabled={busy || !!engel} onClick={()=>setReview(false)}>
            {engel || "Kontrol et"}
          </button>
        </>)}
      </>)}
      {review!==null && ozet && <FormPencere title={title} onClose={()=>{if(!busy)setReview(null);}}>
        {taskReminder}
        {line("Mağaza",storeName(stores.find(s=>s.id===storeId)) || "Kasa")}
        {line("Sayan",sayan)}
        {!kapanis && recipient && line("Teslim alan",recipient)}
        {line("Sayılan nakit",fmtTL(review ? 0 : sayilan))}
        {!yeniden && line("Beklenen nakit",fmtTL(beklenen))}
        {!yeniden && line("Fark",fmtTL(review ? -beklenen : fark))}
        {kapanis && <>
          {line("Kart tahsilatı",fmtTL(ozet.kart))}
          {pos!=="" && line("POS gün sonu",fmtTL(pos))}
          {line("Kasadan alınan",fmtTL(cekilen))}
          {line("Yarına kalan",fmtTL(review ? 0 : sayilan - Number(cekilen)))}
        </>}
        {acikVar && line("Açık hesap",ozet.acik_bugun_adet)}
        {not.trim() && line("Açıklama",not)}
        <p style={{fontSize:13,color:"#c2c5c3",lineHeight:1.5}}>{kapanis ? "Onayladığında kasa ve günün vardiyaları kapanır." : "Kasadaki para yeni vardiyaya devredilir. Kasa açık kalır."} Kayıt silinemez.</p>
        <div style={{...altlikStil,display:"flex",gap:8}}>
          <button style={{...primary,width:"34%",background:"#282c29",color:C.ink}} disabled={busy} onClick={()=>setReview(null)}>Düzelt</button>
          <button style={{...primary,flex:1}} disabled={busy || !!engelBul(review)} onClick={()=>kaydet(review)}>
            {busy ? "Kaydediliyor…" : kapanis ? "Kasayı kapat" : "Devri kaydet"}
          </button>
        </div>
      </FormPencere>}
    </div>
  );
}
