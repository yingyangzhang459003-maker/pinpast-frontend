// D4: ui-copy.json has every key frozen in 00 §3.2 with a non-empty value, and every key the code uses exists.
import { listFiles, read, report } from './lib/walk.mjs';

// 00-MASTER-PLAN §3.2 frozen key list, expanded ("a / b" groups and ranges written out).
const G = (prefix, names) => names.split(' ').map((n) => `${prefix}.${n}`);
const FROZEN = [
  ...G('meta', 'schema locale content_version'),
  ...G('brand', 'tagline pitch_short og_title og_description'),
  ...G('nav', 'home daily5 warmup countdown atlas pricing account support menu back'),
  ...G('city', 'rome florence venice milan naples turin genoa palermo bologna pisa siena verona'),
  ...G('pack.italy', 'name atlas_title atlas_sub'),
  ...G('home', 'hero_title hero_sub daily_cta daily_done_tpl warmup_line warmup_cta countdown_line countdown_cta atlas_line atlas_cta'),
  ...G('quest', 'start_cta resume_cta meta_tpl free_badge locked_badge locked_cta list_title'),
  ...G('play', 'year_tpl prompt tap_hint drag_hint confirm_btn cancel_btn timer_hint timer_soft km_one km_other pts_tpl perfect next_btn finish_btn progress_tpl loading_map'),
  ...G('card', 'what_label polity_label now_label polity_hidden source_label source_link_tpl open_map_tpl report_btn report_title report_thanks'),
  ...G('card.report_reason', 'wrong_place wrong_year wrong_polity wording other'),
  ...G('result', 'title_tpl total_tpl percentile_tpl streak_tpl unranked_note btn_buddy btn_calendar btn_map_tpl btn_share btn_poster copied share_text_tpl'),
  ...G('result.kind', 'daily5 warmup quest countdown'),
  ...G('rank.ladder', '0 1 2 3 4 5'),
  ...G('challenge', 'landing_title landing_sub_tpl start_cta compare_win compare_lose compare_tie friends_title friend_row_tpl invite_text_tpl expired'),
  ...G('countdown', 'setup_title setup_sub date_label date_invalid date_too_far days_left_one days_left_other today_title done_title done_sub change_date'),
  ...G('ics', 'cal_name_tpl event_title_tpl event_desc_tpl alarm_text download_done'),
  ...G('poster', 'title subtitle_tpl rank_label score_tpl footer_tpl attribution save_btn share_btn close_btn'),
  ...G('paywall', 'title sub pass_name pass_price_tpl pass_b1 pass_b2 pass_b3 pro_name pro_monthly_tpl pro_annual_tpl pro_b1 pro_b2 pro_b3 upgrade_credit_tpl cta_pass cta_pro_monthly cta_pro_annual tax_note refund_note restore_link close'),
  ...G('account', 'title entitlements_title restore_title restore_email_label restore_btn restore_sent refund_btn refund_confirm refund_pending refund_done refund_ineligible manage_sub_btn upgrade_offer_tpl'),
  ...G('account.ent', 'pass_italy pro'),
  ...G('err', 'network locked token_expired token_invalid already_played not_found rate_limited bad_request server offline payment_unavailable refund_failed'),
  ...G('empty', 'no_daily no_countdown no_quests no_friends'),
  ...G('legal', 'attr_cliopatria attr_istat attr_wikidata attr_wikipedia attr_upstream borders_disclaimer'),
  ...G('legal.footer', 'privacy refund attribution source support'),
  ...G('a11y', 'map_label pin_label close timeline_label year_slider'),
];
// Placeholders each templated key must keep (00 §3.2). Prices must use {price}, never digits.
const NEEDS = {
  'home.daily_done_tpl': ['score'], 'quest.meta_tpl': ['n', 'min'], 'play.year_tpl': ['year'], 'play.km_one': ['km'], 'play.km_other': ['km'],
  'play.pts_tpl': ['pts'], 'play.progress_tpl': ['i', 'n'], 'card.source_link_tpl': ['title'], 'card.open_map_tpl': ['year'],
  'result.title_tpl': ['kind_label', 'date'], 'result.total_tpl': ['total', 'max'], 'result.percentile_tpl': ['p'], 'result.streak_tpl': ['n'],
  'result.btn_map_tpl': ['year'], 'result.share_text_tpl': ['brand', 'kind_label', 'date', 'emoji', 'total', 'max', 'url'],
  'challenge.landing_sub_tpl': ['score'], 'challenge.friend_row_tpl': ['score', 'emoji'], 'challenge.invite_text_tpl': ['url'],
  'countdown.days_left_one': ['n'], 'countdown.days_left_other': ['n'], 'ics.cal_name_tpl': ['brand', 'pack'], 'ics.event_title_tpl': ['brand', 'pack'],
  'ics.event_desc_tpl': ['url'], 'poster.subtitle_tpl': ['pack', 'date'], 'poster.score_tpl': ['total', 'max'], 'poster.footer_tpl': ['domain', 'code'],
  'paywall.pass_price_tpl': ['price'], 'paywall.pro_monthly_tpl': ['price'], 'paywall.pro_annual_tpl': ['price'],
  'paywall.upgrade_credit_tpl': ['amount', 'days'], 'account.upgrade_offer_tpl': ['amount', 'date'],
};

const copy = JSON.parse(read('packs/italy/ui-copy.json'));
const pack = JSON.parse(read('packs/italy/pack.json'));
const flat = {};
(function walk(node, prefix) {
  for (const [k, v] of Object.entries(node)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object') walk(v, key);
    else flat[key] = v;
  }
})(copy, '');

const failures = [];
const warnings = [];
for (const k of FROZEN) {
  if (!(k in flat)) failures.push(`missing frozen key: ${k}`);
  else if (typeof flat[k] !== 'string' || !flat[k].trim()) failures.push(`empty value: ${k}`);
}
for (const [k, vars] of Object.entries(NEEDS)) {
  for (const v of vars) if (k in flat && !String(flat[k]).includes(`{${v}}`)) failures.push(`${k} lacks {${v}}`);
}
for (const k of ['paywall.pass_price_tpl', 'paywall.pro_monthly_tpl', 'paywall.pro_annual_tpl', 'paywall.upgrade_credit_tpl']) {
  if (/\$\s*\d|\d+\.\d{2}/.test(flat[k] || '')) failures.push(`${k} hard-codes a price`);
}
if (flat['meta.content_version'] !== pack.content_version) failures.push(`meta.content_version ${flat['meta.content_version']} != pack ${pack.content_version}`);
for (const c of pack.cities) if (!(c.name_key in flat)) failures.push(`pack.cities name_key missing: ${c.name_key}`);
const extra = Object.keys(flat).filter((k) => !FROZEN.includes(k));
if (extra.length) warnings.push(`keys added beyond 00 §3.2 (allowed, must be listed in the copy receipt): ${extra.join(', ')}`);

// Keys referenced by code: t('…'), t(`…`) without interpolation, data-copy="…", data-copy-attr="attr:key".
const used = new Set();
const dynamicPrefixes = new Set();
for (const f of listFiles().filter((x) => /^js\/.+\.js$/.test(x) || x === 'index.html')) {
  // Comments may show example keys; scan code only.
  const src = read(f).replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/<!--[\s\S]*?-->/g, '');
  for (const m of src.matchAll(/\bt\(\s*(['"`])([a-z0-9_.]+)(\$\{)?/g)) {
    if (m[3]) dynamicPrefixes.add(m[2]);
    else used.add(m[2]);
  }
  for (const m of src.matchAll(/'((?:err|empty|card|play|result|account|countdown|challenge|paywall|legal|nav|home|quest|ics|poster|a11y|pack|brand|rank|city)\.[a-z0-9_.]+)'/g)) used.add(m[1]);
  for (const m of src.matchAll(/data-copy="([a-z0-9_.]+)"/g)) used.add(m[1]);
  for (const m of src.matchAll(/data-copy-attr="([^"]+)"/g)) for (const pair of m[1].split(';')) used.add(pair.split(':')[1].trim());
}
for (const k of used) {
  if (k.endsWith('.')) continue;
  const plural = `${k}_one` in flat && `${k}_other` in flat;
  const isPrefix = Object.keys(flat).some((x) => x.startsWith(`${k}.`));
  if (!(k in flat) && !plural && !isPrefix) failures.push(`code uses unknown key: ${k}`);
}
const unused = FROZEN.filter((k) => !used.has(k) && !used.has(k.replace(/_(one|other)$/, ''))
  && ![...dynamicPrefixes].some((p) => k.startsWith(p)) && !k.startsWith('meta.') && !k.startsWith('city.'));
if (unused.length) warnings.push(`frozen keys not referenced by the frontend yet: ${unused.join(', ')}`);
console.log(`  ${FROZEN.length} frozen keys, ${Object.keys(flat).length} keys in ui-copy.json, ${used.size} literal keys used in code`);
report('check_copy_keys', failures, warnings);
