import { Outlet, NavLink, useNavigate, useLocation } from "react-router-dom";
import UyariYuvasi from "../../components/UyariYuvasi.jsx";
import OnayYuvasi from "../../components/OnayYuvasi.jsx";
import { APP_HOST } from "../../lib/appUrl.js";
import { useState, useEffect, useRef } from "react";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { gorunurGruplar, altBar } from "../../lib/panelNav.js";
import { MARKA } from "../../lib/profil.js";
import { useQrSiparisZili } from "../../lib/qrZil.js";
import Ikon from "../../components/Ikon.jsx";
import QrSerit from "../../components/QrSerit.jsx";
import { gorunenUnvan } from "../../lib/unvan.js";

const roleColor = {admin:"#FFFFFF", manager:"#FFFFFF", owner:"#FFFFFF", waiter:"#FFFFFF", kitchen:"#FFFFFF", cashier:"#8A8580", viewer:"#8A8580", parttime:"#8A8580"};
const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

import { ServiceTaskProvider, useServiceTasks } from "../../components/ServiceTasks.jsx";

// Mobilde rol bazlı alt bar. Diğer araçlar Ayarlar
// sekmesindeki HubPage'de), masaustunde gruplu akordeon kenar menusu.
// Menu tanimi tek yerde: src/lib/panelNav.js.
export default function StaffLayout() {
  const { staffUser, isAdmin, isViewer } = useAuth();
  return <ServiceTaskProvider key={staffUser?.id} canManage={isAdmin && !isViewer}><ServiceShell /></ServiceTaskProvider>;
}

function ServiceShell() {
  const { count } = useServiceTasks();
  const taskBadge = count > 0 ? <span aria-label={count + " bekleyen görev"} style={{display:"inline-grid", placeItems:"center", background:"#d2fa65", color:"#161910", fontSize:11, fontWeight:800, borderRadius:12, minWidth:17, height:17, padding:"0 4px"}}>{count > 99 ? "99+" : count}</span> : null;
  const {staffUser, isManager, isAdmin, isViewer, isParttime, isKitchen, yetkiler = [], signOut} = useAuth();
  const navigate = useNavigate();
  const { pathname } = useLocation();

  // Yeni QR siparisi zili (lib/qrZil.js). Mutfak ve izleyici duymaz; mutfak
  // ekraninda (/kitchen) calismaz, orada mutfagin kendi alarmi var.
  const qrCalisir = !!staffUser && !isViewer && !isKitchen
    && (staffUser.store_ids || []).length > 0 && !pathname.startsWith("/kitchen");
  const qr = useQrSiparisZili({ staffUser, aktif: qrCalisir });
  // Birden fazla yeni QR hesabi varsa ("+N hesap daha") tek hesaba degil
  // listeye gidilir; eskiden yalniz sonuncusu aciliyor, digerleri kaciyordu.
  const qrHesabaGit = () => {
    const s = qr.serit;
    qr.seritKapat();
    if (s?.diger > 0) navigate("/orders");
    else if (s?.orderId) navigate(`/orders/${s.orderId}`);
  };
  const qrSesDugmesi = qrCalisir && (
    <button onClick={qr.sesDegistir}
      aria-label={qr.sesAcik ? "Yeni QR siparişi sesi açık. Kapatmak için dokun." : "Yeni QR siparişi sesi kapalı. Açmak için dokun."}
      title={qr.sesAcik ? "QR sesi açık" : "QR sesi kapalı"}
      style={{display:"flex",alignItems:"center",gap:4,minHeight:44,padding:"0 9px",borderRadius:8,flexShrink:0,
              background:"none",border:"1px solid #2A2A2A",color:qr.sesAcik?"#F0EDE8":"#8A8580",cursor:"pointer",
              fontFamily:cv,fontSize:12,fontWeight:700}}>
      <Ikon ad={qr.sesAcik ? "ses" : "sessiz"} boy={17}/>QR
    </button>
  );
  // YENILE DUGMESI (sahip, 31.12.2026: "bir de bir yenileme butonu bir yere").
  // Ana ekrana eklenen uygulamada tarayicinin yenile tusu yok; yeni surumu
  // almak ya da takilan ekrani tazelemek icin uygulamayi kapatip acmak
  // gerekiyordu. Sayfayi bastan yukler; oturum ve acik sayfa yerinde kalir.
  const yenileDugmesi = (
    <button onClick={() => window.location.reload()} aria-label="Sayfayı yenile" title="Yenile"
      style={{display:"flex",alignItems:"center",justifyContent:"center",width:44,height:44,borderRadius:8,flexShrink:0,
              background:"none",border:"1px solid #2A2A2A",color:"#F0EDE8",cursor:"pointer"}}>
      <Ikon ad="yenile" boy={18}/>
    </button>
  );
  const color = roleColor[staffUser?.role] || "#888";
  const displayRole = gorunenUnvan(staffUser);
  const [isMobile, setIsMobile] = useState(typeof window !== "undefined" ? window.innerWidth < 900 : true);
  // Akordeon: son acilan grup hatirlanir; ilk grup varsayilan acik
  const [acikGrup, setAcikGrup] = useState(() => {
    try { return localStorage.getItem("nip_panel_grup") || "GÜNLÜK İŞLER"; } catch (e) { return "GÜNLÜK İŞLER"; }
  });
  const grupAc = (ad) => {
    const yeni = acikGrup === ad ? "" : ad;
    setAcikGrup(yeni);
    try { localStorage.setItem("nip_panel_grup", yeni); } catch (e) { /* yoksay */ }
  };

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 900);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Kenardan kaydirma ile ileri/geri (mobil)
  const swipeRef = useRef(null);
  const onTouchStart = (e) => {
    const t = e.touches[0];
    const edge = t.clientX < 36 ? "L" : (window.innerWidth - t.clientX < 36 ? "R" : null);
    swipeRef.current = edge ? { x: t.clientX, y: t.clientY, edge, at: Date.now() } : null;
  };
  const onTouchEnd = (e) => {
    const s = swipeRef.current; swipeRef.current = null;
    if (!s) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - s.x, dy = Math.abs(t.clientY - s.y);
    if (Date.now() - s.at > 600 || dy > 70) return;
    const direction = s.edge==="L" && dx>60 ? -1 : s.edge==="R" && dx< -60 ? 1 : 0;
    if (!direction) return;
    const edge = new CustomEvent("nip:edge",{cancelable:true,detail:direction<0?"back":"forward"});
    if (window.dispatchEvent(edge)) navigate(direction);
  };

  const sekmeler = altBar({ isManager, isAdmin, isViewer, isParttime, isKitchen });
  const gruplar = gorunurGruplar({ role: staffUser?.role, isManager, isAdmin, isViewer, yetkiler });

  const linkStyle = (isActive) => ({display:"flex",alignItems:"center",gap:10,padding:"9px 12px",borderRadius:9,textDecoration:"none",background:isActive?"rgba(255,255,255,0.18)":"transparent",color:isActive?"#FFFFFF":"#aaa",fontFamily:cv,fontSize:13.5,fontWeight:isActive?700:500});

  const KenarLink = ({item}) => {
    if (item.external) {
      return (<a href={item.to} target="_blank" rel="noreferrer" style={linkStyle(false)}>
        <Ikon ad={item.icon} boy={18}/>{item.label}<Ikon ad="disari" boy={13} style={{opacity:0.6}}/>
      </a>);
    }
    return (<NavLink to={item.to} style={({isActive}) => linkStyle(isActive)}>
      <Ikon ad={item.icon} boy={18}/>{item.label}
    </NavLink>);
  };

  const Sidebar = () => (
    <div style={{width:240,background:"#161616",height:"100vh",display:"flex",flexDirection:"column",borderRight:"1px solid #2A2A2A",overflowY:"auto"}}>
      <div style={{padding:"18px 16px 14px",borderBottom:"1px solid #2A2A2A",display:"flex",alignItems:"center",gap:10}}>
        <div style={{width:38,height:38,borderRadius:10,background:"#FFFFFF",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,color:"#000",fontWeight:900,fontFamily:cv}}>{MARKA.harf}</div>
        <div>
          {/* lang: CSS buyuk harfi DILE gore yapar; sayfa lang="tr" oldugu icin
              "Not in Paris" Turkce kuralla "NOT İN PARİS" oluyordu. */}
          <div lang={MARKA.dil} style={{color:"#F0EDE8",fontSize:16,fontWeight:400,fontFamily:"'Coolvetica Heavy',"+cv,textTransform:"uppercase",letterSpacing:"0.005em"}}>{MARKA.ad}</div>
          <div style={{color:"#888",fontSize:10,fontFamily:cv}}>{APP_HOST}</div>
        </div>
        <span style={{marginLeft:"auto",display:"flex"}}>{yenileDugmesi}</span>
      </div>
      <nav style={{padding:"10px 8px",display:"flex",flexDirection:"column",gap:4,flex:1}}>
        {!isKitchen && !isViewer && (
          <NavLink to="/today" style={({isActive}) => ({...linkStyle(isActive),fontWeight:800})}>
            <Ikon ad="ev" boy={18}/>Bugün {taskBadge}
          </NavLink>
        )}
        {!isKitchen && !isViewer && <KenarLink item={sekmeler.find(i => i.to === "/tables")}/>}
        <KenarLink item={sekmeler.find(i => i.to === "/hub")}/>
        {(isAdmin || isViewer || isKitchen) && gruplar.map(g => {
          const acik = acikGrup === g.ad;
          return (
            <div key={g.ad}>
              <button onClick={() => grupAc(g.ad)}
                style={{width:"100%",display:"flex",alignItems:"center",gap:8,padding:"9px 12px",borderRadius:9,
                        background:"#1B1B1B",border:"none",cursor:"pointer",fontFamily:cv,
                        fontSize:12.5,letterSpacing:"0.2px",fontWeight:600,
                        color: g.sari ? "#8A8580" : "#B8B3AC"}}>
                {g.ad}
                <span style={{marginLeft:"auto",color:"#888888",display:"flex"}}><Ikon ad={acik ? "asagi" : "sag"} boy={13}/></span>
              </button>
              {acik && (
                <div style={{display:"flex",flexDirection:"column",gap:1,padding:"4px 0 4px 6px"}}>
                  {g.items.filter(i=>isKitchen || i.to!=="/tables").map(i => <KenarLink key={i.to} item={i}/>)}
                </div>
              )}
            </div>
          );
        })}
      </nav>
      <div style={{padding:14,borderTop:"1px solid #2A2A2A",display:"flex",alignItems:"center",gap:10}}>
        <div style={{width:34,height:34,borderRadius:"50%",background:color+"33",display:"flex",alignItems:"center",justifyContent:"center",color,fontSize:15,fontWeight:700,fontFamily:cv}}>{staffUser?.name?.[0]||"?"}</div>
        <div style={{flex:1,minWidth:0}}>
          <div style={{color:"#F0EDE8",fontSize:13,fontWeight:700,fontFamily:cv,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{staffUser?.name}</div>
          <div style={{color,fontSize:12,letterSpacing:"0.2px",fontFamily:cv,fontWeight:600}}>{displayRole?.toLocaleUpperCase("tr-TR")}</div>
        </div>
        {qrSesDugmesi}
        <button onClick={async()=>{await signOut();navigate("/login");}} title="Çıkış" aria-label="Çıkış" style={{background:"none",border:"none",color:"#888888",cursor:"pointer",padding:6,display:"flex"}}><Ikon ad="cikis" boy={19}/></button>
      </div>
    </div>
  );

  if (!isMobile) {
    return (<div style={{display:"flex",background:"#0C0C0C",minHeight:"100vh"}}>
      <aside style={{position:"fixed",left:0,top:0,zIndex:50}}><Sidebar/></aside>
      <main style={{marginLeft:240,flex:1,minWidth:0,padding:"28px 32px",overflowY:"auto",maxHeight:"100vh"}}><Outlet/></main>
      <UyariYuvasi/>
      <OnayYuvasi/>
      <QrSerit serit={qr.serit} onAc={qrHesabaGit} onKapat={qr.seritKapat}/>
    </div>);
  }

  // Avatar kisayolu: vardiya sayfasi olan roller Vardiyam'a gider. Part-time
  // ve gozlemcinin alt barinda Menu sekmesi yok; avatar onlari Menu sayfasina
  // (/hub) goturur — "Çıkış yap" orada, telefonda baska cikis yolu yoktu.
  const hesabaGider = isViewer || isParttime;
  const avatarTikla = () => navigate(hesabaGider ? "/hub" : "/myshift");

  // GERI DUGMESI: Menü'den acilan sayfalarda (alt barda sekmesi olmayan ~30
  // sayfa) gorunur bir donus yolu yoktu; yalniz kenardan kaydirma vardi ve
  // kurulu uygulamada tarayicinin geri tusu da yok. Bu sayfalarda logo
  // karesinin yerine geri dugmesi gelir ve alt barda "Menü" secili kalir.
  // Hesap sayfasi (/orders/:id) gibi kendi geri dugmesi olan sayfalar haric.
  const sekmeYollari = sekmeler.map(i => i.to);
  const eslesir = (to) => pathname === to || pathname.startsWith(to + "/");
  const menuSayfasi = !sekmeYollari.some(eslesir) && pathname !== "/hub"
    && gruplar.some(g => g.items.some(i => !i.external && pathname === i.to));
  // Dogrudan baglantiyla acildiysa gecmis bos: Menü'ye gider.
  const geriGit = () => { if (window.history.state?.idx > 0) navigate(-1); else navigate("/hub"); };

  return (<div style={{background:"#0C0C0C",minHeight:"100vh",fontFamily:cv}} onTouchStart={onTouchStart} onTouchEnd={onTouchEnd}>
    {/* Dikey dolgu 6px: 44px'lik dugmelerle ust serit eski yuksekliginde (57px) kalir. */}
    <header style={{display:"flex",alignItems:"center",justifyContent:"space-between",padding:"6px 14px",background:"#161616",borderBottom:"1px solid #2A2A2A",position:"sticky",top:0,zIndex:40}}>
      <div style={{display:"flex",alignItems:"center",gap:8}}>
        {menuSayfasi ? (
          <button onClick={geriGit} aria-label="Geri"
            style={{minWidth:44,height:44,margin:"0 0 0 -8px",padding:"0 10px 0 8px",background:"none",border:"none",color:"#F0EDE8",display:"flex",alignItems:"center",gap:6,cursor:"pointer",fontFamily:cv,fontSize:14,fontWeight:700}}>
            <Ikon ad="oksol" boy={20}/>Geri
          </button>
        ) : (<>
        <div style={{width:30,height:30,borderRadius:8,background:"#FFFFFF",display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,color:"#000",fontWeight:900}}>{MARKA.harf}</div>
        <div lang={MARKA.dil} style={{color:"#F0EDE8",fontSize:15,fontWeight:400,fontFamily:"'Coolvetica Heavy',"+cv,textTransform:"uppercase",letterSpacing:"0.005em"}}>{MARKA.ad}</div>
        </>)}
      </div>
      <div style={{display:"flex",alignItems:"center",gap:8}}>
        {yenileDugmesi}
        {qrSesDugmesi}
        <button onClick={avatarTikla} aria-label={hesabaGider ? "Hesap ve çıkış" : "Vardiyam"} title={hesabaGider ? "Hesap ve çıkış" : "Vardiyam"}
                style={{width:44,height:44,padding:0,background:"none",border:"none",display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",flexShrink:0}}>
          <span style={{width:30,height:30,borderRadius:"50%",background:color+"33",display:"flex",alignItems:"center",justifyContent:"center",color,fontSize:13,fontWeight:700,fontFamily:cv}}>
            {staffUser?.name?.[0]||"?"}
          </span>
        </button>
      </div>
    </header>
    <main style={{padding:"16px 14px",paddingBottom:"calc(84px + env(safe-area-inset-bottom, 0px))",minHeight:"calc(100vh - 57px)"}}><Outlet/></main>
    <UyariYuvasi/>
      <OnayYuvasi/>
    <QrSerit serit={qr.serit} onAc={qrHesabaGit} onKapat={qr.seritKapat} mobil/>
    <nav style={{position:"fixed",bottom:0,left:0,right:0,background:"#161616",borderTop:"1px solid #2A2A2A",display:"flex",justifyContent:"space-around",padding:"0 0 max(10px, env(safe-area-inset-bottom))",zIndex:35,boxShadow:"0 -2px 12px rgba(0,0,0,0.5)"}}>
      {sekmeler.map(item => (
        <NavLink key={item.to} to={item.to} style={({isActive: a}) => { const ownerPath = /^\/(orders|payment|tables)(\/|$)/.test(pathname) ? "/tables" : /^\/(cash-count|tasks|expenses|myshift)$/.test(pathname) ? "/today" : /^\/(reports|sales|cash-history|settlement|profit)(\/|$)/.test(pathname) ? "/reports" : null; const isActive = a || (ownerPath && sekmeYollari.includes(ownerPath) ? item.to === ownerPath : item.to === "/hub" && menuSayfasi); return ({display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:3,flex:1,minWidth:0,minHeight:54,paddingTop:8,textDecoration:"none",color:isActive?"#d2fa65":"#a6aba7",borderTop:"2px solid transparent"}); }}>
          <span style={{position:"relative", display:"flex"}}><Ikon ad={item.icon} boy={23}/>{item.to === "/today" && taskBadge && <span style={{position:"absolute",left:16,top:-5}}>{taskBadge}</span>}</span>
          <span style={{fontSize:12,letterSpacing:"0.2px",fontWeight:600,whiteSpace:"nowrap"}}>{item.kisa || item.label}</span>
        </NavLink>
      ))}
    </nav>
  </div>);
}
