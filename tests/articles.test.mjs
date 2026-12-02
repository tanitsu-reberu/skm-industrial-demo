import test from 'node:test';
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
