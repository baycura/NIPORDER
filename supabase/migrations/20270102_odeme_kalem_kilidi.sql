-- ============================================================================
-- ODEME KALEMLERE GORE, KAPANMIS HESABA URUN YOK   20270102_odeme_kalem_kilidi
-- ============================================================================
-- Yilbasi partisinden once yapilan incelemede kalan iki acik:
--
-- 1) EKSIK TAHSILAT. orders.total'i ekran yazar. Yazim gecikir ya da kaybolursa,
--    ya da ikinci bir cihaz odeme sirasinda urun eklerse, nip_odeme_al eksik
--    tutari kabul edip butun urunleri "odendi" isaretliyordu. Artik toplam
--    KALEMLERDEN okunur; kalemler odeme bitene kadar kilitlidir. Ekrandaki
--    tutar eskiyse odeme reddedilir, hicbir sey yazilmaz.
-- 2) KAYBOLAN ADET. Ekran adedi MUTLAK yaziyordu ("3 yap"): iki cihaz ayni
--    satira dokununca birinin dokunusu siliniyordu. nip_kalem_adet FARKI yazar
--    ("1 artir"); iki dokunus da sayilir.
-- 3) Kapanmis (odenmis / borca yazilmis / iptal) hesaba urun eklenemez, adedi
--    artirilamaz: parasi hic alinmamis urun kaliyordu. Odeme surerken gelen
--    ekleme odemeyi bekler, hesap kapandiysa reddedilir; kasiyer uyariyi gorur.
--
-- Son 30 gunde odenen 319 hesabin hepsinde toplam = kalem toplami (canlida
-- olculdu): mesru hesap etkilenmez.
--
-- Veri degistirmez. Tekrar calistirilabilir. Geri alma:
--   drop trigger if exists trg_kapali_hesap_kilidi on public.order_items;
--   drop function if exists public.fn_kapali_hesap_kilidi();
--   drop function if exists public.nip_kalem_adet(uuid, integer);
--   nip_odeme_al: 20261013_borc_puan.sql icindeki tanim yeniden calistirilir.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1) Kapanmis hesaba urun eklenmez
-- ----------------------------------------------------------------------------
-- SECURITY DEFINER: musteri (anon) siparisi okuyamaz ama urun ekleyebilir;
-- kontrol onun icin de calismali. Yalniz durum okunur, disari bilgi vermez.
create or replace function public.fn_kapali_hesap_kilidi()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $fn$
declare v_durum text;
begin
  -- Veritabani yoneticisinin elle duzeltmesi engellenmez.
  if session_user in ('postgres', 'supabase_admin') then return new; end if;

  if tg_op = 'INSERT' then
    -- KEY SHARE: odeme hesabi kilitlediyse bitmesini bekler, sonra guncel
    -- durumu gorur. (Yabanci anahtar da ayni kilidi alir, yeni bekleme yok.)
    select o.status::text into v_durum from public.orders o
     where o.id = new.order_id for key share;
  else
    if coalesce(new.quantity, 0) <= coalesce(old.quantity, 0) then return new; end if;
    -- Burada siparis KILITLENMEZ: satir zaten kilitli, odeme once siparisi
    -- sonra satiri kilitler; ters sira kilitlenmeye yol acardi.
    select o.status::text into v_durum from public.orders o where o.id = new.order_id;
  end if;

  if v_durum in ('paid', 'debt', 'cancelled') then
    raise exception 'hesap kapanmış, ürün eklenmedi. Yeni hesap aç.';
  end if;
  return new;
end $fn$;

revoke execute on function public.fn_kapali_hesap_kilidi() from public, anon, authenticated;

drop trigger if exists trg_kapali_hesap_kilidi on public.order_items;
create trigger trg_kapali_hesap_kilidi
  before insert or update of quantity on public.order_items
  for each row execute function public.fn_kapali_hesap_kilidi();

-- ----------------------------------------------------------------------------
-- 2) nip_kalem_adet — adedi FARK olarak degistir
-- ----------------------------------------------------------------------------
-- SECURITY INVOKER: order_items RLS'i gecerli (yalniz personel yazar).
-- Azaltma dogrudan guncellemeyle ayni sinirda: mutfaga gitmis ya da odenmis
-- kalem buradan azaltilmaz, adet 1'in altina inmez (silme ayri istektir).
create or replace function public.nip_kalem_adet(p_kalem uuid, p_degisim integer)
returns integer
language plpgsql
security invoker
set search_path to 'public'
as $fn$
declare v_adet integer;
begin
  if p_degisim is null or p_degisim = 0 or abs(p_degisim) > 99 then
    raise exception 'adet: geçersiz değişim';
  end if;
  update public.order_items oi
     set quantity = oi.quantity + p_degisim
   where oi.id = p_kalem
     and oi.quantity + p_degisim >= 1
     and (p_degisim > 0
          or (oi.kitchen_status::text = 'pending' and coalesce(oi.odenen_adet, 0) = 0))
  returning oi.quantity into v_adet;
  if v_adet is null then
    raise exception 'ürün başka bir cihazda değişmiş, hesabı kontrol et';
  end if;
  return v_adet;
end $fn$;

revoke execute on function public.nip_kalem_adet(uuid, integer) from public, anon;
grant execute on function public.nip_kalem_adet(uuid, integer) to authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 3) nip_odeme_al — toplam kalemlerden, kalemler kilitli
-- ----------------------------------------------------------------------------
-- 20261013_borc_puan.sql'deki tanimin aynisi + "20270102" notlu bolumler.
create or replace function public.nip_odeme_al(
  p_order_id    uuid,
  p_method      text,
  p_amount      numeric,
  p_customer_id uuid    default null,
  p_use_points  boolean default false,
  p_fark_nedeni text    default null,
  p_fark_turu   text    default null,
  p_kalemler    jsonb   default null)
returns table (tahsil numeric, puan numeric, kalan_borc numeric, kalan numeric, kapandi boolean)
language plpgsql
set search_path to 'public'
as $fn$
declare
  o             record;
  v_staff       record;
  v_uye         uuid;
  v_borc        numeric := 0;
  v_fark_var    boolean := false;
  v_tur         text;
  v_neden       text;
  v_not         text;
  v_fark        numeric := 0;
  v_taban       numeric := 0;
  v_dagitilan   numeric := 0;
  v_son_id      uuid;
  v_pay         numeric;
  v_birim       numeric;
  k             record;
  v_subtotal    numeric;
  v_total       numeric;
  v_indirim     numeric;
  -- bolunmus odeme
  v_odenen_once numeric := 0;   -- bu hesapta daha once tahsil edilen
  v_kalan_once  numeric := 0;   -- bu odemeden ONCE odenmemis kalem toplami
  v_secilen     numeric := 0;   -- bu odemenin kapattigi kalemlerin toplami
  v_beklenen    numeric := 0;   -- fark kilidinin karsilastirdigi tutar
  v_kalan       numeric := 0;   -- bu odemeden SONRA kalan
  v_kapanir     boolean := false;
  v_kismi       boolean := false;
  v_payment_id  uuid;
  sec           record;
  v_it          record;
  v_kalem_top   numeric := 0;   -- hesabin toplami, KALEMLERDEN
  v_duzeldi     boolean := false;
begin
  if p_method not in ('cash','card','transfer','debt','online') then
    raise exception 'odeme: gecersiz yontem %', p_method;
  end if;
  if coalesce(p_amount, 0) < 0 then
    raise exception 'odeme: tutar negatif olamaz';
  end if;
  if p_fark_turu is not null and p_fark_turu not in ('indirim','eksik','bahsis','diger') then
    raise exception 'odeme: gecersiz fark turu % (indirim | eksik | bahsis | diger)', p_fark_turu;
  end if;

  select st.id, st.store_ids into v_staff
    from public.staff st
   where st.auth_id = (select auth.uid()) and st.is_active;
  if current_user in ('authenticated', 'anon') and v_staff.id is null then
    raise exception 'odeme: yetkisiz';
  end if;

  -- Siparisi KILITLE: iki kasiyer ayni hesabi ayni anda kapatamaz. Bolunmus
  -- odemede daha da onemli — iki kasiyer ayni kalemi ayri ayri tahsil ederdi.
  select * into o from public.orders where id = p_order_id for update;
  if not found then raise exception 'odeme: siparis bulunamadi'; end if;
  if o.status::text = 'paid' then
    raise exception 'odeme: bu hesap zaten kapatilmis';
  end if;
  if o.status::text = 'cancelled' then
    raise exception 'odeme: iptal edilmis hesap tahsil edilemez';
  end if;
  if v_staff.id is not null and not (o.origin_store_id = any(v_staff.store_ids)) then
    raise exception 'odeme: bu magaza icin yetkin yok';
  end if;
  -- Borcu olan kisi puan HARCAYAMAZ: borcunu odemeden puan yok (sahip
  -- karari 13.10.2026, 20261013_borc_puan.sql).
  if p_method <> 'debt' and coalesce(p_use_points, false) and exists (
       select 1 from public.customers c
        where c.id = coalesce(o.customer_id, p_customer_id)
          and coalesce(c.outstanding_balance, 0) > 0.005) then
    raise exception 'odeme: borcu olan kisi puan kullanamaz — once borcunu kapatsin';
  end if;

  -- HESABIN TOPLAMI KALEMLERDEN OKUNUR (20270102). orders.total'i ekran yazar;
  -- yazim kaybolursa ya da ikinci cihaz arada urun eklerse geride kalir. O eksik
  -- tutar tahsil ediliyor, hesap butun urunlerle "odendi" kapaniyordu. Kalemler
  -- de kilitlenir: olcumden sonra adet artarsa parasi alinmadan odenmis sayilirdi.
  perform 1 from public.order_items oi where oi.order_id = p_order_id order by oi.id for update;
  select greatest(0, coalesce(sum(coalesce(oi.final_price, 0) * coalesce(oi.quantity, 0)), 0)
                     - coalesce(o.discount_amount, 0))
    into v_kalem_top
    from public.order_items oi where oi.order_id = p_order_id;
  -- ISTISNA: alinacak para yok, kalan da yok (nip_ikram_kapat). Onceden parcasi
  -- odenmis kalem sonradan ikram edildiyse fiyati 0'dir ama alinan para gercektir;
  -- toplami nip_ikram_kapat odeme defterinden yazdi, burada sifirlanmaz.
  if abs(v_kalem_top - coalesce(o.total, 0)) > 0.005
     and not (coalesce(p_amount, 0) = 0 and public.nip_kalan_tutar(p_order_id) <= 0.005) then
    o.total    := v_kalem_top;
    o.subtotal := v_kalem_top + coalesce(o.discount_amount, 0);
    v_duzeldi  := true;
  end if;

  v_subtotal := o.subtotal;
  v_total    := o.total;
  v_indirim  := o.discount_amount;
  v_neden    := nullif(btrim(coalesce(p_fark_nedeni, '')), '');

  select coalesce(sum(pm.amount), 0) into v_odenen_once
    from public.payments pm where pm.order_id = p_order_id;

  -- KALAN, kalemler ISARETLENMEDEN once olculur. (Ilk yazisimda once
  -- isaretleyip sonra olcuyordum; o halde her odeme "kalan sifir" goruyor,
  -- hesap daima kapaniyordu — yani ozellik hic calismiyordu.)
  v_kalan_once := public.nip_kalan_tutar(p_order_id);

  -- ---- SECILEN KALEMLERI ISARETLE -------------------------------------
  if p_kalemler is not null then
    for sec in
      select (e->>'id')::uuid as id, greatest(1, coalesce((e->>'adet')::int, 1)) as adet
        from jsonb_array_elements(p_kalemler) e
    loop
      -- Kalemi de KILITLE: siparis kilidi order_items'i kapsamaz.
      select oi.* into v_it from public.order_items oi
       where oi.id = sec.id and oi.order_id = p_order_id for update;
      if not found then
        raise exception 'odeme: kalem bu hesaba ait degil (%)', sec.id;
      end if;
      if sec.adet > (v_it.quantity - v_it.odenen_adet) then
        raise exception 'odeme: "%" icin % adet secildi ama % adet odenmemis kaldi',
          v_it.product_name, sec.adet, (v_it.quantity - v_it.odenen_adet);
      end if;
      v_secilen := v_secilen + v_it.final_price * sec.adet;
      update public.order_items
         set odenen_adet = odenen_adet + sec.adet
       where id = v_it.id;
    end loop;
  else
    -- Kalem secilmedi: kalan ne ise hepsi odeniyor.
    v_secilen := v_kalan_once;
    update public.order_items
       set odenen_adet = quantity
     where order_id = p_order_id and quantity > odenen_adet;
  end if;

  v_kalan   := public.nip_kalan_tutar(p_order_id);
  v_kapanir := v_kalan <= 0.005;
  v_kismi   := not v_kapanir;

  -- ---- BEKLENEN TUTAR --------------------------------------------------
  -- Temiz hesapta kalem secilmediyse beklenen yine orders.total (bugunku yol).
  -- Kalem secildiyse secilenlerin toplami; hesap zaten bolunmusse kalan.
  v_beklenen := case
                  when p_kalemler is not null then v_secilen
                  when v_odenen_once > 0      then v_kalan_once
                  else coalesce(o.total, 0)
                end;

  if v_kismi then
    -- Kismi tahsilatta eksik odeme yasak: kalani baskasi odeyecek.
    if coalesce(p_amount,0) < v_beklenen - 0.005 then
      raise exception 'odeme: kismi tahsilatta girilen tutar secilen kalemlerin altinda olamaz (secilen TL %, girilen TL %)',
        round(v_beklenen), round(coalesce(p_amount,0));
    end if;
    if coalesce(p_use_points, false) then
      raise exception 'odeme: puan yalniz hesabin tamami kapatilirken kullanilabilir';
    end if;
  end if;

  -- Sifir tutar fark sayilmiyordu: odenmemis hesap para alinmadan kapanabilirdi.
  -- Ekran zaten gondermez; puanla ve ikramla kapatma etkilenmez.
  if coalesce(p_amount, 0) <= 0 and not coalesce(p_use_points, false) and v_beklenen > 0.005 then
    raise exception 'odeme: tutar girilmedi (beklenen TL %)', round(v_beklenen);
  end if;

  -- TUTAR KILIDI: beklenenden farkli tutar ancak gerekceyle gecer.
  v_fark_var := coalesce(p_amount, 0) > 0
                and not coalesce(p_use_points, false)
                and abs(coalesce(p_amount,0) - v_beklenen) > 0.005;

  -- Kasiyer eski toplama bakiyordu: indirim / bahsis / puan o toplama gore
  -- hesaplandi. Sessizce yeni toplama uygulanmaz, tutar yeniden sorulur.
  if v_duzeldi and (v_fark_var or coalesce(p_use_points, false)) then
    raise exception 'odeme: hesap değişti, güncel toplam TL % — tutarı kontrol edip tekrar dene', round(o.total);
  end if;

  if v_fark_var and (v_neden is null or length(v_neden) < 2) then
    raise exception 'odeme: tutar beklenenden farkli (beklenen TL %, girilen TL %) — fark nedenini yaz',
      round(v_beklenen), round(coalesce(p_amount,0));
  end if;

  if v_fark_var then
    v_tur := coalesce(p_fark_turu,
                      case when p_amount < v_beklenen then 'indirim' else 'bahsis' end);

    -- Bahsis hesabin USTUNE eklenir. Altindaki tutar bahsis degil eksik
    -- tahsilattir: ekran eskiyse aradaki urunun parasi alinmadan kapanirdi.
    -- 'diger' de ekranda yalniz fazla tutarda sunulur ('eksik' ayridir).
    if v_tur in ('bahsis', 'diger') and p_amount < v_beklenen then
      raise exception 'odeme: hesap değişti, güncel tutar TL % — girilen tutar hesabın altında, tutarı kontrol et', round(v_beklenen);
    end if;

    -- Bolunmus hesapta indirim YOK: dagitim tabani tum kalemler oldugu icin
    -- once tam fiyattan odeyenin kalemi de geriye donuk ucuzlar, tahsilat
    -- toplami ile ciro ayrisirdi.
    if v_tur = 'indirim' and (v_kismi or v_odenen_once > 0 or p_kalemler is not null) then
      raise exception 'odeme: bolunmus hesapta indirim yazilamaz — indirimi kalem kalem "İndirim" dugmesiyle uygula';
    end if;

    if v_tur = 'indirim' then
      if p_amount >= v_beklenen then
        raise exception 'odeme: indirim icin girilen tutar beklenenden kucuk olmali (beklenen TL %, girilen TL %) — fazlaysa "bahsis" sec',
          round(v_beklenen), round(p_amount);
      end if;

      select coalesce(sum(oi.final_price * oi.quantity), 0) into v_taban
        from public.order_items oi
       where oi.order_id = p_order_id
         and not coalesce(oi.is_treat, false)
         and oi.final_price > 0 and coalesce(oi.quantity, 0) > 0;
      if v_taban <= 0 then
        raise exception 'odeme: indirim dagitilacak kalem yok (hepsi ikram ya da 0 TL) — hesabi ikram olarak kapat';
      end if;
      if p_amount >= v_taban then
        raise exception 'odeme: indirim icin girilen tutar kalem toplamindan kucuk olmali (kalemler TL %, girilen TL %)',
          round(v_taban), round(p_amount);
      end if;
      v_fark := v_taban - p_amount;

      select oi.id into v_son_id
        from public.order_items oi
       where oi.order_id = p_order_id
         and not coalesce(oi.is_treat, false)
         and oi.final_price > 0 and coalesce(oi.quantity, 0) > 0
       order by oi.created_at desc, oi.id desc
       limit 1;

      for k in
        select oi.id, oi.final_price, oi.quantity, oi.manual_discount
          from public.order_items oi
         where oi.order_id = p_order_id
           and not coalesce(oi.is_treat, false)
           and oi.final_price > 0 and coalesce(oi.quantity, 0) > 0
         order by oi.created_at, oi.id
      loop
        if k.id = v_son_id then
          v_pay := v_fark - v_dagitilan;
        else
          v_pay := round(v_fark * (k.final_price * k.quantity) / v_taban, 2);
        end if;
        v_birim := least(round(v_pay / k.quantity, 2), k.final_price);
        v_dagitilan := v_dagitilan + v_birim * k.quantity;

        update public.order_items
           set manual_discount = coalesce(manual_discount, 0) + v_birim,
               final_price     = greatest(0, final_price - v_birim),
               discount_note   = coalesce(v_neden, discount_note)
         where id = k.id;
      end loop;

      v_subtotal := p_amount;
      v_total    := p_amount;
      v_indirim  := coalesce(o.discount_amount, 0) + v_fark;
      v_not      := 'indirim: ' || v_neden;
    else
      v_not := case v_tur when 'eksik' then 'eksik: ' when 'bahsis' then 'bahşiş: ' else 'diğer: ' end
               || v_neden;
    end if;
  else
    v_not := v_neden;
  end if;

  v_uye := coalesce(o.customer_id, p_customer_id);

  if p_method = 'debt' then
    if v_uye is null then raise exception 'odeme: borc icin kisi secilmeli'; end if;
    -- Borc kilidi: personel borcu yalniz RPC icinden degistirebilir
    -- (20261013_borc_tahsilat_kilit.sql).
    perform set_config('nip.borc_rpc', '1', true);
    update public.customers
       set outstanding_balance = coalesce(outstanding_balance, 0) + p_amount
     where id = v_uye
     returning outstanding_balance into v_borc;
    if not found then raise exception 'odeme: kisi bulunamadi ya da yetki yok'; end if;
    perform set_config('nip.borc_rpc', '', true);
  end if;

  if coalesce(p_amount, 0) > 0 then
    -- Borc satiri kisiye baglanir: ekstre ve borc yasi buradan okunur.
    -- payments_guard_rpc kisili satiri yalniz bu bayrakla kabul eder.
    perform set_config('nip.odeme_rpc', '1', true);
    insert into public.payments(order_id, customer_id, amount, method, store_id, staff_id, note)
    values (p_order_id, case when p_method = 'debt' then v_uye end,
            p_amount, p_method::payment_method, o.origin_store_id, v_staff.id,
            case when v_kismi then btrim(coalesce(v_not, '') || ' [kismi]') else v_not end)
    returning id into v_payment_id;
    perform set_config('nip.odeme_rpc', '', true);

    -- Hangi odeme neyi kapatti (bolunmus hesapta "ben bunu odemistim" defteri)
    if p_kalemler is not null and v_payment_id is not null then
      insert into public.payment_items(payment_id, order_item_id, adet, tutar)
      select v_payment_id, oi.id, x.adet, oi.final_price * x.adet
        from (select (e->>'id')::uuid as id,
                     greatest(1, coalesce((e->>'adet')::int, 1)) as adet
                from jsonb_array_elements(p_kalemler) e) x
        join public.order_items oi on oi.id = x.id;
    end if;
  end if;

  -- ---- HESAP KAPANIYOR MU ----------------------------------------------
  if v_kapanir then
    -- CIRO = SATILAN MAL, tahsilat toplami DEGIL. Ilk yazisimda bolunmus
    -- hesabin toplamini odemelerin toplamina esitliyordum; yerel Postgres'te
    -- kosturunca 150 TL'lik biraya 200 veren musterinin 50 TL bahsisi
    -- CIROYA yazildi. Bugunku kod bahsiste total'a hic dokunmuyor, ayni
    -- kurali koruyoruz: subtotal/total kalem toplamidir (o.total), yalniz
    -- indirim dalinda degisir.
    update public.orders set
      status          = 'paid',
      paid_at         = now(),
      use_points      = (p_method <> 'debt' and coalesce(p_use_points, false) and v_uye is not null),
      customer_id     = v_uye,
      staff_id        = coalesce(o.staff_id, v_staff.id),
      subtotal        = v_subtotal,
      total           = v_total,
      discount_amount = v_indirim
    where id = p_order_id;

    -- PUAN KILIDI. Puani yukaridaki guncellemenin tetikleyicisi duser. Ekrandaki
    -- bakiye eskiyse (puan baska hesapta harcandi) hesap eksik parayla
    -- kapaniyordu: alinan + GERCEKTEN dusulen puan beklenen tutari tutmali.
    if p_method <> 'debt' and coalesce(p_use_points, false)
       and abs(coalesce(p_amount, 0)
               + (select coalesce(x.points_used, 0) from public.orders x where x.id = p_order_id)
               - v_beklenen) > 0.005 then
      raise exception 'odeme: puan bakiyesi değişti, tutarı yeniden kontrol et';
    end if;
  else
    -- Hesap ACIK kaliyor. status'a DOKUNULMAZ — mutfak/masa akisi bozulmasin.
    -- Uye yalniz siparis uyesiz ve borc yazildiysa baglanir; kismi odemede
    -- kasiyerin sectigi uye hesabin tamamini sahiplenmemeli.
    update public.orders set
      customer_id = case when p_method = 'debt' then coalesce(o.customer_id, v_uye) else o.customer_id end,
      staff_id    = coalesce(o.staff_id, v_staff.id)
    where id = p_order_id;
  end if;

  return query
    select coalesce(p_amount, 0),
           (select coalesce(x.points_used, 0) from public.orders x where x.id = p_order_id),
           v_borc,
           v_kalan,
           v_kapanir;
end $fn$;
