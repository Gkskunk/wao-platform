// One interpretation for the explorer and the exported private draft.
globalThis.CivicEvidence = (() => {
  function overlaps(catalog) {
    return catalog.map(c=>({
      ...c,shared:c.held?[]:catalog.filter(d=>!d.held && d.key!==c.key)
        .flatMap(d=>c.zips.filter(zip=>d.zips.includes(zip)).map(zip=>({zip,key:d.key})))
    }));
  }
  function comparison(a,b) {
    if (!a || !b || a.id===b.id) return null;
    const pair=[a,b], ids=pair.map(r=>r.id).sort().join('/');
    const reasons=[];
    for(const r of pair) {
      if(r.conflict) reasons.push('Contradiction · '+r.conflict+' Do not choose a cutoff.');
      if(r.forecast) reasons.push(r.title+': forecast, not a decision.');
      if(r.cancelled) reasons.push(r.title+': cancelled, not an active hearing.');
    }
    if(a.place!==b.place) reasons.push('Different bodies. Do not transfer authority or eligibility.');
    if(a.place===b.place && typeof snapshot!=='undefined' && snapshot.regional?.places[a.place]?.hold)
      reasons.push(snapshot.regional.places[a.place].hold);
    if(a.source===b.source) reasons.push('Same source URL. These are not independent corroboration.');
    if(ids==='burbank-housing/burbank-winter') reasons.push('Consent 7 is not funding for report 5. Do not combine them.');
    if(ids==='glendale-3874/glendale-budget') reasons.push('No matching appropriation code for Field 3 has been established.');
    if(pair.some(r=>r.place==='hollywood')) reasons.push('Chamber activity is not government action.');
    if(!reasons.length) reasons.push('Separate records. No matching decision or common scope established.');
    return {status:'HOLD',ids:[a.id,b.id],reasons,missing:pair.map(r=>r.unknown)};
  }
  function clock(r) {
    if(r.dateKind) return r.dateKind;
    if(r.id==='bor-permit-01') return 'Guide checked · no shoot date';
    if(r.conflict) return r.conflict;
    return (r.time||'Time missing')+' · '+(r.zone==='unconfirmed'?'zone unknown':'Pacific');
  }
  return {overlaps,comparison,clock};
})();
