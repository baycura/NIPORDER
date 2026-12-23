const days = ["Pazartesi","Salı","Çarşamba","Perşembe","Cuma","Cumartesi","Pazar"];
export function mapWeek(rows) {
  return (rows || []).map(r=>({...r, day:days[r.weekday-1], off:r.days_off?.length ? r.days_off : null}));
}
export function shiftFor(day,week) {
  const weekday = new Date(day + "T12:00:00Z").getUTCDay() || 7;
  return week.find(w=>w.weekday===weekday);
}
export function collectionTotals(row) {
  const card = Number(row.kart), cash = Number(row.nakit);
  const online = Number(row.online), bank = Number(row.havale);
  if ([row.kart,row.nakit,row.online,row.havale].some(v => v == null || !Number.isFinite(Number(v)))) throw new Error("Kasa verisi eksik");
  return { card, cash, online, bank, total: Math.round(100 * (card + cash + online + bank)) / 100 };
}
