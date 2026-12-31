-- ============================================================================
-- PARTI ANAHTARI — ana ekrandan ac/kapat           20261231_parti_anahtari
-- ============================================================================
-- Sahip (31.12.2026): "Parti modunu otomasyonla açmak, saat belirlemek güzel
-- ama ana ekrana bir switch koysak daha kolay olur. Bazen erken başlayabilir
-- parti."
--
-- Anahtar ekranda (TablesPage) duruyor; burada iki eksik kapaniyor:
--
-- 1) KAPATMA ISE YARAMIYORDU. Program saatindeyken (secili gunler 22:00-04:00)
--    "Bitir" yalniz elle acma damgasini (party_manual_until) siliyordu; program
--    hala acik oldugu icin menu parti menusunde kaliyordu. Anahtar kapatinca
--    kapanmali.
--    -> app_settings.party_manual_off_until (timestamptz, jsonb metin): bu ana
--       kadar PROGRAM YOK SAYILIR. O gecenin pencere bitisine kurulur; ertesi
--       gece program yine kendiliginden acar. Elle acma hepsinden ustundur.
--
-- 2) SABAHA KARSI ACILAN PARTI ERTESI GUNE SARKIYORDU. Bitis "isletme gunu
--    + 1 gun, 05:00" idi; isletme gunu 03:00'te dondugu icin 03:30'da acilan
--    parti ERTESI gunun 05:00'ine (25 saat) kuruluyordu: ertesi gun kahve
--    isteyen musteri yalniz parti menusunu gorurdu. (31.12.2026 03:52'de tam
--    bu oldu.) 05:00'ten sonra yeniden acilan parti de ayni sekilde sarkardi.
--    -> bitis: 08:00'den once acildiysa O sabahin 05:00'i, ama en az 2 saat
--       sonrasi (03:52 -> 05:52, 05:05 -> 07:05); 08:00 ve sonrasinda
--       acildiysa ertesi sabah 05:00. Ayni hesap: src/lib/parti.js manuelBitis.
--
-- 3) BOS SAAT ALANI SATISI DURDURUYORDU (eski hata, inceleme buldu). Ayarlar
--    ekraninda parti saati silinip kaydedilince app_settings'e "" yaziliyor,
--    fn_is_party_now_programli bunu ::time'a cevirirken HATA veriyordu. O
--    fonksiyon stok tetikleyicilerinden cagrildigi icin mutfaga urun
--    gondermek ve odeme almak da hata veriyordu ("Girdiğin bilgi geçerli
--    değil"). Simdi: saat okunamiyorsa program KAPALI sayilir, hicbir sey
--    hata vermez; fn_is_party_now ve nip_parti_durum ayrica korumali
--    (bozuk damga da satisi durduramaz).
--
-- Kural uc yerde AYNI kalmali: fn_is_party_now (stok dusumu), nip_parti_durum
-- (kasa + anahtar) ve src/lib/parti.js partiAcikMi (musteri menusu).
--   1. simdi < party_manual_until        -> acik   ('manuel')
--   2. simdi < party_manual_off_until    -> kapali
--   3. program (fn_is_party_now_programli)
--
-- Damgalar ISO-8601 UTC yazilir ("2027-01-01T02:00:00Z"): musteri menusu
-- app_settings'i dogrudan okur ve Safari Postgres'in metin bicimini
-- ("2027-01-01 02:00:00+00") tarih saymaz. Eski bicim de okunur (parti.js
-- zamanOku; sunucuda ::timestamptz ikisini de kabul eder).
--
-- Tekrar calistirilabilir (yalniz create or replace). Geri alma: bu dosyadaki
-- dort fonksiyonu 20260828_parti_dugmesi.sql'deki govdeleriyle yeniden kur,
--   delete from public.app_settings where key = 'party_manual_off_until';
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0) Program (gun + saat) — bozuk saat hata vermez, program kapali sayilir
-- ----------------------------------------------------------------------------
-- Govde 20260828_parti_dugmesi.sql ile ayni; tek fark iki saatin korumali
-- okunmasi: "22:00" / "22:00:00" / "9:30" gecerli, "" ya da baska her sey NULL
-- (= program yok). Yetkiler aynen kalir (create or replace korur): yalniz
-- sahip fonksiyonlar cagirir.
create or replace function public.fn_is_party_now_programli(p_store_id uuid)
returns boolean
language plpgsql stable security definer set search_path to 'public' as
$$
declare
  v_from time; v_until time; v_days jsonb; v_enabled jsonb;
  v_now timestamptz := now(); v_local timestamp; v_time time; v_party_date date;
begin
  select value into v_enabled
    from app_settings where key = 'party_mode_enabled' and store_id = p_store_id;
  if coalesce(v_enabled #>> '{}', 'false') <> 'true' then return false; end if;

  select case when (value #>> '{}') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
              then (value #>> '{}')::time end into v_from
    from app_settings where key = 'party_mode_from' and store_id = p_store_id;
  select case when (value #>> '{}') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
              then (value #>> '{}')::time end into v_until
    from app_settings where key = 'party_mode_until' and store_id = p_store_id;
  select value into v_days
    from app_settings where key = 'party_days' and store_id = p_store_id;

  if v_from is null or v_until is null then return false; end if;
  if v_days is null or jsonb_typeof(v_days) <> 'array' or jsonb_array_length(v_days) = 0 then
    return false;
  end if;

  v_local := v_now at time zone 'Europe/Istanbul';
  v_time  := v_local::time;

  if v_from <= v_until then
    if v_time >= v_from and v_time < v_until then v_party_date := v_local::date;
    else return false; end if;
  else
    if v_time >= v_from then v_party_date := v_local::date;
    elsif v_time < v_until then v_party_date := (v_local - interval '1 day')::date;
    else return false; end if;
  end if;

  return v_days @> to_jsonb(extract(isodow from v_party_date)::int);
end $$;

-- ----------------------------------------------------------------------------
-- 1) Parti durumu — ekranlarin okudugu tek kaynak
-- ----------------------------------------------------------------------------
create or replace function public.nip_parti_durum(p_store_id uuid)
returns table (
  aktif        boolean,
  kaynak       text,          -- 'manuel' | 'program' | 'kapali'
  biter        timestamptz,   -- elle acilan pencerenin bitisi
  urun_sayisi  integer        -- parti menusunde satista kac urun var
)
language plpgsql stable security definer set search_path to 'public' as
$$
declare
  v_until timestamptz;
  v_off   timestamptz;
  v_elle  boolean;
  v_prog  boolean;
  v_adet  integer;
begin
  -- Bozuk bir damga ya da ayar ekrani kilitlemesin: okunamayan durum KAPALI
  -- sayilir (fail-safe yon: normal menu).
  begin
    select (value #>> '{}')::timestamptz into v_until
      from app_settings where key = 'party_manual_until' and store_id = p_store_id;
    select (value #>> '{}')::timestamptz into v_off
      from app_settings where key = 'party_manual_off_until' and store_id = p_store_id;

    v_elle := v_until is not null and now() < v_until;
    v_prog := not (v_off is not null and now() < v_off)
              and coalesce(public.fn_is_party_now_programli(p_store_id), false);
  exception when others then
    v_until := null; v_elle := false; v_prog := false;
  end;

  select count(*) into v_adet
    from public.products p
   where p.show_in_party_menu and p.is_available
     and (p.store_id = p_store_id or p_store_id = any(coalesce(p.additional_store_ids, '{}')));

  return query select
    v_elle or v_prog,
    case when v_elle then 'manuel' when v_prog then 'program' else 'kapali' end,
    v_until,
    coalesce(v_adet, 0);
end $$;

revoke all on function public.nip_parti_durum(uuid) from public;
grant execute on function public.nip_parti_durum(uuid) to anon, authenticated;

-- ----------------------------------------------------------------------------
-- 2) fn_is_party_now — stok dusumu (parti-ozel recete satirlari) bunu okur
-- ----------------------------------------------------------------------------
-- Yetkiler aynen kalir (create or replace korur).
create or replace function public.fn_is_party_now(p_store_id uuid)
returns boolean
language plpgsql stable security definer set search_path to 'public' as
$$
declare
  v_until timestamptz;
  v_off   timestamptz;
begin
  select (value #>> '{}')::timestamptz into v_until
    from app_settings where key = 'party_manual_until' and store_id = p_store_id;
  if v_until is not null and now() < v_until then return true; end if;

  select (value #>> '{}')::timestamptz into v_off
    from app_settings where key = 'party_manual_off_until' and store_id = p_store_id;
  if v_off is not null and now() < v_off then return false; end if;

  return coalesce(public.fn_is_party_now_programli(p_store_id), false);
exception when others then
  -- Stok tetikleyicileri bunu cagirir: bozuk bir ayar SATISI DURDURAMAZ.
  -- Okunamayan durum = parti kapali (normal recete satirlari).
  return false;
end $$;

-- ----------------------------------------------------------------------------
-- 3) Anahtar: ac / kapat
-- ----------------------------------------------------------------------------
create or replace function public.nip_parti_ac(p_store_id uuid, p_ac boolean)
returns table (aktif boolean, kaynak text, biter timestamptz, urun_sayisi integer)
language plpgsql security definer set search_path to 'public' as
$$
declare
  v_staff record;
  v_adet  integer;
  v_until timestamptz;
  v_bitis time;
  v_yerel timestamp := now() at time zone 'Europe/Istanbul';
begin
  select s.id, s.name, s.role::text as role, s.store_ids into v_staff
    from public.staff s
   where s.auth_id = (select auth.uid()) and s.is_active;

  if v_staff.id is null then raise exception 'parti: yetkisiz'; end if;
  if v_staff.role in ('viewer', 'kitchen') then
    raise exception 'parti: % rolu parti menusunu degistiremez', v_staff.role;
  end if;
  if not (p_store_id = any(v_staff.store_ids)) then
    raise exception 'parti: bu magaza icin yetkin yok';
  end if;

  if p_ac then
    -- SERT FILTRE KILIDI: isaretli urun yoksa parti menusu bos kalirdi.
    select count(*) into v_adet
      from public.products p
     where p.show_in_party_menu and p.is_available
       and (p.store_id = p_store_id or p_store_id = any(coalesce(p.additional_store_ids, '{}')));
    if coalesce(v_adet, 0) = 0 then
      raise exception 'parti: parti menusunde satista urun yok — once Parti Menusu ekranindan urun sec';
    end if;

    -- Bitis (Istanbul): 08:00'den once acildiysa O sabahin 05:00'i, 08:00 ve
    -- sonrasinda acildiysa ertesi sabahin 05:00'i; her durumda en az 2 saat.
    -- Ust sinir sart ("kapatmayi unuttum" ertesi gune sarkmasin). Ornekler:
    -- 20:30 -> 05:00, 00:30 -> 05:00, 03:52 -> 05:52, 05:05 -> 07:05.
    -- Ayni hesap istemcide: src/lib/parti.js manuelBitis (onay metni).
    v_until := ((case when v_yerel::time < time '08:00' then v_yerel::date else v_yerel::date + 1 end)
                + time '05:00') at time zone 'Europe/Istanbul';
    v_until := greatest(v_until, now() + interval '2 hours');

    insert into public.app_settings(key, value, store_id, updated_at)
    values ('party_manual_until', to_jsonb(to_char(v_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), p_store_id, now())
    on conflict (key, store_id) do update
      set value = excluded.value, updated_at = now();

    delete from public.app_settings
     where key = 'party_manual_off_until' and store_id = p_store_id;
  else
    delete from public.app_settings
     where key = 'party_manual_until' and store_id = p_store_id;

    if coalesce(public.fn_is_party_now_programli(p_store_id), false) then
      -- Program su an acik: bu gecenin pencere bitisine kadar yok say.
      select case when (value #>> '{}') ~ '^([01]?[0-9]|2[0-3]):[0-5][0-9](:[0-5][0-9])?$'
                  then (value #>> '{}')::time end into v_bitis
        from app_settings where key = 'party_mode_until' and store_id = p_store_id;
      v_until := ((case when v_yerel::time < v_bitis then v_yerel::date else v_yerel::date + 1 end)
                  + v_bitis) at time zone 'Europe/Istanbul';
      -- Bitis saati okunamadiysa (olmamali: program aciksa saat gecerlidir)
      -- anahtar yine de kapatsin; app_settings.value bos olamaz.
      v_until := coalesce(v_until, now() + interval '8 hours');

      insert into public.app_settings(key, value, store_id, updated_at)
      values ('party_manual_off_until', to_jsonb(to_char(v_until at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')), p_store_id, now())
      on conflict (key, store_id) do update
        set value = excluded.value, updated_at = now();
    else
      delete from public.app_settings
       where key = 'party_manual_off_until' and store_id = p_store_id;
    end if;
  end if;

  return query select * from public.nip_parti_durum(p_store_id);
end $$;

comment on function public.nip_parti_ac(uuid, boolean) is
  'Parti anahtari: vardiyadaki calisan ana ekrandan acar/kapatir. Acarken parti '
  'menusunde satista urun yoksa REDDEDER. Acilan pencere sabah 05:00 TR''de '
  '(sabaha karsi acildiysa en az 2 saat sonra) kendiliginden kapanir. '
  'Program saatindeyken kapatilirsa o gecenin sonuna '
  'kadar program yok sayilir (party_manual_off_until).';

revoke all on function public.nip_parti_ac(uuid, boolean) from anon, public;
grant execute on function public.nip_parti_ac(uuid, boolean) to authenticated;
