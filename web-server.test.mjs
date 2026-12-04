import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,stat,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {startWebServer,publicMessage} from './web-server.mjs';
async function fixture(t,{host=false,options={}}={}){
 const projectsList=[{cwd:process.cwd(),name:'Проект'}],sessions=options.sessionList||[{cwd:process.cwd(),path:'/test/chat.jsonl',firstMessage:'Привет',modified:new Date().toISOString(),messageCount:2}];
 const conversation=options.messages||[{role:'user',content:'Привет'}];
 const calls=[];let emit;
 const projects={list:()=>projectsList,isProject:()=>true,create:name=>{if(!name?.trim())throw new Error('Введите название');const p={cwd:process.cwd()+'/new',name};projectsList.push(p);return p;},createChat:cwd=>{const s={cwd,path:'/test/new.jsonl'};sessions.push(s);return s.path;},attach:value=>{const p={cwd:value,name:'Attached'};projectsList.push(p);return p;}};
 const web=await startWebServer({projects,listSessions:async()=>sessions,readSession:()=>conversation,models:()=>[{id:'test',name:'Тест',provider:'local'}],hostSession:()=>host?sessions[0].path:undefined,makeRpc:options=>{calls.push(options);emit=options.onEvent;return{request:async(type,data)=>{calls.push({type,data});if(type==='get_state')return{model:{id:'test',provider:'local'}};if(type==='get_messages')return{messages:conversation};if(type==='prompt')emit({type:'agent_start'});},respond:data=>calls.push(data),dispose:async()=>calls.push('dispose')};},...options});
 t.after(()=>web.close());let cookie;
 const request=async(path,data,headers={})=>{const res=await fetch(web.origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),...headers},body:data===undefined?undefined:JSON.stringify(data)});return{status:res.status,data:await res.json()};};
 const res=await fetch(web.origin+'/api/auth',{method:'POST',body:JSON.stringify({token:web.url.split('#')[1]})});cookie=res.headers.get('set-cookie').split(';')[0];
 const state=async()=>{const res=await fetch(web.origin+'/api/events',{headers:{cookie}});const reader=res.body.getReader();const {value}=await reader.read();await reader.cancel();return JSON.parse(new TextDecoder().decode(value).split('data: ')[1].split('\n')[0]);};
 return{web,request,calls,state,cookie,emit:e=>emit(e)};
}
test('local server requires authentication and rejects foreign origins',async t=>{
 const h=await fixture(t);assert.equal(await h.web.browserReady,true);assert.equal((await fetch(h.web.origin+'/api/catalog')).status,401);
 assert.equal((await h.request('catalog',undefined,{Origin:'https://example.com'})).status,403);
 assert.equal((await h.request('auth',{token:'wrong'})).status,403);
 assert.equal((await fetch(h.web.origin+'/../package.json')).status,404);
 assert.equal((await h.request('catalog')).data.projects.length,1);
});
test('project-specific session, streaming, extension UI and stop are connected',async t=>{
 const h=await fixture(t),catalog=(await h.request('catalog')).data.projects;
 assert.equal((await h.request('open',{id:catalog[0].chats[0].id})).status,200);const s=await h.state();assert.equal(h.calls[0].cwd,process.cwd());
 assert.equal((await h.request('prompt',{chat:'wrong',text:'нет'})).status,400);
 assert.equal((await h.request('prompt',{chat:s.active.id,text:'Привет'})).status,200);
 assert.equal((await h.request('new-chat',{project:catalog[0].id})).status,400);
 h.emit({type:'message_start',message:{role:'assistant',content:[]}});h.emit({type:'message_update',assistantMessageEvent:{type:'text_delta',delta:'Ответ'}});
 h.emit({type:'extension_ui_request',id:'q',method:'confirm',title:'Продолжить?'});
 h.emit({type:'extension_ui_request',method:'setStatus',statusKey:'quota',statusText:'Осталось 100'});
 const live=await h.state();assert.equal(live.messages.at(-1).text,'Ответ');assert.equal(live.questions[0].id,'q');assert.equal(live.statuses.quota,'Осталось 100');
 assert.equal((await h.request('answer',{chat:s.active.id,id:'q',confirmed:true})).status,200);
 assert.ok(h.calls.some(c=>c.id==='q'&&c.confirmed===true));assert.equal((await h.request('abort',{chat:s.active.id})).status,200);
});
test('terminal-owned chat stays read only; new project uses its own folder',async t=>{
 const h=await fixture(t,{host:true});const p=(await h.request('catalog')).data.projects[0];const opened=await h.request('open',{id:p.chats[0].id});assert.equal(opened.data.active.readOnly,true);assert.equal(h.calls.length,0);
 assert.equal((await h.request('prompt',{chat:opened.data.active.id,text:'нет'})).status,400);
 const created=await h.request('create-project',{name:'Новый'});assert.equal(created.status,200);assert.equal(h.calls[0].cwd,process.cwd()+'/new');assert.equal(created.data.active.projectName,'Новый');
});
function fakeVoice(){
 let phase='ready';
 const listeners=new Set();
 const emit=event=>{for(const fn of [...listeners])fn(event);};
 const API={
  get state(){return{phase,label:'Голос'};},
  start:async()=>{},
  subscribe(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  cancel(){},
  dispose(){},
  toggle(){ if(phase==='ready'){phase='starting';emit({type:'state',state:API.state});} else if(phase==='starting'||phase==='recording'){phase='transcribing';emit({type:'state',state:API.state});} },
  emit(...args){emit(...args);},
  setPhase(next){phase=next;emit({type:'state',state:API.state});},
 };
 return API;
}
test('микрофон останавливается во время ответа модели и без флага владельца',async t=>{
 const voice=fakeVoice();
 const h=await fixture(t,{options:{voice,makeRpc:customRpc(({type,emit})=>{
  if(type==='get_state')return{model:{id:'test',provider:'local'}};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 const chat=opened.data.active.id;
 assert.equal((await h.request('prompt',{chat,text:'Расскажи'})).status,200);
 // Пока модель отвечает, запись включается и останавливается штатно.
 assert.equal((await h.request('voice',{chat})).status,200);
 assert.equal(voice.state.phase,'starting');
 assert.equal((await h.request('voice',{chat,stop:true})).status,200);
 assert.equal(voice.state.phase,'transcribing','стоп сработал во время генерации');
 // Запись, начатая в консоли (voiceOwned=false), тоже останавливается.
 voice.setPhase('recording');
 assert.equal((await h.request('voice',{chat})).status,200);
 assert.equal(voice.state.phase,'transcribing');
 // Повторная остановка безвредна: не ошибка, а «уже распознаётся».
 const again=await h.request('voice',{chat,stop:true});
 assert.equal(again.status,200);
 assert.equal(again.data.busy,true);
});
test('templates endpoint serves a sorted brief list and tolerates a slow provider',async t=>{
 let calls=0;
 const h=await fixture(t,{options:{loadTemplates:async()=>{calls++;await new Promise(r=>setTimeout(r,15));return [{id:'game',name:'Игра',hint:'2 вопроса',lead:'Игра',kind:'game',icon:'agents',popular:true,questions:[],prompt:'p'},{id:'landing',name:'Сайт',hint:'3 вопроса',lead:'Сайт',kind:'site',icon:'home',popular:true,questions:[],prompt:'p'}];}}});
 const res=await h.request('templates');
 assert.equal(res.status,200);
 assert.deepEqual(res.data.templates.map(x=>x.id),['game','landing']);
 assert.equal(calls,1);
});
test('templates endpoint reports where the list came from',async t=>{
 const h=await fixture(t,{options:{loadTemplates:async()=>([{id:'crm',name:'CRM',hint:'h',lead:'l',kind:'board',icon:'agents',popular:true,questions:[],prompt:'p'}])}});
 const res=await h.request('templates');
 assert.equal(res.status,200);
 assert.deepEqual(res.data.templates.map(x=>x.id),['crm']);
 // Без встроенного id: источник сообщает модуль загрузки, а не запрос.
 assert.equal(typeof res.data.source,'string');
 // supported=false — сервер ещё не отдаёт шаблоны: клиент не предлагает обновление.
 assert.equal(typeof res.data.supported,'boolean');
});
test('create-project resolves a template that exists only on the server',async t=>{
 const seen=[];
 const serverTemplate={id:'crm-server',name:'CRM сервер',hint:'h',lead:'l',kind:'board',icon:'agents',popular:true,questions:[{id:'q',text:'Кто?',short:'Кто',placeholder:''}],prompt:'Сделай CRM'};
 const h=await fixture(t,{options:{loadTemplates:async()=>([serverTemplate]),createProjectFromTemplate:async payload=>seen.push(payload)}});
 const created=await h.request('create-project',{name:serverTemplate.name,template:serverTemplate.id});
 assert.equal(created.status,200);
 assert.equal(created.data.template.id,'crm-server');
 assert.equal(seen.length,1);
 // Неизвестный id по-прежнему отклоняется.
 assert.equal((await h.request('create-project',{name:'Нет',template:'missing'})).status,400);
});
test('create-project with a template returns the brief and records the template',async t=>{
 const seen=[];
 const h=await fixture(t,{options:{createProjectFromTemplate:async payload=>seen.push(payload)}});
 const created=await h.request('create-project',{name:'CRM-система',template:'crm'});
 assert.equal(created.status,200);
 assert.equal(created.data.template.id,'crm');
 // Встроенный шаблон-интервью: готовых вопросов нет, их подбирает модель,
 // а инструкция разработчику лежит целиком в prompt.
 assert.equal(created.data.template.interview,true);
 assert.deepEqual(created.data.template.questions,[]);
 // Промпт в браузер не отправляется: он уже пришёл в /api/templates.
 assert.equal(created.data.template.prompt,undefined);
 assert.equal(seen.length,1);
 assert.equal(typeof seen[0].cwd,'string');
});
test('бриф подбирает вопросы моделью и собирает задачу без чата',async t=>{
 const inputs=[];
 const h=await fixture(t,{options:{
  generateBrief:async(input)=>{inputs.push(input);return JSON.stringify({status:'questions',note:'Уточню',questions:[{id:'who',text:'Кто пользуется?',type:'single',options:['только я','мастера']}]});},
 }});
 const plan=await h.request('brief',{description:'CRM для СТО',answers:[],round:0});
 assert.equal(plan.status,200);
 assert.equal(plan.data.status,'questions');
 assert.equal(plan.data.questions[0].id,'who');
 assert.deepEqual(plan.data.questions[0].options,['только я','мастера']);
 assert.match(inputs[0],/CRM для СТО/,'описание ушло в модель');
 // Готовый текст задачи: инструкция шаблона плюс описание и ответы.
 const built=await h.request('brief-prompt',{template:'crm',description:'CRM для СТО',answers:[{id:'who',text:'Кто пользуется?',value:'только я'}]});
 assert.equal(built.status,200);
 assert.match(built.data.text,/# Что уже известно о задаче/);
 assert.match(built.data.text,/CRM для СТО/);
 assert.match(built.data.text,/1\. Кто пользуется\? — только я/);
 assert.ok(built.data.text.trimEnd().endsWith('Начинай работу.'));
});
test('повторный вопрос из второго круга отбрасывается, а список заданных уходит модели',async t=>{
 const inputs=[];
 const h=await fixture(t,{options:{generateBrief:async(input)=>{inputs.push(input);
  return JSON.stringify({status:'questions',questions:[
   {id:'who',text:'Кто пользуется?',type:'single',options:['я','мастера']},
   {id:'stages',text:'Какие этапы у сделки?',type:'text'},
  ]});}}});
 const res=await h.request('brief',{description:'CRM',answers:[{id:'who',text:'Кто пользуется?',value:'я'}],asked:['Кто пользуется?'],round:1});
 assert.equal(res.status,200);
 // Тот же вопрос второй раз не показываем.
 assert.deepEqual(res.data.questions.map(q=>q.id),['stages']);
 assert.match(inputs[0],/не повторяй их/);
 assert.match(inputs[0],/Кто пользуется\?/);
 // Если после отсева ничего не осталось — опрос считается законченным.
 const done=await fixture(t,{options:{generateBrief:async()=>JSON.stringify({status:'questions',questions:[{id:'who',text:'Кто пользуется?',type:'text'}]})}});
 const empty=await done.request('brief',{description:'CRM',asked:['Кто пользуется?'],round:1});
 assert.equal(empty.data.status,'ready');
 assert.deepEqual(empty.data.questions,[]);
});
test('бриф без описания и без модели отвечает понятной ошибкой',async t=>{
 const none=await fixture(t,{options:{generateBrief:undefined}});
 const res=await none.request('brief',{description:'CRM'});
 assert.equal(res.status,400);
 assert.match(res.data.error,/Подбор вопросов недоступен/);
 const h=await fixture(t,{options:{generateBrief:async()=>'{}'}});
 const empty=await h.request('brief',{description:'',answers:[]});
 assert.equal(empty.status,400);
 assert.match(empty.data.error,/Опишите задачу/);
 // Пустой ответ модели — это «вопросов больше нет», а не ошибка.
 const ready=await h.request('brief',{description:'CRM'});
 assert.equal(ready.status,200);
 assert.equal(ready.data.status,'ready');
});
test('create-project rejects an unknown template before creating a folder',async t=>{
 const h=await fixture(t);
 const res=await h.request('create-project',{name:'Что-то',template:'no-such'});
 assert.equal(res.status,400);
 assert.match(res.data.error,/Шаблон не найден/);
});
test('public messages expose model thinking separately and keep hostile strings as data',()=>{
 const message=publicMessage({role:'assistant',content:[{type:'thinking',thinking:'hidden'},{type:'text',text:'<script>alert(1)</script>'}]});assert.equal(message.text,'<script>alert(1)</script>');assert.equal(message.thinking,'hidden');
});

test('unchanged model avoids redundant RPC; explicit choice is persisted',async t=>{
 const saved=[];const h=await fixture(t,{options:{getPreferredModel:()=>({id:'test',provider:'local',name:'Тест'}),onModelSelected:m=>saved.push(m)}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 assert.equal(h.calls.filter(c=>c.type==='set_model').length,0);
 const state=await h.state();await h.request('model',{chat:state.active.id,id:'test',provider:'local'});
 assert.equal(saved[0].id,'test');await h.request('new-chat',{project:p.id});
 assert.equal(h.calls.filter(c=>c.type==='set_model').length,1);
});
test('exit rejects an active host and calls shutdown only after disposal',async t=>{
 let idle=false,exit;const exited=new Promise(resolve=>exit=resolve);
 const h=await fixture(t,{options:{canExit:()=>idle,onExit:()=>exit()}});
 assert.equal((await h.request('close',{})).status,400);assert.equal(h.web.closed,false);
 idle=true;assert.equal((await h.request('close',{})).status,200);await exited;assert.equal(h.web.closed,true);
});
test('tool results and streamed drafts survive an empty final snapshot',async t=>{
 const h=await fixture(t),p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 h.emit({type:'message_start',message:{role:'assistant',content:[]}});
 h.emit({type:'message_update',assistantMessageEvent:{type:'thinking_delta',delta:'Проверю файлы'}});
 h.emit({type:'message_update',assistantMessageEvent:{type:'text_delta',delta:'Часть ответа'}});
 h.emit({type:'tool_execution_start',toolCallId:'x',toolName:'write',args:{path:'index.html'}});
 h.emit({type:'tool_execution_end',toolCallId:'x',toolName:'write',isError:true,result:{content:[{type:'text',text:'Ошибка записи'}]}});
 h.emit({type:'message_end',message:{role:'assistant',content:[],stopReason:'error',errorMessage:'Router error'}});
 assert.equal((await h.state()).error,null);h.emit({type:'agent_settled'});
 const state=await h.state(),last=state.messages.at(-1);assert.equal(last.text,'Часть ответа');assert.equal(last.thinking,'Проверю файлы');assert.equal(last.tools[0].status,'error');assert.equal(last.tools[0].output,'Ошибка записи');assert.equal(state.error,'Router error');
});

test('transient connection errors stay hidden through retry and disappear after success',async t=>{
 const h=await fixture(t),p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 h.emit({type:'agent_start'});h.emit({type:'message_start',message:{role:'assistant',content:[]}});
 h.emit({type:'message_end',message:{role:'assistant',content:[],errorMessage:'Connection failed',stopReason:'error'}});
 assert.equal((await h.state()).error,null);
 h.emit({type:'auto_retry_start',attempt:1,maxAttempts:3});assert.equal((await h.state()).busy,true);
 h.emit({type:'message_start',message:{role:'assistant',content:[]}});
 h.emit({type:'message_end',message:{role:'assistant',content:'Готово',stopReason:'stop'}});
 h.emit({type:'agent_settled'});assert.equal((await h.state()).error,null);assert.equal((await h.state()).busy,false);
});

test('folder dialog cancellation is harmless; selected folder is attached without creating chats',async t=>{
 let selected,attached;const project={name:'Existing',cwd:process.cwd()};
 const h=await fixture(t,{options:{pickProjectFolder:async()=>selected,projects:{list:()=>attached?[project]:[],isProject:()=>true,markOpened(){},attach:path=>{attached=path;return project;}}}});
 const cancel=await h.request('attach-project',{});assert.equal(cancel.data.cancelled,true);assert.equal(attached,undefined);
 selected=project.cwd;const result=await h.request('attach-project',{});assert.equal(result.status,200);assert.equal(attached,selected);assert.equal(result.data.projects[0].name,'Existing');assert.equal(h.calls.length,0);
});

test('web folder browser lists directories and attach-project accepts an explicit path',async t=>{
 const h=await fixture(t);
 const home=await h.request('browse-folders');
 assert.equal(home.status,200);assert.ok(home.data.entries.length>=0);assert.ok(home.data.path);
 const sub=await h.request('browse-folders?path='+encodeURIComponent(home.data.path));
 assert.equal(sub.status,200);
 const attached=await h.request('attach-project',{path:home.data.path});
 assert.equal(attached.status,200);assert.ok(attached.data.project);
});

test('bundled router preview crosses RPC independently of model text and resets between requests',async t=>{
 const h=await fixture(t),p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 h.emit({type:'agent_start'});h.emit({type:'friendly_router_progress',progress:{state:'generating',preview:'Подготовка',quota:123,available:877}});
 assert.equal((await h.state()).routerProgress.preview,'Подготовка');
 h.emit({type:'friendly_router_progress',progress:{state:'retrying',preview:'Новый фрагмент',quota:0}});assert.equal((await h.state()).routerProgress.preview,'Новый фрагмент');
 h.emit({type:'agent_start'});assert.equal((await h.state()).routerProgress,null);
});


test('subagent snapshots reach the web state',async t=>{
 const h=await fixture(t),p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const base={id:'a',agent:'scout',task:'Разведка',status:'running',items:[],usage:{},startedAt:1};
 h.emit({type:'friendly_subagents',subagents:[base,{...base,id:'b',status:'done',output:'Готово'}]});
 const live=await h.state();assert.equal(live.subagents.length,2);assert.equal(live.subagents[1].output,'Готово');
 h.emit({type:'process_error',message:'Процесс упал'});
 const after=await h.state();assert.equal(after.subagents[0].status,'running');assert.equal(after.subagents[0].current,undefined);
});

test('web entry and its local module dependencies are served as JavaScript',async t=>{
 const h=await fixture(t),queue=['/app.js'],seen=new Set();
 while(queue.length){
  const path=queue.shift();if(seen.has(path))continue;seen.add(path);
  const res=await fetch(h.web.origin+path);
  assert.equal(res.status,200,path);assert.match(res.headers.get('content-type'),/javascript/,path);
  const code=await res.text();assert.ok(code.length>0,path);
  for(const match of code.matchAll(/(?:from\s*|import\s*)['"](\.[^'"]+)['"]/g))queue.push(new URL(match[1],h.web.origin+path).pathname);
 }
 assert.ok(seen.has('/message-versions.js'));
});

test('messages sent while the agent runs are queued as follow-ups',async t=>{
 const h=await fixture(t),p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const state=await h.state();
 assert.equal((await h.request('prompt',{chat:state.active.id,text:'Первый'})).status,200);
 assert.equal((await h.state()).busy,true);
 const queued=await h.request('prompt',{chat:state.active.id,text:'После ответа'});
 assert.equal(queued.status,200);assert.equal(queued.data.queued,true);
 const payload=h.calls.filter(c=>c.type==='prompt').at(-1);
 assert.equal(payload.data.message,'После ответа');assert.equal(payload.data.streamingBehavior,'followUp');
 h.emit({type:'queue_update',steering:[],followUp:['После ответа']});
 assert.deepEqual((await h.state()).queue.followUp,['После ответа']);
 h.emit({type:'queue_update',steering:[],followUp:[]});
 assert.deepEqual((await h.state()).queue.followUp,[]);
});

function customRpc(handler){
 return options=>{
  const emit=options.onEvent;
  return {
   request:async(type,data={})=>handler({type,data,emit}),
   respond(){},
   dispose:async()=>{},
  };
 };
}

test('clear-queue returns pending texts and empties the visible queue',async t=>{
 let emit;
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,emit:onEvent})=>{
  emit=onEvent;
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:true};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  if(type==='clear_queue')return{followUp:['Очередь'],steering:[]};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const state=await h.state();
 emit({type:'agent_start'});emit({type:'queue_update',steering:[],followUp:['Очередь']});
 const cleared=await h.request('clear-queue',{chat:state.active.id});
 assert.equal(cleared.status,200);assert.deepEqual(cleared.data.followUp,['Очередь']);
 assert.deepEqual((await h.state()).queue.followUp,[]);
});

test('forking the first user message creates a real empty chat and sends the edited text',async t=>{
 const calls=[];
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,data,emit})=>{
  calls.push({type,data});
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false,sessionFile:'/test/new.jsonl'};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='get_fork_messages')return{messages:[{entryId:'entry-1',text:'Привет'}]};
  if(type==='fork')return{};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  if(type==='clear_queue')return{steering:[],followUp:[]};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const before=await h.state();
 const result=await h.request('fork',{chat:before.active.id,index:0,text:'Исправлено'});
 assert.equal(result.status,200);
 assert.equal(calls.some(c=>c.type==='fork'),false);
 assert.equal(calls.find(c=>c.type==='prompt').data.message,'Исправлено');
 assert.match(result.data.active.name,/Чат/);
 assert.equal(result.data.busy,true);
});

test('forking a later user message asks pi to create a branched session',async t=>{
 const calls=[];
 const conversation=[
  {role:'user',content:[{type:'text',text:'Первый'}],timestamp:1},
  {role:'assistant',content:[{type:'text',text:'Ответ'}],timestamp:2,stopReason:'stop'},
  {role:'user',content:[{type:'text',text:'Второй'}],timestamp:3},
 ];
 const h=await fixture(t,{options:{
  readSession:()=>conversation,
  makeRpc:customRpc(({type,data,emit})=>{
   calls.push({type,data});
   if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false,sessionFile:'/test/branch.jsonl'};
   if(type==='get_messages')return{messages:conversation};
   if(type==='get_fork_messages')return{messages:[{entryId:'entry-1',text:'Первый'},{entryId:'entry-2',text:'Второй'}]};
   if(type==='fork')return{};
   if(type==='prompt'){emit({type:'agent_start'});return{};}
   if(type==='clear_queue')return{steering:[],followUp:[]};
   return{};
  })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const before=await h.state();
 const result=await h.request('fork',{chat:before.active.id,index:2,text:'Исправлено'});
 assert.equal(result.status,200);
 assert.equal(calls.find(c=>c.type==='fork').data.entryId,'entry-2');
 assert.equal(calls.find(c=>c.type==='prompt').data.message,'Исправлено');
 assert.match(result.data.active.name,/Чат/);
 assert.equal(result.data.busy,true);
});

const tick=()=>new Promise(resolve=>setTimeout(resolve,30));

test('the first prompt gives a new chat a clean AI title',async t=>{
 const seen=[];
 const h=await fixture(t,{options:{
  readSession:()=>[],messages:[],
  generateTitle:async(text,signal)=>{seen.push({text,signal});return '```\nНазвание: Сайт пекарни.\n```';},
 }});
 const p=(await h.request('catalog')).data.projects[0];
 const created=await h.request('new-chat',{project:p.id});
 const chat=created.data.active.id;
 assert.equal((await h.request('prompt',{chat,text:'Сделай сайт пекарни'})).status,200);
 await tick();
 assert.equal(seen.length,1);assert.equal(seen[0].text,'Сделай сайт пекарни');
 const state=await h.state();
 assert.equal(state.active.name,'Сайт пекарни');assert.equal(state.active.named,true);
 assert.ok(h.calls.some(c=>c.type==='set_session_name'&&c.data.name==='Сайт пекарни'));
});

test('a refused or broken title falls back to the first message',async t=>{
 for(const generateTitle of [
  async()=>'Извините, я не могу придумать название',
  async()=>{throw new Error('router down');},
  async()=>'https://example.com',
 ]){
  const h=await fixture(t,{options:{readSession:()=>[],messages:[],generateTitle}});
  const p=(await h.request('catalog')).data.projects[0];
  const created=await h.request('new-chat',{project:p.id});
  await h.request('prompt',{chat:created.data.active.id,text:'Сделай сайт пекарни'});
  await tick();
  const state=await h.state();
  assert.equal(state.active.name,'Сделай сайт пекарни');assert.equal(state.active.named,true);
  await h.web.close();
 }
});

test('slash commands do not trigger a title',async t=>{
 const seen=[];
 const h=await fixture(t,{options:{readSession:()=>[],messages:[],generateTitle:async text=>{seen.push(text);return 'Не должно использоваться';}}});
 const p=(await h.request('catalog')).data.projects[0];
 const created=await h.request('new-chat',{project:p.id});
 await h.request('prompt',{chat:created.data.active.id,text:'/help'});
 await tick();
 assert.deepEqual(seen,[]);
 const state=await h.state();
 assert.equal(state.active.name,'Новый чат');assert.equal(state.active.named,false);
});

test('an explicitly named chat keeps its name',async t=>{
 const seen=[];
 const sessions=[{cwd:process.cwd(),path:'/test/named.jsonl',name:'Уже назван',firstMessage:'Привет',modified:new Date().toISOString(),messageCount:2}];
 const h=await fixture(t,{options:{listSessions:async()=>sessions,generateTitle:async text=>{seen.push(text);return 'Другое';}}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 await h.request('prompt',{chat:opened.data.active.id,text:'Измени что-нибудь'});
 await tick();
 assert.deepEqual(seen,[]);
 assert.equal((await h.state()).active.name,'Уже назван');
});

test('editing a queued message re-queues the whole queue in order',async t=>{
 const calls=[];
 let emit;
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,data,emit:onEvent})=>{
  emit=onEvent;
  calls.push({type,data});
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:true};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  if(type==='clear_queue')return{followUp:['one','two'],steering:[]};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const state=await h.state();
 emit({type:'agent_start'});emit({type:'queue_update',steering:[],followUp:['one','two']});
 const result=await h.request('edit-queue',{chat:state.active.id,index:1,text:'two edited'});
 assert.equal(result.status,200);
 assert.deepEqual(result.data.queue.followUp,['one','two edited']);
 const prompts=calls.filter(c=>c.type==='prompt').map(c=>c.data);
 assert.deepEqual(prompts,[{message:'one',streamingBehavior:'followUp'},{message:'two edited',streamingBehavior:'followUp'}]);
});

test('send-now interrupts the answer and sends the selected queued message first',async t=>{
 const calls=[];
 let emit;
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,data,emit:onEvent})=>{
  emit=onEvent;
  calls.push({type,data});
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:true};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  if(type==='clear_queue')return{followUp:['one','two','three'],steering:[]};
  if(type==='abort')return{};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const state=await h.state();
 emit({type:'agent_start'});emit({type:'queue_update',steering:[],followUp:['one','two','three']});
 const result=await h.request('send-now',{chat:state.active.id,index:1});
 assert.equal(result.status,200);
 assert.ok(calls.some(c=>c.type==='abort'));
 const prompts=calls.filter(c=>c.type==='prompt').map(c=>c.data);
 assert.deepEqual(prompts,[{message:'two'},{message:'one',streamingBehavior:'followUp'},{message:'three',streamingBehavior:'followUp'}]);
 assert.deepEqual(result.data.queue.followUp,['one','three']);
});

test('send-all interrupts the answer and sends the whole queue',async t=>{
 const calls=[];
 let emit;
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,data,emit:onEvent})=>{
  emit=onEvent;
  calls.push({type,data});
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:true};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='prompt'){emit({type:'agent_start'});return{};}
  if(type==='clear_queue')return{followUp:['one','two'],steering:[]};
  if(type==='abort')return{};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const state=await h.state();
 emit({type:'agent_start'});emit({type:'queue_update',steering:[],followUp:['one','two']});
 const result=await h.request('send-all',{chat:state.active.id});
 assert.equal(result.status,200);
 assert.ok(calls.some(c=>c.type==='abort'));
 const prompts=calls.filter(c=>c.type==='prompt').map(c=>c.data);
 assert.deepEqual(prompts,[{message:'one'},{message:'two',streamingBehavior:'followUp'}]);
 assert.deepEqual(result.data.queue.followUp,['two']);
});


test('deleting and archiving chats removes or moves their session files',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'pf-chats-'));
 const names=['one','two','three'];
 const files=names.map(name=>join(dir,name+'.jsonl'));
 for(const file of files)await writeFile(file,'{"type":"session"}\n');
 let sessions=files.map((path,index)=>({cwd:process.cwd(),path,name:names[index],modified:new Date(Date.now()+index).toISOString(),messageCount:0}));
 const exists=async file=>{try{await stat(file);return true;}catch{return false;}};
 const web=await startWebServer({
  projects:{list:()=>[{cwd:process.cwd(),name:'Проект'}],isProject:()=>true,markOpened(){},create(){throw Error('no')},createChat(){throw Error('no')},attach(){throw Error('no')}},
  listSessions:async()=>{const live=[];for(const session of sessions)if(await exists(session.path))live.push(session);return live;},
  readSession:()=>[{role:'user',content:'Привет'}],
  models:()=>[{id:'test',name:'Test',provider:'local'}],
  hostSession:()=>undefined,
  sessionDirFor:()=>dir,
  makeRpc:()=>({request:async(type)=>{if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false};if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};return{};},respond(){},dispose:async()=>{}}),
 });
 t.after(()=>web.close());
 const auth=await fetch(web.origin+'/api/auth',{method:'POST',body:JSON.stringify({token:web.url.split('#')[1]})});
 const cookie=auth.headers.get('set-cookie').split(';')[0];
 const request=async(path,data)=>{const response=await fetch(web.origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});return{status:response.status,data:await response.json()};};
 const id=file=>createHash('sha256').update(file).digest('hex').slice(0,24);
 const catalog=await request('catalog');
 assert.equal(catalog.data.projects[0].chats.length,3);
 const deletedId=catalog.data.projects[0].chats.find(chat=>chat.name==='two').id;
 assert.equal((await request('delete-chat',{chat:deletedId})).status,200);
 assert.equal(await exists(files[1]),false);
 assert.equal((await request('catalog')).data.projects[0].chats.length,2);
 const archivedId=(await request('catalog')).data.projects[0].chats.find(chat=>chat.name==='three').id;
 assert.equal((await request('archive-chat',{chat:archivedId})).status,200);
 assert.equal(await exists(files[2]),false);
 const archived=await readdir(join(dir,'archived'));
 assert.ok(archived.some(name=>name.includes('three')));
 const archivedList=await request('archived',{project:catalog.data.projects[0].id});
 assert.equal(archivedList.status,200);assert.equal(archivedList.data.chats.length,1);
 const restored=await request('restore-archived',{project:catalog.data.projects[0].id,id:archivedList.data.chats[0].id});
 assert.equal(restored.status,200);assert.equal(await exists(join(dir,'three.jsonl')),true);
 assert.equal((await request('archived',{project:catalog.data.projects[0].id})).data.chats.length,0);
 assert.equal((await request('catalog')).data.projects[0].chats.length,2);
 const activeId=(await request('catalog')).data.projects[0].chats[0].id;
 const opened=await request('open',{id:activeId});assert.equal(opened.status,200);
 const removed=await request('delete-chat',{chat:activeId});assert.equal(removed.status,200);
 assert.equal(removed.data.projects[0].chats.length,1);
 const state=await (async()=>{const res=await fetch(web.origin+'/api/events',{headers:{cookie}});const reader=res.body.getReader();const {value}=await reader.read();await reader.cancel();return JSON.parse(new TextDecoder().decode(value).split('data: ')[1].split('\n')[0]);})();
 assert.equal(state.active,null);
});

test('pick-attach returns native file paths without uploading them',async t=>{
 const files=[{name:'brief.txt',path:'C:\Users\User\brief.txt',size:42}];
 const h=await fixture(t,{options:{pickChatFiles:async()=>files}});
 const result=await h.request('pick-attach',{});
 assert.equal(result.status,200);
 assert.deepEqual(result.data.files,files);
 assert.equal(h.calls.length,0);
});

test('drop-attach stores dropped files outside the project and returns paths',async t=>{
 const dropDir=await mkdtemp(join(tmpdir(),'pf-drop-'));
 t.after(()=>rm(dropDir,{recursive:true,force:true}));
 const h=await fixture(t,{options:{dropDir}});const p=(await h.request('catalog')).data.projects[0];const opened=await h.request('open',{id:p.chats[0].id});
 const content=Buffer.from('hello drop').toString('base64');
 const result=await h.request('drop-attach',{files:[{name:'test.txt',content}]});
 assert.equal(result.status,200);assert.equal(result.data.files.length,1);
 const file=result.data.files[0];
 assert.equal(file.name,'test.txt');assert.equal(file.size,10);
 assert.equal(await readFile(file.path,'utf8'),'hello drop');
 assert.equal(file.path.startsWith(dropDir),true);
});

test('history returns session messages without starting pi',async t=>{
 const h=await fixture(t);
 const p=(await h.request('catalog')).data.projects[0];
 const result=await h.request('history',{chat:p.chats[0].id});
 assert.equal(result.status,200);
 assert.equal(result.data.messages[0].text,'Привет');
 assert.equal(h.calls.length,0);
});

test('image endpoints list, serve, generate and delete project images',async t=>{
 const cwd=await mkdtemp(join(tmpdir(),'pf-image-project-'));
 t.after(()=>rm(cwd,{recursive:true,force:true}));
 const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aRZkAAAAASUVORK5CYII=','base64');
 await (await import('node:fs/promises')).mkdir(join(cwd,'generated','chat-1'),{recursive:true});
 await writeFile(join(cwd,'generated','chat-1','pic.png'),png);
 const record={id:'pic-1',path:'generated/chat-1/pic.png',file:'generated/chat-1/pic.png',name:'pic.png',width:1,height:1,format:'png',prompt:'круг',size:'1024x1024',source:null,createdAt:new Date().toISOString(),chatId:'chat-1'};
 await writeFile(join(cwd,'generated','chat-1','pic.json'),JSON.stringify(record));
 const sessions=[{id:'chat-1',cwd,path:join(cwd,'chat.jsonl'),name:'Чат с картинкой',modified:new Date().toISOString(),messageCount:1,firstMessage:'Привет'}];
 const generated=[];
 const web=await startWebServer({
  projects:{list:()=>[{cwd,name:'Проект'}],isProject:()=>true,markOpened(){},create(){throw Error('no')},createChat(){throw Error('no')},attach(){throw Error('no')}},
  listSessions:async()=>sessions,readSession:()=>[{role:'user',content:'Привет'}],
  models:()=>[{id:'test',name:'Test',provider:'local'}],hostSession:()=>undefined,
  sessionDirFor:()=>cwd,
  generateImage:async(options)=>{generated.push(options);return{details:{image:{...record,id:'pic-2',path:'generated/chat-1/pic-2.png'},images:[{...record,id:'pic-2',path:'generated/chat-1/pic-2.png'}]}};},
  makeRpc:()=>({request:async(type)=>{if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false,sessionId:'chat-1',sessionFile:join(cwd,'chat.jsonl')};if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};return{};},respond(){},dispose:async()=>{}}),
 });
 t.after(()=>web.close());
 const auth=await fetch(web.origin+'/api/auth',{method:'POST',body:JSON.stringify({token:web.url.split('#')[1]})});
 const cookie=auth.headers.get('set-cookie').split(';')[0];
 const request=async(path,data)=>{const response=await fetch(web.origin+'/api/'+path,{method:data===undefined?'GET':'POST',headers:{cookie,'Content-Type':'application/json'},body:data===undefined?undefined:JSON.stringify(data)});const type=response.headers.get('content-type')||'';return{status:response.status,data:type.includes('json')?await response.json():Buffer.from(await response.arrayBuffer())};};
 const project=(await request('catalog')).data.projects[0];
 const list=await request('images',{project:project.id});assert.equal(list.status,200);assert.equal(list.data.images.length,1);assert.equal(list.data.images[0].chatName,'Чат с картинкой');
 const served=await request('image?project='+encodeURIComponent(project.id)+'&path='+encodeURIComponent(record.path));assert.equal(served.status,200);assert.deepEqual(served.data,png);
 const opened=await request('open',{id:project.chats[0].id});assert.equal(opened.status,200);
 const uploaded=await request('image-source',{name:'ref.png',content:png.toString('base64')});assert.equal(uploaded.status,200);assert.match(uploaded.data.path,/^generated[\/]_sources[\/].+\.png$/);assert.equal(uploaded.data.name,'ref.png');
 const sourceBytes=await readFile(join(cwd,uploaded.data.path));assert.deepEqual(sourceBytes,png);
 const listAfterSource=await request('images',{project:project.id});assert.equal(listAfterSource.data.images.length,1);
 const made=await request('image-generate',{prompt:'сделай круг',size:'1024x1024'});assert.equal(made.status,200);assert.equal(generated[0].sessionId,'chat-1');assert.equal(generated[0].size,'1024x1024');assert.equal(made.data.image.id,'pic-2');
 const alias=await request('image/generate',{prompt:'алиас',size:'1024x1024',sources:['generated/_sources/ref.png']});assert.equal(alias.status,200);assert.equal(generated[1].sessionId,'chat-1');assert.deepEqual(generated[1].sources,['generated/_sources/ref.png']);
 const removed=await request('image-delete',{project:project.id,path:record.path});assert.equal(removed.status,200);
 const after=await request('images',{project:project.id});assert.equal(after.data.images.length,0);
});

test('reload survives a slow bootstrap, closing only the final tab exits Pi once', async t => {
 const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
 const first = crypto.randomUUID(), second = crypto.randomUUID(), reloaded = crypto.randomUUID();
 let exits = 0;
 const h = await fixture(t,{options:{tabCloseGraceMs:60,disconnectGraceMs:1500,onExit:()=>{exits++;}}});
 const connect = async id => {
  const res = await fetch(h.web.origin+'/api/events?tab='+id,{headers:{cookie:h.cookie}});
  const reader = res.body.getReader(); await reader.read(); return reader;
 };
 const a = await connect(first);
 const b = await connect(second);
 await h.request('tab-left',{tab:first}); await a.cancel(); await delay(100);
 assert.equal(exits,0);
 await fetch(h.web.origin+'/',{headers:{cookie:h.cookie,'Sec-Fetch-Dest':'document'}});
 await h.request('tab-left',{tab:second}); await b.cancel();
 await delay(120); assert.equal(exits,0);
 const c = await connect(reloaded);
 await h.request('tab-left',{tab:second}); await delay(110);
 assert.equal(h.web.closed,false);
 const unauthorized=await fetch(h.web.origin+'/api/tab-left',{method:'POST',body:JSON.stringify({tab:reloaded})});
 assert.equal(unauthorized.status,401);
 await h.request('tab-left',{tab:reloaded}); await c.cancel(); await delay(120);
 assert.equal(exits,1); assert.equal(h.web.closed,true);
});

test('lost browser transport can reconnect, and abrupt last-tab disconnect eventually exits', async t => {
 const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
 let exits = 0;
 const h = await fixture(t,{options:{tabCloseGraceMs:30,disconnectGraceMs:160,onExit:()=>{exits++;}}});
 const url=h.web.origin+'/api/events?tab='+crypto.randomUUID();
 const stream=async()=>{const r=await fetch(url,{headers:{cookie:h.cookie}});const reader=r.body.getReader();await reader.read();return reader;};
 const first=await stream();await first.cancel();await delay(45);
 const next=await stream();await delay(220);assert.equal(exits,0);
 await next.cancel();await delay(230);assert.equal(exits,1);
});

test('automatic compaction is shown, refreshes history and does not resurrect old messages',async t=>{
 const h=await fixture(t,{options:{messages:[{role:'user',content:'Старое сообщение'},{role:'assistant',content:'Старый ответ'}]}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 h.emit({type:'agent_start'});
 h.emit({type:'compaction_start',reason:'threshold'});
 let live=await h.state();
 assert.equal(live.compacting.reason,'threshold');
 assert.match(live.notice,/сжимаю историю/i);
 h.emit({type:'compaction_end',reason:'threshold',result:{tokensBefore:120000,estimatedTokensAfter:25000}});
 await new Promise(resolve=>setTimeout(resolve,20));
 live=await h.state();
 assert.equal(live.compacting,null);
 assert.match(live.notice,/120\s000/);
 assert.match(live.notice,/25\s000/);
 assert.ok(h.calls.some(call=>call.type==='get_messages'));
});

test('failed compaction explains itself without reporting a model error',async t=>{
 const h=await fixture(t);const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 h.emit({type:'compaction_start',reason:'overflow'});
 assert.match((await h.state()).notice,/переполнился/i);
 h.emit({type:'compaction_end',reason:'overflow',aborted:false,errorMessage:'quota exceeded'});
 const live=await h.state();
 assert.equal(live.compacting,null);
 assert.match(live.notice,/Не удалось сжать историю/);
 assert.equal(live.error,null);
});

test('manual compact action goes through pi and reports the saved tokens',async t=>{
 const h=await fixture(t,{options:{messages:[{role:'user',content:'Привет'},{role:'assistant',content:'Здравствуйте'}]}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 const live=await h.state();
 const result=await h.request('compact',{chat:live.active.id});
 assert.equal(result.status,200);
 assert.ok(h.calls.some(call=>call.type==='compact'));
});

test('compaction refreshes history at the end of the run and never resurrects old messages',async t=>{
 let emit,compacted=false;
 const h=await fixture(t,{options:{
  messages:[{role:'user',content:'Старое'},{role:'assistant',content:'Старый ответ'}],
  makeRpc:customRpc(({type,emit:onEvent})=>{
   emit=onEvent;
   if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false};
   if(type==='get_messages')return{messages:compacted
    ?[{role:'compactionSummary',summary:'## Итог',tokensBefore:1000,timestamp:3},{role:'user',content:'Новое'}]
    :[{role:'user',content:'Старое'},{role:'assistant',content:'Старый ответ'}]};
   return{};
  }),
 }});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 emit({type:'agent_start'});emit({type:'compaction_start',reason:'threshold'});
 compacted=true;
 emit({type:'compaction_end',reason:'threshold',result:{tokensBefore:1000,estimatedTokensAfter:100}});
 let live=await h.state();
 assert.ok(live.messages.some((message)=>message.text==='Старое'));
 emit({type:'agent_end'});
 await new Promise(resolve=>setTimeout(resolve,30));
 live=await h.state();
 assert.equal(live.messages[0].role,'summary');
 assert.equal(live.messages[0].text,'## Итог');
 assert.equal(live.messages[0].tokensBefore,1000);
 assert.ok(!live.messages.some((message)=>message.text==='Старый ответ'));
});

test('падение процесса pi помечает сессию и восстанавливается одной командой',async t=>{
 let emit,alive=true;
 const h=await fixture(t,{options:{makeRpc:customRpc(({type,emit:onEvent})=>{
  emit=onEvent;
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 assert.equal(opened.status,200);
 assert.equal((await h.state()).sessionFailed,false);
 // Дочерний процесс pi завершился.
 emit({type:'process_error',message:'pi завершился (1). Откройте чат повторно.'});
 let live=await h.state();
 assert.equal(live.sessionFailed,true);
 assert.match(live.error,/pi завершился/);
 // Восстановление переоткрывает тот же чат, история остаётся.
 const restored=await h.request('resume-session',{chat:opened.data.active.id});
 assert.equal(restored.status,200);
 assert.equal(restored.data.active.id,opened.data.active.id);
 live=await h.state();
 assert.equal(live.sessionFailed,false);
 assert.equal(live.error,null);
 assert.equal(live.ready,true);
 assert.ok(live.messages.some(message=>message.text==='Привет'));
});

test('нехватка средств помечает баланс и обновляет счёт',async t=>{
 let emit,refreshed=0;
 const h=await fixture(t,{options:{
  billing:{snapshot:()=>({access:'ready',account:{available:100}}),subscribe:()=>()=>{},refresh:async()=>{refreshed+=1;return{access:'empty'};}},
  makeRpc:customRpc(({type,emit:onEvent})=>{
   emit=onEvent;
   if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false};
   if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
   if(type==='prompt')return{};
   return{};
  }),
 }});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 const sent=await h.request('prompt',{chat:opened.data.active.id,text:'Привет'});
 assert.equal(sent.status,200);
 emit({type:'agent_start'});
 emit({type:'auto_retry_end',success:false,finalError:'insufficient_user_quota: 您的可用额度不足'});
 const live=await h.state();
 assert.equal(live.billingIssue,true);
 assert.match(live.error,/insufficient_user_quota/);
 assert.ok(refreshed>0,'баланс перечитан, чтобы показать актуальный остаток');
});

test('context window usage is exposed to the sidebar',async t=>{
 const h=await fixture(t,{options:{makeRpc:customRpc(({type})=>{
  if(type==='get_state')return{model:{id:'test',provider:'local'},isStreaming:false};
  if(type==='get_messages')return{messages:[{role:'user',content:'Привет'}]};
  if(type==='get_session_stats')return{contextUsage:{tokens:25000,contextWindow:100000,percent:25}};
  return{};
 })}});
 const p=(await h.request('catalog')).data.projects[0];await h.request('open',{id:p.chats[0].id});
 await new Promise(resolve=>setTimeout(resolve,20));
 const live=await h.state();
 assert.deepEqual(live.contextUsage,{tokens:25000,contextWindow:100000,percent:25});
});

test('brand icons, chrome helpers and the completion sound are served locally',async t=>{
 const h=await fixture(t);
 const assets=[
  ['/ai-diy.png','image/png'],
  ['/chrome.js','text/javascript'],
  ['/work-path.js','text/javascript'],
  ['/work-path.css','text/css'],
  ['/sounds/done.mp3','audio/mpeg'],
 ];
 for(const [path,type] of assets){
  const response=await fetch(h.web.origin+path);
  assert.equal(response.status,200,path);
  assert.match(response.headers.get('content-type')||'',new RegExp(type.replace('/','\/')),path);
  assert.ok((await response.arrayBuffer()).byteLength>0,path);
 }
});
test('a chat too big for one RPC frame opens from the session file',async t=>{
 const conversation=[{role:'user',content:'Привет'},{role:'assistant',content:'Очень длинная история'}];
 const makeRpc=()=>({request:async type=>{
  if(type==='get_state')return{model:{id:'test',provider:'local'}};
  if(type==='get_messages')throw new Error('Ответ pi слишком большой (больше 256 МБ).');
 },respond(){},dispose:async()=>{}});
 const h=await fixture(t,{options:{messages:conversation,makeRpc}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 assert.equal(opened.status,200);
 assert.equal(opened.data.error,null);
 assert.equal(opened.data.ready,true);
 assert.equal(opened.data.messages.length,2);
 assert.equal(opened.data.messages[1].text,'Очень длинная история');
 const state=await h.state();
 assert.equal(state.error,null);
 assert.equal(state.ready,true);
 assert.equal(state.messages[1].text,'Очень длинная история');
});
test('a huge chat is read from the session file instead of a giant RPC frame',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'pf-big-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'big.jsonl');
 await writeFile(path,'x'.repeat(5*1024*1024));
 const conversation=[{role:'user',content:'Привет'},{role:'assistant',content:'Длинная история'}];
 const h=await fixture(t,{options:{sessionList:[{cwd:process.cwd(),path,firstMessage:'Привет',modified:new Date().toISOString(),messageCount:2}],readSession:()=>conversation}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 assert.equal(opened.status,200);
 assert.equal(opened.data.messages.length,2);
 assert.equal(opened.data.messages[1].text,'Длинная история');
 assert.equal(h.calls.filter(c=>c.type==='get_messages').length,0);
});
test('a long chat is sent as a window and older pages load on demand',async t=>{
 const conversation=Array.from({length:120},(_,i)=>({role:i%2?'assistant':'user',content:`Сообщение ${i}`}));
 const h=await fixture(t,{options:{messages:conversation}});
 const p=(await h.request('catalog')).data.projects[0];
 const opened=await h.request('open',{id:p.chats[0].id});
 assert.equal(opened.status,200);
 assert.equal(opened.data.messagesTotal,120);
 assert.equal(opened.data.messagesOffset,80);
 assert.equal(opened.data.messages.length,40);
 assert.equal(opened.data.messages[0].text,'Сообщение 80');
 const page=await h.request('history',{chat:p.chats[0].id,before:80,limit:40});
 assert.equal(page.status,200);
 assert.equal(page.data.offset,40);
 assert.equal(page.data.total,120);
 assert.equal(page.data.messages[0].text,'Сообщение 40');
 assert.equal(page.data.messages.at(-1).text,'Сообщение 79');
 const first=await h.request('history',{chat:p.chats[0].id,before:40,limit:40});
 assert.equal(first.data.offset,0);
 assert.equal(first.data.messages[0].text,'Сообщение 0');
 const empty=await h.request('history',{chat:p.chats[0].id,before:0,limit:40});
 assert.equal(empty.data.offset,0);
 assert.equal(empty.data.messages.length,0);
 // The fast path still returns the whole chat without starting pi.
 const all=await h.request('history',{chat:p.chats[0].id});
 assert.equal(all.data.offset,0);
 assert.equal(all.data.messages.length,120);
});
