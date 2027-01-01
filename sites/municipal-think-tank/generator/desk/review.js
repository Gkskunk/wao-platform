// Synthetic, document-local state machine. No import, bearer token or activation.
globalThis.CivicReview = function (catalog, records, now=Date.now) {
  const roles=['demo:author','demo:checker','demo:human-owner'];
  const owners=new Map([['demo:author','A'],['demo:checker','B'],
    ['demo:human-owner','C'],['demo:coauthor','A']]);
  const pending=new Map();
  const canonical=JSON.stringify([catalog,records]);
  let last=0;
  function clock() {
    const time=now();
    if (!Number.isSafeInteger(time) || time<last) {
      pending.clear();
      throw Error('Clock changed; start a new review');
    }
    last=time;
    return time;
  }
  function evidence(id,ref) {
    if (JSON.stringify([catalog,records])!==canonical) throw Error('Snapshot changed');
    const matches=catalog.filter(c=>c.id===id);
    const c=matches[0], rows=records.filter(r=>r.id===ref);
    if (matches.length!==1 || c.held!==false || c.status!=='unclaimed' ||
        catalog.filter(v=>v.slug===c.slug || v.key===c.key).length!==1 ||
        rows.length!==1 || rows[0].place!==c.key) throw Error('Identity or evidence held');
    return JSON.stringify({candidate:c,record:rows[0],purpose:'synthetic review only'});
  }
  async function start(id,ref,actor) {
    if (actor!==roles[0]) throw Error('Not a demo author');
    const body=evidence(id,ref);
    const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));
    const digest=Array.from(new Uint8Array(bytes),v=>v.toString(16).padStart(2,'0')).join('');
    const issued=clock();
    const ticket={id,ref,digest,issued,expires:issued+600000,nonce:crypto.randomUUID(),actors:[actor]};
    pending.set(ticket.nonce,{body,ticket:JSON.stringify(ticket)});
    return ticket;
  }
  function advance(ticket,actor) {
    ticket=structuredClone(ticket);
    const entry=pending.get(ticket.nonce), time=clock();
    if (!entry || JSON.stringify(ticket)!==entry.ticket || !Number.isSafeInteger(time) ||
        time<ticket.issued || time>=ticket.expires || evidence(ticket.id,ticket.ref)!==entry.body ||
        !owners.has(actor) || ticket.actors.some(a=>owners.get(a)===owners.get(actor)) ||
        actor!==roles[ticket.actors.length]) throw Error('Review held: invalid, changed, replayed or expired');
    pending.delete(ticket.nonce);
    const next={...ticket,actors:[...ticket.actors,actor]};
    if (next.actors.length===3) return {...next,status:'unclaimed',simulation:true,externalAction:false};
    pending.set(next.nonce,{...entry,ticket:JSON.stringify(next)});
    return next;
  }
  return {start,advance};
};
