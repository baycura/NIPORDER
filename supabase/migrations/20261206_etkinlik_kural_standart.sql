-- ============================================================================
-- ETKINLIK KURALLARI: TEK STANDART METIN        20261206_etkinlik_kural_standart
-- ============================================================================
-- Sahip (06.12.2026): "Hep bi sekilde olsun kurallar."
--
-- Durum: yaklasan gecelerin kural metninde bir cumle degistirildi. Paneldeki
-- yeni gece formu kural kutusunu BOS acar; metin her gecede yeniden yazilir ya
-- da eski bir geceden kopyalanir. Elle tasinan metin eski cumleyi geri getirir.
--
-- Bu dosya kural metnini TEK yerde tutar ve kurali bos kaydedilen geceye onu
-- yazar:
--
--   1) AYAR: nip_rez_ayar.kurallar / kurallar_en / kurallar_ru (tek satir).
--      Turkce metin, yaklasan gecelerin bugun tasidigi 7 paragraftir
--      ("esnasinda"dan sonraki cift bosluk duzeltildi). Ingilizce ve Rusca
--      BOS kalir (ceviri henuz yok). kurallar_onceki: daha once standart olmus
--      metinler (eski cumle geri gelmesin diye hatirlanir).
--   2) TETIKLEYICI: trg_events_kural_standart (events; kayittan once). Anahtar
--      (nip_rez_ayar.yerel) ACIK ve standart doluyken kurali BOS kaydedilen
--      geceye standart metin yazilir. Yaklasan gece ONCEKI bir standartla
--      kaydedilirse (acik kalmis form, eski geceden kopya) yine gecerli metin
--      yazilir. Kendi metni olan gece oldugu gibi kalir (bilerek yapilan
--      istisna).
--   3) ESITLEME: bugun (Istanbul) ve sonrasindaki geceler. Metni standartla
--      ya da onceki bir standartla ayni olan (bosluk farki sayilmaz) ya da bos
--      olan gece standart metne cekilir. Gecmis gecelere ve kendi metni olan
--      gecelere DOKUNULMAZ.
--   4) DEGISTIRME: nip_rez_kurallar_yaz(tr, en, ru). Cumle TEK yerden degisir;
--      standardi tasiyan yaklasan geceler ayni cagrida yeni metne gecer.
--
-- PANEL: yeni gece formunda KURALLAR kutusu BOS birakilabilir; standart metin
-- kayitta kendiliginden yazilir. Geceye OZEL ek (yalniz o gece gecerli bir
-- cumle) kural kutusuna degil "note" alanina (panelde MUSTERIYE NOT) yazilir:
-- site formu notu kurallarin altinda listeler. Kural kutusuna yazilan metin o
-- geceyi standarttan cikarir; cumle sonradan degisse de o gece kendi metninde
-- kalir.
--
-- ANAHTAR KAPALIYKEN (eski rezervasyon veritabani ana kaynak) tetikleyici ve
-- esitleme HICBIR SEY yapmaz: kopru etkinlikleri oradan oldugu gibi kopyalar.
--
-- WEB SITESI: degisen geceleri 5 dakikalik kopru turu yollar (nip-rez-site-
-- esitle). nip_rez_kurallar_yaz siteyi KENDISI cagirmaz: ag cagrisi, yeniden
-- yazilan gecelerin satir kilitleri tutulurken yapilirdi; musteri talebi,
-- onay ve red ayni satirlari kilitler (kopru turu da bu yuzden once yollar,
-- sonra kilit alir; 20261119 bolum 5). Hemen gitsin istenirse cagridan SONRA,
-- ayri bir sorguyla: yonetici oturumunda nip_rez_site_simdi(), SQL oturumunda
-- nip_rez_site_etkinlik_gonder().
--
-- BASKA ISLETME (ayni sema, ayri veritabani; supabase/kurulum): bu dosya orada
-- da calistirilir ama NIP'in metnini YAZMAZ. Tohum yalniz en guncel geceler
-- bu metni tasiyorsa atilir (bolum B). Standart bos kaldikca tetikleyici bir
-- sey yapmaz; o isletme kendi metnini nip_rez_kurallar_yaz ile girer.
--
-- DOSYA SIRASI VE KILIT: once fonksiyonlar (tablo kilidi almazlar), EN SONDA
-- tek ifade (bolum B): sutunlar, tohum, tetikleyici, esitleme. nip_rez_ayar'i
-- menu ve panel her acilista okur; sutun eklemek tabloyu kisa sure tumuyle
-- kilitler. Kilitler tek ifadede alindigi icin dosya ifade ifade yollansa da
-- (supabase/gocus/uygula.sh) kilit bir ifade boyu tutulur. Dosya yeniden
-- calisirken sutunlar ve tetikleyici yerindedir: tablo kilidi hic alinmaz.
-- Ilk calistirmada o an suren onay / red / gece kaydi beklenir, yenileri bu
-- ifadenin bitmesini bekler (kilitlenme olmaz). Kilit 3 saniyede alinamazsa
-- (kopru turu anahtar satirini tur boyunca kilitli tutar) dosya hicbir sey
-- degistirmeden durur; "lock timeout" hatasinda yeniden calistirilir. Sakin
-- bir saatte uygulanir (parti saatinde degil). Dosya TEK islemde
-- calistirilir; islem disinda calistirilip B hata verirse A'daki fonksiyonlar
-- kalir (tetikleyici yoktur, zararsizdir) ve dosya yeniden calistirilir.
--
-- KVKK: yeni veri ya da amac yok; metnin kendisi degismedi (yalniz bir bosluk).
-- Yalniz EKLEME; tekrar calistirilabilir. Hicbir nesne ya da satir kaldirilmaz.
-- Geri donus: update public.nip_rez_ayar set kurallar = '' where tek;
--   Bos metin = standart yok, tetikleyici durur; gecelerdeki metin yerinde
--   kalir. NULL yazilmaz: dosya yeniden calisirsa NULL'u yeniden tohumlar.
--   Yeniden acmak: nip_rez_kurallar_yaz once gecelerin tasidigi (kapatmadan
--   onceki) metinle cagrilir; cumle degisecekse ARDINDAN yeni metinle. Tek
--   cagrida yeni metin verilirse eski metni tasiyan geceler "ozel" kalir.
-- ============================================================================

-- ============================================================================
-- A) FONKSIYONLAR (tablo kilidi almazlar)
-- ============================================================================

-- Karsilastirma anahtari: bosluk, sekme ve satir sonu dizileri TEK bosluga
-- iner, bas ve son kirpilir. Ayni sozcukler ayni sirada = ayni metin (cift
-- bosluk, Windows satir sonu, fazladan bos satir fark sayilmaz). Sonuc '' ise
-- metin BOS sayilir (null, '', yalniz bosluk). Yalniz karsilastirma icindir;
-- saklanan metin degismez.
create or replace function public.nip_rez_kural_duz(p text)
returns text
language sql
immutable
set search_path to 'public'
as $$
  select btrim(regexp_replace(
           translate(coalesce(p, ''), chr(160) || chr(9) || chr(10) || chr(11) || chr(12) || chr(13), '      '),
           ' +', ' ', 'g'));
$$;
revoke all on function public.nip_rez_kural_duz(text) from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- TETIKLEYICI FONKSIYONU: kurali bos kaydedilen geceye standart metin
--    * Yalniz anahtar ACIKKEN ve Turkce standart doluyken calisir.
--    * Turkce kural bos (null, '', yalniz bosluk) -> standart metin.
--    * Ingilizce / Rusca: kendi standardi doluysa VE gecenin Turkcesi standart
--      ise bos ceviriye standart ceviri yazilir. Kendi Turkce metni olan
--      gecede ceviri bos kalir: menu ve e-posta o gecenin Turkcesini gosterir;
--      standart ceviri o gecenin kurallarini YANLIS anlatirdi.
--    * ONCEKI standart (nip_rez_ayar.kurallar_onceki), yaklasan gecede (bugun,
--      Istanbul, ve sonrasi): metin gecerli standarda cekilir; o dilde
--      standart yoksa bosalir. Panel her kayitta kural kutusunu yeniden
--      yollar: cumle degistikten sonra acik kalmis bir form ya da eski bir
--      geceden kopyalanan metin eski cumleyi geri getirirdi. Gecmis gecede
--      eski metin kalir (o gece o metinle yapildi).
--    * Baska her dolu metin gecenin KENDI metnidir: degistirilmez. Bos kurala
--      tarih sarti yoktur.
--    * SECURITY DEFINER: paneldeki yoneticinin oturumu nip_rez_ayar'i okuyamaz
--      (RLS acik, politika ve yetki yok).
--    * Hata VERMEZ: ayar okunamazsa gece yazildigi gibi kaydedilir (uyari
--      veritabani kaydina dusur).
--    * trg_events_rez_kopya (20261118) ayri calisir; ona dokunulmaz.
-- ----------------------------------------------------------------------------
create or replace function public.events_kural_standart()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_dil constant text[] := array['tr', 'en', 'ru'];
  v_std text[];                                  -- gecerli standart: tr, en, ru
  v_onceki text[];                               -- onceki standartlar ('tr:' || anahtar)
  v_yeni text[];
  v_yaklasan boolean;
  d_var text; d_std text;
begin
  begin
    if not public.nip_rez_yerel_mi() then return new; end if;
    select array[a.kurallar, a.kurallar_en, a.kurallar_ru], coalesce(a.kurallar_onceki, '{}'::text[])
      into v_std, v_onceki
      from public.nip_rez_ayar a where a.tek;
    if public.nip_rez_kural_duz(v_std[1]) = '' then return new; end if;

    v_yaklasan := new.date >= (now() at time zone 'Europe/Istanbul')::date;
    v_yeni := array[new.rules, new.rules_en, new.rules_ru];
    for i in 1..3 loop
      d_var := public.nip_rez_kural_duz(v_yeni[i]);
      d_std := public.nip_rez_kural_duz(v_std[i]);
      if d_var = '' then
        if d_std <> '' and (i = 1 or public.nip_rez_kural_duz(v_yeni[1]) = public.nip_rez_kural_duz(v_std[1])) then
          v_yeni[i] := v_std[i];
        end if;
      elsif v_yaklasan and (v_dil[i] || ':' || d_var) = any(v_onceki) then
        v_yeni[i] := case when d_std <> '' then v_std[i] end;
      end if;
    end loop;
  exception when others then
    raise warning 'events_kural_standart: standart kural yazilamadi (%); etkinlik yazildigi gibi kaydedildi', sqlerrm;
    return new;
  end;
  new.rules := v_yeni[1]; new.rules_en := v_yeni[2]; new.rules_ru := v_yeni[3];
  return new;
end $$;
revoke all on function public.events_kural_standart() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- ESITLEME FONKSIYONU: yaklasan geceler standart metne
--    Bugun (Istanbul) ve sonrasi. Her dil icin ayni kural:
--      * metin standartla ya da ONCEKI bir standartla ayni (bosluk farki
--        sayilmaz) -> standart metnin kendisi
--      * metin bos -> standart (ceviride yalniz Turkcesi standart olan gecede)
--      * o dilde standart yok: onceki standardi tasiyan gece bosalir
--      * baska her metin gecenin KENDI metnidir: dokunulmaz, "ozel" sayilir
--    Anahtar kapaliyken ya da Turkce standart bosken hicbir sey yapmaz.
--    Anahtar satiri kilitlenir: kopru turu ve gecis ile yarismaz (kilit sirasi
--    onlarla ayni: once anahtar, sonra etkinlik). Gece satirlari okunurken
--    kilitlenir: o sirada kaydedilen gece (panel) beklenir ve SON hali
--    degerlendirilir; kendi metni yazilmis gece ezilmez. Dogrudan cagrilmaz.
-- ----------------------------------------------------------------------------
create or replace function public.nip_rez_kural_uygula()
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_bugun date := (now() at time zone 'Europe/Istanbul')::date;
  v_dil constant text[] := array['tr', 'en', 'ru'];
  v_yerel boolean;
  v_std text[];                                  -- gecerli standart: tr, en, ru
  v_onceki text[];                               -- onceki standartlar ('tr:' || anahtar)
  v_yeni text[];
  d_var text; d_std text;
  v_eskimis boolean;
  v_kendi boolean;
  n_degisen int := 0; n_ozel int := 0;
  v_ozel text[] := '{}'::text[];
  r record;
begin
  select a.yerel, array[a.kurallar, a.kurallar_en, a.kurallar_ru], coalesce(a.kurallar_onceki, '{}'::text[])
    into v_yerel, v_std, v_onceki
    from public.nip_rez_ayar a where a.tek for update;
  if not found or public.nip_rez_kural_duz(v_std[1]) = '' then
    return json_build_object('degisen', 0, 'ozel', 0, 'atlandi', 'standart-bos');
  end if;
  if not coalesce(v_yerel, false) then
    return json_build_object('degisen', 0, 'ozel', 0, 'atlandi', 'anahtar-kapali');
  end if;

  for r in
    select e.id, e.name, e.date, e.rules, e.rules_en, e.rules_ru
      from public.events e
     where e.date >= v_bugun
     order by e.date, e.id
       for update
  loop
    v_yeni := array[r.rules, r.rules_en, r.rules_ru];
    v_kendi := false;
    for i in 1..3 loop
      d_var := public.nip_rez_kural_duz(v_yeni[i]);
      d_std := public.nip_rez_kural_duz(v_std[i]);
      v_eskimis := d_var <> '' and (v_dil[i] || ':' || d_var) = any(v_onceki);
      if d_std = '' then
        if v_eskimis then v_yeni[i] := null; end if;
      elsif d_var = '' then
        if i = 1 or public.nip_rez_kural_duz(v_yeni[1]) = public.nip_rez_kural_duz(v_std[1]) then
          v_yeni[i] := v_std[i];
        end if;
      elsif d_var = d_std or v_eskimis then
        v_yeni[i] := v_std[i];
      else
        v_kendi := true;
      end if;
    end loop;

    if (r.rules, r.rules_en, r.rules_ru) is distinct from (v_yeni[1], v_yeni[2], v_yeni[3]) then
      update public.events
         set rules = v_yeni[1], rules_en = v_yeni[2], rules_ru = v_yeni[3]
       where id = r.id;
      n_degisen := n_degisen + 1;
    end if;
    if v_kendi then
      n_ozel := n_ozel + 1;
      if n_ozel <= 20 then
        v_ozel := v_ozel || (to_char(r.date, 'YYYY-MM-DD') || ' ' || coalesce(r.name, ''));
      end if;
    end if;
  end loop;

  return json_build_object('degisen', n_degisen, 'ozel', n_ozel, 'ozel_geceler', to_json(v_ozel));
end $$;
revoke all on function public.nip_rez_kural_uygula() from public, anon, authenticated;

-- ----------------------------------------------------------------------------
-- DEGISTIRME: standart metin TEK yerden
--      select public.nip_rez_kurallar_yaz($k$ ...Turkce metin... $k$);
--      select public.nip_rez_kurallar_yaz($k$ ...tr... $k$, $k$ ...en... $k$, $k$ ...ru... $k$);
--    * Kim: yonetici (nip_yonetici_mi) ya da dogrudan veritabani oturumu
--      (SQL duzenleyici; istek rolu yok). Panelde ekrani henuz yok.
--    * Metin temizlenir: satir sonlari tek bicime gelir, satir basi / sonu
--      bosluklari ve bosluk dizileri gider, paragraf arasi en cok bir bos
--      satir kalir. Turkce metin bos olamaz ('bos').
--    * p_en / p_ru NULL: o dilin standardina dokunulmaz. '' : o dilin
--      standardi kalkar (onu tasiyan yaklasan gecelerde ceviri bosalir).
--    * Degisen her dilin eski metni ONCEKI standartlara eklenir
--      (kurallar_onceki); yeniden standart olan metin listeden cikar.
--    * Yaklasan geceler (bugun, Istanbul, ve sonrasi): kurali bos olan ya da
--      ONCEKI bir standardi tasiyan gece yeni metne gecer (esitleme kurali).
--      Kendi metni olan gece kalir; sayisi "ozel", tarihi ve adi
--      "ozel_geceler" (en cok 20) alaninda doner.
--    * Turkce degisip cevirisi verilmeyen dil "ceviri_eski" alaninda doner:
--      o dildeki standart hala ESKI Turkcenin cevirisidir.
--    * Anahtar kapaliyken standart yazilir, gecelere dokunulmaz ('atlandi').
--      Anahtar acilinca AYNI metinle bir kez daha cagrilir: onceki standardi
--      tasiyan geceler o cagrida yeni metne gecer.
--    * Ayni metinle yeniden cagrilabilir: yaklasan geceleri yeniden esitler.
--    * Web sitesi: baslikta (5 dakikalik tur; hemen icin ayri sorgu).
-- ----------------------------------------------------------------------------
create or replace function public.nip_rez_kurallar_yaz(p_tr text, p_en text default null, p_ru text default null)
returns json
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  -- Dogrudan veritabani oturumu: istek rolu yok. nip_rezervasyon_iste'nin
  -- 'deneme' denetimiyle ayni ifade (20261111, 20261113).
  v_dogrudan boolean := nullif(coalesce(auth.role(), ''), '') is null;
  v_dil constant text[] := array['tr', 'en', 'ru'];
  v_gelen text[] := array[p_tr, p_en, p_ru];
  v_once text[];
  v_yeni text[];
  v_onceki text[];
  d_once text; d_yeni text;
  v_eski text[] := '{}'::text[];
  v_s json;
begin
  if not (v_dogrudan or public.nip_yonetici_mi()) then
    raise exception 'etkinlik kurallari: yalniz yonetici' using errcode = '42501';
  end if;

  for i in 1..3 loop
    if v_gelen[i] is not null then
      v_gelen[i] := replace(replace(v_gelen[i], E'\r\n', E'\n'), E'\r', E'\n');
      v_gelen[i] := translate(v_gelen[i], chr(160) || chr(9) || chr(11) || chr(12), '    ');
      v_gelen[i] := regexp_replace(v_gelen[i], ' {2,}', ' ', 'g');
      v_gelen[i] := regexp_replace(v_gelen[i], ' ?\n ?', E'\n', 'g');
      v_gelen[i] := regexp_replace(v_gelen[i], '\n{3,}', E'\n\n', 'g');
      v_gelen[i] := btrim(v_gelen[i], E' \n');
    end if;
  end loop;
  if coalesce(v_gelen[1], '') = '' then
    return json_build_object('ok', false, 'hata', 'bos');
  end if;

  -- Satir kilitlenir: es zamanli iki cagri sirayla calisir; ikincisi
  -- birincinin yazdigi metni "onceki" olarak gorur.
  select array[a.kurallar, a.kurallar_en, a.kurallar_ru], coalesce(a.kurallar_onceki, '{}'::text[])
    into v_once, v_onceki
    from public.nip_rez_ayar a where a.tek for update;
  if not found then
    return json_build_object('ok', false, 'hata', 'ayar-yok');
  end if;

  v_yeni := array[v_gelen[1],
                  case when v_gelen[2] is null then v_once[2] else nullif(v_gelen[2], '') end,
                  case when v_gelen[3] is null then v_once[3] else nullif(v_gelen[3], '') end];
  for i in 1..3 loop
    d_once := public.nip_rez_kural_duz(v_once[i]);
    d_yeni := public.nip_rez_kural_duz(v_yeni[i]);
    if d_yeni <> '' then
      v_onceki := array_remove(v_onceki, v_dil[i] || ':' || d_yeni);
    end if;
    if d_once <> '' and d_once <> d_yeni and not ((v_dil[i] || ':' || d_once) = any(v_onceki)) then
      v_onceki := array_append(v_onceki, v_dil[i] || ':' || d_once);
    end if;
  end loop;

  update public.nip_rez_ayar a
     set kurallar = v_yeni[1], kurallar_en = v_yeni[2], kurallar_ru = v_yeni[3],
         kurallar_onceki = v_onceki
   where a.tek;

  if public.nip_rez_kural_duz(v_once[1]) <> public.nip_rez_kural_duz(v_yeni[1]) then
    if v_gelen[2] is null and public.nip_rez_kural_duz(v_once[2]) <> '' then v_eski := v_eski || 'en'::text; end if;
    if v_gelen[3] is null and public.nip_rez_kural_duz(v_once[3]) <> '' then v_eski := v_eski || 'ru'::text; end if;
  end if;

  v_s := public.nip_rez_kural_uygula();

  return json_strip_nulls(json_build_object(
    'ok', true,
    'degisen', coalesce((v_s->>'degisen')::int, 0),
    'ozel', coalesce((v_s->>'ozel')::int, 0),
    'ozel_geceler', coalesce(v_s->'ozel_geceler', '[]'::json),
    'atlandi', v_s->>'atlandi',
    'ceviri_eski', case when cardinality(v_eski) > 0 then to_json(v_eski) end));
end $$;
comment on function public.nip_rez_kurallar_yaz(text, text, text) is
  'Etkinlik kurallarinin standart metnini degistirir (tr; en / ru istege bagli) ve onceki bir standardi tasiyan ya da kurali bos olan yaklasan geceleri yeni metne gecirir. Yonetici ya da dogrudan veritabani oturumu (20261206).';
revoke all on function public.nip_rez_kurallar_yaz(text, text, text) from public, anon;
grant execute on function public.nip_rez_kurallar_yaz(text, text, text) to authenticated;

-- ============================================================================
-- B) KURULUM: TEK IFADE (dosyanin SON ifadesi; butun tablo ve satir kilitleri
--    burada alinir, baslikta "DOSYA SIRASI VE KILIT")
--      1) sutunlar (yalniz eksikse; varsa tablo kilidi alinmaz)
--      2) tohum: yalniz standart hic yazilmamissa (NULL) ve en guncel geceler
--         bu metni tasiyorsa. En guncel = yaklasan geceler (bugun, Istanbul,
--         ve sonrasi); kurali dolu yaklasan gece hic yoksa en son tarihli
--         kurali dolu gece. Yalniz GECMIS gecelerin tasidigi metin tohum
--         olmaz: yaklasan gecelerde cumle bu dosyadan once elle degistiyse
--         eski cumle standart yapilmaz. Baska isletmenin veritabanini da bu
--         sart korur (baslik). Paragraflar bir bos satirla ayrilir.
--         06.12.2026'dan onceki cumle ("Giris dengesi gozetilir."; gecmis
--         gecelerin metni) ONCEKI standart olarak hatirlanir: eski bir geceden
--         kopyalanirsa geri gelmez. Gecmis gecelere dokunulmaz.
--      3) tetikleyici (yalniz yoksa; o an suren onay / red / gece kaydi
--         beklenir)
--      4) esitleme: yaklasan geceler standart metne
-- ============================================================================
do $kur$
declare
  v_metin constant text := $kural$Etkinlik esnasında görüntü ve video kaydı yapılır. İçeri girerek bu kayıtların YouTube dahil dijital platformlarda yayınlanabileceğini ve KVKK kapsamında işlenebileceğini kabul etmiş olursunuz.

Öncelik üyelerindir. Yoğun günlerde giriş hakkı topluluk üyelerine tanınır.

Rezervasyon ekibi uygun görmemesi durumunda rezervasyonunuzu geçersiz sayabilir.

Kapasite 40 kişiyle sınırlıdır. Girişte kadın erkek dengesi gözetilir.

Rezervasyon masa için değil, giriş içindir.

İçeri girişler 20 yaş ve üzeri içindir.

Kapıda kimlik ibraz etmeniz istenebilir.$kural$;
  v_eski_cumle constant text := replace(v_metin, 'Girişte kadın erkek dengesi gözetilir.', 'Giriş dengesi gözetilir.');
  v_bugun date := (now() at time zone 'Europe/Istanbul')::date;
  v_tohumsuz boolean;
  v_tasiyan boolean;
  v_eski_anahtar text;
  v_n int;
  v json;
begin
  -- Kilit beklerse hemen vazgec (baslik). Islem bitince eski degerine doner.
  set local lock_timeout = '3s';

  -- 1) sutunlar
  if (select count(*) from pg_attribute t
       where t.attrelid = 'public.nip_rez_ayar'::regclass and not t.attisdropped
         and t.attname in ('kurallar', 'kurallar_en', 'kurallar_ru', 'kurallar_onceki')) < 4 then
    alter table public.nip_rez_ayar
      add column if not exists kurallar        text,
      add column if not exists kurallar_en     text,
      add column if not exists kurallar_ru     text,
      add column if not exists kurallar_onceki text[];
    comment on column public.nip_rez_ayar.kurallar is
      'Etkinlik kurallarinin STANDART metni (Turkce). Kurali bos kaydedilen geceye bu yazilir (trg_events_kural_standart). Bos = standart yok. Elle degistirilmez: nip_rez_kurallar_yaz (20261206).';
    comment on column public.nip_rez_ayar.kurallar_en is
      'Standart kural metninin Ingilizcesi. Bos = ceviri yok (menu ve e-posta Turkce metni gosterir). nip_rez_kurallar_yaz (20261206).';
    comment on column public.nip_rez_ayar.kurallar_ru is
      'Standart kural metninin Ruscasi. Bos = ceviri yok (menu ve e-posta Turkce metni gosterir). nip_rez_kurallar_yaz (20261206).';
    comment on column public.nip_rez_ayar.kurallar_onceki is
      'Daha once standart olmus kural metinleri: dil + '':'' + nip_rez_kural_duz(metin). Yaklasan gecede bu metinlerden biri kaydedilirse gecerli standart yazilir (eski cumle geri gelmez). nip_rez_kurallar_yaz ekler (20261206).';
  end if;

  -- 2) tohum
  select a.kurallar is null into v_tohumsuz from public.nip_rez_ayar a where a.tek;
  if v_tohumsuz is not true then
    raise notice 'etkinlik kurallari: standart metin zaten yazili (ya da ayar satiri yok); tohum atilmadi';
  else
    if exists (select 1 from public.events e
                where e.date >= v_bugun and public.nip_rez_kural_duz(e.rules) <> '') then
      v_tasiyan := exists (select 1 from public.events e
                            where e.date >= v_bugun
                              and public.nip_rez_kural_duz(e.rules) = public.nip_rez_kural_duz(v_metin));
    else
      v_tasiyan := coalesce((select public.nip_rez_kural_duz(e.rules) = public.nip_rez_kural_duz(v_metin)
                               from public.events e
                              where public.nip_rez_kural_duz(e.rules) <> ''
                              order by e.date desc, e.created_at desc, e.id desc
                              limit 1), false);
    end if;
    if not v_tasiyan then
      raise notice 'etkinlik kurallari: en guncel geceler bu metni tasimiyor (baska isletme ya da cumle degismis); standart BOS birakildi, nip_rez_kurallar_yaz ile girilir';
    else
      v_eski_anahtar := 'tr:' || public.nip_rez_kural_duz(v_eski_cumle);
      update public.nip_rez_ayar a
         set kurallar = v_metin,
             kurallar_onceki = case when v_eski_anahtar = any(coalesce(a.kurallar_onceki, '{}'::text[])) then a.kurallar_onceki
                                    else array_append(coalesce(a.kurallar_onceki, '{}'::text[]), v_eski_anahtar) end
       where a.tek and a.kurallar is null;
      select count(*) into v_n from public.events e
       where e.date < v_bugun and ('tr:' || public.nip_rez_kural_duz(e.rules)) = v_eski_anahtar;
      raise notice 'etkinlik kurallari: standart metin yazildi (% karakter); onceki cumleyi tasiyan % gecmis gece var (dokunulmadi)',
        length(v_metin), v_n;
    end if;
  end if;

  -- 3) tetikleyici
  if not exists (select 1 from pg_trigger
                  where tgname = 'trg_events_kural_standart' and tgrelid = 'public.events'::regclass) then
    -- Tablo once yazmaya VE satir kilidine kapatilir (okumaya acik kalir).
    -- Onay / red once gece satirini kilitler, sonra sayaci yazar (20261113).
    -- Tetikleyicinin kendi kilidi yazmayi keser ama satir kilidini kesmez:
    -- arada kalan onay ile bu dosya birbirini beklerdi (deadlock; biri
    -- duserdi). Bu kilit suren islemlerin bitmesini bekler, yenileri bu
    -- ifadenin sonunu bekler. Sira: once anahtar tablosu, sonra etkinlik
    -- (talep, kopru ve gecis ile ayni).
    lock table public.events in exclusive mode;
    create trigger trg_events_kural_standart
      before insert or update on public.events
      for each row execute function public.events_kural_standart();
  end if;

  -- 4) esitleme
  v := public.nip_rez_kural_uygula();
  if v->>'atlandi' is not null then
    raise notice 'etkinlik kurallari: yaklasan geceler esitlenmedi (%)', v->>'atlandi';
  else
    raise notice 'etkinlik kurallari: % yaklasan gece standart metne cekildi; % gece kendi metnini tasiyor (dokunulmadi): %',
      v->>'degisen', v->>'ozel', v->>'ozel_geceler';
  end if;
end $kur$;
