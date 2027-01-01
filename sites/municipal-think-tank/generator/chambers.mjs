// Strict chamber screen for IRS Exempt Organizations rows. A row is kept only when the
// IRS classifies it as a chamber of commerce (subsection 06, classification digit 3) AND
// its name says chamber. Filing city is where the organization files, not its service area.
const STATES = new Set('AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR VI GU AS MP'.split(' '));
const ADJACENT = /\b(FOUNDATION|FDN|SCHOLARSHIP|AUXILIARY|TRUST|FUND|PAC|POLITICAL|CHARITABLE|CHARITIES|EDUCATION|EDUCATIONAL|ENDOWMENT|FRIENDS OF|JUNIOR|JAYCEES|ORCHESTRA|MUSIC|CHOIR|ENSEMBLE|INSURANCE|RETIREMENT|ALUMNI|EMPLOYEES|PENSION|BENEVOLENT|RELIEF|AWARDS|BOOSTER|MEMORIAL|FESTIVAL|BUILDING CORP|YOUTH|LEADERSHIP|WOMENS CLUB|REAL ESTATE|REALTORS|EXECUTIVES|PROFESSIONALS|HOLDINGS)\b/;
const CONTACT = /@|https?[:/]|www\.|\d{5}|[<>%]|^[-+=]|\bP ?O BOX\b|\bC\/O\b|\bATTN\b/i;

export function selectChamber(r) {
  const name = (r.NAME || '').replace(/\s+/g, ' ').trim(), city = (r.CITY || '').trim(), state = (r.STATE || '').trim();
  const words = name.toUpperCase().replace(/[^A-Z0-9]+/g, ' ');
  if (!name || !city || !STATES.has(state)) return null;
  if (r.SUBSECTION !== '06' || !(r.CLASSIFICATION || '').includes('3')) return null;
  if (!/\b(CHAMBER|CHAMBERS|CAMARA)\b/.test(words) || ADJACENT.test(words)) return null;
  if (CONTACT.test(name) || CONTACT.test(city)) return null;
  return { state, name, city, classification: r.CLASSIFICATION };
}

const KEEP = new Set('USA US LLC NW NE SW SE AAPI LGBT LGBTQ NAACP WV NYC LA DC II III IV'.split(' '));
const SMALL = new Set('of and the for in at de del y'.split(' '));
// Display casing only; the name as filed is always kept beside it.
export function displayName(filed) {
  return filed.split(' ').map((w, i) => {
    const bare = w.replace(/[^A-Z0-9]/gi, '');
    if (KEEP.has(bare.toUpperCase())) return w.toUpperCase();
    const low = w.toLowerCase();
    if (i && SMALL.has(low)) return low;
    return low.replace(/(^|[-/(.&])([a-z])/g, (m, a, b) => a + b.toUpperCase()).replace(/^Mc([a-z])/, (m, a) => 'Mc' + a.toUpperCase());
  }).join(' ');
}
