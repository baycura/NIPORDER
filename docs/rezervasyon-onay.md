# Rezervasyon: üyelik onaysız, rezervasyon onaylı, onay bildirimi (10.11.2026)

Sahip: "Üyelik için onayı kaldıralım ama rezervasyon için onay gereksin.
Rezervasyon onaylandıktan sonra da karşıya bildirim gitmeli."

İki proje var: **RESERVE** (rezervasyon sitesi, `reservation.notinparis.me`,
depo `baycura/NOTINPARIS`) ve **Order** (bu depo). Order paneli RESERVE'e
`lib/reserve.js` köprüsüyle bağlanır.

## Üyelik: onay yok

- Yeni hesap RESERVE'de doğrudan `approved` açılır: üye kodu (`NIP-MBR-…`),
  `approved_at`, itibar defterinde +100 güven (`handle_new_user`).
- Tablo düzeyinde de kural: `profiles.status = 'pending'` kalmaz
  (`nip_profil_koru` tetikleyicisi). Site eski sürümü açık kalsa da çalışır.
- Red / dondurma / ban kararı korunur; üye kendi durumunu açamaz.
- Sahibe Telegram: "Rezervasyon sitesine yeni üye" (bilgi; işlem gerekmez).
- Order panelinde Üyeler sekmesi onay kuyruğu değil, üye listesidir.

## Rezervasyon: onay gerekir

- Talep `pending` düşer (RLS + `nip_rez_koru` tetikleyicisi). Onay yalnız
  yönetici ya da servis: Order paneli (Rezervasyon → Onayla) ya da site paneli.
- Sahibe Telegram: "Rezervasyon talebi" (10 dakikada bir).

## Onaydan sonra müşteriye bildirim

1. **E-posta (otomatik).** Order her 10 dakikada (`nip-reserve-onay-bildirim`)
   ve panelde "Onayla"dan hemen sonra (`nip_reserve_onay_simdi`) RESERVE'den
   son 30 günün onaylananlarını çeker (`nip_onaylananlari_ver`, aynı senkron
   sırrı), `nip_reserve_onay_bildirim` tablosuna yazar ve `rez-bildirim` edge
   fonksiyonuna yollar. E-posta üyenin dilinde (tr/en/ru): etkinlik, tarih,
   kişi, kod, "Biletini aç" bağlantısı.
   Durumlar: `bekliyor`, `gonderildi`, `eposta_yok` (misafir), `hata`.
   Deneme veritabanında, gönderim anında sayılır (en çok 3). Anahtar yoksa ya
   da sağlayıcı anahtarı reddederse (`anahtar-yok`, `gonderici-yok`) fonksiyon
   denemeyi geri verir: anahtar girilince kendiliğinden gider (saatte bir
   yeniden denenir, etkinlik günü geçene kadar). Üç gönderimde de fonksiyondan
   yanıt gelmezse kayıt `cevap-yok` olur; panel "gönderilemedi" der.
   Onaydan sonra panel 4 ve 12 saniyede sonucu okur; e-posta gitmediyse
   uyarır ve "Onaylı" süzgecine geçer (WhatsApp düğmesi orada).
   03.12.2026: e-postada QR kod ve hemen altında etkinliğin koşulları var;
   siteden yazan misafir de e-posta alır (aşağıda "Siteden rezervasyon: bilet
   e-postası ve QR").
2. **WhatsApp (tek dokunuş).** Onaylı kartta "WhatsApp'tan haber ver": hazır
   mesajla açılır (etkinlik, tarih, isim, kişi, kod). E-postası olmayan misafir
   için tek yol budur; kart bunu söyler.
3. **Site.** Üye sitede açıksa "Biletlerim" kendiliğinden yenilenir ve QR çıkar.

E-posta anahtarı: Supabase (Order) → Edge Functions → Secrets → `BREVO_API_KEY`.
Aynı anahtar konsinye raporlarını da gönderir (`docs/konsinye.md`).

## Rezervasyon menünün içinde (11.11.2026)

Sahip: "Menü kısmından girip etkinlikleri seçtiğimizde rezervasyon butonuna
basarsan web sitesine yönlendiriyor, bu çok saçma."

Müşteri artık menüden çıkmaz. Etkinlik sekmesinde etkinliğe dokunur; form aynı
ekranda açılır (ad, telefon, kişi sayısı, not, varsa etkinlik kuralları ve onay
kutusu). Siteye giden düğme ve tek girişli geçiş (`openReservation`) kaldırıldı.
Rezervasyon sitesi çalışmaya devam eder; iki yoldan gelen talep aynı yere düşer.

**Akış**

1. Menü → `nip_rezervasyon_iste(json)` (Order). Misafir de çağırır. Ad ve
   telefon denetlenir, telefon tek biçime çevrilir (`nip_tel_duzelt`), hız
   sınırı uygulanır (istek sahibi başına dakikada 12; toplam 120; aynı kişi
   10 dakikada 5 talep). Ülke kodu yazılmayan numara yalnız Türkiye numarası
   ise kabul edilir; yurt dışı numara ülke koduyla yazılır.
2. Order, rezervasyon sistemindeki `nip_order_rezervasyon` fonksiyonunu senkron
   sırrıyla çağırır (Vault; sır tarayıcıya gitmez). Sitedeki kurallar orada
   uygulanır: üyelere özel etkinlik, güven puanı, seviye, kapasite, kuralların
   kabulü. Aynı kişi aynı etkinliğe iki kez yazılmaz. Talep "bekliyor" olur.
3. Üye girişi varsa e-posta **sunucuda**, giriş sisteminin doğruladığı adresten
   alınır (`auth.users`); istemciden ya da `customers.email` alanından alınmaz.
   Rezervasyon profili yalnız bu adresle eşleşirse bağlanır. Profili bağlı
   üyenin talebi sitede de "Biletlerim"de görünür.
4. Talebin izi `nip_rez_talepleri` tablosuna yazılır (müşteri, e-posta, dil).
5. Sahibin tarafı değişmez: talep Rezervasyon sayfasında "Bekleyen" olarak
   görünür, Telegram bildirimi eskisi gibi gelir.
6. Onaylanınca e-posta izdeki adrese, müşterinin menüde seçtiği dilde gider ve
   düğmesi siteye değil menüye bağlanır (`order.notinparis.me/menu?rez=KOD`,
   `kaynak = 'uygulama'`). E-postası olmayan misafire personel WhatsApp'tan yazar.
7. Menü → `nip_rezervasyonlarim(kodlar)`: müşteri "Rezervasyonlarım" altında
   talebinin durumunu ve kapıda göstereceği kodu görür. Üye kendi taleplerini,
   misafir telefonunda saklanan kodların taleplerini görür (kod = bilet; ad ve
   telefon dönmez). Onay bekleyen talep varken 30 saniyede bir tazelenir.
   Talep hesaba yalnız istek anında bağlanır; kodu bilen başka bir üye talebi
   kendi hesabına bağlayamaz.

**Hata kodları** (`{ ok:false, hata }`): `ad`, `telefon`, `etkinlik_yok`,
`gecti`, `uye_gerekli`, `guven_dusuk`, `seviye_yetersiz`, `dolu`, `kural`,
`zaten`, `cok_hizli`, `baglanti`. Menü her biri için üç dilde açık bir cümle
gösterir.

**Deneme** (iz bırakmadan): `nip_rezervasyon_iste` yalnız doğrudan veritabanı
oturumundan `'deneme': true` kabul eder; bütün denetimler çalışır, rezervasyon
sistemine kayıt yazılmaz, kod `DNM-` ile başlar. Tarayıcıdan gelen istek bunu
açamaz.

**İnceleme bulguları (kapatıldı, 11.11.2026):** üye, müşteri kaydındaki
e-postayı başka bir üyenin adresine çevirip onun rezervasyon profiline
bağlanabiliyordu (kimlik artık doğrulanmış oturum adresi; müşteri kaydında
e-posta personel dışında değişmez). Tek toplam sayaç bir kişinin herkesi
kilitlemesine izin veriyordu (sayaç artık istek sahibine göre). Kodu bilen üye
misafirin talebini sahiplenebiliyordu (kaldırıldı).

**KVKK:** yeni veri türü ya da amaç yok. Ad ve telefon ile "etkinlik
kayıtlarının yönetilmesi" amacı 2026-10-11 sürümünde yazılı; sürüm değişmedi.
Formun altında aydınlatma metnine bağlantı vardır.

Dosyalar: `supabase/migrations/20261111_uygulama_ici_rezervasyon.sql` (Order),
`supabase/reserve_migrations/20261111_order_rezervasyon.sql` (rezervasyon
sistemi), `src/pages/customer/CustomerMenu.jsx`, `supabase/functions/rez-bildirim`.

## Siteden rezervasyon: bilet e-postası ve QR (03.12.2026)

Sahip: "Sitedeki RSVP formu e-posta adresi sorsun; rezervasyonun QR bileti
bonjour@notinparis.me adresinden otomatik gitsin."

Karar: bilet e-postası personel rezervasyonu **onaylayınca** gider (yukarıdaki
`rez-bildirim` akışı). Değişen: e-postada gerçek QR kod var, adres ve dil
rezervasyonun kendisinden gelir, gönderen `bonjour@notinparis.me`.

**Site formu** (tema, `docs/site/`). Form telefonu (profilde yoksa; onaylı 91
üyenin 41'inde telefon boş) ve biletin gideceği e-posta adresini sorar; kayıtla
birlikte `email` ve `lang` (`tr` / `en` / `ru`) yazar.

**RESERVE** (`20261203_site_rez_eposta.sql`)

- `reservations.email`, `reservations.lang`: rezervasyonun kendi adresi ve
  dili. İkisi de boş olabilir (eski kayıtlar, eski site sürümü).
- `nip_rez_koru` tarayıcıdan gelen kayıtta adresi kırpar, küçük harfe çevirir;
  254 karakterden uzun ya da adres biçimine uymayan değeri boş yazar. Hata
  vermez: rezervasyon kötü bir e-posta yüzünden düşmez. Dil `tr` / `en` / `ru`
  değilse boş yazılır (`en-US` gibi yazımın ilk parçası alınır). Üye bu iki
  alanı sonradan değiştiremez; yönetici değiştirebilir.
- Kim okur: üye yalnız kendi satırlarını, yönetici hepsini. Misafir hiçbir
  satırı okuyamaz (yazdığı adresi de). RLS değişmedi.
- Adres **yalnız teslimat adresidir**: hesap bağlamaz, kimlik sayılmaz,
  doğrulanmaz. Order müşteriyi yalnız profil kimliğiyle bağlar
  (`customers.reserve_profile_id`); köprünün `uyeler` bölümü doğrulanmış
  profil adresini vermeye devam eder.
- Formu dolduran (misafir de) başkasının adresini yazabilir. Posta yalnız
  onaylanan talepte gider, ama onay kişiyi / talebi denetler, **adresi
  değil**: paneldeki rezervasyon kartı adresi bugün göstermiyor. Onaylanan
  talebin bileti yazılan adrese sorgusuz gider (içerik: formdaki ad,
  etkinlik, tarih, kişi, kod, kurallar). Adresin kartta görünmesi ayrı iş
  (`ReservePage.jsx`).
- Köprü: `nip_gecis_verisi` → `rezervasyonlar[].email` = rezervasyonun adresi,
  yoksa profil adresi; `lang` = rezervasyonun dili, yoksa profil dili, yoksa
  `tr`. Order'da göç yok: `nip-rez-site-esitle` (5 dakikada bir) bu iki alanı
  zaten Order'daki `reservations.email / lang` alanlarına kopyalıyor;
  `nip_rez_onayla` oradan kuyruğa yazar.
- Order'da `yerel` anahtarı kapatılırsa onay sitede verilir ve Order
  onaylananları `nip_onaylananlari_ver`'den çeker. Göç onu da aynı kuralla
  yamalar (rezervasyonun adresi / dili, yoksa profilinki): formdaki adres ve
  dil iki modda da geçerli. Beklenen ifade depodaki tanımdır; canlı tanım
  farklıysa göç durur, hiçbir şey değişmez.
- `profiles.language` sitede hiç yazılmadı (hepsi `tr`). Form `lang`
  göndermezse İngilizce sitede yazan misafire Türkçe e-posta gider.
- Sıra: göç, formu değiştiren site sürümünden **önce** uygulanır (sütun yokken
  `email` ile gelen kayıt reddedilir). Önce göçün başındaki sorguyla sitenin
  kendi fonksiyonlarına bakılır: `reservations`'a dokunup `email` ya da
  `lang` adını niteliksiz kullanan (ya da bu adda değişkeni / parametresi
  olan) fonksiyon yeni sütunla hata verir ya da sessizce sütunu okur.

**E-postadaki QR** (`rez-bildirim`)

- QR yalnız rezervasyon kodunu taşır (`qr_id`, örnek `NIP-P854XJVK`); ad,
  telefon, e-posta ya da bağlantı yok. Kapıda personel okutur ya da paneldeki
  "Kapıda: rezervasyon kodu" kutusuna yazar; ikisi aynı metindir.
- İki yoldan gider: e-postanın içinde görsel (`<img>`, 220 px, alt metni kod)
  ve ekte `<KOD>.png`. Posta programı görselleri kapatırsa kod ve ek kalır.
- Görselin adresi fonksiyonun kendisidir:
  `GET https://<order-proje>.supabase.co/functions/v1/rez-bildirim?qr=KOD`
  → `image/png`, bir yıl önbellek (`immutable`). Bu yol veritabanına bakmaz,
  yetki istemez: posta programlarının görsel vekilleri yetki başlığı
  göndermez (`verify_jwt=false`). Yalnız `A-Z`, `0-9`, tire, 4-40 karakter
  çizilir; başka her şey 400. Kodun var olup olmadığını söylemez; geçerlilik
  kapıda, veritabanında denetlenir. Öteki istekler eskisi gibi: `POST` +
  `x-nip-cron`, gerisi 405.
- PNG fonksiyonda üretilir (`qr.ts`: `qrcode-generator`, hata düzeltme M,
  1 bit, çevrede 4 modül boşluk; 12 karakterlik kod 580 px, yaklaşık 0,6 KB).
- QR üretilemezse e-posta yine gider: görselsiz, eksiz, "Kapıda bu kodu
  göster" cümlesiyle.
- Metin (tr / en / ru): "Kapıda bu QR kodunu göster. Görünmüyorsa ekteki
  görseli aç ya da kodu söyle." Misafir de e-posta aldığı için "siteye giriş
  yap" cümlesi "Hesabın varsa..." diye başlar. Düğmeler aynı (site talebi:
  "Biletini aç" → rezervasyon sitesi; menü talebi: "Rezervasyonunu aç").

**Koşullar QR'ın hemen altında** (`rez-bildirim`)

Sahip (03.12.2026 akşam): "Az önce kabul ettikleri koşullar onayın / QR'ın
hemen altında yazsın. 'Rezervasyonumuz vardı' diye itiraz edene aşağı kaydırıp
kuralları okumasını söyleriz."

- Ne görünür: bilet kutusunda QR ve kodun hemen altında, kesik çizgiyle
  ayrılmış bölüm: başlık ve etkinliğin kuralları madde madde. Araya hiçbir şey
  girmez: "Kapıda bu QR kodunu göster..." cümlesi QR'ın üstüne, düğme ve küçük
  notlar kutunun altına geçer. QR üretilemediyse kutu görselsizdir (cümle,
  kod, koşullar).
- Başlık rezervasyondaki kabul kaydına göre (`reservations.rules_accepted`):
  kabul edildiyse "Rezervasyon yaparken kabul ettiğin koşullar" / "The
  conditions you accepted when you reserved" / "Условия, которые вы приняли
  при бронировании"; kayıt yoksa "Etkinlik koşulları" / "Event conditions" /
  "Условия посещения".
- Metnin kaynağı: Order veritabanında etkinliğin kendi kuralları
  (`events.rules`; panelde etkinlik formundaki "KURALLAR" alanı). Fonksiyon
  her çağrıda iki sorgu yapar (kayıt başına değil): `reservations` (`id,
  event_id, rules_accepted`), sonra `events` (`id, rules, rules_en,
  rules_ru`).
- Metin e-posta **gönderilirken** okunur, saklanmaz. Panelde etkinliğin
  kuralları değişirse sonraki e-postalar yeni metni taşır; gitmiş e-posta
  değişmez. Talep ile onay arasında kural değiştirilirse e-posta yeni metni
  "kabul ettiğin koşullar" başlığıyla gösterir: talep anındaki metnin kopyası
  tutulmuyor.
- Maddeler site formundaki ("Before you reserve") gibi ayrılır: satır sonu,
  `;` ya da `•`; boş satır atılır, boşluk dizileri teke iner. Metindeki HTML
  zararsız yazılır. Sınır: en çok 20 madde, toplam 4000 karakter (sınırı aşan
  madde "…" ile kesilir, sonrakiler yazılmaz).
- Şimdilik yalnız Türkçe: bugün bütün etkinliklerde `rules_en` / `rules_ru`
  boş. İngilizce ve Rusça e-postada başlık o dilde, maddeler Türkçe çıkar.
  Çeviri panelde "KURALLAR — İNGİLİZCE / RUSÇA" alanına girildiği anda o
  dildeki e-postalar çeviriyi kullanır; kod değişmez.
- Sorgu hatasında, rezervasyon ya da etkinlik satırı bulunamazsa, kural
  boşsa e-posta bölümsüz, eski haliyle gider; bildirim durumu etkilenmez.
  E-posta anahtarı yokken ya da gönderilecek adres yokken sorgu yapılmaz.

**Gönderen: bonjour@notinparis.me**

- `rez-bildirim` gönderen olarak `bonjour@notinparis.me` ister, yanıt adresi
  de odur. Başka adres: `REZ_MAIL_FROM` (`adres` ya da `Ad <adres>`).
- Brevo hesabında bu adres doğrulanmış gönderici değilse eski sıra geçerlidir:
  `MAIL_FROM`, o da yoksa hesaptaki doğrulanmış ilk gönderici. Posta yine gider.
- Konsinye raporları etkilenmez (`konsinye-mail` tercih bildirmez; `mail.ts`
  iki klasörde aynıdır).
- Durum (03.12.2026): `BREVO_API_KEY` girilmedi; bugüne kadar hiç e-posta
  gitmedi. Anahtar yokken kayıtlar `anahtar-yok` ile bekler, deneme sayılmaz.
- Brevo isteği reddederse (401) de kayıt `anahtar-yok` olur. Brevo 401'i iki
  nedenle verir: anahtar yanlış ya da istek hesabın tanımadığı bir IP'den
  geldi (Brevo'nun IP engeli; Edge Functions'ın sabit IP'si yok). Anahtar
  girildiği hâlde `anahtar-yok` sürüyorsa aşağıdaki 5. adıma bakılır.
  Konsinye raporunun hata iletisi de ikisini birden söyler.

Sahibin bir kez yapacağı:

1. brevo.com'da hesap aç.
2. Brevo → Senders, Domains & Dedicated IPs → Senders → "Add a sender":
   `bonjour@notinparis.me`. O kutuya gelen doğrulama e-postasını onayla.
3. Aynı sayfa → Domains → "Add a domain": `notinparis.me`. Brevo'nun
   gösterdiği **bütün** kayıtları (Brevo code TXT, DKIM, DMARC) alan adının
   DNS yönetimine ekle, "Authenticate" ile doğrulat. Biri eksikse alan adı
   doğrulanmaz: posta spam'e düşebilir ya da Brevo gönderen adresini
   değiştirebilir.
4. Brevo → SMTP & API → API Keys → yeni anahtar üret.
5. Brevo → Settings → Security → Authorized IPs: IP engeli açıksa
   "Deactivate blocking". Açık kalırsa Brevo, Supabase'in değişen IP'lerinden
   gelen isteği anahtar doğru olsa da reddeder (401). Brevo bu engeli hesap
   bir süre kullanıldıktan sonra kendiliğinden açabiliyor: posta bir gün
   `anahtar-yok`a düşerse ilk bakılacak yer burası.
6. Supabase (Order) → Edge Functions → Secrets → `BREVO_API_KEY` = o anahtar.
   İsteğe bağlı: `REZ_MAIL_FROM`.

Anahtar girilince bekleyen bildirimler kendiliğinden gider (saatte bir yeniden
denenir, etkinlik günü geçene kadar).

**KVKK:** yeni veri türü ya da amaç yok. E-posta (kimlik ve iletişim),
"rezervasyon durumunun e-posta ile bildirilmesi" amacı (uygulamadan ya da
siteden) ve e-posta altyapısı sağlayıcısı 2026-12-02 sürümünde yazılı; sürüm
değişmedi. QR'da yalnız rezervasyon kodu vardır. E-postadaki koşullar
etkinliğin herkese açık kural metnidir (kişisel veri değil); kabul kaydı
(`rules_accepted`) zaten rezervasyonda duruyor, yalnız başlığı seçer.

**Deneme** (yerelde; canlıya dokunulmadı): QR `jsqr` ile aynı koda çözülüyor
(12 ve 40 karakter; e-postanın 420 px ekran görüntüsünden de), PNG imzası ve
CRC doğru; e-posta üç dilde, ad / etkinlikteki HTML zararsız yazılıyor; gönderen
seçimi (tercih var / yok / `MAIL_FROM` / anahtar yok); `GET ?qr=`, 400, 405,
401; fonksiyon gerçek Deno 2.9'da çalıştı. Göç, canlı tanımların kopyası
üzerinde yerel Postgres'te iki kez çalıştırıldı (`nip_onaylananlari_ver`
için depodaki tanımın kopyası; köprü modunda da formdaki adres / dil
dönüyor). Başlıktaki sorgu `lang` kullanan fonksiyonu da buluyor. Brevo
401'inde ileti IP engelini de söylüyor. Koşullar: canlıdaki 7
madde QR'ın hemen altında (HTML sırası ve 420 px ekran görüntüsü, üç dil);
kural yokken e-posta önceki sürümle bayt bayt aynı; kuraldaki HTML zararsız;
`en` / `ru` çeviri boşken Türkçe, doluyken kendi metni; sorgu hatasında
e-posta yine gidiyor; 20 madde / 4000 karakter sınırı; gerçek Deno'da gerçek
`supabase-js` ile çağrı başına iki sorgu.

**Dağıtım (bekliyor):** RESERVE göçü; `rez-bildirim` yeniden dağıtımı
(`qr.ts` ile, `verify_jwt=false`); sonra site formu.

Dosyalar: `supabase/reserve_migrations/20261203_site_rez_eposta.sql`,
`supabase/functions/rez-bildirim/{index,qr,mail}.ts`,
`supabase/functions/konsinye-mail/mail.ts`.

## Etkinlik kuralları: tek standart metin (06.12.2026)

Sahip: "Hep bi şekilde olsun kurallar."

Yaklaşan gecelerin kural metninde bir cümle değişti. Paneldeki yeni gece formu
kural kutusunu boş açtığı için metin her gecede yeniden yazılıyor ya da eski
bir geceden kopyalanıyordu; elle taşınan metin eski cümleyi geri getirir.
Artık metin tek yerde durur ve kutu boş bırakılır.

- **Standart metin** Order veritabanında, `nip_rez_ayar` satırında durur:
  `kurallar` (Türkçe), `kurallar_en`, `kurallar_ru`. Türkçe metin yaklaşan
  gecelerin taşıdığı 7 paragraftır ("esnasında"dan sonraki çift boşluk
  düzeltildi; başka harf değişmedi). İngilizce ve Rusça boş: çeviri yok, o
  dillerde bugünkü gibi Türkçe metin görünür. `kurallar_onceki` daha önce
  standart olmuş metinleri tutar (aşağıda). Tabloyu tarayıcı okuyamaz.
- **Yeni gece.** KURALLAR kutusu boş bırakılır; kayıtta standart metin
  kendiliğinden yazılır (`trg_events_kural_standart`: `events` tablosunda
  kayıttan önce, yöneticinin kendi oturumunda da çalışır). Boş, yalnız boşluk
  ya da `null` aynıdır. Var olan gecede kutu silinip kaydedilirse standart
  geri gelir; kuralı boş kalmış eski gece başka bir alanı değişince de
  standardı alır. Ayar okunamazsa gece yazıldığı gibi kaydedilir, hata vermez.
- **Eski cümle geri gelmez.** Panel her kayıtta kural kutusunu yeniden
  yollar. Cümle değiştikten sonra açık kalmış bir düzenleme formu
  kaydedilirse ya da kutuya eski bir geceden metin kopyalanırsa gelen metin
  **önceki bir standarttır**: yaklaşan gecede (bugün, İstanbul günü, ve
  sonrası) yerine geçerli standart yazılır, gece "özel" olmaz. Önceki
  standartlar `kurallar_onceki` sütununda durur (boşluk farkı sayılmaz);
  `nip_rez_kurallar_yaz` her değişiklikte eski metni ekler. 06.12.2026'dan
  önceki cümle ("Giriş dengesi gözetilir."; geçmiş gecelerin metni) göçle
  birlikte eklenir. Geçmiş gecede eski metin kalır (o gece o metinle yapıldı).
- **İstisna.** Kutuya kendi metni (standart da önceki bir standart da
  olmayan metin) yazılan gece o metinle kalır; standart sonradan değişse de
  değişmez. Yalnız o geceye özel ek, kural kutusuna değil **Müşteriye not**
  alanına yazılır (site formu notu kuralların altında listeler); gece
  standartta kalır.
- **Cümleyi değiştirmek.** Tek yer; panelde ekranı henüz yok, SQL oturumundan
  (ya da yönetici oturumundan `rpc`; başkası reddedilir):

  ```sql
  select public.nip_rez_kurallar_yaz($k$
  Birinci paragraf.

  İkinci paragraf.
  $k$);                       -- çeviriyle: nip_rez_kurallar_yaz(tr, en, ru)
  select kurallar from public.nip_rez_ayar;    -- bugünkü metin
  ```

  Metnin tamamı verilir; satır sonları ve fazla boşluk temizlenir, boş Türkçe
  metin reddedilir (`hata: 'bos'`). Aynı çağrı yaklaşan geceleri (bugün,
  İstanbul günü, ve sonrası) yeniden yazar: kuralı boş olan ya da **önceki
  bir** standardı taşıyan gece yeni metne geçer (boşluk farkı sayılmaz);
  geçmiş gecelere dokunulmaz. O sırada panelden kaydedilen gece beklenir ve
  son hâli değerlendirilir (kendi metni yazılmış gece ezilmez). Yanıt
  `{ ok, degisen, ozel, ozel_geceler }`: `ozel` kendi metnini taşıdığı için
  dokunulmayan yaklaşan gece sayısı, `ozel_geceler` tarihi ve adı. Beklenmeyen
  bir gece orada çıkıyorsa kutusu panelde boşaltılıp kaydedilir. `kurallar`
  sütunu elle değiştirilmez (geceler eski cümlede kalır, eski cümle de
  hatırlanmaz). Aynı metinle yeniden çağrı zararsızdır.
- **Çeviri.** `p_en` / `p_ru` verilmezse o dilin standardına dokunulmaz; `''`
  o dilin standardını kaldırır. Standart çeviri yalnız Türkçesi standart olan
  geceye yazılır (kendi Türkçe metni olan gecede çeviri boş kalır, o gecenin
  Türkçesi görünür). Türkçe değişip çeviri verilmezse yanıtta `ceviri_eski`
  döner: o dildeki standart hâlâ eski Türkçenin çevirisidir.
- **Web sitesi.** Değişen geceleri 5 dakikalık köprü turu yollar. Fonksiyon
  siteyi kendisi çağırmaz (ağ çağrısı, müşteri talebinin ve onayın kilitlediği
  gece satırları kilitliyken yapılırdı). Hemen gitsin istenirse çağrıdan sonra
  **ayrı** sorguyla `select public.nip_rez_site_etkinlik_gonder();` (yönetici
  oturumunda `nip_rez_site_simdi()`).
- **`yerel` anahtarı kapalıyken** (eski rezervasyon veritabanı ana kaynak)
  tetikleyici hiçbir şey yapmaz; köprü geceleri oradan olduğu gibi kopyalar.
  `nip_rez_kurallar_yaz` metni saklar, gecelere dokunmaz (`atlandi:
  'anahtar-kapali'`). Anahtar yeniden açılınca aynı metinle bir kez çağrılır:
  eski cümleyi taşıyan yaklaşan geceler o çağrıda yeni metne geçer (anahtar
  kapalıyken cümle birkaç kez değişmiş olsa da; önceki standartların hepsi
  hatırlanır).
- **Göç** (`20261206_etkinlik_kural_standart.sql`): önce fonksiyonlar, en
  sonda tek ifade: sütunlar, metin, tetikleyici, yaklaşan gecelerin
  eşitlenmesi. Yaklaşan gecelerden metni standartla (çift boşluklu) ya da
  06.12 öncesi cümleyle aynı olan ve boş olan standart metne çekilir. Geçmiş
  geceler ve kendi metni olan geceler kalır (sayısını göç iletisi söyler).
  Metin yalnız en güncel geceler onu taşıyorsa yazılır: yaklaşan geceler
  (kuralı dolu yaklaşan gece yoksa en son tarihli gece). Göçten önce cümle
  yaklaşan gecelerde elle yeniden değiştirildiyse eski cümle standart
  yapılmaz; standart boş kalır, ileti söyler, metin `nip_rez_kurallar_yaz`
  ile girilir. Tekrar çalıştırılabilir; değiştirilmiş standardı geri almaz.
  `trg_events_rez_kopya` aynı kalır.
- **Göç ve kilit.** `nip_rez_ayar`'ı menü ve panel her açılışta okur; sütun
  eklemek tabloyu kısa süre tümüyle kilitler. Bütün kilitler dosyanın son
  ifadesinde alınır: dosya ifade ifade yollansa da
  (`supabase/gocus/uygula.sh`) kilit bir ifade ve onay boyu tutulur (yerel
  denemede, ifade başına 100 ms gecikmeyle: okuyan en çok 0,1 sn bekledi;
  eski düzende 1,7 sn). İlk çalıştırmada tetikleyici eklenirken `events`
  yazmaya ve satır kilidine kapanır (okumaya açık kalır): o an süren onay /
  ret / gece kaydı / talep beklenir, yenileri ifadenin bitmesini bekler;
  kilitlenme (`deadlock`) olmaz. Kilit sırası diğer işlerle aynıdır: önce
  `nip_rez_ayar`, sonra `events`. Dosya yeniden çalışırken sütunlar ve
  tetikleyici yerindedir, tablo kilidi hiç alınmaz. Kilit 3 saniyede
  alınamazsa (köprü turu sürüyorsa) hiçbir şey değiştirmeden durur;
  `lock timeout` hatasında yeniden çalıştırılır. **Sakin bir saatte
  uygulanır** (parti saatinde değil).
- **Başka işletme** (`supabase/kurulum`): göç orada da çalışır ama NIP'in
  metnini yazmaz (metin yalnız onu taşıyan güncel bir gece varsa yazılır);
  standart boş kaldıkça tetikleyici durur.
- **Kapatmak:** `update public.nip_rez_ayar set kurallar = '' where tek;`
  (`null` değil: göç yeniden çalışırsa `null`'u doldurur). Gecelerdeki metin
  yerinde kalır. **Yeniden açmak:** `nip_rez_kurallar_yaz` önce gecelerin
  taşıdığı (kapatmadan önceki) metinle çağrılır; cümle değişecekse **ardından**
  yeni metinle. Tek çağrıda yeni metin verilirse eski metni taşıyan geceler
  `ozel_geceler`de kalır (kapatılırken önceki metin hatırlanmaz).

**KVKK:** yeni veri türü ya da amaç yok; metnin içeriği değişmedi.

**Deneme** (yerelde; canlıya dokunulmadı): canlı sütunların ve RLS'in kopyası
üzerinde, nesnelerin sahibi süper kullanıcı olmayan bir rolle, iki motorda
(PGlite ve yerel PostgreSQL 16) 101 deneme: göç iki ve üç kez (son durum aynı),
`begin … rollback` (iz yok), boş / özel kayıt, açık kalmış form ve eski
geceden kopya (eski cümle geri gelmiyor; geçmiş gece kalıyor), anahtar kapalı
(kapalıyken değişen cümle, açılınca tek çağrı), standart boş, ayar
okunamıyor (hata yok), yönetici olmayan oturum, eşitleme (dün ve geçmiş
kalır; gün İstanbul'a göre), metnin yazılma şartı (yalnız geçmiş gece
taşıyorsa yazılmaz), `nip_rez_kurallar_yaz` (yetki, boş metin, sayılar,
çeviri, CRLF), kilit (göç son ifadeye kadar kilit almıyor, yeniden çalışırken
tablo kilidi yok; ilk çalıştırma sırasında onay ve talep kilitlenmiyor; aynı
anda kaydedilen gece ezilmiyor; eş zamanlı iki çağrı).
Göç dosyasının bilerek bozulmuş 61 kopyasının her birinde en az bir deneme
düşüyor.

**Açık:** kural kutusunun altına "boş bırak: standart metin yazılır"
açıklaması (`ReservePage.jsx`; ayrı iş). Standardı panelden okuyan /
değiştiren ekran yok. İngilizce ve Rusça çeviri yok. `kurallar` sütunu elle
(fonksiyonsuz) değiştirilirse ya da standart `''` ile kapatılırsa önceki
metin hatırlanmaz.

**Dağıtım (bekliyor):** göç Order veritabanına uygulanmadı. Uygulandıktan
sonra göç iletisine bakılır: "önceki cümleyi taşıyan N geçmiş gece var"
satırında N = 0 ise 06.12 öncesi cümle dosyadakinden farklıdır (hatırlanmaz);
"standart BOŞ bırakıldı" çıkarsa metin `nip_rez_kurallar_yaz` ile girilir.

## Koruma (inceleme bulgusu, kapatıldı)

RESERVE'de `own_profile` ve `res_own` politikaları satırın bütün kolonlarını
üyeye açıyordu: üye kendi profilinde `is_admin = true` yazabiliyor (yönetici
oluyor), kendi rezervasyonunu `approved` yapabiliyordu. Tetikleyiciler bu
alanları yönetici / servis dışında dondurur (`nip_yetkili_mi`). Canlıda
denendi: yetki, puan, seviye, durum ve onay alanları değişmiyor; telefon,
not, puanlama gibi kendi alanları değişiyor.

## Bilinen eksik

`reservations_status_check` yalnız `pending / approved / rejected / used`
kabul ediyor; "Gelmedi" (`no_show`) yazılamıyor (sitede de hiç çalışmadı).
Order panelinde "Gelmedi" düğmesi ve süzgeci bu yüzden köprü modunda
gösterilmez (`gelmediAcik`, ReservePage.jsx). Düzeltme kısıtın değiştirilmesini
ister (sahip onayı bekliyor); kısıt genişleyince `gelmediAcik = true` yapılır.

Göçler: `supabase/reserve_migrations/20261110_uyelik_onaysiz_rez_onayli.sql`
(RESERVE), `supabase/migrations/20261110_reserve_onay_bildirimi.sql` (Order).
