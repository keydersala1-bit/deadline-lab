import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=f=>JSON.parse(readFileSync(f,'utf8'));
const packets=read('envelopes.json'), rows=read('audit.json');
assert.equal(rows.length,18);
const spans=packets.flatMap(([,items])=>items.flatMap(([,body])=>body.items));
assert.equal(new Set(rows.map(x=>x.trace)).size,18);
assert.equal(new Set(spans.map(s=>s.trace_id)).size,18);
const attr=(s,k)=>s.attributes[k]?.value;
for(const row of rows){
 const group=spans.filter(s=>s.trace_id===row.trace);
 const roots=group.filter(s=>s.is_segment);
 assert.equal(roots.length,1);
 const [root]=roots;
 assert.equal(attr(root,'lab.actual'),row.actual);
 assert.equal(attr(root,'lab.correct'),row.actual===row.expected);
 const expected=['read_listing','deadline_passed'];
 if(row.mode==='verified'&&row.proposed==='OPEN')expected.push('check_settlement');
 assert.deepEqual(group.map(s=>attr(s,'gen_ai.tool.name')).filter(Boolean).sort(),expected.sort());
 const calls=group.filter(s=>attr(s,'gen_ai.operation.name')==='chat');
 assert.equal(calls.length,Number(row.input>0));
 for(const chat of calls){
  assert.equal(attr(chat,'gen_ai.usage.input_tokens'),row.input);
  assert.equal(attr(chat,'gen_ai.usage.output_tokens'),row.output);
 }
 for(const s of group){
  if(s!==root)assert.equal(s.parent_span_id,root.span_id);
  assert.equal(attr(s,'gen_ai.conversation.id'),attr(root,'gen_ai.conversation.id'));
  assert.equal(attr(s,'lab.case'),row.id);
  assert.equal(s.status,'ok');
  for(const key of Object.keys(s.attributes))assert.match(key,/^(gen_ai|lab|sentry)\./);
 }
}
assert.doesNotMatch(JSON.stringify(packets),/OneDrive|\\Users\\|@gmail|device\.cpu|device\.memory|culture\.timezone/i);
for(const [mode,list] of Object.entries(Object.groupBy(rows,x=>x.mode))){
 console.log(mode,list.filter(x=>x.actual===x.expected).length,'correct out of',list.length);
}
console.log('Checked',spans.length,'spans across',rows.length,'offline runs.');
