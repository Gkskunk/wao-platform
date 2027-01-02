// Local arithmetic only. No imported records, transport, authority or settlement.
const rows = [
  ['City', 'Screening ends at 22:00', 'Permit ends at 21:00', 22, 21, 'hour', 'Ask the program team to move the screening earlier.'],
  ['Chamber', '6 vendors need power', '4 powered booths', 6, 4, 'booths', 'Ask the site lead to confirm two more outlets before invitations.'],
  ['Business', '80 meals at $8 each', '$600 draft subtotal', 80 * 8, 600, 'dollars', 'Return the subtotal to purchasing for a corrected quote before tax.'],
  ['Think tank', '21:00 credits + 12 min walk', '21:05 last bus', 12, 5, 'minutes', 'Ask programming to end by 20:53, then recheck the walk.'],
  ['Entertainment', 'Last caption at 12:14', 'Film ends at 12:00', 14, 0, 'seconds', 'Send the timing gap to editing for a corrected caption track.'],
] as const;

export const projects = Object.freeze(rows.map(([name,a,b,need,limit,unit,next], i) =>
  Object.freeze({name,a,b,need,limit,unit,next,id:'FILM-0'+(i+1)+'/v1'})));

const moves = {
  intention: {role:'contributor', actions:['clear','flag']},
  submitted: {role:'checker', actions:['check']},
  conflict: {role:'contributor', actions:['revise']},
  checked: {role:'contributor', actions:['propose']},
  pending: {role:'human', actions:['accept','hold']},
  accepted: {role:'none', actions:[]},
  held: {role:'none', actions:[]}
};
type Phase = keyof typeof moves;
export function rehearsal() {
  let run = 0;
  function begin(index:number) { return create(index,null); }
  function create(index:number, incoming:string|null) {
    if (!Number.isInteger(index) || !projects[index]) throw Error('Unknown project');
    const p = projects[index], round = ++run;
    let revision = 0, flagged = false, corrected = false;
    let phase:Phase = 'intention';
    function snapshot() {
      return Object.freeze({p,phase,flagged,corrected,incoming, marker:[p.id,round,revision,phase].join('/'),
        gap:revision >= 2 ? p.need - p.limit : null,
        receipt:['pending','accepted','held'].includes(phase) ? 'Mock '+p.id+' · R'+round : null});
    }
    function advance(marker:string, role:string, action:string) {
      if (round !== run || marker !== snapshot().marker) throw Error('Stale or duplicate turn');
      const rule:{role:string;actions:string[]} = moves[phase];
      if (role !== rule.role || !rule.actions.includes(action)) throw Error('Wrong role or step');
      switch (action) {
        case 'clear': case 'flag': flagged = action === 'flag'; phase = 'submitted'; break;
        case 'check': phase = flagged === (p.need > p.limit) ? 'checked' : 'conflict'; break;
        case 'revise': corrected = flagged = true; phase = 'submitted'; break;
        case 'propose': phase = 'pending'; break;
        case 'accept': phase = 'accepted'; break;
        case 'hold': phase = 'held'; break;
      }
      revision++;
      return snapshot();
    }
    function passToTransit(marker:string):Shift {
      if (round!==run || marker!==snapshot().marker || index!==0 || phase!=='accepted') throw Error('No accepted city handoff');
      return create(3,snapshot().receipt);
    }
    return {initial:snapshot(),advance,passToTransit};
  }
  type Shift = ReturnType<typeof create>;
  return {begin,clear:()=>{run++}};
}

const editions = [
  ['civic',0,'Park closing time','Can the audience stay through the credits?','Screening plan','Permit draft','Request a revised end time.'],
  ['community',1,'Power for vendors','Will every vendor have an outlet?','Vendor requests','Site sketch','Check the revised booth layout with the site lead.'],
  ['individual',4,'Captions that fit','Will the final caption finish before the cut ends?','Caption cue sheet','Screening cut','Compare the corrected cue sheet with the final cut.']
] as const;

// The only inputs are a fixed mission, source IDs and two bounded answers.
export function walkthrough(mission:string) {
  const edition=editions.find(row=>row[0]===mission);
  if(!edition) throw Error('Unknown mission');
  const [,index,title,question,a,b,next]=edition;
  const p=projects[index], shift=rehearsal().begin(index);
  const refs=Object.freeze({A:a+': '+p.a,B:b+': '+p.b});
  const seen=new Set<string>();
  let state=shift.initial;
  let answer:number|undefined;
  function read(id:string) {
    if(answer!==undefined || (id!=='A' && id!=='B') || seen.has(id)) throw Error('Invalid source or replay');
    seen.add(id);
    return refs[id];
  }
  function submit(value:number) {
    if(answer!==undefined || seen.size!==2 || (value!==0 && value!==p.need-p.limit)) throw Error('Incomplete or duplicate answer');
    state=shift.advance(state.marker,'contributor',value===0?'clear':'flag');
    answer=value;
    return {
      initial:state,
      advance(marker:string,role:string,event:string) {
        state=shift.advance(marker,role,event);
        return state;
      },
      passToTransit():never { throw Error('Single mission only'); }
    };
  }
  function receipt(marker:string) {
    if(marker!==state.marker || !state.receipt || (state.phase!=='accepted' && state.phase!=='held'))
      throw Error('Not a current final decision');
    return Object.freeze({
      id:state.receipt,mission,marker,sourceA:refs.A,sourceB:refs.B,
      submitted:answer!,corrected:state.corrected,verified:p.need-p.limit,unit:p.unit,
      contributor:'Practice contributor',reviewer:'Separate mock checker',decision:state.phase,
      mockReputation:state.phase==='accepted'?1:0,realReputationChange:0,
      next:state.phase==='held'?'Reopen both sources before a fresh attempt.':next
    });
  }
  // Equality against this run only. Never deserialize a receipt into an action.
  function matches(candidate:unknown) {
    if(!candidate || typeof candidate!=='object' || Object.getPrototypeOf(candidate)!==Object.prototype ||
       !['accepted','held'].includes(state.phase)) return false;
    const exact=receipt(state.marker);
    return Reflect.ownKeys(candidate).length===Object.keys(exact).length &&
      Object.entries(exact).every(([key,value])=>Object.getOwnPropertyDescriptor(candidate,key)?.value===value);
  }
  return Object.freeze({title,question,p,read,submit,receipt,matches});
}
    58
