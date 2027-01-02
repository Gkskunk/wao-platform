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
