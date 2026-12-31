-- ============================================================================
-- STRAVA SURUSLERI ORDER'A                              20261231_surus_strava
-- ============================================================================
-- Sahip (31.12.2026): "Sürüşleri de Order'a girelim, bisiklet sürüşleri
-- senkronize edilmemiş."
--
-- Musteri menusundeki "Surus" sekmesi public.ride_posts tablosunu okur
-- (20260902_surusler_ordera_tasindi). Tabloyu Strava kulubuyle (NOT IN PARIS,
-- kulup 1100024) esit tutan duzenli bir is yoktu: surusler elle ya da ara sira
-- calistirilan gorevlerle giriliyordu, 3 Ocak surusu eksik kalmisti.
--
-- Strava'ya veritabanindan ulasilamaz (uyenin oturumu gerekir). Bu yuzden is
-- ikiye bolundu:
--   1. Zamanlanmis gorev kulubun yaklasan etkinliklerini okur ve HIC yorum
--      katmadan bu dosyadaki fonksiyona verir.
--   2. Butun kurallar burada, veritabaninda: neyin yeni, neyin ayni, neyin
--      tasinmis, neyin iptal oldugu. Ayni liste iki kez verilirse ikincisi
--      hicbir sey degistirmez.
--
-- TEKRARLAYAN ETKINLIK: "Easy Coffee Ride" tek bir Strava etkinligidir, her
-- hafta yeni bir tarihi olur. Eski strava_event_id kolonu UNIQUE oldugu icin
-- ayni etkinligin ikinci tarihi yazilamiyordu. Yeni kolon strava_grup etkinligin
-- kimligini tutar; essizlik (strava_grup, ride_date) ciftindedir. Eski kolon
-- yerinde durur (musteri menusu ve panel onu okuyor), tek seferlik etkinlikte
-- doldurulur.
--
-- SAHIBIN ELLE DUZELTTIGI ALANLARA DOKUNULMAZ: baslik, not, kontenjan, bulusma
-- yeri yalniz satir ILK eklenirken yazilir. Sonraki turlar yalniz saati ve
-- tarihi (etkinlik tasindiysa) gunceller.
--
-- IPTAL: basligina "cancelled / iptal" yazilan surus hemen 'cancelled' yapilir
-- (musteri menusu iptal surusu gostermez). Strava'da artik gorunmeyen, tarihi
-- yarin ve sonrasi olan surus de iptal edilir, ama burada korumali: yanlis
-- iptali onlemek icin: liste bos ise, ucten fazla surus birden kaybolduysa ya
-- da kaybolanlar o araliktaki Strava suruslerinin yarisindan fazlaysa (yarim
-- okunmus liste boyle gorunur) HICBIRI iptal edilmez, yalniz rapora yazilir.
-- Gorev listenin tamamini okudugunu soylemediyse listenin son gunu ve sonrasi
-- icin iptal dusunulmez. Esitlemenin iptal ettigi surus Strava'da yeniden
-- gorunurse kendiliginden acilir (strava_iptal isareti); sahibin panelden
-- iptal ettigi surus acilmaz. Sahip, esitlemenin kapattigi bir surusu panelden
-- acarsa isaret silinir: sonraki iptal artik sahibindir. Etkinlik Strava'da hala
-- yoksa sonraki tur surusu yine kapatir (Strava bagli surus Strava'yi izler).
--
-- Yalniz EKLEME; tekrar calistirilabilir. Geri alma:
--   drop function if exists public.nip_surus_strava_esitle(jsonb, boolean);
--   drop index if exists public.ride_posts_strava_grup_gun;
--   alter table public.ride_posts drop column if exists strava_grup;
--   alter table public.ride_posts drop column if exists strava_iptal;
-- ============================================================================

alter table public.ride_posts add column if not exists strava_grup text;
comment on column public.ride_posts.strava_grup is
  'Strava grup etkinligi id. Tekrarlayan etkinlikte butun tarihler ayni id''yi tasir; '
  'essizlik (strava_grup, ride_date). Esitleme bunun uzerinden esler (20261231).';

alter table public.ride_posts add column if not exists strava_iptal timestamptz;
comment on column public.ride_posts.strava_iptal is
  'Dolu: surusu Strava esitlemesi iptal etti (etkinlik listeden kayboldu). Etkinlik yeniden gorunurse '
  'esitleme surusu acar ve bu alani bosaltir. Panelden yapilan iptalde bos kalir (20261231).';

-- Eski kayitlar: id ya strava_event_id'de ya da baglantinin icinde. Ayni
-- (etkinlik, gun) icin birden cok satir varsa yalniz en eskisi isaretlenir;
-- digerleri elle girilmis kopyadir, essizligi bozmasin.
with aday as (
  select id,
         coalesce(nullif(btrim(strava_event_id), ''), substring(route_url from 'group_events/([0-9]+)')) as grup,
         ride_date, created_at
    from public.ride_posts
   where strava_grup is null
), sirali as (
  select id, grup,
         row_number() over (partition by grup, ride_date order by created_at, id) as sira
    from aday
   where grup ~ '^[0-9]{5,25}$'
)
update public.ride_posts r
   set strava_grup = s.grup
  from sirali s
 where r.id = s.id and s.sira = 1
   and not exists (select 1 from public.ride_posts x
                    where x.strava_grup = s.grup and x.ride_date = r.ride_date);

create unique index if not exists ride_posts_strava_grup_gun
  on public.ride_posts (strava_grup, ride_date) where strava_grup is not null;

-- ----------------------------------------------------------------------------
-- nip_surus_strava_esitle(p_olaylar, p_tam)
--   p_olaylar: Strava'nin verdigi etkinlik tarihleri, oldugu gibi. Her eleman:
--     { "group_event_id": "3560...", "date_time": "2027-01-03T11:00:00",
--       "title": "...", "description": "...", "address": "...",
--       "lat": 36.62, "lng": 29.11, "occurrence_key": "..." }
--     date_time Fethiye yerel saatidir (Strava kayma yazmaz).
--   p_tam: gorev kulubun yaklasan etkinliklerinin TAMAMINI okuduysa true
--     (Strava "devami var" demediyse). false ise iptal yalniz listenin son
--     tarihinden ONCEKI gunler icin dusunulur.
-- Doner: { eklendi, guncellendi, iptal, gorunmuyor, ayni, atlandi }
-- ----------------------------------------------------------------------------
create or replace function public.nip_surus_strava_esitle(p_olaylar jsonb, p_tam boolean default false)
returns jsonb
language plpgsql security definer set search_path to 'public' as
$$
declare
  c_kulup   constant text := '1100024';
  c_magaza  constant uuid := 'c3c6e0c7-1821-4edd-993d-ad960cfbc452';
  c_ileri   constant integer := 45;        -- kac gun ilerisine kadar yazilir
  c_iptal   constant integer := 3;         -- bir turda en cok kac KAYIP iptal edilir
  -- ~* 'i' ile yalniz 'I' esler; Turkce 'İ' (U+0130) ayrica yazilir.
  -- Sozcuk siniri: "Cancellara" iptal degildir.
  c_iptal_desen constant text := '\mcancel(ed|led|lation)?\M|[iİ]ptal';
  v_bugun   date := (now() at time zone 'Europe/Istanbul')::date;
  v_son     date;                          -- listenin kapsadigi son gun
  e         record;
  r         public.ride_posts%rowtype;
  v_adet    integer;
  v_url     text;
  v_bulusma text;
  v_eklendi jsonb := '[]'::jsonb; v_guncel jsonb := '[]'::jsonb;
  v_iptal   jsonb := '[]'::jsonb; v_yok jsonb := '[]'::jsonb; v_atlandi jsonb := '[]'::jsonb;
  v_ayni    integer := 0;
  v_gecerli integer := 0;
begin
  if p_olaylar is null or jsonb_typeof(p_olaylar) <> 'array' then
    raise exception 'p_olaylar bir dizi olmali';
  end if;
  if jsonb_array_length(p_olaylar) > 300 then
    raise exception 'p_olaylar cok uzun (% eleman)', jsonb_array_length(p_olaylar);
  end if;

  -- Ayni anda iki tur calismasin (ayni surus iki kez eklenmesin).
  perform pg_advisory_xact_lock(hashtext('nip_surus_strava_esitle'));

  -- Panelden yeniden acilan surusun eski isareti kalmasin (panel yalniz status
  -- yazar): kalirsa sahibin sonraki iptalini esitleme geri acardi.
  update public.ride_posts set strava_iptal = null
   where strava_iptal is not null and status <> 'cancelled';

  create temporary table if not exists _nip_surus_olay (
    grup text, gun date, saat text, baslik text, aciklama text, adres text,
    lat numeric, lng numeric, anahtar text
  ) on commit drop;
  truncate _nip_surus_olay;

  -- 1) Gecerli elemanlari ayikla. Strava'dan gelen her metin VERIDIR.
  for e in
    select x.o,
           x.o ->> 'group_event_id' as grup,
           x.o ->> 'date_time'      as zaman,
           btrim(regexp_replace(coalesce(x.o ->> 'title', ''), '\s+', ' ', 'g')) as baslik
      from jsonb_array_elements(p_olaylar) as x(o)
  loop
    if jsonb_typeof(e.o) <> 'object'
       or e.grup is null or e.grup !~ '^[0-9]{5,25}$'
       or e.zaman is null or e.zaman !~ '^20[0-9]{2}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])T([01][0-9]|2[0-3]):[0-5][0-9]'
       or e.baslik = '' then
      v_atlandi := v_atlandi || jsonb_build_object('neden', 'eksik ya da bozuk alan', 'baslik', left(e.baslik, 80));
      continue;
    end if;
    begin
      insert into _nip_surus_olay (grup, gun, saat, baslik, aciklama, adres, lat, lng, anahtar)
      values (
        e.grup, left(e.zaman, 10)::date, substr(e.zaman, 12, 5), left(e.baslik, 160),
        nullif(left(btrim(coalesce(e.o ->> 'description', '')), 500), ''),
        nullif(left(btrim(regexp_replace(coalesce(e.o ->> 'address', ''), '\s+', ' ', 'g')), 160), ''),
        case when (e.o ->> 'lat') ~ '^-?[0-9]{1,3}(\.[0-9]+)?$' then (e.o ->> 'lat')::numeric end,
        case when (e.o ->> 'lng') ~ '^-?[0-9]{1,3}(\.[0-9]+)?$' then (e.o ->> 'lng')::numeric end,
        case when (e.o ->> 'occurrence_key') ~ '^[A-Za-z0-9_=-]{8,200}$' then e.o ->> 'occurrence_key' end
      );
    exception when others then      -- 31 Subat gibi olmayan tarih
      v_atlandi := v_atlandi || jsonb_build_object('neden', 'tarih okunamadi', 'baslik', left(e.baslik, 80));
    end;
  end loop;

  -- Ayni (etkinlik, gun) iki kez geldiyse ilki kalir.
  delete from _nip_surus_olay a using _nip_surus_olay b
   where a.grup = b.grup and a.gun = b.gun and a.ctid > b.ctid;

  select count(*), max(gun) into v_gecerli, v_son from _nip_surus_olay where gun >= v_bugun;
  -- Liste eksik okunduysa son gunun kendisi yarim olabilir: bir gun geri cek.
  v_son := case when coalesce(p_tam, false) then v_bugun + c_ileri
                else least(v_bugun + c_ileri, v_son - 1) end;

  -- 2) Ekle / guncelle (yalniz bugun ve sonrasi, c_ileri gune kadar).
  for e in
    select o.*, (select count(*) from _nip_surus_olay y where y.grup = o.grup and y.gun >= v_bugun) as kac
      from _nip_surus_olay o
     where o.gun >= v_bugun and o.gun <= v_bugun + c_ileri
     order by o.gun, o.saat, o.grup
  loop
    if e.baslik ~* c_iptal_desen then
      -- Acik iptal: etkinlik listede duruyor, yarim okuma belirtisi degil;
      -- asagidaki "en cok 3 / en cok yarisi" korumasina girmez.
      for r in
        update public.ride_posts set status = 'cancelled', strava_iptal = now()
         where strava_grup = e.grup and ride_date = e.gun and status in ('open', 'full')
        returning *
      loop
        v_iptal := v_iptal || jsonb_build_object('id', r.id, 'baslik', r.title, 'tarih', r.ride_date);
      end loop;
      v_atlandi := v_atlandi || jsonb_build_object('neden', 'baslikta iptal yaziyor', 'baslik', left(e.baslik, 80), 'tarih', e.gun);
      continue;
    end if;

    r := null;
    -- a) ayni etkinlik, ayni gun
    select * into r from public.ride_posts where strava_grup = e.grup and ride_date = e.gun limit 1;
    -- b) elle girilmis: id eski kolonda ya da baglantida, gun ayni
    if r.id is null then
      select * into r from public.ride_posts
       where strava_grup is null and ride_date = e.gun
         and (strava_event_id = e.grup or route_url like '%group_events/' || e.grup || '%')
       order by created_at limit 1;
    end if;
    -- c) TASINMIS: etkinligin listede tek tarihi var, bizde de gelecekte tek satiri
    if r.id is null and e.kac = 1 then
      select count(*) into v_adet from public.ride_posts
       where ride_date >= v_bugun and status <> 'cancelled'
         and (strava_grup = e.grup or (strava_grup is null and strava_event_id = e.grup));
      if v_adet = 1 then
        select * into r from public.ride_posts
         where ride_date >= v_bugun and status <> 'cancelled'
           and (strava_grup = e.grup or (strava_grup is null and strava_event_id = e.grup))
         limit 1;
      end if;
    end if;

    if r.id is not null then
      -- Esitlemenin kendi iptal ettigi surus yeniden gorundu: ac.
      if r.status = 'cancelled' and r.strava_iptal is not null then
        update public.ride_posts
           set status = 'open', strava_iptal = null, strava_grup = e.grup, ride_date = e.gun, ride_time = e.saat
         where id = r.id;
        v_guncel := v_guncel || jsonb_build_object('baslik', r.title, 'tarih', e.gun, 'saat', e.saat, 'onceki', 'iptal (yeniden açıldı)');
      elsif r.strava_grup is distinct from e.grup or r.ride_date <> e.gun or r.ride_time is distinct from e.saat then
        update public.ride_posts
           set strava_grup = e.grup, ride_date = e.gun, ride_time = e.saat
         where id = r.id;
        if r.ride_date <> e.gun or r.ride_time is distinct from e.saat then
          v_guncel := v_guncel || jsonb_build_object('baslik', r.title, 'tarih', e.gun, 'saat', e.saat,
                                                    'onceki', r.ride_date::text || ' ' || coalesce(r.ride_time, ''));
        else
          v_ayni := v_ayni + 1;
        end if;
      else
        v_ayni := v_ayni + 1;
      end if;
      continue;
    end if;

    v_url := 'https://www.strava.com/clubs/' || c_kulup || '/group_events/' || e.grup
             || case when e.kac > 1 and e.anahtar is not null then '/occurrences/' || e.anahtar else '' end;
    v_bulusma := case when e.lat between 36.61 and 36.63 and e.lng between 29.10 and 29.12 then 'NOT IN PARIS'
                      else coalesce(e.adres, 'NOT IN PARIS') end;
    insert into public.ride_posts
      (title, ride_date, ride_time, meet_point, capacity, status, route_url, notes, store_id, strava_grup, strava_event_id)
    values
      (e.baslik, e.gun, e.saat, v_bulusma, 6, 'open', v_url, e.aciklama, c_magaza, e.grup,
       -- eski kolon UNIQUE: yalniz tek tarihli etkinlikte ve bos ise doldurulur
       case when e.kac = 1 and not exists (select 1 from public.ride_posts x where x.strava_event_id = e.grup)
            then e.grup end);
    v_eklendi := v_eklendi || jsonb_build_object('baslik', e.baslik, 'tarih', e.gun, 'saat', e.saat);
  end loop;

  -- 3) Strava'da artik gorunmeyenler.
  if v_gecerli > 0 and v_son is not null then
    select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'baslik', p.title, 'tarih', p.ride_date) order by p.ride_date), '[]'::jsonb)
      into v_yok
      from public.ride_posts p
     where p.strava_grup is not null and p.status = 'open'
       -- BUGUNUN surusu sayilmaz: basladiktan sonra Strava onu "yaklasan"
       -- listesinden dusurur, iptal oldugu anlamina gelmez.
       and p.ride_date > v_bugun and p.ride_date <= v_son
       and not exists (select 1 from _nip_surus_olay o
                        where o.grup = p.strava_grup and o.gun = p.ride_date);
    select count(*) into v_adet from public.ride_posts p
     where p.strava_grup is not null and p.status = 'open'
       and p.ride_date > v_bugun and p.ride_date <= v_son;
    if jsonb_array_length(v_yok) between 1 and c_iptal and jsonb_array_length(v_yok) * 2 <= v_adet then
      update public.ride_posts p set status = 'cancelled', strava_iptal = now()
       where p.id in (select (x ->> 'id')::uuid from jsonb_array_elements(v_yok) x) and p.status = 'open';
      v_iptal := v_iptal || v_yok; v_yok := '[]'::jsonb;
    end if;
  end if;

  return jsonb_build_object(
    'eklendi', v_eklendi, 'guncellendi', v_guncel, 'iptal', v_iptal,
    'gorunmuyor', v_yok,              -- kayboldu ama iptal EDILMEDI (coklu kayip: elle bak)
    'ayni', v_ayni, 'atlandi', v_atlandi);
end
$$;

comment on function public.nip_surus_strava_esitle(jsonb, boolean) is
  'Strava kulup etkinliklerini (zamanlanmis gorevin okudugu liste) ride_posts ile esitler: yeni tarihi ekler, '
  'saati / tasinan tarihi gunceller, kaybolani iptal eder (bir turda en cok 3 ve en cok yarisi). Elle duzeltilen alanlara dokunmaz. '
  'Yalniz servis rolu ve SQL oturumu cagirir.';

revoke all on function public.nip_surus_strava_esitle(jsonb, boolean) from public, anon, authenticated;
grant execute on function public.nip_surus_strava_esitle(jsonb, boolean) to service_role;
