/**
 * V2A-1 fixed mineral palette by Wikidata QID (topo property q), replacing the hashed pastel palette.
 * Italian powers get one pigment each; foreign realms recede into stone tones; unlisted Italian
 * mini-states get a stable hash inside a soft mineral band. Table: v2a-content-pack.md §2.
 * New file (not upstream code). GPL-3.0, see LICENSE.
 */
(function (root) {
  'use strict';

  const GROUPS = [
    ['#c8745d', 'Q4948 Q209857'], // Venice, Lombardy-Venetia
    ['#d7b76e', 'Q170174 Q1122980'], // Papal States, Comtat Venaissin
    ['#84a98c', 'Q148540 Q154849 Q223793'], // Florence, Tuscany, Etruria
    ['#718ea8', 'Q153529 Q207997 Q223936 Q211574 Q213353 Q723118'], // Milan, Cisalpine, Napoleonic Italy
    ['#cfa27a', 'Q173065 Q188586 Q180393 Q204920 Q48779892'], // Naples, Sicily, Two Sicilies, Aragon
    ['#6681a1', 'Q426025 Q2577303 Q200229 Q165154 Q1232887'], // Savoy, Sardinia
    ['#7ca8a1', 'Q174306 Q659312'], // Genoa, Ligurian Republic
    ['#6e9975', 'Q172579'], // Kingdom of Italy 1861
  ];
  const FOREIGN_QIDS = 'Q12548 Q70972 Q153136 Q131964 Q699964 Q80702 Q29 Q12560 Q39 Q47261 Q154195 Q159631 Q186320 Q27306 Q4899891 Q3045696 Q752662 Q208169 Q684030 Q8680 Q170072 Q219817 Q877619 Q71084 Q207162 Q58326 Q71092 Q70802 Q28513 Q151624 Q43287 Q16056854 Q171150 Q12544 Q2415003 Q878319 Q2980623 Q3627069 Q206696 Q435583 Q19951607 Q218272 Q779011 Q209065 Q161885 Q4712 Q155019 Q347 Q580447 Q157013 Q2281221 Q642314 Q3271735 Q19955992 Q131621 Q646390 Q637238 Q106311455 Q7245121 Q187684 Q2658979 Q6412664 Q377350';
  const STONE = ['#c8c1b4', '#beb7a9', '#d0c9bc'];
  const FALLBACK = ['#cbb994', '#b3bea4', '#c5b29e', '#a8b8bc'];

  const BY_QID = new Map();
  for (const [hex, qs] of GROUPS) for (const q of qs.split(' ')) BY_QID.set(q, hex);
  const FOREIGN = new Set(FOREIGN_QIDS.split(' '));

  function hash(key) {
    let h = 2166136261;
    const s = String(key || '');
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return h >>> 0;
  }

  function isForeignQid(q) {
    return FOREIGN.has(q);
  }

  // props: topo properties { q, n }. foreign: true when the label pass found the polity mostly outside Italy.
  function fillFor(props, foreign) {
    const q = (props && props.q) || '';
    const key = q || (props && props.n) || '';
    if (BY_QID.has(q)) return BY_QID.get(q);
    if (foreign || FOREIGN.has(q)) return STONE[hash(key) % STONE.length];
    return FALLBACK[hash(key) % FALLBACK.length];
  }

  const PP_PALETTE = { fillFor, isForeignQid, hash, BY_QID, STONE, FALLBACK };
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_PALETTE;
  root.PP_PALETTE = PP_PALETTE;
})(typeof window !== 'undefined' ? window : globalThis);
