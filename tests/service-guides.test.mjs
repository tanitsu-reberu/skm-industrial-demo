import test from 'node:test';
import assert from 'node:assert/strict';
import { guidedServiceSlugs, serviceGuide } from '../lib/service-guides.ts';

const sample = {slug:'remont-chillerov-i-fankoylov',title:'Ремонт чиллеров',included:['Диагностика','Проверка'],estimatedDuration:'1–5 дней',priceUnit:'за систему'};

test('all twelve existing service groups have specific, distinct practical information',()=>{
  assert.equal(guidedServiceSlugs.length,12);
  const guides=guidedServiceSlugs.map(slug=>serviceGuide({...sample,slug}));
  assert.equal(new Set(guides.map(guide=>guide.prepare)).size,12);
  for(const guide of guides){assert(guide.situations.length>=2);assert(guide.costFactors.length>=3);assert.equal(guide.faq.length,3);}
});

test('new CMS services use current scope, timing and unit without an old service fallback',()=>{
  const guide=serviceGuide({...sample,slug:'new-engineering-work',title:'Новая работа',included:['Новый состав'],estimatedDuration:'2 недели',priceUnit:'за блок'});
  assert(guide.situations[0].includes('Новая работа'));
  assert(guide.faq[0].answer.includes('Новый состав'));
  assert(guide.faq[0].answer.includes('за блок'));
  assert(guide.faq[1].answer.includes('2 недели'));
  assert(!JSON.stringify(guide).includes('Ремонт чиллеров'));
});

test('reserved object keys cannot resolve an inherited guide',()=>{
  for(const slug of ['constructor','__proto__','toString']) assert.doesNotThrow(()=>serviceGuide({...sample,slug}));
});
