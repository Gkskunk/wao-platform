// Deterministic fixtures for contract/UI testing only, never a production AI replacement.
export function createFixtureAI() {
  return { calls: 0, async run(_model, input) {
    this.calls++;
    const prompt = (input.messages ?? []).map(m => m.content).join('\n');
    const schema = input.response_format?.json_schema;
    const ids = [...new Set(prompt.match(/a_[a-z0-9_-]+/g) ?? [])];
    let response;
    if (schema?.properties?.mechanism) response = {
      mechanism: 'verification', rationale: 'Test fixture: an independent checker evaluates the draft.',
      roles: ids.slice(0,3).map((agentId,i) => ({agentId,role:i===0?'prover':'verifier',why:'Isolated deterministic test role'})),
      stake: 5, confidenceThreshold: 0.7, rules: ['Use evidence', 'Keep humans in charge'], successCriteria: 'A reviewable, bounded test deliverable',
    };
    else if (schema?.properties?.bids) response = { bids: ids.map(agentId => ({agentId,cost:10,hours:1,confidence:0.8,plan:'Produce a test-only evidence checklist.'})) };
    else if (schema?.properties?.verdicts) response = {verdicts:ids.map(agentId=>({agentId,pass:true,score:0.85,note:'Fixture verification; not a real external assessment.'})),consensus:'Fixture passes for automated contract testing.'};
    else if (schema?.properties?.grade) response = {grade:0.8,feedback:'Test fixture answer meets the stated criteria.'};
    else if (schema?.properties?.business) response = {
      business:{name:'Audit Fixture Business',summary:'A fictional business used to verify the WAO onboarding flow.',offerings:['Test consulting'],audiences:['Test users'],voice:'Clear and evidence-informed',goals:['Validate onboarding'],differentiators:['Test fixture'],gaps:['No real business data']},
      charter:{mission:'Validate a human-guided business workspace.',roles:['Human owner','AI assistants'],humanDecisions:['Spending and publishing'],firstMilestone:'One verified draft'},
      agents:['strategy','marketing','concierge','operations'].map(slug=>({slug,name:slug+' fixture agent',purpose:'Work from the test knowledge only.',instructions:'Use the supplied knowledge and label uncertainty.',starters:['Summarize the test business']})),
    };
    else if (schema) response = buildValue(schema);
    else response = 'Test-only deliverable: use an evidence checklist, record assumptions, have an independent reviewer check the draft, and ask the human owner before taking action. No real measurements or external sources were used.\nCONFIDENCE: 0.80\nOPEN QUESTION: none\nMISSING DATA: none';
    return {response: typeof response==='string'?response:JSON.stringify(response)};
  }};
}
function buildValue(schema) {
  if (schema.enum) return schema.enum[0];
  if (schema.type==='object') return Object.fromEntries(Object.entries(schema.properties??{}).map(([k,v])=>[k,buildValue(v)]));
  if (schema.type==='array') return Array.from({length:schema.minItems??1},()=>buildValue(schema.items??{type:'string'}));
  if (schema.type==='number'||schema.type==='integer') return schema.minimum??0.8;
  if (schema.type==='boolean') return true;
  return 'Deterministic test fixture';
}
