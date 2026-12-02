-- ============================================================================
-- REZERVASYON: GIRIS TURU + MISAFIR ADLARI      20261202_rezervasyon_giris_misafir
-- ============================================================================
-- Sahip (01.12.2026), web sitesindeki rezervasyon penceresi icin: "Burda giris
-- 150 yaziyor ... uygulamada genelde ucretsiz, uyelere ozel ve ucretli olarak
-- yukledigimizde olabilir ama bu girisler ucretsiz. Ayrica asagida kimle
-- geleceksiniz secenegi var; once kisi sayisi secilmeli, sonra onlarin da isim
-- ve soyisimleri girilmeli." — "Sen Order icindeki versiyonu tarif ettigim
-- sekilde duzenle, ben siteyi ona entegre edecegim."
--
-- 1) GIRIS UCRETI: public.etkinlik_giris (etkinlik kimligi -> kisi basi TL).
--    Satir yok ya da ucret bos = UCRETSIZ. "Uyelere ozel" bugunku gibi
--    events.access_type = 'members_only'.
--    Neden ayri tablo: etkinlik su an eski rezervasyon veritabaninda (RESERVE)
--    duruyor; gecisten sonra Order'da. Iki veritabani arasindaki kopru ve gecis
--    kopyasi etkinlik alanlarini acik listeyle tasir (20261118, 20261119 ve
--    RESERVE tarafi); oraya yeni alan eklemek gecisten once risk. Kimlik iki
--    tarafta da AYNI (kopya kimlikle yapilir), bu yuzden bu tablo gecisten once
--    de sonra da ayni calisir. Panel yazar, menu okur.
-- 2) MISAFIR ADLARI: nip_rezervasyon_iste kisi > 1 ise (kisi − 1) "Ad Soyad"
--    ister ('misafir' hatasi). Yerelde reservations.guest_names'e ("A B, C D"),
--    koprude RESERVE'ye ('misafirler' alani; RESERVE fonksiyonu
--    reserve_migrations/20261202_order_rezervasyon_misafir.sql) yazilir.
--    nip_rezervasyon_iste canli tanimi bu dosyadan once 20261113 ile birebir
--    aynidir (md5 a1f90e49...); degisen yalniz misafir bolumleri.
--    ON KOSUL: RESERVE yamasi (reserve_migrations/20261202_order_rezervasyon_misafir.sql)
--    bu dosyadan ONCE uygulanir; yoksa koprude adlar RESERVE'de kaybolur.
--
-- KVKK: misafir adlari yeni veri. Ayni gun 20261202_kvkk_rezervasyon.sql.
-- Yalniz EKLEME; tekrar calistirilabilir. Hicbir nesne kaldirilmaz.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) GIRIS UCRETI
-- ----------------------------------------------------------------------------
create table if not exists public.etkinlik_giris (
  event_id   uuid primary key,
  ucret      numeric(10,2) check (ucret is null or (ucret > 0 and ucret <= 100000)),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
comment on table public.etkinlik_giris is
  'Etkinlik giris ucreti (kisi basi TL). Satir yok ya da ucret bos = ucretsiz. Uyelere ozel: events.access_type. Kimlik RESERVE ve Order etkinlikleriyle ayni (20261202).';

create or replace function public.etkinlik_giris_iz()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

do $$ begin
  if not exists (select 1 from pg_trigger where tgname = 'etkinlik_giris_iz_trg' and tgrelid = 'public.etkinlik_giris'::regclass) then
    create trigger etkinlik_giris_iz_trg before insert or update on public.etkinlik_giris
      for each row execute function public.etkinlik_giris_iz();
  end if;
end $$;

alter table public.etkinlik_giris enable row level security;
-- Ucret herkese acik bilgidir (menu ve web sitesi gosterir); yazan yalniz yonetici.
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etkinlik_giris' and policyname = 'etkinlik_giris_okur') then
    create policy etkinlik_giris_okur on public.etkinlik_giris for select to anon, authenticated using (true);
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etkinlik_giris' and policyname = 'etkinlik_giris_ekle') then
    create policy etkinlik_giris_ekle on public.etkinlik_giris for insert to authenticated
      with check (public.nip_yonetici_mi());
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'etkinlik_giris' and policyname = 'etkinlik_giris_guncelle') then
    create policy etkinlik_giris_guncelle on public.etkinlik_giris for update to authenticated
      using (public.nip_yonetici_mi()) with check (public.nip_yonetici_mi());
  end if;
end $$;
-- Anonim okuyucu yalniz etkinlik ve ucreti gorur; kimin degistirdigi
-- (updated_by) ve ne zaman degil. (Supabase yeni tabloya varsayilan olarak
-- butun yetkileri verir; once geri alinir.)
revoke all on public.etkinlik_giris from anon;
grant select (event_id, ucret) on public.etkinlik_giris to anon;
grant select, insert, update on public.etkinlik_giris to authenticated;

-- ----------------------------------------------------------------------------
-- 2) MISAFIR ADLARI: menunun rezervasyon istegi
-- ----------------------------------------------------------------------------
create or replace function public.nip_rezervasyon_iste(p json)
returns json
language plpgsql
security definer
set search_path to 'public'
set statement_timeout to '10s'
as $$
declare
  v_uid uuid := auth.uid();
  c public.customers;
  v_ad text := btrim(coalesce(p->>'ad', ''));
  v_tel text := public.nip_tel_duzelt(p->>'telefon');
  v_event uuid;
  v_kisi int := 1;
  v_not text := nullif(left(btrim(coalesce(p->>'not', '')), 300), '');
  v_dil text := case when p->>'dil' in ('tr', 'en', 'ru') then p->>'dil' else 'tr' end;
  v_cihaz text := nullif(left(btrim(coalesce(p->>'cihaz', '')), 64), '');
  v_kural boolean := coalesce(p->>'kural', '') = 'true';
  -- Kuru calistirma yalniz dogrudan veritabani oturumundan (test): tarayicidan gelen istek acamaz.
  v_deneme boolean := coalesce(p->>'deneme', '') = 'true' and nullif(coalesce(auth.role(), ''), '') is null;
  v_n int;
  v_yanit json;
  v_id uuid;
  v_eposta text;     -- oturumun DOGRULANMIS e-postasi (auth.users); customers.email DEGIL
  v_h json;
  v_ip text;
  v_anahtar text;
  v_top int;
  v_misafir text[] := '{}'::text[];   -- yanindakilerin "Ad Soyad"lari (20261202)
  v_m text;
begin
  if length(v_ad) < 2 or length(v_ad) > 80 then return json_build_object('ok', false, 'hata', 'ad'); end if;
  if v_tel is null then return json_build_object('ok', false, 'hata', 'telefon'); end if;
  begin v_event := (p->>'event_id')::uuid; exception when others then v_event := null; end;
  if v_event is null then return json_build_object('ok', false, 'hata', 'etkinlik_yok'); end if;
  begin v_kisi := greatest(1, least(20, coalesce((p->>'kisi')::int, 1))); exception when others then v_kisi := 1; end;

  -- MISAFIR ADLARI (sahip 01.12.2026): "once kisi sayisi secilmeli, sonra
  -- onlarin da isim ve soyisimleri girilmeli." Kisi 1'den fazlaysa yanindaki
  -- HER kisinin adi ve soyadi zorunludur: tam (kisi − 1) ad, her biri en az
  -- iki sozcuk. Virgul bosluga cevrilir (panelde adlar virgulle ayrilir).
  if json_typeof(p->'misafirler') = 'array' then
    select coalesce(array_agg(btrim(left(btrim(regexp_replace(replace(m.x, ',', ' '), '\s+', ' ', 'g')), 80)) order by m.n), '{}'::text[])
      into v_misafir
      from json_array_elements_text(p->'misafirler') with ordinality as m(x, n)
     where btrim(coalesce(m.x, '')) <> '';
  end if;
  -- GECIS ISTISNASI: 'misafirler' anahtarini HIC gondermeyen istemci (yayindan
  -- once acilmis eski menu sekmesi) eskisi gibi kabul edilir; yeni menu
  -- anahtari her zaman gonderir (1 kisi: bos dizi). Anahtar varsa kural tamdir.
  if p->'misafirler' is not null and cardinality(v_misafir) <> v_kisi - 1 then
    return json_build_object('ok', false, 'hata', 'misafir');
  end if;
  foreach v_m in array v_misafir loop
    if length(v_m) < 3 or v_m !~ '^\S+( \S+)+$' then
      return json_build_object('ok', false, 'hata', 'misafir');
    end if;
  end loop;

  if v_uid is not null then
    select * into c from public.customers where auth_user_id = v_uid order by created_at limit 1;
    -- Kimlik: uyenin kendisinin degistirebildigi customers.email degil, giris
    -- sisteminin dogruladigi adres. (Inceleme bulgusu: uye customers.email'i
    -- baska bir uyenin adresine cevirip onun rezervasyon profiline baglanabiliyordu.)
    select nullif(lower(btrim(u.email)), '') into v_eposta
      from auth.users u where u.id = v_uid and u.email_confirmed_at is not null;
  end if;
  if c.id is null then v_eposta := null; end if;

  -- Hiz siniri: istek sahibi basina dakikada 12; toplam 120 (sigorta, kilitsiz
  -- okunur); ayni kisi 10 dakikada 5 talep.
  begin
    v_h := nullif(current_setting('request.headers', true), '')::json;
  exception when others then v_h := null; end;
  v_ip := coalesce(nullif(btrim(v_h->>'cf-connecting-ip'), ''),
                   nullif(btrim(split_part(coalesce(v_h->>'x-forwarded-for', ''), ',', 1)), ''),
                   nullif(btrim(v_h->>'x-real-ip'), ''));
  v_anahtar := case when v_ip is not null then 'ip:' || left(md5(v_ip), 16)
                    when v_cihaz is not null then 'c:' || left(md5(v_cihaz), 16)
                    else '?' end;
  insert into public.nip_rez_sayac_ip (dakika, anahtar, n) values (date_trunc('minute', now()), v_anahtar, 1)
    on conflict (dakika, anahtar) do update set n = public.nip_rez_sayac_ip.n + 1
    returning n into v_n;
  if v_n > 12 then return json_build_object('ok', false, 'hata', 'cok_hizli'); end if;
  -- (Inceleme 13.11) Ayni kaynak 10 dakikada en cok 30 deneme: telefon ve cihaz
  -- degistirerek kisi basi siniri asan betik saatte yuzlerce bekleyen talep ve
  -- Telegram mesaji uretebiliyordu. Mekan Wi-Fi'si icin genis tutuldu.
  if v_anahtar <> '?' then
    select coalesce(sum(s.n), 0) into v_n from public.nip_rez_sayac_ip s
     where s.anahtar = v_anahtar and s.dakika > now() - interval '10 minutes';
    if v_n > 30 then return json_build_object('ok', false, 'hata', 'cok_hizli'); end if;
  end if;
  -- Sigorta: tek kaynak tek basina dolduramaz (kaynak basina en cok 12 sayilir);
  -- kod sorgusu sayaclari ('k:') talep sigortasina katilmaz.
  select coalesce(sum(least(s.n, 12)), 0) into v_top from public.nip_rez_sayac_ip s
   where s.dakika = date_trunc('minute', now()) and s.anahtar not like 'k:%';
  if v_top > 120 then return json_build_object('ok', false, 'hata', 'cok_hizli'); end if;
  select count(*) into v_n from public.nip_rez_talepleri t
   where t.created_at > now() - interval '10 minutes'
     and (t.telefon = v_tel or (v_cihaz is not null and t.cihaz = v_cihaz) or (c.id is not null and t.customer_id = c.id));
  if v_n >= 5 then return json_build_object('ok', false, 'hata', 'cok_hizli'); end if;

  -- GECIS MOLASI: son kopya sirasinda yeni talep alinmaz (menu "tekrar dene" der).
  if coalesce((select a.durdu from public.nip_rez_ayar a where a.tek), false) then
    return json_build_object('ok', false, 'hata', 'baglanti');
  end if;

  -- ANAHTAR (20261113): rezervasyon yerelde sunuluyorsa RESERVE cagrilmaz.
  if public.nip_rez_yerel_mi() then
    v_yanit := public.nip_rez_yerel_iste(v_event, v_ad, v_tel, v_kisi, v_not, v_kural, v_dil, v_cihaz, c.id, v_eposta, v_deneme);
    -- Misafir adlari YENI kayda yazilir. Var olan talebe ("zaten") ve kuru
    -- calistirmaya (DNM-, kayit yok) dokunulmaz. Bicim kopruyle ayni: "A B, C D".
    if cardinality(v_misafir) > 0 and coalesce(v_yanit->>'ok', '') = 'true'
       and coalesce(v_yanit->>'zaten', '') <> 'true' and coalesce(v_yanit->>'kod', '') <> '' then
      update public.reservations r
         set guest_names = array_to_string(v_misafir, ', ')
       where r.qr_id = v_yanit->>'kod'
         and coalesce(r.guest_names, '') = '';
    end if;
    return v_yanit;
  end if;

  v_yanit := public.nip_rez_reserve_cagir('nip_order_rezervasyon', json_build_object('p', json_build_object(
    'event_id', v_event, 'ad', v_ad, 'telefon', v_tel, 'kisi', v_kisi, 'not', v_not, 'kural', v_kural,
    'uye', c.id is not null, 'profil_id', c.reserve_profile_id, 'eposta', v_eposta, 'deneme', v_deneme,
    'misafirler', to_json(v_misafir))));
  if v_yanit is null then return json_build_object('ok', false, 'hata', 'baglanti'); end if;
  if coalesce(v_yanit->>'ok', '') <> 'true' then
    return json_build_object('ok', false, 'hata', coalesce(v_yanit->>'kod', 'baglanti'));
  end if;

  v_id := (v_yanit->>'id')::uuid;
  insert into public.nip_rez_talepleri (rez_id, qr_id, customer_id, cihaz, ad, telefon, eposta, dil, event_id, etkinlik, tarih, saat, kisi, durum, durum_at)
  values (v_id, v_yanit->>'qr_id', c.id, v_cihaz, v_ad, v_tel, v_eposta, v_dil, v_event,
          v_yanit->>'event_name', (v_yanit->>'event_date')::date, nullif(v_yanit->>'event_time', ''),
          coalesce((v_yanit->>'kisi')::int, v_kisi), coalesce(v_yanit->>'status', 'pending'), now())
  on conflict (rez_id) do update
     set customer_id = coalesce(public.nip_rez_talepleri.customer_id, excluded.customer_id),
         eposta = coalesce(public.nip_rez_talepleri.eposta, excluded.eposta),
         dil = excluded.dil, durum = excluded.durum, durum_at = now();

  return json_build_object('ok', true, 'zaten', coalesce(v_yanit->>'zaten', '') = 'true',
    'kod', v_yanit->>'qr_id', 'durum', coalesce(v_yanit->>'status', 'pending'),
    'etkinlik', v_yanit->>'event_name', 'tarih', v_yanit->>'event_date', 'saat', nullif(v_yanit->>'event_time', ''),
    'kisi', coalesce((v_yanit->>'kisi')::int, v_kisi), 'eposta', v_eposta is not null);
end $$;

comment on function public.nip_rezervasyon_iste(json) is
  'Menu rezervasyon istegi. Kisi > 1 ise yanindakilerin "Ad Soyad"lari zorunlu (misafirler). Yerel ya da RESERVE yoluna anahtar karar verir (20261113, 20261202).';
