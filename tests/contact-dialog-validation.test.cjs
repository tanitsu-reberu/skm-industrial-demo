/* eslint-disable @typescript-eslint/no-require-imports */
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),ts=require('typescript'),React=require('react');
const root=path.resolve(__dirname,'..'),version='fixture-v1';
const compile=file=>ts.transpileModule(fs.readFileSync(path.join(root,file),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX}}).outputText;
const validation={exports:{}};new Function('require','module','exports',compile('lib/contact-validation.ts'))(require,validation,validation.exports);
const walk=tree=>Array.isArray(tree)?tree.flatMap(walk):tree?.props?[tree,...walk(tree.props.children)]:[];
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree?.props?text(tree.props.children):typeof tree==='string'||typeof tree==='number'?String(tree):'';
// Executes maintained component/hook callbacks against an explicit form boundary.
// This models values, disabled snapshots and focus attempts; it is not native browser layout.
function host({action=async()=>({ok:true,message:'accepted'}),enabled=true,body=false,serviceTitle}={}) {
 let cursor=0,dirty=false,tree,component,successes=0,closes=0;const slots=[],effects=[],tasks=[],calls=[],goals=[],focus=[],focusAttempts=[],reports=[],controls=new Map();
 const defaults={name:'',phone:'',email:'',comment:serviceTitle?`Вопрос по услуге «${serviceTitle}»`:'',privacyConsent:null,consentVersion:version};
 const form={values:{...defaults},disabled:false,resets:0,snapshots:[],querySelector(selector){const name=selector.match(/name="([^"]+)"/)[1];if(!controls.has(name))controls.set(name,{message:'',setCustomValidity(message){this.message=message;},reportValidity(){assert(!form.disabled);reports.push({name,message:this.message});return !this.message;},focus(){focusAttempts.push({name,disabled:form.disabled});assert(!form.disabled,'Do not focus disabled fields');focus.push(name);}});return controls.get(name);},reset(){this.resets++;this.values={...defaults};}};
 const NativeFormData=FormData;
 class Snapshot extends NativeFormData {constructor(node){super();assert.equal(node,form);form.snapshots.push({...node.values});for(const [k,v] of Object.entries(node.values))if(v!==null&&(k==='consentVersion'||!node.disabled))this.set(k,v);}}
 function useState(initial){const i=cursor++;if(!slots[i])slots[i]={value:typeof initial==='function'?initial():initial};return [slots[i].value,v=>{const next=typeof v==='function'?v(slots[i].value):v;if(!Object.is(next,slots[i].value)){slots[i].value=next;dirty=true;}}];}
 const hooks={...React,useState,useRef(initial){const i=cursor++;if(!slots[i])slots[i]={current:initial};return slots[i];},useId(){cursor++;return 'fixture-id';},useEffect(fn,deps){const i=cursor++,old=slots[i];if(!old||deps.some((v,j)=>!Object.is(v,old.deps[j])))effects.push(()=>{old?.cleanup?.();slots[i]={deps,cleanup:fn()};});},useTransition(){const [pending,setPending]=useState(false);return [pending,fn=>{setPending(true);tasks.push(Promise.resolve(fn()).finally(()=>setPending(false)));}];}};
 const mocks={react:hooks,'@/lib/contact-validation':validation.exports,'@/lib/actions':{createContactRequestAction:data=>{calls.push(data);return action(data);}},'@/lib/privacy-policy':{contactConsentVersion:version,contactRequestsEnabled:enabled,privacyConsentField:'privacyConsent',contactConsentPath:'/soglasie'},'@/lib/analytics-events':{announceAnalyticsGoal:goal=>goals.push(goal)},'@/lib/utils':{cn:(...v)=>v.filter(Boolean).join(' ')},'@/lib/site-config':{siteConfig:{}},'lucide-react':{CheckCircle2:'icon'},'@/components/ui/dialog':{Dialog:'dialog',DialogContent:'content',DialogHeader:'header',DialogTitle:'h2',DialogDescription:'p',DialogTrigger:'trigger'},'@/components/typewriter-text':{TypewriterText:'typewriter'},'@/components/ui/button':{Button:'button'},'@/components/ui/input':{Input:'input'},'@/components/ui/checkbox':{Checkbox:'checkbox'}};
 const fixture={exports:{}};new Function('require','module','exports','FormData',compile('components/contact-dialog.tsx')+'\nexports.FormFixture=ContactRequestForm;exports.BodyFixture=ContactDialogBody;')(id=>Object.hasOwn(mocks,id)?mocks[id]:id.startsWith('@/')?assert.fail('Unmocked import '+id):require(id),fixture,fixture.exports,Snapshot);
 component=body?fixture.exports.BodyFixture:fixture.exports.FormFixture;
 const props={serviceTitle,onSuccess:()=>successes++,onClose:()=>closes++};
 function flush(){let loops=0;do{assert(++loops<25);dirty=false;cursor=0;tree=component(props);for(const node of walk(tree)){if(node.props.ref&&typeof node.props.ref==='object')node.props.ref.current=node.type==='form'?form:{focus:()=>focus.push('success-title')};}form.disabled=!!walk(tree).find(n=>n.type==='fieldset')?.props.disabled;while(effects.length)effects.shift()();}while(dirty);}
 flush();
 const find=name=>walk(tree).find(n=>n.props.name===name);
 return {form,calls,goals,focus,focusAttempts,reports,controls,find,get tree(){return tree;},get successes(){return successes;},get closes(){return closes;},
  set(values){Object.assign(form.values,values);},
  change(name,value){form.values[name]=value;if(name==='privacyConsent')find(name).props.onChange({currentTarget:{checked:value==='on'}});tree.props.onChange({currentTarget:form});flush();},
  submit({flushRender=true}={}){tree.props.onSubmit({currentTarget:form,preventDefault(){}});if(flushRender)flush();},
  flush,async settle(){await Promise.all(tasks);flush();},
  act(fn){fn();flush();},
  unmount(){for(const slot of slots)slot?.cleanup?.();},
 };
}
function invalidNames(h){return validation.exports.contactFieldOrder.filter(name=>h.find(name).props['aria-invalid']);}
function deferred(){let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};}
test('all invalid fields appear at once; correction updates errors without moving focus; submit focuses first remaining',()=>{
 const h=host();h.set({name:'9741351',phone:'ab',email:'bad',comment:'x'.repeat(1201)});h.submit();
 assert.deepEqual(invalidNames(h),['name','phone','email','comment','privacyConsent']);assert.deepEqual(h.focus,['name']);assert.equal(h.calls.length,0);assert.equal(h.form.resets,0);
 assert(!walk(h.tree).some(n=>n.props.role==='alert'),'No visible error summary');
 assert.equal(h.reports.length,1);assert.equal(h.reports[0].name,'name');
 assert.match(text(h.tree),/не должно быть букв/);assert.match(text(h.tree),/не менее 7 цифр/);
 for(const field of invalidNames(h)){const ids=h.find(field).props['aria-describedby'].split(' ');for(const id of ids)assert(walk(h.tree).some(n=>n.props.id===id));}
 h.change('name','Ли');assert.deepEqual(invalidNames(h),['phone','email','comment','privacyConsent']);assert.deepEqual(h.focus,['name']);assert.equal(h.reports.length,1);h.submit();assert.equal(h.focus.at(-1),'phone');
 h.change('phone','+44 (20) 1234-5678');h.change('email','');h.change('comment','owner message');h.submit();assert.equal(h.focus.at(-1),'privacyConsent');assert.equal(h.form.values.name,'Ли');assert.equal(h.form.values.comment,'owner message');assert.equal(h.calls.length,0);
 assert.equal(h.reports.length,3);assert.equal(h.reports.at(-1).name,'privacyConsent');
 assert.equal(h.controls.get('name').message,'');

});
test('optional semantics, hints, noValidate, retained values and overlength validation replace silent truncation',()=>{
 const h=host({serviceTitle:'Чиллеры'});assert.equal(h.tree.props.noValidate,true);assert.equal(h.find('comment').props.defaultValue,'Вопрос по услуге «Чиллеры»');
 for(const name of ['name','email','comment']){assert.equal(h.find(name).props.required,undefined);assert.equal(h.find(name).props.maxLength,undefined);}
 assert.equal(h.find('phone').props.required,true);assert.equal(h.find('privacyConsent').props.required,true);assert.match(text(h.tree),/Необязательно/);
 h.set({name:'И'.repeat(121),phone:'1'.repeat(33),email:'a'.repeat(255),comment:'x'.repeat(1201),privacyConsent:'on'});h.submit();assert.deepEqual(invalidNames(h),['name','phone','email','comment']);assert.equal(h.form.values.phone.length,33);assert.equal(h.form.values.comment.length,1201);assert.equal(h.form.resets,0);
});
test('same-tick duplicate and pending submits invoke one action; accepted success resets and announces analytics once',async()=>{
 const d=deferred(),h=host({action:()=>d.promise});h.set({phone:'1234567',privacyConsent:'on'});
 h.submit({flushRender:false});h.submit({flushRender:false});assert.equal(h.calls.length,1);h.flush();assert.equal(h.find('phone').props.required,true);assert.equal(walk(h.tree).find(n=>n.type==='fieldset').props.disabled,true);assert.equal(h.find('privacyConsent').props.disabled,true);h.submit();assert.equal(h.calls.length,1);
 d.resolve({ok:true,message:'accepted'});await h.settle();assert.equal(h.form.resets,1);assert.equal(h.successes,1);assert.deepEqual(h.goals,['contact_request_success']);assert.equal(h.form.values.phone,'');assert.equal(h.find('privacyConsent').props.checked,false);
});
test('server field errors wait for pending release before focus, then edits clear only corrected issues',async()=>{
 const d=deferred(),h=host({action:()=>d.promise});h.set({phone:'1234567',privacyConsent:'on'});h.submit();assert.equal(h.focus.length,0);
 d.resolve({ok:false,kind:'validation',message:'fields',fieldErrors:{phone:[{code:'short',message:'В телефоне должно быть не менее 7 цифр.'}]}});await h.settle();assert.equal(h.focus.at(-1),'phone');assert(h.focusAttempts.every(a=>!a.disabled));assert.equal(h.form.resets,0);assert.equal(h.form.values.phone,'1234567');
 h.change('phone','7654321');assert.deepEqual(invalidNames(h),[]);assert.equal(h.focus.length,1);assert.equal(h.reports.length,1);assert.equal(h.controls.get('phone').message,'');
});
test('server stale-consent reason survives toggling and editing until reload, with no second action',async()=>{
 const h=host({action:async()=>({ok:false,kind:'validation',message:'reload',requiresConsentRefresh:true,fieldErrors:{privacyConsent:[{code:'consent_version',message:'Обновите страницу и ознакомьтесь с актуальным согласием.'}]}})});
 h.set({phone:'1234567',privacyConsent:'on'});h.submit();await h.settle();assert.equal(h.focus.at(-1),'privacyConsent');
 h.change('privacyConsent',null);h.change('privacyConsent','on');h.change('name','Тест 2026');assert.deepEqual(invalidNames(h),['privacyConsent']);assert.match(text(h.tree),/Обновите страницу/);h.submit();assert.equal(h.calls.length,1);assert.equal(h.form.values.name,'Тест 2026');assert.equal(h.form.resets,0);
});
test('transport exception is distinct from field errors and preserves all values and consent for retry',async()=>{
 const h=host({action:async()=>{throw Error('fixture network unavailable');}});h.set({name:'И',phone:'1234567',email:'fixture@example.test',comment:'owner message',privacyConsent:'on'});h.submit();await h.settle();
 assert.deepEqual(invalidNames(h),[]);assert.match(text(h.tree),/Не удалось связаться с сервером/);assert(!text(h.tree).includes('fixture network'));assert.equal(h.form.values.comment,'owner message');assert.equal(h.form.values.privacyConsent,'on');assert.equal(h.form.resets,0);assert.equal(h.successes,0);assert.deepEqual(h.goals,[]);assert.deepEqual(h.focus,[]);
 h.change('comment','retained edit');assert(!text(h.tree).includes('Не удалось связаться с сервером'));
});
test('unavailable/rate-limit/submission failures are whole-form statuses, with no reset or fake field focus',async()=>{
 for(const kind of ['unavailable','rate_limit','submission']){const h=host({action:async()=>({ok:false,kind,message:'whole-form fixture status'})});h.set({phone:'1234567',privacyConsent:'on'});h.submit();await h.settle();assert.deepEqual(invalidNames(h),[]);assert.match(text(h.tree),/whole-form fixture status/);assert.deepEqual(h.focus,[]);assert.equal(h.form.resets,0);assert.deepEqual(h.goals,[]);}
});
test('config-disabled form never submits; unchecked consent alone does not disable submit',()=>{
 for(const enabled of [false,true]){const h=host({enabled});const button=walk(h.tree).find(n=>n.type==='button'&&n.props.type==='submit');assert.equal(button.props.disabled,!enabled);assert.equal(button.props['data-snow-surface'],'control');if(!enabled){h.set({phone:'1234567',privacyConsent:'on'});h.submit();assert.equal(h.calls.length,0);}}
});
test('existing success dialog and focused success title remain reachable and close callback remains intact',()=>{
 const h=host({body:true});const formNode=walk(h.tree).find(n=>typeof n.type==='function'&&n.type.name==='ContactRequestForm');assert(formNode);
 h.act(()=>formNode.props.onSuccess());assert.match(text(h.tree),/Заявка отправлена/);assert.deepEqual(h.focus,['success-title']);const close=walk(h.tree).find(n=>n.type==='button');h.act(()=>close.props.onClick());assert.equal(h.closes,1);
});
