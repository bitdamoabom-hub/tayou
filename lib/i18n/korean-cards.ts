// Show-to-Local offline giant Korean communication cards for foreign travelers.
// Kept under lib/i18n/ so intentional Korean display phrases remain cleanly separated from UI chrome.
import type { Lang } from './index.ts';

export type LocalCard = {
  id: string;
  icon: string;
  category: 'taxi' | 'transit' | 'food' | 'help';
  korean: string;
  roman: string;
  title: Record<Lang, string>;
  note: Record<Lang, string>;
};

export const LOCAL_CARDS: readonly LocalCard[] = [
  {
    id: 'taxi_dest',
    icon: '🚕',
    category: 'taxi',
    korean: '기사님, 여기로 가주세요.',
    roman: 'Gisa-nim, yeogi-ro gajuseyo.',
    title: { ko: '택시 목적지 보여주기', en: 'Take me here (Taxi)', zh: '请带我去这里（出租车）', tw: '請載我去這裡（計程車）', ja: 'ここまでお願いします（タクシー）' },
    note: { ko: '숙소나 목적지 주소와 함께 보여주세요', en: 'Show together with your hotel address below', zh: '请连同下方酒店韩文地址一起出示', tw: '請連同下方飯店韓文地址一起出示', ja: '下のホテル住所と一緒に見せてください' },
  },
  {
    id: 'tmoney_topup',
    icon: '💳',
    category: 'transit',
    korean: '티머니 카드 충전해 주세요. (현금)',
    roman: 'Ti-meoni kadeu chungjeon-hae juseyo.',
    title: { ko: '티머니 현금 충전 요청', en: 'Top up my T-money (Cash)', zh: '请帮我充值 T-money（现金）', tw: '請幫我加值 T-money（現金）', ja: 'T-moneyにチャージしてください（現金）' },
    note: { ko: '편의점(CU·GS25)에서 카드와 현금을 함께 건네세요', en: 'Hand your card + KRW cash at CU / GS25', zh: '在便利店把交通卡和韩元现金一起递给店员', tw: '在超商將交通卡與韓元現金一起交給店員', ja: 'コンビニでカードと現金を一緒に渡してください' },
  },
  {
    id: 'not_spicy',
    icon: '🌶️',
    category: 'food',
    korean: '맵지 않게 해주세요.',
    roman: 'Maepji anke haejuseyo.',
    title: { ko: '안 맵게 해주세요', en: 'Not spicy, please', zh: '请不要放辣', tw: '請不要辣', ja: '辛くしないでください' },
    note: { ko: '식당 주문 시 매운맛 조절 요청', en: 'Ask for mild / non-spicy when ordering', zh: '点餐时请店员做成不辣口味', tw: '點餐時請店員做成不辣口味', ja: '注文時に辛さ控えめをお願いするとき' },
  },
  {
    id: 'no_pork_allergy',
    icon: '🥗',
    category: 'food',
    korean: '돼지고기와 해산물을 못 먹어요.',
    roman: 'Dwaejigogi-wa haesanmul-eul mot meogeoyo.',
    title: { ko: '식단 제한 (돼지고기·해산물 제외)', en: 'No pork / seafood, please', zh: '我不吃猪肉和海鲜', tw: '我不吃豬肉和海鮮', ja: '豚肉と魚介類が食べられません' },
    note: { ko: '식당 주문 전 재료 확인용', en: 'Check ingredients before ordering', zh: '点餐前确认食材成分', tw: '點餐前確認食材成分', ja: '注文前に食材を確認するとき' },
  },
  {
    id: 'bill_card',
    icon: '🧾',
    category: 'food',
    korean: '계산해 주세요. 카드로 결제할게요.',
    roman: 'Gyesan-hae juseyo. Kadeu-ro gyeolje-halgeyo.',
    title: { ko: '카드 계산 요청', en: 'Check please — paying by card', zh: '请结账，我要刷卡', tw: '請結帳，我要刷卡', ja: 'お会計お願いします（カード払い）' },
    note: { ko: '한국 식당은 대부분 카운터에서 결제합니다 (팁 없음)', en: 'Pay at the counter — no tipping in Korea', zh: '韩国餐厅多在前台结账（无需小费）', tw: '韓國餐廳多在櫃檯結帳（免給小費）', ja: '韓国はレジ会計が一般的です（チップ不要）' },
  },
  {
    id: 'tax_refund',
    icon: '🛍️',
    category: 'help',
    korean: '택스 리펀드(즉시환급) 되나요?',
    roman: 'Taekseu ripeondeu doenayo?',
    title: { ko: '부가세 즉시환급 문의', en: 'Is Tax Refund available?', zh: '这里可以退税吗？', tw: '這裡可以退稅嗎？', ja: '免税（タックスリファンド）できますか？' },
    note: { ko: '15,000원 이상 결제 시 여권 제시 (올리브영·백화점 등)', en: 'Show passport for purchases ₩15,000+', zh: '单笔满15,000韩元请出示护照', tw: '單筆滿15,000韓元請出示護照', ja: '15,000ウォン以上でパスポート提示' },
  },
  {
    id: 'restroom',
    icon: '🚻',
    category: 'help',
    korean: '화장실이 어디예요? (비밀번호가 있나요?)',
    roman: 'Hwajangsil-i eodiyeyo?',
    title: { ko: '화장실 위치 · 비밀번호 문의', en: 'Where is the restroom?', zh: '请问洗手间在哪里？', tw: '請問洗手間在哪裡？', ja: 'トイレはどこですか？' },
    note: { ko: '카페·식당 화장실은 영수증에 비밀번호가 적힌 경우가 많아요', en: 'Cafes often print the door code on the receipt', zh: '韩国咖啡厅洗手间密码通常印在小票上', tw: '韓國咖啡廳洗手間密碼通常印在收據上', ja: 'カフェのトイレ暗証番号はレシートに記載されることが多いです' },
  },
];

export type QuickModifier = {
  id: string;
  korean: string;
  roman: string;
  label: Record<Lang, string>;
};

export const QUICK_MODIFIERS: readonly QuickModifier[] = [
  { id: 'p1', korean: '1명이에요.', roman: 'Han myeong-ieyo.', label: { ko: '1명이에요', en: '1 person', zh: '1位', tw: '1位', ja: '1名です' } },
  { id: 'p2', korean: '2명이에요.', roman: 'Du myeong-ieyo.', label: { ko: '2명이에요', en: '2 people', zh: '2位', tw: '2位', ja: '2名です' } },
  { id: 'p3', korean: '3명이에요.', roman: 'Se myeong-ieyo.', label: { ko: '3명이에요', en: '3 people', zh: '3位', tw: '3位', ja: '3名です' } },
  { id: 'takeout', korean: '포장해 주세요.', roman: 'Pojang-hae juseyo.', label: { ko: '포장해 주세요', en: 'Takeout', zh: '打包带走', tw: '外帶', ja: 'テイクアウト' } },
];

export const HOTEL_TAXI_PREFIX_KO = '기사님, 아래 주소로 가주세요.';
