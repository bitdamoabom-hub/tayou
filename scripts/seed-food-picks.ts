// Seeds the 29 curated picks from lib/food-picks.json into Postgres food_picks (idempotent upsert by slug).
// Preserves any admin-edited owner_belief / story / votes_count on existing rows.
// Usage: npm run seed-food-picks (requires DATABASE_URL in .env)
import { readFileSync } from 'node:fs';
import postgres from 'postgres';
import type { FoodPick } from '../lib/food-picks.ts';
import { pickArea } from '../lib/food-order.ts';
type PickKeywordId = string; // editor_tags are no longer shown (맛집 1단계); the seed still fills the column

if (!process.env.DATABASE_URL) {
  console.error('DATABASE_URL이 필요해요 (.env 확인)');
  process.exit(1);
}

const picks: FoodPick[] = JSON.parse(readFileSync(new URL('../lib/food-picks.json', import.meta.url), 'utf8'));

function inferEditorTags(p: FoodPick): PickKeywordId[] {
  const txt = `${p.t.ko.intro} ${p.t.ko.cat} ${p.t.ko.menu.join(' ')}`;
  const tags: PickKeywordId[] = ['real'];
  if (/가성비|착한가격|합리적|1,000원|2,000원|3,500원|4,000원/.test(txt)) tags.push('value');
  if (/노포|전통|오래|년|원조|시장/.test(txt)) tags.push('nopo');
  if (/친절|엄마|직접|수제|정갈|숙성|안심식당/.test(txt)) tags.push('owner');
  if (/국내산|신선|제철|한우|한돈|생김치/.test(txt)) tags.push('fresh');
  if (/푸짐|리필|듬뿍|다퍼줘|넉넉/.test(txt)) tags.push('generous');
  return [...new Set(tags)].slice(0, 4);
}

const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
try {
  let inserted = 0;
  for (const p of picks) {
    const ko = p.t.ko;
    const area = pickArea(p);
    const i18n = { en: p.t.en, zh: p.t.zh, ja: p.t.ja };
    const tags = inferEditorTags(p);
    await sql`
      insert into food_picks (
        slug, name, category, area, lat, lng, address, phone, hours,
        rating, reviews, story, menus, i18n, editor_tags
      ) values (
        ${p.id}, ${ko.name}, ${ko.cat}, ${area}, ${p.lat}, ${p.lng}, ${ko.addr}, ${p.phone}, ${ko.hours},
        ${p.rating}, ${p.reviews}, ${ko.intro}, ${sql.json(ko.menu)}, ${sql.json(i18n)}, ${tags}
      )
      on conflict (slug) do update set
        name = excluded.name,
        category = excluded.category,
        area = excluded.area,
        lat = excluded.lat,
        lng = excluded.lng,
        address = excluded.address,
        phone = excluded.phone,
        hours = excluded.hours,
        rating = excluded.rating,
        reviews = excluded.reviews,
        menus = excluded.menus,
        i18n = excluded.i18n,
        story = case when food_picks.story = '' then excluded.story else food_picks.story end,
        editor_tags = case when cardinality(food_picks.editor_tags) = 0 then excluded.editor_tags else food_picks.editor_tags end,
        updated_at = now()
    `;
    inserted++;
  }
  console.log(`${inserted}곳 → food_picks 시드 완료`);
} finally {
  await sql.end();
}
