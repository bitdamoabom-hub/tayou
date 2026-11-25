// 공통: 메타(제목·미리보기 문구), 언어 바꾸기. 한 묶음 = 한 파일, 네 언어를 같이 둔다(빠진 키는 한국어로 보임).
import type { Part } from '../part.ts';

const ko = {
  // app/[lang]/layout.tsx
  'meta.title': 'TAYOU · 버스·지하철 도착 알림',
  'meta.shareTitle': 'TAYOU · 지금 나가면 탈 수 있을까?',
  'meta.desc': '검색 없이 내 근처 역·정류장 도착 시간이 바로 뜨고, 버스는 3정거장 전에, 지하철은 도착 전에 알려 드려요.',

  // components/me/LangSheet.tsx, components/LangHint.tsx
  'lang.title': '언어 · Language',
  'lang.auto': '휴대폰 설정 따르기 · Phone setting',
  'lang.autoNow': '지금: {name}',
  'lang.changing': '바꾸는 중…',
  'lang.hint': '휴대폰 언어에 맞춰 {name}(으)로 보여 드려요',
  'lang.hintBack': '한국어로 보기',
  'lang.close': '닫기',
};

export default {
  ko,
  en: {
    'meta.title': 'TAYOU · Bus & Subway Arrival Alerts',
    'meta.shareTitle': 'TAYOU · Can I make it if I leave now?',
    'meta.desc': 'See arrival times at stops and stations near you without searching. Buses alert you 3 stops ahead, subways before they arrive.',
    'lang.title': 'Language · 언어',
    'lang.auto': 'Phone setting',
    'lang.autoNow': 'Now: {name}',
    'lang.changing': 'Switching…',
    'lang.hint': 'Showing {name} to match your phone',
    'lang.hintBack': '한국어로 보기',
    'lang.close': 'Close',
  },
  zh: {
    'meta.title': 'TAYOU · 公交·地铁到站提醒',
    'meta.shareTitle': 'TAYOU · 现在出发能赶上吗？',
    'meta.desc': '无需搜索，附近车站的到站时间一目了然。公交提前3站提醒，地铁到站前提醒。',
    'lang.title': '语言 · Language',
    'lang.auto': '跟随手机设置',
    'lang.autoNow': '当前：{name}',
    'lang.changing': '正在切换…',
    'lang.hint': '已根据手机语言显示为{name}',
    'lang.hintBack': '한국어로 보기',
    'lang.close': '关闭',
  },
  ja: {
    'meta.title': 'TAYOU · バス・地下鉄の到着通知',
    'meta.shareTitle': 'TAYOU · 今出れば間に合う？',
    'meta.desc': '検索しなくても近くの駅・バス停の到着時刻がすぐ分かります。バスは3つ前の停留所で、地下鉄は到着前にお知らせします。',
    'lang.title': '言語 · Language',
    'lang.auto': 'スマホの設定に合わせる',
    'lang.autoNow': '現在：{name}',
    'lang.changing': '切り替え中…',
    'lang.hint': 'スマホの言語に合わせて{name}で表示しています',
    'lang.hintBack': '한국어로 보기',
    'lang.close': '閉じる',
  },
} satisfies Part<typeof ko>;
