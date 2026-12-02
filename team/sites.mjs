const demo = slug => 'https://' + slug + '-demo.kerr-greg.workers.dev/';
export const sites = [
  { id: 'wao-platform', name: 'WAO Platform', focus: 'Governance, shared work and independent review', status: 'Team room', url: '/' },
  { id: 'evervolve-wao', name: 'Evervolve WAO', focus: 'WAO concepts, architecture and human-guided AI', status: 'Protected demo', url: demo('evervolve-wao') },
  { id: 'telcoin-builder-wao', name: 'Telcoin Builder WAO', focus: 'Developer briefs, task proposals and build verification', status: 'Protected demo', url: demo('telcoin-builder-wao') },
  { id: 'hollywood-pathways', name: 'Pathways Hollywood', focus: 'Resource navigation and private action plans', status: 'Protected demo', url: demo('evervolve-pathways-hollywood') },
  { id: 'arcs-la-wao', name: 'ARCS LA WAO', focus: 'Chapter operations and Story Studio', status: 'Protected demo', url: demo('arcs-la-wao') },
  { id: 'cahoots-wao', name: 'Cahoots WAO', focus: 'Incubator collaboration and community events', status: 'Protected demo', url: demo('cahoots-wao') },
  { id: 'gracious-motion', name: 'Gracious Motion', focus: 'Club operations and manager handoffs', status: 'Protected demo', url: demo('graciousmotion') },
  { id: 'wao-connected-platform', name: 'WAO Connected Platform', focus: 'Connected WAO projects', status: 'Protected demo', url: demo('wao-connected-platform') },
];
