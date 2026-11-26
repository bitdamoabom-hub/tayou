# 다국어 작업 안내 (에이전트용)

Worktree `C:\workspace\tayou-i18n` (branch `i18n`). Move every Korean string a user sees in YOUR files into YOUR dictionary file, with English, Simplified Chinese and Japanese. Screens other than yours are being done at the same time by other agents.

## How the system works (already built, don't change it)
- `lib/i18n/index.ts`: `Lang`, `Key`, `Tr = (key, vars?) => string`, `tFor(lang)`, `t(lang, key, vars)`, `clock(lang, date)`.
- `lib/i18n/client.tsx` (client components): `useT()` → `t`, `useLang()`, `rich(s)` renders `<b>`, `<em>`, `<strong>` and `\n` (line break) inside dictionary strings. Use `{rich(t('x'))}` instead of JSX markup like `<b>` / `<br />` in text.
- Dictionary file: `lib/i18n/dict/<group>.ts` holding `ko`, `en`, `zh`, `ja` and ending `satisfies Part<typeof ko>`. A key missing from en/zh/ja fails `tsc`. Example of a finished one: `lib/i18n/dict/shell.ts`, and converted screens: `components/Onboarding.tsx`, `components/PushButton.tsx`, `components/LoginNudge.tsx`.
- Keys: `group.screen.meaning` (e.g. `bus.ride.getOff`), all starting with your group prefix. `{var}` for values; every translation must keep the same `{vars}` as the Korean. English singular: add `key_one` (used when vars.n === 1), and it must keep `{n}` too (e.g. `'{n} stop away'`).
- Reuse existing keys from `lib/i18n/dict/common.ts` / `shell.ts` (e.g. `common.retry`, `common.close`, `common.google`, `tab.*`) but never edit those files or anyone else's dictionary.
- `requestLogin(key)` / `notify(key)` (lib/fav-store.ts) take a dictionary key; LoginNudge translates it. `notify` also accepts server error text as-is.
- `<LoadError what={t('home.err.myAlerts')} …/>`: `what` is the object with its Korean particle, e.g. ko `'내 알림을'`, en `'your alerts'`, zh `'我的提醒'`, ja `'マイ通知'`; the sentence around it is `common.loadError`.

## Rules
- Client components: `const t = useT();` at the top of the component (hooks rules: not inside conditions/loops/callbacks). A module-level constant with labels → store keys in it and call `t(key)` at render.
- Shared `lib/*.ts` helpers that build text: add a `t: Tr` parameter (import type `Tr` from `@/lib/i18n/index.ts`) and update every caller (screens pass `useT()`'s `t`). Grep callers first. **If the file is also imported by `worker/` or `app/api/`** (server: push text, API answers), don't change its behaviour for the server: either keep a Korean default (`t: Tr = tFor('ko')`) or leave the server-only text in Korean — server/push text is a later task. Note what you left.
- Numbers, times, distances: keep the code that formats them; only words move. Times use the Korean clock already; don't add libraries.
- Don't translate: bus route numbers, stop/station names coming from data, the app name (Tayou / tayou wordmark), code comments, `console.*` messages, analytics event names, CSS classes, API field values that the server compares (e.g. stored Korean labels sent to the API — keep the value, translate only what is shown).
- Korean text must stay exactly as it is today (same wording), except where a sentence only worked by gluing Korean pieces; then keep the Korean meaning.
- Keep each file's line endings and style. Edit with the Edit tool or a Python script (UTF-8), never sed on Korean text.
- Tests in `tests/` that call a helper whose signature you changed: update them (pass `tFor('ko')` and keep the Korean expectations).
- Wording: follow `docs/i18n-glossary.md` (tabs Home/Map/Town/Alerts/Me; stop/station; "N stops away"; Favorites; Routine; Report; Story…). Tone: English short and friendly, Chinese concise written style, Japanese です・ます. Keep strings short enough for a 375px phone (buttons especially).

## Checks before you finish
1. `npx tsc --noEmit` — fix errors in YOUR files only (others are mid-edit; ignore theirs).
2. `npm test` — fix failures caused by your changes.
3. `node scripts/check-i18n.mjs` — your files should be gone from the list (or only lines you deliberately left, listed in your report).
Do NOT commit, push, build, start servers, or touch the database. Do not edit files outside your list except: your dictionary file and tests for helpers you changed. If a helper you change has callers in another agent's files, don't edit those: make the new parameter optional with a Korean default (`t: Tr = tFor('ko')`) and list those callers in your report.

## Report (short)
Files changed, keys added (count), anything left in Korean and why, callers outside your list you touched.
