// Local deterministic UI fixture, never connected to user models or files.
import {startWebServer} from './web-server.mjs';
import {normalizeRemoteTemplates} from './templates.mjs';
import {readFileSync} from 'node:fs';
// Шаблоны берём из того же файла, что лежит на сервере: превью показывает
// ровно то, что увидит человек, и не ходит в сеть.
const previewTemplates=normalizeRemoteTemplates(JSON.parse(readFileSync(new URL('./templates.json',import.meta.url),'utf8')).templates);
const cwd=process.cwd();let projects=[{name:'Сайт пекарни',cwd},{name:'Личный сайт',cwd:cwd+'/example'},{name:'Планы на отпуск',cwd:cwd+'/holiday'}];
const sessions=[{path:'/preview/1',cwd,name:'Главная страница',modified:new Date().toISOString(),messageCount:4},{path:'/preview/2',cwd,name:'Меню и контакты',modified:new Date().toISOString(),messageCount:2}];
let messages=[{role:'user',content:'Сделай главную страницу для моей пекарни'},{role:'assistant',content:[{type:'thinking',thinking:'Сначала проверю структуру страниц, затем добавлю стили и проверю результат.'},{type:'text',text:'Добавлю меню, фотографии и контакты. Вот что уже готово:'},{type:'toolCall',id:'a',name:'write',arguments:{path:'index.html'}},{type:'toolCall',id:'b',name:'write',arguments:{path:'styles.css'}}]},{role:'toolResult',toolCallId:'a',content:[{type:'text',text:'Файл index.html записан'}]},{role:'toolResult',toolCallId:'b',content:[{type:'text',text:'Файл styles.css записан'}]}];
// Вопросы брифа без модели: один блок с вариантами, как их присылает interview.md.
const previewBrief=()=>JSON.stringify({status:'questions',note:'Понял: заявки, клиенты и задачи',questions:[
 {id:'audience',text:'Кто будет пользоваться системой?',type:'single',options:['только я','я и менеджеры','вся команда'],placeholder:'',allowOther:true},
 {id:'objects',text:'С чем вы работаете?',type:'multi',options:['клиенты','заявки','сделки','задачи','оплаты'],placeholder:'',allowOther:true},
 {id:'stages',text:'Через что проходит заявка?',type:'single',options:['новая → в работе → готово','заявка → замер → ремонт → оплата','свой порядок'],placeholder:'',allowOther:true},
 {id:'start',text:'Что видно сразу после открытия?',type:'multi',options:['цифры за неделю','ближайшие задачи','заявки в работе'],placeholder:'',allowOther:true},
]});
const activeMessages=()=>messages;
const web=await startWebServer({projects:{list:()=>projects,isProject:()=>true,create:name=>{const p={name,cwd:cwd+'/'+name};projects.push(p);return p;},createChat:cwd=>{const path='/preview/'+(sessions.length+1);sessions.push({path,cwd,modified:new Date().toISOString()});messages=[];return path;}},listSessions:async()=>sessions,readSession:(session)=>sessions.some(item=>item.path===session?.path&&item.messageCount)?messages:[],models:()=>[{id:'deepseek-v4.1-flash',provider:'router',name:'DeepSeek V4.1 Flash'},{id:'kimi-k3',provider:'router',name:'Kimi K3'},{id:'test',provider:'test',name:'Тестовая модель'}],makeRpc:({onEvent})=>({request:async(type,data)=>{if(type==='get_state')return{model:{id:'deepseek-v4.1-flash',name:'DeepSeek V4.1 Flash',provider:'router'}};if(type==='get_messages')return{messages:activeMessages()};if(type==='prompt'){onEvent({type:'agent_start'});onEvent({type:'message_start',message:{role:'user',content:data.message}});onEvent({type:'message_start',message:{role:'assistant',content:[]}});setTimeout(()=>{onEvent({type:'message_update',assistantMessageEvent:{type:'text_delta',delta:'Это тестовый ответ для проверки интерфейса.'}});},200);setTimeout(()=>{messages.push({role:'user',content:data.message},{role:'assistant',content:'Это тестовый ответ для проверки интерфейса.'});onEvent({type:'agent_end'});onEvent({type:'agent_settled'});},600);}},dispose:async()=>{},respond(){}}),generateBrief:async()=>previewBrief(),loadTemplates:async()=>previewTemplates});
console.log(web.url);
process.on('SIGTERM',async()=>{await web.close();process.exit();});
