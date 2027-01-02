// Internal read-only adapter. Never bundled into public assets. No live route or grant.
import worker from '../../../team/worker.mjs';
import {requireHumanConfirmation} from '../../../team/safety.mjs';
import {replay} from './replay.mjs';

export function claimPreflight(directory) {
  // Pin the trusted local build once; never accept a roster supplied by the requester.
  const {report}=replay(directory);
  const candidates=new Map(report.rows.map(row=>[row.id,row]));
  return async (request,env)=>{
    if (request.method!=='POST' || request.headers.get('content-type')!=='application/json') throw Error('Explicit JSON opt-in required');
    requireHumanConfirmation(request);
    const input=await request.json();
    if (!input || Object.keys(input).sort().join(',')!=='candidate,consent,snapshot' ||
      input.consent!==true || input.snapshot!==report.snapshot || typeof input.candidate!=='string') throw Error('Invalid or stale opt-in');
    const row=candidates.get(input.candidate);
    if (!row || row.holds.length || row.claimStatus!=='unclaimed') throw Error('Unknown or held candidate');
    // Preserve the caller's authorization and isolation headers only; no global fetch.
    const headers=new Headers();
    for(const key of ['authorization','x-wao-sandbox','x-wao-sandbox-owner']) {
      if (request.headers.has(key)) headers.set(key,request.headers.get(key));
    }
    if (new URL(request.url).search || !headers.has('authorization')) throw Error('Existing human sign-in required');
    const result=await worker.fetch(new Request('https://wao.invalid/api/net/me',{headers}),env);
    if (!result.ok) throw Error('Existing human sign-in required');
    const {entity,app}=await result.json();
    if (!entity?.id || entity.kind!=='human' || entity.status!=='active' || entity.demo || entity.seed || app)
      throw Error('Active human required');
    return {candidate:row.id,snapshot:report.snapshot,status:'manual-review-required',claimed:false,submitted:false};
  };
}
