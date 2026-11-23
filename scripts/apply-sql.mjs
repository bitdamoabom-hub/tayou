// Run one migration file against the database in .env, as the app's own role (tayou_app owns the tables, so the Supabase
// dashboard/connector can't alter them). Usage: node --env-file=.env scripts/apply-sql.mjs db/034-post-kinds.sql
import postgres from 'postgres';

const file = process.argv[2];
if (!file || !process.env.DATABASE_URL) {
  console.error('사용법: node --env-file=.env scripts/apply-sql.mjs db/034-post-kinds.sql  (.env에 DATABASE_URL 필요)');
  process.exit(1);
}
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 });
try {
  await sql.file(file);
  console.log(`적용했어요: ${file}`);
} catch (e) {
  console.error(`실패: ${e.message}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
