// MUTFAK ONCE — musteri menusu Mutfak sekmesiyle acilir (sahip 01.12.2026):
// "Menüyü açtıklarında insanlar önce mutfak çıksın."
//
// Yalniz MUSTERI menusu. Personelin siparis ekranindaki kategori sirasi
// degismez (veritabanindaki sort_order'a dokunulmaz).
//
// Mutfak sekmesi ADLA bulunmaz (ad degisebilir: "Kitchen" -> "Brunch" ->
// "Mutfak"). Yapiyla bulunur: Doner mutfaginin Paris menusune acilan
// kategorileri (categories.show_in_paris_menu) hangi ust kategorinin
// altindaysa o. Bayrakli kategori ust kategorisiz (ya da ustu listede yoksa)
// kendisi sekmedir.

// Saat araligi (CustomerMenu isInRange ile ayni kural; gece yarisini asan aralik).
function aralikta(simdi, bas, bit) {
  if (!bas || !bit) return false;
  const dk = (s) => { const [h, m] = String(s).split(":").map(Number); return h * 60 + (m || 0); };
  const n = simdi.getHours() * 60 + simdi.getMinutes(), b = dk(bas), e = dk(bit);
  return b <= e ? (n >= b && n < e) : (n >= b || n < e);
}

export function mutfakUstKimligi(kategoriler) {
  const liste = kategoriler || [];
  const ids = new Set(liste.map(c => c.id));
  const bayrakli = liste.filter(c => c.show_in_paris_menu)
    .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
  for (const c of bayrakli) {
    if (c.parent_id && ids.has(c.parent_id)) return c.parent_id;
    return c.id;
  }
  return null;
}

// Ust sekme listesinde mutfagi basa al; obur sekmelerin sirasi degismez.
export function mutfakOneAl(ustler, mutfakId) {
  const i = (ustler || []).findIndex(c => c.id === mutfakId);
  if (i <= 0) return ustler || [];
  return [ustler[i], ...ustler.slice(0, i), ...ustler.slice(i + 1)];
}

// Mutfakta SU AN siparis edilebilir urun var mi: mutfak sekmesindeki (kendisi
// + alt kategorileri) bir urun; kategorisi siparis saati icinde
// (available_from / available_until) ve zamanlama kuraliyla gizlenmemis.
export function mutfakAcikMi(mutfakId, kategoriler, urunler, gizliUrunIds, simdi = new Date()) {
  if (!mutfakId) return false;
  const katlar = (kategoriler || []).filter(c => c.id === mutfakId || c.parent_id === mutfakId);
  const katById = Object.fromEntries(katlar.map(c => [c.id, c]));
  const gizli = gizliUrunIds instanceof Set ? gizliUrunIds : new Set(gizliUrunIds || []);
  return (urunler || []).some(p => {
    const c = katById[p.category_id];
    if (!c || gizli.has(p.id)) return false;
    if (c.available_from && c.available_until && !aralikta(simdi, c.available_from, c.available_until)) return false;
    return true;
  });
}

// Ilk acilan ust sekme: mutfak aciksa mutfak, degilse mutfak DISINDAKI ilk
// ust sekme (mutfak kapaliyken bos / silik bir sekmeyle acilmasin).
export function ilkSekme(ustler, mutfakId, mutfakAcik) {
  const liste = ustler || [];
  if (mutfakId && mutfakAcik && liste.some(c => c.id === mutfakId)) return mutfakId;
  return (liste.find(c => c.id !== mutfakId) || liste[0] || null)?.id || null;
}
