// Test-only domain model. Resolver and evidence verifier are trusted dependencies,
// never fields supplied in the submission. No persistence, auth endpoint or rewards.
export function desk(resolve, verify) {
  const records = new Map(), seen = new Set(), used = new Set()
  function need(ok){ if(ok !== true) throw Error('held') }
  const ref = x => typeof x==='string' && /^[A-Z][A-Z0-9-]{2,35}$/.test(x)
  function act(session, op, m) {
    const a=resolve(session)
    need(a?.authenticated===true && a.authorized===true && ref(a.id) && ref(a.owner))
    need(Object.getPrototypeOf(m)===Object.prototype)
    m=structuredClone(m)
    need(ref(m.id) && ref(m.event) && !seen.has(m.event))
    const old=records.get(m.id)
    const keys=(...more)=>need(Object.keys(m).length===2+more.length && ['id','event',...more].every(k=>Object.hasOwn(m,k)))
    const human=()=>need(a.role==='release' && a.type==='human' && a.id===a.owner && a.id!==old.by && a.id!==old.checker)
    let r
    if(op==='draft'||op==='revise'){
      keys('kind','work','evidence')
      need(a.role==='contributor' && ['human','agent'].includes(a.type) && a.id!==a.owner)
      need(op==='draft'?!old:old?.by===a.id && old.owner===a.owner && old.type===a.type)
      need(['fact','verse','scene','correction'].includes(m.kind))
      need(ref(m.work) && ref(m.evidence) && m.work!==m.evidence)
      r={id:m.id,owner:a.owner,by:a.id,type:a.type,kind:m.kind,work:m.work,evidence:m.evidence,
        version:(old?.version??0)+1,status:'draft',history:old?[...old.history,{...old,history:undefined}]:[]}
      need(verify('own',a.id,structuredClone(r)))
    }else{
      need(!!old && a.owner===old.owner && m.version===old.version)
      r=structuredClone(old)
      if(op==='check'){
        keys('version','receipt')
        need(old.status==='draft' && a.role==='checker' && ['human','agent'].includes(a.type) && a.id!==old.by && a.id!==old.owner)
        need(ref(m.receipt) && !used.has(m.receipt) && verify('source',a.id,structuredClone(old),m.receipt))
        used.add(m.receipt)
        Object.assign(r,{checker:a.id,receipt:m.receipt,status:'source checked'})
      }else{
        human()
        if(op==='retract'){
          keys('version','reason');need(ref(m.reason) && old.status!=='retracted')
          Object.assign(r,{status:'retracted',reason:m.reason,withdrawnBy:a.id})
        }else if(op==='approve'){
          keys('version');need(old.status==='source checked' && verify('rights',a.id,structuredClone(old)))
          Object.assign(r,{editor:a.id,status:'editorial approval'})
        }else if(op==='export'){
          keys('version','digest')
          need(old.status==='editorial approval' && typeof m.digest==='string' && /^[a-f0-9]{64}$/.test(m.digest))
          Object.assign(r,{digest:m.digest,status:'export'})
        }else if(op==='ready'){
          keys('version','digest')
          need(old.status==='export' && old.digest===m.digest)
          need(verify('own',old.by,structuredClone(old)))
          need(verify('source',old.checker,structuredClone(old),old.receipt))
          need(verify('rights',a.id,structuredClone(old)))
          need(verify('final',a.id,structuredClone(old)))
          r.status='publish-ready'
        }else throw Error('held')
      }
    }
    seen.add(m.event);records.set(m.id,r)
    return structuredClone(r)
  }
  // Guest catalog is static and never derived from the private queue.
  return {act,guest:()=>[]}
}
