// Explicit maintenance command. Dry-run by default; changes only blank SEO fields.
import pg from 'pg';
import { serviceSeoFields } from '../lib/seo.ts';
const apply = process.argv.includes('--apply');
const client = new pg.Client({ connectionString: process.env.POSTGRES_URL ||
  'postgresql://skm_site@127.0.0.1:15432/skm_site?sslmode=disable', connectionTimeoutMillis: 10000 });
try {
  await client.connect();
  await client.query('BEGIN');
  await client.query("SET LOCAL statement_timeout = '10s'");
  const { rows } = await client.query(`SELECT id, slug, title, short_description, category,
    seo_title, seo_description, seo_keywords FROM services ORDER BY id FOR UPDATE`);
  let changed = 0;
  for (const row of rows) {
    if ([row.seo_title, row.seo_description, row.seo_keywords].every(v => v?.trim())) continue;
    const seo = serviceSeoFields({ title: row.title, shortDescription: row.short_description,
      slug: row.slug, category: row.category, seoTitle: row.seo_title,
      seoDescription: row.seo_description, seoKeywords: row.seo_keywords });
    if (apply) await client.query(`UPDATE services SET seo_title=$1, seo_description=$2,
      seo_keywords=$3 WHERE id=$4`, [seo.seoTitle, seo.seoDescription, seo.seoKeywords, row.id]);
    changed++;
  }
  await client.query(apply ? 'COMMIT' : 'ROLLBACK');
  console.log(JSON.stringify({ apply, services: rows.length, filled: changed }));
} catch (error) {
  await client.query('ROLLBACK').catch(() => {});
  console.error('SEO backfill failed; transaction rolled back.', error.code || error.name);
  process.exitCode = 1;
} finally { await client.end(); }
