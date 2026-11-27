-- Bus stop names in other languages: {en, zh, ja, src: {en: 'seoul-xlsx' | 'machine', …}} (lib/stop-names.ts), filled by
-- scripts/import-stop-names.ts. Null = Korean only. Adds a column only: safe to run before the new code deploys. Re-runnable.
alter table stations add column if not exists names jsonb;
