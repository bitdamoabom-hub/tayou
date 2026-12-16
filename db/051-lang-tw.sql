-- Allow Traditional Chinese ('tw') in users.lang (DECISIONS 2026-12-14). Safe to re-run.
alter table users drop constraint if exists users_lang_check;
alter table users add constraint users_lang_check check (lang in ('ko', 'en', 'zh', 'tw', 'ja'));
