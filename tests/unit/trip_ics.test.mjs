import test from 'node:test';
import assert from 'node:assert/strict';
import { load, json } from './_load.mjs';

const ICS = load('js/trip_ics.js');
const COPY = load('js/core/copy.js');
const brand = json('packs/_shared/brand.json');
COPY.load(json('packs/italy/ui-copy.json'), { brand: brand.name, domain: brand.domain });

const NOW = Date.UTC(2026, 11, 1, 8, 30, 0);
const text = ICS.build({ brand, packName: 'Italy', departDate: '2026-12-11', todayDate: '2026-12-01', url: 'http://127.0.0.1:8787/italy/daily', t: COPY.t, now: NOW, uid: 'fixed-uid' });
const unfolded = text.replace(/\r\n /g, '');
const lines = unfolded.split('\r\n');

test('CRLF line endings everywhere, file ends with CRLF, no bare LF', () => {
  assert.ok(text.endsWith('\r\n'));
  assert.equal(text.replace(/\r\n/g, '').includes('\n'), false);
});

test('calendar header properties (RFC 5545 3.6, 3.7)', () => {
  assert.equal(lines[0], 'BEGIN:VCALENDAR');
  assert.ok(lines.includes('VERSION:2.0'));
  assert.ok(lines.includes(`PRODID:-//${brand.name}//Trip Countdown//EN`));
  assert.ok(lines.includes('CALSCALE:GREGORIAN'));
  assert.ok(lines.includes(`X-WR-CALNAME:${brand.name} · Italy`));
  assert.equal(lines.filter((l) => l === 'BEGIN:VEVENT').length, 1);
  assert.equal(lines.at(-2), 'END:VCALENDAR');
});

test('event: UID@domain, UTC DTSTAMP, floating DTSTART tomorrow 09:00, 10 min, daily until departure 23:59:59 floating', () => {
  assert.ok(lines.includes(`UID:fixed-uid@${brand.domain}`));
  assert.ok(lines.includes('DTSTAMP:20261201T083000Z'));
  assert.ok(lines.includes('DTSTART:20261202T090000'));
  assert.equal(lines.some((l) => /^DTSTART;TZID|^DTSTART:.*Z$/.test(l)), false, 'DTSTART must be floating');
  assert.ok(lines.includes('DURATION:PT10M'));
  assert.ok(lines.includes('RRULE:FREQ=DAILY;UNTIL=20261211T235959'));
  assert.ok(lines.includes('URL:http://127.0.0.1:8787/italy/daily'));
  assert.ok(lines.includes(`SUMMARY:${brand.name}: today's Italy history question`));
});

test('VALARM: DISPLAY at event start with the alarm text', () => {
  const a = lines.indexOf('BEGIN:VALARM');
  const z = lines.indexOf('END:VALARM');
  const block = lines.slice(a, z + 1);
  assert.ok(a > 0 && z > a);
  assert.ok(block.includes('ACTION:DISPLAY'));
  assert.ok(block.includes('TRIGGER:PT0M'));
  assert.ok(block.some((l) => l.startsWith('DESCRIPTION:Time for today')));
});

test('folding: no physical line over 75 octets; continuation starts with one space; multi-byte chars never split', () => {
  const long = `X-TEST:${'é'.repeat(60)}${'a'.repeat(60)}`;
  const folded = ICS.foldLine(long);
  const enc = new TextEncoder();
  for (const l of folded.split('\r\n')) assert.ok(enc.encode(l).length <= 75, `${enc.encode(l).length}`);
  assert.equal(folded.split('\r\n').slice(1).every((l) => l.startsWith(' ')), true);
  assert.equal(folded.replace(/\r\n /g, ''), long);
  for (const l of text.split('\r\n')) assert.ok(enc.encode(l).length <= 75);
});

test('TEXT escaping of backslash, semicolon, comma and newline', () => {
  assert.equal(ICS.escapeText('a\\b;c,d\ne'), 'a\\\\b\\;c\\,d\\ne');
});

test('departure validation: after today, at most 180 days ahead', () => {
  assert.equal(ICS.validateDepart('2026-12-01', '2026-12-01'), 'countdown.date_invalid');
  assert.equal(ICS.validateDepart('2026-11-30', '2026-12-01'), 'countdown.date_invalid');
  assert.equal(ICS.validateDepart('2026-12-02', '2026-12-01'), null);
  assert.equal(ICS.validateDepart(ICS.addDays('2026-12-01', 180), '2026-12-01'), null);
  assert.equal(ICS.validateDepart(ICS.addDays('2026-12-01', 181), '2026-12-01'), 'countdown.date_too_far');
  assert.equal(ICS.validateDepart('2026-02-30', '2026-01-01'), 'countdown.date_invalid');
  assert.equal(ICS.validateDepart('garbage', '2026-01-01'), 'countdown.date_invalid');
});

test('trip storage stays local: pp.trip.<pack> = {depart, created}', () => {
  const mem = new Map();
  const store = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, v) };
  ICS.saveTrip('italy', '2026-12-11', store);
  const raw = JSON.parse(mem.get('pp.trip.italy'));
  assert.equal(raw.depart, '2026-12-11');
  assert.equal(typeof raw.created, 'number');
  assert.equal(ICS.loadTrip('italy', store).depart, '2026-12-11');
});
