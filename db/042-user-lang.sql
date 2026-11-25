-- 사용자 언어: 푸시·알림함 문구를 그 언어로 보내려고(워커는 쿠키를 못 봄). 화면 언어는 기기의 lang 쿠키가 정하고, 이 칸은 그 사본.
-- 계획: docs/superpowers/plans/2026-11-24-i18n.md Task 3, 2026-11-26-webapp-ui-i18n.md "언어 바꾸기 화면". 다시 돌려도 안전.
alter table users add column if not exists lang text not null default 'ko';
do $$ begin
  alter table users add constraint users_lang_check check (lang in ('ko', 'en', 'zh', 'ja'));
exception when duplicate_object then null; end $$;
