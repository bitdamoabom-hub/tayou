// 한국어 원문 사전: 키의 기준. 다른 언어 파일은 이 키의 일부를 채운다(없으면 한국어로 보임).
// 키 이름은 '묶음.화면.뜻'. 문장은 통째로 한 키(조사·어순을 사전 안에서 해결), 변수는 {name}.
export const ko = {
  // 공통 메타 (app/[lang]/layout.tsx)
  'meta.title': 'TAYOU · 버스·지하철 도착 알림',
  'meta.shareTitle': 'TAYOU · 지금 나가면 탈 수 있을까?',
  'meta.desc': '검색 없이 내 근처 역·정류장 도착 시간이 바로 뜨고, 버스는 3정거장 전에, 지하철은 도착 전에 알려 드려요.',

  // 언어 바꾸기 (components/me/LangSheet.tsx, components/LangHint.tsx)
  'lang.title': '언어 · Language',
  'lang.auto': '휴대폰 설정 따르기 · Phone setting',
  'lang.autoNow': '지금: {name}',
  'lang.changing': '바꾸는 중…',
  'lang.hint': '휴대폰 언어에 맞춰 {name}(으)로 보여 드려요',
  'lang.hintBack': '한국어로 보기',
  'lang.close': '닫기',
} satisfies Record<string, string>;
