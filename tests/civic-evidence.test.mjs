import test from 'node:test';
import assert from 'node:assert/strict';
import {deskFiles} from '../sites/municipal-think-tank/generator/desk/build.mjs';
import '../sites/municipal-think-tank/generator/desk/evidence.js';
const {comparison,overlaps,clock}=CivicEvidence;
const files=deskFiles();
const {records}=JSON.parse(files['records.json']);
const r=id=>records.find(v=>v.id===id);
test('Comparisons distinguish unresolved authority, contradictions and duplicate references',()=>{
  const a=r('la-231594'),b=r('glendale-budget');
  assert.equal(comparison(a,a),null);
  assert.equal(comparison(a,undefined),null);
  assert.match(clock(a),/GMT.*PT/);
  for(const pair of [[a,b],[b,a]]) {
    const check=comparison(...pair);
    assert.equal(check.status,'HOLD');
    assert.match(check.reasons.join(' '),/Contradiction.*Different bodies/);
    assert.deepEqual(check.missing,pair.map(x=>x.unknown));
  }
  const winter=comparison(r('burbank-winter'),r('burbank-housing'));
  assert.match(winter.reasons.join(' '),/Same source.*not funding/);
  assert.doesNotMatch(winter.reasons.join(' '),/Contradiction/);
  assert.match(comparison(b,r('glendale-3874')).reasons.join(' '),/appropriation/);
  assert.match(comparison(r('hollywood-policy'),b).reasons.join(' '),/not government/);
});
test('Only shared verified pilot ZIP matches produce edges; held candidates stay isolated',()=>{
  const catalog=['la','hollywood','glendale'].map((key,i)=>({key,zips:['90028'],held:i===2}));
  const groups=overlaps(catalog);
  assert.deepEqual(groups.map(c=>c.shared.map(d=>d.key)),[['hollywood'],['la'],[]]);
  assert.ok(catalog.every(c=>!c.shared));
});
test('Explorer is shipped on the existing offline desk with unchanged strict CSP',()=>{
  for(const file of ['explore.html','explore.js','explore.css','evidence.js']) assert.ok(files['SHA256SUMS'].includes('  '+file+'\n'));
  for(const file of ['la','burbank','glendale','hollywood']) assert.ok(files[file+'.html'].includes('explore.html?place='+file));
  assert.match(files['explore.html'],/connect-src 'none'/);
  assert.doesNotMatch(files['explore.html'],/<(?:video|iframe|audio|img|form)\b/);
  assert.doesNotMatch(files['explore.js'],/innerHTML|fetch\(|localStorage|sessionStorage/);
});
