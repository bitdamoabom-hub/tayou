// 시안 공통: 아이콘, 하단 탭, "위치 켜기 전/켠 뒤" 상태. 도착 시간은 2026-12-22 강남역 실제 정류장·노선으로 만든 고정 예시.
const PATHS = {
  home: 'M3 11 12 4l9 7v8a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z',
  map: 'M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21zM12 12a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  town: 'M4 5h16v11H10l-4 4v-4H4z',
  bell: 'M6 16v-5a6 6 0 1 1 12 0v5l2 2H4zM10 21h4',
  me: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0',
  search: 'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM20 20l-4-4',
  bus: 'M5 5h14a1 1 0 0 1 1 1v11H4V6a1 1 0 0 1 1-1zM4 12h16M7 17v2M17 17v2M8 14.5h.01M16 14.5h.01',
  train: 'M7 4h10a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM5 11h14M8 17l-2 3M16 17l2 3M9 14h.01M15 14h.01',
  pin: 'M12 3v3M12 18v3M3 12h3M18 12h3M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z',
  check: 'M5 12.5l4.5 4.5L19 7.5', next: 'M9 5l7 7-7 7', down: 'M5 9l7 7 7-7',
  walk: 'M13 5.5h.01M10 21l2-6-2.5-2.5L10.5 8l3 1 2 3h2.5M9.5 12.5L8 9.5l2.5-1.5M12 15l2.5 2 1 4',
};
const icon = n => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATHS[n]}"/></svg>`;
document.querySelectorAll('[data-i]').forEach(e => e.insertAdjacentHTML('afterbegin', icon(e.dataset.i)));

const nav = document.querySelector('.tabs');
if (nav) {
  const all = [['home', '홈'], ['map', '지도'], ['town', '동네'], ['bell', '알림'], ['me', '내 정보']];
  nav.setAttribute('aria-label', '메뉴');
  nav.innerHTML = all.filter(([k]) => !(nav.dataset.skip === k))
    .map(([k, l], i) => `<button type="button"${i ? '' : ' aria-current="page"'}>${icon(k)}${l}</button>`).join('');
}

const setState = s => { document.body.dataset.s = s; dispatchEvent(new Event('state')); };
setState(new URLSearchParams(location.search).get('s') === 'first' ? 'first' : 'on');
document.addEventListener('click', e => {
  if (e.target.closest('[data-locate]')) { setState('on'); scrollTo(0, 0); }
  const a = e.target.closest('[data-alert]');
  if (a) {
    const on = a.getAttribute('aria-pressed') !== 'true';
    a.setAttribute('aria-pressed', on);
    const [ico, txt] = [a.querySelector('svg'), a.querySelector('span')];
    if (ico) ico.outerHTML = icon(on ? 'check' : 'bell');
    if (txt) { a.dataset.off ??= txt.textContent; txt.textContent = on ? a.dataset.alert : a.dataset.off; }
  }
});
