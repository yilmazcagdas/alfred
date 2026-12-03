-- Alfred · Supabase şeması. İsteğe bağlı: ekip özellikleri (ortak "Yoksay" listeleri, kullanım sayımı, geri bildirim,
-- XoX sıralaması) bununla açılır. Supabase → SQL Editor'de bir kez çalıştırılır; tekrar çalıştırmak zararsızdır.
--
-- Güvenlik: plugin'e gömülen anahtar herkese açık "publishable" anahtardır. Aşağıdaki kurallar (RLS) o anahtarla
-- neye izin verildiğini belirler. Daha sıkı bir kurulum istersen kuralları daralt; `service_role` anahtarı asla
-- plugin'e ya da bu depoya yazılmaz.

-- ---------- obfedes · ekibin ortak "Yoksay" kelimeleri ----------
create table if not exists public.ignored_words (
  word        text primary key,
  added_by    text,
  added_by_id text,
  added_at    timestamptz not null default now()
);
alter table public.ignored_words enable row level security;
drop policy if exists "oku" on public.ignored_words;
drop policy if exists "ekle" on public.ignored_words;
drop policy if exists "geri al" on public.ignored_words;
create policy "oku"  on public.ignored_words for select to anon using (true);
create policy "ekle" on public.ignored_words for insert to anon with check (true);
-- Yalnızca son 24 saatte eklenen kelime geri alınabilir; eskisini Supabase panelinden silersin.
create policy "geri al" on public.ignored_words for delete to anon using (added_at > now() - interval '24 hours');

-- ---------- Sihirli Sayı Bulucu · yok sayılan değerler ----------
create table if not exists public.ignored_values (
  file_key    text not null,
  node_id     text not null,
  fields      text not null,
  value       text not null,
  added_by    text,
  added_by_id text,
  added_at    timestamptz not null default now(),
  primary key (file_key, node_id, fields)
);
alter table public.ignored_values enable row level security;
drop policy if exists "oku" on public.ignored_values;
drop policy if exists "ekle" on public.ignored_values;
drop policy if exists "guncelle" on public.ignored_values;
drop policy if exists "sil" on public.ignored_values;
create policy "oku"      on public.ignored_values for select to anon using (true);
create policy "ekle"     on public.ignored_values for insert to anon with check (true);
create policy "guncelle" on public.ignored_values for update to anon using (true) with check (true);
create policy "sil"      on public.ignored_values for delete to anon using (true);

-- ---------- Kullanım sayımı ----------
create table if not exists public.usage_events (
  id        bigint generated always as identity primary key,
  feature   text not null,
  user_id   text,
  user_name text,
  version   text,
  at        timestamptz not null default now()
);
alter table public.usage_events enable row level security;
drop policy if exists "oku" on public.usage_events;
drop policy if exists "ekle" on public.usage_events;
create policy "oku"  on public.usage_events for select to anon using (true);
create policy "ekle" on public.usage_events for insert to anon with check (true);

-- ---------- Geri bildirim ----------
create table if not exists public.feedback (
  id        bigint generated always as identity primary key,
  feature   text not null,
  kind      text not null check (kind in ('sorun', 'oneri')),
  message   text not null,
  images    text[] not null default '{}',
  user_id   text,
  user_name text,
  version   text,
  file_name text,
  file_key  text,
  node_ids  text[],
  status    text not null default 'acik' check (status in ('acik', 'cozuldu')),
  at        timestamptz not null default now()
);
alter table public.feedback enable row level security;
drop policy if exists "oku" on public.feedback;
drop policy if exists "ekle" on public.feedback;
drop policy if exists "durum" on public.feedback;
create policy "oku"   on public.feedback for select to anon using (true);
create policy "ekle"  on public.feedback for insert to anon with check (true);
create policy "durum" on public.feedback for update to anon using (true) with check (true);

create table if not exists public.feedback_replies (
  id          bigint generated always as identity primary key,
  feedback_id bigint not null references public.feedback(id) on delete cascade,
  message     text not null,
  by_id       text,
  by_name     text,
  at          timestamptz not null default now(),
  read_at     timestamptz
);
create index if not exists feedback_replies_feedback_id on public.feedback_replies (feedback_id);
alter table public.feedback_replies enable row level security;
drop policy if exists "oku" on public.feedback_replies;
drop policy if exists "ekle" on public.feedback_replies;
drop policy if exists "okundu" on public.feedback_replies;
create policy "oku"    on public.feedback_replies for select to anon using (true);
create policy "ekle"   on public.feedback_replies for insert to anon with check (true);
create policy "okundu" on public.feedback_replies for update to anon using (true) with check (true);

-- Geri bildirim ekran görüntüleri: herkese açık okuma, yalnızca ekleme.
insert into storage.buckets (id, name, public) values ('feedback', 'feedback', true) on conflict (id) do nothing;
drop policy if exists "geri bildirim görüntüsü ekle" on storage.objects;
create policy "geri bildirim görüntüsü ekle" on storage.objects for insert to anon with check (bucket_id = 'feedback');

-- ---------- XoX sonuçları ----------
create table if not exists public.game_results (
  id            bigint generated always as identity primary key,
  game          text not null default 'xox',
  user_id       text,
  user_name     text,
  opponent_id   text,
  opponent_name text,
  result        text not null check (result in ('win', 'draw', 'loss')),
  moves         int,
  version       text,
  at            timestamptz not null default now()
);
alter table public.game_results enable row level security;
drop policy if exists "oku" on public.game_results;
drop policy if exists "ekle" on public.game_results;
create policy "oku"  on public.game_results for select to anon using (true);
create policy "ekle" on public.game_results for insert to anon with check (true);

-- ---------- İsteğe bağlı: yeni geri bildirimi Slack'e haber ver ----------
-- Önce `slack-feedback` Edge Function'ı yayınla ve secret'ları gir (SLACK_WEBHOOK_URL, WEBHOOK_SECRET).
-- Sonra aşağıdaki bloğun başındaki ve sonundaki yorum işaretlerini kaldır, <PROJE> ve <GİZLİ> yerlerini doldur, çalıştır.
-- <GİZLİ>, Edge Function'daki WEBHOOK_SECRET ile aynı uzun rastgele dizgidir; bu dosyaya yazıp depoya GÖNDERME.
/*
create extension if not exists pg_net;

create or replace function public.notify_slack_feedback()
returns trigger language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := 'https://<PROJE>.supabase.co/functions/v1/slack-feedback',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-alfred-secret', '<GİZLİ>'),
    body := jsonb_build_object('type', 'INSERT', 'table', 'feedback', 'record', to_jsonb(new))
  );
  return new;
end;
$$;

drop trigger if exists feedback_slack on public.feedback;
create trigger feedback_slack after insert on public.feedback for each row execute function public.notify_slack_feedback();
*/
