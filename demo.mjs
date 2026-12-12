import {readFileSync,writeFileSync} from 'node:fs';
import './check.mjs';
const read=name=>JSON.parse(readFileSync(name));
const spans=read('envelopes.json').flatMap(([,entries])=>entries.flatMap(([,data])=>data.items));
const data=read('audit.json').map(({trace,...row})=>({
 ...row, steps:spans.filter(s=>s.trace_id===trace&&!s.is_segment)
 .sort((a,b)=>a.start_timestamp-b.start_timestamp)
 .map(s=>({label:s.attributes['gen_ai.tool.name']?.value||'SmolLM2 135M',
   ms:+((s.end_timestamp-s.start_timestamp)*1000).toFixed(3),
   value:s.attributes['gen_ai.tool.call.result']?.value||row.proposed}))
}));
const template=readFileSync('template.html','utf8');
writeFileSync('index.html',template.replace('/*RUNS*/[]',()=>JSON.stringify(data).replaceAll('<','\\u003c')));
