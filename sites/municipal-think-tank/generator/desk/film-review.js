(() => {
  const C=FilmContract,$=id=>document.getElementById(id);
  const {place,record,root}=$('film').dataset;
  const cut=$('cut'),side=$('side'),screen=$('screen'),attest=$('attest-cut');
  const verify=$('verify-cut'),save=$('export-cut'),review=$('record-cut');
  const files=()=>[cut.files[0],side.files[0]];
  let epoch=0,current=null,url=null,timer,timeout;
  const status=text=>$('cut-status').textContent='HOLD · '+text;
  function el(tag,text) {
    const node=document.createElement(tag);
    if(text) node.textContent=text;
    return node;
  }
  function reset(message,clear=false) {
    epoch++;
    current=null;
    clearInterval(timer);
    clearTimeout(timeout);
    const video=screen.querySelector('video');
    if(video) {video.pause();video.removeAttribute('src');video.load();}
    screen.replaceChildren();
    if(url) URL.revokeObjectURL(url);
    url=null;
    if(clear) cut.value=side.value='';
    attest.checked=false;
    review.disabled=save.disabled=true;
    $('decision-cut').hidden=true;
    verify.disabled=!files().every(Boolean);
    status(message);
  }
  function active(item) {
    if(!item || item!==current || item.epoch!==epoch) return false;
    if(item.file!==cut.files[0] || item.json!==side.files[0] || !C.playable(item.m) ||
      Date.now()<item.at || Date.now()-item.at>=600000) {
      reset('Files changed or review expired. Verify again.');
      return false;
    }
    return true;
  }
  function transcript(item,video) {
    const {m}=item;
    const {record:r}=C.select(snapshot,place);
    const grid=el('div'),sources=el('div'),timeline=el('ol');
    grid.className='pair film-grid';
    const track=video.addTextTrack('captions','Review captions','en');
    track.mode='showing';
    const caption=el('p',m.timeline[0].caption);
    caption.className='current-caption';
    const buttons=[];
    for(const cue of m.timeline) {
      track.addCue(new VTTCue(cue.start,cue.end,cue.caption));
      const li=el('li'),button=el('button',cue.start+'–'+cue.end+' s / '+cue.beat);
      button.onclick=()=>{
        if(!active(item)) return;
        video.pause();
        video.currentTime=cue.start;
        sync();
      };
      buttons.push(button);
      li.append(button,el('p',cue.caption));
      timeline.append(li);
    }
    function sync() {
      if(!active(item)) return;
      const i=m.timeline.findIndex(c=>video.currentTime>=c.start && video.currentTime<c.end);
      caption.textContent=i<0?'End of review cut':m.timeline[i].caption;
      buttons.forEach((b,j)=>{if(j===i)b.setAttribute('aria-current','time');else b.removeAttribute('aria-current');});
    }
    video.ontimeupdate=sync;
    video.onseeking=sync;
    video.onplay=()=>{if(!active(item)) video.pause();};
    sync();
    sources.append(el('h3',r.title),el('small',m.source+' / '+r.checked),
      el('p',r.fact),el('p',r.conflict||r.constraint),el('p','Unknown: '+r.unknown),
      el('p',r.source),el('h3','Review binding'),el('p','Film SHA-256'),el('code',m.sha256),
      el('p','Source snapshot SHA-256'),el('code',m.sourceSnapshot),
      el('p','Local rights declared, not independently verified. This player does not replace technical cut inspection.'));
    const sequence=el('div');
    sequence.append(el('h3','Caption timeline'),timeline);
    grid.append(sequence,sources);
    screen.append(caption,grid);
  }
  async function inspect() {
    reset('Checking the selected bytes on this device…');
    const [file,json]=files(),ticket=epoch;
    verify.disabled=true;
    try {
      if(!file || !json || !file.size || !json.size || file.size>C.limit || json.size>C.sideLimit ||
        !/\.mp4$/i.test(file.name) || !/\.json$/i.test(json.name)) throw Error();
      const [bytes,sideBytes]=await Promise.all([file.arrayBuffer(),json.arrayBuffer()]);
      if(ticket!==epoch) return;
      const m=await C.verify(snapshot,place,root,bytes,sideBytes);
      if(ticket!==epoch) return;
      if(m.record!==record || file!==cut.files[0] || json!==side.files[0]) throw Error();
      if(!C.fresh(m.checked)) return reset('Source check is stale or in the future. Recheck the evidence first.');
      if(!C.playable(m)) return reset('Viewing rights unknown. Keep the text version.');
      const item=current={file,json,m,epoch:ticket,at:Date.now(),ready:false,note:null};
      const video=el('video');
      video.controls=true;
      video.playsInline=true;
      video.muted=video.defaultMuted=true;
      video.disableRemotePlayback=true;
      video.disablePictureInPicture=true;
      video.setAttribute('controlslist','nodownload noremoteplayback nofullscreen');
      video.setAttribute('aria-label','Local cut · illustrative geography, unofficial, fictional scenario');
      video.onvolumechange=()=>{if(!video.muted) video.muted=true;};
      video.onerror=()=>{if(ticket===epoch)reset('Cannot decode this local MP4. No review recorded.');};
      video.onloadeddata=()=>{
        if(!active(item)||item.ready) return;
        clearTimeout(timeout);
        if(video.videoWidth!==1920 || video.videoHeight!==1080 ||
          !Number.isFinite(video.duration) || Math.abs(video.duration-m.timeline.at(-1).end)>.05)
          return reset('Cut size or duration differs from the selected profile.');
        try {
          transcript(item,video);
          item.ready=true;
          video.hidden=false;
          $('decision-cut').hidden=false;
          status('Bytes match. Check the visible content and rights yourself. Release remains on hold.');
        } catch { reset('Caption playback unavailable. Use the text edition.'); }
      };
      video.hidden=true;
      screen.append(el('small',m.labels.join(' · ')),video);
      // Play the same immutable bytes that passed SHA-256, not a second read from disk.
      url=URL.createObjectURL(new Blob([bytes],{type:'video/mp4'}));
      timer=setInterval(()=>active(item),1000);
      timeout=setTimeout(()=>{if(ticket===epoch)reset('Local decode timed out.');},15000);
      video.preload='auto';
      video.src=url;
    } catch {
      if(ticket===epoch) reset('Check the MP4, review JSON, edition and snapshot. No match established.');
    }
  }
  for(const input of [cut,side]) {
    input.onchange=()=>reset('Selection changed. Verify both files again.');
    input.onclick=()=>reset('Review cleared. Select and verify the pair.');
  }
  $('clear-cut').onclick=()=>reset('Files cleared. Nothing retained.',true);
  window.addEventListener('pagehide',()=>reset('Review cleared.',true));
  window.addEventListener('pageshow',e=>{if(e.persisted)reset('Review cleared.',true);});
  verify.onclick=inspect;
  attest.onchange=()=>{
    if(!active(current)||!current.ready) return;
    current.note=null;
    save.disabled=true;
    review.disabled=!attest.checked;
    status('No current note. Explicit local review required.');
  };
  review.onclick=()=>{
    if(!active(current)||!current.ready||!attest.checked||current.note) return;
    current.note=C.receipt(current.m,true);
    save.disabled=false;
    review.disabled=true;
    status('Untrusted local note recorded. Independent human review still required. No release.');
  };
  save.onclick=()=>{
    if(!active(current)||!current.ready||!attest.checked||!current.note) return;
    const a=el('a');
    a.href=URL.createObjectURL(new Blob([C.encode(current.note)],{type:'application/json'}));
    a.download='untrusted-'+place+'-film-review.json';
    a.click();
    setTimeout(()=>URL.revokeObjectURL(a.href),1000);
  };
  $('review-tools').hidden=false;
})();
