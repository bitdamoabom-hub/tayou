// 칸별 혼잡도 시안. 역·도착 값은 night-data.js(실제로 받은 값), 혼잡률은 전부 보기용으로 지어낸 값.
{
const NIGHT = [8, 16, 30], WHITE = [255, 255, 255], INK = [11, 22, 38];
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
const mix = (a, z, t) => a.map((v, i) => Math.round(v * t + z[i] * (1 - t)));
const lum = c => c.map(v => (v /= 255) <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4).reduce((n, v, i) => n + v * [.2126, .7152, .0722][i], 0);
const con = (a, z) => { const [x, y] = [lum(a), lum(z)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
const vars = hex => { // night.js tone()과 같은 계산
  const c = rgb(hex); let k = .68; while (con(WHITE, mix(c, NIGHT, k)) < 6.2) k -= .02;
  const top = mix(c, NIGHT, k), mid = mix(c, NIGHT, k * .75), css = x => `rgb(${x.join(' ')})`; let rail = c, t = 1;
  while (con(rail, mid) < 3 && t > .1) rail = mix(c, WHITE, t -= .05);
  return `--lc:${hex};--top:${css(top)};--low:${css(mix(c, NIGHT, k * .42))};--rail:${css(rail)};--on:${css(con(WHITE, c) >= 3 ? WHITE : INK)};--nm:${css(mix(WHITE, top, .9))}`;
};
const CARS = { '1002': 10, '1004': 10, '1005': 8, '1007': 8 }; // 정보가 나오는 호선과 칸 수
const S = ['1002', '1004', '1005', '1007', '1003'].map(id => DATA.find(s => s.id === id));
const WHEN = { // 열차 네 편의 1번째~10번째 칸 혼잡률(%)
  '출근길': { l: [[58, 72, 104, 138, 156, 151, 118, 84, 61, 43], [22, 31, 47, 66, 91, 88, 60, 45, 28, 19]], r: [[92, 118, 141, 158, 133, 104, 76, 63, 55, 48], [39, 44, 72, 96, 104, 87, 61, 44, 38, 30]] },
  '한낮': { l: [[12, 19, 28, 35, 41, 38, 26, 20, 14, 9], [8, 11, 17, 22, 25, 21, 16, 12, 9, 6]], r: [[15, 22, 31, 36, 33, 27, 24, 17, 12, 10], [9, 12, 18, 24, 22, 19, 15, 11, 8, 7]] },
  '꽉 찬 열차': { l: [[134, 152, 171, 188, 194, 186, 175, 163, 155, 139], [84, 97, 121, 138, 144, 136, 119, 103, 92, 86]], r: [[138, 149, 166, 181, 190, 178, 168, 157, 151, 131], [88, 94, 116, 133, 142, 129, 112, 99, 93, 85]] },
};
const WORD = ['', '여유', '보통', '약간 붐빔', '붐빔']; // 앱의 장소 혼잡도와 같은 말
const lv = v => v <= 80 ? 1 : v <= 130 ? 2 : v <= 150 ? 3 : 4;
const height = v => `${Math.round(Math.max(8, Math.min(100, v / 1.8)))}%`;
/** [1,2,3,9] → "1~3, 9" */
const runs = a => a.reduce((o, n) => { const z = o.at(-1); if (z && z[1] === n - 1) z[1] = n; else o.push([n, n]); return o; }, []).map(([x, z]) => x === z ? x : z === x + 1 ? `${x}, ${z}` : `${x}~${z}`).join(', ');
/** 탈 만한 칸: 가장 낮은 단계의 칸들. 모두 같은 단계면 빈 목록. */
const best = cs => { const m = Math.min(...cs.map(lv)), a = cs.flatMap((v, i) => lv(v) === m ? [i + 1] : []); return a.length === cs.length ? [] : a; };
const tell = cs => { const a = best(cs), m = Math.min(...cs.map(lv)); return a.length ? `${runs(a)}번째 칸이 ${m === 1 ? '여유로워요' : '덜 붐벼요'}` : m === 1 ? '모든 칸이 여유로워요' : m === 4 ? '모든 칸이 붐벼요' : '칸마다 비슷해요'; };
const brief = cs => { const a = best(cs); return a.length ? `${runs(a)}번째` : lv(cs[0]) === 1 ? '모두 여유' : '비슷해요'; };
console.assert(runs([1, 2, 3, 9]) === '1~3, 9' && runs([1, 2, 8]) === '1, 2, 8' && runs([4]) === '4');
console.assert(tell([20, 30]) === '모든 칸이 여유로워요' && tell([140, 190, 135]) === '1, 3번째 칸이 덜 붐벼요' && tell([20, 90]) === '1번째 칸이 여유로워요' && tell([160, 170]) === '모든 칸이 붐벼요');

const ic = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${IC[n]}</svg>`;
const b = (a, html, cls = '', attr = '') => `<button type="button" data-a="${a}" class="${cls}" ${attr}>${html}</button>`;
const label = n => n.replace(/^(\d)호선$/, '<em>$1</em>호선');
const AT = [0, 17.5, 31, 43, 56, 69], X = n => { const a = Math.min(5, Math.abs(n)), i = Math.min(4, Math.floor(a)); return 50 + Math.sign(n) * (AT[i] + (AT[i + 1] - AT[i]) * (a - i)); };
const V = [['판 안에 펼치기', '고른 열차가 판 아래쪽에 칸별로 펼쳐져요. 어느 칸으로 걸어갈지 그림으로 바로 보여요.'], ['도착 시간 밑에', '양쪽 열차를 함께 견줘 볼 수 있어요. 대신 그림이 작고 칸 번호는 글로만 나와요.'], ['비교표에 한 줄', '화면이 가장 조용해요. 자세한 칸은 그 줄을 눌러야 보여요.']];
let st = 0, when = '출근길', dark = false; const P = V.map(() => ({ dir: 'l', n: 0, sheet: false }));

const rates = (s, d, n) => CARS[s.id] ? WHEN[when][d][n].slice(0, CARS[s.id]) : null;
const cars = (cs, d) => `<span class="cars ${d}" aria-hidden="true">${cs.map(v => `<span class="car v${lv(v)}" style="--v:${height(v)}"><i></i></span>`).join('')}</span>`;
const doors = (s, d) => s.cmp.filter(r => /문$/.test(r[0])).map(r => [r[0].slice(0, -2), r[d === 'l' ? 1 : 2].split(', ')]);
const mins = t => `${Math.round(t[0] / 60)}분`, stops = t => `${Math.max(1, Math.ceil(t[0] / 110))}정거장 전`;
const art = '<div class="tb"><i class="beam"></i><svg viewBox="0 0 34 10"><path class="bd" d="M3.5 0H26Q34 0 34 6.5Q34 10 30.5 10H3.5Q0 10 0 6.5V3.5Q0 0 3.5 0Z"/><g class="gl"><rect x="4" y="2.7" width="6" height="3.6" rx="1"/><rect x="11.5" y="2.7" width="6" height="3.6" rx="1"/><rect x="19" y="2.7" width="6" height="3.6" rx="1"/><path d="M27 2.7H28.5Q31.5 3.2 32 6.3H27Z"/></g></svg></div>';

const strip = (s, p) => { const cs = rates(s, p.dir, p.n); if (!cs) return ''; const a = best(cs), lift = doors(s, p.dir)[0]?.[1][0], [c, dr] = (lift ?? '1-1').split('-').map(Number);
  let x = (c - 1 + (dr - .5) / 4) / cs.length * 100; if (p.dir === 'r') x = 100 - x;
  return b('open', `<span class="say1"><b>${tell(cs)}</b><small>30초 전</small></span>${cars(cs, p.dir)}<span class="nums ${p.dir}" aria-hidden="true">${cs.map((_, i) => `<span class="${a.includes(i + 1) ? 'best' : ''}">${i + 1}</span>`).join('')}</span>${lift ? `<span class="lift" style="display:block;--x:${x}%"><span style="left:${x}%;--t:${x < 20 ? '0' : x > 80 ? '-100%' : '-50%'}">엘리베이터 ${lift}</span></span>` : ''}`, 'open1', 'aria-haspopup="dialog"'); };
const panel = (s, p, v) => `<div class="panel"><div class="tabs">${DATA.filter(x => x.name === s.name).map(x => `<b aria-pressed="${x === s}" style="--c:${x.color}"><span>${label(x.line)}</span></b>`).join('')}</div>
  <div class="trk" aria-hidden="true"><i class="lane l"></i><i class="lane r"></i>${s.st.map((n, i) => i === 3 ? `<span class="me" style="left:50%">${n}</span>` : `<i class="dot l" style="left:${X(i - 3)}%"></i><i class="dot r" style="left:${X(i - 3)}%"></i><span class="snm${i % 6 ? '' : ' far'}" style="left:${X(i - 3)}%">${n}</span>`).join('')}
  ${['l', 'r'].flatMap(d => s[d].init.map((t, n) => { const g = t[0] / 110; return g > 4 ? '' : `<div class="train ${d} run${p.dir === d && p.n === n ? ' sel' : ''}" style="left:${X(d === 'l' ? g : -g)}%">${art}</div>`; })).join('')}</div>${v === 0 ? strip(s, p) : ''}</div>`;
const col = (s, p, v, d) => { const [t0, t1] = s[d].init, on = n => `aria-pressed="${p.dir === d && p.n === n}"`, cs = rates(s, d, 0);
  return `<div role="group" aria-label="${s[d].h} 방면"><h3>${d === 'l' ? ic('chevron-left') : ''}${s[d].h} 방면${d === 'r' ? ic('chevron-right') : ''}</h3>
  ${b(`tr:${d}:0`, `<strong>${mins(t0).slice(0, -1)}<i>분</i></strong><b>${t0[1]}</b><small>${stops(t0)}</small>${v === 1 && cs ? `<span class="mini">${cars(cs, d)}<em>${best(cs).length ? `${runs(best(cs))}번째 ${lv(Math.min(...cs)) === 1 ? '여유' : '덜 붐빔'}` : tell(cs)}</em></span>` : ''}`, 'one', on(0))}${b(`tr:${d}:1`, `<b>${mins(t1)}</b><span>${t1[1]}</span>`, 'nx', on(1))}</div>`; };
const table = (s, p, v) => { const pick = d => rates(s, d, p.dir === d ? p.n : 0);
  return `<div class="cmp">${v === 2 && pick('l') ? b('open', `<b>${brief(pick('l'))}</b><span class="go">덜 붐비는 칸${ic('chevron-right')}</span><b>${brief(pick('r'))}</b>`, 'vs', 'aria-haspopup="dialog"') : ''}${s.cmp.map(([t, a, z]) => `<div class="vs"><b>${a}</b><span>${t}</span><b>${z}</b></div>`).join('')}</div>`; };
const sheet = (s, p) => { const cs = rates(s, p.dir, p.n); if (!p.sheet || !cs) return ''; const a = best(cs), t = s[p.dir].init[p.n], near = i => doors(s, p.dir).flatMap(([n, ds]) => ds.filter(x => +x.split('-')[0] === i).map(x => `${n} ${x}`)).join('<br>');
  return `<div class="dim" data-a="close"></div><div class="sheet" role="dialog" aria-label="어느 칸에 탈까요"><div class="sh"><h3>${tell(cs)}</h3>${b('close', ic('x'), 'ib', 'aria-label="닫기"')}</div><p class="sub">${s[p.dir].h} 방면 ${t[1]}, ${mins(t)} 뒤 도착. 30초 전 기준</p>
  <p class="ends">앞</p><div class="long">${cs.map((v, i) => `<div class="rw${a.includes(i + 1) ? ' best' : ''}"><b>${i + 1}</b><span class="car v${lv(v)}" style="--v:${height(v)}"><i></i></span><span>${WORD[lv(v)]}</span><small>${near(i + 1)}</small></div>`).join('')}</div></div>`; };

const draw = () => { const s = S[st];
  document.getElementById('grid').innerHTML = V.map(([t, why], v) => { const p = P[v], tr = s[p.dir].init[p.n];
    return `<section class="one"><h2>시안 ${v + 1}. ${t}</h2><p class="why">${why}</p><div class="ph${dark ? ' dark' : ''}" data-v="${v}" style="${vars(s.color)}"><div class="scr"${p.sheet && CARS[s.id] ? ' inert' : ''}>
    <div class="hd"><span class="ib">${ic('chevron-left')}</span><span class="ib"></span><span class="big"><b>${s.name}</b>${ic('chevron-down')}</span><span class="ib">${ic('star')}</span><span class="ib">${ic('ellipsis')}</span></div>
    ${panel(s, p, v)}<div class="two">${col(s, p, v, 'l')}${col(s, p, v, 'r')}</div>${table(s, p, v)}</div>
    <div class="bar2"><p><b>${s[p.dir].h} 방면 ${mins(tr)}</b><small>${tr[1]}</small></p><span class="soft" style="display:grid;place-items:center">알림 받기</span><span class="cta" style="display:grid;place-items:center">탔어요</span></div>
    <div class="tabbar" aria-hidden="true">${[['house', '홈'], ['map', '지도'], ['message-square', '동네'], ['bell', '알림'], ['user', '내 정보']].map(([i, x], j) => `<span class="${j ? '' : 'on'}">${ic(i)}${x}</span>`).join('')}</div>${sheet(s, p)}</div></section>`; }).join('');
  document.querySelector('.pickl').innerHTML = S.map((x, i) => `<button type="button" data-st="${i}" aria-pressed="${i === st}" style="--c:${x.color}"><i></i>${x.line} ${x.name}${CARS[x.id] ? '' : ' (정보 없음)'}</button>`).join('');
  document.getElementById('when').innerHTML = Object.keys(WHEN).map(k => `<button type="button" data-when="${k}" aria-pressed="${k === when}">${k}</button>`).join('');
  document.getElementById('mode').innerHTML = ['밝은 화면', '어두운 화면'].map((k, i) => `<button type="button" data-dark="${i}" aria-pressed="${dark === !!i}">${k}</button>`).join('');
};
document.addEventListener('click', e => { const t = e.target.closest('[data-a],[data-st],[data-when],[data-dark]'); if (!t) return;
  const { a, st: n, when: w, dark: k } = t.dataset, p = P[t.closest('.ph')?.dataset.v], g = document.getElementById('grid'), at = g.scrollLeft, tops = [...g.querySelectorAll('.scr')].map(x => x.scrollTop);
  if (n) { st = +n; P.forEach(x => { x.dir = 'l'; x.n = 0; }); } if (w) when = w; if (k) dark = k === '1';
  if (a === 'open') p.sheet = true; if (a === 'close') p.sheet = false; if (a?.startsWith('tr')) { const [, d, i] = a.split(':'); p.dir = d; p.n = +i; }
  const v = t.closest('.ph')?.dataset.v; draw(); g.scrollLeft = at; g.querySelectorAll('.scr').forEach((x, i) => { x.scrollTop = tops[i]; });
  const to = a === 'open' ? `[data-v="${v}"] .sheet .ib` : a === 'close' ? `[data-v="${v}"] [data-a=open]` : a ? `[data-v="${v}"] [data-a="${a}"]` : n ? `[data-st="${n}"]` : w ? `[data-when="${w}"]` : `[data-dark="${k}"]`;
  document.querySelector(to)?.focus({ preventScroll: true }); });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && P.some(p => p.sheet)) { P.forEach(p => { p.sheet = false; }); draw(); } });
draw();
}
