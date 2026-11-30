// D2: nothing from the upstream China-specific data, site, or fonts is present (01 §2).
import { listFiles, read, isText, report } from './lib/walk.mjs';

// File-level: upstream paths that must not exist here (01 §2 table).
const FORBIDDEN_PATHS = [
  /^data\/atlas\//, /^js\/snapshots\//, /^js\/atlas_snapshots\.js$/, /prefecture_baseline\.json$/, /topology_baseline\.json$/,
  /^js\/china_geo_data\.js$/, /^assets\/audio\//, /\.mp3$/, /^assets\/terrain\//, /terrain_relief/, /build_terrain_tiles\.py$/,
  /^js\/(map_data|lore_core|lore_detail|event_pinyin|i18n_dict|zh_hant|milestone_sources|atlas_person|atlas_genealogy|atlas_narrator|atlas_search|atlas_api|atlas_boot|atlas_feedback|atlas_track)\.js$/,
  /^data\/sources\//, /^data\/topics\//, /^topics\//, /^scripts\/topics\//, /^scripts\/search-pinyin\//,
  /^CONTRIBUTING/, /^README\..+\.md$/, /^assets\/(hero_|preview_|og_preview|icons\/|favicon\.svg)/,
  /^manifest\.webmanifest$/, /^sitemap\.xml$/, /^robots\.txt$/, /^llms\.txt$/, /^Dockerfile$/, /^docker-compose\.yml$/,
  /^\.github\//, /^docs\//, /^geojson\//, /^skills\//, /^workers\//,
];

// Content-level (01 §2 + 00 §6 D2). Case-insensitive, word-bounded for the short romanised names.
const CONTENT = /CHGIS|Hartwell|DataV|guqin|jiangshan|江山|朝代|朝|郡|州府|dynast(y|ies)|\bQin\b|\bHan\b|\bTang\b|\bSong\b|\bYuan\b|\bMing\b|\bQing\b|prefecture/i;
const FONTS = /Noto Serif SC|Songti|KaiTi|STKaiti|Ma Shan Zheng|PingFang|Microsoft YaHei/;

// Whitelist (each entry explains why the hit is legitimate):
const CONTENT_EXEMPT_FILES = new Set([
  'NOTICE.md', // required upstream credit (name, URL, commit)
  'LICENSE', // upstream GPL text, byte-for-byte
  'scripts/check_strip.mjs', // this file holds the patterns
  'pages/attribution.html', // generated from docs/legal-attribution.md; credits the upstream project by name
  'pages/zh/attribution.html', // V3: same English attribution body inside the Chinese page shell
]);
// V3 i18n: legitimate multilingual files. Only the single CJK characters 朝 / 郡 are skipped there (they occur in
// ordinary Chinese words), plus "dynasty" in polity-names.json (third-party Cliopatria names such as "Hafsid Dynasty").
// Every other CONTENT term (CHGIS, Hartwell, DataV, guqin, jiangshan, 江山, 朝代, 州府, Qin…Qing, prefecture) and FONTS
// stay enforced in these files.
const CONTENT_ML = /CHGIS|Hartwell|DataV|guqin|jiangshan|江山|朝代|州府|dynast(y|ies)|\bQin\b|\bHan\b|\bTang\b|\bSong\b|\bYuan\b|\bMing\b|\bQing\b|prefecture/i;
const CONTENT_ML_NAMES = /CHGIS|Hartwell|DataV|guqin|jiangshan|江山|朝代|州府|\bQin\b|\bHan\b|\bTang\b|\bSong\b|\bYuan\b|\bMing\b|\bQing\b|prefecture/i;
function contentRe(f) {
  if (f === 'packs/italy/polity-names.json') return CONTENT_ML_NAMES;
  if (f === 'packs/italy/ui-copy.zh.json' || /^media\/[^/]+\.zh\.vtt$/.test(f) || /^pages\/zh\/[^/]+\.html$/.test(f)) return CONTENT_ML;
  return CONTENT;
}
const CONTENT_EXEMPT_LINE = [
  // GPL derivation headers in adapted files must name the upstream repo (00 §2.2 rule 1).
  /Derived from DeanChensj\/jiangshan-map@b51504d/,
  // brand.json upstream block (00 §1.2 frozen contract).
  /^\s*"(name|url)": "(江山时序 Jiangshan Atlas|https:\/\/github\.com\/DeanChensj\/jiangshan-map)"/,
  // ui-copy legal.attr_upstream: the user-facing GPL credit line (copy workstation's G1).
  /^\s*"attr_upstream": "Frontend derived from Jiangshan Atlas under GNU GPL-3\.0\."/,
];
// V3: the same GPL credit line translated in packs/italy/ui-copy.<lang>.json (must still name "Jiangshan Atlas" + GPL-3.0).
const ATTR_TRANSLATED_FILE = /^packs\/italy\/ui-copy\.(zh|de|fr|it|es)\.json$/;
const ATTR_TRANSLATED_LINE = /^\s*"attr_upstream": "[^"]*Jiangshan Atlas[^"]*GNU GPL-3\.0[^"]*",?\s*$/;
// Third-party CC BY data: Cliopatria polity names (e.g. "Hafsid Dynasty") are Italian-region data, not upstream content.
const DATA_FIXTURE = /^tests\/fixtures\/data\/.+\.json$/;

const failures = [];
const files = listFiles();
for (const f of files) {
  if (FORBIDDEN_PATHS.some((re) => re.test(f))) failures.push(`forbidden upstream path present: ${f}`);
}
// .vtt subtitle files are scanned too (V3).
for (const f of files.filter((x) => isText(x) || x.endsWith('.vtt'))) {
  const re = contentRe(f);
  const lines = read(f).split('\n');
  lines.forEach((line, i) => {
    if (FONTS.test(line) && f !== 'scripts/check_strip.mjs') failures.push(`${f}:${i + 1} CJK font stack: ${line.trim().slice(0, 100)}`);
    if (CONTENT_EXEMPT_FILES.has(f) || DATA_FIXTURE.test(f)) return;
    if (!re.test(line)) return;
    if (CONTENT_EXEMPT_LINE.some((re) => re.test(line))) return;
    if (ATTR_TRANSLATED_FILE.test(f) && ATTR_TRANSLATED_LINE.test(line)) return;
    failures.push(`${f}:${i + 1} ${line.trim().slice(0, 120)}`);
  });
}
report('check_strip', failures);
