// 공통: 메타(제목·미리보기 문구), 언어 바꾸기. 한 묶음 = 한 파일, 네 언어를 같이 둔다(빠진 키는 한국어로 보임).
import type { Part } from '../part.ts';

const ko = {
  // app/[lang]/layout.tsx
  'meta.title': 'TAYOU · 나만 알고 싶은 동네 맛집',
  'meta.shareTitle': 'TAYOU · 오늘 한 끼, 어디서 먹지?',
  'meta.desc': '광고 말고 사람들이 진짜 다시 가는 집만. 서로 다른 사람들이 인정한 동네 맛집을 니즈별로 찾고, 나만의 맛집 지도를 만들어 보세요.',

  // components/me/LangSheet.tsx, components/LangHint.tsx
  'lang.title': '언어 · Language',
  'lang.changing': '바꾸는 중…',
  'lang.hint': '휴대폰 언어에 맞춰 {name}(으)로 보여 드려요',
  'lang.hintBack': '한국어로 보기',
  'lang.close': '닫기',
};

export default {
  ko,
  en: {
    'meta.title': 'TAYOU · Hidden local eats',
    'meta.shareTitle': 'TAYOU · Where to eat today?',
    'meta.desc': 'No ads, only places people really go back to. Find local spots backed by different people, by what you need, and build your own food map.',
    'lang.title': 'Language · 언어',
    'lang.changing': 'Switching…',
    'lang.hint': 'Showing {name} to match your phone',
    'lang.hintBack': '한국어로 보기',
    'lang.close': 'Close',
  },
  zh: {
    'meta.title': 'TAYOU · 只想自己知道的街区美食',
    'meta.shareTitle': 'TAYOU · 今天这顿吃哪儿？',
    'meta.desc': '不看广告，只看大家真的会再去的店。按需求寻找被不同的人认可的街区美食，打造你自己的美食地图。',
    'lang.title': '语言 · Language',
    'lang.changing': '正在切换…',
    'lang.hint': '已根据手机语言显示为{name}',
    'lang.hintBack': '한국어로 보기',
    'lang.close': '关闭',
  },
  ja: {
    'meta.title': 'TAYOU · 自分だけが知りたい街の名店',
    'meta.shareTitle': 'TAYOU · 今日のごはん、どこにする？',
    'meta.desc': '広告ではなく、みんなが本当にまた行くお店だけ。いろいろな人が認めた街の名店をニーズ別に探して、自分だけのグルメ地図を作りましょう。',
    'lang.title': '言語 · Language',
    'lang.changing': '切り替え中…',
    'lang.hint': 'スマホの言語に合わせて{name}で表示しています',
    'lang.hintBack': '한국어로 보기',
    'lang.close': '閉じる',
  },
} satisfies Part<typeof ko>;
