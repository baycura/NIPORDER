import { useMemo, useState } from "react";
import { baslikStil } from "../../theme/panel.js";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext.jsx";
import { gorunurGruplar } from "../../lib/panelNav.js";
import { sikKullanilanlar, kullanimYaz, acikGruplarOku, acikGruplarYaz } from "../../lib/panelKullanim.js";
import Ikon from "../../components/Ikon.jsx";
import { gorunenUnvan } from "../../lib/unvan.js";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";

// TR harf uyumlu arama: "kat" -> Kategori Saatleri, "URUN" -> Ürünler
const tr = (s) => String(s || "").toLocaleLowerCase("tr-TR");

// MENU merkezi: eski 25 kalemlik cekmecenin yerini alan gruplu, aramali sayfa.
// Cikis butonu da burada — cekmece emekli olunca tek kayip o olurdu.
//
// SAHIP: "Alt menuler cok komplike, kafa karistirici; daha kolaya
// indirgeyebiliriz." Sahip hesabinda 38 karo alt alta 3000 piksel suruyordu;
// aranan sayfayi bulmak icin parmakla tarama gerekiyordu. Uc degisiklik:
//   1. "Sik kullandiklarin" en ustte — hangi sayfaya kac kez girildigi bu
//      cihazda sayiliyor (lib/panelKullanim.js), liste kendi oturuyor.
//   2. Gruplar katlanir; acik/kapali secimi hatirlaniyor. Ilk acilista yalniz
//      gunluk isler acik.
//   3. Arama zaten hepsini tariyordu, yerinde duruyor — kapali grup sayfayi
//      saklamiyor.
export default function HubPage() {
  const { staffUser, isManager, isAdmin, isViewer, yetkiler = [], signOut } = useAuth();
  const navigate = useNavigate();
  const [q, setQ] = useState("");

  const gruplar = useMemo(
    () => gorunurGruplar({ role: staffUser?.role, isManager, isAdmin, isViewer, yetkiler }),
    [staffUser?.role, isManager, isAdmin, isViewer, yetkiler.join(",")]
  );

  // Sik kullanilanlar yalniz sayfa acilirken hesaplanir: karoya basinca liste
  // gozunun onunde yer degistirmesin.
  const sik = useMemo(() => (gruplar.length > 1 ? sikKullanilanlar(gruplar, 6) : []), [gruplar]);

  // Ilk acilista: sik kullanilanlar varsa hepsi kapali (ust sira zaten isi
  // goruyor), yoksa yalniz gunluk isler acik — ekran bos kalmasin.
  const [acik, setAcik] = useState(() =>
    acikGruplarOku(Object.fromEntries(gruplar.map((g, i) => [g.ad, sik.length === 0 && i === 0])))
  );
  const grupAc = (ad) => setAcik(v => { const y = { ...v, [ad]: !v[ad] }; acikGruplarYaz(y); return y; });

  const sorgu = tr(q.trim());
  const sonuc = sorgu
    ? gruplar.flatMap(g => g.items.filter(i => tr(i.label).includes(sorgu)))
    : null;

  const Karo = ({ item }) => {
    const ic = (<>
      <Ikon ad={item.icon} boy={20}/>
      <span style={{ fontSize: 13, fontWeight: 700 }}>{item.label}</span>
      {item.external && <span style={{ marginLeft: "auto", color: "#888888", display: "flex" }}><Ikon ad="disari" boy={13}/></span>}
    </>);
    const stil = {
      display: "flex", alignItems: "center", gap: 10, padding: "13px 14px",
      background: "#161616", border: "1px solid #2A2A2A", borderRadius: 12,
      color: "#F0EDE8", textDecoration: "none", fontFamily: cv,
    };
    if (item.external) {
      return (<a href={item.to} target="_blank" rel="noreferrer" style={stil}>{ic}</a>);
    }
    return (<NavLink to={item.to} onClick={() => kullanimYaz(item.to)} style={stil}>{ic}</NavLink>);
  };

  const Izgara = ({ items }) => (
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
      {items.map(i => <Karo key={i.to} item={i} />)}
    </div>
  );

  const baslik = { fontSize: 12, letterSpacing: "0.2px", fontWeight: 600, color: "#8A8580" };

  return (
    <div style={{ fontFamily: cv, color: "#F0EDE8", maxWidth: 560, margin: "0 auto" }}>
      <h1 style={{ ...baslikStil, marginBottom: 12 }}>Ayarlar</h1>

      <div style={{ position: "relative", marginBottom: 16 }}>
        <span style={{ position: "absolute", left: 13, top: "50%", transform: "translateY(-50%)",
                       color: "#8A8580", pointerEvents: "none" }}><Ikon ad="ara" boy={16}/></span>
        <input
          value={q} onChange={e => setQ(e.target.value)} placeholder="Sayfa ara…"
          style={{ width: "100%", boxSizing: "border-box", padding: "12px 14px 12px 38px", background: "#0F0F0F", border: "1px solid #2A2A2A",
                   borderRadius: 12, color: "#F0EDE8", fontSize: 14, outline: "none", fontFamily: cv }}
        />
      </div>

      {sonuc ? (
        sonuc.length === 0
          ? <div style={{ color: "#888888", fontSize: 13, padding: 8 }}>Eşleşen sayfa yok.</div>
          : <Izgara items={sonuc} />
      ) : (<>
        {sik.length > 0 && (
          <div style={{ marginBottom: 18 }}>
            <div style={{ ...baslik, marginBottom: 8 }}>SIK KULLANDIKLARIN</div>
            <Izgara items={sik} />
          </div>
        )}

        {gruplar.map(g => {
          const ac = !!acik[g.ad];
          return (
            <div key={g.ad} style={{ marginBottom: 10 }}>
              <button onClick={() => grupAc(g.ad)} style={{
                width: "100%", display: "flex", alignItems: "center", gap: 8, padding: "12px 4px",
                background: "transparent", border: "none", borderBottom: "1px solid #1E1E1E",
                cursor: "pointer", fontFamily: cv, textAlign: "left",
              }}>
                <span style={baslik}>{g.ad}{g.sari ? " — SAHİP" : ""}</span>
                <span style={{ fontSize: 11, color: "#555" }}>{g.items.length}</span>
                <span style={{ marginLeft: "auto", color: "#8A8580", display: "flex",
                               transform: ac ? "rotate(90deg)" : "none", transition: "transform .15s" }}>
                  <Ikon ad="oksag" boy={14}/>
                </span>
              </button>
              {ac && <div style={{ marginTop: 8 }}><Izgara items={g.items} /></div>}
            </div>
          );
        })}
      </>)}

      <div style={{ marginTop: 26, paddingTop: 16, borderTop: "1px solid #2A2A2A",
                    display: "flex", alignItems: "center", gap: 12 }}>
        <div style={{ width: 38, height: 38, borderRadius: "50%", background: "#222222",
                      display: "flex", alignItems: "center", justifyContent: "center",
                      color: "#FFFFFF", fontWeight: 800, fontSize: 16 }}>
          {staffUser?.name?.[0] || "?"}
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 14, fontWeight: 700 }}>{staffUser?.name}</div>
          <div style={{ fontSize: 11, color: "#8A8580" }}>{gorunenUnvan(staffUser)}</div>
        </div>
        <button
          onClick={async () => { await signOut(); navigate("/login"); }}
          style={{ padding: "10px 16px", background: "transparent", color: "#C87A6A",
                   border: "1px solid #2A2A2A", borderRadius: 10, fontSize: 13, fontWeight: 700,
                   cursor: "pointer", fontFamily: cv }}>
          Çıkış yap
        </button>
      </div>
    </div>
  );
}
