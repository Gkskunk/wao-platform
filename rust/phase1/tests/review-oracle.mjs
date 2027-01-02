// Reconstruct receipt bindings independently from the current JS task response.
// This envelope is local to the verifier, not a platform route or signature.
import assert from 'node:assert/strict';
import {hash} from '../../../team/http.mjs';
import {readFileSync} from 'node:fs';
const sorted=value=>Array.isArray(value)?value.map(sorted):
  value && typeof value==='object'?Object.fromEntries(
    Object.keys(value).sort().map(k=>[k,sorted(value[k])])):value;

export async function checkReceipts(reports,project,fixture) {
  const parent='cfa1ed5d5eb513f065953183f5dbe631c1ac40f6';
  const source=await hash(readFileSync(new URL('./tasks.json',import.meta.url),'utf8'));
  let count=0;
  for(const task of ['task-4','task-5']){
    const result=reports[task];
    const t=(await project(fixture,task)).body.task;
    const output=t.outputs[0], human=t.hitl[0];
    const event=t.events.find(e=>e.actor===output.agentId && e.type==='game.output');
    const parts=[
      ['output',output.agentId,'/task/outputs/0',output],
      ['event',event.actor,'net_events:'+event.id,event]
    ];
    if(t.verdicts)parts.push(['verdict',t.verdicts.verifiers[0],'/task/verdicts',t.verdicts]);
    parts.push([human.status==='resolved'?'response':'question',human.responder??human.agent,'net_hitl:'+human.id,human]);
    const expected=[];
    for(const [kind,actor,origin,record] of parts){
      const id=[task,kind,actor].join(':');
      const sha256=await hash(JSON.stringify(['wao-review-v1',parent,source,fixture.revision,task,id,origin,sorted(record)]));
      expected.push({id,kind,actor,origin,sha256}); count++;
    }
    expected.sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
    assert.deepEqual(result.receipts,expected);
    assert.equal(result.expected.source_sha256,source);
    assert.equal(result.uncertainty.below_threshold,output.confidence<t.mechanism.confidenceThreshold);
    assert.equal(result.uncertainty.review_status,human.status);
    assert.equal(result.checker.distinct_fixture_ids,!!t.verdicts?.verifiers.length&&!t.verdicts.verifiers.includes(output.agentId));
  }
  assert.equal(count,7);
  console.log(JSON.stringify({reviewCases:2,receiptBindings:count}));
}
