import test from 'node:test';
import assert from 'node:assert/strict';
import {serviceSeo,serviceSeoFields} from '../lib/seo.ts';
const service={title:'Ремонт чиллеров',shortDescription:'Диагностика и ремонт холодильного оборудования.',slug:'remont-chillerov',category:'Чиллеры'};
test('editor and save fill blank fields without truncating or replacing manual editorial text',()=>{
 const automatic=serviceSeoFields({...service,seoTitle:'  ',seoDescription:'',seoKeywords:''});
 assert.equal(automatic.seoTitle,serviceSeo(service).title);
 assert.equal(automatic.seoDescription,serviceSeo(service).description);
 assert.ok(automatic.seoKeywords.length>0);
 const manual={seoTitle:'Ручной заголовок '.repeat(7).trim(),seoDescription:'Описание редактора',seoKeywords:'ремонт, диагностика'};
 assert.deepEqual(serviceSeoFields({...service,...manual}),manual);
 assert.notEqual(serviceSeoFields({...service,title:'Монтаж фанкойлов'}).seoTitle,automatic.seoTitle);
});
test('new and old blank SEO fields are derived from current service content',()=>{
 const seo=serviceSeo(service);assert.match(seo.title,/Ремонт чиллеров/);assert.match(seo.title,/Москве/);
 assert.equal(seo.canonical,'/services/remont-chillerov');assert.ok(seo.description.length<=160);
 assert.notEqual(seo.title,serviceSeo({...service,title:'Монтаж фанкойлов'}).title);
 assert.ok(serviceSeo({...service,slug:'new-custom-service'}).keywords.length>0);
});
test('editorial metadata wins, whitespace is normalized and output stays bounded',()=>{
 const seo=serviceSeo({...service,seoTitle:' Особый  заголовок ',seoDescription:'Описание автора',seoKeywords:'ремонт, сервис'});
 assert.equal(seo.title,'Особый заголовок');assert.equal(seo.description,'Описание автора');assert.equal(seo.keywords,'ремонт, сервис');
 const long=serviceSeo({...service,title:'Название '.repeat(50),shortDescription:'Описание '.repeat(100)});
 assert.ok(long.title.length<=70);assert.ok(long.description.length<=160);
});
