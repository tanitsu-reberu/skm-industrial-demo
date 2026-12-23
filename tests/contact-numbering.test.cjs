/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript');
const {createClient}=require('@libsql/client'),{randomUUID}=require('node:crypto'),os=require('node:os');
const root=path.resolve(__dirname,'..');
const source=fs.readFileSync(path.join(root,'lib/db.ts'),'utf8');
const start=source.indexOf('async function migrateContactPublicNumbers(');assert(start>0);
const compiled=ts.transpileModule('export '+source.slice(start),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const fixtureModule={exports:{}};new Function('dbAllWith','module','exports',compiled)(async(db,sql)=>(await db.execute(sql)).rows,fixtureModule,fixtureModule.exports);
const migrate=fixtureModule.exports.migrateContactPublicNumbers;
function open(t){const file=path.join(os.tmpdir(),'skm-cleanup-'+randomUUID()+'.sqlite');const db=createClient({url:'file:'+file.replaceAll('\\','/')});t.after(()=>db.close());t.diagnostic('SQLITE_FIXTURE='+file);return db;}
async function fixture(t,rows=[]){const db=open(t);await db.executeMultiple("CREATE TABLE contact_requests(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);");for(const [id,date] of rows)await db.execute({sql:'INSERT INTO contact_requests(id,created_at) VALUES(?,?)',args:[id,date]});return db;}
const rows=async db=>(await db.execute('SELECT id,public_number FROM contact_requests ORDER BY id')).rows.map(r=>[Number(r.id),Number(r.public_number)]);
test('SQLite clean-start removes only fixture test ids; first real is public1/internal23 with no reset',async t=>{
 const db=await fixture(t,Array.from({length:10},(_,i)=>[i+13,'2026-12-10']));await db.execute('DELETE FROM contact_requests WHERE id BETWEEN 13 AND 22');await migrate(db);await db.execute("INSERT INTO contact_requests(name) VALUES('Real')");assert.deepEqual(await rows(db),[[23,1]]);
 await assert.rejects(db.execute('INSERT INTO contact_requests(public_number) VALUES(1)'),/allocated/);
 await assert.rejects(db.execute('UPDATE contact_requests SET public_number=5 WHERE id=23'),/immutable/);
 await assert.rejects(db.execute('UPDATE contact_requests SET public_number=NULL WHERE id=23'),/immutable/);
});
test('SQLite backfills surviving real contacts chronologically once, with tie-break id',async t=>{
 const db=await fixture(t,[[50,'2026-12-12'],[23,'2026-12-10'],[24,'2026-12-10']]);await migrate(db);assert.deepEqual(await rows(db),[[23,1],[24,2],[50,3]]);await migrate(db);assert.deepEqual(await rows(db),[[23,1],[24,2],[50,3]]);
 await db.execute('DELETE FROM contact_requests WHERE id=50');await db.execute('INSERT INTO contact_requests(name) VALUES(\'Next\')');assert.deepEqual(await rows(db),[[23,1],[24,2],[51,4]]);
});
test('SQLite failed/rolled back contacts do not consume public numbers; counter cannot be rewound/deleted',async t=>{
 const db=await fixture(t);await migrate(db);const tx=await db.transaction('write');await tx.execute('INSERT INTO contact_requests(name) VALUES(\'rolled back\')');await tx.rollback();tx.close();await db.execute('INSERT INTO contact_requests(name) VALUES(\'committed\')');assert.deepEqual(await rows(db),[[1,1]]);
 await assert.rejects(db.execute('UPDATE contact_public_number_counter SET last_value=0'),/backwards/);await assert.rejects(db.execute('DELETE FROM contact_public_number_counter'),/deleted/);
});
test('SQLite backup restores public and internal high-water after highest contact deletion',async t=>{
 const db=await fixture(t);await migrate(db);for(let n=0;n<3;n++)await db.execute('INSERT INTO contact_requests(name) VALUES(\'Fixture\')');await db.execute('DELETE FROM contact_requests WHERE id=3');
 const schema=(await db.execute("SELECT type,name,sql FROM sqlite_master WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END")).rows;
 const restored=open(t);
 for(const row of schema.filter(r=>r.type==='table'))await restored.execute(row.sql);
 for(const table of ['contact_requests','contact_public_number_counter','contact_test_number_counter']){const result=await db.execute('SELECT * FROM '+table);for(const row of result.rows)await restored.execute({sql:'INSERT INTO '+table+'('+result.columns.join(',')+') VALUES('+result.columns.map(()=>'?').join(',')+')',args:result.columns.map(c=>row[c])});}
 const seq=(await db.execute("SELECT seq FROM sqlite_sequence WHERE name='contact_requests'")).rows[0].seq;await restored.execute({sql:"UPDATE sqlite_sequence SET seq=? WHERE name='contact_requests'",args:[seq]});
 for(const row of schema.filter(r=>r.type!=='table'))await restored.execute(row.sql);
 await restored.execute('INSERT INTO contact_requests(name) VALUES(\'Next real\')');assert.deepEqual(await rows(restored),[[1,1],[2,2],[4,4]]);
});
test('SQLite technical numbers never consume or renumber client numbers, including rollback and deletion',async t=>{
 const db=await fixture(t);await migrate(db);
 await db.execute("INSERT INTO contact_requests(name,is_test) VALUES('test',1)");
 await db.execute("INSERT INTO contact_requests(name) VALUES('client')");
 await db.execute("INSERT INTO contact_requests(name,is_test) VALUES('test2',1)");
 const numbers=(await db.execute('SELECT public_number,is_test FROM contact_requests ORDER BY id')).rows.map(r=>[Number(r.public_number),Number(r.is_test)]);
 assert.deepEqual(numbers,[[1,1],[1,0],[2,1]]);
 await assert.rejects(db.execute('UPDATE contact_requests SET is_test=0 WHERE id=1'),/immutable/);
 await db.execute('DELETE FROM contact_requests WHERE is_test=1');
 const tx=await db.transaction('write');await tx.execute("INSERT INTO contact_requests(name,is_test) VALUES('rollback',1)");await tx.rollback();tx.close();
 await db.execute("INSERT INTO contact_requests(name) VALUES('client2')");
 assert.deepEqual(await rows(db),[[2,1],[4,2]]);
 assert.equal(Number((await db.execute('SELECT last_value FROM contact_test_number_counter')).rows[0].last_value),2);
});

test('Mini API schema retains public number but preserves internal id; legacy payload remains readable',()=>{
 const fixture={exports:{}};const code=ts.transpileModule(fs.readFileSync(path.join(root,'components/telegram/types.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;new Function('require','module','exports',code)(require,fixture,fixture.exports);
 const input={id:'23',public_number:'1',name:'Real',created_at:'2026-12-10T00:00:00Z',last_activity_at:'2026-12-10T00:00:00Z',status:'new',view:'new',activity_seq:'1',read_through_seq:'0',answered_through_seq:'0',content_version:'1'};assert.equal(fixture.exports.summarySchema.parse(input).public_number,'1');assert.equal(fixture.exports.summarySchema.parse(input).id,'23');delete input.public_number;assert.equal(fixture.exports.summarySchema.parse(input).id,'23');
});
test('legacy importers fail closed before copying contacts or resetting sequences',()=>{
 for(const file of ['scripts/push-local-db-to-turso.mjs','scripts/migrate-turso-to-postgres.mjs']){const text=fs.readFileSync(path.join(root,file),'utf8');const guard=text.indexOf('Contact import disabled:');assert(guard>0);const tail=text.slice(guard);assert(tail.includes('for (const table of'));}
});
