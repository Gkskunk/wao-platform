globalThis.CivicRules = (() => {
  const pacific = 'America/Los_Angeles';
  const date = new Intl.DateTimeFormat('sv-SE',{timeZone:pacific,year:'numeric',month:'2-digit',day:'2-digit'});
  const clock = new Intl.DateTimeFormat('en-GB',{timeZone:pacific,hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  function validDay(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(s) && Number.isFinite(Date.parse(s)) &&
      new Date(s).toISOString().slice(0,10) === s;
  }
  function validate({places,records}, now = new Date()) {
    const seen = new Set();
    for (const r of records) {
      const p = places[r.place], url = new URL(r.source);
      if (!p || !p.hosts.includes(url.hostname) || url.protocol !== 'https:' ||
          url.username || url.password || url.port || seen.has(r.id) ||
          !/^[a-z0-9-]+$/.test(r.id) || !validDay(r.checked) || r.checked > date.format(now) ||
          !validDay(r.day) || ![pacific,'unconfirmed'].includes(r.zone) ||
          (r.time !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(r.time)) ||
          !['Solicitation','Calendar','Policy'].includes(r.kind) ||
          !['unknown','documented'].includes(r.eligibility) ||
          ['title','fact','qualification','constraint','unknown','question','task']
            .some(k => typeof r[k] !== 'string' || !r[k].trim())) throw Error('Invalid evidence: '+r.id);
      seen.add(r.id);
    }
  }
  function holds(r, now = new Date()) {
    const day = date.format(now), reasons = [];
    if(r.dateKind){
      if(r.checked>day || Date.parse(day)-Date.parse(r.checked)>=7*86400000) reasons.push('Source recheck required');
      return [...reasons,'Availability unverified','Eligibility unverified'];
    }
    if (r.cancelled) reasons.push('Cancelled');
    if (r.conflict) reasons.push('Clock conflict');
    if (r.forecast) reasons.push('Forecast only');
    if (day > r.day || (day === r.day && r.zone === pacific && r.time && clock.format(now) >= r.time))
      reasons.push(r.kind === 'Policy' ? 'Historical' : r.kind === 'Solicitation' ? 'Expired' : 'Start passed');
    if (r.checked > day) reasons.push('Check date in future');
    if (!r.time || r.zone !== pacific) reasons.push('Time or zone unconfirmed');
    if (r.eligibility !== 'documented') reasons.push('Eligibility unverified');
    return reasons;
  }
  function filter(data,{place,kind,query,reason},now) {
    const terms = query.toLowerCase().trim().split(/\s+/);
    return data.records.filter(r => {
      const flags = holds(r,now);
      const haystack = [...Object.values(r),data.places[r.place].name,...flags].join(' ').toLowerCase();
      return (!place || place === r.place) && (!kind || kind === r.kind) &&
        (!reason || flags.includes(reason)) && terms.every(t => haystack.includes(t));
    });
  }
  const roles = ['researcher','checker','human'];
  async function step(record, prior, actor) {
    if (!roles.includes(actor) || actor !== roles[prior.length] || prior.some(e => e.actor === actor))
      throw Error('Wrong role or self-review');
    if (prior.length && !await verify(record,prior)) throw Error('Invalid prior receipt');
    return receipt(record,prior,actor);
  }
  async function receipt(record,prior,actor) {
    const body = {simulation:true,record:record.id,actor,
      result:['drafted','checked for gaps','mock approval of note only'][prior.length],
      previous:prior.at(-1)?.digest || 'start',externalAction:false};
    const bytes = new TextEncoder().encode(JSON.stringify([record,body]));
    const hash = await crypto.subtle.digest('SHA-256',bytes);
    return {...body,digest:Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('')};
  }
  async function verify(record,chain) {
    if (!Array.isArray(chain) || !chain.length || chain.length > roles.length) return false;
    for (let i=0;i<chain.length;i++) {
      const expected = await receipt(record,chain.slice(0,i),roles[i]);
      if (JSON.stringify(expected) !== JSON.stringify(chain[i])) return false;
    }
    return true;
  }
  return {validate,holds,filter,roles,step,verify};
})();
