// Accuracy of what the subway screen shows (and arrival alerts use), against the position feed's arrival events.
// Reads only prod /api/subway/arrivals and the Seoul position feed (SEOUL_SUBWAY_ARRIVAL_KEY: 7 position calls per round).
//   node --env-file=.env scripts/subway-accuracy.mjs collect <out.jsonl> [rounds=120]   (one round per 15 s → 30 min)
//   node scripts/subway-accuracy.mjs analyze <out.jsonl>
// Plan: docs/superpowers/plans/2026-11-18-subway-scheduled-eta.md Task 4. Targets for "약 N분": 80% within 1 min, 95% within 2.
import { appendFileSync, readFileSync } from 'node:fs';

const [, , cmd, file, roundsArg, stationsArg] = process.argv;
if (cmd === 'collect') await collect(file, Number(roundsArg) || 120, stationsArg ? stationsArg.split(',') : undefined);
else if (cmd === 'analyze') analyze(file);
else console.log('usage: subway-accuracy.mjs collect <out> [rounds] [역,역,…] | analyze <file>');

async function collect(OUT, ROUNDS, STATIONS = ['강남', '정부과천청사', '영등포', '공덕']) {
  const EVERY = 15_000;
  const ALL = { '1001': '1호선', '1002': '2호선', '1003': '3호선', '1004': '4호선', '1005': '5호선', '1006': '6호선', '1007': '7호선', '1008': '8호선', '1009': '9호선',
    '1063': '경의중앙선', '1065': '공항철도', '1067': '경춘선', '1075': '수인분당선', '1077': '신분당선', '1092': '우이신설선', '1093': '서해선', '1081': '경강선', '1032': 'GTX-A', '1094': '신림선' }; // lib/subway-graph.ts POSITION_LINES
  const g = JSON.parse(readFileSync(new URL('../lib/subway-graph.json', import.meta.url), 'utf8'));
  const POS_LINES = Object.fromEntries([...new Set(Object.values(g.stations).filter(st => STATIONS.includes(st.name)).map(st => st.line))].filter(l => ALL[l]).map(l => [l, ALL[l]]));
  console.log(`stations ${STATIONS.join(',')} · position lines ${Object.values(POS_LINES).join(',')}`);
  const KEY = process.env.SEOUL_SUBWAY_ARRIVAL_KEY;
  const get = u => fetch(u, { signal: AbortSignal.timeout(8000) }).then(r => r.json()).catch(() => null);
  for (let i = 0; i < ROUNDS; i++) {
    const tau = Date.now(), rows = [];
    await Promise.all([
      ...STATIONS.map(async s => {
        const j = await get(`https://tayou.co.kr/api/subway/arrivals?name=${encodeURIComponent(s)}`);
        for (const l of j?.lines ?? []) for (const d of l.directions) for (const t of d.trains)
          rows.push({ k: 'arr', tau, s, line: l.id, updn: d.updn, no: t.no, dest: t.dest, kind: t.kind, rawSec: t.rawSec, stops: t.stops, arriving: t.arriving, at: t.at, sched: t.sched ?? null, status: t.status, now: t.now });
      }),
      ...Object.entries(POS_LINES).map(async ([id, name]) => {
        const j = await get(`http://swopenapi.seoul.go.kr/api/subway/${KEY}/json/realtimePosition/0/999/${encodeURIComponent(name)}`);
        for (const r of j?.realtimePositionList ?? [])
          rows.push({ k: 'pos', tau, line: id, no: r.trainNo, st: r.statnNm, stId: r.statnId, sttus: r.trainSttus, ud: r.updnLine, rc: r.recptnDt, direct: r.directAt, term: r.statnTnm });
      }),
    ]);
    appendFileSync(OUT, rows.map(r => JSON.stringify(r)).join('\n') + '\n');
    await new Promise(r => setTimeout(r, Math.max(0, EVERY - (Date.now() - tau))));
  }
  console.log('done');
}

function analyze(FILE) {
  const rows = readFileSync(FILE, 'utf8').trim().split('\n').map(l => JSON.parse(l));
  const PER_STOP = 120;
  const kst = s => Date.parse(s.replace(' ', 'T') + '+09:00');
  const norm = n => n.replace(/\(.*\)$/, '').replace(/역$/, '');
  const arr = rows.filter(r => r.k === 'arr' && r.no), pos = rows.filter(r => r.k === 'pos' && r.no);
  
  // Events per (line, no, station): first 진입/도착 (arrive) and first 출발 (leave) as the feed stamps them (recptnDt).
  const ev = new Map();
  for (const p of pos) {
    const k = `${p.line}|${p.no}|${norm(p.st)}`, t = kst(p.rc);
    const e = ev.get(k) ?? ev.set(k, { arrive: Infinity, leave: Infinity, firstSeen: p.tau }).get(k);
    if (p.sttus === '0' || p.sttus === '1') e.arrive = Math.min(e.arrive, t);
    if (p.sttus === '2') e.leave = Math.min(e.leave, t);
  }
  const event = (r) => ev.get(`${r.line}|${r.no}|${norm(r.s)}`);
  // what the screen showed at tau (secondsLeft)
  const shown = r => { const el = Math.max(0, (r.tau - r.at) / 1000);
    return r.rawSec !== null ? { sec: Math.max(0, r.rawSec - el), src: 'time' } : r.arriving ? { sec: 0, src: 'arriving' }
      : r.sched != null ? { sec: Math.max(0, r.sched - el), src: 'sched' } : r.stops !== null ? { sec: r.stops * PER_STOP, src: 'stops' } : null; };
  
  const q = (xs, p) => { if (!xs.length) return NaN; const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };
  const fmt = x => (Number.isNaN(x) ? '-' : `${Math.round(x)}s`);
  
  // 1) feed age
  const ages = arr.map(r => (r.tau - r.at) / 1000);
  console.log(`도착 정보 나이(받은 시각 기준): 중앙 ${fmt(q(ages, .5))}, 90% ${fmt(q(ages, .9))}, 최대 ${fmt(Math.max(...ages))}  (n=${ages.length})`);
  const byLineAge = {}; for (const r of arr) (byLineAge[r.s + ' ' + r.line] ??= []).push((r.tau - r.at) / 1000);
  for (const [k, v] of Object.entries(byLineAge)) console.log(`  ${k}: 중앙 ${fmt(q(v, .5))}, 90% ${fmt(q(v, .9))}`);
  
  // 2) prediction error: shown arrival time − actual (position 진입/도착). + = train came earlier than shown (risk of missing it)
  const one = new Map(); // one sample per train per 30 s bucket of shown time, so long waits don't dominate
  const errs = [];
  for (const r of arr) {
    if (r.arriving) continue;
    const e = event(r); const sh = shown(r);
    if (!e || !Number.isFinite(e.arrive) || !sh) continue;
    if (e.arrive < r.tau - 5000) continue; // already arrived per position when this row was shown (ghost, counted below)
    const err = (r.tau + sh.sec * 1000 - e.arrive) / 1000;
    const k = `${r.s}|${r.line}|${r.no}|${Math.round(sh.sec / 60)}`;
    if (one.has(k)) continue; one.set(k, 1);
    errs.push({ err, sec: sh.sec, src: sh.src, s: r.s, line: r.line, lead: (e.arrive - r.tau) / 1000 });
  }
  const report = (name, xs) => {
    const a = xs.map(x => x.err), abs = a.map(Math.abs);
    if (!xs.length) return console.log(`  ${name}: 데이터 없음`);
    const w60 = abs.filter(x => x <= 60).length / abs.length, w120 = abs.filter(x => x <= 120).length / abs.length;
    const early = a.filter(x => x > 60).length / a.length; // came >1 min earlier than shown
    console.log(`  ${name}: n=${xs.length} · 1분 안 ${(w60 * 100).toFixed(0)}% · 2분 안 ${(w120 * 100).toFixed(0)}% · 오차 중앙 ${fmt(q(abs, .5))}, 90% ${fmt(q(abs, .9))} · 표시보다 1분+ 일찍 옴 ${(early * 100).toFixed(0)}% · 치우침 중앙 ${fmt(q(a, .5))}`);
  };
  console.log('\n예측 오차 (화면 시간 − 실제 도착, +면 열차가 더 일찍 옴)');
  report('전체', errs);
  for (const [src, name] of [['time', 'API 초 단위 시간'], ['sched', '시간표 추정("약 N분")'], ['stops', '정거장 수×2분 추정("약 N분")']]) report(name, errs.filter(x => x.src === src));
  for (const [lo, hi] of [[0, 120], [120, 300], [300, 600], [600, 1e9]]) report(`화면 ${lo / 60}~${hi > 1e8 ? '' : hi / 60}분`, errs.filter(x => x.sec >= lo && x.sec < hi));
  for (const k of [...new Set(errs.map(x => x.s + ' ' + x.line))]) report(k, errs.filter(x => x.s + ' ' + x.line === k));
  
  // 3) ghosts: "곧"/arriving rows shown after the position feed said the train left (or was at the next station)
  let ghostRows = 0, comeRows = 0; const ghostDur = new Map();
  for (const r of arr) {
    const sh = shown(r); if (!sh || sh.sec >= 60) continue; // shown as "곧"
    comeRows++;
    const e = event(r); if (!e || !Number.isFinite(e.leave)) continue;
    if (r.tau > e.leave + 5000) { ghostRows++; const k = `${r.s}|${r.line}|${r.no}`; ghostDur.set(k, Math.max(ghostDur.get(k) ?? 0, (r.tau - e.leave) / 1000)); }
  }
  const gd = [...ghostDur.values()];
  console.log(`\n떠난 뒤에도 "곧"으로 남은 표본: ${ghostRows}/${comeRows} (열차 ${gd.length}대, 출발 뒤 남은 시간 중앙 ${fmt(q(gd, .5))}, 최대 ${fmt(Math.max(0, ...gd))})`);
  const byS = {}; for (const k of ghostDur.keys()) { const s = k.split('|').slice(0, 2).join(' '); byS[s] = (byS[s] ?? 0) + 1; } console.log('  역·노선별 열차 수', byS);
  
  // matching sanity: arrival trains with no position events at all
  const trains = new Set(arr.map(r => `${r.line}|${r.no}|${norm(r.s)}`)), matched = [...trains].filter(k => ev.has(k)).length;
  console.log(`\n위치 정보와 열차 번호 맞춘 비율: ${matched}/${trains.size}`);
  console.log(`수집 시간: ${Math.round((rows.at(-1).tau - rows[0].tau) / 60000)}분`);
}
