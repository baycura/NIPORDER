import { useEffect, useMemo, useRef, useState } from "react";
import { useParams, useNavigate, useSearchParams } from "react-router-dom";
import { supabase, hataMetni, zamanAsimiliFetch } from "../../lib/supabase.js";
import { useAuth } from "../../contexts/AuthContext.jsx";
import MusteriSheet from "../../components/MusteriSheet.jsx";
import { happyHourPrices, happyHourPlan, hhSadeceUyeMi } from "../../lib/happyHour.js";
import { optionMod } from "../../lib/productOptions.js";
import { PHONE_CODES, toE164 } from "../../lib/phoneCodes.js";
import { errorText } from "../../lib/errorText.js";
import { ozellik, MARKA, rezervasyonYerel, PROFIL } from "../../lib/profil.js";
import { mutfakUstKimligi, mutfakOneAl, mutfakAcikMi, ilkSekme } from "../../lib/mutfakOnce.js";
import { euroKuru, euroGosterilsin, euroAdimi, euroYaz } from "../../lib/euro.js";
import { STORE_SLUG } from "../../lib/stores.js";
import { girisDonusAdresi } from "../../lib/girisDonus.js";
import { RESERVE_URL, RESERVE_KEY } from "../../lib/reserve.js";
import { rezYerelOku, rezYerelSonBilinen } from "../../lib/rezKaynak.js";
import { kvkkGuncelGetir, kvkkPendingKaydet, kvkkEksikMi } from "../../lib/kvkk.js";
import { partiAcikMi } from "../../lib/parti.js";
import Ikon from "../../components/Ikon.jsx";
import Bildirim from "../../components/Bildirim.jsx";

const cv = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif";
// Yerel rezervasyon formu (profil "temel") girdi stilleri
const rezInputS = {width:"100%",padding:"13px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:12,fontSize:15,outline:"none",fontFamily:"inherit",marginBottom:10,boxSizing:"border-box"};
const rezStepS = {width:36,height:36,borderRadius:10,border:"1px solid #ddd",background:"#fff",fontSize:18,fontWeight:800,cursor:"pointer",fontFamily:"inherit"};

// Alt sekmeler — QR menu ayni zamanda vitrin: etkinlik/rezervasyon, surusler, shop, blog.
// Her sekme bir profil modulune bagli (lib/profil.js); kapali modulun sekmesi
// hic cizilmez. Yalniz "menu" kalirsa alt bar da gizlenir.
const CUST_TABS = [
  { key: "menu",   icon: "menu",     tr: "Menü",     en: "Menu",   ru: "Меню" },
  { key: "events", icon: "etkinlik", tr: "Etkinlik", en: "Events", ru: "События", ozellik: "rezervasyon" },
  { key: "rides",  icon: "surus",    tr: "Sürüş",    en: "Rides",  ru: "Заезды",  ozellik: "surus" },
  { key: "vote",   icon: "oylama",   tr: "Oyla",     en: "Vote",   ru: "Голос",   ozellik: "oylama" },
  { key: "shop",   icon: "merch",    tr: "Shop",     en: "Shop",   ru: "Шоп",     ozellik: "raf" },
  { key: "blog",   icon: "blog",     tr: "Blog",     en: "Blog",   ru: "Блог",    ozellik: "icerik" },
].filter(tab => ozellik(tab.ozellik));

// SHOP GORSELI YALNIZ KENDI URUNUMUZDE (20.09.2026, sahip karari).
// Gerekce veriden: raf tarafinda 69 urun var, yalnizca 16'sinda fotograf.
// Onda biri resimli bir liste "eksik" gorunuyor — resmi olmayan satirlar
// bos gri kareyle dolduruluyordu. Kendi urunlerimiz (Not in Paris) ayri:
// orada fotograf urunun kendisi, tedarikci markalarinda (Pas Normal,
// Murphy, Ceren Studio, Azqua...) zaten yok ve yazi olarak temiz duruyor.
//
// Kendi urunumuz mu: urunun markasi ya da bulundugu raf kategorisinin adi
// isletmenin adiyla ayni mi. MARKA.ad profilden gelir, ikinci isletmede
// kendi adiyla calisir — kategori adi sabit yazilmaz.
const kendiMarkamiz = (urun, kategori) => {
  const ad = String(MARKA.ad || "").toLocaleLowerCase("tr").trim();
  if (!ad) return false;
  const esle = (x) => String(x || "").toLocaleLowerCase("tr").trim() === ad;
  return esle(urun?.brand) || esle(kategori?.name);
};

// Misafir de oy verebilsin: kimlik yerine telefonda saklanan anonim anahtar
function getVoterKey() {
  try {
    let k = localStorage.getItem("nip_voter_key");
    if (!k) {
      k = (crypto.randomUUID && crypto.randomUUID()) ||
        ("v" + Date.now() + Math.random().toString(36).slice(2));
      localStorage.setItem("nip_voter_key", k);
    }
    return k;
  } catch (e) { return "anon-" + Math.random().toString(36).slice(2); }
}
// Etkinlik listesi iki kaynaktan gelebilir; hangisi oldugunu calisma aninda
// sunucu soyler (lib/rezKaynak.js): kopru modunda rezervasyon sisteminin
// (NIP RESERVE) public verisi (adresler lib/reserve.js'de), yerel modda bu
// veritabanindaki events tablosu. Rezervasyon formu IKI MODDA DA burada acilir:
// musteri menuden cikmaz (sahip, 11.11.2026: siteye yonlendirme kaldirildi).
// Talep ve "Rezervasyonlarim" iki modda da AYNI sunucu fonksiyonudur
// (nip_rezervasyon_iste / nip_rezervasyonlarim; kaynagi sunucu secer).
// Misafirin talepleri telefonunda bu anahtarda saklanan kodlarla bulunur.
const REZ_ANAHTAR = "nip_rezlerim";
const REZ_KOD_BICIM = /^[A-Z0-9]{2,6}-[A-Z0-9]{6,12}$/;
const rezKodlari = () => {
  try {
    const a = JSON.parse(localStorage.getItem(REZ_ANAHTAR) || "[]");
    return Array.isArray(a) ? a.filter(x => typeof x === "string" && REZ_KOD_BICIM.test(x)).slice(-20) : [];
  } catch (e) { return []; }
};
const rezKodEkle = (kod) => {
  const k = String(kod || "").trim().toUpperCase();
  if (!REZ_KOD_BICIM.test(k)) return;
  try {
    const a = rezKodlari().filter(x => x !== k); a.push(k);
    localStorage.setItem(REZ_ANAHTAR, JSON.stringify(a.slice(-20)));
  } catch (e) { /* gizli sekme: kod yalniz bu oturumda gorunur */ }
};
const RIDES_URL = "https://notinparis.me/pages/rides";
const YOUTUBE_URL = "https://www.youtube.com/@notinparis";
const STRAVA_URL = "https://www.strava.com/clubs/notinparis";
const STRAVA_CLUB_ID = "1100024";
// Surus Strava etkinligiyse "Katil" dogrudan oraya gitsin — kayit orada yapiliyor
const rideLink = (r) =>
  r?.strava_event_id ? "https://www.strava.com/clubs/" + STRAVA_CLUB_ID + "/group_events/" + r.strava_event_id
  : (r?.route_url && /strava\.com/.test(r.route_url)) ? r.route_url
  : RIDES_URL;
const FIND_BIKE_URL = "https://notinparis.me/pages/find-a-bike";

// MENU DURUMU: sepet, takip edilen siparis ve donulecek adres. Google girisi
// /menu'ye doner: masa (qrToken) ve sepet kayboluyordu (musteri onerisi 1).
// E-posta baglantisi yeni sekmede acildigi icin sessionStorage yetmez:
// localStorage + sure siniri (sepet 2 saat, siparis 12 saat).
const DURUM_KEY = "nip_menu_durum";
const SEPET_SURE = 2 * 3600 * 1000;
const SIPARIS_SURE = 12 * 3600 * 1000;
const durumOku = () => {
  try { return JSON.parse(localStorage.getItem(DURUM_KEY) || "null") || {}; } catch { return {}; }
};
const durumYaz = (ek) => {
  try { localStorage.setItem(DURUM_KEY, JSON.stringify({ ...durumOku(), ...ek })); } catch { /* gizli mod */ }
};
// 20 TL = 1 puan (fn_award_member_points ile ayni kural).
const puanHesap = (tl) => Math.max(0, Math.floor((Number(tl) || 0) / 20));
const INSTAGRAM_URL = "https://instagram.com/notinparis.me";
// Kazanc: 20 TL = 1 puan (%5); 1 puan = 1 TL olarak kasada harcanir (cuzdan).
// SEVIYE PUANDAN gelir, ama CUZDAN BAKIYESINDEN degil KAZANILAN TOPLAM PUANDAN.
// Aksi halde puanini kasada harcayan musteri seviye kaybederdi.
// Kazanilan toplam puan = total_spent / 20 oldugu icin esikler bire bir karsilik:
//   500 puan = 10.000 TL · 1.500 puan = 30.000 TL · 4.000 puan = 80.000 TL
// Yani DB'de sema degisikligi gerekmiyor; fn_award_member_points ayni kaliyor.
const PUAN_ORANI = 20;                                   // 20 TL = 1 puan
const kazanilanPuan = (harcama) => Math.floor(Number(harcama || 0) / PUAN_ORANI);
const TIERS = [
  { key: "yeniyuz",   min: 0,    icon: "kahve",  tr: "Yeni Yüz",  en: "New Face", ru: "Новичок" },
  { key: "mahalleli", min: 500,  icon: "surus",  tr: "Mahalleli", en: "Local",    ru: "Свой в районе" },
  { key: "mudavim",   min: 1500, icon: "yildiz", tr: "Müdavim",   en: "Regular",  ru: "Завсегдатай" },
  { key: "aileden",   min: 4000, icon: "kule",   tr: "Aileden",   en: "Family",   ru: "Родной" },
];

const GOOGLE_RATE_URL = "https://share.google/AA07eYRVqpAoNFL8P";

// Web push (kilitli telefonda "siparisin hazir" bildirimi) — public VAPID anahtari
const VAPID_PUBLIC_KEY = "BM2CUicnXTjYU2PNZXrDmBN6qu_FkENcsLiiiYW4xzJh9mm8v27eUEPPAnybqN1uJoO7i2LAbcgl7oAjQomvcVM";
const urlB64ToUint8 = (b64) => {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const base = (b64 + pad).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base);
  return Uint8Array.from([...raw].map((c) => c.charCodeAt(0)));
};

const T = {
  tr: {
    menu: "MENÜ",
    partyMode: "PARTİ MODU",
    category_empty: "Bu kategoride ürün yok",
    all_group: "Tümü",
    pay_with_points: "Puanlarımla öde",
    points_applied: "Puan karşılığı",
    to_pay_at_register: "Kasada ödenecek",
    points_note: "Kesin tutar ödeme anında bakiyene göre hesaplanır.",
    pf_title: "Birkaç bilgi kaldı",
    pf_sub: "Siparişin hazır olduğunda sana ulaşabilmemiz için adını ve telefonunu alalım.",
    pf_first: "Adın", pf_last: "Soyadın", pf_phone: "Telefon numaran", pf_country: "Ülke kodu",
    pf_save: "Kaydet ve devam et", pf_saving: "Kaydediliyor...",
    pf_signout: "Vazgeç, çıkış yap",
    pf_need_first: "Adını yazar mısın?",
    pf_need_last: "Soyadını yazar mısın?",
    pf_need_phone: "Telefon numaranı kontrol eder misin?",
    pf_error: "Kaydedilemedi:",
    pf_phone_taken: "Bu numara başka bir üyelik hesabında kayıtlı. Numaranı kontrol et ya da bize söyle, hallederiz.",
    pf_phone_staff: "Bu numara mağazadaki eski bir hesapta kayıtlı. Personele söyle, iki hesabı birleştirsinler.",
    login_cta: "Üye ol / Giriş yap",
    login_title: "Üyelik",
    login_google: "Google ile devam et",
    login_or: "ya da",
    login_email_ph: "E-posta adresin",
    login_send: "Kod Gönder",
    login_sent: "Kodu e-postana gönderdik. Gelen kutusuna (ve spam'e) bak.",
    login_code_ph: "6 haneli kod",
    login_verify: "Giriş Yap",
    login_link_hint: "Kod yerine e-postadaki bağlantıya dokunman da yeterli.",
    login_inapp: "Instagram/WhatsApp içinden açtın — Google girişi bu tarayıcıda çalışmaz. E-posta ile gir ya da sayfayı Safari/Chrome'da aç.",
    login_bad_email: "E-posta adresini kontrol eder misin?",
    login_note: "Her 20 TL'ye 1 puan kazan. Puanını kasada TL gibi harca.",
    kvkk_need: "Devam etmek için aydınlatma metnini okuyup onay kutusunu işaretle.",
    kvkk_check: "Aydınlatma metnini okudum; üyelik kapsamında kişisel verilerimin işlenmesine açık rıza veriyorum.",
    kvkk_read: "Aydınlatma metni",
    kvkk_close: "Kapat",
    kvkk_re_title: "KVKK güncellendi",
    kvkk_re_note: "Üyeliğine devam etmek için yeni aydınlatma metnini onaylaman gerekiyor.",
    kvkk_re_cta: "Okudum, onaylıyorum",
    kvkk_re_later: "Çıkış yap",
    order_hours: "sipariş saatleri",
    order_between: "arası sipariş verilebilir",
    closed_now: "Şu an bu saatler dışındasın",
    multi_select: "birden fazla seçebilirsin",
    other_group: "Diğer",
    sold_out: "Tükendi",
    optional: "SEÇENEKLİ",
    cart: "Sepetim",
    continue: "Devam",
    note_optional: "Örn: buzsuz, şekersiz",
    optional_label: "NOT (İSTEĞE BAĞLI)",
    cancel: "İptal",
    add_to_cart: "Sepete Ekle",
    my_cart: "Sepetim",
    your_name: "ADIN (sipariş hazır olunca bu adla sesleniriz)",
    shared_name: "ADIN (ortak masa — sipariş adınla hazırlanır)",
    name_placeholder: "Örn: Efekan",
    order_note_label: "SİPARİŞ NOTU (mutfak görecek)",
    order_note_placeholder: "Örn: az pişmiş, baharatsız...",
    total: "TOPLAM",
    submit_order: "Siparişi Gönder",
    submitting: "Gönderiliyor...",
    pickup_promise: "Hazır olunca haber vereceğiz; siparişini kasadan alırsın",
    takeaway: "Götür",
    takeaway_all: "Hepsini götür",
    takeaway_hint: "Paket bardakta hazırlanır",
    please_enter_name: "Lütfen adını gir",
    sold_out_alert: "Bu ürün şu an tükendi: ",
    order_received: "Siparişin alındı!",
    order_kitchen_msg: "utfağa iletildi. Hazırlanıyor…",
    preparing: "Hazırlanıyor...",
    notif_granted: "Hazır olunca bildirim alacaksın",
    notif_denied: "Bildirim engellendi. Sayfayı açık bırak — hazır olunca ses çalacak.",
    notif_unsupported: "Bu telefonda bildirim gönderemiyoruz. Sayfayı açık tut — hazır olunca zil çalar.",
    notif_ask: "Bildirim izni ver",
    back_to_menu: "Menüye dön",
    order_ready_big: "SİPARİŞİN HAZIR!",
    pick_from_cashier: "Kasadan alabilirsin.",
    play_again: "Tekrar çal",
    enjoy: "Afiyet olsun!",
    thanks: "Tekrar bekleriz ♥",
    new_order: "Yeni sipariş ver",
    submit_failed: "Sipariş gönderilemedi: ",
    notif_title: "Siparişin hazır!",
    notif_body: "Kasadan alabilirsin — " + MARKA.ad,
    happy_hour: "HAPPY HOUR",
    uye_fiyati: "ÜYE FİYATI",
  },
  en: {
    menu: "MENU",
    partyMode: "PARTY MODE",
    category_empty: "No products in this category",
    all_group: "All",
    pay_with_points: "Pay with my points",
    points_applied: "Points applied",
    to_pay_at_register: "To pay at the counter",
    points_note: "The final amount is settled against your balance at payment.",
    pf_title: "One last thing",
    pf_sub: "We need your name and phone so we can reach you when your order is ready.",
    pf_first: "First name", pf_last: "Last name", pf_phone: "Phone number", pf_country: "Country code",
    pf_save: "Save and continue", pf_saving: "Saving...",
    pf_signout: "Never mind, sign out",
    pf_need_first: "Please enter your first name.",
    pf_need_last: "Please enter your last name.",
    pf_need_phone: "Please check your phone number.",
    pf_error: "Could not save:",
    pf_phone_taken: "This number is already linked to another member account. Check the number or let us know and we will sort it out.",
    pf_phone_staff: "This number belongs to an older record at the shop. Ask our staff to merge the two accounts.",
    login_cta: "Join / Sign in",
    login_title: "Membership",
    login_google: "Continue with Google",
    login_or: "or",
    login_email_ph: "Your email address",
    login_send: "Send Code",
    login_sent: "We sent a code to your email. Check your inbox (and spam).",
    login_code_ph: "6-digit code",
    login_verify: "Sign In",
    login_link_hint: "Tapping the link in the email works too.",
    login_inapp: "You opened this inside Instagram/WhatsApp — Google sign-in does not work here. Use email, or open the page in Safari/Chrome.",
    login_bad_email: "Could you check your email address?",
    login_note: "Earn 1 point for every 20 TL. Spend your points like lira at the till.",
    kvkk_need: "Please read the notice and tick the consent box to continue.",
    kvkk_check: "I have read the privacy notice and consent to processing of my personal data for membership.",
    kvkk_read: "Privacy notice",
    kvkk_close: "Close",
    kvkk_re_title: "Privacy terms updated",
    kvkk_re_note: "Please approve the new notice to keep using your membership.",
    kvkk_re_cta: "I agree",
    kvkk_re_later: "Sign out",
    order_hours: "ordering hours",
    order_between: "for ordering",
    closed_now: "Outside ordering hours right now",
    multi_select: "choose more than one",
    other_group: "Other",
    sold_out: "Sold out",
    optional: "OPTIONS",
    cart: "Cart",
    continue: "Continue",
    note_optional: "e.g. no ice, no sugar",
    optional_label: "NOTE (OPTIONAL)",
    cancel: "Cancel",
    add_to_cart: "Add to Cart",
    my_cart: "My Cart",
    your_name: "YOUR NAME (we call it when your order is ready)",
    shared_name: "YOUR NAME (shared table — order is prepared under your name)",
    name_placeholder: "e.g. John",
    order_note_label: "ORDER NOTE (kitchen will see)",
    order_note_placeholder: "e.g. medium-rare, no spice...",
    total: "TOTAL",
    submit_order: "Place Order",
    submitting: "Sending...",
    pickup_promise: "We'll let you know when it's ready; pick it up at the counter",
    takeaway: "To go",
    takeaway_all: "All to go",
    takeaway_hint: "Served in a takeaway cup",
    please_enter_name: "Please enter your name",
    sold_out_alert: "This item is sold out: ",
    order_received: "Order received!",
    order_kitchen_msg: "ent to kitchen. Being prepared…",
    preparing: "Preparing...",
    notif_granted: "You'll be notified when ready",
    notif_denied: "Notifications blocked. Keep this page open — you'll hear a sound when ready.",
    notif_unsupported: "We can't send notifications on this phone. Keep this page open — you'll hear a chime when it's ready.",
    notif_ask: "Enable notifications",
    back_to_menu: "Back to menu",
    order_ready_big: "YOUR ORDER IS READY!",
    pick_from_cashier: "Pick it up from the cashier.",
    play_again: "Play again",
    enjoy: "Enjoy your meal!",
    thanks: "See you soon ♥",
    new_order: "Place a new order",
    submit_failed: "Failed to send order: ",
    notif_title: "Your order is ready!",
    notif_body: "Pick it up from the cashier — " + MARKA.ad,
    happy_hour: "HAPPY HOUR",
    uye_fiyati: "MEMBER PRICE",
  },
  ru: {
    menu: "МЕНЮ",
    partyMode: "PARTY MODE",
    category_empty: "В этой категории пока нет позиций",
    all_group: "Все",
    pay_with_points: "Оплатить баллами",
    points_applied: "Баллами",
    to_pay_at_register: "К оплате на кассе",
    points_note: "Точная сумма рассчитывается по балансу в момент оплаты.",
    pf_title: "Осталось немного",
    pf_sub: "Укажите имя и телефон, чтобы мы могли сообщить, когда заказ будет готов.",
    pf_first: "Имя", pf_last: "Фамилия", pf_phone: "Номер телефона", pf_country: "Код страны",
    pf_save: "Сохранить и продолжить", pf_saving: "Сохранение...",
    pf_signout: "Отмена, выйти",
    pf_need_first: "Введите имя.",
    pf_need_last: "Введите фамилию.",
    pf_need_phone: "Проверьте номер телефона.",
    pf_error: "Не удалось сохранить:",
    pf_phone_taken: "Этот номер уже привязан к другому аккаунту. Проверьте номер или скажите нам — мы поможем.",
    pf_phone_staff: "Этот номер записан на старый аккаунт в кофейне. Попросите персонал объединить аккаунты.",
    login_cta: "Вступить / Войти",
    login_title: "Клуб",
    login_google: "Продолжить с Google",
    login_or: "или",
    login_email_ph: "Ваш e-mail",
    login_send: "Отправить код",
    login_sent: "Мы отправили код на почту. Проверьте входящие (и спам).",
    login_code_ph: "6-значный код",
    login_verify: "Войти",
    login_link_hint: "Можно также нажать на ссылку в письме.",
    login_inapp: "Страница открыта внутри Instagram/WhatsApp — вход через Google здесь не работает. Войдите по e-mail или откройте в Safari/Chrome.",
    login_bad_email: "Проверьте адрес почты, пожалуйста.",
    login_note: "1 балл за каждые 20 TL. Тратьте баллы на кассе как лиры.",
    kvkk_need: "Отметьте согласие, чтобы продолжить.",
    kvkk_check: "Я ознакомился(лась) с уведомлением и даю согласие на обработку персональных данных для членства.",
    kvkk_read: "Уведомление о данных",
    kvkk_close: "Закрыть",
    kvkk_re_title: "Условия обновлены",
    kvkk_re_note: "Чтобы продолжить пользоваться членством, подтвердите новое уведомление.",
    kvkk_re_cta: "Согласен(на)",
    kvkk_re_later: "Выйти",
    order_hours: "часы заказа",
    order_between: "приём заказов",
    closed_now: "Сейчас вне часов заказа",
    multi_select: "можно выбрать несколько",
    other_group: "Другое",
    sold_out: "Закончилось",
    optional: "ОПЦИИ",
    cart: "Корзина",
    continue: "Далее",
    note_optional: "напр.: без льда, без сахара",
    optional_label: "ПРИМЕЧАНИЕ (НЕОБЯЗАТЕЛЬНО)",
    cancel: "Отмена",
    add_to_cart: "В корзину",
    my_cart: "Моя корзина",
    your_name: "ВАШЕ ИМЯ (назовём его, когда заказ будет готов)",
    shared_name: "ВАШЕ ИМЯ (общий стол — заказ готовится на ваше имя)",
    name_placeholder: "напр.: Иван",
    order_note_label: "ПРИМЕЧАНИЕ К ЗАКАЗУ (увидит кухня)",
    order_note_placeholder: "напр.: средняя прожарка, без специй...",
    total: "ИТОГО",
    submit_order: "Отправить заказ",
    submitting: "Отправляем...",
    pickup_promise: "Сообщим, когда заказ будет готов; заберите его на кассе",
    takeaway: "С собой",
    takeaway_all: "Всё с собой",
    takeaway_hint: "Подаётся в стакане с собой",
    please_enter_name: "Пожалуйста, введите имя",
    sold_out_alert: "Эта позиция закончилась: ",
    order_kitchen_msg: "тправлено на кухню. Готовится…",
    order_received: "Заказ принят!",
    preparing: "Готовится...",
    notif_granted: "Сообщим, когда будет готово",
    notif_denied: "Уведомления заблокированы. Не закрывайте страницу — прозвучит сигнал.",
    notif_unsupported: "На этом телефоне уведомления недоступны. Не закрывайте страницу — когда заказ будет готов, прозвучит сигнал.",
    notif_ask: "Разрешить уведомления",
    back_to_menu: "Вернуться в меню",
    order_ready_big: "ВАШ ЗАКАЗ ГОТОВ!",
    pick_from_cashier: "Заберите на кассе.",
    play_again: "Повторить",
    enjoy: "Приятного аппетита!",
    thanks: "Ждём вас снова ♥",
    new_order: "Новый заказ",
    submit_failed: "Не удалось отправить заказ: ",
    notif_title: "Ваш заказ готов!",
    notif_body: "Заберите на кассе — " + MARKA.ad,
    happy_hour: "HAPPY HOUR",
    uye_fiyati: "ЦЕНА УЧАСТНИКА",
  }
};

// Secenek gruplari/degerleri DB'de tek (kanonik) dilde saklanir; mutfak ve kasa
// hep ayni degeri gorur. Burasi YALNIZ musteri ekraninda gosterim cevirisidir.
// Sozlukte olmayan degerler (Jägermeister, Macallan...) oldugu gibi gecer.
// Shop alt gruplari (marka kutusu icinde "Tisortler / Sapkalar / Takilar").
// Grup adi urunde Turkce saklanir; burada olmayan grup Turkcesiyle gorunur.
const GROUP_I18N = {
  "Tişörtler":    { en: "T-Shirts",    ru: "Футболки" },
  "Şapkalar":     { en: "Caps",        ru: "Кепки" },
  "Takılar":      { en: "Jewellery",   ru: "Украшения" },
  "Aksesuar":     { en: "Accessories", ru: "Аксессуары" },
  "Giyim":        { en: "Clothing",    ru: "Одежда" },
  "Formalar":     { en: "Jerseys",     ru: "Джерси" },
  "Yelekler":     { en: "Gilets",      ru: "Жилеты" },
  "İçlikler":     { en: "Base Layers", ru: "Термобельё" },
  "Çanta":        { en: "Bags",        ru: "Сумки" },
  "Bardaklar":    { en: "Cups & Mugs", ru: "Стаканы и кружки" },
  "Tabaklar":     { en: "Plates",      ru: "Тарелки" },
  "Tütsü & Koku": { en: "Incense",     ru: "Благовония" },
  "Sabunlar":     { en: "Soaps",       ru: "Мыло" },
  "Bakım":        { en: "Skincare",    ru: "Уход" },
};

const OPT_I18N = {
  "Protein":            { en: "Protein",              ru: "Протеин" },
  "Soslar":             { en: "Sauces",               ru: "Соусы" },
  "İçindekiler":        { en: "Fillings",             ru: "Начинка" },
  "Döner":              { en: "Doner",                ru: "Донер" },
  "Falafel":            { ru: "Фалафель" },
  "Sarımsaklı Mayonez": { en: "Garlic Mayo",          ru: "Чесночный майонез" },
  "Mayonez":            { en: "Mayo",                 ru: "Майонез" },
  "Tatziki":            { en: "Tzatziki",             ru: "Дзадзики" },
  "Köz Biber Sosu":     { en: "Roasted Pepper Sauce", ru: "Соус из печёного перца" },
  "Cheddar":            { ru: "Чеддер" },
  "Karamelize Soğan":   { en: "Caramelised Onion",    ru: "Карамелизованный лук" },
  "Soğan":              { en: "Onion",                ru: "Лук" },
  "Kırmızı Marul":      { en: "Red Lettuce",          ru: "Красный салат" },
  "Coleslaw":           { ru: "Коулслоу" },
  "Turşu":              { en: "Pickles",              ru: "Солёные огурцы" },
  "Adet":               { en: "Portion",              ru: "Порция" },
  "Tekli":              { en: "Single",               ru: "Одна" },
  "2'li":               { en: "Two",                  ru: "Две" },
  "Üzeri":              { en: "Topping",              ru: "Топпинг" },
  "Muz":                { en: "Banana",               ru: "Банан" },
  "Çikolata":           { en: "Chocolate",            ru: "Шоколад" },
  "Fıstık":             { en: "Peanut",               ru: "Арахис" },
  "Antep fıstığı":      { en: "Pistachio",            ru: "Фисташки" },
  "Milk":            { tr: "Süt",             ru: "Молоко" },
  "Flavor":          { tr: "Aroma",           ru: "Сироп" },
  "Pour size":       { tr: "Ölçü",            ru: "Объём" },
  "Mixer":           { tr: "Mixer",           ru: "Миксер" },
  "Lemon":           { tr: "Limon",           ru: "Лимон" },
  "Type":            { tr: "Tür",             ru: "Вид" },
  "Side":            { tr: "Yanında",         ru: "К кофе" },
  "Style":           { tr: "Servis",          ru: "Подача" },
  "Fruit":           { tr: "Meyve",           ru: "Фрукт" },
  "Beden":           { en: "Size",            ru: "Размер" },
  "Whole milk":      { tr: "Normal süt",      ru: "Обычное молоко" },
  "Lactose-free":    { tr: "Laktozsuz",       ru: "Безлактозное" },
  "Oat":             { tr: "Yulaf",           ru: "Овсяное" },
  "Almond":          { tr: "Badem",           ru: "Миндальное" },
  "Coconut":         { tr: "Hindistan cevizi",ru: "Кокосовое" },
  "Caramel":         { tr: "Karamel",         ru: "Карамель" },
  "Hazelnut":        { tr: "Fındık",          ru: "Фундук" },
  "White Chocolate": { tr: "Beyaz çikolata",  ru: "Белый шоколад" },
  "Strawberry":      { tr: "Çilek",           ru: "Клубника" },
  "Single (4cl)":    { tr: "Tek (4cl)",       ru: "Одинарный (4 сл)" },
  "Double (8cl)":    { tr: "Duble (8cl)",     ru: "Двойной (8 сл)" },
  "Soda":            { ru: "Содовая" },
  "Tonic":           { tr: "Tonik",           ru: "Тоник" },
  "Lemon juice":     { tr: "Limon suyu",      ru: "Лимонный сок" },
  "Lemon slice":     { tr: "Limon dilimi",    ru: "Долька лимона" },
  "No lemon":        { tr: "Limonsuz",        ru: "Без лимона" },
  "Basmati bowl":    { tr: "Basmati kase",    ru: "Боул с басмати" },
  "Pita":            { tr: "Pide",            ru: "Пита" },
  "Wrap":            { tr: "Dürüm",           ru: "Ролл" },
  "Water":           { tr: "Su",              ru: "Вода" },
  "Orange":          { tr: "Portakal",        ru: "Апельсин" },
  "Pomegranate":     { tr: "Nar",             ru: "Гранат" },
  "Grapefruit":      { tr: "Greyfurt",        ru: "Грейпфрут" },
  "Tequila":         { tr: "Tekila",          ru: "Текила" },
  "Sunum":           { en: "Serving",         ru: "Подача" },
  "Kadeh":           { en: "Glass",           ru: "Бокал" },
  "Şişe (75 cl)":    { en: "Bottle (75 cl)",  ru: "Бутылка (75 сл)" },
  "Small":           { tr: "Küçük",           ru: "Маленький" },
  "Big":             { tr: "Büyük",           ru: "Большой" },
};

function isInRange(now, from, until) {
  if (!from || !until) return false;
  const [fh, fm] = from.split(":").map(Number);
  const [uh, um] = until.split(":").map(Number);
  const h = now.getHours(), m = now.getMinutes();
  const nowMin = h * 60 + m;
  const fromMin = fh * 60 + fm;
  const untilMin = uh * 60 + um;
  if (fromMin <= untilMin) return nowMin >= fromMin && nowMin < untilMin;
  return nowMin >= fromMin || nowMin < untilMin;
}

let _audioCtx = null;
function getAudioCtx() {
  if (!_audioCtx) {
    try { _audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
  return _audioCtx;
}

async function playDing() {
  const ctx = getAudioCtx();
  if (!ctx) return;
  if (ctx.state === "suspended") { try { await ctx.resume(); } catch (e) {} }
  const beep = (freq, start, dur, vol=0.6) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = "sine";
    o.frequency.value = freq;
    o.connect(g); g.connect(ctx.destination);
    g.gain.setValueAtTime(0.0001, ctx.currentTime + start);
    g.gain.exponentialRampToValueAtTime(vol, ctx.currentTime + start + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + start + dur);
    o.start(ctx.currentTime + start);
    o.stop(ctx.currentTime + start + dur);
  };
  beep(880, 0, 0.18);
  beep(1320, 0.18, 0.35);
}

function vibrate() {
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 400]); } catch (e) {}
}

function showBrowserNotification(title, body) {
  try {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "granted") return;
    const n = new Notification(title, {
      body,
      icon: "/icon512.png",
      badge: "/icon512.png",
      tag: "nip-order",
      requireInteraction: true,
      vibrate: [200,100,200],
    });
    n.onclick = () => { window.focus(); n.close(); };
  } catch (e) {}
}

export default function CustomerMenu() {
  const { qrToken } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const storeSlugParam = (searchParams.get("store") || "paris").toLowerCase();
  const [currentStoreId, setCurrentStoreId] = useState(null);

  // Ilk acilis telefonun dilinde: Turkce telefon TR, Rusca RU, gerisi EN
  // (sahip onayi 14.10; eskiden herkese EN aciliyordu). Secim hatirlanir.
  const telefonDili = () => {
    const d = String((navigator.languages && navigator.languages[0]) || navigator.language || "").toLowerCase();
    return d.startsWith("tr") ? "tr" : d.startsWith("ru") ? "ru" : "en";
  };
  // Mağazadan gelen dil yalnızca bu rezervasyon bağlantısı için geçerli.
  // Menü tercihini ancak kullanıcı dili elle değiştirdiğinde kaydet.
  const linkDil = (searchParams.get("etkinlik") || searchParams.get("rez"))
    ? (searchParams.get("lang") || "").toLowerCase().split(/[-_]/)[0] : "";
  const [tercihDili, setTercihDili] = useState(() => {
    try {
      const dil = localStorage.getItem("nip_lang");
      if (["tr", "en", "ru"].includes(dil)) return dil;
    } catch (e) {}
    return telefonDili();
  });
  const [manuelDilParam, setManuelDilParam] = useState(null);
  const lang = manuelDilParam !== searchParams && ["tr", "en", "ru"].includes(linkDil) ? linkDil : tercihDili;
  const t = T[lang] || T.tr;
  const setLanguage = (l) => {
    setManuelDilParam(searchParams);
    setTercihDili(l);
    try { localStorage.setItem("nip_lang", l); } catch (e) {}
  };

  const [table, setTable] = useState(null);
  const [categories, setCategories] = useState([]);
  const [products, setProducts] = useState([]);
  const [settings, setSettings] = useState(null);
  const [hh, setHh] = useState(null);
  const [hhProductPrices, setHhProductPrices] = useState({});
  // Kurallar saklanir: fiyat ve "en yakin pencere" saat ilerledikce yeniden
  // hesaplanir. Eskiden fiyat yalniz menu yuklenirken hesaplaniyordu; 20:55'te
  // acilan menu 21:00'de baslayan fiyati sayfa yenilenene kadar gormuyordu.
  const [hhKurallar, setHhKurallar] = useState(null);
  const [hhDakika, setHhDakika] = useState(() => Math.floor(Date.now() / 60000));
  useEffect(() => {
    const z = setInterval(() => setHhDakika(Math.floor(Date.now() / 60000)), 20000);
    return () => clearInterval(z);
  }, []);
  useEffect(() => {
    if (hhKurallar === null) return;
    // Icerik ayniysa eski nesne kalir: menu her dakika bosuna yeniden cizilmez.
    setHhProductPrices(eski => {
      const yeni = happyHourPrices(products, hhKurallar, new Date());
      const a = Object.keys(eski), b = Object.keys(yeni);
      return a.length === b.length && b.every(k => eski[k] === yeni[k]) ? eski : yeni;
    });
  }, [hhDakika, hhKurallar, products]);
  // Urun basina en yakin happy hour penceresi (uye olmayana "Üyelere özel ·
  // 21:00–09:00 arası ₺200" yazisi icin).
  const hhPlan = useMemo(
    () => (hhKurallar === null ? {} : happyHourPlan(products, hhKurallar, new Date())),
    [hhDakika, hhKurallar, products]);
  const [fadedProdInfo, setFadedProdInfo] = useState({});
  const [loading, setLoading] = useState(true);
  // Menu sorgulari hata verdi (baglanti koptu): bos menu yerine "tekrar dene" ekrani.
  const [yukHata, setYukHata] = useState(false);
  const [selectedCat, setSelectedCat] = useState(null);
  const [cart, setCart] = useState([]);
  const [optModal, setOptModal] = useState(null);
  const [optSelected, setOptSelected] = useState({});
  const [optNote, setOptNote] = useState("");
  const [checkoutOpen, setCheckoutOpen] = useState(false);
  const [customerName, setCustomerName] = useState(() => {
    try { return localStorage.getItem("nip_customer_name") || ""; } catch { return ""; }
  });
  const [orderNote, setOrderNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [successOrderId, setSuccessOrderId] = useState(null);
  const [orderStage, setOrderStage] = useState("pending");
  const [notifState, setNotifState] = useState(
    typeof Notification !== "undefined" ? Notification.permission : "unsupported"
  );
  const audioUnlockedRef = useRef(false);
  // Kategori degisince liste basa donsun: yapiskan baslik + urun listesi olculur.
  const basRef = useRef(null), listeRef = useRef(null);

  // UYARI BILDIRIMI: tarayicinin alert() penceresi yerine ustte kisa yazi.
  // Instagram/WhatsApp ic tarayicisinda alert alan adi basligiyla acilip
  // fazladan dokunus istiyordu. Sure metnin uzunluguna gore (en az 3,5 sn).
  // Sure dolunca burada da temizlenir: ekran degisince eski yazi yeniden cikmasin.
  const [uyari, setUyari] = useState(null);
  const bildir = (m) => {
    const metin = String(m || "").trim();
    if (!metin) return;
    setUyari({ m: metin, k: Date.now(), s: Math.max(3500, metin.length * 70) });
  };
  useEffect(() => {
    if (!uyari) return;
    const z = setTimeout(() => setUyari(null), uyari.s + 150);
    return () => clearTimeout(z);
  }, [uyari]);
  // Siparis gonderilemedi: kaybolan bildirim degil, sepette kalici kutu.
  const [gonderHata, setGonderHata] = useState(null);

  const now = new Date();
  // PARTI MODU iki yoldan acilir:
  //  1. MANUEL — vardiyadaki calisan ana ekrandaki anahtara basar;
  //     party_manual_until damgasi konur (sunucu saati, mutlak an).
  //  2. PROGRAMLI — party_mode_enabled + secili gunler + saat penceresi.
  // Manuel yol mutlak zaman damgasi tasidigi icin cihaz saatinin kaymasindan
  // saat penceresi kadar etkilenmez.
  // EURO IPUCU — TL fiyatin yaninda kucuk, silik "≈ €5" (bkz. lib/euro.js).
  // Yalniz turist dillerinde (EN/RU) cikar: Turk misafir icin gurultu olurdu.
  // Kur Ayarlar'dan gelir, gunluk cekilir; kur yoksa hicbir sey gosterilmez.
  const eurKur = euroKuru(settings);
  const eurAdim = euroAdimi(settings);
  const eurAcik = ozellik("eur") && euroGosterilsin(settings) && eurKur > 1 && ["en", "ru"].includes(lang);
  const eur = (tl) => (eurAcik ? euroYaz(tl, eurKur, eurAdim) : null);

  // Kural tek yerde: lib/parti.js partiAcikMi (sunucudaki fn_is_party_now ile
  // ayni). Eski satir party_days'e bakmiyordu: program acikken musteri menusu
  // HER gece 22:00-04:00 parti menusune iniyordu, kasa ise yalniz secili
  // gunlerde. Ana ekrandaki anahtarla kapatma (party_manual_off_until) da burada.
  const partyMode = partiAcikMi(settings, now);

  // PARTI AYARLARI TAZELENIR. Ayarlar yalniz menu acilirken okunuyordu: kasa
  // partiyi erken actiginda (ya da kapattiginda) masada acik duran menu bunu
  // sayfa yenilenene kadar gormuyor, normal menuden siparis gelmeye devam
  // ediyordu. Ekran gorunurken dakikada bir ve ekrana donuste yalniz parti
  // anahtarlari yeniden okunur. Anahtar cevrilince damga satiri SILINIR
  // (nip_parti_ac), o yuzden once eskileri atilir, sonra gelenler yazilir.
  // Hata = dokunma (bir an agsiz kalan telefon menuyu degistirmesin).
  useEffect(() => {
    if (!ozellik("parti") || !currentStoreId) return;
    const ANAHTAR = ["party_mode_enabled", "party_mode_from", "party_mode_until", "party_days", "party_manual_until", "party_manual_off_until"];
    let iptal = false;
    const oku = async () => {
      if (document.visibilityState !== "visible") return;
      let yanit;
      try { yanit = await supabase.from("app_settings").select("key,value").eq("store_id", currentStoreId).in("key", ANAHTAR); }
      catch (e) { return; }
      if (iptal || !yanit || yanit.error || !Array.isArray(yanit.data)) return;
      setSettings(eski => {
        if (!eski) return eski;                       // ilk yukleme henuz bitmedi
        const yeni = { ...eski };
        for (const k of ANAHTAR) delete yeni[k];
        for (const r of yanit.data) yeni[r.key] = r.value;
        return ANAHTAR.every(k => JSON.stringify(eski[k]) === JSON.stringify(yeni[k])) ? eski : yeni;
      });
    };
    const z = setInterval(oku, 60000);
    const uyan = () => { if (document.visibilityState === "visible") oku(); };
    document.addEventListener("visibilitychange", uyan);
    return () => { iptal = true; clearInterval(z); document.removeEventListener("visibilitychange", uyan); };
  }, [currentStoreId]);

  // Uye sistemi: Google ile giren musteri + urun bazli sabit (₺) indirimleri
  const { customer, signInWithGoogle, signOut, loading: authLoading, refreshCustomer, acceptKvkk } = useAuth();

  // Karsilama ekrani UYE OLMAYANA her aciliste cikar, uyeye hic cikmaz.
  // Cihazda "gordum" kaydi tutmuyoruz: ekranin isi uye olmayana ne
  // kacirdigini anlatmak, uye olunca isi bitiyor.
  // Kapatma yalniz bu acilis icin gecerli — sonraki aciliste yine gelir.
  const [welcomeDismissed, setWelcomeDismissed] = useState(() => !!searchParams.get("rez") || !!searchParams.get("etkinlik"));
  const forceWelcome = searchParams.get("welcome") === "1";   // onizleme icin
  // authLoading bitmeden karar verilmez; yoksa uyenin ekraninda bir an parliyor
  const showWelcome = forceWelcome
    ? !welcomeDismissed
    : (!welcomeDismissed && !authLoading && !customer);
  const dismissWelcome = () => setWelcomeDismissed(true);

  // UYELIK TAMAMLAMA: Google girisi ad veriyor ama soyad garanti degil,
  // telefon hic gelmiyor. Siparis hazir oldugunda ulasabilmek icin ikisi de
  // zorunlu. Eksikse musteri menuye giremiyor — tek cikis yolu oturumu kapatmak.
  const nameParts = String(customer?.name || "").trim().split(/\s+/).filter(Boolean);
  const profileComplete = !!customer && nameParts.length >= 2 && !!String(customer?.phone || "").trim();
  const needsProfile = !!customer && !authLoading && !profileComplete;

  const [pf, setPf] = useState({ first: "", last: "", dial: "90", tel: "" });
  const [pfBusy, setPfBusy] = useState(false);
  const pfSeeded = useRef(false);
  useEffect(() => {
    // Google'dan gelen adi bir kez on-doldur; kullanici duzelttikten sonra ezme
    if (!needsProfile || pfSeeded.current) return;
    pfSeeded.current = true;
    setPf(f => ({ ...f, first: nameParts[0] || "", last: nameParts.slice(1).join(" ") }));
  }, [needsProfile]);

  const savePf = async () => {
    if (pfBusy) return;
    const first = pf.first.trim(), last = pf.last.trim();
    if (first.length < 2) { bildir(t.pf_need_first); return; }
    if (last.length < 2)  { bildir(t.pf_need_last); return; }
    const e164 = toE164(pf.dial, pf.tel);
    if (!e164) { bildir(t.pf_need_phone); return; }
    setPfBusy(true);
    const patch = { name: first + " " + last, phone: e164 };
    // Kayit sunucuda: numara mağazada elle acilmis bir kayitta duruyor olabilir
    // (customers.phone UNIQUE). O kayit sahipsiz ve bossa hesaba katilir, degilse
    // dokunulmaz. Dogrudan UPDATE atsaydik uye "duplicate key" hatasiyla kapida
    // kalirdi — menuye hic giremiyordu.
    const { data, error } = await supabase.rpc("save_member_profile", { p_name: patch.name, p_phone: e164 });
    setPfBusy(false);
    if (error) { bildir(t.pf_error + " " + errorText(error, lang)); return; }
    if (!data?.ok) {
      const st = data?.status;
      if (st === "phone_taken") bildir(t.pf_phone_taken);
      else if (st === "needs_staff") bildir(t.pf_phone_staff);
      else if (st === "invalid") bildir(t.pf_need_phone);
      else if (st === "no_session" || st === "no_customer") bildir(errorText({ code: "401" }, lang));
      else bildir(t.pf_error + " " + errorText(null, lang));
      return;
    }
    refreshCustomer(patch);
  };


  // Uye profili karti (uye seridine tiklayinca acilir)
  // REZERVASYON FORMU — menunun icinde. Sahip (11.11.2026): "rezervasyon
  // butonuna basarsan web sitesine yonlendiriyor, bu cok sacma."
  // Talep TEK yoldan gider: RPC nip_rezervasyon_iste. Kurallar sunucuda
  // uygulanir (uyelere ozel, kapasite, etkinlik kurallari, hiz siniri); talebin
  // rezervasyon sistemine (RESERVE) mi bu veritabanina mi yazilacagini da
  // sunucu secer (20261113_rezervasyon_order_icinde). Tabloya dogrudan yazilmaz.
  // Talep sahibin panelinde "Bekleyen" olarak gorunur; onaylaninca uyeye
  // e-posta gider, misafire personel WhatsApp'tan yazar.
  // Kod musteriye ekranda gosterilir ve "Rezervasyonlarim"da durur.
  // MISAFIR ADLARI (sahip 01.12.2026): "once kisi sayisi secilmeli, sonra
  // onlarin da isim ve soyisimleri girilmeli." Kisi sayisi artinca her yeni
  // kisi icin Ad + Soyad satiri acilir; azalinca son satir gider (yazilanlar
  // korunur). Sunucu da zorunlu tutar ('misafir' hatasi).
  const [rezForm, setRezForm] = useState(null);      // { ev, name, phone, guest_count, misafirler, note, kural, busy, sonuc, bilgi, hata }
  const rezAc = (ev) => setRezForm({ ev, name: customer?.name || "", phone: customer?.phone || "", guest_count: 1, misafirler: [], note: "", kural: false, busy: false, sonuc: null, bilgi: null, hata: null });
  const rezKisiDegis = (d) => setRezForm(f => {
    if (!f) return f;
    const kisi = Math.max(1, Math.min(20, (Number(f.guest_count) || 1) + d));
    const eski = Array.isArray(f.misafirler) ? f.misafirler : [];
    const misafirler = Array.from({ length: kisi - 1 }, (_, i) => eski[i] || { ad: "", soyad: "" });
    return { ...f, guest_count: kisi, misafirler, hata: f.hata === "misafir" ? null : f.hata };
  });
  const rezMisafirYaz = (i, alan, deger) => setRezForm(f => {
    if (!f) return f;
    const misafirler = (f.misafirler || []).map((m, j) => (j === i ? { ...m, [alan]: deger } : m));
    return { ...f, misafirler };
  });
  const misafirEksik = (m) => !String(m?.ad || "").trim() || !String(m?.soyad || "").trim()
    || (String(m?.ad || "").trim() + " " + String(m?.soyad || "").trim()).length < 3;
  // GIRIS: etkinlik_giris tablosundan (20261202). undefined = okunamadi (hic
  // yazilmaz; "ucretsiz" diye yanlis bilgi verilmez), null = ucretsiz.
  const girisMetni = (ev, kisi = 1) => {
    if (!ev || ev.giris_ucreti === undefined) return null;
    const u = Number(ev.giris_ucreti) || 0;
    const n = Math.max(1, Number(kisi) || 1);
    const ucretli = L("Giriş kişi başı ", "Entry per person ", "Вход с человека ") + para(u)
      + (n > 1 ? " · " + L(n + " kişi ", n + " people ", n + " чел. ") + para(u * n) : "");
    // Uyelere ozel once soylenir (liste ve panel de oyle gosterir).
    if (ev.access_type && ev.access_type !== "open")
      return L("Üyelere özel", "Members only", "Только для участников") + " · "
        + (u > 0 ? ucretli : L("giriş ücretsiz", "free entry", "вход бесплатный"));
    return u > 0 ? ucretli : L("Giriş ücretsiz", "Free entry", "Вход бесплатный");
  };
  // Etkinligin kurallari (secili dilde; yoksa Turkce)
  const rezKural = (ev) => String((lang === "en" && ev?.rules_en) || (lang === "ru" && ev?.rules_ru) || ev?.rules || "").trim();
  const rezDolu = (ev) => ev && ev.capacity != null && Number(ev.approved_count || 0) >= Number(ev.capacity);
  const rezHataMetni = (kod) => ({
    ad: L("Adını yaz", "Enter your name", "Введите имя"),
    telefon: L("Telefon numarası geçerli görünmüyor. Yurt dışı numarayı ülke koduyla yaz (+44…).", "That phone number does not look valid. Include the country code (+44…).", "Номер телефона выглядит неверно. Укажите код страны (+7…)."),
    etkinlik_yok: L("Bu etkinlik artık rezervasyona açık değil.", "This event is no longer open for reservations.", "Бронирование на это событие закрыто."),
    gecti: L("Bu etkinlik artık rezervasyona açık değil.", "This event is no longer open for reservations.", "Бронирование на это событие закрыто."),
    uye_gerekli: L("Bu etkinlik üyelere özel. Üye girişi yap, tekrar dene.", "This event is for members. Sign in and try again.", "Событие только для участников. Войдите и попробуйте снова."),
    guven_dusuk: L("Bu etkinlik için üyelik koşulu sağlanmıyor. Bize yaz, yardımcı olalım.", "Your membership does not meet this event's requirement. Message us and we will help.", "Условия участия не выполнены. Напишите нам — поможем."),
    seviye_yetersiz: L("Bu etkinlik için üyelik koşulu sağlanmıyor. Bize yaz, yardımcı olalım.", "Your membership does not meet this event's requirement. Message us and we will help.", "Условия участия не выполнены. Напишите нам — поможем."),
    dolu: L("Kapasite doldu.", "This event is full.", "Мест больше нет."),
    kural: L("Devam etmek için etkinlik kurallarını onayla.", "Please accept the event rules to continue.", "Чтобы продолжить, примите правила события."),
    zaten: L("Bu numarayla bu etkinlik için zaten bir talep var. Onaylanınca haber vereceğiz.", "There is already a request for this event with this number. We will let you know once it is confirmed.", "На этот номер уже есть заявка на это событие. Сообщим, когда подтвердим."),
    cok_hizli: L("Biraz hızlı gittik — birkaç dakika sonra tekrar dene.", "That was a bit fast — please try again in a few minutes.", "Слишком часто — повторите через несколько минут."),
    misafir: L("Yanındaki her kişinin adını ve soyadını yaz.", "Enter the first and last name of everyone coming with you.", "Укажите имя и фамилию каждого, кто придёт с вами."),
  })[kod] || L("Talep gönderilemedi. Bağlantını kontrol edip tekrar dene.", "Could not send the request. Check your connection and try again.", "Не удалось отправить заявку. Проверьте связь и попробуйте снова.");

  // Rezervasyonlarim: uye kendi taleplerini, misafir telefonundaki kodlarin
  // taleplerini gorur. Liste okunamazsa bolum gosterilmez; form calisir.
  const [rezlerim, setRezlerim] = useState(null);
  const rezlerimOku = async () => {
    if (!ozellik("rezervasyon")) return;
    try {
      const { data, error } = await supabase.rpc("nip_rezervasyonlarim", { p_kodlar: rezKodlari() });
      if (!error) setRezlerim(Array.isArray(data) ? data : []);
    } catch (e) { /* ag hatasi: eski liste ekranda kalir */ }
  };
  // E-postadaki baglanti (?rez=KOD): kod bu telefona eklenir.
  useEffect(() => { rezKodEkle(searchParams.get("rez")); }, []);
  const rezBekleyenVar = !!rezlerim?.some(r => r.durum === "pending");

  const rezGonder = async () => {
    if (!rezForm || rezForm.busy) return;
    const ad = String(rezForm.name || "").trim();
    if (ad.length < 2) { bildir(L("Adını yaz", "Enter your name", "Введите имя")); return; }
    const tel = String(rezForm.phone || "").trim();
    if (tel.replace(/\D/g, "").length < 7) { bildir(L("Telefonunu yaz — onayı oradan ileteceğiz", "Enter your phone — we'll confirm there", "Введите телефон — подтвердим по нему")); return; }
    const kisi = Math.max(1, Math.min(20, Number(rezForm.guest_count) || 1));
    const misafirListe = (rezForm.misafirler || []).slice(0, kisi - 1);
    if (misafirListe.length !== kisi - 1 || misafirListe.some(misafirEksik)) {
      setRezForm(f => f ? ({ ...f, hata: "misafir" }) : f); bildir(rezHataMetni("misafir")); return;
    }
    const misafirler = misafirListe.map(m => (String(m.ad).trim() + " " + String(m.soyad).trim()).replace(/[\s,]+/g, " ").trim());
    const not = String(rezForm.note || "").trim().slice(0, 300) || null;
    if (rezKural(rezForm.ev) && !rezForm.kural) { setRezForm(f => f ? ({ ...f, hata: "kural" }) : f); bildir(rezHataMetni("kural")); return; }
    setRezForm(f => f ? ({ ...f, busy: true, hata: null }) : f);
    let sonuc = null, hataKodu = "baglanti";
    try {
      const { data, error } = await supabase.rpc("nip_rezervasyon_iste", {
        p: { event_id: rezForm.ev.id, ad, telefon: tel, kisi, misafirler, not, kural: !!rezForm.kural, dil: lang, cihaz: getVoterKey() },
      });
      if (!error && data?.ok && data.kod) sonuc = data;
      else if (!error && data?.hata) hataKodu = data.hata;
    } catch (e) { /* hataKodu = baglanti */ }
    if (!sonuc) {
      setRezForm(f => f ? ({ ...f, busy: false, hata: hataKodu }) : f);
      // Misafire "uye girisi yap" kapisi cizilir (bildirim yok). Giris yapmis
      // uyede kapi cizilmez: sebep soylenir (profili onayli degil ya da seviye yetmiyor).
      const girisKapisi = ozellik("uyelik") && !customer && (hataKodu === "uye_gerekli" || hataKodu === "seviye_yetersiz");
      if (!girisKapisi) bildir(rezHataMetni(hataKodu === "uye_gerekli" ? "guven_dusuk" : hataKodu));
      // Etkinlik kapanmis ya da kaynak degismis olabilir: liste yeniden okunur
      if (hataKodu === "etkinlik_yok" || hataKodu === "gecti" || hataKodu === "dolu") etkinlikOku(true);
      return;
    }
    rezKodEkle(sonuc.kod);
    setUyari(null);   // onceki denemenin uyarisi sonuc ekraninin ustunde kalmasin
    setRezForm(f => f ? ({ ...f, busy: false, sonuc: sonuc.kod, bilgi: sonuc, hata: null }) : f);
    rezlerimOku();
  };

  // E-POSTA ILE GIRIS: Google'in "hesabini dogrula" ekranlari musteriyi
  // kaciriyordu. Tek kullanimlik kod ile sifresiz uye olunur; hesap yoksa
  // Supabase kendisi acar, ad+telefon zaten profil ekraninda tamamlanir.
  // Instagram/WhatsApp ic tarayicisinda Google calismaz — orada e-posta esastir.
  const [loginSheet, setLoginSheet] = useState(false);
  const [otpEmail, setOtpEmail] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [otpSent, setOtpSent] = useState(false);
  const [otpBusy, setOtpBusy] = useState(false);
  // KVKK: guncel metin + kayit checkbox + yeniden onay
  const [kvkkDoc, setKvkkDoc] = useState(null);
  const [kvkkOk, setKvkkOk] = useState(false);
  const [kvkkMetinOpen, setKvkkMetinOpen] = useState(false);
  const [kvkkBusy, setKvkkBusy] = useState(false);
  // Onay kutusu isaretlenmeden devam edilmek istendi: kutu kirmizi cerceveyle
  // gosterilir. Kutu ASLA kendiliginden isaretlenmez (acik riza, lib/kvkk.js).
  const [kvkkUyari, setKvkkUyari] = useState(false);
  useEffect(() => { kvkkGuncelGetir(lang).then(d => setKvkkDoc(d)); }, [lang]);
  const needsKvkk = !!(customer && kvkkDoc?.version && kvkkEksikMi(customer, kvkkDoc.version));
  const kvkkHazirla = () => {
    // Metin henuz DB'de yoksa (gocus bekleniyor) girisi kilitleme.
    if (!kvkkDoc?.version) return true;
    if (!kvkkOk) { bildir(t.kvkk_need); setKvkkUyari(true); return false; }
    kvkkPendingKaydet(kvkkDoc.version);
    return true;
  };
  const inAppBrowser = typeof navigator !== "undefined" && /Instagram|FBAN|FBAV|FB_IAB|WhatsApp|Line\//i.test(navigator.userAgent);

  const sendOtp = async () => {
    if (!kvkkHazirla()) return;
    // E-postadaki baglanti yeni sekmede acilabilir: donus bilgisi kayitli kalsin.
    durumYaz({ giris: true, yol: window.location.pathname + window.location.search });
    const email = otpEmail.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { bildir(t.login_bad_email); return; }
    setOtpBusy(true);
    // E-postadaki baglantiya dokunan kisi de basladigi adrese doner; baglanti
    // baska tarayicida acilsa da (lib/girisDonus.js).
    const { error } = await supabase.auth.signInWithOtp({
      email, options: { shouldCreateUser: true, emailRedirectTo: girisDonusAdresi() },
    });
    setOtpBusy(false);
    if (error) {
      // Sunucu ayni adrese 60 sn'de bir kod gonderir (429). Sayac sunucunun
      // soyledigi sureye kurulur: dugme acik kalip ayni hatayi vermesin.
      if (Number(error.status) === 429) {
        const kalan = /after (\d+) seconds?/.exec(error.message || "");
        setOtpBekle(kalan ? Number(kalan[1]) : 60);
        bildir(L("Kod az önce gönderildi. Biraz bekle, sonra yeniden iste.",
                 "A code was just sent. Wait a moment, then ask again.",
                 "Код только что отправлен. Подождите немного и запросите снова."));
        return;
      }
      bildir(errorText(error, lang)); return;
    }
    setOtpSent(true);
    setOtpBekle(60); // yeniden gonderme arasi (sunucunun adres basina siniri)
  };

  // Yeniden gonderme sayaci: kod gelmediyse musteri 60 sn sonra yeniden ister.
  // Eskiden tek yol geri donup adresi bastan yazmakti.
  const [otpBekle, setOtpBekle] = useState(0);
  useEffect(() => {
    if (otpBekle <= 0) return;
    const z = setTimeout(() => setOtpBekle(n => Math.max(0, n - 1)), 1000);
    return () => clearTimeout(z);
  }, [otpBekle]);

  // kodArg: 6. hane yazilinca dogrudan cagrilir (durum henuz guncellenmemistir).
  const dogrulaOtp = async (kodArg) => {
    if (otpBusy) return;
    if (!kvkkHazirla()) return;
    const kod = (typeof kodArg === "string" ? kodArg : otpCode).trim();
    if (kod.length < 6) { bildir(L("Kodun 6 hanesini de yaz", "Enter all 6 digits", "Введите все 6 цифр")); return; }
    setOtpBusy(true);
    const { error } = await supabase.auth.verifyOtp({ email: otpEmail.trim().toLowerCase(), token: kod, type: "email" });
    setOtpBusy(false);
    if (error) { bildir(errorText(error, lang)); return; }
    // Kodla giris sayfa yenilemeden biter: "giristen donuluyor" isareti burada
    // kalkar. Kalmasaydi daha sonra duz /menu acildiginda eski adrese gidilirdi.
    durumYaz({ giris: false });
    // Oturum degisikligini AuthContext yakalar; profil eksikse tamamlama ekrani gelir
    setLoginSheet(false); setOtpSent(false); setOtpCode(""); setKvkkOk(false);
  };

  const kvkkYenidenOnayla = async () => {
    if (!kvkkDoc?.version || kvkkBusy) return;
    if (!kvkkOk) { bildir(t.kvkk_need); setKvkkUyari(true); return; }
    setKvkkBusy(true);
    const { ok, error } = await acceptKvkk(kvkkDoc.version, "reaccept");
    setKvkkBusy(false);
    if (!ok) { bildir(t.pf_error + " " + errorText(error, lang)); return; }
    setKvkkOk(false);
  };

  // Cuzdan: sepette "puanla ode" istegi. Miktara sunucu karar verir (bakiye
  // odeme aninda degisebilir); buradaki rakam yalnizca onizlemedir.
  const [usePoints, setUsePoints] = useState(false);
  // Borcu olan uye puan harcayamaz (20261013_borc_puan.sql); sepette
  // "puanla ode" hic gorunmez, kasa da reddeder.
  const walletBalance = Number(customer?.outstanding_balance || 0) > 0.005 ? 0 : Number(customer?.points || 0);

  const [profileOpen, setProfileOpen] = useState(false);
  const [profileStats, setProfileStats] = useState(null);
  const openProfile = async () => {
    if (!customer) return;
    setProfileOpen(true); setProfileStats(null);
    try {
      const [{ data: cust }, { data: ords }, { data: openOrds }] = await Promise.all([
        // total_spent / visit_count: seviye ve harcama bunlardan; orders RLS
        // gecici olarak bos donse bile cuzdanla tutarli gorunsun.
        supabase.from("customers").select("name, email, avatar_url, points, total_spent, visit_count, outstanding_balance, created_at").eq("id", customer.id).maybeSingle(),
        supabase.from("orders").select("id, total, created_at").eq("customer_id", customer.id).in("status", ["paid", "debt"]).order("created_at", { ascending: false }).limit(200),
        // Acik hesap: kapatilmamis siparisler. Uye bunu gorsun ki kasada
        // "benim siparisim su" diyebilsin — kapanmayan siparis puan da kazandirmaz.
        supabase.from("orders").select("id, total, status, created_at").eq("customer_id", customer.id).in("status", ["open", "sent", "preparing", "ready"]).order("created_at", { ascending: false }).limit(20),
      ]);
      const paid = ords || [];
      const spentFromDb = Number(cust?.total_spent || 0);
      const spentFromOrders = paid.reduce((s, o) => s + Number(o.total || 0), 0);
      // Kaynak onceligi: DB total_spent, sonra okunabilen siparisler.
      // Ikisi de 0 ama cuzdan doluysa (eski kayitlarda total_spent yazilmamis
      // olabiliyor) cuzdandan asgari harcama tahmini: puan * 20 TL.
      let totalSpent = Math.max(spentFromDb, spentFromOrders);
      const cuzdan = Number(cust?.points || customer?.points || 0);
      if (totalSpent <= 0 && cuzdan > 0) totalSpent = cuzdan * PUAN_ORANI;
      const orderCount = Math.max(paid.length, Number(cust?.visit_count || 0));
      let top = [];
      if (paid.length) {
        const { data: its } = await supabase.from("order_items").select("product_name, quantity").in("order_id", paid.slice(0, 100).map(o => o.id));
        const cnt = {};
        (its || []).forEach(i => { cnt[i.product_name] = (cnt[i.product_name] || 0) + Number(i.quantity || 1); });
        top = Object.entries(cnt).sort((a, b) => b[1] - a[1]).slice(0, 3);
      }
      // cust'a total_spent'i ekran hesabina yaz — seviye karti ayni kaynagi kullansin.
      const custView = { ...(cust || customer), total_spent: totalSpent, points: cuzdan };
      setProfileStats({ cust: custView, orders: orderCount, totalSpent, top, last: paid[0]?.created_at || null, open: openOrds || [] });
    } catch {
      setProfileStats({ cust: customer, orders: 0, totalSpent: 0, top: [], last: null, open: [] });
    }
  };
  // Uyeye ozel fiyatlar: { product_id: sabit fiyat (TL) }
  // Yeni kayitlar `price` ile gelir; eski `amount` kayitlari liste fiyatindan dusulur.
  const [memberDiscounts, setMemberDiscounts] = useState({});
  useEffect(() => {
    if (!customer?.id) { setMemberDiscounts({}); return; }
    supabase.from("member_discounts").select("product_id, amount, price")
      .eq("customer_id", customer.id).eq("is_active", true)
      .then(({ data }) => {
        const map = {};
        (data || []).forEach(d => {
          if (d.price != null) map[d.product_id] = Number(d.price);
          else if (Number(d.amount) > 0) map[d.product_id] = { legacyAmount: Number(d.amount) };
        });
        setMemberDiscounts(map);
      });
  }, [customer?.id]);

  // Bir urun icin uyeye ozel fiyat (yoksa null)
  const memberPriceFor = (p, mod = 0) => {
    const v = memberDiscounts[p.id];
    if (v == null) return null;
    if (typeof v === "object") return Math.max(0, Math.round(Number(p.price) + mod - v.legacyAmount));
    return Math.max(0, Math.round(Number(v) + mod));
  };

  // Alt sekmeler + siparis beklerken gezinme
  const [custTab, setCustTab] = useState(() => ((searchParams.get("rez") || searchParams.get("etkinlik")) && ozellik("rezervasyon")) ? "events" : "menu");
  const [browsing, setBrowsing] = useState(false);
  const [feeds, setFeeds] = useState({});         // shopify-feed: events/rides
  // Rezervasyonlarim: Etkinlik sekmesine girince ve uye degisince okunur;
  // onay bekleyen varken 30 sn'de bir tazelenir (onay gelince kart degisir).
  useEffect(() => { if (custTab === "events") rezlerimOku(); }, [custTab, customer?.id]);
  useEffect(() => {
    if (custTab !== "events" || !rezBekleyenVar) return;
    const z = setInterval(rezlerimOku, 30000);
    return () => clearInterval(z);
  }, [custTab, rezBekleyenVar]);
  const [postFeeds, setPostFeeds] = useState({}); // posts: shop(urun)/blog
  // Sekme beslemesi OKUNAMADI: eskiden ag hatasi bos liste gibi yaziliyor,
  // musteri "yakında burada" goruyordu (etkinlik var ama gorunmuyor).
  const [feedHata, setFeedHata] = useState({});   // { events|rides|polls|shop|blog: true }
  const [feedTik, setFeedTik] = useState(0);      // "Tekrar dene"
  const feedBozuk = (k) => setFeedHata(h => ({ ...h, [k]: true }));
  const feedTekrar = (k) => { setFeedHata(h => ({ ...h, [k]: false })); setFeedTik(n => n + 1); };
  // ETKINLIK LISTESI. Kaynak her okumadan once sunucuya sorulur (30 sn
  // onbellek): gecis anahtari acilinca acik duran sayfa da yeni kaynaktan okur.
  // Liste, okundugu kaynak degismedikce yeniden cekilmez. Kaynak bilinmiyorsa
  // (ilk acilis + baglanti yok) "okunamadi / tekrar dene" gosterilir.
  // LIMIT 12 -> 40 (21.09.2026): takvim aralik basina kadar girilince 25
  // aktif etkinlik oldu ve 13'u listede hic gorunmedi — sorgu ilk 12'yi
  // cekiyordu. Sinir tamamen kalkmiyor: liste gelecege dogru buyuyor,
  // telefonda tek seferde 40 satir zaten fazlasiyla yeter.
  const etkinlikKaynak = useRef(null);   // listenin okundugu kaynak (true = yerel); null = liste yok
  const etkinlikTik = useRef(0);
  const etkinlikSira = useRef(0);        // baslayan okumalarin sirasi
  const etkinlikYazilan = useRef(0);     // ekrana YAZILAN son okumanin sirasi
  const etkinlikTeyit = useRef(null);    // kaynak teyit edilemediyse yeniden sorma sayaci
  const etkinlikTeyitN = useRef(0);
  const ucretEksik = useRef(false);     // giris ucretleri son okumada alinamadi: bir dahakinde yeniden dene
  const etkinlikOku = async (zorla = false) => {
    let sira = 0;   // yalniz GERCEKTEN okuyan cagri sira alir (asagida)
    const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10); // TR gunu
    const alanlar = "id,name,subtitle,date,time,genre,access_type,capacity,approved_count,rules,rules_en,rules_ru,note" + (PROFIL === "nip" ? ",poster_thumb,time_end" : "");
    try {
      // Kaynak sunucuya sorulur; zorla ("Tekrar dene" ya da sunucu "etkinlik
      // yok" dedi) ise onbellek kullanilmaz. Soru cevapsiz kalirsa bu cihazda
      // en son bilinen kaynak kullanilir AMA teyitsizdir: gecisten sonra eski
      // kaynagi gosteriyor olabilir (inceleme 18.11). O yuzden bu sekme acikken
      // birkac kez daha sorulur; cevap gelince liste dogru kaynaktan okunur.
      clearTimeout(etkinlikTeyit.current);
      let yerel = await rezYerelOku({ tazeMs: zorla ? 0 : 30000, kesin: true });
      if (yerel === null) {
        yerel = rezYerelSonBilinen();
        if (yerel === null) throw new Error("kaynak bilinmiyor");
        if (etkinlikTeyitN.current < 6) {
          etkinlikTeyitN.current += 1;
          etkinlikTeyit.current = setTimeout(() => etkinlikOku(), 10000);
        }
      } else etkinlikTeyitN.current = 0;
      if (!zorla && etkinlikKaynak.current === yerel && !ucretEksik.current) return;
      // Sira burada alinir: erken donen bir cagri (yukaridaki satir), o sirada
      // suren zorla yenilemenin sonucunu gecersiz kilmasin.
      sira = ++etkinlikSira.current;
      let liste;
      if (yerel) {
        // Yerel: bu veritabanindaki events tablosu (anon yalniz aktif olanlari gorur)
        const { data, error } = await supabase.from("events").select(alanlar)
          .eq("status", "active").gte("date", today)
          .order("date", { ascending: true }).limit(40);
        if (error) throw error;
        liste = data || [];
      } else {
        // Zaman asimli istek: zayif sinyalde sonsuza kadar "yukleniyor" kalmasin
        const r = await zamanAsimiliFetch(RESERVE_URL + "/rest/v1/events?select=" + alanlar + "&status=eq.active&date=gte." + today + "&order=date.asc&limit=40",
          { headers: { apikey: RESERVE_KEY } });
        if (!r.ok) throw new Error("http " + r.status);
        const d = await r.json();
        liste = Array.isArray(d) ? d : [];
      }
      // Ust uste binen okumalar: daha YENI bir okuma ekrana yazildiysa eskisi
      // atilir. Yeni okuma basarisiz olduysa eski (basarili) sonuc yazilir;
      // eskiden "son baslayan" olcu aliniyor, gelen liste atilip hata gosteriliyordu.
      // GIRIS UCRETI (20261202): her iki kaynakta da bu veritabanindan okunur
      // (etkinlik kimligi ayni). Okunamazsa ucret bilgisi yazilmaz (undefined);
      // liste yine gosterilir.
      // Zayif sinyalde liste bu sorgu yuzunden beklemesin: en cok 5 sn.
      let ucretAlindi = !liste.length;
      if (liste.length) {
        try {
          const { data: ucretler, error: ucretHata } = await Promise.race([
            supabase.from("etkinlik_giris").select("event_id, ucret").in("event_id", liste.map(e => e.id).filter(Boolean)),
            new Promise((_, red) => setTimeout(() => red(new Error("zaman asimi")), 5000)),
          ]);
          if (!ucretHata) {
            const m = Object.fromEntries((ucretler || []).map(u => [u.event_id, Number(u.ucret) > 0 ? Number(u.ucret) : null]));
            liste = liste.map(e => ({ ...e, giris_ucreti: m[e.id] ?? null }));
            ucretAlindi = true;
          }
        } catch (_) { /* ucret bilinmiyor: yazilmaz */ }
      }
      if (sira < etkinlikYazilan.current) return;
      etkinlikYazilan.current = sira;
      etkinlikKaynak.current = yerel;
      ucretEksik.current = !ucretAlindi;
      setFeedHata(h => (h.events ? { ...h, events: false } : h));
      setFeeds(f => ({ ...f, events: liste }));
    } catch (e) {
      // Eldeki liste (varsa) ekranda kalir; yoksa "okunamadi / tekrar dene".
      // Daha yeni bir okuma zaten yazildiysa hata gosterilmez.
      if (!sira || sira > etkinlikYazilan.current) feedBozuk("events");
    }
  };
  // WEB SITESI BAGLANTISI (sahip 01.12: "ben siteyi ona entegre edecegim"):
  // /menu?etkinlik=<etkinlik kimligi> Etkinlikler sekmesini acar ve liste
  // gelince o etkinligin rezervasyon formunu acar. Etkinlik listede yoksa
  // (gecmis, kapali, yanlis kimlik) kisa bir uyari cikar; sayfa calisir.
  // Uye girisi bitmeden acilmaz: girisli uyenin adi ve telefonu forma gelsin.
  // Girisden donuste adres sayfa yeniden yuklenmeden ?etkinlik= alir; o da izlenir.
  const etkinlikParam = searchParams.get("etkinlik");
  const etkinlikBaglanti = useRef(etkinlikParam);
  const etkinlikSonParam = useRef(etkinlikParam);
  const [baglantiTik, setBaglantiTik] = useState(0);
  useEffect(() => {
    if (!etkinlikParam || etkinlikParam === etkinlikSonParam.current) return;
    etkinlikSonParam.current = etkinlikParam;
    etkinlikBaglanti.current = etkinlikParam;
    setWelcomeDismissed(true);
    if (ozellik("rezervasyon")) setCustTab("events");
    setBaglantiTik(n => n + 1);
  }, [etkinlikParam]);
  useEffect(() => {
    const id = etkinlikBaglanti.current;
    if (!id || authLoading || !Array.isArray(feeds.events)) return;
    etkinlikBaglanti.current = null;
    const ev = feeds.events.find(e => String(e.id) === String(id).trim());
    if (ev) rezAc(ev);
    else bildir(rezHataMetni("etkinlik_yok"));
  }, [feeds.events, authLoading, baglantiTik]);
  // Sayfa yeniden one gelince (telefon kilidi, sekme degisimi) kaynak yeniden sorulur.
  // Sekmeden cikinca teyit sayaci durur.
  useEffect(() => {
    if (custTab !== "events") return;
    const bak = () => { if (document.visibilityState === "visible") etkinlikOku(); };
    document.addEventListener("visibilitychange", bak);
    return () => { document.removeEventListener("visibilitychange", bak); clearTimeout(etkinlikTeyit.current); etkinlikTeyitN.current = 0; };
  }, [custTab]);
  useEffect(() => {
    const today = new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10); // TR gunu
    if (custTab === "events") etkinlikOku(feedTik !== etkinlikTik.current);
    etkinlikTik.current = feedTik;
    if (custTab === "rides" && !feeds.rides) {
      // BIRLESTIRME ADIM 1 (2026-09-02): surusler artik Order'da. Eskiden
      // RESERVE projesinden fetch ile cekiliyordu; o tablolara hicbir uygulama
      // yazmiyordu, tek okuyan burasiydi — yani zaten Order'a aitti.
      supabase.from("ride_posts")
        .select("title,ride_date,ride_time,pace,distance_km,elevation_m,meet_point,route_url,strava_event_id")
        .gte("ride_date", today).neq("status", "cancelled")
        .order("ride_date", { ascending: true }).limit(12)
        .then(({ data, error }) => error ? feedBozuk("rides") : setFeeds(f => ({ ...f, rides: data || [] })));
    }
    if (custTab === "vote" && !feeds.polls && currentStoreId) loadPolls();
    if ((custTab === "shop" || custTab === "blog") && !postFeeds[custTab]) {
      supabase.from("posts").select("*")
        .eq("kind", custTab === "shop" ? "urun" : "blog").eq("is_active", true)
        .order("sort_order").order("created_at", { ascending: false })
        .then(({ data, error }) => error ? feedBozuk(custTab) : setPostFeeds(f => ({ ...f, [custTab]: data || [] })));
    }
  }, [custTab, currentStoreId, feedTik]);

  // --- Oylama (Vote sekmesi) ---
  const [pollResults, setPollResults] = useState({}); // { pollId: {total, counts, free_count} }
  const [myVotes, setMyVotes] = useState({});         // { pollId: {option_id, free_text} }
  const [freeAnswer, setFreeAnswer] = useState({});   // { pollId: yazilan metin }
  const [voteBusy, setVoteBusy] = useState(null);

  const loadPolls = async () => {
    const nowIso = new Date().toISOString();
    const { data, error } = await supabase.from("polls").select("*")
      .eq("store_id", currentStoreId).eq("is_active", true)
      .lte("starts_at", nowIso).order("sort_order").order("created_at", { ascending: false });
    if (error) { feedBozuk("polls"); return; }
    const list = (data || []).filter(p => !p.ends_at || p.ends_at > nowIso);
    setFeeds(f => ({ ...f, polls: list }));
    const vk = getVoterKey();
    for (const p of list) {
      supabase.rpc("poll_results", { p_poll_id: p.id })
        .then(({ data: r }) => setPollResults(s => ({ ...s, [p.id]: r || {} })));
      supabase.rpc("poll_my_vote", { p_poll_id: p.id, p_voter_key: vk })
        .then(({ data: v }) => { if (v && (v.option_id || v.free_text)) setMyVotes(s => ({ ...s, [p.id]: v })); });
    }
  };

  const sendVote = async (poll, optionId, freeText) => {
    if (voteBusy) return;
    setVoteBusy(poll.id);
    const vk = getVoterKey();
    const { data, error } = await supabase.rpc("poll_vote", {
      p_poll_id: poll.id, p_option_id: optionId || null,
      p_free_text: freeText || null, p_voter_key: vk,
    });
    setVoteBusy(null);
    if (error || data?.error) {
      // data.error sunucunun kendi anlasilir metni; yoksa teknik hatayi cevir
      bildir(L("Oy gönderilemedi: ", "Could not send vote: ", "Не удалось отправить голос: ") + (data?.error || errorText(error, lang)));
      return;
    }
    setMyVotes(s => ({ ...s, [poll.id]: { option_id: optionId || null, free_text: freeText || null } }));
    if (freeText) setFreeAnswer(s => ({ ...s, [poll.id]: "" }));
    const { data: r } = await supabase.rpc("poll_results", { p_poll_id: poll.id });
    setPollResults(s => ({ ...s, [poll.id]: r || {} }));
  };

  const pollQ = (p) => (lang === "en" && p?.question_en) ? p.question_en
                     : (lang === "ru" && p?.question_ru) ? p.question_ru : p?.question;
  const optLabel = (o) => (lang === "en" && o?.en) ? o.en : (lang === "ru" && o?.ru) ? o.ru : o?.tr;

  const pName = (p) => (lang === "en" && p?.name_en) ? p.name_en : (lang === "ru" && p?.name_ru) ? p.name_ru : p?.name;
  const pDesc = (p) => (lang === "en" && p?.description_en) ? p.description_en : (lang === "ru" && p?.description_ru) ? p.description_ru : p?.description;
  const cName = (c) => (lang === "en" && c?.name_en) ? c.name_en : (lang === "ru" && c?.name_ru) ? c.name_ru : c?.name;
  // Inline uc-dil yardimcisi: L(tr, en, ru)
  const L = (trS, enS, ruS) => lang === "en" ? enS : lang === "ru" ? ruS : trS;
  // PARA: binlik ayrac dile gore (tr 1.250 · en 1,250 · ru 1 250). Eskiden
  // "₺34500" yaziyordu; Turkce ayrac Ingilizce okuyana "1 lira 25" gibi gelir.
  const paraDil = lang === "en" ? "en-US" : lang === "ru" ? "ru-RU" : "tr-TR";
  const para = (n) => "₺" + (Number(n) || 0).toLocaleString(paraDil, { maximumFractionDigits: 2 });
  // Sekme beslemesinin durumu: okunamadi -> sebep + tekrar dene; okunuyor ->
  // iskelet satirlar (eskiden yalniz "..." yaziyordu). Veri geldiyse hicbir sey.
  // Hata kutusu yalniz veri YOKKEN: sekmeye donuste yapilan basarili okuma
  // eski hatanin altina liste cizmesin.
  const feedDurum = (k, veri) => (feedHata[k] && veri === undefined) ? (
    <div role="alert" style={{textAlign:"center",padding:"26px 16px",fontSize:14,color:"#101214",lineHeight:1.5}}>
      <div style={{fontWeight:700,marginBottom:4}}>{L("Yüklenemedi","Could not load","Не удалось загрузить")}</div>
      <div style={{fontSize:13,color:"#666666",marginBottom:12}}>{L("İnternet bağlantını kontrol et.","Check your connection.","Проверьте подключение к интернету.")}</div>
      <button onClick={() => feedTekrar(k)}
        style={{minHeight:44,padding:"0 22px",borderRadius:999,background:"#101214",color:"#fff",border:"none",fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
        {L("Tekrar dene","Try again","Повторить")}
      </button>
    </div>
  ) : veri === undefined ? (
    <div aria-busy="true" aria-label={L("Yükleniyor","Loading","Загрузка")} style={{padding:"6px 0"}}>
      {[0, 1, 2].map(i => (
        <div key={i} style={{display:"flex",gap:12,alignItems:"center",padding:"12px 0",borderBottom:"1px solid #F2F2F2"}}>
          <div style={{width:44,height:44,borderRadius:10,background:"#F2F2F2",flexShrink:0}}/>
          <div style={{flex:1,minWidth:0}}>
            <div style={{height:12,borderRadius:6,background:"#F2F2F2",width:(70 - i * 12) + "%",marginBottom:8}}/>
            <div style={{height:10,borderRadius:5,background:"#F6F6F6",width:(45 - i * 6) + "%"}}/>
          </div>
        </div>
      ))}
    </div>
  ) : null;
  // Secenek adi/degeri gosterim cevirisi (kanonik deger degismez, mutfak aynisini gorur)
  const optT = (s) => (OPT_I18N[s] && OPT_I18N[s][lang]) || s;
  // SECENEK <-> URUN STOK BAGI. Bir secenek baska bir urunle ayni maldan
  // yapiliyorsa (Ice Bumble "Nar" = Nar Suyu) grup ayarinda yazilir:
  //   options_config.groups[].stock_links = { "Pomegranate": "<urun kimligi>" }
  // Bagli urun "bugun tukendi" ise ya da menuden kapatildiysa secenek secilemez.
  // Eskiden nar suyu tukenmisken Ice Bumble'da nar secilebiliyordu.
  const secenekTukendi = (group, opt) => {
    const pid = group?.stock_links?.[opt];
    if (!pid) return false;
    const bagli = products.find(x => x.id === pid);
    return !bagli || !!bagli.sold_out_today;
  };
  // Zorunlu bir grubun BUTUN secenekleri tukendiyse urun de siparis edilemez.
  const secenektenTukendi = (p) => !!(p?.has_options && (p.options_config?.groups || []).some(g =>
    g.required && (g.options || []).length > 0 && (g.options || []).every(o => secenekTukendi(g, o))));
  const postTitle = (p) => (lang === "en" && p?.title_en) ? p.title_en : (lang === "ru" && p?.title_ru) ? p.title_ru : p?.title;
  const postBody = (p) => (lang === "en" && p?.body_en) ? p.body_en : (lang === "ru" && p?.body_ru) ? p.body_ru : p?.body;
  const dateLocale = lang === "en" ? "en-GB" : lang === "ru" ? "ru-RU" : "tr-TR";
  const etkinlikSaati = ev => ev.time ? " · " + ev.time + (ev.time_end ? "–" + ev.time_end : "") : "";
  const etkinlikAfisi = ev => PROFIL === "nip" && /^https:\/\/(?:order\.notinparis\.me\/events\/|cdn\.shopify\.com\/s\/files\/1\/0780\/3869\/6229\/files\/)/i.test(ev.poster_thumb || "") ? ev.poster_thumb : null;
  const fmtDay = (d) => { try { return new Date(d + "T12:00:00").toLocaleDateString(dateLocale, { weekday: "short", day: "numeric", month: "short" }); } catch (e) { return d; } };

  const load = async () => {
    setLoading(true);
    setYukHata(false);
    // Kategori + urun ekrana yazildi mi. Yazildiktan SONRAKI bir aksilik (ayar,
    // happy hour hesabi) menuyu kapatmasin: eski davranis korunur.
    let menuKuruldu = false;
    try {
      // 1) Resolve current store: qrToken → cafe_tables.store_id, else URL ?store=slug
      let tab = null;
      let storeId = null;
      if (qrToken) {
        const { data: tt } = await supabase.from("cafe_tables").select("*").eq("qr_token", qrToken).maybeSingle();
        tab = tt || null;
        storeId = tab?.store_id || null;
      }
      if (!storeId) {
        const { data: storeRow } = await supabase.from("stores").select("id").eq("slug", storeSlugParam).maybeSingle();
        storeId = storeRow?.id || null;
      }
      if (!storeId) {
        // Fallback: isletmenin ana magazasi (NIP'te "paris"; lib/stores.js STORE_SLUG)
        const { data: parisRow } = await supabase.from("stores").select("id").eq("slug", STORE_SLUG).maybeSingle();
        storeId = parisRow?.id || null;
      }
      setCurrentStoreId(storeId);
      setTable(tab);
      // Magaza bulunamadi: cevrimdisi acilista uc sorgu da bos doner (supabase-js
      // hata firlatmaz). Bos menu gostermek yerine hata ekranina gec.
      if (!storeId) { setYukHata(true); setLoading(false); return; }

      // 2) Load store-scoped data in parallel
      const [catsRes, prodsRes, {data: appRows}, hhRes, {data: scheduleRules}, {data: hhRules}] = await Promise.all([
        supabase.from("categories").select("*").eq("is_active", true).eq("store_id", storeId).order("sort_order"),
        supabase.from("products").select("*").eq("is_available", true).eq("store_id", storeId).order("sort_order"),
        supabase.from("app_settings").select("key,value").eq("store_id", storeId),
        Promise.resolve({data: null}),
        supabase.from("category_schedule_rules").select("*").eq("is_active", true).eq("store_id", storeId),
        supabase.from("happy_hour_rules").select("*").eq("is_active", true).eq("store_id", storeId),
      ]);
      // Iki ana sorgudan biri hata verdiyse menu cizilmez ("Bu kategoride urun yok" yanlis olurdu).
      if (catsRes.error || prodsRes.error) { setYukHata(true); setLoading(false); return; }
      const cats = catsRes.data, prods = prodsRes.data;
      // Cross-store: paris view also shows doner Kitchen category + its products
      const PARIS_STORE_UUID = "c3c6e0c7-1821-4edd-993d-ad960cfbc452";
      const DONER_STORE_UUID = "c39da530-7f73-4f69-a752-029bf03790b1";
      // staff_only kategoriler (Magaza: tisort, seramik...) musteri menusunde gizli — yalniz kasadan eklenir
      const custCats = (cats || []).filter(c => !c.staff_only);
      const staffOnlyCatIds = new Set((cats || []).filter(c => c.staff_only).map(c => c.id));
      const finalCats = [...custCats];
      const finalProds = [...(prods || []).filter(p => !staffOnlyCatIds.has(p.category_id))];
      if (storeId === PARIS_STORE_UUID) {
        // Doner'in Paris menusunde de gorunecek kategorileri BAYRAKLA secilir.
        // Onceden kategori adina bakiliyordu; ad degisince (Kitchen -> Brunch)
        // mutfak sekmesi sessizce kaybolmustu. Ad artik hicbir yerde kural degil.
        const { data: kCats } = await supabase.from("categories").select("*")
          .eq("is_active", true).eq("store_id", DONER_STORE_UUID).eq("show_in_paris_menu", true);
        if (kCats && kCats.length > 0) {
          finalCats.push(...kCats);
          const { data: kProds } = await supabase.from("products").select("*")
            .eq("is_available", true).eq("store_id", DONER_STORE_UUID)
            .in("category_id", kCats.map(c => c.id)).order("sort_order");
          finalProds.push(...(kProds || []));
        }
        finalCats.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
        // Iki magazanin urunleri ust uste eklendi; her liste kendi icinde
        // siraliydi ama birlesince sira bozuluyor. Brunch gibi karisik
        // kategorilerde (Kruvasan Paris, Menemen doner) menu sirasi sasiyordu.
        finalProds.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0));
      }
      const finalCatsFiltered = finalCats;
      // Apply category schedule rules (hide categories during certain time windows)
      const now = new Date();
      const dayOfWeek = now.getDay() === 0 ? 7 : now.getDay(); // kurallar 1=Pzt..7=Paz saklanir
      const minutes = now.getHours() * 60 + now.getMinutes();
      const hiddenCatIds = new Set();
      const hiddenProdIds = new Set();
      const fadedProdInfoLocal = {};
      (scheduleRules || []).forEach(rule => {
        if (!rule.days_of_week?.includes(dayOfWeek)) return;
        const [sh, sm] = rule.start_time.split(":").map(Number);
        const [eh, em] = rule.end_time.split(":").map(Number);
        const startMin = sh * 60 + sm;
        const endMin = eh * 60 + em;
        let inRange;
        if (startMin <= endMin) {
          inRange = minutes >= startMin && minutes < endMin;
        } else {
          inRange = minutes >= startMin || minutes < endMin;
        }
        if (inRange) {
          Object.keys(rule.category_overrides || {}).forEach(cid => hiddenCatIds.add(cid));
          Object.keys(rule.product_overrides || {}).forEach(pid => { hiddenProdIds.add(pid); fadedProdInfoLocal[pid] = { start: rule.start_time, end: rule.end_time }; });
        }
      });
      const finalCatsAfterSchedule = finalCatsFiltered.filter(c => !hiddenCatIds.has(c.id));
      setCategories(finalCatsAfterSchedule);
      setProducts(finalProds);
      setFadedProdInfo(fadedProdInfoLocal);
      menuKuruldu = true;

      // 3) Convert app_settings rows → flat object {key1: value1, key2: value2}
      const settingsObj = {};
      (appRows || []).forEach(row => { settingsObj[row.key] = row.value; });
      setSettings(settingsObj);

      if (hhRes && hhRes.data && hhRes.data[0]) setHh(hhRes.data[0]);
      // Happy hour fiyatlari: kasa ile ayni hesap (src/lib/happyHour.js)
      setHhProductPrices(happyHourPrices(finalProds, hhRules, new Date()));
      setHhKurallar(hhRules || []);
      // Ilk sekme: alt kategori degil, ust kategori secilir. MUTFAK ONCE
      // (sahip 01.12): mutfakta su an siparis edilebilir urun varsa menu
      // Mutfak sekmesiyle acilir; mutfak kapaliysa bir sonraki ust sekmeyle.
      if (!selectedCat) {
        const ustler = finalCatsAfterSchedule.filter(c => !c.parent_id && !c.show_in_shop);
        const mutfakId = mutfakUstKimligi(finalCatsAfterSchedule.filter(c => !c.show_in_shop));
        const acik = mutfakAcikMi(mutfakId, finalCatsAfterSchedule, finalProds, hiddenProdIds, new Date());
        const ilk = ilkSekme(ustler, mutfakId, acik);
        if (ilk) setSelectedCat(ilk);
      }
    } catch (e) { console.error("Menu load error", e); if (!menuKuruldu) setYukHata(true); }
    setLoading(false);
  };

  useEffect(() => { load(); }, [qrToken, storeSlugParam]);

  // Takip edilen siparisin sunucu durumu: odendi mi, uyeye bagli mi, kac
  // puan kazandirdi, uyelige baglanabilir mi (20261013_qr_uyelik.sql).
  const [siparisDurum, setSiparisDurum] = useState(null);
  const [bagliPuan, setBagliPuan] = useState(null);   // sahiplenince: odeyince kac puan
  // Bu sipariste en az bir kez urun goruldu mu (personel hepsini kaldirirsa
  // "iptal" sayilir; yeni acilmis bos hesap ile karismasin).
  const urunGoruldu = useRef(false);
  // BOS HESAP iptal DEGILDIR. Kasiyer urunleri baska hesaba tasiyinca ya da
  // yanlis urunu silip dogrusunu eklerken hesap bir sure bos kalir; eskiden
  // 3 saniyelik ilk bos yoklamada "Sipariş iptal edildi" yaziyordu, icecek
  // hazirlanirken. Simdi: hesap ~30 sn boyunca bos kalirsa notr "kasaya sor"
  // ekrani ("bos"); urun geri gelirse ekran kendiliginden toparlanir.
  const bosSayac = useRef(0);
  const bosGeri = useRef(false);   // sayfa yenilendi: "bos" asamasi geri kuruluyor
  const BOS_ESIK = 10;             // art arda bos yoklama (3 sn arayla)
  useEffect(() => {
    setSiparisDurum(null); setBagliPuan(null);
    urunGoruldu.current = bosGeri.current;
    bosSayac.current = bosGeri.current ? BOS_ESIK : 0;
    bosGeri.current = false;
  }, [successOrderId]);

  useEffect(() => {
    if (!successOrderId) return;
    let stopped = false;
    const checkStatus = async () => {
      if (stopped) return;
      // Misafir siparis listesini okuyamaz (gizlilik) — durum RPC ile sorulur
      const { data: st } = await supabase.rpc("order_public_status", { p_order_id: successOrderId });
      if (!st) return;
      // IPTAL: personel hesabi iptal ederse ekran eskiden 12 saat
      // "Hazırlanıyor"da kaliyordu; musteri gelmeyecek siparisi bekliyordu.
      if (st.status === "cancelled") {
        setOrderStage(prev => {
          if (prev === "cancelled") return prev;
          setBrowsing(false); // sekmelerde geziyorsa haberi gorsun
          return "cancelled";
        });
        return;
      }
      if (!st.item_count) {
        // Hic urun gorulmediyse yeni acilmis hesaptir: bekle.
        if (!urunGoruldu.current) return;
        bosSayac.current += 1;
        if (bosSayac.current >= BOS_ESIK) {
          setOrderStage(prev => {
            if (prev === "bos" || prev === "cancelled") return prev;
            setBrowsing(false);
            return "bos";
          });
        }
        return;
      }
      urunGoruldu.current = true;
      bosSayac.current = 0;
      // Urun geri geldi: "bos" ekrani kalkar, asagidaki kurallar asamayi yazar.
      setOrderStage(prev => prev === "bos" ? "pending" : prev);
      // 3 saniyede bir ayni cevap gelir: degismediyse eski nesne kalsin ki
      // 2900 satirlik bilesen bosuna yeniden cizilmesin.
      setSiparisDurum(prev => (prev && JSON.stringify(prev) === JSON.stringify(st)) ? prev : st);
      // Kasada odendiyse ekran "Hazirlaniyor"da kalmasin: odendi + afiyet olsun.
      if (st.status === "paid") {
        setOrderPaid(true);
        setOrderStage(prev => prev === "served" ? prev : "served");
        return;
      }
      const allServed = !!st.all_served;
      const anyReady = !!st.any_ready;
      if (allServed) {
        setOrderStage(prev => prev === "served" ? prev : "served");
      } else if (anyReady) {
        setOrderStage(prev => {
          if (prev === "ready" || prev === "served") return prev;
          playDing(); vibrate();
          showBrowserNotification(t.notif_title, t.notif_body);
          setBrowsing(false); // sekmelerde geziyorsa buyuk HAZIR ekranina don
          return "ready";
        });
      }
    };
    checkStatus();
    const poller = setInterval(checkStatus, 3000);
    const ch = supabase
      .channel("customer-order-" + successOrderId)
      .on("postgres_changes", {event:"*", schema:"public", table:"order_items", filter:"order_id=eq." + successOrderId}, checkStatus)
      .subscribe();
    return () => { stopped = true; clearInterval(poller); supabase.removeChannel(ch); };
  }, [successOrderId, lang]);

  // Girisle donus: Google /menu'ye doner. Kayitli adres masaliysa ya da magaza
  // secimi tasiyorsa (/menu?store=…, basili genel QR) oraya git. Eskiden yalniz
  // masa adresi geri kuruluyordu: genel QR'dan gelen kisi giristen sonra duz
  // /menu'ye dusuyor, sepeti ve takip ettigi siparis geri gelmiyordu (adres
  // tutmadigi icin); doner menusundeyken giris yapan kafe menusune donuyordu.
  // Adreste baska bir sorgu varsa (?rez=…, ?pay=…) dokunulmaz. Giris basarisiz
  // bittiyse Supabase adrese kendi hata alanlarini ekler; onlar "baska sorgu"
  // sayilmaz (vazgecen kisi de kaldigi yere doner).
  useEffect(() => {
    const d = durumOku();
    const q = new URLSearchParams(window.location.search);
    ["error", "error_code", "error_description"].forEach(k => q.delete(k));
    if (d.giris && window.location.pathname === "/menu" && !q.toString() && typeof d.yol === "string"
        && (d.yol.startsWith("/menu/") || d.yol.startsWith("/menu?"))) {
      navigate(d.yol, { replace: true });
    }
  }, []);

  // Urunler gelince sepeti, notu ve takip edilen siparisi geri kur. Ayni
  // adres (ayni masa) degilse sepet kurulmaz: baska masanin QR'i okutuldu.
  const durumHazir = useRef(false);
  useEffect(() => {
    if (durumHazir.current || loading || !products.length) return;
    const d = durumOku();
    const burasi = window.location.pathname + window.location.search;
    if (d.yol === burasi) {
      if (Array.isArray(d.sepet) && d.sepet.length && Date.now() - (d.sepetTs || 0) < SEPET_SURE) {
        const geri = d.sepet
          .map(x => ({ product: products.find(p => p.id === x.pid), quantity: Number(x.quantity) || 0,
                       options: x.options || null, note: x.note || null, takeaway: !!x.takeaway }))
          .filter(c => c.product && c.quantity > 0);
        if (geri.length) setCart(geri);
        if (d.not) setOrderNote(d.not);
      }
      if (d.siparis && Date.now() - (d.siparisTs || 0) < SIPARIS_SURE) {
        setSuccessOrderId(d.siparis);
        // HAZIR asamasi geri kurulur ki zil yeniden calmasin ve musteri
        // menudeyse menude kalsin (eskiden buyuk HAZIR ekranina kilitleniyordu).
        if (d.asama === "ready") setOrderStage("ready");
        else if (d.asama === "bos") { bosGeri.current = true; setOrderStage("bos"); }
        if (d.gozat) setBrowsing(true);
      }
    }
    if (d.giris) durumYaz({ giris: false });
    durumHazir.current = true;
  }, [loading, products]);

  // Her degisiklikte kaydet (geri yukleme bitmeden yazma: bos sepet eskisini ezmesin).
  // Biten siparis (servis edildi ya da odendi) saklanmaz: menu yeniden
  // acilinca eski "Afiyet olsun" ekrani gelmesin. Asama ve "menude geziyor"
  // da saklanir.
  useEffect(() => {
    if (!durumHazir.current) return;
    const d = durumOku();
    const takip = successOrderId && orderStage !== "served" && orderStage !== "cancelled" ? successOrderId : null;
    durumYaz({
      yol: window.location.pathname + window.location.search,
      sepet: cart.map(c => ({ pid: c.product?.id, quantity: c.quantity, options: c.options || null,
                              note: c.note || null, takeaway: !!c.takeaway })),
      sepetTs: Date.now(),
      not: orderNote,
      siparis: takip,
      siparisTs: takip ? (d.siparis === takip ? d.siparisTs : Date.now()) : null,
      asama: takip ? orderStage : null,
      gozat: takip ? browsing : false,
    });
  }, [cart, orderNote, successOrderId, orderStage, browsing]);

  // Giris yapan uye: takip edilen misafir QR siparisini uyeligine baglar.
  // Puan odeme aninda yazilir. Kosul tutmazsa sessiz gecer (sunucu kurali).
  const sahiplenDenendi = useRef(null);
  useEffect(() => {
    if (!customer || !kvkkDoc?.version || needsKvkk || !successOrderId || !siparisDurum?.sahiplenebilir) return;
    // Anahtarda onay surumu var: KVKK onayi sonradan verilirse yeniden denenir.
    const anahtar = successOrderId + ":" + (customer.kvkk_version || "");
    if (sahiplenDenendi.current === anahtar) return;
    sahiplenDenendi.current = anahtar;
    supabase.rpc("nip_qr_siparis_sahiplen", { p_order_id: successOrderId }).then(({ data, error }) => {
      if (error) return;
      setBagliPuan(Number(data?.puan) || 0);
      setSiparisDurum(d => d ? { ...d, uye: true, sahiplenebilir: false } : d);
    });
  }, [customer?.id, customer?.kvkk_version, kvkkDoc?.version, needsKvkk, successOrderId, siparisDurum?.sahiplenebilir]);

  // Uye olmayan musteriyi giris penceresine goturur; donuste sepet ve siparis
  // geri kurulur. Takip ekranindaysa once menuye gecer (pencere orada).
  const uyeOlAc = () => {
    durumYaz({ yol: window.location.pathname + window.location.search });
    setCheckoutOpen(false);
    if (successOrderId) setBrowsing(true);
    setLoginSheet(true);
  };

  const unlockAudio = async () => {
    if (audioUnlockedRef.current) return;
    try {
      const ctx = getAudioCtx();
      if (ctx && ctx.state === "suspended") await ctx.resume();
      if (ctx) {
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        g.gain.value = 0.001;
        o.connect(g); g.connect(ctx.destination);
        o.start(); o.stop(ctx.currentTime + 0.02);
      }
      audioUnlockedRef.current = true;
    } catch (e) {}
  };

  const askNotifPermissionSync = () => {
    if (typeof Notification === "undefined") return;
    if (Notification.permission !== "default") { setNotifState(Notification.permission); return; }
    try {
      const maybe = Notification.requestPermission((perm) => setNotifState(perm));
      if (maybe && typeof maybe.then === "function") maybe.then(p => setNotifState(p));
    } catch (e) {}
  };

  // Menude gorunen tum kategoriler (ust + alt).
  // Parti gecesi: icinde parti urunu OLMAYAN kategori hic gosterilmez. Aksi
  // halde musteri "Kahveler"e dokunup bos ekran gorurdu — sert filtre yalniz
  // urun listesine uygulanip kategori serisi oldugu gibi kalirsa olan bu.
  // Alt kategorisi olan ust kategoriler de korunur (kendi urunu olmayabilir).
  const menuCategories = useMemo(() => {
    const gorunur = categories.filter(c => !c.show_in_shop); // raf urunleri Shop sekmesinde
    if (!partyMode) return gorunur;
    const doluId = new Set(products.filter(p => p.show_in_party_menu).map(p => p.category_id));
    const ustler = new Set(
      gorunur.filter(c => c.parent_id && doluId.has(c.id)).map(c => c.parent_id));
    return gorunur.filter(c => doluId.has(c.id) || ustler.has(c.id));
  }, [categories, products, partyMode]);

  // SIPARIS SAATI: kategorinin available_from/until araligi. Kategori GIZLENMEZ —
  // menu her saat okunabilir; saat disinda urunler silik gorunur ve "+" calismaz.
  // (Tamamen gizlemek icin Kategori Zamanlama kurallari var, o ayri bir sey.)
  const catById = useMemo(() => {
    const m = {};
    for (const c of categories) m[c.id] = c;
    return m;
  }, [categories]);
  const orderWindow = (catId) => {
    const c = catById[catId];
    return (c?.available_from && c?.available_until) ? { from: c.available_from, until: c.available_until } : null;
  };
  const hhmm = (s) => String(s || "").slice(0, 5);
  const windowText = (w) => w ? `${hhmm(w.from)} – ${hhmm(w.until)}` : "";
  const closedNow = (catId) => {
    const w = orderWindow(catId);
    return w ? !isInRange(now, w.from, w.until) : false;
  };

  // Bir urun su an sepete eklenebilir mi? Iki sebeple hayir olabilir:
  // kategorisinin siparis saati disindayiz ya da zamanlama kurali onu soldurmus.
  // Eskiden solmus urunun "+" butonu yine calisiyordu — mutfak kapaliyken
  // siparis gecebiliyordu.
  const blockedInfo = (p) => {
    const w = orderWindow(p.category_id);
    if (w && !isInRange(now, w.from, w.until)) return { start: w.from, end: w.until, window: true };
    const f = fadedProdInfo[p.id];
    return f ? { ...f, window: false } : null;
  };

  // Ust sekmeler: parent_id bos olanlar. Ust kategorisi bu listede olmayan bir
  // alt kategori de sekme olur — aksi halde hicbir yerde gorunmezdi. (Doner
  // menusunde "Yiyecekler"in ust kategorisi Paris'te; oradan bakinca yetim kalir.)
  // MUTFAK ONCE (sahip 01.12): mutfak sekmesi en basta (yalniz musteri menusu).
  const visibleCategories = useMemo(() => {
    const ids = new Set(menuCategories.map(c => c.id));
    const ustler = menuCategories.filter(c => !c.parent_id || !ids.has(c.parent_id));
    return mutfakOneAl(ustler, mutfakUstKimligi(menuCategories));
  }, [menuCategories]);

  // SECILI SEKME GORUNUR OLMALI. Parti acilinca icinde parti urunu olmayan
  // sekmeler kalkar; menu o sirada (ya da acilista, "mutfak once" kurali
  // yuzunden) kalkan bir sekmede duruyorsa musteri bos sayfa ("Bu kategoride
  // ürün yok") goruyordu. Secili sekme listede yoksa ilk gorunen sekmeye gec.
  useEffect(() => {
    if (visibleCategories.length && !visibleCategories.some(c => c.id === selectedCat)) setSelectedCat(visibleCategories[0].id);
  }, [visibleCategories, selectedCat]);

  // Ust kategori -> alt kategorileri (sort_order'a gore)
  const subCatsByParent = useMemo(() => {
    const m = {};
    const ids = new Set(menuCategories.map(c => c.id));
    for (const c of menuCategories) {
      if (!c.parent_id || !ids.has(c.parent_id)) continue; // yetimler sekme oldu
      (m[c.parent_id] = m[c.parent_id] || []).push(c);
    }
    Object.values(m).forEach(list => list.sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0)));
    return m;
  }, [menuCategories]);

  // Shop sekmesi: raf/marka kategorileri ve urunleri (siparis edilebilir vitrin)
  // Siralama sort_order, esitlikte ada gore. Kafenin kendi markasi "Not in Paris"
  // en ustte olsun diye sort_order'i 95 (digerleri 100+); esit birakilirsa ad
  // siralamasi Murphy'yi one aliyordu.
  const shopCats = useMemo(() =>
    categories.filter(c => c.show_in_shop)
      .sort((a, b) => (a.sort_order || 0) - (b.sort_order || 0) || String(a.name).localeCompare(String(b.name), "tr")),
    [categories]);
  const shopCatIds = useMemo(() => new Set(shopCats.map(c => c.id)), [shopCats]);
  // Marka kutusunda acik olan alt grup: { kategori_id: "Şapkalar" | "__diger" | null }
  const [openGroup, setOpenGroup] = useState({});

  // Tukenen urunde "haber ver". Eskiden urun sadece soluklasiyordu; musteri
  // sessizce kayboluyor, o urune talep oldugunu kimse ogrenmiyordu.
  const [haberVerilen, setHaberVerilen] = useState({});
  const haberVer = async (p) => {
    if (haberVerilen[p.id]) return;
    setHaberVerilen(s => ({ ...s, [p.id]: true }));   // once ekranda onayla
    const { error } = await supabase.from("restock_requests").insert({
      product_id: p.id,
      store_id: p.store_id || currentStoreId,
      customer_id: customer?.id || null,
    });
    if (error) {
      setHaberVerilen(s => ({ ...s, [p.id]: false }));
      bildir(L("Kaydedilemedi, tekrar dener misin?","Could not save, try again?","Не удалось сохранить, попробуйте ещё раз"));
    }
  };
  const gLabel = (g) => (GROUP_I18N[g] && GROUP_I18N[g][lang]) || g;
  // Grup secilmemisse hicbir urun gosterilmez (once grup secilir); gruplu urun
  // yoksa tum urunler dogrudan listelenir — eski davranis korunur.
  const visibleShopProds = (sc, prods) => {
    const hasGroups = prods.some(p => p.shop_group);
    if (!hasGroups) return prods;
    const open = openGroup[sc.id];
    if (!open) return [];
    if (open === "__diger") return prods.filter(p => !p.shop_group);
    return prods.filter(p => p.shop_group === open);
  };
  const shopProductsByCat = useMemo(() => {
    const m = {};
    for (const p of products) {
      if (shopCatIds.has(p.category_id)) (m[p.category_id] = m[p.category_id] || []).push(p);
    }
    return m;
  }, [products, shopCatIds]);

  // Secili ust kategorinin altinda hangi alt kategori acik: null = Tumu,
  // "__diger" = alt kategorisi olmayip dogrudan ust kategoride duran urunler.
  const [selectedSub, setSelectedSub] = useState(null);
  useEffect(() => { setSelectedSub(null); }, [selectedCat]);

  const activeSubs = subCatsByParent[selectedCat] || [];

  // Listede asagidayken kategori degistiren musteri yeni listenin ortasina
  // dusuyordu. Liste basi yapiskan basligin hemen altina gelir; zaten
  // yukaridaysa sayfa oynatilmaz. Olcum cizimden SONRA (baslik yuksekligi
  // alt kategori satiriyla degisir).
  const listeBasina = () => requestAnimationFrame(() => {
    if (!listeRef.current || !basRef.current) return;
    const y = listeRef.current.getBoundingClientRect().top + window.scrollY - basRef.current.offsetHeight;
    if (window.scrollY > y) window.scrollTo(0, Math.max(0, y));
  });
  const katSec = (id, el) => {
    setSelectedCat(id);
    // Secilen cip satirin ortasina gelsin. scrollIntoView yerine satirin kendi
    // kaydirmasi: eski iOS'ta secenekli scrollIntoView sayfayi da oynatiyor.
    const satir = el?.parentElement;
    if (satir) satir.scrollLeft += el.getBoundingClientRect().left - satir.getBoundingClientRect().left - (satir.clientWidth - el.offsetWidth) / 2;
    listeBasina();
  };

  // Menude urun arama. Uzun listede aranan seyi bulmak icin kategorileri tek tek
  // gezmek gerekiyordu; arama yazilinca kategori/alt kategori secimi devre disi
  // kalir ve TUM menude aranir.
  const [menuSearch, setMenuSearch] = useState("");
  // Turkce duyarli sadelestirme: "Şapka" ile "sapka" ayni sayilsin.
  const sadelestir = (s) => (s || "").toLocaleLowerCase("tr-TR")
    .replace(/ç/g, "c").replace(/ğ/g, "g").replace(/ı/g, "i")
    .replace(/ö/g, "o").replace(/ş/g, "s").replace(/ü/g, "u")
    .replace(/â/g, "a").replace(/î/g, "i").replace(/û/g, "u")
    .replace(/\s+/g, " ").trim();
  const aramaTerimi = sadelestir(menuSearch);
  // Ust kategoride dogrudan duran urun var mi (Kakao, Sahlep gibi)
  const hasDirect = useMemo(
    () => activeSubs.length > 0 && products.some(p => p.category_id === selectedCat),
    [products, selectedCat, activeSubs.length]);

  // Urunler bolum bolum: [{ key, title, items }]. Alt kategori secilmisse tek
  // bolum (basliksiz), "Tumu" ise her alt kategori kendi basligiyla listelenir.
  const productSections = useMemo(() => {
    // SERT FILTRE. Eskiden burada bir taviz vardi: "bu kategoride hic isaretli
    // urun yoksa hepsini goster" (only.length > 0 ? only : list). O taviz,
    // sahibin acik istegiyle celisiyordu — "normal menu gozukmesin" — cunku
    // isaretlenmemis her kategori parti gecesi oldugu gibi aciliyordu.
    // Menunun tamamen bosalma riski SUNUCUDA kapali: nip_parti_ac, satista
    // isaretli urun yoksa partiyi acmayi reddediyor.
    const party = (list) => partyMode ? list.filter(p => p.show_in_party_menu) : list;
    const inCat = (id) => party(products.filter(p => p.category_id === id));

    // hours: bolum basliginin altinda gorunen siparis saati araligi
    const sec = (key, title, catId, items) => ({ key, title, items, hours: windowText(orderWindow(catId)) });

    // Arama yaziliyken kategori secimi gecersiz — tum menude tek liste.
    if (aramaTerimi) {
      // Uc dilde ad ve aciklama taranir: RU arayuzde "latte" yazan da bulsun.
      const alanlar = (p) => [p.name, p.name_en, p.name_ru, p.description, p.description_en, p.description_ru];
      const eslesen = party(products).filter(p =>
        alanlar(p).some(x => sadelestir(x).includes(aramaTerimi)) ||
        String(p.barkod || "").includes(aramaTerimi));
      return [sec("__arama", null, selectedCat, eslesen)];
    }

    if (activeSubs.length === 0) return [sec(selectedCat, null, selectedCat, inCat(selectedCat))];
    if (selectedSub === "__diger") return [sec("__diger", null, selectedCat, inCat(selectedCat))];
    if (selectedSub) {
      const sc = activeSubs.find(c => c.id === selectedSub);
      return [sec(selectedSub, null, selectedSub, sc ? inCat(sc.id) : [])];
    }
    const secs = activeSubs.map(sc => sec(sc.id, cName(sc), sc.id, inCat(sc.id)));
    if (hasDirect) secs.push(sec("__diger", t.other_group, selectedCat, inCat(selectedCat)));
    return secs.filter(s => s.items.length > 0);
  }, [products, selectedCat, selectedSub, partyMode, activeSubs, hasDirect, lang, categories, now, aramaTerimi]);

  const visibleProducts = useMemo(
    () => productSections.flatMap(s => s.items),
    [productSections]);

  // HAPPY HOUR VE INDIRIMLER YALNIZ UYELERE (sahip karari 24.10). app_settings
  // hh_sadece_uye = false yazilirsa eski davranis (herkese) doner; yoksa acik.
  // Uye olmayan liste fiyatini oder, urunun altinda "Uye olursan ₺X" gorur.
  const hhSadeceUye = hhSadeceUyeMi(settings?.hh_sadece_uye);
  const uyeMi = !!customer?.id;

  const calcPrice = (p, options, uyeGibi = uyeMi) => {
    // Secenek fiyat farki (tek + coklu gruplar) — src/lib/productOptions.js
    const mod = optionMod(p, options);
    const indirimAcik = uyeGibi || !hhSadeceUye;
    // Product-based happy hour: use new price directly
    const basePrice = ((indirimAcik && hhProductPrices[p.id] != null) ? Number(hhProductPrices[p.id]) : Number(p.price)) + mod;
    let pct = 0;
    if (indirimAcik) {
      if (hh && (hh.category_ids?.length === 0 || hh.category_ids?.includes(p.category_id))) pct = Number(hh.discount_pct) || 0;
      if (Number(p.instant_discount_pct||0) > pct) pct = Number(p.instant_discount_pct);
    }
    let final = Math.round(basePrice * (100 - pct) / 100);
    // Uye fiyati: kampanya ile karsilastirilir, musteri DUSUK olani oder
    const mp = memberPriceFor(p, mod);
    if (mp != null) final = Math.min(final, mp);
    return final;
  };
  // Bu urunun fiyati SU AN happy hour ile mi dustu (musteriye uygulanan halde).
  const hhUygulandi = (p) => (uyeMi || !hhSadeceUye) && hhProductPrices[p.id] != null
    && Number(hhProductPrices[p.id]) < Number(p.price);
  const hhVar = Object.keys(hhProductPrices).some(id => hhProductPrices[id] != null);
  // Uye olmayanin gorecegi "uye olursan" fiyati: indirimler acikmis gibi hesap.
  const uyeOlursaFiyat = (p, options) => (!uyeMi && hhSadeceUye) ? calcPrice(p, options, true) : null;
  // Pencerenin ne zaman oldugu, uc dilde. TUM GUN kurali (00:00–23:59) saat
  // yerine "tüm gün" yazar: "Üyelere özel · Pazar tüm gün ₺150" (sahip 12.11).
  const hhZaman = (pl) => {
    const bugun = pl.gun === 0 || pl.aktif;
    const gunAdi = bugun || pl.gun === 1 ? null
      : new Date(Date.now() + pl.gun * 86400000).toLocaleDateString(paraDil, { weekday: "long" });
    if (pl.tumGun) {
      return L(`${bugun ? "bugün" : gunAdi || "yarın"} tüm gün`,
               `${bugun ? "today" : gunAdi || "tomorrow"}, all day ·`,
               `${bugun ? "сегодня" : gunAdi || "завтра"}, весь день ·`);
    }
    const gun = bugun ? "" : (gunAdi || L("yarın", "tomorrow", "завтра")) + " ";
    return L(`${gun}${pl.bas}–${pl.bit} arası`, `${gun}${pl.bas}–${pl.bit} ·`, `${gun}${pl.bas}–${pl.bit} ·`);
  };
  // UYELIK CAGRISI (sahip 12.11): uye olmayan, happy hour urununun altinda uye
  // fiyatini ve saatini HER ZAMAN gorur — saat disinda da. "Üyelere özel ·
  // 21:00–09:00 arası ₺200"; pencere baska gundeyse gun adi da yazilir.
  // Doner: { fiyat, yazi } ya da null (gosterilecek bir sey yok).
  const uyeCagrisi = (p, fp) => {
    if (uyeMi || !hhSadeceUye) return null;
    const simdi = uyeOlursaFiyat(p);          // su an uye olsa odeyecegi
    const pl = hhPlan[p.id];
    const yaz = (fiyat) => ({ fiyat, yazi: L(`Üyelere özel · ${hhZaman(pl)} ${para(fiyat)}`,
                                             `Members only · ${hhZaman(pl)} ${para(fiyat)} — join`,
                                             `Только для участников · ${hhZaman(pl)} ${para(fiyat)} — вступить`) });
    if (simdi != null && simdi < fp) {
      // Indirim su an acik. Nedeni happy hour ise saatini de yaz.
      if (pl?.aktif && hhProductPrices[p.id] != null) return yaz(simdi);
      return { fiyat: simdi, yazi: L(`Üye olursan ${para(simdi)}`, `Members pay ${para(simdi)} — join`, `Для участников ${para(simdi)} — вступить`) };
    }
    if (!pl) return null;
    // Siradaki pencere: kasadaki hesapla ayni (happy hour fiyati + anlik indirim).
    const f = Math.round(pl.fiyat * (100 - (Number(p.instant_discount_pct) || 0)) / 100);
    if (!(f < fp)) return null;
    return yaz(f);
  };
  // UYENIN GORDUGU SATIR (sahip 26.11: "birada yazdigi gibi alt aciklamada
  // yazsin; uye fiyati yazsin, happy hour yazmasin"). Uye indirimli fiyati
  // oder; nedenini fiyatin yanindaki "HAPPY HOUR" etiketi degil, alttaki satir
  // soyler: "Üye fiyatı · bugün tüm gün ₺150" / "Üye fiyatı · 09:00–22:00
  // arası ₺200". Uyelere ozel duzende indirimlerin hepsi uye fiyatidir;
  // "happy hour" sozu o duzende hicbir yerde yazmaz. Saat yalniz fiyat su an
  // bir kuraldan geliyorsa yazilir (anlik indirimde saat yoktur).
  // Doner: yazi ya da null. Kisiye ozel fiyat kazandiysa (SANA ÖZEL etiketi)
  // bu satir cikmaz: yazdigi rakam kuralin degil kisinin fiyati olurdu.
  const uyeSatiri = (p, fp) => {
    // Yuvarlanmis liste fiyatiyla karsilastirilir: kurusla girilmis fiyat
    // (180,40) yuvarlaninca indirim sayilmasin.
    if (!uyeMi || !hhSadeceUye || !(fp < Math.round(Number(p.price)))) return null;
    const mp = memberPriceFor(p);
    if (mp != null && mp <= fp) return null;
    const pl = hhPlan[p.id];
    if (hhUygulandi(p) && pl?.aktif) {
      return L(`Üye fiyatı · ${hhZaman(pl)} ${para(fp)}`,
               `Member price · ${hhZaman(pl)} ${para(fp)}`,
               `Цена участника · ${hhZaman(pl)} ${para(fp)}`);
    }
    return L(`Üye fiyatı · ${para(fp)}`, `Member price · ${para(fp)}`, `Цена участника · ${para(fp)}`);
  };
  // BASLIKTAKI ROZET. Uyelere ozel duzende "ÜYE FİYATI" yazar ve menude uye
  // fiyatiyla satilan bir urun varken uyeye cikar: kartlardaki satirla AYNI
  // kosul (uyeSatiri), boylece rozet yanarken en az bir kartta satir vardir.
  // "HAPPY HOUR" yalniz happy hour herkese aciksa (hh_sadece_uye = false)
  // yazar; o duzende eski kural gecerli.
  // Yalniz Menu sekmesinin kategorilerindeki urunler sayilir: Shop rafindaki
  // urun kartinda satir yoktur, rozeti o yakmamali.
  const menuKatId = new Set(menuCategories.map(c => c.id));
  const menudeki = products.filter(p => menuKatId.has(p.category_id) && (!partyMode || p.show_in_party_menu));
  const hhRozet = hhSadeceUye
    ? (uyeMi && menudeki.some(p => uyeSatiri(p, calcPrice(p)) != null) ? t.uye_fiyati : null)
    : (hhVar ? t.happy_hour : null);

  // Ustu cizilecek liste fiyati: yalniz gercekten indirim varsa
  const listPrice = (p, options) => {
    return Math.round(Number(p.price) + optionMod(p, options));
  };

  const cartTotal = useMemo(() => cart.reduce((s, it) => s + calcPrice(it.product, it.options) * it.quantity, 0), [cart, hh, memberDiscounts, hhProductPrices, uyeMi, hhSadeceUye]);
  const cartCount = useMemo(() => cart.reduce((s, it) => s + it.quantity, 0), [cart]);


  // Take away: yalniz takeaway_cup tanimli urunlerde (sicak -> karton, soguk -> pet).
  // Sert alkollerde ve tabakta servis edilenlerde hic gosterilmez.
  const canTakeaway = (p) => p?.takeaway_cup === "hot" || p?.takeaway_cup === "cold";
  const takeawayLines = useMemo(() => cart.filter(c => canTakeaway(c.product)), [cart]);
  const allTakeaway = takeawayLines.length > 0 && takeawayLines.every(c => c.takeaway);
  const toggleTakeaway = (idx) =>
    setCart(prev => prev.map((c, i) => i === idx ? { ...c, takeaway: !c.takeaway } : c));
  const setAllTakeaway = (val) =>
    setCart(prev => prev.map(c => canTakeaway(c.product) ? { ...c, takeaway: val } : c));

  const onProductTap = (p) => {
    unlockAudio();
    if (p.sold_out_today) { bildir(t.sold_out_alert + (p.unavailable_reason || "")); return; }
    if (secenektenTukendi(p)) { bildir(t.sold_out); return; }
    // Saat disinda "+" zaten gorunmuyor; yine de tek kapi olsun
    const blk = blockedInfo(p);
    if (blk) { bildir(`${hhmm(blk.window ? blk.start : blk.end)} – ${hhmm(blk.window ? blk.end : blk.start)} ${t.order_between}`); return; }
    if (p.has_options && p.options_config) {
      setOptModal(p); setOptSelected({}); setOptNote(""); setOptAdet(1); setOptEksik(null);
    } else { addToCart(p, null, null); }
  };

  const addToCart = (product, options, note) => {
    setCart(prev => {
      // prev uzerinde ara: ayni dokunusta art arda eklemede (secenek penceresinde
      // adet 3) render anindaki eski sepete bakilirsa 1'lik 3 AYRI satir olusurdu.
      const idx = prev.findIndex(c =>
        c.product.id === product.id &&
        JSON.stringify(c.options || null) === JSON.stringify(options || null) &&
        (c.note || "") === (note || ""));
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { product, quantity: 1, options: options || null, note: note || null }];
    });
  };

  const updateQty = (idx, delta) => {
    setCart(prev => {
      const next = [...prev];
      const q = next[idx].quantity + delta;
      if (q <= 0) return next.filter((_, i) => i !== idx);
      next[idx] = { ...next[idx], quantity: q };
      return next;
    });
  };

  // Secenek penceresinde adet. Eskiden 2 kadeh icin pencereyi iki kez acmak,
  // her seferinde secenekleri yeniden isaretlemek gerekiyordu.
  const [optAdet, setOptAdet] = useState(1);
  // Zorunlu grup bos birakildi: hangi grup oldugu pencerenin ICINDE gosterilir.
  const [optEksik, setOptEksik] = useState(null);

  const confirmOptions = () => {
    if (!optModal) return;
    const cfg = optModal.options_config || {};
    for (const group of cfg.groups || []) {
      if (group.required && (group.multi?!((optSelected[group.name]||[]).length):!optSelected[group.name])) {
        setOptEksik(group.name);
        document.getElementById("optg-" + group.name)?.scrollIntoView({ block: "center" });
        return;
      }
    }
    for (const group of cfg.groups || []) {
      const secili = [].concat(optSelected[group.name] || []);
      if (secili.some(o => secenekTukendi(group, o))) { setOptEksik(group.name); return; }
    }
    for (let i = 0; i < optAdet; i++) addToCart(optModal, optSelected, optNote.trim() || null);
    setOptModal(null);
  };

  // Online odeme (PayTR iframe) — Ayarlar'dan acilip kapanir
  const [payToken, setPayToken] = useState(null);
  const [payBusy, setPayBusy] = useState(false);
  const [orderPaid, setOrderPaid] = useState(false);
  const onlinePayEnabled = settings && (settings.online_payment_enabled === true || settings.online_payment_enabled === "true");

  const startPay = async () => {
    if (payBusy || !successOrderId) return;
    setPayBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("paytr?action=token", { body: { order_id: successOrderId } });
      if (error) throw new Error(hataMetni(error));
      // Fonksiyonun kendi metni zaten musteri diliyle yazilmis (ornegin
      // "Puanların bu siparişi karşılıyor") — oldugu gibi gosterilir
      if (data?.error) { bildir(data.error); setPayBusy(false); return; }
      setPayToken(data.token);
    } catch (e) { bildir(L("Ödeme başlatılamadı: ", "Payment could not start: ", "Не удалось начать оплату: ") + errorText(e, lang)); }
    setPayBusy(false);
  };

  // Odeme penceresi acikken siparis durumunu izle — PayTR bildirimi 'paid' yapinca kapat
  useEffect(() => {
    if (!payToken || !successOrderId) return;
    const iv = setInterval(async () => {
      const { data } = await supabase.rpc("order_public_status", { p_order_id: successOrderId });
      if (data?.status === "paid") { setOrderPaid(true); setPayToken(null); }
    }, 4000);
    return () => clearInterval(iv);
  }, [payToken, successOrderId]);

  // Siparise ozel push aboneligi: hazir olunca kilitli telefona da bildirim gider.
  // iPhone'da yalnizca ana ekrana eklenmis (PWA) halde calisir; Android Chrome'da direkt calisir.
  const subscribePush = async (orderId) => {
    try {
      if (!("serviceWorker" in navigator) || !("PushManager" in window)) return;
      if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
      const reg = await navigator.serviceWorker.ready;
      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlB64ToUint8(VAPID_PUBLIC_KEY),
        });
      }
      await supabase.from("push_subscriptions").insert({ order_id: orderId, subscription: sub.toJSON() });
    } catch (e) { console.log("push aboneligi olmadi:", e?.message || e); }
  };

  const submitOrder = async () => {
    if (submitting || cart.length === 0) return;
    setGonderHata(null);
    if ((!table || table.shared) && !customerName.trim() && !customer) { bildir(t.please_enter_name); return; }
    unlockAudio(); askNotifPermissionSync();
    setSubmitting(true);
    try {
      if (customerName.trim()) { try { localStorage.setItem("nip_customer_name", customerName.trim()); } catch { /* gizli mod */ } }
      // Acik hesaba ekle (normal masa / ayni uye) veya yeni ac — sunucu RPC.
      // Misafir orders SELECT edemez; birlestirme SECURITY DEFINER'da yapilir.
      const itemsPayload = cart.map(c => ({
        product_id: c.product.id,
        product_name: c.product.name,
        product_price: Number(c.product.price),
        final_price: calcPrice(c.product, c.options),
        quantity: c.quantity,
        // Shop urunleri mutfak tabletine dusmez
        sent_to_kitchen: !shopCatIds.has(c.product.category_id),
        kitchen_destination_store_id: c.product.kitchen_destination_store_id || c.product.store_id || null,
        notes: c.note || null,
        selected_options: c.options || null,
        store_id: c.product.store_id || currentStoreId,
        is_takeaway: !!c.takeaway && canTakeaway(c.product),
      }));
      const { data, error } = await supabase.rpc("musteri_sepet_gonder", {
        p_items: itemsPayload,
        p_table_id: table ? table.id : null,
        p_customer_name: customerName.trim() || customer?.name || null,
        p_customer_id: customer?.id || null,
        p_note: orderNote.trim() || null,
        p_use_points: !!(usePoints && customer),
        p_origin_store_id: currentStoreId,
      });
      if (error) throw error;
      const orderId = data?.order_id;
      if (!orderId) throw new Error("Sipariş numarası alınamadı");
      subscribePush(orderId);
      setOrderPaid(false); setPayToken(null);
      setSuccessOrderId(orderId);
      setOrderStage("pending");
      setBrowsing(false); setCustTab("menu");
      setCart([]); setOrderNote(""); setCheckoutOpen(false);
    } catch (e) { setGonderHata(t.submit_failed + errorText(e, lang)); }
    setSubmitting(false);
  };

  // Bayraklar kaldirilirken etiketlerin ILK HARFI de silinmis: TR/EN/RU
  // yerine R/N/U yaziyordu. Kod dizisinden uretiliyor ki bir daha elle
  // yazilan harf kaymasin — karsilama ekrani (asagida) da ayni deseni
  // kullaniyor.
  const LangSwitcher = () => (
    <div style={{display:"flex",gap:4,background:"#f2f2f2",borderRadius:18,padding:3}}>
      {["tr","en","ru"].map(k => (
        <button key={k} onClick={() => setLanguage(k)}
          style={{padding:"10px 16px",minWidth:48,minHeight:36,
                  background:lang===k?"#000":"transparent",
                  color:lang===k?"#fff":"#666",
                  border:"none",borderRadius:14,fontSize:11,fontWeight:700,
                  letterSpacing:"0.06em",cursor:"pointer",fontFamily:"inherit"}}>
          {k.toUpperCase()}
        </button>
      ))}
    </div>
  );

  // Ustte kisa uyari; bes donus agacinin da son cocugu (sepet dugmesini kapatmaz).
  // Metin bir sarmalayici icinde verilir: Bildirim kutusu left:50% ile durdugu
  // icin genisligi ekranin YARISINDA kaliyor, uzun cumle telefonda 5-6 satira
  // bolunuyordu. Sarmalayici kutuyu ekran genisligine (kenar bosluklu) acar.
  // 90 = bildirimin kenar boslugu (32) + ic boslugu, cercevesi ve ikonu (58).
  const UyariEl = uyari
    ? <Bildirim key={uyari.k} tur="uyari" konum="ust" sure={uyari.s}
        metin={<span style={{display:"block",width:"max-content",maxWidth:"calc(100vw - 90px)"}}>{uyari.m}</span>}/>
    : null;

  if (needsProfile) {
    return (
      <div className="nip-customer" style={{fontFamily:cv,background:"#fff",color:"#101214",minHeight:"100vh",display:"flex",flexDirection:"column",justifyContent:"space-between",padding:"34px 28px",maxWidth:520,margin:"0 auto"}}>
        <img src="/icons/logo-mark.png" alt="" style={{width:38,height:"auto"}}/>

        <div>
          <div style={{fontSize:22,fontWeight:800,letterSpacing:"-0.01em"}}>{t.pf_title}</div>
          <div style={{fontSize:14,color:"#666666",lineHeight:1.6,marginTop:8}}>{t.pf_sub}</div>

          <div style={{marginTop:26,display:"flex",flexDirection:"column",gap:12}}>
            <input value={pf.first} onChange={e=>setPf({...pf,first:e.target.value})}
              placeholder={t.pf_first} autoComplete="given-name"
              style={{width:"100%",padding:"15px 16px",background:"#F6F7F8",border:"1px solid #E4E7EA",borderRadius:12,fontSize:16,outline:"none",fontFamily:"inherit"}}/>
            <input value={pf.last} onChange={e=>setPf({...pf,last:e.target.value})}
              placeholder={t.pf_last} autoComplete="family-name"
              style={{width:"100%",padding:"15px 16px",background:"#F6F7F8",border:"1px solid #E4E7EA",borderRadius:12,fontSize:16,outline:"none",fontFamily:"inherit"}}/>

            <div style={{display:"flex",gap:8}}>
              <select value={pf.dial} onChange={e=>setPf({...pf,dial:e.target.value})}
                aria-label={t.pf_country}
                style={{flex:"0 0 122px",padding:"15px 8px",background:"#F6F7F8",border:"1px solid #E4E7EA",borderRadius:12,fontSize:16,outline:"none",fontFamily:"inherit"}}>
                {PHONE_CODES.map(c => (
                  <option key={c.iso} value={c.dial}>{c.flag} +{c.dial}</option>
                ))}
              </select>
              <input value={pf.tel} onChange={e=>setPf({...pf,tel:e.target.value})}
                placeholder={t.pf_phone} inputMode="tel" autoComplete="tel-national"
                style={{flex:1,minWidth:0,padding:"15px 16px",background:"#F6F7F8",border:"1px solid #E4E7EA",borderRadius:12,fontSize:16,outline:"none",fontFamily:"inherit"}}/>
            </div>
          </div>
        </div>

        <div>
          <button onClick={savePf} disabled={pfBusy}
            style={{width:"100%",padding:17,borderRadius:999,background:pfBusy?"#8A8A86":"#101214",color:"#fff",border:"none",fontSize:15,fontWeight:700,cursor:pfBusy?"default":"pointer",fontFamily:"inherit"}}>
            {pfBusy ? t.pf_saving : t.pf_save}
          </button>
          <button onClick={signOut}
            style={{width:"100%",marginTop:12,background:"none",border:"none",color:"#666666",fontSize:12.5,cursor:"pointer",fontFamily:"inherit"}}>
            {t.pf_signout}
          </button>
        </div>
        {UyariEl}
      </div>
    );
  }

  if (!loading && showWelcome) {
    // Karsilama: beyaz zemin, kucuk siyah bisiklet, tek buyuk cumle.
    // Vurgulanan kelime Fransiz bayragi mavisi (#000000) — "Not in Paris"
    // adiyla oynayan tek seferlik bir saka, o yuzden altin degil.
    // Metin NIP'e ozel (surusler, shop, uyelik). Baska profilde genel kafe
    // metni: yalniz siparis + (varsa) etkinlik rezervasyonu anlatilir.
    const W = (PROFIL === "nip" ? {
      tr: { h: ["BU SADECE", "BİR MENÜ", "DEĞİL."],
            p1: "Sürüşleri görebilir, etkinlikler için rezervasyon yapabilir, yarının kahve çekirdeğini seçebilir ve mağazadaki ürünler hakkında bilgi alabilirsin.",
            p2: "Üye ol: her 20 TL'ye 1 puan kazan. 1 puan kasada 1 TL değerinde.",
            go: "Başla", uye: "Üye ol, puan biriktir", menu: "Menüye geç" },
      en: { h: ["THIS IS", "NOT JUST", "A MENU."],
            p1: "See the rides, book a place at events, pick tomorrow’s coffee beans and read up on everything in the shop.",
            p2: "Join: earn 1 point for every 20 TL. 1 point is worth 1 TL at the till.",
            go: "Start", uye: "Join and collect points", menu: "Go to the menu" },
      ru: { h: ["ЭТО", "НЕ ПРОСТО", "МЕНЮ."],
            p1: "Смотрите заезды, бронируйте места на события, выбирайте кофе на завтра и узнавайте о товарах магазина.",
            p2: "Вступите: 1 балл за каждые 20 TL. 1 балл = 1 TL на кассе.",
            go: "Начать", uye: "Вступить и копить баллы", menu: "Перейти в меню" },
    } : {
      tr: { h: ["SİPARİŞİN", "BİR DOKUNUŞ", "UZAKTA."],
            p1: "Menüye göz at, siparişini masandan ver. Hazır olunca haber veririz.",
            p2: ozellik("rezervasyon") ? "Etkinlikler için yerini buradan ayırtabilirsin." : "Afiyet olsun.",
            go: "Başla" },
      en: { h: ["YOUR ORDER", "IS ONE TAP", "AWAY."],
            p1: "Browse the menu and order from your table. We'll let you know when it's ready.",
            p2: ozellik("rezervasyon") ? "You can also book a spot at our events right here." : "Enjoy.",
            go: "Start" },
      ru: { h: ["ЗАКАЗ", "В ОДНО", "КАСАНИЕ."],
            p1: "Посмотрите меню и закажите прямо со стола. Сообщим, когда будет готово.",
            p2: ozellik("rezervasyon") ? "Здесь же можно забронировать место на события." : "Приятного аппетита.",
            go: "Начать" },
    })[lang] || {};
    // Baslik marka yazi tipiyle: Coolvetica Heavy Compressed'te hem Turkce
    // hem Kiril harfler var (790 glif), yani uc dil de ayni yuzle yaziliyor.
    // Rusca kelimeler uzun oldugu icin punto bir tik dusuruluyor.
    // Satir araligi Turkce'de acilir: "DEĞİL." satirindaki Ğ ve İ isaretleri
    // 0.92'de ust satirin ("BİR MENÜ") harflerine giriyordu. Ingilizce ve
    // Rusca basliklarda ust isaret yok, orada siki dizgi kaliyor.
    const headFont = {
      fontFamily: "'Coolvetica Heavy','Bebas Neue','Barlow Condensed',Impact,sans-serif",
      fontWeight: 400, fontSize: lang === "ru" ? 54 : 62,
      lineHeight: lang === "tr" ? 1.14 : 0.92,
      letterSpacing: "0.005em", textTransform: "uppercase",
    };
    return (
      <div className="nip-customer" style={{fontFamily:cv,background:"#fff",color:"#101214",minHeight:"100vh",display:"flex",flexDirection:"column",justifyContent:"space-between",padding:"34px 28px",maxWidth:520,margin:"0 auto"}}>
        <img src={MARKA.logoYolu} alt={MARKA.ad} style={{width:38,height:"auto"}}/>

        <div>
          <div style={headFont}>
            {W.h?.[0]}<br/>{W.h?.[1]}<br/><span style={{color:"#000000"}}>{W.h?.[2]}</span>
          </div>
          <div style={{fontWeight:300,fontSize:15.5,lineHeight:1.62,color:"#2A2A2A",marginTop:24}}>{W.p1}</div>
          <div style={{fontWeight:300,fontSize:14,lineHeight:1.62,color:"#6E6E6E",marginTop:14,paddingTop:14,borderTop:"1px solid #E9EBED"}}>{W.p2}</div>
        </div>

        <div>
          {/* Dil secimi tam adiyla, hap dugme: eskiden 11px "TR EN RU" ve secilmemis
              olan #B8BCC1 (1,9:1) idi; turist dilini bulamiyordu. */}
          <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap"}}>
            {[["tr","Türkçe"],["en","English"],["ru","Русский"]].map(([k, ad]) => (
              <button key={k} onClick={() => setLanguage(k)} aria-pressed={lang === k} lang={k}
                style={{minHeight:44,padding:"10px 16px",borderRadius:999,
                        border:"1.5px solid " + (lang === k ? "#101214" : "#D5D8DC"),
                        background:lang === k ? "#101214" : "#fff",color:lang === k ? "#fff" : "#444",
                        fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>{ad}</button>
            ))}
          </div>
          {/* Uyelik acik profilde iki yol: uye ol (giris penceresi) ya da menuye
              gec. Eskiden tek "Basla" vardi; Eylul-Ekim yeni uye sayisi 1'e dustu. */}
          {W.uye && ozellik("uyelik") ? (
            <>
              <button onClick={() => { dismissWelcome(); setLoginSheet(true); }} style={{width:"100%",padding:17,borderRadius:999,background:"#101214",color:"#fff",border:"none",fontSize:15,fontWeight:700,letterSpacing:"0.02em",cursor:"pointer",fontFamily:"inherit"}}>
                {W.uye}
              </button>
              <button onClick={dismissWelcome} style={{width:"100%",marginTop:10,padding:15,borderRadius:999,background:"transparent",color:"#101214",border:"1.5px solid #101214",fontSize:15,fontWeight:700,letterSpacing:"0.02em",cursor:"pointer",fontFamily:"inherit"}}>
                {W.menu}
              </button>
            </>
          ) : (
            <button onClick={dismissWelcome} style={{width:"100%",padding:17,borderRadius:999,background:"#101214",color:"#fff",border:"none",fontSize:15,fontWeight:700,letterSpacing:"0.02em",cursor:"pointer",fontFamily:"inherit"}}>
              {W.go}
            </button>
          )}
        </div>
        {UyariEl}
      </div>
    );
  }

  if (loading) {
    // Acilis ekrani: beyaz zeminde siyah bisiklet, hafifce nabiz atar.
    // Animasyon prefers-reduced-motion'da durur (index.css).
    return (
      <div className="nip-customer" style={{fontFamily:cv,background:"#fff",minHeight:"100vh",display:"flex",alignItems:"center",justifyContent:"center"}}>
        <img src={MARKA.logoYolu} alt={MARKA.ad} className="nip-splash-mark"
             style={{width:120,height:"auto",opacity:0.9}}/>
        {UyariEl}
      </div>
    );
  }

  if (successOrderId && !browsing) {
    const bg = orderStage === "ready" ? "#FAF6EE" : orderStage === "served" ? "#F5F5F5" : "#fff";
    const isReady = orderStage === "ready";
    const isServed = orderStage === "served";
    const kazanilan = siparisDurum?.uye ? Number(siparisDurum?.puan) || 0 : 0;
    const PayBlock = () => orderPaid ? (
      <div style={{padding:"12px 18px",background:"#F5F5F5",border:"1px solid #E5E5E5",borderRadius:12,fontSize:14,fontWeight:800,color:"#444444",marginBottom:14}}>
        <Ikon ad="onayli" boy={15} style={{marginRight:6}}/>{L("Ödendi — teşekkürler!","Paid — thank you!","Оплачено — спасибо!")}
        {kazanilan > 0 && (
          <div style={{fontSize:13,fontWeight:700,marginTop:4,color:"#5A5348"}}>
            <Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>
            {L(`+${kazanilan} puan hesabına eklendi`, `+${kazanilan} points added to your account`, `+${kazanilan} баллов начислено на ваш счёт`)}
          </div>
        )}
      </div>
    ) : onlinePayEnabled ? (
      <button onClick={startPay} disabled={payBusy} style={{padding:"14px 28px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",marginBottom:14,opacity:payBusy?0.6:1}}>
        {payBusy ? L("Açılıyor...","Opening...","Открывается...") : <><Ikon ad="kart" boy={15} style={{marginRight:7}}/>{L("Kart ile Öde","Pay by Card","Оплатить картой")}</>}
      </button>
    ) : null;
    // Hesap toplami: musteri_sepet_gonder acik hesaba ekledigi icin tutar yalniz
    // bu siparisin degil HESABIN tamami; o yuzden "hesap toplami" denir.
    const HesapSatiri = siparisDurum && !orderPaid ? (
      <div style={{fontSize:14,fontWeight:700,marginBottom:14,fontVariantNumeric:"tabular-nums"}}>
        {L("Hesap toplamı","Bill total","Итого по счёту")}: {para(Math.round(Number(siparisDurum.total) || 0))} · {siparisDurum.item_count} {L("kalem","items","поз.")}
      </div>
    ) : null;
    // Uyelik karti: misafire "uye ol, +N puan"; giris yapinca siparis uyelige
    // baglanir (nip_qr_siparis_sahiplen) ve "odeyince +N puan" yazar.
    const UyeKarti = () => {
      if (!ozellik("uyelik") || !siparisDurum) return null;
      const n = puanHesap(siparisDurum.total);
      const kart = {display:"block",width:"100%",boxSizing:"border-box",padding:"12px 16px",background:"#FAF6EE",border:"1px solid #EDE6D8",
                    borderRadius:12,fontSize:13.5,fontWeight:700,color:"#5A5348",marginBottom:14,lineHeight:1.5,fontFamily:"inherit",textAlign:"center"};
      if (customer && siparisDurum.uye && !orderPaid) {
        const p = bagliPuan ?? n;
        return p > 0 ? (
          <div style={kart}><Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>
            {L(`Sipariş üyeliğine bağlı. Ödeyince +${p} puan kazanırsın.`, `Linked to your membership. You earn +${p} points when you pay.`, `Заказ привязан к вашему аккаунту. После оплаты: +${p} баллов.`)}
          </div>
        ) : null;
      }
      if (!customer && siparisDurum.sahiplenebilir && n > 0) {
        return (
          <button onClick={uyeOlAc} style={{...kart,cursor:"pointer"}}>
            <Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>
            {L(`Üye ol, bu siparişten +${n} puan kazan`, `Join and earn +${n} points on this order`, `Вступите и получите +${n} баллов за этот заказ`)}
            <Ikon ad="oksag" boy={13} style={{marginLeft:5}}/>
          </button>
        );
      }
      if (!customer && orderPaid && !siparisDurum.uye && n > 0) {
        return (
          <button onClick={uyeOlAc} style={{...kart,cursor:"pointer",fontWeight:600}}>
            {L(`Üye olsaydın bu siparişten +${n} puan kazanırdın. Bir dahaki sefere puanını al: üye ol.`,
               `As a member you would have earned +${n} points. Join to collect next time.`,
               `Участник получил бы +${n} баллов. Вступите, чтобы копить в следующий раз.`)}
          </button>
        );
      }
      return null;
    };
    return (
      <div className="nip-customer" style={{fontFamily:cv,background:bg,minHeight:"100vh",padding:"40px 20px",color:"#000",transition:"background 0.4s"}}>
        {payToken && (
          <div style={{position:"fixed",inset:0,background:"#fff",zIndex:200,display:"flex",flexDirection:"column"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",borderBottom:"1px solid #eee"}}>
              <div style={{fontSize:14,fontWeight:800}}>{L("Güvenli Ödeme — PayTR","Secure Payment — PayTR","Безопасная оплата — PayTR")}</div>
              <button onClick={()=>setPayToken(null)} style={{background:"#f2f2f2",border:"none",borderRadius:8,padding:"8px 14px",fontSize:13,fontWeight:700,cursor:"pointer"}}>{L("Kapat","Close","Закрыть")}</button>
            </div>
            <iframe src={"https://www.paytr.com/odeme/guvenli/" + payToken} title="PayTR" style={{flex:1,border:"none",width:"100%"}}/>
          </div>
        )}
        <div style={{maxWidth:460,margin:"0 auto",textAlign:"center"}}>
          {orderStage === "cancelled" || orderStage === "bos" ? (
            <div role="status">
              <Ikon ad="uyari" boy={60} kalin={1.3} style={{display:"block",margin:"0 auto 14px"}}/>
              {/* "bos": urunler kasada baska hesaba alinmis ya da degistirilmis
                  olabilir; iptal demek yanlis olur. */}
              <div style={{fontSize:24,fontWeight:800,marginBottom:8}}>{orderStage === "bos"
                ? L("Siparişin kasada değişti","Your order was changed at the counter","Ваш заказ изменён на кассе")
                : L("Sipariş iptal edildi","Order cancelled","Заказ отменён")}</div>
              <div style={{fontSize:14,color:"#555",marginBottom:24,lineHeight:1.5}}>
                {orderStage === "bos"
                  ? L("Ürünlerin bu siparişten çıkarıldı ya da başka hesaba alındı. Durumu kasaya sor.",
                      "Your items were removed from this order or moved to another tab. Please ask at the counter.",
                      "Позиции удалены из этого заказа или перенесены в другой счёт. Уточните на кассе.")
                  : L("Bu sipariş kasada iptal edildi. Bir yanlışlık varsa kasaya sor.",
                      "This order was cancelled at the counter. If this is a mistake, please ask at the counter.",
                      "Этот заказ отменён на кассе. Если это ошибка, обратитесь на кассу.")}
              </div>
              <button onClick={() => { setSuccessOrderId(null); setOrderStage("pending"); load(); }}
                style={{padding:"14px 28px",minHeight:48,background:"#000000",color:"#FFFFFF",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                {L("Yeni sipariş ver","Place a new order","Сделать новый заказ")}
              </button>
            </div>
          ) : isReady ? (
            <>
              <Ikon ad="zil" boy={76} kalin={1.15} style={{display:"block",margin:"0 auto 14px"}}/>
              <div style={{fontSize:30,fontWeight:900,marginBottom:8,letterSpacing:"-0.5px"}}>{t.order_ready_big}</div>
              <div style={{fontSize:15,color:"#555",marginBottom:24,lineHeight:1.5}}>
                {table ? (table.name + " · ") : ""}{t.pick_from_cashier}
              </div>
              {HesapSatiri}
              {PayBlock()}
              {UyeKarti()}
              {/* Cikis: eskiden yalniz "Tekrar cal" vardi; musteri bu ekranda kaliyordu. */}
              <div style={{display:"flex",flexDirection:"column",alignItems:"center",gap:10}}>
                <button onClick={() => setBrowsing(true)} style={{padding:"14px 28px",background:"#000000",color:"#FFFFFF",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer"}}>
                  {L("Menüye dön","Back to menu","Вернуться в меню")}
                </button>
                <button onClick={() => { playDing(); vibrate(); }} style={{padding:"10px 20px",background:"transparent",color:"#5A5348",border:"1px solid #E0D8C8",borderRadius:12,fontSize:13,fontWeight:700,cursor:"pointer"}}>{t.play_again}</button>
              </div>
            </>
          ) : isServed ? (
            <>
              <Ikon ad="kalp" boy={68} kalin={1.15} style={{display:"block",margin:"0 auto 14px"}}/>
              <div style={{fontSize:26,fontWeight:800,marginBottom:8}}>{t.enjoy}</div>
              <div style={{fontSize:14,color:"#555",marginBottom:24,lineHeight:1.5}}>{t.thanks}</div>
              {HesapSatiri}
              {PayBlock()}
              {UyeKarti()}
              <button onClick={() => { setSuccessOrderId(null); setOrderStage("pending"); load(); }} style={{padding:"14px 28px",background:"#000000",color:"#FFFFFF",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer"}}>{t.new_order}</button>
            </>
          ) : (
            <>
              <Ikon ad="onayli" boy={60} kalin={1.3} style={{display:"block",margin:"0 auto 14px"}}/>
              <div style={{fontSize:24,fontWeight:800,marginBottom:8}}>{t.order_received}</div>
              <div style={{fontSize:14,color:"#555",marginBottom:18,lineHeight:1.5}}>
                {table ? (table.name + L(": m", ": s", ": о")) : L("M", "S", "О")}{t.order_kitchen_msg}
              </div>
              <div style={{display:"inline-flex",alignItems:"center",gap:8,padding:"10px 16px",background:"#f6f6f6",borderRadius:24,marginBottom:24,fontSize:13,color:"#555"}}>
                <span style={{width:10,height:10,borderRadius:"50%",background:"#000000",display:"inline-block"}}></span>
                {t.preparing}
              </div>
              <div style={{marginBottom:10}}>
                {/* "unsupported": iPhone Safari'de Notification yok. Eskiden siyah
                    "Bildirim izni ver" dugmesi cikiyor, dokunus sessizce yutuluyordu. */}
                {notifState === "granted" ? (
                  <div style={{padding:"10px 14px",background:"#F5F5F5",border:"1px solid #E5E5E5",borderRadius:10,fontSize:13,color:"#444444"}}>{t.notif_granted}</div>
                ) : notifState === "denied" || notifState === "unsupported" ? (
                  <div style={{padding:"10px 14px",background:"#FAF6EE",border:"1px solid #EDE6D8",borderRadius:10,fontSize:13,color:"#5A5348",lineHeight:1.5}}>{notifState === "unsupported" ? t.notif_unsupported : t.notif_denied}</div>
                ) : (
                  <button onClick={askNotifPermissionSync} style={{padding:"10px 18px",minHeight:44,background:"#000000",color:"#FFFFFF",border:"none",borderRadius:10,fontSize:13,fontWeight:800,cursor:"pointer"}}>{t.notif_ask}</button>
                )}
              </div>
              {HesapSatiri}
              {PayBlock()}
              {UyeKarti()}
              {/* Tek sekmeli profilde de cikis olsun: dugme her zaman var. */}
              <button onClick={() => setBrowsing(true)} style={{padding:"12px 24px",background:orderPaid?"#000":"#f2f2f2",color:orderPaid?"#fff":"#333",border:"none",borderRadius:12,fontSize:13,fontWeight:700,cursor:"pointer"}}>
                {CUST_TABS.length > 1
                  ? L("Beklerken göz at","Browse while you wait","Полистайте, пока ждёте")
                  : L("Menüye dön","Back to menu","Вернуться в меню")}<Ikon ad="oksag" boy={14} style={{marginLeft:6}}/>
              </button>
              {CUST_TABS.length > 1 && (
              <div style={{fontSize:11,color:"#666666",marginTop:10,lineHeight:1.5}}>
                {PROFIL === "nip"
                  ? L("Etkinlikler, sürüşler, shop & blog — hazır olunca zili çalarız","Events, rides, shop & blog — we'll ring when it's ready","События, заезды, шоп и блог — позвоним, когда будет готово")
                  : L("Etkinlikler — hazır olunca zili çalarız","Events — we'll ring when it's ready","События — позвоним, когда будет готово")}
              </div>
              )}
            </>
          )}
        </div>
        {UyariEl}
      </div>
    );
  }

  // MENU YUKLENEMEDI. Takip ekrani yukarida dondugu icin acik siparisi olan
  // musteri bu ekrana dusmez; sepet ve siparis kaydi yerel durumda durur.
  if (yukHata) {
    return (
      <div lang={lang} className="nip-customer" style={{fontFamily:cv,background:"#fff",color:"#101214",minHeight:"100vh",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:14,padding:28,textAlign:"center"}}>
        <img src={MARKA.logoYolu} alt="" style={{width:56,height:"auto"}}/>
        <div style={{fontSize:18,fontWeight:800}}>{L("Menü yüklenemedi","Menu could not load","Меню не загрузилось")}</div>
        <div style={{fontSize:14,color:"#666",lineHeight:1.5}}>{L("İnternet bağlantını kontrol edip tekrar dene.","Check your connection and try again.","Проверьте интернет и попробуйте ещё раз.")}</div>
        <button onClick={() => load()} style={{minHeight:48,padding:"0 28px",borderRadius:999,background:"#101214",color:"#fff",border:"none",fontSize:15,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>{L("Tekrar dene","Try again","Повторить")}</button>
        {UyariEl}
      </div>
    );
  }

  const susBarActive = browsing && successOrderId && (orderStage === "pending" || orderStage === "ready");

  return (
    // lang: sayfanin kabugu Turkce (index.html lang="tr") ama musteri menusu uc
    // dilli. CSS buyuk harfi dile gore yapar; secili dili buraya yaziyoruz ki
    // Ingilizce/Rusca metin Turkce kuralla buyumesin.
    <div lang={lang} className="nip-customer nip-customer-shell" style={{fontFamily:cv,background:"#fff",minHeight:"100vh",color:"#000",paddingBottom:cart.length>0?156:96}}>
      {/* BASLIK YAPISMAZ, yalniz kategori cipleri yapisir. Eskiden duyuru +
          marka + cipler + alt cipler + arama birlikte yapisiyordu (~220-250 px);
          kucuk telefonda 2-3 urun satiri gorunuyordu. */}
      <div style={{background:"#fff",borderBottom:custTab === "menu" ? "none" : "1px solid #eee"}}>
        {(() => {
          // Duyuru seridi — Ayarlar > Duyuru Seridi'nden yonetilir (uc dilli, TR'ye dusme)
          const annOn = settings && (settings.announcement_enabled === true || settings.announcement_enabled === "true");
          const annText = !annOn ? "" : String((lang === "ru" ? (settings.announcement_ru || settings.announcement_tr) : lang === "en" ? (settings.announcement_en || settings.announcement_tr) : settings.announcement_tr) || "").trim();
          return annText ? (
            <div style={{background:"#000",color:"#FFFFFF",padding:"7px 14px",fontSize:12,fontWeight:700,textAlign:"center",letterSpacing:"0.3px",lineHeight:1.4}}>
              <Ikon ad="duyuru" boy={14} style={{marginRight:6}}/>{annText}
            </div>
          ) : null;
        })()}
        <div style={{padding:"16px 16px 8px"}}>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
          <div style={{flexShrink:0}}>
            {/* lang: CSS'te buyuk harf DILE gore yapilir. Sayfa lang="tr" oldugu
                icin "Not in Paris" Turkce kuralla "NOT İN PARİS" cikiyordu. */}
            <div lang={MARKA.dil} style={{fontSize:24,fontWeight:400,letterSpacing:"0.005em",whiteSpace:"nowrap",fontFamily:"'Coolvetica Heavy','Coolvetica Condensed','Barlow Condensed',sans-serif",textTransform:"uppercase"}}>{MARKA.ad}</div>
            <div style={{fontSize:12,color:"#666666",letterSpacing:"0.2px",marginTop:2}}>
              {custTab !== "menu" ? (CUST_TABS.find(x=>x.key===custTab)?.[["en","ru"].includes(lang)?lang:"tr"] || "").toLocaleUpperCase(lang) : (table ? table.name?.toLocaleUpperCase(lang) : t.menu)}
              {partyMode && custTab === "menu" && <span style={{marginLeft:6,color:"#000000",fontWeight:700}}>· {t.partyMode}</span>}
              {/* Baslik altindaki "· 1 € ≈ 56 ₺" satiri KALDIRILDI (20.09.2026,
                  sahip karari): menunun en ustunde kur bilgisi fiyat listesi
                  gibi okunuyordu. Fiyatlarin yanindaki silik "≈ €5" duruyor —
                  ipucu orada yerinde, basligin isi degil. */}
            </div>
          </div>
          <div style={{display:"flex",alignItems:"center",justifyContent:"flex-end",flexWrap:"wrap",gap:8,rowGap:4,minWidth:0}}>
            {/* Happy hour rozeti: ustu cizili fiyatin nedeni. Yalniz indirimi
                GOREN kisiye cikar (uye, ya da happy hour herkese aciksa). Uye
                olmayan indirimli fiyat gormez; ona urunun altindaki "Üyelere
                özel · saat · fiyat" yazisi konusur. Eskiden rozet "HAPPY HOUR ·
                üyelere" idi: dar telefonda baslik satirina sigmiyor, marka adi
                uc satira kiriliyor, dil dugmeleri ekran disina tasiyordu.
                Uyelere ozel duzende yazi "ÜYE FİYATI"dir (hhRozet, sahip 26.11). */}
            {hhRozet && custTab === "menu" && <div style={{background:"#000000",color:"#FFFFFF",padding:"4px 10px",borderRadius:10,fontSize:12,fontWeight:600,letterSpacing:"0.2px",whiteSpace:"nowrap"}}>{hhRozet}</div>}
            {LangSwitcher()}
          </div>
        </div>
        </div>
      </div>
      {custTab === "menu" && (
        <>
        <div ref={basRef} style={{position:"sticky",top:0,zIndex:20,background:"#fff",padding:"6px 16px 8px",borderBottom:"1px solid #eee"}}>
        <div className="no-scrollbar" style={{display:"flex",gap:6,overflowX:"auto",paddingBottom:4}}>
          {visibleCategories.map(c => (
            <button key={c.id} onClick={(e) => katSec(c.id, e.currentTarget)} style={{flexShrink:0,padding:"8px 14px",border:"none",borderRadius:16,fontSize:12,fontWeight:700,background:selectedCat===c.id?"#000":"#f2f2f2",color:selectedCat===c.id?"#fff":"#333",cursor:"pointer",whiteSpace:"nowrap",letterSpacing:"0.3px"}}>
              {/* Kategori emojisi cizilmiyor (20.09.2026, sahip karari). Emoji
                  her cihazda baska gorunuyor ve paletin disinda kaliyor —
                  components/Ikon.jsx'in basindaki gerekcenin aynisi. Veri
                  duruyor (categories.icon), istenirse geri acilir. */}
              {cName(c)}
            </button>
          ))}
        </div>
        {activeSubs.length > 0 && (
          <div className="no-scrollbar" style={{display:"flex",gap:6,overflowX:"auto",marginTop:8,paddingBottom:2}}>
            {[{id:null,label:t.all_group},
              ...activeSubs.map(sc => ({id:sc.id,label:cName(sc)})),
              ...(hasDirect ? [{id:"__diger",label:t.other_group}] : [])
            ].map(s => (
              <button key={s.id || "__all"} onClick={() => { setSelectedSub(s.id); listeBasina(); }}
                style={{flexShrink:0,padding:"6px 12px",borderRadius:14,fontSize:11,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap",letterSpacing:"0.3px",
                        border:"1px solid " + (selectedSub===s.id ? "#000" : "#ddd"),
                        background:selectedSub===s.id?"#000":"#fff",
                        color:selectedSub===s.id?"#fff":"#555"}}>
                {s.label}
              </button>
            ))}
          </div>
        )}
        </div>
        {/* Urun arama — uzun listede aranan seyi bulmak icin kategorileri tek tek
            gezmek gerekiyordu. Yazilinca kategori secimi devre disi kalir.
            Arama yapismaz: liste kaydirilinca cipler kalir, arama yukari gider. */}
        <div style={{padding:"10px 16px 10px",background:"#fff"}}>
        <div style={{display:"flex",alignItems:"center",gap:8}}>
          <div style={{flex:1,border:"1px solid #ddd",borderRadius:8,display:"flex",alignItems:"center",gap:8,padding:"9px 12px"}}>
            <Ikon ad="ara" boy={15} style={{color:"#666666"}}/>
            <input value={menuSearch} onChange={e=>setMenuSearch(e.target.value)}
              placeholder={L("Ürün ara — latte, bud, aperol","Search — latte, beer, aperol","Поиск — латте, пиво, апероль")}
              style={{flex:1,minWidth:0,border:"none",outline:"none",boxShadow:"none",fontSize:13,color:"#000",background:"transparent",fontFamily:"inherit",padding:0}}/>
            {menuSearch && (
              <button onClick={()=>setMenuSearch("")} aria-label={L("Aramayı temizle","Clear search","Очистить")}
                style={{border:"none",background:"none",color:"#666666",fontSize:17,lineHeight:1,cursor:"pointer",padding:0,flexShrink:0,fontFamily:"inherit",
                        width:44,height:44,margin:"-13px -12px -13px -4px",display:"flex",alignItems:"center",justifyContent:"center"}}>×</button>
            )}
          </div>
        </div>
        {aramaTerimi && (
          <div style={{fontSize:11,color:"#666666",marginTop:6}}>
            {visibleProducts.length > 0
              ? L(`Tüm menüde ${visibleProducts.length} sonuç`, `${visibleProducts.length} results in the whole menu`, `${visibleProducts.length} результатов`)
              : L("Sonuç yok","No results","Ничего не найдено")}
          </div>
        )}
        </div>
        </>
      )}

      {/* QR okutuldu ama masa bulunamadi: siparis masasiz gider. Sessiz kalmasin. */}
      {qrToken && !table && custTab === "menu" && (
        <div role="status" style={{padding:"10px 16px",background:"#FBEFEC",borderBottom:"1px solid #E8C4BC",fontSize:13,color:"#A34A3A",fontWeight:600,lineHeight:1.45}}>
          {L("Masa kodu tanınmadı. Sipariş verebilirsin; adını yaz, hazır olunca kasadan al. Masaya bağlamak için QR'ı yeniden okut.",
             "Table code not recognised. You can still order: enter your name and pick up at the counter, or scan the QR again.",
             "Код стола не распознан. Заказать можно: укажите имя и заберите на кассе или отсканируйте QR ещё раз.")}
        </div>
      )}

      {custTab === "menu" && (
      <div style={{padding:"8px 16px",background:"#faf6ee",borderBottom:"1px solid #f0e8d8",display:"flex",alignItems:"center",justifyContent:"space-between",gap:8}}>
        {customer ? (
          <button onClick={openProfile} style={{fontSize:12,color:"#5A5348",fontWeight:600,background:"none",border:"none",cursor:"pointer",padding:0,textAlign:"left",fontFamily:"inherit",display:"flex",alignItems:"center",gap:6,width:"100%",justifyContent:"space-between"}}>
            <span>
              <Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>{L("Merhaba","Hi","Привет")} {customer.name?.split(" ")[0] || ""}
              {Object.keys(memberDiscounts).length > 0 && <span> — {L("üye fiyatların aktif","member prices active","цены для участников активны")}</span>}
            </span>
            <span style={{fontSize:13,fontWeight:800,whiteSpace:"nowrap"}}>{L("Profilim","My profile","Профиль")}<Ikon ad="oksag" boy={12} style={{marginLeft:4}}/></span>
          </button>
        ) : ozellik("uyelik") ? (
          <>
            <span style={{fontSize:12,color:"#5A5348"}}><Ikon ad="yildiz" boy={13} style={{marginRight:5}}/>{L("Üye misin?","Member?","Участник клуба?")}</span>
            <button onClick={() => setLoginSheet(true)} style={{padding:"10px 14px",minHeight:40,background:"#000",color:"#fff",border:"none",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer",whiteSpace:"nowrap"}}>
              {t.login_cta}
            </button>
          </>
        ) : (
          <span style={{fontSize:12,color:"#5A5348"}}>{table ? table.name : t.menu}</span>
        )}
      </div>
      )}

      {custTab !== "menu" && (
        <div style={{padding:"14px 16px"}}>
          {custTab === "events" && rezlerim?.length > 0 && (
            <div style={{marginBottom:18}}>
              <div style={{fontSize:12,fontWeight:800,letterSpacing:"0.4px",color:"#666666",marginBottom:8}}>{L("REZERVASYONLARIM","MY RESERVATIONS","МОИ БРОНИ")}</div>
              {rezlerim.map(r => {
                const d = ({
                  pending: { ad: L("Onay bekliyor","Awaiting approval","Ждёт подтверждения"), zemin: "#FFF6E0", renk: "#7A5A00" },
                  approved: { ad: L("Onaylandı","Confirmed","Подтверждено"), zemin: "#E3F4E6", renk: "#1A6B2E" },
                  rejected: { ad: L("Onaylanmadı","Not confirmed","Не подтверждено"), zemin: "#F3F3F3", renk: "#666666" },
                  used: { ad: L("Giriş yapıldı","Checked in","Вход выполнен"), zemin: "#F3F3F3", renk: "#666666" },
                  no_show: { ad: L("Gelinmedi","Missed","Неявка"), zemin: "#F3F3F3", renk: "#666666" },
                  cancelled: { ad: L("İptal edildi","Cancelled","Отменено"), zemin: "#F3F3F3", renk: "#666666" },
                })[r.durum] || { ad: r.durum, zemin: "#F3F3F3", renk: "#666666" };
                return (
                  <div key={r.kod} style={{border:"1px solid " + (r.durum === "approved" ? "#BFE3C6" : "#e8e8e8"),borderRadius:14,padding:"12px 14px",marginBottom:8,background:"#fff"}}>
                    <div style={{display:"flex",alignItems:"flex-start",gap:8}}>
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontSize:15,fontWeight:800,lineHeight:1.3}}>{r.etkinlik}</div>
                        <div style={{fontSize:12,color:"#666666",marginTop:3}}>{r.tarih ? fmtDay(r.tarih) : ""}{r.saat ? " · " + r.saat : ""} · {r.kisi} {L("kişi","guests","гост.")}</div>
                      </div>
                      <span style={{fontSize:12,fontWeight:700,padding:"4px 9px",borderRadius:8,background:d.zemin,color:d.renk,flexShrink:0,display:"inline-flex",alignItems:"center",gap:4}}>
                        {r.durum === "approved" && <Ikon ad="onay" boy={12}/>}{d.ad}
                      </span>
                    </div>
                    {(r.durum === "approved" || r.durum === "pending") && (
                      <div style={{marginTop:10,display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,flexWrap:"wrap",background:"#f5f5f5",borderRadius:10,padding:"10px 12px"}}>
                        <span style={{fontSize:12,color:"#666666",lineHeight:1.4}}>{r.durum === "approved"
                          ? L("Kapıda bu kodu göster","Show this code at the door","Покажите этот код на входе")
                          : L("Onaylanınca haber vereceğiz. Kodun:","We will let you know once confirmed. Your code:","Сообщим после подтверждения. Ваш код:")}</span>
                        <span style={{fontSize:17,fontWeight:900,letterSpacing:"2px"}}>{r.kod}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {custTab === "events" && feeds.events?.length > 0 && (
            <div style={{fontSize:12,color:"#666666",marginBottom:10,lineHeight:1.5}}>
              {L("Etkinliğe dokun, yerini buradan ayırt. Onaylanınca haber veririz.","Tap an event to book your spot right here. We will let you know once it is confirmed.","Нажмите на событие, чтобы забронировать прямо здесь. Сообщим, когда подтвердим.")}
            </div>
          )}
          {custTab === "events" && (
            <>
              {feedDurum("events", feeds.events)}
              {feeds.events?.length === 0 && (
                <div style={{textAlign:"center",color:"#666666",padding:30,fontSize:13,lineHeight:1.6}}>
                  {L("Yaklaşan etkinlikler yakında burada","Upcoming events will appear here soon","Скоро здесь появятся события")}
                </div>
              )}
              {(feeds.events || []).map((ev, i) => (
                <button key={ev.id || i} type="button" onClick={() => rezAc(ev)}
                   style={{display:"flex",alignItems:"center",gap:10,width:"100%",minHeight:56,padding:"14px 2px",background:"none",border:"none",borderBottom:"1px solid #f0f0f0",textAlign:"left",color:"#000",cursor:"pointer",fontFamily:"inherit"}}>
                  {etkinlikAfisi(ev) && (
                    <img src={etkinlikAfisi(ev)} alt="" loading="lazy" decoding="async"
                      style={{display:"block",width:56,height:76,objectFit:"contain",flexShrink:0}}
                      onError={e => { e.currentTarget.style.display = "none"; }} />
                  )}
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:15,fontWeight:800,lineHeight:1.3}}>
                      {ev.name}
                      {ev.subtitle && <span style={{fontSize:11,fontWeight:600,color:"#666666",marginLeft:6}}>{ev.subtitle}</span>}
                    </div>
                    <div style={{fontSize:12,color:"#666",marginTop:3}}>
                      {fmtDay(ev.date)}{etkinlikSaati(ev)}{ev.genre ? " · " + ev.genre : ""}
                    </div>
                    {ev.giris_ucreti !== undefined && (!ev.access_type || ev.access_type === "open") && (
                      <div style={{fontSize:12,color:Number(ev.giris_ucreti) > 0 ? "#000" : "#666",fontWeight:Number(ev.giris_ucreti) > 0 ? 700 : 500,marginTop:2}}>{girisMetni(ev)}</div>
                    )}
                  </div>
                  {ev.access_type && ev.access_type !== "open" && (
                    <span style={{fontSize:12,padding:"3px 7px",background:"#000",color:"#fff",borderRadius:6,fontWeight:600,letterSpacing:"0.2px",flexShrink:0}}>{L("ÜYE","MEMBERS","КЛУБ")}</span>
                  )}
                  {rezDolu(ev)
                    ? <span style={{fontSize:12,fontWeight:700,flexShrink:0,color:"#666666"}}>{L("DOLU","FULL","МЕСТ НЕТ")}</span>
                    : <span style={{fontSize:12,fontWeight:700,flexShrink:0}}>{L("Rezerve","Reserve","Бронь")}<Ikon ad="oksag" boy={12} style={{marginLeft:4}}/></span>}
                </button>
              ))}
              {!rezervasyonYerel && (
              <a href={YOUTUBE_URL} target="_blank" rel="noreferrer" style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 16px",background:"#fafafa",border:"1px solid #eee",borderRadius:14,textDecoration:"none",color:"#000",marginTop:14}}>
                <span style={{fontSize:13,fontWeight:800}}>Dance Till They Come — YouTube</span>
                <Ikon ad="disari" boy={15}/>
              </a>
              )}
            </>
          )}
          {custTab === "rides" && (
            <>
              {feedDurum("rides", feeds.rides)}
              {feeds.rides?.length === 0 && (
                <div style={{textAlign:"center",color:"#666666",padding:30,fontSize:13,lineHeight:1.6}}>
                  {L("Planlı sürüşler yakında burada","Planned rides will appear here soon","Скоро здесь появятся заезды")}
                </div>
              )}
              {(feeds.rides || []).map((r, i) => (
                <a key={i} href={rideLink(r)} target="_blank" rel="noreferrer" style={{display:"flex",alignItems:"center",gap:10,padding:"14px 2px",borderBottom:"1px solid #f0f0f0",textDecoration:"none",color:"#000"}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:15,fontWeight:800,lineHeight:1.3}}>{r.title}</div>
                    <div style={{fontSize:12,color:"#666",marginTop:3}}>
                      {fmtDay(r.ride_date)}{r.ride_time ? " · " + r.ride_time : ""}
                    </div>
                    <div style={{fontSize:11,color:"#666666",marginTop:2}}>
                      {/* Tempo panelde yalniz sayi olarak girilir (km/s); birimsiz sayi menude anlamsiz kaliyordu. */}
                      {[r.pace ? (/[a-zA-Zа-яА-Я]/.test(String(r.pace)) ? r.pace : String(r.pace).trim() + " " + L("km/s","km/h","км/ч")) : null, r.distance_km ? Math.round(r.distance_km) + " km" : null, r.elevation_m ? Math.round(r.elevation_m) + " m↑" : null, r.meet_point].filter(Boolean).join(" · ")}
                    </div>
                  </div>
                  <span style={{fontSize:12,fontWeight:700,flexShrink:0,textAlign:"right"}}>
                    {L("Katıl","Join","Поехали")}<Ikon ad="oksag" boy={12} style={{marginLeft:4}}/>
                    {r.strava_event_id && <span style={{display:"block",fontSize:9,color:"#FC5200",fontWeight:800,letterSpacing:"0.3px"}}>STRAVA</span>}
                  </span>
                </a>
              ))}
              <a href={FIND_BIKE_URL} target="_blank" rel="noreferrer" style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,padding:"14px 16px",background:"#000",color:"#fff",borderRadius:14,textDecoration:"none",marginTop:14}}>
                <span style={{minWidth:0}}>
                  <span style={{fontSize:13,fontWeight:800,display:"flex",alignItems:"center",gap:7}}><Ikon ad="surus" boy={16}/>{L("Bisiklet bul","Find a Bike","Найти велосипед")}</span>
                  <span style={{fontSize:11,color:"#bbb",display:"block",marginTop:2,lineHeight:1.4}}>
                    {L("Sürüşe bisikletsiz mi geldin? Kiralık ve ikinci el.","No bike for the ride? Rentals and second-hand.","Приехал без велосипеда? Аренда и б/у.")}
                  </span>
                </span>
                <Ikon ad="oksag" boy={16}/>
              </a>
              <a href={STRAVA_URL} target="_blank" rel="noreferrer" style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 16px",background:"#fafafa",border:"1px solid #eee",borderRadius:14,textDecoration:"none",color:"#000",marginTop:10}}>
                <span style={{fontSize:13,fontWeight:800,display:"flex",alignItems:"center",gap:8}}><span style={{width:8,height:8,borderRadius:"50%",background:"#FC5200",flexShrink:0}}/>NIP Cycling Club — Strava</span>
                <Ikon ad="disari" boy={15}/>
              </a>
            </>
          )}
          {custTab === "vote" && (
            <>
              {feedDurum("polls", feeds.polls)}
              {feeds.polls?.length === 0 && (
                <div style={{textAlign:"center",color:"#666666",padding:30,fontSize:13,lineHeight:1.6}}>
                  {L("Şu an açık oylama yok — yakında yeni sorular","No open polls right now — new questions soon","Сейчас нет открытых голосований — скоро новые вопросы")}
                </div>
              )}
              {(feeds.polls || []).map(poll => {
                const res = pollResults[poll.id] || {};
                const mine = myVotes[poll.id];
                const voted = !!(mine && (mine.option_id || mine.free_text));
                const total = Number(res.total || 0);
                return (
                  <div key={poll.id} style={{background:"#fafafa",border:"1px solid #eee",borderRadius:16,padding:"14px 14px 12px",marginBottom:14}}>
                    <div style={{fontSize:15,fontWeight:800,lineHeight:1.35,marginBottom:10}}>{pollQ(poll)}</div>
                    {(poll.options || []).map(o => {
                      const n = Number(res.counts?.[o.id] || 0);
                      const pct = total > 0 ? Math.round((n / total) * 100) : 0;
                      const picked = mine?.option_id === o.id;
                      return (
                        <button key={o.id} onClick={() => sendVote(poll, o.id, null)} disabled={voteBusy === poll.id}
                          style={{position:"relative",overflow:"hidden",width:"100%",textAlign:"left",marginBottom:7,padding:"12px 14px",
                                  background:"#fff",border:"1.5px solid "+(picked?"#000":"#e6e6e6"),borderRadius:12,
                                  fontSize:14,fontWeight:picked?800:600,cursor:"pointer",fontFamily:"inherit",color:"#000"}}>
                          {voted && <span style={{position:"absolute",inset:0,width:pct+"%",background:picked?"#000":"#ececec",opacity:picked?0.09:1,transition:"width .35s"}}/>}
                          <span style={{position:"relative",display:"flex",justifyContent:"space-between",gap:10,alignItems:"center"}}>
                            <span>{picked && <Ikon ad="onay" boy={14} style={{marginRight:6}}/>}{optLabel(o)}</span>
                            {voted && <span style={{fontSize:12,fontWeight:800,color:"#666",flexShrink:0}}>{L("%" + pct, pct + "%", pct + "%")}</span>}
                          </span>
                        </button>
                      );
                    })}
                    {poll.allow_free_text && (
                      <div style={{display:"flex",gap:6,marginTop:(poll.options||[]).length?8:0}}>
                        <input value={freeAnswer[poll.id] || ""} onChange={e => setFreeAnswer(s => ({ ...s, [poll.id]: e.target.value }))}
                          maxLength={140} placeholder={L("Kendi cevabını yaz…","Write your own answer…","Напишите свой вариант…")}
                          style={{flex:1,minWidth:0,padding:"11px 13px",background:"#fff",border:"1.5px solid #e6e6e6",borderRadius:12,fontSize:14,outline:"none",fontFamily:"inherit"}}/>
                        <button onClick={() => sendVote(poll, null, (freeAnswer[poll.id] || "").trim())}
                          disabled={voteBusy === poll.id || !(freeAnswer[poll.id] || "").trim()}
                          style={{padding:"11px 16px",background:(freeAnswer[poll.id]||"").trim()?"#000":"#ddd",color:(freeAnswer[poll.id]||"").trim()?"#fff":"#999",
                                  border:"none",borderRadius:12,fontSize:13,fontWeight:800,cursor:"pointer",flexShrink:0,fontFamily:"inherit"}}>
                          {L("Gönder","Send","Отправить")}
                        </button>
                      </div>
                    )}
                    {mine?.free_text && (
                      <div style={{fontSize:12,color:"#444444",fontWeight:700,marginTop:8}}>
                        <Ikon ad="onay" boy={13} style={{marginRight:5}}/>{L("Cevabın alındı","Your answer is in","Ваш ответ принят")}: “{mine.free_text}”
                      </div>
                    )}
                    <div style={{fontSize:11,color:"#666666",marginTop:9,lineHeight:1.5}}>
                      {voted
                        ? L(total + " kişi oy verdi · fikrini değiştirebilirsin", total + " people voted · you can change your mind", "Проголосовало: " + total + " · можно передумать")
                        : L("Oyla, sonucu gör","Vote to see the results","Проголосуйте, чтобы увидеть результаты")}
                    </div>
                  </div>
                );
              })}
              <div style={{fontSize:11,color:"#666666",textAlign:"center",marginTop:4,lineHeight:1.6}}>
                {L("Cevaplarını okuyoruz — bazıları menüde ve çalma listesinde karşına çıkacak ♥",
                   "We read every answer — some will show up on the menu and the playlist ♥",
                   "Мы читаем все ответы — часть из них появится в меню и плейлисте ♥")}
              </div>
            </>
          )}
          {custTab === "shop" && shopCats.length > 0 && (
            <div style={{marginBottom:18}}>
              {shopCats.map(sc => {
                const prods = shopProductsByCat[sc.id] || [];
                if (!prods.length) return null;
                const scTag = (["en","ru"].includes(lang) ? sc["shop_tag_" + lang] : sc.shop_tag) || sc.shop_tag;
                const scDesc = (["en","ru"].includes(lang) ? sc["description_" + lang] : sc.description) || sc.description;
                return (
                  <div key={sc.id} style={{marginBottom:16,background:"#fafafa",border:"1px solid #eee",borderRadius:16,padding:"14px 12px 12px"}}>
                    <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap",padding:"0 2px"}}>
                      <div style={{fontSize:17,fontWeight:800,letterSpacing:"0.2px"}}>{cName(sc)}</div>
                      {scTag && <span style={{fontSize:12,fontWeight:600,letterSpacing:"0.2px",padding:"3px 9px",background:"#000",color:"#fff",borderRadius:20,textTransform:"uppercase"}}>{scTag}</span>}
                    </div>
                    {scDesc && <div style={{fontSize:12,color:"#666",lineHeight:1.5,margin:"5px 2px 0"}}>{scDesc}</div>}

                    {/* Alt gruplar: once "Şapkalar / Takılar" gibi secenekler, secilince o grubun urunleri */}
                    {(() => {
                      const groups = [...new Set(prods.map(p => p.shop_group).filter(Boolean))];
                      if (!groups.length) return null;
                      const open = openGroup[sc.id];
                      return (
                        <div style={{display:"flex",gap:6,flexWrap:"wrap",marginTop:11}}>
                          {groups.map(g => {
                            const sel = open === g;
                            const n = prods.filter(p => p.shop_group === g).length;
                            return (
                              <button key={g} onClick={() => setOpenGroup(s => ({ ...s, [sc.id]: sel ? null : g }))}
                                style={{padding:"9px 14px",background:sel?"#000":"#fff",color:sel?"#fff":"#333",
                                        border:"1.5px solid "+(sel?"#000":"#e2e2e2"),borderRadius:22,fontSize:13,
                                        fontWeight:sel?800:600,cursor:"pointer",fontFamily:"inherit"}}>
                                {gLabel(g)} <span style={{opacity:0.55,fontWeight:600}}>{n}</span>
                              </button>
                            );
                          })}
                          {prods.some(p => !p.shop_group) && (
                            <button onClick={() => setOpenGroup(s => ({ ...s, [sc.id]: open === "__diger" ? null : "__diger" }))}
                              style={{padding:"9px 14px",background:open==="__diger"?"#000":"#fff",color:open==="__diger"?"#fff":"#333",
                                      border:"1.5px solid "+(open==="__diger"?"#000":"#e2e2e2"),borderRadius:22,fontSize:13,
                                      fontWeight:open==="__diger"?800:600,cursor:"pointer",fontFamily:"inherit"}}>
                              {L("Diğer","Other","Другое")} <span style={{opacity:0.55,fontWeight:600}}>{prods.filter(p => !p.shop_group).length}</span>
                            </button>
                          )}
                        </div>
                      );
                    })()}

                    {/* TEK SUTUN. Iki sutunda urun adi kirpiliyordu ("Bisiklet
                        tisortu" -> "Bisiklet ti...") ve gorsel kucucuk kaliyordu. */}
                    <div style={{display:"flex",flexDirection:"column",marginTop:8}}>
                      {visibleShopProds(sc, prods).map((p, pi, dizi) => {
                        const fp = calcPrice(p);
                        const soldOut = p.sold_out_today;
                        const cartIdx = cart.findIndex(ci => ci.product.id === p.id && !ci.options);
                        const inCart = cartIdx >= 0 ? cart[cartIdx].quantity : 0;
                        return (
                          <div key={p.id} style={{display:"flex",gap:12,padding:"13px 2px",alignItems:"center",
                                                  borderBottom: pi < dizi.length - 1 ? "1px solid #f0f0f0" : "none",
                                                  opacity:soldOut?0.4:1}}>
                            {/* Gorsel yalniz kendi urunlerimizde — bkz. kendiMarkamiz() */}
                            {kendiMarkamiz(p, sc) && (p.image_url
                              ? <img src={p.image_url} alt="" loading="lazy" decoding="async" style={{width:70,height:70,objectFit:"cover",borderRadius:8,flexShrink:0}}/>
                              : <span style={{width:70,height:70,background:"#f2f2f2",borderRadius:8,flexShrink:0,display:"block"}}></span>)}
                            <div style={{flex:1,minWidth:0}}>
                              <div style={{fontSize:15,fontWeight:700,lineHeight:1.3}}>{pName(p)}</div>
                              {pDesc(p) && <div style={{fontSize:12,color:"#666",lineHeight:1.35,marginTop:2}}>{pDesc(p)}</div>}
                              {soldOut && <div style={{fontSize:12,color:"#666",lineHeight:1.35,marginTop:2}}>{L("Tükendi","Sold out","Распродано")}</div>}
                              <div style={{fontSize:15,fontWeight:800,marginTop:5}}>{para(fp)}</div>
                              {p.has_options && !soldOut && <div style={{fontSize:10,color:"#000",fontWeight:700,letterSpacing:"0.4px",marginTop:3}}>{t.optional}</div>}
                            </div>
                            {soldOut ? (
                              <button onClick={() => haberVer(p)} disabled={haberVerilen[p.id]}
                                style={{flexShrink:0,fontSize:11,fontWeight:700,border:"1px solid "+(haberVerilen[p.id]?"#ccc":"#000"),
                                        background:"transparent",color:haberVerilen[p.id]?"#999":"#000",padding:"8px 10px",
                                        borderRadius:8,cursor:haberVerilen[p.id]?"default":"pointer",fontFamily:"inherit",whiteSpace:"nowrap"}}>
                                {haberVerilen[p.id]
                                  ? <><Ikon ad="onay" boy={13} style={{marginRight:4}}/>{L("Haber vereceğiz","We'll tell you","Сообщим")}</>
                                  : L("Haber ver","Notify me","Сообщить")}
                              </button>
                            ) : (inCart > 0 && !p.has_options ? (
                              <div style={{display:"flex",alignItems:"center",gap:6,background:"#000",borderRadius:24,padding:"3px 5px",flexShrink:0}}>
                                <button onClick={() => updateQty(cartIdx, -1)} style={{width:44,height:44,background:"transparent",color:"#fff",border:"none",fontSize:17,cursor:"pointer",fontWeight:700,padding:0}}>−</button>
                                <span style={{color:"#fff",fontSize:14,fontWeight:700,minWidth:16,textAlign:"center"}}>{inCart}</span>
                                <button onClick={() => updateQty(cartIdx, +1)} style={{width:44,height:44,background:"transparent",color:"#fff",border:"none",fontSize:17,cursor:"pointer",fontWeight:700,padding:0}}>+</button>
                              </div>
                            ) : (
                              <button onClick={() => onProductTap(p)} aria-label={L("Sepete ekle","Add to cart","В корзину")}
                                style={{width:44,height:44,flexShrink:0,background:"transparent",color:"#000",border:"none",borderRadius:8,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>
                                <Ikon ad="ekle" boy={22}/>
                              </button>
                            ))}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
          {(custTab === "shop" || custTab === "blog") && (
            <>
              {feedDurum(custTab, postFeeds[custTab])}
              {postFeeds[custTab]?.length === 0 && !(custTab === "shop" && shopCats.length > 0) && (
                <div style={{textAlign:"center",color:"#666666",padding:30,fontSize:13}}>
                  {L("Yakında","Coming soon","Скоро")}
                </div>
              )}
              {(postFeeds[custTab] || []).map(p => {
                const Card = p.link_url ? "a" : "div";
                return (
                <Card key={p.id} {...(p.link_url ? { href: p.link_url, target: "_blank", rel: "noreferrer" } : {})}
                  style={{display:"block",textDecoration:"none",color:"#000",background:"#fafafa",border:"1px solid #eee",borderRadius:14,overflow:"hidden",marginBottom:14}}>
                  {(p.images || []).length > 0 && (
                    <div style={{display:"flex",gap:6,overflowX:"auto",padding:(p.images.length>1?"10px 10px 0":"0")}}>
                      {/* loading=lazy: liste asagi kaydirilmadan gorseller inmez;
                          Shop/Blog sekmesi acilinca tek seferde 10 foto yuklenmesin. */}
                      {p.images.map((u, i) => (
                        <img key={i} src={u} alt="" loading="lazy" decoding="async" style={p.images.length > 1
                          ? {width:230,height:230,borderRadius:10,objectFit:"cover",flexShrink:0}
                          : {width:"100%",height:230,objectFit:"cover",display:"block"}}/>
                      ))}
                    </div>
                  )}
                  <div style={{padding:"12px 14px"}}>
                    <div style={{fontSize:16,fontWeight:800,display:"flex",justifyContent:"space-between",alignItems:"center",gap:8}}>
                      <span>{postTitle(p)}</span>
                      {p.link_url && <span style={{color:"#666666",flexShrink:0,display:"flex"}}><Ikon ad="disari" boy={14}/></span>}
                    </div>
                    {postBody(p) && <div style={{fontSize:13,color:"#444",marginTop:6,lineHeight:1.6,whiteSpace:"pre-wrap"}}>{postBody(p)}</div>}
                    {custTab === "shop" ? (
                      <div style={{display:"inline-block",marginTop:10,padding:"6px 12px",background:"#000",color:"#FFFFFF",borderRadius:10,fontSize:11,fontWeight:800}}>
                        <Ikon ad="kart" boy={13} style={{marginRight:5}}/>{L("Kasadan alabilirsin","Available at the counter","Можно купить на кассе")}
                      </div>
                    ) : (
                      <div style={{fontSize:10,color:"#666666",marginTop:8}}>{new Date(p.created_at).toLocaleDateString(dateLocale,{day:"numeric",month:"long"})}</div>
                    )}
                  </div>
                </Card>
                );
              })}
              {custTab === "shop" && MARKA.instagram && (
                <a href={MARKA.instagram} target="_blank" rel="noreferrer" style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 16px",background:"#fafafa",border:"1px solid #eee",borderRadius:14,textDecoration:"none",color:"#000",marginTop:4}}>
                  <span style={{fontSize:13,fontWeight:800,display:"flex",alignItems:"center",gap:8}}><Ikon ad="kamera" boy={16}/>Instagram — @{MARKA.instagram.replace(/^https?:\/\/(www\.)?instagram\.com\//, "").replace(/\/$/, "")}</span>
                  <Ikon ad="disari" boy={15}/>
                </a>
              )}
              {custTab === "blog" && (
                <a href={GOOGLE_RATE_URL} target="_blank" rel="noreferrer" style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"14px 16px",background:"#000",color:"#fff",borderRadius:14,textDecoration:"none",marginTop:4}}>
                  <span style={{fontSize:13,fontWeight:800,display:"flex",alignItems:"center",gap:8}}><Ikon ad="yildiz" boy={16}/>{L("Bizi Google'da değerlendir","Rate us on Google","Оцените нас в Google")}</span>
                  <Ikon ad="disari" boy={15}/>
                </a>
              )}
            </>
          )}
        </div>
      )}

      {custTab === "menu" && (
      <div ref={listeRef} style={{padding:"14px 16px"}}>
        {visibleProducts.length === 0 && (aramaTerimi ? (
          <div style={{textAlign:"center",color:"#666666",padding:"40px 12px",fontSize:14,lineHeight:1.5}}>
            <div style={{overflowWrap:"anywhere"}}>{L(`“${menuSearch.trim()}” için sonuç yok`, `No results for “${menuSearch.trim()}”`, `По запросу «${menuSearch.trim()}» ничего не найдено`)}</div>
            <button onClick={() => setMenuSearch("")}
              style={{marginTop:14,minHeight:44,padding:"0 20px",background:"#fff",color:"#000",border:"1.5px solid #000",borderRadius:999,fontSize:14,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
              {L("Aramayı temizle","Clear search","Очистить поиск")}
            </button>
          </div>
        ) : (
          <div style={{textAlign:"center",color:"#666666",padding:40,fontSize:13}}>{t.category_empty}</div>
        ))}
        {productSections.map(sec => (
        <div key={sec.key}>
        {sec.title && (
          <div style={{fontSize:15,fontWeight:800,letterSpacing:"0.8px",color:"#000",textTransform:"uppercase",padding:"26px 0 4px"}}>{sec.title}</div>
        )}
        {sec.hours && (
          <div style={{fontSize:11,color:"#666666",fontWeight:600,padding:sec.title?"0 0 6px":"14px 0 6px"}}>
            <Ikon ad="saat" boy={13} style={{marginRight:5}}/>{sec.hours} · {t.order_hours}
          </div>
        )}
        {sec.items.map(p => {
          const fp = calcPrice(p);
          const dis = fp < Number(p.price);
          const blocked = blockedInfo(p);
          const isFaded = !!blocked;
          const soldOut = p.sold_out_today || secenektenTukendi(p);
          const cartIdx = cart.findIndex(c => c.product.id === p.id && !c.options);
          const inCart = cartIdx >= 0 ? cart[cartIdx].quantity : 0;
          // Secenekli urun sepette ayri satirlar olarak durur (her secim ayri);
          // "+" dugmesinde toplam adedi rozet olarak goster.
          const secAdet = p.has_options ? cart.reduce((s, c) => c.product.id === p.id ? s + c.quantity : s, 0) : 0;
          // Siparis edilemeyen satir solar AMA "neden" yazisi (saat araligi,
          // tukendi nedeni) tam opak kalir: eskiden o da soluyordu.
          const sol = soldOut || isFaded ? 0.45 : 1;
          return (
            <div key={p.id + "-" + p.category_id} style={{display:"flex",gap:12,padding:"14px 0",borderBottom:"1px solid #f0f0f0"}}>
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:15,fontWeight:700,color:"#000",lineHeight:1.3,opacity:sol}}>{pName(p)}</div>
                {pDesc(p) && <div style={{fontSize:12,color:"#666",marginTop:3,lineHeight:1.4,opacity:sol}}>{pDesc(p)}</div>}
                {blocked && (
                  <div style={{fontSize:12,color:"#000000",marginTop:3,fontWeight:600}}>
                    {blocked.window
                      ? `${hhmm(blocked.start)} – ${hhmm(blocked.end)} ${t.order_between}`
                      : `${hhmm(blocked.end)} – ${hhmm(blocked.start)} ${t.order_between}`}
                  </div>
                )}
                {(() => {
                  // Sure once urunden, yoksa kategorisinden gelir. 152 urune tek
                  // tek girmek yerine kategoriye bir varsayilan yazmak yetsin.
                  if (!p.show_prep_time) return null;
                  const dk = p.prep_time_minutes
                    || categories.find(c => c.id === p.category_id)?.prep_time_minutes;
                  if (!dk) return null;
                  return <div style={{fontSize:12,color:"#666666",marginTop:4,display:"flex",alignItems:"center",gap:5,opacity:sol}}><Ikon ad="vardiya" boy={13}/><span>~{dk} {L("dk","min","мин")}</span></div>;
                })()}
                {soldOut && <div style={{fontSize:12,color:"#A34A3A",marginTop:4,fontWeight:600}}>{p.unavailable_reason || t.sold_out}</div>}
                {p.has_options && !soldOut && <div style={{fontSize:12,color:"#000000",marginTop:3,fontWeight:600,letterSpacing:"0.2px",opacity:sol}}>{t.optional}</div>}
                <div style={{display:"flex",alignItems:"center",gap:10,marginTop:8,opacity:sol}}>
                  {dis && <span style={{fontSize:12,color:"#666666",textDecoration:"line-through"}}>{para(p.price)}</span>}
                  <span style={{fontSize:15,fontWeight:800,color:"#000"}}>{para(fp)}</span>
                  {/* Ustu cizili fiyatin nedeni. Yalniz happy hour HERKESE aciksa
                      etiket cikar; uyelere ozel duzende nedeni alttaki "Üye
                      fiyatı · …" satiri soyler (uyeSatiri). */}
                  {dis && hhUygulandi(p) && !hhSadeceUye && <span style={{fontSize:11,padding:"2px 6px",border:"1px solid #000",borderRadius:6,fontWeight:700,letterSpacing:"0.3px",whiteSpace:"nowrap"}}>{t.happy_hour}</span>}
                  {p.currency === "EUR" && p.price_eur != null && (
                    <span style={{fontSize:12,color:"#666666",fontWeight:600}}>· €{Number(p.price_eur)}</span>
                  )}
                  {/* Turist ipucu: satis TL, bu yaklasik karsilik (asagi yuvarli). */}
                  {p.currency !== "EUR" && eur(fp) && (
                    <span style={{fontSize:12,color:"#9A9A9A",fontWeight:500}}>{eur(fp)}</span>
                  )}
                  {memberPriceFor(p) != null && memberPriceFor(p) <= fp && <span style={{fontSize:12,padding:"2px 6px",background:"#000",color:"#FFFFFF",borderRadius:6,fontWeight:600,letterSpacing:"0.2px"}}>{L("SANA ÖZEL","YOUR PRICE","ВАША ЦЕНА")}</span>}
                </div>
                {(() => {
                  // Happy hour / indirim yalniz uyelere: uye olmayan liste fiyatini
                  // gorur, altinda uye fiyati ve giris cagrisi (sahip 24.10).
                  // Happy hour urununde saat ve fiyat HER ZAMAN yazar (saat disinda da):
                  // "Üyelere özel · 21:00–09:00 arası ₺200" (sahip 12.11).
                  // Uye, dugme olmayan "Üye fiyatı · …" satirini gorur (sahip 26.11).
                  const uyeYazi = uyeSatiri(p, fp);
                  if (uyeYazi) return (
                    <div style={{marginTop:6,fontSize:12,color:"#000",fontWeight:700,display:"flex",alignItems:"center",gap:5,lineHeight:1.35,opacity:sol}}>
                      <Ikon ad="uye" boy={12} style={{flexShrink:0}}/><span>{uyeYazi}</span>
                    </div>
                  );
                  const cagri = uyeCagrisi(p, fp);
                  if (!cagri) return null;
                  return (
                    <button onClick={uyeOlAc} style={{marginTop:2,background:"none",border:"none",padding:0,minHeight:44,fontSize:12,color:"#000",fontWeight:700,cursor:"pointer",fontFamily:"inherit",textAlign:"left",display:"flex",alignItems:"center",gap:5,lineHeight:1.35,opacity:sol}}>
                      <Ikon ad="uye" boy={12} style={{flexShrink:0}}/><span>{cagri.yazi}</span>
                    </button>
                  );
                })()}
              </div>
              {!soldOut && !isFaded && (
                <div style={{display:"flex",alignItems:"center",flexShrink:0}}>
                  {inCart > 0 && !p.has_options ? (
                    <div style={{display:"flex",alignItems:"center",gap:8,background:"#000",borderRadius:24,padding:"4px 6px"}}>
                      <button onClick={() => updateQty(cartIdx, -1)} aria-label={L("Azalt","Decrease","Меньше")} style={{width:44,height:44,background:"transparent",color:"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700}}>−</button>
                      <div style={{minWidth:18,textAlign:"center",color:"#fff",fontSize:14,fontWeight:800}}>{inCart}</div>
                      <button onClick={() => updateQty(cartIdx, +1)} aria-label={L("Artır","Increase","Больше")} style={{width:44,height:44,background:"transparent",color:"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700}}>+</button>
                    </div>
                  ) : (
                    // Ekle dugmesi: 2px cerceveli, 900 kalinlikta "+" fazla sertti.
                    // Cizgi ikon (Ikon "ekle") ayni 44px dokunma alanini korur,
                    // satirin icinde bagirmaz.
                    <button onClick={() => onProductTap(p)}
                      aria-label={L("Sepete ekle","Add to cart","В корзину") + (secAdet > 0 ? L(` — sepette ${secAdet} adet`, ` — ${secAdet} in cart`, ` — в корзине: ${secAdet}`) : "")}
                      style={{position:"relative",width:44,height:44,flexShrink:0,background:"transparent",color:"#000",border:"none",borderRadius:8,cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>
                      <Ikon ad="ekle" boy={22}/>
                      {secAdet > 0 && <span aria-hidden="true" style={{position:"absolute",top:0,right:0,minWidth:18,height:18,padding:"0 4px",boxSizing:"border-box",borderRadius:9,background:"#000",color:"#fff",fontSize:11,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center",fontVariantNumeric:"tabular-nums"}}>{secAdet}</span>}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        </div>
        ))}
      </div>
      )}

      {cart.length > 0 && (
        <div style={{position:"fixed",bottom:susBarActive?128:84,left:14,right:14,zIndex:40}}>
          <button onClick={() => setCheckoutOpen(true)} style={{width:"100%",padding:"16px 20px",background:"#000",color:"#fff",border:"none",borderRadius:14,fontSize:15,fontWeight:800,cursor:"pointer",boxShadow:"0 6px 20px rgba(0,0,0,0.35)",display:"flex",justifyContent:"space-between",alignItems:"center"}}>
            <span style={{display:"flex",alignItems:"center",gap:8}}><Ikon ad="sepet" boy={16}/>{t.cart} ({cartCount})</span>
            <span>{para(cartTotal)}{eur(cartTotal) ? " " + eur(cartTotal) : ""} · {t.continue}<Ikon ad="oksag" boy={14} style={{marginLeft:6}}/></span>
          </button>
        </div>
      )}

      {susBarActive && (
        <button onClick={() => setBrowsing(false)} style={{position:"fixed",bottom:76,left:14,right:14,zIndex:45,display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px",background:"#000000",color:"#FFFFFF",border:"none",borderRadius:12,fontSize:13,fontWeight:800,cursor:"pointer",boxShadow:"0 4px 16px rgba(0,0,0,0.25)"}}>
          <span style={{display:"flex",alignItems:"center",gap:7}}>
            {orderStage === "ready"
              ? <><Ikon ad="zil" boy={15}/>{L("Siparişin hazır","Your order is ready","Ваш заказ готов")}</>
              : <><Ikon ad="mutfak" boy={15}/>{L("Siparişin hazırlanıyor","Your order is being prepared","Ваш заказ готовится")}</>}
          </span>
          <Ikon ad="oksag" boy={15}/>
        </button>
      )}

      {CUST_TABS.length > 1 && (
      <nav aria-label={L("Bölümler","Sections","Разделы")} style={{position:"fixed",bottom:0,left:0,right:0,background:"#fff",borderTop:"1px solid #eee",display:"flex",justifyContent:"space-around",padding:"8px 0 16px",zIndex:50,boxShadow:"0 -2px 12px rgba(0,0,0,0.06)"}}>
        {CUST_TABS.map(tab => (
          <button key={tab.key} onClick={() => { setCustTab(tab.key); if (tab.key !== custTab) window.scrollTo(0, 0); }}
            aria-current={custTab === tab.key ? "page" : undefined}
            style={{display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:2,background:"none",border:"none",cursor:"pointer",color:custTab===tab.key?"#000":"#666",padding:"6px 8px",minWidth:52,minHeight:48,fontFamily:"inherit"}}>
            <Ikon ad={tab.icon} boy={21}/>
            <span style={{fontSize:11,fontWeight:custTab===tab.key?800:600,letterSpacing:"0.3px"}}>{tab[["en","ru"].includes(lang)?lang:"tr"]}</span>
          </button>
        ))}
      </nav>
      )}

      {rezForm && (
        <MusteriSheet etiket={L("Rezervasyon","Reservation","Бронирование")} onKapat={() => !rezForm.busy && setRezForm(null)}
          kilit kapatDugmesi={!!rezForm.sonuc} kapatEtiket={L("Kapat","Close","Закрыть")}>
            {rezForm.sonuc ? (
              <>
                <div style={{fontSize:18,fontWeight:800,marginBottom:6,display:"flex",alignItems:"center",gap:8}}>
                  <Ikon ad="onay" boy={18}/>
                  {rezForm.bilgi?.durum === "approved"
                    ? L("Rezervasyonun onaylı","Your reservation is confirmed","Ваша бронь подтверждена")
                    : rezForm.bilgi?.zaten
                      ? L("Bu etkinlik için talebin zaten var","You already have a request for this event","У вас уже есть заявка на это событие")
                      : L("Talebin alındı","Request received","Заявка принята")}
                </div>
                <div style={{fontSize:13,color:"#444",lineHeight:1.6,marginBottom:14}}>
                  {rezForm.ev.name} · {fmtDay(rezForm.ev.date)}{rezForm.ev.time ? " · " + rezForm.ev.time : ""}<br/>
                  {rezForm.bilgi?.durum === "approved"
                      ? L("Kapıda bu kodu göster:","Show this code at the door:","Покажите этот код на входе:")
                      : rezForm.bilgi?.eposta
                        ? L("Onaylanınca e-posta ile haber vereceğiz. Durumu bu sayfada, Rezervasyonlarım altında görürsün. Kapıda bu kodu göster:","We will e-mail you once it is confirmed. You can follow it on this page under My reservations. Show this code at the door:","Сообщим по e-mail после подтверждения. Статус виден на этой странице в разделе «Мои брони». Покажите этот код на входе:")
                        : L("Onaylanınca telefonundan haber vereceğiz. Durumu bu sayfada, Rezervasyonlarım altında görürsün. Kapıda bu kodu göster:","We will message you once it is confirmed. You can follow it on this page under My reservations. Show this code at the door:","Сообщим по телефону после подтверждения. Статус виден на этой странице в разделе «Мои брони». Покажите этот код на входе:")}
                </div>
                <div style={{fontSize:26,fontWeight:900,letterSpacing:"3px",textAlign:"center",padding:"14px",background:"#f5f5f5",borderRadius:12,marginBottom:14}}>{rezForm.sonuc}</div>
                <button onClick={() => setRezForm(null)} style={{width:"100%",minHeight:48,padding:"14px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>{L("Tamam","Done","Готово")}</button>
              </>
            ) : (
              <>
                <div style={{display:"flex",alignItems:"flex-start",gap:10}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontSize:18,fontWeight:800,marginBottom:2}}>{rezForm.ev.name}</div>
                    <div style={{fontSize:12.5,color:"#666666",marginBottom:16}}>{fmtDay(rezForm.ev.date)}{etkinlikSaati(rezForm.ev)}{rezForm.ev.genre ? " · " + rezForm.ev.genre : ""}</div>
                  </div>
                  <button onClick={() => !rezForm.busy && setRezForm(null)} aria-label={L("Kapat","Close","Закрыть")} style={{width:44,height:44,margin:"-10px -10px 0 0",background:"none",border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,color:"#000"}}><Ikon ad="kapat" boy={18}/></button>
                </div>
                {etkinlikAfisi(rezForm.ev) && (
                  <a href={etkinlikAfisi(rezForm.ev)} target="_blank" rel="noopener noreferrer"
                    aria-label={L("Afişi büyüt","View full poster","Открыть афишу") + " · " + rezForm.ev.name}
                    style={{display:"block",marginBottom:14}}>
                    <img src={etkinlikAfisi(rezForm.ev)} alt={rezForm.ev.name} decoding="async"
                      style={{display:"block",width:"100%",height:"auto",maxHeight:"44vh",objectFit:"contain"}}
                      onError={e => { e.currentTarget.parentElement.style.display = "none"; }} />
                  </a>
                )}
                {rezForm.ev.note && (
                  <div style={{fontSize:12.5,color:"#444",lineHeight:1.5,background:"#f7f7f7",borderRadius:12,padding:"10px 12px",marginBottom:12,whiteSpace:"pre-line"}}>{rezForm.ev.note}</div>
                )}
                {girisMetni(rezForm.ev, rezForm.guest_count) && (
                  <div data-giris style={{fontSize:13,fontWeight:700,lineHeight:1.5,border:"1px solid #e8e8e8",borderRadius:12,padding:"10px 12px",marginBottom:12,fontVariantNumeric:"tabular-nums"}}>
                    {girisMetni(rezForm.ev, rezForm.guest_count)}
                  </div>
                )}
                {rezDolu(rezForm.ev) ? (
                  <div role="status" style={{fontSize:14,fontWeight:700,textAlign:"center",padding:"18px 12px",background:"#f5f5f5",borderRadius:12}}>
                    {L("Bu etkinliğin kapasitesi doldu.","This event is full.","На это событие мест больше нет.")}
                  </div>
                ) : (ozellik("uyelik") && !customer && (rezForm.hata === "uye_gerekli" || rezForm.hata === "seviye_yetersiz" || rezForm.ev.access_type === "members_only")) ? (
                  <>
                    <div role="status" style={{fontSize:14,lineHeight:1.5,padding:"14px 14px",background:"#f5f5f5",borderRadius:12,marginBottom:12}}>
                      <b>{L("Bu etkinlik üyelere özel.","This event is for members.","Это событие только для участников.")}</b><br/>
                      {L("Üyelik ücretsiz ve hemen açılır. Giriş yap, sonra etkinliğe yeniden dokun.","Membership is free and opens right away. Sign in, then tap the event again.","Членство бесплатное и открывается сразу. Войдите и снова нажмите на событие.")}
                    </div>
                    <button onClick={() => { setRezForm(null); uyeOlAc(); }} style={{width:"100%",minHeight:48,padding:"14px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>{t.login_cta}</button>
                  </>
                ) : (
                  <>
                    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#666666",marginBottom:4}} htmlFor="rez-ad">{L("Ad Soyad","Full name","Имя и фамилия")}</label>
                    <input id="rez-ad" value={rezForm.name} onChange={e=>setRezForm(f=>({...f,name:e.target.value}))} autoComplete="name" maxLength={80} style={rezInputS}/>
                    <label style={{display:"block",fontSize:12,fontWeight:700,color:"#666666",marginBottom:4}} htmlFor="rez-tel">{L("Telefon","Phone","Телефон")}</label>
                    <input id="rez-tel" value={rezForm.phone} onChange={e=>setRezForm(f=>({...f,phone:e.target.value,hata:f.hata==="telefon"?null:f.hata}))} placeholder={L("05xx xxx xx xx","+44 7911 123456","+7 912 345 67 89")} type="tel" inputMode="tel" autoComplete="tel" maxLength={24}
                      style={{...rezInputS, borderColor: rezForm.hata === "telefon" ? "#C0392B" : "#eee", marginBottom: 4}}/>
                    <div style={{fontSize:11.5,color:"#666666",lineHeight:1.4,marginBottom:10}}>
                      {L("Yurt dışı numarayı ülke koduyla yaz (+44…).","Not a Turkish number? Start with your country code (+44…).","Не турецкий номер? Начните с кода страны (+7…).")}
                    </div>
                    <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:10}}>
                      <span style={{fontSize:13,fontWeight:700,flex:1}}>{L("Kişi sayısı (sen dahil)","Guests (including you)","Гостей (включая вас)")}</span>
                      <button onClick={()=>rezKisiDegis(-1)} style={{...rezStepS,width:44,height:44}} aria-label={L("Azalt","Decrease","Уменьшить")}>−</button>
                      <span style={{fontSize:16,fontWeight:800,minWidth:24,textAlign:"center"}} aria-live="polite">{rezForm.guest_count}</span>
                      <button onClick={()=>rezKisiDegis(1)} style={{...rezStepS,width:44,height:44}} aria-label={L("Artır","Increase","Увеличить")}>+</button>
                    </div>
                    {(rezForm.misafirler || []).length > 0 && (
                      <div data-misafirler style={{marginBottom:6}}>
                        <div style={{fontSize:12,fontWeight:700,color:"#666666",marginBottom:6}}>{L("Yanındakiler — ad ve soyad","Coming with you — first and last name","С вами — имя и фамилия")}</div>
                        {rezForm.misafirler.map((m, i) => {
                          const kirmizi = (v) => rezForm.hata === "misafir" && !String(v || "").trim();
                          return (
                            <div key={i} style={{display:"flex",gap:8,alignItems:"center"}}>
                              <span style={{fontSize:12,fontWeight:800,color:"#666666",minWidth:18,marginBottom:10}} aria-hidden="true">{i + 2}.</span>
                              <input value={m.ad} onChange={e=>rezMisafirYaz(i,"ad",e.target.value)} placeholder={L("Ad","First name","Имя")} aria-label={L((i + 2) + ". kişi — ad",(i + 2) + ". person — first name",(i + 2) + "-й гость — имя")}
                                autoComplete="off" maxLength={40} style={{...rezInputS,flex:1,minWidth:0,borderColor:kirmizi(m.ad)?"#C0392B":"#eee"}}/>
                              <input value={m.soyad} onChange={e=>rezMisafirYaz(i,"soyad",e.target.value)} placeholder={L("Soyad","Last name","Фамилия")} aria-label={L((i + 2) + ". kişi — soyad",(i + 2) + ". person — last name",(i + 2) + "-й гость — фамилия")}
                                autoComplete="off" maxLength={40} style={{...rezInputS,flex:1,minWidth:0,borderColor:kirmizi(m.soyad)?"#C0392B":"#eee"}}/>
                            </div>
                          );
                        })}
                      </div>
                    )}
                    <input value={rezForm.note} onChange={e=>setRezForm(f=>({...f,note:e.target.value}))} placeholder={L("Not (isteğe bağlı)","Note (optional)","Примечание (необязательно)")} maxLength={300} style={rezInputS}/>
                    {rezKural(rezForm.ev) && (
                      <div style={{border:"1px solid " + (rezForm.hata === "kural" ? "#C0392B" : "#e8e8e8"),borderRadius:12,padding:"12px 12px 4px",marginBottom:12}}>
                        <div style={{fontSize:12,fontWeight:800,marginBottom:6}}>{L("Etkinlik kuralları","Event rules","Правила события")}</div>
                        <div style={{fontSize:12.5,color:"#444",lineHeight:1.55,whiteSpace:"pre-line",maxHeight:150,overflowY:"auto",marginBottom:8}}>{rezKural(rezForm.ev)}</div>
                        <label style={{display:"flex",alignItems:"center",gap:10,minHeight:44,cursor:"pointer",fontSize:13,fontWeight:700}}>
                          <input type="checkbox" checked={!!rezForm.kural} onChange={e=>setRezForm(f=>({...f,kural:e.target.checked,hata:f.hata==="kural"?null:f.hata}))} style={{width:20,height:20,accentColor:"#000",flexShrink:0}}/>
                          {L("Kuralları okudum, kabul ediyorum","I have read and accept the rules","Я прочитал(а) и принимаю правила")}
                        </label>
                      </div>
                    )}
                    <button onClick={rezGonder} disabled={rezForm.busy} style={{width:"100%",minHeight:48,padding:"14px",background:rezForm.busy?"#DDDDDD":"#000",color:rezForm.busy?"#666":"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:rezForm.busy?"default":"pointer",fontFamily:"inherit"}}>
                      {rezForm.busy ? L("Gönderiliyor…","Sending…","Отправляем…") : L("Rezervasyon iste","Request a reservation","Отправить заявку")}
                    </button>
                    <div style={{fontSize:11.5,color:"#666666",lineHeight:1.5,marginTop:10,textAlign:"center"}}>
                      {L("Talebin onaya düşer; onaylanınca haber veririz. Adın, telefonun ve yanındakilerin adları yalnız bu rezervasyon için kullanılır.","Your request goes for approval; we will let you know once it is confirmed. Your name, phone and your guests' names are used only for this reservation.","Заявка уходит на подтверждение; сообщим, когда подтвердим. Ваше имя, телефон и имена гостей используются только для этой брони.")}
                    </div>
                    {kvkkDoc && (
                      <button type="button" onClick={() => setKvkkMetinOpen(true)} style={{display:"block",margin:"0 auto",minHeight:44,padding:"0 12px",background:"none",border:"none",color:"#000",fontSize:12,fontWeight:700,textDecoration:"underline",cursor:"pointer",fontFamily:"inherit"}}>{t.kvkk_read}</button>
                    )}
                  </>
                )}
              </>
            )}
        </MusteriSheet>
      )}

      {profileOpen && customer && (
        <MusteriSheet etiket={L("Profilim","My profile","Мой профиль")} onKapat={() => setProfileOpen(false)} kapat="ust"
          kutu={{padding:"20px 18px calc(28px + env(safe-area-inset-bottom))",maxHeight:"85vh"}} kapatEtiket={L("Kapat","Close","Закрыть")}>
            <div style={{display:"flex",alignItems:"center",gap:12,marginBottom:16}}>
              {(profileStats?.cust?.avatar_url || customer.avatar_url) ? (
                <img src={profileStats?.cust?.avatar_url || customer.avatar_url} alt="" referrerPolicy="no-referrer" style={{width:48,height:48,borderRadius:"50%",objectFit:"cover"}}/>
              ) : (
                <div style={{width:48,height:48,borderRadius:"50%",background:"#000",color:"#FFFFFF",display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,fontWeight:800}}>{(customer.name || "?")[0]}</div>
              )}
              <div style={{flex:1,minWidth:0}}>
                <div style={{fontSize:17,fontWeight:800}}>{profileStats?.cust?.name || customer.name}</div>
                <div style={{fontSize:11,color:"#666666",overflow:"hidden",textOverflow:"ellipsis"}}>{profileStats?.cust?.email || customer.email}</div>
              </div>
              <span style={{fontSize:12,padding:"4px 10px",background:"#000",color:"#FFFFFF",borderRadius:10,fontWeight:600,letterSpacing:"0.2px",display:"inline-flex",alignItems:"center",gap:5}}><Ikon ad="yildiz" boy={12}/>{L("ÜYE","MEMBER","УЧАСТНИК")}</span>
            </div>

            {!profileStats ? (
              <div style={{textAlign:"center",color:"#666666",padding:20,fontSize:13}}>...</div>
            ) : (
              <>
                {(profileStats.open?.length > 0 || Number(profileStats.cust?.outstanding_balance || 0) > 0) && (
                  <div style={{background:"#FAF6EE",border:"1px solid #EDE6D8",borderRadius:14,padding:"12px 14px",marginBottom:14}}>
                    {profileStats.open?.length > 0 && (<>
                      <div style={{fontSize:12,fontWeight:800,color:"#5A5348",marginBottom:8}}>
                        <Ikon ad="fatura" boy={13} style={{marginRight:5}}/>{L("Açık hesabın","Open tab","Открытый счёт")} — {para(Math.round(profileStats.open.reduce((t,o)=>t+Number(o.total||0),0)))}
                      </div>
                      {profileStats.open.map(o => (
                        <div key={o.id} style={{display:"flex",justifyContent:"space-between",fontSize:12,color:"#5A5348",padding:"3px 0"}}>
                          <span>{new Date(o.created_at).toLocaleDateString(dateLocale,{day:"numeric",month:"short"})} · {new Date(o.created_at).toLocaleTimeString("tr-TR",{hour:"2-digit",minute:"2-digit"})}</span>
                          <span style={{fontWeight:700}}>{para(Math.round(Number(o.total||0)))}</span>
                        </div>
                      ))}
                      <div style={{fontSize:12,color:"#5A5348",marginTop:6,lineHeight:1.5}}>
                        {L("Kasada ödenince kapanır ve puanların işlenir.","Closes when paid at the counter — that's when your points land.","Закрывается при оплате на кассе — тогда начислятся баллы.")}
                      </div>
                    </>)}
                    {Number(profileStats.cust?.outstanding_balance || 0) > 0 && (
                      <div style={{fontSize:12,fontWeight:700,color:"#A34A3A",marginTop:profileStats.open?.length?8:0}}>
                        <Ikon ad="veresiye" boy={13} style={{marginRight:5}}/>{L("Borç","Balance due","Долг")}: {para(Math.round(Number(profileStats.cust.outstanding_balance)))}
                      </div>
                    )}
                  </div>
                )}
                <div style={{display:"grid",gridTemplateColumns:"1fr 1fr 1fr",gap:8,marginBottom:14}}>
                  <div style={{background:"#f7f7f7",borderRadius:12,padding:"12px 8px",textAlign:"center"}}>
                    <div style={{fontSize:20,fontWeight:800}}>{profileStats.orders}</div>
                    <div style={{fontSize:10,color:"#666666",fontWeight:700}}>{L("SİPARİŞ","ORDERS","ЗАКАЗЫ")}</div>
                  </div>
                  <div style={{background:"#f7f7f7",borderRadius:12,padding:"12px 8px",textAlign:"center"}}>
                    <div style={{fontSize:20,fontWeight:800}}>{para(Math.round(profileStats.totalSpent))}</div>
                    <div style={{fontSize:10,color:"#666666",fontWeight:700}}>{L("HARCAMA","SPENT","ПОТРАЧЕНО")}</div>
                  </div>
                  {/* CUZDAN — harcanabilir bakiye. Seviye bundan degil kazanilan
                      toplam puandan hesaplanir (asagidaki seviye kartinda). */}
                  <div style={{background:"#111",color:"#FFFFFF",borderRadius:12,padding:"12px 8px",textAlign:"center"}}>
                    <div style={{fontSize:20,fontWeight:800,display:"flex",alignItems:"center",justifyContent:"center",gap:5}}><Ikon ad="puan" boy={17}/>{Number(profileStats.cust?.points || 0)}</div>
                    <div style={{fontSize:10,color:"#EDE6D8",fontWeight:700}}>{L("CÜZDAN = " + para(profileStats.cust?.points),"WALLET = " + para(profileStats.cust?.points),"КОШЕЛЁК = " + para(profileStats.cust?.points))}</div>
                  </div>
                </div>

                {(() => {
                  // Seviye KAZANILAN TOPLAM PUANDAN. Cuzdandaki bakiye ayri
                  // gosterilir — puanini harcayan musteri seviye kaybetmesin.
                  // totalSpent: openProfile'da DB / siparis / cuzdan yedegi ile hesaplandi
                  const pts = kazanilanPuan(profileStats.totalSpent ?? profileStats.cust?.total_spent);
                  const cur = [...TIERS].reverse().find(t => pts >= t.min) || TIERS[0];
                  const next = TIERS.find(t => t.min > pts);
                  const pct = next ? Math.min(100, Math.round(((pts - cur.min) / (next.min - cur.min)) * 100)) : 100;
                  const kalan = next ? next.min - pts : 0;
                  return (
                    <div style={{background:"#111",color:"#fff",borderRadius:14,padding:"14px 16px",marginBottom:14}}>
                      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:next?8:0}}>
                        <span style={{fontSize:15,fontWeight:800,display:"flex",alignItems:"center",gap:7}}><Ikon ad={cur.icon} boy={17}/>{L(cur.tr, cur.en, cur.ru)}</span>
                        <span style={{fontSize:11,color:"#bbb",fontVariantNumeric:"tabular-nums"}}>
                          {L(pts.toLocaleString("tr-TR") + " puan kazandın",
                             pts.toLocaleString("tr-TR") + " pts earned",
                             pts.toLocaleString("tr-TR") + " б. заработано")}
                        </span>
                      </div>
                      {next && (<>
                        <div style={{height:6,background:"#333",borderRadius:4,overflow:"hidden"}}>
                          <div style={{width:pct+"%",height:"100%",background:"#FFFFFF"}}/>
                        </div>
                        <div style={{fontSize:11,color:"#bbb",marginTop:6}}>
                          {L(kalan.toLocaleString("tr-TR") + " puan sonra",
                             kalan.toLocaleString("tr-TR") + " pts to",
                             "ещё " + kalan.toLocaleString("tr-TR") + " б. до")}
                          {" "}<Ikon ad={next.icon} boy={13} style={{marginRight:4}}/>{L(next.tr, next.en, next.ru)}
                        </div>
                      </>)}
                    </div>
                  );
                })()}

                {profileStats.top.length > 0 && (
                  <div style={{marginBottom:14}}>
                    <div style={{fontSize:12,color:"#666666",letterSpacing:"0.2px",fontWeight:600,marginBottom:6}}>{L("EN ÇOK ALDIKLARIN","YOUR FAVOURITES","ВАШИ ЛЮБИМЫЕ")}</div>
                    {profileStats.top.map(([n, q]) => (
                      <div key={n} style={{display:"flex",justifyContent:"space-between",padding:"7px 0",borderBottom:"1px solid #f0f0f0",fontSize:13}}>
                        <span style={{fontWeight:600}}>{n}</span><span style={{color:"#666666"}}>×{q}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{marginBottom:14}}>
                  <div style={{fontSize:12,color:"#666666",letterSpacing:"0.2px",fontWeight:600,marginBottom:6}}>{L("SANA ÖZEL FİYATLAR","YOUR MEMBER PRICES","ВАШИ ЦЕНЫ")}</div>
                  {Object.keys(memberDiscounts).length === 0 ? (
                    <div style={{fontSize:12,color:"#666666"}}>{L("Henüz tanımlı fiyatın yok","No special prices yet","Особых цен пока нет")}</div>
                  ) : (
                    Object.keys(memberDiscounts).map(pid => {
                      const p = products.find(x => x.id === pid);
                      if (!p) return null;
                      const mp = memberPriceFor(p);
                      return (
                        <div key={pid} style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"7px 0",borderBottom:"1px solid #f0f0f0",fontSize:13}}>
                          <span style={{fontWeight:600}}>{pName(p)}</span>
                          <span>
                            <span style={{color:"#666666",textDecoration:"line-through",marginRight:8}}>{para(Math.round(Number(p.price)))}</span>
                            <span style={{color:"#444444",fontWeight:800}}>{para(mp)}</span>
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

              </>
            )}

            <div style={{display:"flex",gap:8,marginTop:6}}>
              <button onClick={() => setProfileOpen(false)} style={{flex:2,padding:"13px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:700,cursor:"pointer"}}>{L("Kapat","Close","Закрыть")}</button>
              <button onClick={async () => { await signOut(); setProfileOpen(false); }} style={{flex:1,padding:"13px",background:"#fff",color:"#A34A3A",border:"1px solid #eee",borderRadius:12,fontSize:13,fontWeight:700,cursor:"pointer"}}>{L("Çıkış","Sign out","Выйти")}</button>
            </div>
        </MusteriSheet>
      )}

      {optModal && (
        <MusteriSheet etiket={pName(optModal)} onKapat={() => setOptModal(null)} z={100}
          kutu={{padding:"20px 20px calc(20px + env(safe-area-inset-bottom))",maxWidth:500,maxHeight:"85vh"}} kapatEtiket={L("Kapat","Close","Закрыть")}>
            <div style={{fontSize:20,fontWeight:800,marginBottom:4,paddingRight:36}}>{pName(optModal)}</div>
            <div style={{fontSize:13,color:"#666",marginBottom:18}}>
              {para(calcPrice(optModal, optSelected))}
              {eur(calcPrice(optModal, optSelected)) && <span style={{color:"#9A9A9A",marginLeft:6}}>{eur(calcPrice(optModal, optSelected))}</span>}
            </div>
            {(optModal.options_config?.groups || []).map(group => (
              <div key={group.name} id={"optg-" + group.name} style={{marginBottom:14}}>
                <div style={{fontSize:11,color:"#333",letterSpacing:"1px",fontWeight:700,marginBottom:6}}>
                  {optT(group.name)?.toLocaleUpperCase(lang)}{group.required && <><span style={{color:"#A34A3A",marginLeft:4}}>*</span><span style={{color:"#A34A3A",fontWeight:600,marginLeft:4,letterSpacing:0}}>{L("zorunlu","required","обязательно")}</span></>}
                  {group.multi && <span style={{color:"#666666",fontWeight:600,marginLeft:6}}>· {t.multi_select}</span>}
                </div>
                {optEksik === group.name && <div role="alert" style={{fontSize:12,fontWeight:700,color:"#A34A3A",marginBottom:6}}>{L("Birini seçmelisin","Please choose one","Выберите вариант")}</div>}
                <div style={{display:"flex",flexWrap:"wrap",gap:6}}>
                  {(group.options || []).map(opt => {
                    // Fiyat farki secenek ustunde gorunur — musteri sepette surprizle karsilasmasin
                    const pm = Number(group.price_modifiers?.[opt] || 0);
                    const sel = group.multi ? (optSelected[group.name]||[]).includes(opt) : optSelected[group.name]===opt;
                    // Bagli urun tukendi: secenek gorunur ama secilemez (neden yazili).
                    if (secenekTukendi(group, opt)) return (
                    <button key={opt} disabled aria-disabled="true" style={{padding:"10px 14px",minHeight:44,background:"#f7f7f7",color:"#9A9A9A",border:"1px dashed #ddd",borderRadius:10,fontSize:13,fontWeight:700,cursor:"not-allowed"}}>
                      <span style={{textDecoration:"line-through"}}>{optT(opt)}</span>
                      <span style={{fontSize:11,fontWeight:700,marginLeft:6,color:"#A34A3A"}}>{t.sold_out}</span>
                    </button>
                    );
                    return (
                    <button key={opt} onClick={()=>{setOptEksik(null);setOptSelected(group.multi?{...optSelected,[group.name]:((optSelected[group.name]||[]).includes(opt)?(optSelected[group.name]||[]).filter(x=>x!==opt):[...(optSelected[group.name]||[]),opt])}:{...optSelected,[group.name]:opt});}} style={{padding:"10px 14px",minHeight:44,background:sel?"#000":"#f2f2f2",color:sel?"#fff":"#333",border:"none",borderRadius:10,fontSize:13,fontWeight:700,cursor:"pointer"}}>
                      {optT(opt)}
                      {pm !== 0 && <span style={{fontSize:11,fontWeight:800,marginLeft:5,color:sel?"#FFFFFF":"#666666"}}>{pm > 0 ? "+" : "−"}{para(Math.abs(pm))}</span>}
                    </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <div style={{marginBottom:16}}>
              <div style={{fontSize:11,color:"#333",letterSpacing:"1px",fontWeight:700,marginBottom:6}}>{t.optional_label}</div>
              <input value={optNote} onChange={e=>setOptNote(e.target.value)} placeholder={t.note_optional} style={{width:"100%",padding:"12px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:10,fontSize:14,outline:"none",fontFamily:"inherit"}}/>
            </div>
            {/* Adet secici — secenekleri bir kez isaretleyip birden fazla ekle */}
            <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,padding:"12px 0",borderTop:"1px solid #f0f0f0",marginBottom:12}}>
              <span style={{fontSize:13.5,fontWeight:600}}>{L("Adet","Quantity","Количество")}</span>
              <div style={{display:"flex",alignItems:"center",gap:6,background:"#000",borderRadius:24,padding:"3px 5px",color:"#fff"}}>
                <button onClick={() => setOptAdet(a => Math.max(1, a - 1))} disabled={optAdet <= 1} aria-label={L("Azalt","Decrease","Меньше")}
                  style={{width:44,height:44,background:"transparent",color:optAdet<=1?"#666":"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:optAdet<=1?"default":"pointer",fontWeight:700,fontFamily:"inherit"}}>−</button>
                <div style={{minWidth:20,textAlign:"center",fontSize:14,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{optAdet}</div>
                <button onClick={() => setOptAdet(a => Math.min(20, a + 1))} aria-label={L("Artır","Increase","Больше")}
                  style={{width:44,height:44,background:"transparent",color:"#fff",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700,fontFamily:"inherit"}}>+</button>
              </div>
            </div>
            <div style={{display:"flex",gap:8}}>
              <button onClick={() => setOptModal(null)} style={{flex:1,padding:"14px",background:"#fff",color:"#666",border:"1px solid #ddd",borderRadius:12,fontSize:14,fontWeight:700,cursor:"pointer"}}>{t.cancel}</button>
              <button onClick={confirmOptions} style={{flex:2,padding:"14px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer"}}>{t.add_to_cart} · {para(calcPrice(optModal, optSelected) * optAdet)}</button>
            </div>
        </MusteriSheet>
      )}

      {loginSheet && (
        <MusteriSheet etiket={t.login_title} onKapat={() => !otpBusy && setLoginSheet(false)}
          kilit={otpSent || otpBusy || !!otpEmail.trim()} kapatEtiket={L("Kapat","Close","Закрыть")}>
            <div style={{fontSize:18,fontWeight:800,marginBottom:4,paddingRight:36}}>{t.login_title}</div>
            <div style={{fontSize:12.5,color:"#666666",marginBottom:16}}>{t.login_note}</div>

            {inAppBrowser && (
              <div style={{background:"#FAF6EE",border:"1px solid #EDE6D8",borderRadius:12,padding:"10px 13px",fontSize:12.5,color:"#5A5348",marginBottom:14}}>
                {t.login_inapp}
              </div>
            )}

            {/* KVKK: acik riza checkbox — "kayit olarak kabul" YOK */}
            {kvkkDoc?.version && (
              <label style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:14,cursor:"pointer",
                             ...(kvkkUyari && !kvkkOk ? {border:"1.5px solid #A34A3A",background:"#FBF1EE",borderRadius:10,padding:10} : null)}}>
                <input type="checkbox" checked={kvkkOk} onChange={e=>{setKvkkOk(e.target.checked);setKvkkUyari(false);}}
                  style={{marginTop:1,width:22,height:22,flexShrink:0}}/>
                <span style={{fontSize:12,color:"#333",lineHeight:1.45}}>
                  {kvkkDoc.summary || t.kvkk_check}
                  {" "}
                  <button type="button" onClick={(e)=>{e.preventDefault();setKvkkMetinOpen(true);}}
                    style={{background:"none",border:"none",padding:0,color:"#000",fontWeight:800,textDecoration:"underline",cursor:"pointer",fontFamily:"inherit",fontSize:12}}>
                    {t.kvkk_read}
                  </button>
                  <span style={{color:"#999"}}> · v{kvkkDoc.version}</span>
                </span>
              </label>
            )}

            {!otpSent ? (
              <>
                {/* Google HER ZAMAN gorunur ve ilk sirada. Ic tarayicida (Instagram/
                    WhatsApp) Google'in kendisi OAuth'u reddettigi icin dokununca
                    bozuk Google sayfasi yerine yol gosteren aciklama cikar. */}
                <button onClick={() => {
                  if (inAppBrowser) { bildir(t.login_inapp); return; }
                  if (!kvkkHazirla()) return;
                  // Google /menu'ye doner: masa, sepet ve siparis geri kurulsun.
                  durumYaz({ giris: true, yol: window.location.pathname + window.location.search });
                  signInWithGoogle();
                }}
                  style={{width:"100%",padding:"14px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                  {t.login_google}
                </button>
                <div style={{display:"flex",alignItems:"center",gap:10,margin:"14px 0",color:"#666666",fontSize:11,fontWeight:700}}>
                  <div style={{flex:1,height:1,background:"#eee"}}/>{t.login_or}<div style={{flex:1,height:1,background:"#eee"}}/>
                </div>
                <input value={otpEmail} onChange={e=>setOtpEmail(e.target.value)} placeholder={t.login_email_ph}
                  type="email" inputMode="email" autoComplete="email"
                  style={{width:"100%",padding:"13px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:12,fontSize:15,outline:"none",fontFamily:"inherit",marginBottom:10}}/>
                <button onClick={sendOtp} disabled={otpBusy}
                  style={{width:"100%",padding:"14px",background:otpBusy?"#DDDDDD":"#000000",color:otpBusy?"#666666":"#FFFFFF",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:otpBusy?"default":"pointer",fontFamily:"inherit"}}>
                  {otpBusy ? "..." : t.login_send}
                </button>
              </>
            ) : (
              <>
                <div style={{fontSize:13,color:"#333",marginBottom:12,lineHeight:1.5}}>
                  <Ikon ad="posta" boy={14} style={{marginRight:6}}/>{t.login_sent}
                  {/* Kodun gittigi adres: yanlis yazildiysa musteri burada gorur. */}
                  <div style={{fontWeight:800,color:"#101214",marginTop:4,wordBreak:"break-all"}}>{otpEmail.trim().toLowerCase()}</div>
                </div>
                {/* 6. hane yazilinca giris kendiliginden denenir. */}
                <input value={otpCode} onChange={e => { const v = e.target.value.replace(/\D/g,"").slice(0,6); setOtpCode(v); if (v.length === 6 && !otpBusy) dogrulaOtp(v); }}
                  placeholder={t.login_code_ph} aria-label={t.login_code_ph}
                  inputMode="numeric" autoComplete="one-time-code"
                  style={{width:"100%",padding:"13px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:12,fontSize:20,letterSpacing:"0.3em",textAlign:"center",outline:"none",fontFamily:"inherit",marginBottom:10}}/>
                <button onClick={dogrulaOtp} disabled={otpBusy}
                  style={{width:"100%",padding:"14px",background:otpBusy?"#DDDDDD":"#000000",color:otpBusy?"#666666":"#FFFFFF",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:otpBusy?"default":"pointer",fontFamily:"inherit"}}>
                  {otpBusy ? "..." : t.login_verify}
                </button>
                <div style={{fontSize:11.5,color:"#666666",marginTop:10,textAlign:"center"}}>{t.login_link_hint}</div>
                <div style={{display:"flex",gap:8,marginTop:10}}>
                  <button onClick={()=>{setOtpSent(false);setOtpCode("");}}
                    style={{flex:1,minHeight:44,background:"none",border:"1px solid #E5E5E5",borderRadius:12,color:"#333",fontSize:13,fontWeight:700,cursor:"pointer",fontFamily:"inherit",display:"inline-flex",alignItems:"center",justifyContent:"center",gap:6}}>
                    <Ikon ad="oksol" boy={15}/>{L("E-postayı değiştir","Change email","Изменить почту")}
                  </button>
                  <button onClick={sendOtp} disabled={otpBusy || otpBekle > 0}
                    style={{flex:1,minHeight:44,background:"none",border:"1px solid #E5E5E5",borderRadius:12,color:(otpBusy || otpBekle > 0)?"#999":"#333",fontSize:13,fontWeight:700,cursor:(otpBusy || otpBekle > 0)?"default":"pointer",fontFamily:"inherit",fontVariantNumeric:"tabular-nums"}}>
                    {otpBekle > 0
                      ? L(`Yeniden gönder (${otpBekle})`, `Resend (${otpBekle})`, `Отправить снова (${otpBekle})`)
                      : L("Kodu yeniden gönder","Resend code","Отправить код снова")}
                  </button>
                </div>
              </>
            )}
        </MusteriSheet>
      )}

      {/* KVKK metni (aydinlatma) */}
      {kvkkMetinOpen && kvkkDoc && (
        <MusteriSheet etiket={kvkkDoc.title} onKapat={() => setKvkkMetinOpen(false)} z={140} sutun
          kutu={{padding:"22px 20px calc(28px + env(safe-area-inset-bottom))",maxHeight:"85vh"}} kapatEtiket={L("Kapat","Close","Закрыть")}>
            <div style={{fontSize:17,fontWeight:800,marginBottom:4,paddingRight:36}}>{kvkkDoc.title}</div>
            <div style={{fontSize:11,color:"#999",marginBottom:12}}>v{kvkkDoc.version}</div>
            <div style={{flex:1,overflowY:"auto",fontSize:13,lineHeight:1.55,color:"#333",whiteSpace:"pre-wrap",paddingRight:4}}>
              {kvkkDoc.body}
            </div>
            <button onClick={() => setKvkkMetinOpen(false)}
              style={{marginTop:16,width:"100%",padding:"14px",background:"#000",color:"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
              {t.kvkk_close}
            </button>
        </MusteriSheet>
      )}

      {/* KVKK surum guncellendi — yeniden onay (mevcut uyeler) */}
      {needsKvkk && (
        <MusteriSheet etiket={t.kvkk_re_title} zorunlu z={130}>
            <div style={{fontSize:18,fontWeight:800,marginBottom:6}}>{t.kvkk_re_title}</div>
            <div style={{fontSize:13,color:"#666",lineHeight:1.5,marginBottom:14}}>{t.kvkk_re_note}</div>
            <label style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:14,cursor:"pointer"}}>
              <input type="checkbox" checked={kvkkOk} onChange={e=>{setKvkkOk(e.target.checked);setKvkkUyari(false);}}
                style={{marginTop:1,width:22,height:22,flexShrink:0}}/>
              <span style={{fontSize:12,color:"#333",lineHeight:1.45}}>
                {kvkkDoc?.summary || t.kvkk_check}
                {" "}
                <button type="button" onClick={(e)=>{e.preventDefault();setKvkkMetinOpen(true);}}
                  style={{background:"none",border:"none",padding:0,color:"#000",fontWeight:800,textDecoration:"underline",cursor:"pointer",fontFamily:"inherit",fontSize:12}}>
                  {t.kvkk_read}
                </button>
                {kvkkDoc?.version ? <span style={{color:"#999"}}> · v{kvkkDoc.version}</span> : null}
              </span>
            </label>
            <button onClick={kvkkYenidenOnayla} disabled={kvkkBusy || !kvkkOk}
              style={{width:"100%",padding:"14px",background:(kvkkBusy||!kvkkOk)?"#DDD":"#000",color:(kvkkBusy||!kvkkOk)?"#666":"#fff",border:"none",borderRadius:12,fontSize:14,fontWeight:800,cursor:(kvkkBusy||!kvkkOk)?"default":"pointer",fontFamily:"inherit"}}>
              {kvkkBusy ? "..." : t.kvkk_re_cta}
            </button>
            <button onClick={signOut}
              style={{width:"100%",marginTop:10,background:"none",border:"none",color:"#666",fontSize:12,cursor:"pointer",fontFamily:"inherit"}}>
              {t.kvkk_re_later}
            </button>
        </MusteriSheet>
      )}

      {checkoutOpen && (
        <MusteriSheet etiket={L("Sepetim","My cart","Моя корзина")} onKapat={() => setCheckoutOpen(false)} z={110} kapatDugmesi={false}
          kutu={{padding:"20px 20px calc(20px + env(safe-area-inset-bottom))"}}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
              {/* Masa adi basligin altinda: musteri siparisi nereye gonderdigini gorsun. */}
              <div style={{minWidth:0}}>
                <div style={{fontSize:20,fontWeight:800}}>{t.my_cart}</div>
                <div style={{fontSize:12,color:"#666",marginTop:2}}>{table ? table.name : L("Masasız · kasadan teslim","No table · pick up at the counter","Без стола · получение на кассе")}</div>
              </div>
              {/* Odenecek tutar EN USTTE — eskiden yalnizca listenin sonundaydi,
                  musteri ne odeyecegini gormek icin sepeti sonuna kadar iniyordu. */}
              <div style={{display:"flex",alignItems:"center",gap:4,flexShrink:0}}>
                <div style={{textAlign:"right"}}>
                  <div style={{fontSize:12,fontWeight:600,letterSpacing:"0.2px",textTransform:"uppercase",color:"#666666"}}>{t.to_pay_at_register}</div>
                  <div style={{fontSize:22,fontWeight:800,marginTop:2,fontVariantNumeric:"tabular-nums"}}>{para(cartTotal - Math.min(usePoints ? walletBalance : 0, cartTotal))}</div>
                </div>
                <button onClick={() => setCheckoutOpen(false)} aria-label={L("Kapat","Close","Закрыть")}
                  style={{background:"none",border:"none",cursor:"pointer",padding:0,color:"#666",width:44,height:44,marginRight:-10,flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center"}}>
                  <Ikon ad="kapat" boy={20}/>
                </button>
              </div>
            </div>
            {takeawayLines.length > 1 && (
              <button onClick={() => setAllTakeaway(!allTakeaway)}
                style={{width:"100%",marginBottom:10,padding:"11px",background:allTakeaway?"#000":"#f7f7f7",color:allTakeaway?"#fff":"#444",
                        border:"1px solid "+(allTakeaway?"#000":"#e6e6e6"),borderRadius:12,fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                {allTakeaway && <Ikon ad="onay" boy={14} style={{marginRight:5}}/>}<Ikon ad="bardak" boy={14} style={{marginRight:5}}/>{t.takeaway_all}
              </button>
            )}
            {cart.map((c, idx) => (
              <div key={idx} style={{display:"flex",alignItems:"center",gap:10,padding:"12px 0",borderBottom:"1px solid #f0f0f0"}}>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontSize:14,fontWeight:700}}>{pName(c.product)}</div>
                  {c.options && <div style={{fontSize:11,color:"#000000",marginTop:2,fontWeight:600}}>{Object.values(c.options).flat().map(optT).join(" · ")}</div>}
                  {c.note && <div style={{fontSize:11,color:"#666",fontStyle:"italic",marginTop:2}}>{c.note}</div>}
                  <div style={{fontSize:12,color:"#555",marginTop:3}}>
                    {calcPrice(c.product, c.options) < listPrice(c.product, c.options) && (
                      <span style={{color:"#666666",textDecoration:"line-through",marginRight:5}}>{para(listPrice(c.product, c.options))}</span>
                    )}
                    {para(calcPrice(c.product, c.options))} × {c.quantity} = {para(calcPrice(c.product, c.options) * c.quantity)}
                  </div>
                  {canTakeaway(c.product) && (
                    <button onClick={() => toggleTakeaway(idx)}
                      style={{marginTop:6,padding:"6px 12px",background:c.takeaway?"#000":"#f2f2f2",color:c.takeaway?"#fff":"#666",
                              border:"1px solid "+(c.takeaway?"#000":"#e0e0e0"),borderRadius:20,fontSize:12,fontWeight:700,cursor:"pointer",fontFamily:"inherit"}}>
                      {c.takeaway && <Ikon ad="onay" boy={13} style={{marginRight:4}}/>}<Ikon ad="bardak" boy={13} style={{marginRight:4}}/>{t.takeaway}
                    </button>
                  )}
                </div>
                {/* Adet kutusu HER ZAMAN cizilir. Eskiden adet 1 iken yalniz "Kaldir"
                    vardi: ikinci latteyi eklemek icin sepeti kapatip secenekleri
                    yeniden isaretlemek gerekiyordu. Adet 1 iken sol dugme cop
                    kutusudur (kaldirir), 2 ve ustunde "−". */}
                <div style={{display:"flex",alignItems:"center",gap:6,background:"#f2f2f2",borderRadius:20,padding:"3px 5px",flexShrink:0}}>
                  <button onClick={() => updateQty(idx, -1)}
                    aria-label={c.quantity <= 1 ? L("Kaldır","Remove","Убрать") : L("Azalt","Decrease","Меньше")}
                    style={{width:44,height:44,background:"transparent",color:"#000",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",padding:0}}>
                    {c.quantity <= 1 ? <Ikon ad="cop" boy={16}/> : "−"}
                  </button>
                  <div style={{minWidth:18,textAlign:"center",fontSize:13,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>{c.quantity}</div>
                  <button onClick={() => updateQty(idx, +1)} aria-label={L("Artır","Increase","Больше")}
                    style={{width:44,height:44,background:"transparent",color:"#000",border:"none",borderRadius:"50%",fontSize:18,cursor:"pointer",fontWeight:700,padding:0}}>+</button>
                </div>
              </div>
            ))}
            {(!table || table.shared) && (
              <div style={{marginTop:14}}>
                <div style={{fontSize:11,color:"#333",letterSpacing:"1px",fontWeight:700,marginBottom:6}}>{table?.shared ? t.shared_name : t.your_name}</div>
                <input value={customerName} onChange={e=>setCustomerName(e.target.value)} placeholder={t.name_placeholder} style={{width:"100%",padding:"12px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:10,fontSize:14,outline:"none",fontFamily:"inherit"}}/>
              </div>
            )}
            <div style={{marginTop:14}}>
              <div style={{fontSize:11,color:"#333",letterSpacing:"1px",fontWeight:700,marginBottom:6}}>{t.order_note_label}</div>
              <textarea value={orderNote} onChange={e=>setOrderNote(e.target.value)} placeholder={t.order_note_placeholder} rows={2} style={{width:"100%",padding:"12px 14px",background:"#f7f7f7",border:"1px solid #eee",borderRadius:10,fontSize:14,outline:"none",fontFamily:"inherit",resize:"vertical"}}/>
            </div>
            {customer && walletBalance > 0 && (
              <button onClick={() => setUsePoints(!usePoints)}
                style={{width:"100%",marginTop:14,padding:"12px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",
                        background:usePoints?"#111":"#FAF6EE",color:usePoints?"#FFFFFF":"#5A5348",
                        border:"1px solid "+(usePoints?"#111":"#EDE6D8"),borderRadius:12,fontSize:13,fontWeight:800,cursor:"pointer",fontFamily:"inherit"}}>
                <span>{usePoints && <Ikon ad="onay" boy={14} style={{marginRight:5}}/>}<Ikon ad="puan" boy={14} style={{marginRight:5}}/>{t.pay_with_points}</span>
                <span>{walletBalance} {L("puan","pts","б.")} = {para(walletBalance)}</span>
              </button>
            )}
            {/* Misafire: bu siparisten kac puan kazanacagi. Giris sepeti silmez
                (menu durumu kaydi); donuste sepet ve masa geri kurulur. */}
            {!customer && ozellik("uyelik") && (() => {
              // Happy hour / indirim yalniz uyelere ise: uye olsa sepet kaca
              // inerdi, once onu soyle (sahip 24.10). Fark yoksa puan cumlesi.
              const uyeToplam = hhSadeceUye ? cart.reduce((s, it) => s + calcPrice(it.product, it.options, true) * it.quantity, 0) : cartTotal;
              const fark = cartTotal - uyeToplam;
              const n = puanHesap(uyeToplam);
              return (
                <div style={{marginTop:14}}>
                  <button onClick={uyeOlAc}
                    style={{width:"100%",padding:"12px 14px",display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,
                            background:"#FAF6EE",color:"#5A5348",border:"1px solid #EDE6D8",borderRadius:12,fontSize:13,fontWeight:800,
                            cursor:"pointer",fontFamily:"inherit",textAlign:"left"}}>
                    <span><Ikon ad="yildiz" boy={14} style={{marginRight:6}}/>
                      {fark > 0 ? L(`Üye olursan bu sepet ${para(uyeToplam)} (${para(fark)} daha az)`, `Members pay ${para(uyeToplam)} for this cart (save ${para(fark)})`, `Для участников эта корзина ${para(uyeToplam)} (на ${para(fark)} меньше)`)
                       : n > 0 ? L(`Üye ol, bu siparişten +${n} puan kazan`, `Join and earn +${n} points on this order`, `Вступите и получите +${n} баллов за этот заказ`)
                               : L("Üye ol, puan biriktir", "Join and collect points", "Вступите и копите баллы")}
                    </span>
                    <span style={{whiteSpace:"nowrap",display:"flex",alignItems:"center"}}>{L("Üye ol","Join","Вступить")}<Ikon ad="oksag" boy={13} style={{marginLeft:4}}/></span>
                  </button>
                  <div style={{fontSize:11,color:"#888888",marginTop:6}}>
                    {L("Sepetin korunur. Girişten sonra buraya dönersin.","Your cart is kept. You come back here after signing in.","Корзина сохранится. После входа вы вернётесь сюда.")}
                  </div>
                </div>
              );
            })()}
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginTop:16,padding:"14px 0",borderTop:"2px solid #000"}}>
              <div style={{fontSize:13,color:"#333",letterSpacing:"1px",fontWeight:700}}>{t.total}</div>
              <div style={{fontSize:22,fontWeight:800,fontVariantNumeric:"tabular-nums"}}>
                {para(cartTotal)}
                {eur(cartTotal) && <span style={{fontSize:13,color:"#666",fontWeight:500,marginLeft:8}}>{eur(cartTotal)}</span>}
              </div>
            </div>
            {/* Euro notu toplam satirinin ALTINDA: flex satirin ucuncu cocuguyken
                EN/RU'da "TOTAL | ₺450 ≈ €8 | Payment is taken…" yan yana sikisiyordu. */}
            {eurAcik && (
              <div style={{fontSize:12,color:"#666",textAlign:"right",marginTop:-8,marginBottom:8}}>
                {L("Ödeme ₺ olarak alınır; € yaklaşıktır.","Payment is taken in ₺; € is approximate.","Оплата принимается в ₺; € — приблизительно.")}
              </div>
            )}
            {customer && usePoints && walletBalance > 0 && (() => {
              const kullanilacak = Math.min(walletBalance, cartTotal);
              return (
                <div style={{display:"flex",flexDirection:"column",gap:4,marginTop:-8,marginBottom:4,fontSize:13}}>
                  <div style={{display:"flex",justifyContent:"space-between",color:"#5A5348",fontWeight:700}}>
                    <span><Ikon ad="puan" boy={13} style={{marginRight:5}}/>{t.points_applied}</span><span>−{para(kullanilacak)}</span>
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",fontWeight:800}}>
                    <span>{t.to_pay_at_register}</span><span>{para(cartTotal - kullanilacak)}</span>
                  </div>
                  <div style={{fontSize:11,color:"#666666"}}>{t.points_note}</div>
                </div>
              );
            })()}
            {(() => {
              // Isim yazilmadan siparis butonu calismaz (masasiz / ortak masa)
              const nameOk = (table && !table.shared) || !!(customerName.trim() || customer?.name);
              return (
                <>
                {gonderHata && <div role="alert" style={{marginTop:12,padding:"10px 12px",background:"#FBEFEC",border:"1px solid #E8C4BC",borderRadius:10,fontSize:13,color:"#A34A3A",fontWeight:600,lineHeight:1.45}}>{gonderHata}</div>}
                <button onClick={submitOrder} disabled={submitting || !nameOk} style={{width:"100%",marginTop:14,padding:"16px",background:nameOk?"#000000":"#ddd",color:nameOk?"#FFFFFF":"#999",border:"none",borderRadius:14,fontSize:15,fontWeight:800,cursor:nameOk?"pointer":"not-allowed",opacity:submitting?0.6:1}}>
                  {submitting ? t.submitting : nameOk ? t.submit_order : t.please_enter_name}
                </button>
                </>
              );
            })()}
            <div style={{textAlign:"center",fontSize:11,color:"#666666",marginTop:10}}>
              {/* Sahip karari (11.11.2026): musteri siparisini kasadan alir. Sepet
                  eskiden normal masada "garson masana getirecek" diyordu; hazir
                  ekrani ve bildirim "kasadan alabilirsin" dedigi icin soz tutmuyordu. */}
              {t.pickup_promise}
            </div>
        </MusteriSheet>
      )}
      {UyariEl}
    </div>
  );
}
