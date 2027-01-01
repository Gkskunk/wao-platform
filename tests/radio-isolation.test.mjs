import test from 'node:test'
import assert from 'node:assert/strict'
import { generateKeyPairSync, sign } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { signedVerifier, statement } from '../radio/cinema/receipts.mjs'
import { desk } from '../radio/cinema/policy.mjs'
import { encode, reader } from '../radio/cinema/packet.mjs'

const pair = () => generateKeyPairSync('ed25519')
const draft = {id:'SAMPLE', event:'INTAKE', kind:'verse', work:'WORK-A', evidence:'REF-A'}
const check = {id:'SAMPLE', event:'CHECK', version:1, receipt:'PROOF-A'}
const approve = {id:'SAMPLE', event:'APPROVE', version:1}
const output = {...approve, event:'EXPORT', digest:'a'.repeat(64)}
const ready = {...output, event:'READY'}

for (const type of ['human','agent']) test(type+' attribution, signed gates, exact receipts and withdrawal', () => {
  const keys = new Map([['ART',pair()],['PEER',pair()],['OWN',pair()]])
  keys.set('ALIAS',keys.get('ART'))
  const pins = new Map([...keys].map(([id,k])=>[id,k.publicKey]))
  const active = new Map()
  const attest = (stage, actor, r, receipt, signer=actor) => {
    const message = statement(stage,actor,r,receipt)
    active.set(message,sign(null,Buffer.from(message),keys.get(signer).privateKey))
    return message
  }
  const resolve = id => ({id, owner:'OWN', authenticated:true, authorized:true,
    role:id==='ART'?'contributor':id==='OWN'?'release':'checker', type:id==='ART'?type:'human'})
  const d = desk(resolve,signedVerifier(pins,active))
  const hold = (...args) => assert.throws(()=>d.act(...args),/held/)
  const seed = {...draft,by:'ART',type,owner:'OWN',version:1}
  hold('ART','draft',draft)
  const own = attest('own','ART',seed)
  hold('ART','draft',{...draft,work:'WORK-B'})
  const r = d.act('ART','draft',draft)
  assert.equal(r.type,type)
  hold('ART','check',check)
  attest('source','ALIAS',r,check.receipt)
  hold('ALIAS','check',check)
  attest('source','PEER',r,check.receipt,'ART')
  hold('PEER','check',check)
  for(const action of ['publish','reward','promote','approve']) hold('OWN',action,approve)
  const source = attest('source','PEER',r,check.receipt)
  hold('PEER','check',{...check,receipt:'PROOF-B'})
  const checked = d.act('PEER','check',check)
  hold('OWN','approve',approve)
  const rights = attest('rights','OWN',checked)
  d.act('OWN','approve',approve)
  const exported = d.act('OWN','export',output)
  attest('final','OWN',{...exported,digest:'b'.repeat(64)})
  hold('OWN','ready',ready)
  attest('final','OWN',exported)
  for(const key of [own,source,rights]){
    const sig=active.get(key)
    active.delete(key)
    hold('OWN','ready',ready)
    active.set(key,sig)
  }
  assert.equal(d.act('OWN','ready',ready).status,'publish-ready')
  assert.deepEqual(d.guest(),[])
  const revision = {...draft,event:'NEW'}
  hold('ART','revise',revision)
  attest('own','ART',{...seed,version:2})
  const revised=d.act('ART','revise',revision)
  attest('source','PEER',revised,check.receipt)
  hold('PEER','check',{...check,version:2,event:'RECHECK'})
})

test('optical data is inert, pinned, checksum protected and single use per reader',()=>{
  const key=pair(), packet=encode(key.privateKey), read=reader(key.publicKey)
  assert.throws(()=>reader(pair().publicKey)(packet),/signature/)
  for(const index of [0,13,80]){
    const changed=Buffer.from(packet)
    changed[index]^=1
    assert.throws(()=>read(changed))
  }
  assert.throws(()=>read(Buffer.concat([packet,Buffer.from('extra')])))
  assert.deepEqual(read(packet),{id:'WAO-DEMO-001',version:1,trust:'untrusted',authority:false})
  assert.throws(()=>read(packet),/replay/)
})

test('standalone guest catalog is silent, held and offline',()=>{
  const page=readFileSync(new URL('../radio/cinema/index.html',import.meta.url),'utf8')
  assert.match(page,/Synthetic placeholders only/)
  assert.match(page,/Audio and release: HELD/)
  assert.match(page,/default-src 'none'/)
  assert.doesNotMatch(page,/<(?:script|audio|video|iframe|form|input)|https?:|@|2026-12-31|PROOF-A/i)
})
