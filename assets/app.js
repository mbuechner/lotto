/* global $, bootstrap */

(function () {
  'use strict';

  const STORAGE_KEY = 'lottoChecker:v1';
  const API_BASE = 'https://www.lotto.de/api/stats/entities.lotto/draws/';
  const TZ = 'Europe/Berlin';
  const DateTime = (typeof luxon !== 'undefined' && luxon.DateTime) ? luxon.DateTime : null;

  function todayIsoBerlinDate() {
    if (DateTime) {
      return DateTime.now().setZone(TZ).toISODate();
    }
    // Fallback: local timezone (best effort)
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString().slice(0, 10);
  }

  function addDaysBerlin(isoDate, days) {
    if (DateTime) {
      return DateTime.fromISO(isoDate, { zone: TZ }).plus({ days }).toISODate();
    }
    // Fallback: treat as UTC date
    const [y, m, d] = isoDate.split('-').map(n => parseInt(n, 10));
    const ms = Date.UTC(y, m - 1, d) + days * 86400000;
    return new Date(ms).toISOString().slice(0, 10);
  }

  function isoToTimestampBerlinMidnight(isoDate) {
    if (DateTime) {
      // API keying expects Berlin-midnight timestamps (which are 23:00/22:00 UTC depending on DST)
      return DateTime.fromISO(isoDate, { zone: TZ }).startOf('day').toUTC().toMillis();
    }
    const [y, m, d] = isoDate.split('-').map(n => parseInt(n, 10));
    return Date.UTC(y, m - 1, d);
  }

  function formatDrawDateLabel(tsMillis) {
    if (DateTime) {
      return DateTime.fromMillis(tsMillis).setZone(TZ).setLocale('de').toFormat('ccc, dd.LL.yyyy');
    }
    try {
      return new Intl.DateTimeFormat('de-DE', {
        weekday: 'short',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      }).format(new Date(tsMillis));
    } catch {
      return new Date(tsMillis).toISOString().slice(0, 10);
    }
  }

  function showAlert(kind, title, message) {
    const html = `
      <div class="alert alert-${kind} alert-dismissible fade show" role="alert">
        <div class="fw-semibold">${escapeHtml(title)}</div>
        <div>${escapeHtml(message)}</div>
        <button type="button" class="btn-close" data-bs-dismiss="alert" aria-label="Close"></button>
      </div>`;
    $('#alertArea').append(html);
  }

  function clearAlerts() {
    $('#alertArea').empty();
  }

  function escapeHtml(s) {
    return String(s)
      .replaceAll('&', '&amp;')
      .replaceAll('<', '&lt;')
      .replaceAll('>', '&gt;')
      .replaceAll('"', '&quot;')
      .replaceAll("'", '&#039;');
  }

  function fmtEur(amount) {
    if (amount === null || amount === undefined || Number.isNaN(amount)) return '–';
    try {
      return new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' }).format(amount);
    } catch {
      return `${amount} EUR`;
    }
  }

  function renderBalls(nums, highlightSet) {
    const set = highlightSet instanceof Set ? highlightSet : null;
    return nums
      .map(n => {
        const hit = set ? set.has(n) : false;
        const cls = hit ? 'num-pill text-bg-success border-0' : 'num-pill';
        return `<span class="${cls}">${escapeHtml(n)}</span>`;
      })
      .join('');
  }

  function renderSz(sz, isHit) {
    const cls = isHit ? 'num-pill text-bg-success border-0' : 'num-pill';
    return `<span class="${cls}">${escapeHtml(sz)}</span>`;
  }

  function parseCommaList(raw) {
    if (!raw) return [];
    return raw
      .split(',')
      .map(s => s.trim())
      .filter(Boolean);
  }

  function parseTip6aus49(tipRaw) {
    const matches = tipRaw.match(/\d+/g);
    if (!matches) return { ok: false, error: 'Keine Zahlen gefunden.' };

    const ints = matches.map(s => parseInt(s, 10));
    if (ints.length !== 7) {
      return { ok: false, error: 'Pro Tipp genau 7 Zahlen erwartet: 6 Zahlen + Superzahl.' };
    }

    const six = ints.slice(0, 6);
    const superzahl = ints[6];

    for (const n of six) {
      if (!(n >= 1 && n <= 49)) return { ok: false, error: 'Zahlen müssen zwischen 1 und 49 liegen.' };
    }
    const unique = new Set(six);
    if (unique.size !== 6) return { ok: false, error: 'Die 6 Zahlen müssen eindeutig sein.' };

    if (!(superzahl >= 0 && superzahl <= 9)) return { ok: false, error: 'Superzahl muss zwischen 0 und 9 liegen.' };

    return { ok: true, numbers: six, superzahl };
  }

  function parseTipDigits(tipRaw, digits) {
    const only = String(tipRaw).replace(/\D/g, '');
    if (only.length !== digits) {
      return { ok: false, error: `Genau ${digits} Ziffern erwartet.` };
    }
    return { ok: true, value: only };
  }

  function longestSuffixMatch(a, b) {
    const aa = String(a);
    const bb = String(b);
    const n = Math.min(aa.length, bb.length);
    let count = 0;
    for (let i = 1; i <= n; i++) {
      if (aa[aa.length - i] !== bb[bb.length - i]) break;
      count++;
    }
    return count;
  }

  function getDrawDates(fromIso, toIso, includeWed, includeSat) {
    const fromTs = isoToTimestampBerlinMidnight(fromIso);
    const toTs = isoToTimestampBerlinMidnight(toIso);
    if (toTs < fromTs) return { ok: false, error: 'Das Bis-Datum muss nach dem Von-Datum liegen.' };

    const dates = [];

    if (DateTime) {
      let cur = DateTime.fromISO(fromIso, { zone: TZ }).startOf('day');
      const end = DateTime.fromISO(toIso, { zone: TZ }).startOf('day');
      while (cur <= end) {
        const weekday = cur.weekday; // 1=Mon ... 7=Sun
        const isWed = weekday === 3;
        const isSat = weekday === 6;
        if ((includeWed && isWed) || (includeSat && isSat)) {
          dates.push(cur.toUTC().toMillis());
        }
        cur = cur.plus({ days: 1 });
      }
      return { ok: true, dates };
    }

    // Fallback: UTC day loop
    for (let ts = fromTs; ts <= toTs; ts += 86400000) {
      const day = new Date(ts).getUTCDay();
      const isWed = day === 3;
      const isSat = day === 6;
      if ((includeWed && isWed) || (includeSat && isSat)) {
        dates.push(ts);
      }
    }

    return { ok: true, dates };
  }

  function extractLottoDraw(resp) {
    if (!resp) return null;

    let obj = resp;
    if (typeof obj === 'string') {
      try {
        obj = JSON.parse(obj);
      } catch {
        return null;
      }
    }

    const normalizeToArray = (x) => {
      if (!x) return [];
      if (Array.isArray(x)) return x;
      if (typeof x === 'object') {
        // Handle rare "array-like object" cases (numeric keys)
        const keys = Object.keys(x);
        const numericKeys = keys.filter(k => /^\d+$/.test(k)).sort((a, b) => Number(a) - Number(b));
        if (numericKeys.length) return numericKeys.map(k => x[k]);
        return [x];
      }
      return [];
    };

    const getValueProperty = (o) => {
      if (!o || typeof o !== 'object') return undefined;
      if (o.value !== undefined) return o.value;
      if (o.Value !== undefined) return o.Value;
      // Case-insensitive fallback
      for (const k of Object.keys(o)) {
        if (k.toLowerCase() === 'value') return o[k];
      }
      return undefined;
    };

    const directRaw = getValueProperty(obj);
    let arr = normalizeToArray(directRaw);

    // Some clients might already return the inner array/object
    if (!arr.length && Array.isArray(obj)) {
      arr = obj;
    }

    // Deep-search fallback: find first object that looks like a draw.
    const looksLikeDraw = (d) => {
      return !!(d && typeof d === 'object' && (Array.isArray(d.drawNumbersCollection) || d.game77 || d.super6) && (d.gameType || d.drawDate));
    };

    const deepFind = (node, depth) => {
      if (!node || depth <= 0) return null;
      if (Array.isArray(node)) {
        for (const it of node) {
          const found = deepFind(it, depth - 1);
          if (found) return found;
        }
        return null;
      }
      if (typeof node !== 'object') return null;
      if (looksLikeDraw(node)) return node;
      for (const v of Object.values(node)) {
        const found = deepFind(v, depth - 1);
        if (found) return found;
      }
      return null;
    };

    if (!arr.length) {
      const found = deepFind(obj, 5);
      return found;
    }

    // Prefer actual 6aus49 draw objects
    const lotto = arr.find(d => (d?.gameType?.name || '').toUpperCase().includes('LOTTO 6AUS49'));
    if (lotto) return lotto;

    const withNumbers = arr.find(d => Array.isArray(d?.drawNumbersCollection) && d.drawNumbersCollection.length >= 6);
    return withNumbers || arr[0] || null;
  }

  function fetchDraw(tsUtcMidnight) {
    const url = `${API_BASE}${tsUtcMidnight}`;
    return $.ajax({
      url,
      method: 'GET',
      dataType: 'json',
      timeout: 20000,
    });
  }

  function pickPrize(oddsEntry) {
    if (!oddsEntry) return null;
    const jackpot = oddsEntry.jackpot;
    const odds = oddsEntry.odds;

    if (typeof jackpot === 'number' && jackpot > 0) return jackpot;
    if (typeof odds === 'number' && odds > 0) return odds;
    if (typeof jackpot === 'number' && jackpot === 0 && typeof odds === 'number') return odds;
    return null;
  }

  function findOddsEntry(oddsCollection, winningClass) {
    if (!Array.isArray(oddsCollection)) return null;
    return oddsCollection.find(o => o && o.winningClass === winningClass) || null;
  }

  function classFor6aus49(matches, superzahlMatch) {
    if (matches === 6 && superzahlMatch) return 1;
    if (matches === 6) return 2;
    if (matches === 5 && superzahlMatch) return 3;
    if (matches === 5) return 4;
    if (matches === 4 && superzahlMatch) return 5;
    if (matches === 4) return 6;
    if (matches === 3 && superzahlMatch) return 7;
    if (matches === 3) return 8;
    if (matches === 2 && superzahlMatch) return 9;
    return null;
  }

  function clearTables() {
    $('#tbody649').empty();
    $('#tbody77').empty();
    $('#tbodyS6').empty();
  }

  function setLoading(isLoading) {
    $('#loading').toggleClass('d-none', !isLoading);
    $('#btnCheck').prop('disabled', isLoading);
  }

  function setSummary(text) {
    $('#summary').text(text || '–');
  }

  function saveState() {
    const state = {
      tips6aus49: $('#tips6aus49').val(),
      tipsSpiel77: $('#tipsSpiel77').val(),
      tipsSuper6: $('#tipsSuper6').val(),
      dateFrom: $('#dateFrom').val(),
      dateTo: $('#dateTo').val(),
      drawWed: $('#drawWed').prop('checked'),
      drawSat: $('#drawSat').prop('checked'),
    };
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function loadState() {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return null;
    }
  }

  function resetState() {
    localStorage.removeItem(STORAGE_KEY);
  }

  function initDefaults() {
    const today = todayIsoBerlinDate();
    $('#dateTo').val(today);
    $('#dateFrom').val(addDaysBerlin(today, -7));
  }

  function renderNoResultsRow($tbody, colspan, text) {
    $tbody.append(`<tr><td colspan="${colspan}" class="text-body-secondary">${escapeHtml(text)}</td></tr>`);
  }

  async function onCheck() {
    clearAlerts();
    clearTables();
    setSummary('–');

    const includeWed = $('#drawWed').prop('checked');
    const includeSat = $('#drawSat').prop('checked');

    if (!includeWed && !includeSat) {
      showAlert('warning', 'Keine Ziehung ausgewählt', 'Bitte Mittwoch und/oder Samstag auswählen.');
      renderNoResultsRow($('#tbody649'), 7, 'Keine Ziehungen ausgewählt.');
      renderNoResultsRow($('#tbody77'), 6, 'Keine Ziehungen ausgewählt.');
      renderNoResultsRow($('#tbodyS6'), 6, 'Keine Ziehungen ausgewählt.');
      return;
    }

    const dateFrom = $('#dateFrom').val();
    const dateTo = $('#dateTo').val();
    if (!dateFrom || !dateTo) {
      showAlert('warning', 'Zeitraum unvollständig', 'Bitte Von- und Bis-Datum setzen.');
      return;
    }

    const drawDates = getDrawDates(dateFrom, dateTo, includeWed, includeSat);
    if (!drawDates.ok) {
      showAlert('danger', 'Ungültiger Zeitraum', drawDates.error);
      return;
    }
    if (drawDates.dates.length === 0) {
      showAlert('info', 'Keine Ziehungen im Zeitraum', 'Im gewählten Zeitraum gibt es keine passenden Ziehungen.');
      renderNoResultsRow($('#tbody649'), 7, 'Keine Ziehungen im Zeitraum.');
      renderNoResultsRow($('#tbody77'), 6, 'Keine Ziehungen im Zeitraum.');
      renderNoResultsRow($('#tbodyS6'), 6, 'Keine Ziehungen im Zeitraum.');
      return;
    }

    const tipStrings649 = parseCommaList($('#tips6aus49').val());
    const tipStrings77 = parseCommaList($('#tipsSpiel77').val());
    const tipStringsS6 = parseCommaList($('#tipsSuper6').val());

    const tips649 = [];
    const tips77 = [];
    const tipsS6 = [];

    for (const s of tipStrings649) {
      const parsed = parseTip6aus49(s);
      if (!parsed.ok) {
        showAlert('warning', '6aus49-Tipp übersprungen', `${s} → ${parsed.error}`);
        continue;
      }
      tips649.push({ raw: s, numbers: parsed.numbers, superzahl: parsed.superzahl });
    }

    for (const s of tipStrings77) {
      const parsed = parseTipDigits(s, 7);
      if (!parsed.ok) {
        showAlert('warning', 'Spiel77-Tipp übersprungen', `${s} → ${parsed.error}`);
        continue;
      }
      tips77.push({ raw: s, value: parsed.value });
    }

    for (const s of tipStringsS6) {
      const parsed = parseTipDigits(s, 6);
      if (!parsed.ok) {
        showAlert('warning', 'Super6-Tipp übersprungen', `${s} → ${parsed.error}`);
        continue;
      }
      tipsS6.push({ raw: s, value: parsed.value });
    }

    if (tips649.length === 0 && tips77.length === 0 && tipsS6.length === 0) {
      showAlert('warning', 'Keine gültigen Tipps', 'Bitte mindestens einen gültigen Tipp eingeben.');
      renderNoResultsRow($('#tbody649'), 7, 'Keine gültigen 6aus49-Tipps.');
      renderNoResultsRow($('#tbody77'), 6, 'Keine gültigen Spiel77-Tipps.');
      renderNoResultsRow($('#tbodyS6'), 6, 'Keine gültigen Super6-Tipps.');
      return;
    }

    setLoading(true);

    let fetched = 0;
    let errors = 0;
    let wins = 0;

    const rows649 = [];
    const rows77 = [];
    const rowsS6 = [];

    // Fetch sequentially (freundlich zur API; Zeitraum ist klein)
    for (const ts of drawDates.dates) {
      try {
        const resp = await fetchDraw(ts);
        fetched++;

        const draw = extractLottoDraw(resp);
        if (!draw) {
          errors++;
          const dateLabel = formatDrawDateLabel(ts);
          const url = `${API_BASE}${ts}`;
          const msg = `Keine Ziehung in API-Antwort. (ts=${ts})`;
          if (tips649.length) rows649.push({ kind: 'error', date: dateLabel, message: msg, url });
          if (tips77.length) rows77.push({ kind: 'error', date: dateLabel, message: msg, url });
          if (tipsS6.length) rowsS6.push({ kind: 'error', date: dateLabel, message: msg, url });
          continue;
        }

        const drawDateForLabel = (typeof draw.drawDate === 'number') ? draw.drawDate : ts;
        const dateLabel = formatDrawDateLabel(drawDateForLabel);

        // 6aus49
        if (tips649.length) {
          const drawnNums = (draw.drawNumbersCollection || [])
            .slice()
            .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
            .map(x => x.drawNumber);
          const sz = draw.superNumber;

          for (const tip of tips649) {
            const drawnSet = new Set(drawnNums);
            const matches = tip.numbers.filter(n => drawnSet.has(n)).length;
            const szMatch = sz === tip.superzahl;
            const cls = classFor6aus49(matches, szMatch);

            let clsLabel = '–';
            let prize = null;
            if (cls) {
              const oddsEntry = findOddsEntry(draw.oddsCollection, cls);
              clsLabel = oddsEntry?.winningClassDescription?.winningClassShortName || `Klasse ${cls}`;
              prize = pickPrize(oddsEntry);
              if (prize !== null) wins++;
            }

            rows649.push({
              kind: 'ok',
              date: dateLabel,
              drawnNums,
              sz,
              tip,
              matches,
              szMatch,
              cls,
              clsLabel,
              prize,
            });
          }
        }

        // Spiel77
        if (tips77.length) {
          const game77 = draw.game77;
          const win = game77?.numbers;
          if (!win) {
            rows77.push({ kind: 'error', date: dateLabel, message: 'Spiel77-Daten fehlen.' });
          } else {
            for (const tip of tips77) {
              const suffix = longestSuffixMatch(tip.value, win);
              const cls = suffix >= 1 ? (7 - suffix + 1) : null;
              const oddsEntry = cls ? findOddsEntry(game77.oddsCollection, cls) : null;
              const clsLabel = oddsEntry?.winningClassDescription?.winningClassShortName || (cls ? `Klasse ${cls}` : '–');
              const prize = cls ? pickPrize(oddsEntry) : null;
              if (prize !== null) wins++;

              rows77.push({ kind: 'ok', date: dateLabel, win, tip, suffix, cls, clsLabel, prize });
            }
          }
        }

        // Super6
        if (tipsS6.length) {
          const super6 = draw.super6;
          const win = super6?.numbers;
          if (!win) {
            rowsS6.push({ kind: 'error', date: dateLabel, message: 'Super6-Daten fehlen.' });
          } else {
            for (const tip of tipsS6) {
              const suffix = longestSuffixMatch(tip.value, win);
              const cls = suffix >= 1 ? (6 - suffix + 1) : null;
              const oddsEntry = cls ? findOddsEntry(super6.oddsCollection, cls) : null;
              const clsLabel = oddsEntry?.winningClassDescription?.winningClassShortName || (cls ? `Klasse ${cls}` : '–');
              const prize = cls ? pickPrize(oddsEntry) : null;
              if (prize !== null) wins++;

              rowsS6.push({ kind: 'ok', date: dateLabel, win, tip, suffix, cls, clsLabel, prize });
            }
          }
        }
      } catch (e) {
        errors++;
        const dateLabel = formatDrawDateLabel(ts);
        const msg = (e && e.status) ? `HTTP ${e.status}` : 'Netzwerk-/API-Fehler';
        if (tips649.length) rows649.push({ kind: 'error', date: dateLabel, message: msg });
        if (tips77.length) rows77.push({ kind: 'error', date: dateLabel, message: msg });
        if (tipsS6.length) rowsS6.push({ kind: 'error', date: dateLabel, message: msg });
      }
    }

    // Render tables
    const $649 = $('#tbody649');
    const $77 = $('#tbody77');
    const $s6 = $('#tbodyS6');

    if (!tips649.length) {
      renderNoResultsRow($649, 7, 'Keine gültigen 6aus49-Tipps eingegeben.');
    } else if (!rows649.length) {
      renderNoResultsRow($649, 7, 'Keine Ergebnisse.');
    } else {
      for (const r of rows649) {
        if (r.kind === 'error') {
          $649.append(`<tr class="table-warning">
            <td>${escapeHtml(r.date)}</td>
            <td colspan="6" class="text-body-secondary">${escapeHtml(r.message)}</td>
          </tr>`);
          continue;
        }

        const drawnSet = new Set(r.drawnNums);
        const hitSet = new Set(r.tip.numbers.filter(n => drawnSet.has(n)));
        const hitsText = `${r.matches}${r.szMatch ? ' + SZ' : ''}`;
        const classText = r.cls ? r.clsLabel : '–';
        const prizeText = r.cls ? fmtEur(r.prize) : '–';

        const tipBalls = renderBalls(r.tip.numbers, hitSet);
        const tipSz = renderSz(r.tip.superzahl, r.szMatch);

        $649.append(`<tr>
          <td class="mono">${escapeHtml(r.date)}</td>
          <td>${renderBalls(r.drawnNums, hitSet)}</td>
          <td>${renderSz(r.sz, r.szMatch)}</td>
          <td>${tipBalls} ${tipSz}</td>
          <td>${escapeHtml(hitsText)}</td>
          <td>${escapeHtml(classText)}</td>
          <td class="text-end">${escapeHtml(prizeText)}</td>
        </tr>`);
      }
    }

    if (!tips77.length) {
      renderNoResultsRow($77, 6, 'Keine gültigen Spiel77-Tipps eingegeben.');
    } else if (!rows77.length) {
      renderNoResultsRow($77, 6, 'Keine Ergebnisse.');
    } else {
      for (const r of rows77) {
        if (r.kind === 'error') {
          $77.append(`<tr class="table-warning">
            <td>${escapeHtml(r.date)}</td>
            <td colspan="5" class="text-body-secondary">${escapeHtml(r.message)}</td>
          </tr>`);
          continue;
        }

        const prizeText = r.cls ? fmtEur(r.prize) : '–';
        const suffixText = r.suffix ? `${r.suffix}` : '0';
        const clsText = r.cls ? r.clsLabel : '–';

        $77.append(`<tr>
          <td class="mono">${escapeHtml(r.date)}</td>
          <td class="mono">${escapeHtml(r.win)}</td>
          <td class="mono">${escapeHtml(r.tip.value)}</td>
          <td>${escapeHtml(suffixText)}</td>
          <td>${escapeHtml(clsText)}</td>
          <td class="text-end">${escapeHtml(prizeText)}</td>
        </tr>`);
      }
    }

    if (!tipsS6.length) {
      renderNoResultsRow($s6, 6, 'Keine gültigen Super6-Tipps eingegeben.');
    } else if (!rowsS6.length) {
      renderNoResultsRow($s6, 6, 'Keine Ergebnisse.');
    } else {
      for (const r of rowsS6) {
        if (r.kind === 'error') {
          $s6.append(`<tr class="table-warning">
            <td>${escapeHtml(r.date)}</td>
            <td colspan="5" class="text-body-secondary">${escapeHtml(r.message)}</td>
          </tr>`);
          continue;
        }

        const prizeText = r.cls ? fmtEur(r.prize) : '–';
        const suffixText = r.suffix ? `${r.suffix}` : '0';
        const clsText = r.cls ? r.clsLabel : '–';

        $s6.append(`<tr>
          <td class="mono">${escapeHtml(r.date)}</td>
          <td class="mono">${escapeHtml(r.win)}</td>
          <td class="mono">${escapeHtml(r.tip.value)}</td>
          <td>${escapeHtml(suffixText)}</td>
          <td>${escapeHtml(clsText)}</td>
          <td class="text-end">${escapeHtml(prizeText)}</td>
        </tr>`);
      }
    }

    const checked = drawDates.dates.length;
    const summary = `${checked} Ziehung(en) geprüft · ${fetched} ok · ${errors} Fehler · ${wins} Gewinn(e)`;
    setSummary(summary);

    setLoading(false);
  }

  function wireEvents() {
    $('#tips6aus49, #tipsSpiel77, #tipsSuper6, #dateFrom, #dateTo, #drawWed, #drawSat').on('change input', saveState);

    $('#btnCheck').on('click', () => {
      saveState();
      try {
        const el = document.getElementById('mainTabResults');
        if (el && typeof bootstrap !== 'undefined' && bootstrap.Tab) {
          bootstrap.Tab.getOrCreateInstance(el).show();
        }
      } catch {
        // ignore
      }
      onCheck();
    });

    $('#btnReset').on('click', () => {
      clearAlerts();
      resetState();
      $('#tips6aus49').val('');
      $('#tipsSpiel77').val('');
      $('#tipsSuper6').val('');
      $('#drawWed').prop('checked', true);
      $('#drawSat').prop('checked', true);
      initDefaults();
      clearTables();
      $('#tbody649').html('<tr><td colspan="7" class="text-body-secondary">Noch keine Abfrage.</td></tr>');
      $('#tbody77').html('<tr><td colspan="6" class="text-body-secondary">Noch keine Abfrage.</td></tr>');
      $('#tbodyS6').html('<tr><td colspan="6" class="text-body-secondary">Noch keine Abfrage.</td></tr>');
      setSummary('–');
      showAlert('info', 'Zurückgesetzt', 'Eingaben wurden zurückgesetzt.');
    });
  }

  function initFromStorage() {
    const state = loadState();
    if (!state) {
      initDefaults();
      return;
    }

    if (typeof state.tips6aus49 === 'string') $('#tips6aus49').val(state.tips6aus49);
    if (typeof state.tipsSpiel77 === 'string') $('#tipsSpiel77').val(state.tipsSpiel77);
    if (typeof state.tipsSuper6 === 'string') $('#tipsSuper6').val(state.tipsSuper6);

    if (typeof state.drawWed === 'boolean') $('#drawWed').prop('checked', state.drawWed);
    if (typeof state.drawSat === 'boolean') $('#drawSat').prop('checked', state.drawSat);

    if (typeof state.dateFrom === 'string' && state.dateFrom) $('#dateFrom').val(state.dateFrom);
    if (typeof state.dateTo === 'string' && state.dateTo) $('#dateTo').val(state.dateTo);

    if (!$('#dateFrom').val() || !$('#dateTo').val()) {
      initDefaults();
    }
  }

  $(function () {
    initFromStorage();
    wireEvents();

    if (!DateTime) {
      showAlert('warning', 'Hinweis', 'Luxon (Zeitzonen) konnte nicht geladen werden. Datumsberechnung erfolgt im Fallback-Modus.');
    }
  });
})();
