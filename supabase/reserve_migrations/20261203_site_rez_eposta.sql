-- ============================================================================
-- SITE REZERVASYONU: BILET E-POSTASI VE DIL (RESERVE)   20261203_site_rez_eposta
-- ============================================================================
-- Sahip (03.12.2026): sitedeki RSVP formu e-posta adresi sorsun; rezervasyonun
-- QR bileti bonjour@notinparis.me adresinden kendiliginden gitsin.
-- Karar: bilet e-postasi personel rezervasyonu ONAYLAYINCA gider (Order,
-- rez-bildirim; bkz. Order deposu docs/rezervasyon-onay.md).
--
-- Bu dosya RESERVE tarafini hazirlar:
--   a) reservations.email, reservations.lang (rezervasyonun kendi adresi, dili)
--   b) nip_rez_koru: tarayicidan gelen kayitta bu iki alani temizler
--   c) nip_gecis_verisi: Order koprusune rezervasyonun kendi adresini / dilini
--      verir; bossa eskisi gibi profilinkini
--
-- KIM OKUR (RLS degismedi; tablo yetkisi anon + authenticated, satiri RLS secer):
--   * uye yalniz KENDI satirlarini (res_own: profile_id = auth.uid()),
--   * yonetici hepsini (res_admin_read: nip_is_admin()),
--   * misafir (anon) HICBIR satiri okuyamaz: yazdigi adresi geri de okuyamaz
--     (INSERT izni var, SELECT politikasi yok),
--   * Order koprusu nip_gecis_verisi ile, senkron sirriyla (order_sync_sir).
--   reservations'tan okuyan gorunum yok; satirin tamamini (r.*, to_jsonb(r))
--   donen fonksiyon yok (canli, 03.12.2026). Yeni sutun baska hicbir yerden
--   disari cikmaz.
--
-- ADRES YALNIZ TESLIMAT ADRESIDIR: bilet e-postasinin gidecegi yer. Hesap
-- baglamak, uye eslestirmek ya da kimlik dogrulamak icin KULLANILMAZ:
--   * Order, musteriyi yalniz profil kimligiyle baglar
--     (customers.reserve_profile_id); bu adrese hic bakmaz.
--   * nip_gecis_verisi'nin 'uyeler' bolumu DEGISMEZ: uye kimligi dogrulanmis
--     profil adresidir.
--   * Adres dogrulanmaz; formu dolduran baskasinin adresini de yazabilir. Bu
--     yuzden posta YALNIZ personel onayindan sonra gider: onaylanmayan talep
--     kimseye posta gondermez. Icerik: etkinlik, tarih, kisi sayisi, kod.
--
-- UYGULAMADAN ONCE (elle, bir kez): "email" adini niteliksiz kullanan ve
-- reservations'i baska tabloyla birlestiren fonksiyon varsa yeni sutun adi
-- belirsiz kilar ("column reference email is ambiguous"). Bu depodaki RESERVE
-- fonksiyonlarinda yok; sitenin kendi fonksiyonlari icin bakilir:
--   select p.oid::regprocedure from pg_proc p
--    where p.pronamespace = 'public'::regnamespace
--      and p.prosrc ~* '\mreservations\M' and p.prosrc ~* '\memail\M';
--   (donenlerde "email" hep "p.email" / "r.email" / "new.email" gibi nitelikli
--    olmali.)
--
-- SIRA: bu dosya, formu e-posta / dil gonderen site surumunden ONCE uygulanir
-- (sutun yokken gelen kayit reddedilir). Order tarafinda goc gerekmez
-- (reservations.email / lang orada var; kopru g.email, g.lang okur).
-- Uygulama: elle (MCP apply_migration), RESERVE projesinde.
-- Yalniz EKLEME; tekrar calistirilabilir. Hicbir satir degismez.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- a) SUTUNLAR
-- ----------------------------------------------------------------------------
alter table public.reservations add column if not exists email text;
alter table public.reservations add column if not exists lang text;

comment on column public.reservations.email is
  'Bilet e-postasinin gidecegi adres (formdan; kucuk harf). Yalniz teslimat adresi: hesap baglamak ya da kimlik icin kullanilmaz. Bos: profil adresi (20261203).';
comment on column public.reservations.lang is
  'Bilet e-postasinin dili: tr / en / ru (formdan). Bos: profil dili, o da yoksa tr (20261203).';

-- ----------------------------------------------------------------------------
-- b) KORUMA: nip_rez_koru (BEFORE INSERT OR UPDATE)
-- ----------------------------------------------------------------------------
-- Canli govde + yetkisiz (tarayici) INSERT dalinda iki alanin temizligi:
--   email: bas / son bosluk atilir, kucuk harfe cevrilir; bos, 254 karakterden
--          uzun ya da adres bicimine uymayan deger NULL olur. HATA VERILMEZ:
--          rezervasyon kotu bir e-posta yuzunden dusmemeli. (NULL adres =
--          uyede profil adresi; misafirde e-posta yok, personel WhatsApp'tan
--          yazar.) Bicim: bosluksuz "x@y.z" (rez-bildirim'deki denetimle ayni)
--          ve adreste yeri olmayan isaretler yok: < > ( ) , ; : " \ ve
--          denetim karakterleri.
--   lang:  tr / en / ru ("en-US", "ru_RU" gibi yazimlarin ilk parcasi alinir);
--          baska her sey NULL.
-- UPDATE dali degismedi: uye kendi satirinda email / lang degistiremez
-- (v := old; yalniz not, puan ve beklerken ad / telefon / kisi serbest).
-- Yonetici / servis / kopru (nip_yetkili_mi) eskisi gibi dokunulmadan gecer.
--
-- YONTEM: canli govde BEKLENEN eski govdeyse (bosluk ve aciklama satirlari
-- sayilmaz) yenisi yazilir. Zaten bu dosyanin govdesiyse (email temizligi
-- var) hicbir sey yapilmaz. Ikisi de degilse DURUR: fonksiyon bu dosyadan
-- habersiz degismistir, elle bakilmali.
do $do$
declare
  v_imza  regprocedure := to_regprocedure('public.nip_rez_koru()');
  v_canli text;
  v_eski  text := $e$
declare v public.reservations;
begin
  if public.nip_yetkili_mi() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.approved_at := null; new.checked_in_at := null;
    new.dj_rating := null; new.rated_at := null;
    return new;
  end if;
  v := old;
  v.note := new.note; v.dj_rating := new.dj_rating; v.rated_at := new.rated_at;
  if old.status = 'pending' then
    v.name := new.name; v.phone := new.phone; v.count := new.count;
    v.guest_count := new.guest_count; v.guest_names := new.guest_names; v.guest_name := new.guest_name;
    v.rules_accepted := new.rules_accepted;
  end if;
  return v;
end $e$;
  v_yeni  text := $y$
declare v public.reservations;
begin
  if public.nip_yetkili_mi() then return new; end if;
  if tg_op = 'INSERT' then
    new.status := 'pending'; new.approved_at := null; new.checked_in_at := null;
    new.dj_rating := null; new.rated_at := null;
    -- Bilet e-postasi adresi ve dili (20261203). Kotu deger NULL olur; hata yok.
    new.email := nullif(lower(btrim(new.email)), '');
    if new.email is not null and (length(new.email) > 254
         or new.email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
         or new.email ~ '[[:cntrl:]<>(),;:"\\]') then
      new.email := null;
    end if;
    new.lang := split_part(replace(lower(btrim(new.lang)), '_', '-'), '-', 1);
    if new.lang is null or new.lang not in ('tr', 'en', 'ru') then new.lang := null; end if;
    return new;
  end if;
  -- Uye / misafir: durum, onay, giris, kod, etkinlik, e-posta, dil degismez.
  -- Serbest: not ve puan; talep beklerken ad, telefon, kisi bilgisi.
  v := old;
  v.note := new.note; v.dj_rating := new.dj_rating; v.rated_at := new.rated_at;
  if old.status = 'pending' then
    v.name := new.name; v.phone := new.phone; v.count := new.count;
    v.guest_count := new.guest_count; v.guest_names := new.guest_names; v.guest_name := new.guest_name;
    v.rules_accepted := new.rules_accepted;
  end if;
  return v;
end $y$;
begin
  if v_imza is null then
    raise exception 'nip_rez_koru: fonksiyon yok; once 20261110_uyelik_onaysiz_rez_onayli uygulanmali';
  end if;
  select p.prosrc into v_canli from pg_proc p where p.oid = v_imza;
  if position($k$new.email := nullif(lower(btrim(new.email)), '')$k$ in v_canli) > 0 then
    raise notice 'nip_rez_koru: e-posta / dil temizligi zaten var; degisiklik yok';
    return;
  end if;
  -- Karsilastirma: aciklama satirlari ve bosluklar atilir.
  if regexp_replace(regexp_replace(v_canli, '--[^\n\r]*', '', 'g'), '\s+', '', 'g')
     <> regexp_replace(regexp_replace(v_eski, '--[^\n\r]*', '', 'g'), '\s+', '', 'g') then
    raise exception 'nip_rez_koru: canli govde beklenenden farkli; elle bakilmali';
  end if;
  execute format(
    'create or replace function public.nip_rez_koru() returns trigger language plpgsql security definer set search_path to ''public'' as %L',
    v_yeni);
  raise notice 'nip_rez_koru: e-posta / dil temizligi eklendi';
end
$do$;

-- ----------------------------------------------------------------------------
-- c) KOPRU: nip_gecis_verisi (Order her 5 dakikada okur)
-- ----------------------------------------------------------------------------
-- 'rezervasyonlar' bolumunde email / lang artik once rezervasyonun kendi
-- degeridir; bossa eskisi gibi profilinki (lang icin en son 'tr').
-- 'uyeler' bolumune DOKUNULMAZ (uye kimligi = dogrulanmis profil adresi).
--
-- YONTEM (20261202_order_rezervasyon_misafir ile ayni): canli tanim okunur,
-- YALNIZ asagidaki ifade degistirilir, tanim yeniden yazilir. Ifade yoksa ve
-- tanim zaten yeni ifadeyi tasiyorsa hicbir sey yapilmaz; ikisi de yoksa ya
-- da eski ifade birden cok yerde geciyorsa durur. Yetkiler (grant) korunur.
do $$
declare
  v_imza  regprocedure := 'public.nip_gecis_verisi(text)'::regprocedure;
  v_tanim text;
  v_son   text;
  v_eski  text := $e$'email', nullif(lower(btrim(p.email)), ''), 'lang', coalesce(p.language, 'tr'),$e$;
  v_yeni  text := $y$'email', coalesce(nullif(lower(btrim(r.email)), ''), nullif(lower(btrim(p.email)), '')), 'lang', coalesce(nullif(r.lang, ''), p.language, 'tr'),$y$;
  v_uye   text := $u$'id', p.id, 'email', nullif(lower(btrim(p.email)), ''),$u$;
  n       int;
begin
  v_tanim := pg_get_functiondef(v_imza);
  n := (length(v_tanim) - length(replace(v_tanim, v_eski, ''))) / length(v_eski);
  if n = 0 then
    if position(v_yeni in v_tanim) > 0 then
      raise notice 'nip_gecis_verisi: rezervasyonun kendi e-postasi / dili zaten okunuyor; degisiklik yok';
      return;
    end if;
    raise exception 'nip_gecis_verisi: beklenen ifade bulunamadi; elle bakilmali';
  end if;
  if n <> 1 then
    raise exception 'nip_gecis_verisi: beklenen ifade % yerde geciyor (1 olmali); elle bakilmali', n;
  end if;
  if position(v_uye in v_tanim) = 0 then
    raise exception 'nip_gecis_verisi: uyeler bolumu beklenen bicimde degil; elle bakilmali';
  end if;
  execute replace(v_tanim, v_eski, v_yeni);
  -- Sonuc: yeni ifade var, eskisi yok, 'uyeler' bolumu oldugu gibi.
  v_son := pg_get_functiondef(v_imza);
  if position(v_yeni in v_son) = 0 or position(v_eski in v_son) > 0 or position(v_uye in v_son) = 0 then
    raise exception 'nip_gecis_verisi: yazilan tanim beklenen gibi degil';
  end if;
  raise notice 'nip_gecis_verisi: rezervasyonun kendi e-postasi / dili okunuyor';
end
$$;

-- PostgREST yeni sutunlari gorsun (site kaydi email / lang ile yazabilsin).
notify pgrst, 'reload schema';
