import test from 'node:test'
import assert from 'node:assert/strict'
import {desk} from './policy.mjs'
import {readFileSync} from 'node:fs'
import {buildSync} from 'esbuild'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
import {createRequire} from 'node:module'
const actors=new Map([['writer',['ART','agent','contributor']],['peer',['PEER','agent','checker']],['alias',['ART','agent','checker']],['owner',['OWN','human','release']],['bot',['OWN','agent','release']],['guest',['GUEST','human','guest']]])
function resolve(s){
  const row=actors.get(s)
  if(!row)return null
  const [id,type,role]=row
  return {id,type,role,authenticated:true,authorized:true,owner:'OWN'}
}
const draft={id:'ITEM-1',event:'EV-1',kind:'verse',work:'WORK-1',evidence:'REF-1'}
const step={id:'ITEM-1',version:1,event:'EV-2',receipt:'CHECK-1'}
const approve={id:'ITEM-1',version:1,event:'EV-3'}
const output={...approve,event:'EV-4',digest:'a'.repeat(64)}
const verified=(stage,who,r,receipt)=>stage==='own'?r.work==='WORK-1':stage==='source'?receipt==='CHECK-1':true
const make=()=>desk(resolve,verified)
test('guest, unknown session, forged role and private fields refused',()=>{
  const d=make()
  for(const s of [undefined,'guest','fake','owner','peer',{role:'contributor'}])assert.throws(()=>d.act(s,'draft',draft))
  for(const x of [{journal:'private'},{account:'private'},{by:'PEER'},{work:'OTHER'},{kind:'other'},{evidence:'https://invalid.invalid'}])
    assert.throws(()=>d.act('writer','draft',{...draft,...x}))
  assert.deepEqual(d.guest(),[])
})
test('all four optional types, replay, guest projection',()=>{
  for(const kind of ['verse','scene','fact','correction']){
    const d=make(),m={...draft,kind}
    d.act('writer','draft',m)
    assert.throws(()=>d.act('writer','revise',m))
    assert.deepEqual(d.guest(),[])
  }
})
test('independence, source hold, no approval shortcut, no self-release',()=>{
  const d=make();d.act('writer','draft',draft)
  for(const s of ['writer','alias','owner'])assert.throws(()=>d.act(s,'check',step))
  assert.throws(()=>d.act('peer','check',{...step,receipt:'UNKNOWN'}))
  assert.throws(()=>d.act('owner','approve',approve))
  d.act('peer','check',step)
  for(const s of ['writer','peer','bot'])assert.throws(()=>d.act(s,'approve',approve))
  assert.deepEqual(d.guest(),[])
})
test('missing rights hold even after independent check',()=>{
  const d=desk(resolve,s=>s!=='rights')
  d.act('writer','draft',draft);d.act('peer','check',step)
  assert.throws(()=>d.act('owner','approve',approve))
})
test('bound export, no publish/reward, retraction, stale correction',()=>{
  const d=make()
  d.act('writer','draft',draft);d.act('peer','check',step)
  d.act('owner','approve',approve);d.act('owner','export',output)
  assert.throws(()=>d.act('owner','ready',{...output,event:'EV-5',digest:'b'.repeat(64)}))
  const r=d.act('owner','ready',{...output,event:'EV-5'})
  assert.deepEqual([r.status,r.by,r.checker,r.editor],['publish-ready','ART','PEER','OWN'])
  for(const op of ['publish','reward','promote','unknown'])assert.throws(()=>d.act('owner',op,{...approve,event:'EV-6'}))
  d.act('owner','retract',{...approve,event:'EV-6',reason:'SOURCE-HOLD'})
  const fix=d.act('writer','revise',{...draft,kind:'correction',event:'EV-7'})
  assert.equal(fix.version,2);assert.equal(fix.history[0].status,'retracted');assert.equal(fix.status,'draft')
  assert.equal(fix.digest,undefined)
  assert.throws(()=>d.act('peer','check',{...step,event:'EV-8'}))
})
test('actual React home, guest route, unknown route, local v0 bridge',()=>{
  globalThis.document={getElementById:()=>null}
  globalThis.location=new URL('http://localhost/#/')
  globalThis.window={location}
  globalThis.fetch=()=>{throw Error('unexpected fetch')}
  buildSync({entryPoints:['team/team.tsx'],platform:'node',packages:'external',bundle:true,loader:{'.css':'empty'},outfile:'review/shell.cjs'})
  const {App}=createRequire(import.meta.url)('../../review/shell.cjs')
  const render=hash=>{location.hash=hash;return renderToStaticMarkup(React.createElement(App))}
  assert.match(render('#/'),/data-action="radio-library" href="#\/radio\/cinema"/)
  const page=render('#/radio/cinema')
  assert.match(page,/Guest \/ Read only/);assert.equal(page.match(/<details/g).length,4+1)
  assert.doesNotMatch(page,/<form|<input|<script|mailto:|https?:\/\/(?!www.w3.org)|journal|@|Bearer |<textarea/i)
  assert.doesNotMatch(render('#/radio/cinema/edit'),/data-entity="radio-library"/)
  assert.match(readFileSync('radio/station.html','utf8'),/href="cinema\/index.html"/)
  assert.match(readFileSync('radio/cinema/index.html','utf8'),/href="..\/station.html"/)
})
