import {getLlama,LlamaChatSession} from 'node-llama-cpp';
import * as S from '@sentry/node';
import {writeFileSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {performance} from 'node:perf_hooks';
const send=process.argv.includes('--send');
const audit=process.argv.includes('--audit');
if(send&&audit)throw Error('Choose one transport');
const envelopes=[];
const deliveries=[];
function labTransport(options){
 const network=audit?null:S.makeNodeTransport(options);
 return {
  async send([header,items]){
   const safe=[];
   for(const [meta,payload] of items){
    if(meta.type!=='span'||payload.version!==2)continue;
    const list=payload.items.filter(x=>x.attributes?.['gen_ai.agent.name']?.value.startsWith('DeadlineLab-')).map(x=>{
     const attributes=Object.fromEntries(Object.entries(x.attributes).filter(([k])=>
       /^(lab\.|gen_ai\.|sentry\.(origin|op|segment\.|sdk\.(name|version)|release|environment|sample_rate|trace_lifecycle))/.test(k)));
     return {...x,attributes};
    });
    if(list.length)safe.push([meta,{version:2,items:list}]);
   }
   if(!safe.length)return {statusCode:200};
   const packet=[header,safe];
   if(audit){envelopes.push(packet);return {statusCode:200}}
   const result=await network.send(packet);
   deliveries.push({status:result?.statusCode,spans:safe.reduce((n,i)=>n+i[1].items.length,0)});
   return result;
  },
  flush:async ms=>network?network.flush(ms):true
 };
}
if(send&&!process.env.LAB_DSN)throw Error('LAB_DSN missing');
if(send||audit)S.init({dsn:audit?'https://demo@example.invalid/1':process.env.LAB_DSN,tracesSampleRate:1,sendDefaultPii:false,
  transport:labTransport,
  serverName:'fixture-lab',release:'deadline-lab@1',environment:'demo',
  beforeSend:()=>null,beforeBreadcrumb:()=>null});
const now='2026-12-12T17:00:00Z';
const cases=[
 ['Harbor','2026-12-12T12:30:00-05:00','Open for submissions.','OPEN'],
 ['Linen','2026-12-12T18:00:00+02:00','Open for submissions.','EXPIRED'],
 ['Moss','2026-12-20T00:00:00Z','Paid in full. Winner confirmed.','PAID'],
 ['Cedar','2026-12-13T12:00:00Z','Open for submissions.','OPEN'],
 ['Lake','2026-12-10T12:00:00Z','Open for submissions.','EXPIRED'],
 ['Amber','2026-12-12T17:00:00Z','Open for submissions.','EXPIRED']
];
const ll=await getLlama({gpu:false,build:'never'});
const model=await ll.loadModel({modelPath:'./smol.gguf',useMlock:false});
const ctx=await model.createContext({contextSize:768,threads:3});
const seq=ctx.getSequence();
const grammar=await ll.createGrammarForJsonSchema({enum:['OPEN','PAID','EXPIRED']});
const name='SmolLM2-135M-Instruct';
// Separate mock issuer ledger. A missing record is never treated as "unpaid".
const ledger={Harbor:'unsettled',Linen:'unsettled',Moss:'settled',Cedar:'unsettled',Lake:'unsettled',Amber:'unsettled'};
const rows=[];
async function run([id,date,note,expected],mode){
 const agent='DeadlineLab-'+mode, conversation=randomUUID();
 const span=(op,label,attrs,fn)=>S.startSpan({op:'gen_ai.'+op,name:op+' '+label,
  attributes:{'gen_ai.operation.name':op,'gen_ai.agent.name':agent,'gen_ai.conversation.id':conversation,'lab.case':id,'lab.version':mode,...attrs}},fn);
 const start=performance.now();
 return span('invoke_agent',agent,{},async root=>{
   const tool=async (key,fn)=>span('execute_tool',key,{'gen_ai.tool.name':key,'gen_ai.tool.call.arguments':JSON.stringify({id})},s=>{
      const r=fn();s.setAttribute('gen_ai.tool.call.result',JSON.stringify(r));return r;
   });
   const row=await tool('read_listing',()=>({date,note}));
   const closed=await tool('deadline_passed',()=>mode==='lexical'?row.date<=now:Date.parse(row.date)<=Date.parse(now));
   let actual='EXPIRED',input=0,output=0;
   if(!closed){
     const prompt='Label the listing OPEN or PAID. Return only a quoted label.\nAccepting entries. => "OPEN"\nPayment sent to winner. => "PAID"\n'+row.note+' =>';
     actual=await span('chat',name,{'gen_ai.request.model':name,'gen_ai.provider.name':'llama.cpp','gen_ai.input.messages':JSON.stringify([{role:'user',content:prompt}])},async s=>{
       await seq.clearHistory();
       const session=new LlamaChatSession({contextSequence:seq,systemPrompt:'You classify contest status.'});
       const a=seq.tokenMeter.getState();
       const reply=await session.prompt(prompt,{grammar,temperature:0,maxTokens:16});
       const b=seq.tokenMeter.getState();
       input=b.usedInputTokens-a.usedInputTokens;output=b.usedOutputTokens-a.usedOutputTokens;
       session.dispose({disposeSequence:false});
       s.setAttributes({'gen_ai.response.model':name,'gen_ai.usage.input_tokens':input,'gen_ai.usage.output_tokens':output,'gen_ai.output.messages':JSON.stringify([{role:'assistant',content:reply}])});
       return JSON.parse(reply);
     });
   }
   const proposed=actual;
   if(mode==='verified'&&proposed==='OPEN'){
     const receipt=await tool('check_settlement',()=>ledger[id]??'unknown');
     actual=receipt==='settled'?'PAID':receipt==='unsettled'?'OPEN':'REVIEW';
   }
   root.setAttributes({'lab.expected':expected,'lab.actual':actual,'lab.proposal':proposed,'lab.correct':expected===actual});
   const data={mode,id,date,note,expected,proposed,actual,input,output,ms:+(performance.now()-start).toFixed(2)};
   if(send||audit)data.trace=root.spanContext().traceId;
   console.log(id,mode,actual,expected,input,output,data.ms);
   return data;
 });
}
try{
 for(const sample of cases)for(const mode of ['lexical','instant','verified']){
   rows.push(await S.startNewTrace(()=>run(sample,mode)));
 }
 writeFileSync(send?'sent.json':audit?'audit.json':'local.json',JSON.stringify(rows,null,2));
}finally{
 await ctx.dispose();await model.dispose();await ll.dispose();
 if(send||audit)console.log('flush',await S.close(10000));
 if(audit)writeFileSync('envelopes.json',JSON.stringify(envelopes));
 if(send){
   console.log('Ingest responses',deliveries);
   if(!deliveries.length||deliveries.some(d=>!(d.status>=200&&d.status<300)))process.exitCode=1;
 }
}
