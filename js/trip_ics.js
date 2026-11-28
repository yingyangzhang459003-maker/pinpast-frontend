/**
 * Trip Countdown calendar (.ics, RFC 5545). Built entirely in the browser; the departure date never leaves it.
 * GPL-3.0 (see LICENSE). New file, not derived from upstream code.
 */
(function (root) {
  'use strict';

  const MAX_DAYS = 180;
  const STORE_KEY = (packId) => `pp.trip.${packId}`;

  function parseDate(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
    if (!m) return null;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCMonth() === +m[2] - 1 ? d : null;
  }
  function fmtDate(d) {
    return d.toISOString().slice(0, 10);
  }
  function addDays(s, n) {
    const d = parseDate(s);
    d.setUTCDate(d.getUTCDate() + n);
    return fmtDate(d);
  }
  function daysBetween(a, b) {
    return Math.round((parseDate(b) - parseDate(a)) / 86400000);
  }
  const compact = (s) => s.replace(/-/g, '');

  // null when valid, else the copy key to show.
  function validateDepart(depart, today) {
    if (!parseDate(depart) || !parseDate(today)) return 'countdown.date_invalid';
    const diff = daysBetween(today, depart);
    if (diff < 1) return 'countdown.date_invalid';
    if (diff > MAX_DAYS) return 'countdown.date_too_far';
    return null;
  }

  // RFC 5545 3.3.11 TEXT escaping.
  function escapeText(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
  }

  // RFC 5545 3.1: lines longer than 75 octets are folded with CRLF + one space; never split a UTF-8 sequence.
  function foldLine(line) {
    const enc = new TextEncoder();
    if (enc.encode(line).length <= 75) return line;
    const parts = [];
    let cur = '';
    let curBytes = 0;
    let limit = 75;
    for (const ch of line) {
      const b = enc.encode(ch).length;
      if (curBytes + b > limit) {
        parts.push(cur);
        cur = '';
        curBytes = 0;
        limit = 74; // continuation lines start with a space, which counts toward the 75
      }
      cur += ch;
      curBytes += b;
    }
    parts.push(cur);
    return parts.join('\r\n ');
  }

  function utcStamp(ms) {
    return new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  }

  function uuid() {
    if (root.crypto && typeof root.crypto.randomUUID === 'function') return root.crypto.randomUUID();
    let s = '';
    for (let i = 0; i < 32; i++) s += Math.floor(Math.random() * 16).toString(16);
    return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
  }

  function build(opts) {
    const t = opts.t || root.t;
    const brand = opts.brand;
    const vars = { brand: brand.name, pack: opts.packName, url: opts.url };
    const lines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      `PRODID:-//${escapeText(brand.name)}//Trip Countdown//EN`,
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      `X-WR-CALNAME:${escapeText(t('ics.cal_name_tpl', vars))}`,
      'BEGIN:VEVENT',
      `UID:${opts.uid || uuid()}@${brand.domain}`,
      `DTSTAMP:${utcStamp(opts.now || Date.now())}`,
      // Floating local time (no TZID, no Z): 09:00 wherever the traveller is.
      `DTSTART:${compact(addDays(opts.todayDate, 1))}T090000`,
      'DURATION:PT10M',
      // UNTIL is floating too, matching DTSTART's value type (RFC 5545 3.3.10).
      `RRULE:FREQ=DAILY;UNTIL=${compact(opts.departDate)}T235959`,
      `SUMMARY:${escapeText(t('ics.event_title_tpl', vars))}`,
      `DESCRIPTION:${escapeText(t('ics.event_desc_tpl', vars))}`,
      `URL:${opts.url}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'TRIGGER:PT0M',
      `DESCRIPTION:${escapeText(t('ics.alarm_text', vars))}`,
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ];
    return lines.map(foldLine).join('\r\n') + '\r\n';
  }

  function download(filename, text) {
    const blob = new Blob([text], { type: 'text/calendar;charset=utf-8' });
    const a = document.createElement('a');
    if (typeof a.download === 'string') {
      const url = URL.createObjectURL(blob);
      a.href = url;
      a.download = filename;
      a.rel = 'noopener';
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } else {
      // Older iOS Safari ignores a[download]; let the OS calendar handler take the data URL.
      window.open(`data:text/calendar;charset=utf-8,${encodeURIComponent(text)}`);
    }
  }

  function loadTrip(packId, store) {
    try {
      const v = JSON.parse((store || root.localStorage).getItem(STORE_KEY(packId)) || 'null');
      return v && parseDate(v.depart) ? v : null;
    } catch (_) {
      return null;
    }
  }
  function saveTrip(packId, depart, store) {
    const v = { depart, created: Date.now() };
    (store || root.localStorage).setItem(STORE_KEY(packId), JSON.stringify(v));
    return v;
  }

  const PP_ICS = {
    MAX_DAYS, build, download, foldLine, escapeText, validateDepart, addDays, daysBetween, parseDate, loadTrip, saveTrip,
  };
  root.PP_ICS = PP_ICS;
  if (typeof module !== 'undefined' && module.exports) module.exports = PP_ICS;
})(typeof window !== 'undefined' ? window : globalThis);
