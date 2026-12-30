import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {articles,getArticle} from '../lib/articles.ts';

test('topics have distinct canonical slugs, substantial useful sections and model-specific references',()=>{
 assert(articles.length>=3); assert.equal(new Set(articles.map(a=>a.slug)).size,articles.length);
 for(const article of articles){
  assert.match(article.slug,/^[a-z0-9-]+$/);assert.equal(getArticle(article.slug),article);
  assert(article.sections.length>=5);assert(article.sections.every(section=>section.title.trim()&&section.paragraphs.length&&section.paragraphs.every(paragraph=>paragraph.trim())));
  assert(article.serviceSlugs.length>0);assert(article.sources.every(s=>new URL(s.url).protocol==='https:'));
 }
});

test('unknown and reserved slugs never resolve to an article',()=>{
 for(const slug of ['constructor','__proto__','not-a-topic','chiller-ne-ohlazhdaet/extra'])assert.equal(getArticle(slug),undefined);
});

test('long article words wrap on zoomed layouts while chapter numbers and tap targets stay intact',()=>{
 const css=readFileSync(new URL('../app/polezno/reading.css',import.meta.url),'utf8');
 const narrow=css.split('@media (max-width: 319px) {')[1]?.split('\n}')[0];
 assert.match(narrow,/\.skm-reading\s*\{[^}]*overflow-wrap:\s*anywhere/);
 assert.match(narrow,/hyphens:\s*auto/);
 assert.match(narrow,/a::before,\s*\.skm-reading nav\.hero-stagger a::after\s*\{[^}]*white-space:\s*nowrap/);
 assert.doesNotMatch(narrow,/overflow:\s*hidden|word-break:\s*break-all/);
 const source=readFileSync(new URL('../app/polezno/[slug]/page.tsx',import.meta.url),'utf8');
 assert.match(source,/<a href=\{.#[^>]*min-h-11/);
});
