// Pinned bytes are the complete allowlist, including source paths and status labels.
globalThis.WatchPolicy = (() => {
  const pin = '70fb5da4cacc05c0e9b4da33476d48cdcb3a3e25292d72f6578cb1ac2d9bd759';
  function day(s) {
    if (!/^\d{4}-\d\d-\d\d$/.test(s)) throw Error('date');
    const t = Date.parse(s+'T00:00:00Z');
    if (!Number.isFinite(t) || new Date(t).toISOString().slice(0,10)!==s) throw Error('date');
    return t;
  }
  function assess(r, now) {
    const checked=day(r.checked), date=day(r.date);
    if (!['Open','Closed','Unknown'].includes(r.reported) || !r.times.length) throw Error('record');
    const holds=['Eligibility unverified','Addenda / revisions unverified'];
    if (!Number.isFinite(now) || now<checked) holds.push('Clock unverified');
    else if (now>=checked+86400000) holds.push('Snapshot expired · historical only');
    if (new Set(r.times.map(([,time,zone])=>JSON.stringify([time,zone]))).size>1)
      holds.push('Conflicting cutoffs · do not choose a time');
    for (const [,time,zone] of r.times) {
      if (time===null) holds.push('Time unknown');
      else if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) throw Error('time');
      if (!zone) holds.push('Time zone unknown');
      else if (!['PT','GMT+00:00','PST'].includes(zone)) throw Error('zone');
    }
    // Conservative UTC day boundary for these US records, never an inferred closing instant.
    if (now>=date) holds.push('Dated milestone reached or past · recheck issuer');
    return {reported:r.reported,current:'Unknown',holds};
  }
  async function decode(bytes) {
    const hash=await crypto.subtle.digest('SHA-256',bytes);
    if (Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('')!==pin)
      throw Error('unverified snapshot');
    const rows=JSON.parse(new TextDecoder().decode(bytes));
    for (const r of rows) assess(r,Date.now());
    return rows;
  }
  return Object.freeze({pin,assess,decode});
})();
