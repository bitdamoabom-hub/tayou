// Syncs published rows from Supabase `food_picks` (75 Hannam-dong / Itaewon / Sinsa spots)
// into `lib/food-picks-db.json` preserving ALL rich DB fields:
// 5 real Naver photos, full structured menus (repr/price/desc), weekly hours_json (breaks/lastOrder),
// station walk time, price level, story, naver_place_id, plus 4-language (ko/en/zh/ja) names & labels.
// Usage:
//   npm run sync-food-picks                       (live read from Supabase DATABASE_URL)
//   node scripts/sync-food-picks-db.ts dump.json  (offline rebuild from dumped JSON)
import { readFileSync, writeFileSync } from 'node:fs';
import postgres from 'postgres';
import type {
  FoodAreaCode,
  FoodCuisineCode,
  FoodHourEntry,
  FoodMenuItem,
  FoodPick,
  PickLang,
} from '../lib/food-picks.ts';

type DbMenu = { name?: string; price?: number | null; price_text?: string | null; repr?: boolean; desc?: string | null };
type DbHour = {
  day?: string;
  start?: string | null;
  end?: string | null;
  note?: string | null;
  breaks?: unknown;
  last_order?: string | null;
};
type DbRow = {
  id: string | number;
  slug?: string | null;
  name: string;
  category?: string | null;
  area?: string | null;
  lat: number;
  lng: number;
  address?: string | null;
  phone?: string | null;
  hours?: string | null;
  rating?: number | null;
  reviews?: number | null;
  story?: string | null;
  menus?: DbMenu[] | null;
  status?: string | null;
  naver_place_id?: string | null;
  naver_category?: string | null;
  cuisine?: string | null;
  price_level?: number | null;
  hours_json?: DbHour[] | null;
  images?: string[] | null;
  station_name?: string | null;
  walk_min?: number | null;
};

type LocalizedName = { en: string; zh: string; ja: string };

const NAME_MAP: Record<string, LocalizedName> = {
  // Sinsa (5)
  '솥내음 강남 신사 가로수길점': { en: 'Sotnaeum Garosugil', zh: '锅香 釜饭 新沙林荫道店', ja: 'ソンネウム 新沙カロスキル店' },
  '카이센동 우니도 본점': { en: 'Kaisendon Unido Main', zh: '海鲜丼 UNIDO 总店', ja: '海鮮丼 ウニド 本店' },
  '치보 신사점': { en: 'Chibo Okonomiyaki Sinsa', zh: '千房 大阪烧 新沙店', ja: '千房 新沙店' },
  '갓포우오 신사점': { en: 'Kappo Uo Sinsa', zh: '割烹鱼 新沙店', ja: '割烹うお 新沙店' },
  '이자카야 우규 신사점': { en: 'Izakaya Ugyu Sinsa', zh: '居酒屋 Ugyu 新沙店', ja: '居酒屋 ウギュ 新沙店' },
  // Itaewon (5)
  '큐고': { en: 'Kyugo Izakaya', zh: 'Kyugo 居酒屋', ja: 'キュゴ 居酒屋' },
  '쿠로이야': { en: 'Kuroiya Itaewon', zh: '黑屋 梨泰院', ja: 'クロイヤ 梨泰院' },
  '이태원데판': { en: 'Itaewon Teppan', zh: '梨泰院铁板烧', ja: '梨泰院テッパン' },
  '이태원교집합': { en: 'Itaewon Gyojiphap', zh: '梨泰院交集 居酒屋', ja: '梨泰院キョジッパプ' },
  '모모의기묘한모험': { en: "Momo's Bizarre Adventure Pub", zh: 'Momo的奇妙冒险 酒馆', ja: 'モモの奇妙な冒険' },
  // Hannam-dong (65)
  '애주옥': { en: 'Aejuok Hannam', zh: '爱酒屋 汉南', ja: 'エジュオク 漢南' },
  '한남 사야': { en: 'Hannam Saya', zh: '汉南 Saya 料理酒馆', ja: '漢南サヤ' },
  '네모집 한남점': { en: 'Nemojip Hannam (Hanwoo BBQ)', zh: 'Nemojip 韩牛烤肉 汉南店', ja: 'ネモチプ 漢南店（韓牛焼肉）' },
  '아키비스트 한남점': { en: 'Archivist Coffee Hannam', zh: 'Archivist 咖啡 汉南店', ja: 'アーキビスト 漢南店' },
  '만애옥 용산 한남직영점': { en: 'Manaeok Charcoal Grilled Fish', zh: '万爱屋 窑烤鲜鱼 汉南店', ja: 'マネオク 漢南直営店（焼き魚）' },
  '남산광어': { en: 'Namsan Flounder Sashimi', zh: '南山比目鱼 熟成刺身', ja: '南山ヒラメ 熟成刺身' },
  '테비': { en: 'Tebi Japanese Dining', zh: 'Tebi 日式拉面餐馆', ja: 'テビ（中華そば・和食）' },
  '대물섬': { en: 'Daemulseom Aged Sashimi', zh: '大物岛 熟成生鱼片', ja: 'デムルソム 熟成刺身' },
  '갈란트': { en: 'Galante Crepe & Cafe', zh: 'Galante 可丽饼咖啡厅', ja: 'ガラント（クレープ・カフェ）' },
  '맛나숯불주물럭': { en: 'Matna Charcoal Beef Jumulleok', zh: 'Matna 炭火腌牛肉烤肉', ja: 'マンナ炭火チュムルロク' },
  '진주꽃돼지 한남점': { en: 'Jinju Flower Pork Hannam', zh: '晋州花猪烤肉 汉南店', ja: '晋州コットェジ 漢南店' },
  '한남댁': { en: 'Hannamdaek Dining Pub', zh: '汉南宅 熟成刺身酒馆', ja: '漢南テク（熟成刺身・酒場）' },
  '오도넛 한남점': { en: 'O Donut Hannam', zh: 'O Donut 甜甜圈 汉南店', ja: 'Oドーナツ 漢南店' },
  '이태리국시 한남': { en: 'Italy Guksi Hannam', zh: '意大利面馆 汉南（烤肠意面）', ja: 'イタリークッシ 漢南' },
  '오베뉴한남': { en: 'Ovenue Hannam Cafe', zh: 'Ovenue 汉南咖啡厅', ja: 'オーベニュー漢南' },
  '구구구': { en: 'Gugugu Brunch & Pasta', zh: 'Gugugu 早午餐意面', ja: 'グググ（ブランチ・パスタ）' },
  '한남돈까스': { en: 'Hannam Tonkatsu', zh: '汉南日式炸猪排', ja: '漢南トンカツ' },
  '타닥타닥 솥밥 더룸 한남 데이트': { en: 'Tadaktadak Sotbap Hannam', zh: 'Tadaktadak 釜饭 汉南店', ja: 'タダクタダク 釜飯 漢南' },
  '미래회관 한남본점': { en: 'Miraehoegwan Dry-Aged Pork', zh: '未来会馆 干式熟成烤猪肉', ja: '未来会館 漢南本店（熟成豚焼肉）' },
  '와 서울': { en: 'Wa Seoul Bistro', zh: 'Wa Seoul 西餐酒馆', ja: 'ワ・ソウル ビストロ' },
  '세르클 한남 본점': { en: 'Cercle Hannam Brunch', zh: 'Cercle 汉南法式早午餐', ja: 'セルクル 漢南本店' },
  '무월한남': { en: 'Muwol Hannam Korean Pub', zh: '无月汉南 韩式酒馆', ja: 'ムウォル漢南' },
  '스페인클럽 이태원점': { en: 'Spain Club Itaewon', zh: '西班牙俱乐部 梨泰院店', ja: 'スペインクラブ 梨泰院店' },
  '낫배드커피 한남': { en: 'Not Bad Coffee Hannam', zh: 'Not Bad 咖啡 汉南', ja: 'ノットバッドコーヒー 漢南' },
  '공간양 용산한남점': { en: 'Gongyang Lamb Grill Hannam', zh: '空间羊 烤羊排 汉南店', ja: 'コンガンヤン 漢南店（ラム焼肉）' },
  '다이센 스시 한국본점': { en: 'Daisen Sushi Omakase', zh: '大仙寿司 韩国总店', ja: '大仙寿司 韓国本店' },
  '한남만리': { en: 'Hannam Manri Unagi & Soba', zh: '汉南万里 鳗鱼饭荞麦面', ja: '漢南マンリ（ひつまぶし・蕎麦）' },
  '그릴도하 한남점': { en: 'Grill Doha Mediterranean', zh: 'Grill Doha 地中海烤肉', ja: 'グリルドハ 漢南店' },
  '미트볼라운지 한남본점': { en: 'Meatball Lounge Hannam', zh: '肉丸酒廊 汉南总店', ja: 'ミートボールラウンジ 漢南本店' },
  '한남한우곱창': { en: 'Hannam Hanwoo Gopchang', zh: '汉南韩牛烤肥肠', ja: '漢南韓牛コプチャン' },
  '라인드한남 & 루프탑': { en: 'Lined Hannam & Rooftop', zh: 'Lined 汉南屋顶意餐', ja: 'ラインド漢南＆ルーフトップ' },
  '월간식당 한남': { en: 'Monthly Kitchen Hannam', zh: '月刊食堂 汉南西餐', ja: '月刊食堂 漢南' },
  '제이엘 디저트바': { en: 'JL Dessert Bar Hannam', zh: 'JL 盘式甜品吧 汉南', ja: 'JLデザートバー 漢南' },
  '이치류 한남점': { en: 'Ichiryu Lamb BBQ Hannam', zh: '一流 成吉思汗烤羊 汉南店', ja: '一流 ジンギスカン 漢南店' },
  '서울동 고메이494 한남': { en: 'Seouldong Gourmet 494', zh: '首尔丼 海鲜盖饭 汉南494', ja: 'ソウルドン グルメ494漢南' },
  '로스옥 한남점': { en: 'Roseok Hanwoo Roast Hannam', zh: '罗斯屋 韩牛烤肉 汉南店', ja: 'ロスオク 漢南店（韓牛ロース）' },
  '그랜드하얏트서울 카우리': { en: 'Kauri Sushi (Grand Hyatt)', zh: '君悦酒店 Kauri 寿司', ja: 'グランドハイアット カウリ寿司' },
  '부첼리하우스': { en: 'Butcheli House Steakhouse', zh: 'Butcheli House 牛排馆', ja: 'ブッチェリハウス（ステーキ）' },
  '그랜드하얏트서울 델리': { en: 'Grand Hyatt Seoul Deli', zh: '首尔君悦酒店 烘焙坊', ja: 'グランドハイアットソウル デリ' },
  '오스테리아 오르조': { en: 'Osteria Orzo Hannam', zh: 'Osteria Orzo 意大利餐', ja: 'オステリア・オルゾ 漢南' },
  '섬마을회수산': { en: 'Seommaul Fresh Sashimi', zh: '岛村海鲜刺身', ja: 'ソムマウル刺身水産' },
  '화포식당 한남점': { en: 'Hwapo Sikdang Aged Pork', zh: '火炉食堂 熟成五花肉 汉南店', ja: 'ファポ食堂 漢南店（熟成豚焼肉）' },
  '한냄비': { en: 'Hannaembi Shabu-Shabu', zh: '韩锅 涮涮锅寿喜烧', ja: 'ハンネンビ（しゃぶしゃぶ）' },
  '시실리 한남조개구이': { en: 'Sicily Grilled Clams Hannam', zh: '西西里 汉南烤贝壳', ja: 'シシリー 漢南貝焼き' },
  '우쿠야 한남점': { en: 'Ukuya Tonkatsu Hannam', zh: 'Ukuya 日式炸猪排 汉南店', ja: 'ウクヤ 漢南店（とんかつ）' },
  '한남동 감자탕 본점': { en: 'Hannam-dong Gamjatang 24h', zh: '汉南洞土豆排骨汤 24小时总店', ja: '漢南洞カムジャタン 本店（24時間）' },
  '그랜드 하얏트 서울 갤러리': { en: 'The Gallery (Grand Hyatt)', zh: '首尔君悦酒店 下午茶廊', ja: 'グランドハイアット ギャラリー' },
  '패션5': { en: 'Passion 5 Bakery & Dessert', zh: 'Passion 5 旗舰烘焙甜品店', ja: 'パッション5（ベーカリー）' },
  '마구로센 한남점': { en: 'Magurosen Tuna Sashimi', zh: '金枪鱼专门店 汉南店', ja: 'マグロセン 漢南店' },
  '털보네꼼장어': { en: 'Teolbone Grilled Hagfish', zh: '大胡子烤盲鳗 汉南', ja: 'トルボネ ヌタウナギ焼き' },
  '바다식당': { en: 'Bada Sikdang Johnson-tang', zh: '大海食堂 约翰逊部队锅', ja: 'パダ食堂（ジョンソンタン）' },
  '산카레 한남': { en: 'San Curry Hannam', zh: '山咖喱 汉南店', ja: 'サンカレー 漢南' },
  '분지로 사운즈한남점': { en: 'Bunjiro Tonkatsu Sounds Hannam', zh: '分次郎 炸猪排 Sounds汉南', ja: '文治郎 サウンズ漢南店' },
  '스시사와 한남본점': { en: 'Sushi Sawa Hannam', zh: '寿司泽 汉南总店', ja: '寿司サワ 漢南本店' },
  '솔솥 한남점': { en: 'Solsot Pot Rice Hannam', zh: 'SolSot 釜饭 汉南店', ja: 'ソルソッ 漢南店（釜飯）' },
  '동아냉면 이태원점': { en: 'Donga Naengmyeon Spicy Noodles', zh: '东亚冷面 梨泰院汉南店', ja: 'トンア冷麺 梨泰院店' },
  '빠르크 한남본점': { en: 'Parc Hannam Korean Home Food', zh: 'Parc 汉南家常韩餐', ja: 'パルク 漢南本店（韓国家庭料理）' },
  '한남 북엇국': { en: 'Hannam Bugeoguk (Pollock Soup)', zh: '汉南明太鱼干醒酒汤', ja: '漢南プゴク（干しスケトウダラスープ）' },
  '한남부대찌개': { en: 'Hannam Budae-jjigae', zh: '汉南部队锅', ja: '漢南プデチゲ' },
  '난포 한남': { en: 'Nanpo Hannam Korean Dining', zh: '南浦 汉南韩式创意菜', ja: 'ナンポ 漢南（韓国ダイニング）' },
  '타츠수산 TATSU SUSAN': { en: 'Tatsu Susan Aged Sashimi', zh: '达水产 熟成海鲜刺身', ja: 'タツ水産 熟成刺身' },
  '제주식당': { en: 'Jeju Sikdang Seafood', zh: '济州食堂 鲜鱼海鲜', ja: '済州食堂（海鮮・刺身）' },
  '소양강회마차': { en: 'Soyanggang Sashimi Pocha', zh: '昭阳江海鲜大排档', ja: '昭陽江刺身ポチャ' },
  '장지녕간장게장 한남동본점': { en: 'Jang Jinyeong Soy Crab Main', zh: '张智宁酱蟹 汉南总店', ja: 'チャン・ジニョン カンジャンケジャン本店' },
  '한남동감자탕 한남동2호지점': { en: 'Hannam-dong Gamjatang Branch 2', zh: '汉南洞土豆排骨汤 2号店', ja: '漢南洞カムジャタン 2号店' },
};

const AREA_CODE_MAP: Record<string, FoodAreaCode> = {
  '한남동': 'hannam',
  '이태원동': 'itaewon',
  '신사동': 'sinsa',
};

const CUISINE_CODE_MAP: Record<string, FoodCuisineCode> = {
  '한식': 'korean',
  '고기/구이': 'bbq',
  '양식': 'western',
  '일식': 'japanese',
  '회/해산물': 'seafood',
  '브런치/카페': 'cafe',
  '술집': 'bar',
};

const CUISINE_LABELS: Record<FoodCuisineCode, Record<PickLang, string>> = {
  korean: { ko: '한식', en: 'Korean', zh: '韩餐', ja: '韓国料理' },
  bbq: { ko: '고기 · 구이', en: 'Korean BBQ', zh: '烤肉', ja: '焼肉' },
  western: { ko: '양식 · 비스트로', en: 'Western Bistro', zh: '西餐 · 小酒馆', ja: '洋食・ビストロ' },
  japanese: { ko: '일식', en: 'Japanese', zh: '日料', ja: '和食' },
  seafood: { ko: '회 · 해산물', en: 'Seafood & Sashimi', zh: '海鲜 · 刺身', ja: '海鮮・刺身' },
  cafe: { ko: '브런치 · 카페', en: 'Cafe & Brunch', zh: '早午餐 · 咖啡', ja: 'カフェ・ブランチ' },
  bar: { ko: '술집 · 이자카야', en: 'Izakaya & Pub', zh: '居酒屋 · 酒馆', ja: '居酒屋・酒場' },
};

const AREA_LABELS: Record<FoodAreaCode, Record<PickLang, string>> = {
  hannam: { ko: '한남동', en: 'Hannam-dong', zh: '汉南洞', ja: '漢南洞' },
  itaewon: { ko: '이태원', en: 'Itaewon', zh: '梨泰院', ja: '梨泰院' },
  sinsa: { ko: '신사 · 가로수길', en: 'Sinsa · Garosugil', zh: '新沙林荫道', ja: '新沙・カロスキル' },
};

const STATION_LABELS: Record<string, Record<PickLang, string>> = {
  '한강진': { ko: '한강진역', en: 'Hangangjin Stn', zh: '汉江镇站', ja: '漢江鎮駅' },
  '한남': { ko: '한남역', en: 'Hannam Stn', zh: '汉南站', ja: '漢南駅' },
  '이태원': { ko: '이태원역', en: 'Itaewon Stn', zh: '梨泰院站', ja: '梨泰院駅' },
  '신사': { ko: '신사역', en: 'Sinsa Stn', zh: '新沙站', ja: '新沙駅' },
  '옥수': { ko: '옥수역', en: 'Oksu Stn', zh: '玉水站', ja: '玉水駅' },
};

const KO_DAY_TO_DOW: Record<string, number> = { 일: 0, 월: 1, 화: 2, 수: 3, 목: 4, 금: 5, 토: 6 };
const DOW_LABEL: Record<PickLang, readonly string[]> = {
  ko: ['일', '월', '화', '수', '목', '금', '토'],
  en: ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'],
  zh: ['周日', '周一', '周二', '周三', '周四', '周五', '周六'],
  ja: ['日', '月', '火', '水', '木', '金', '土'],
};

function parseBreaks(raw: unknown): [string, string][] {
  if (!Array.isArray(raw)) return [];
  const out: [string, string][] = [];
  for (const item of raw) {
    if (Array.isArray(item) && item.length >= 2 && typeof item[0] === 'string' && typeof item[1] === 'string') {
      out.push([item[0].trim(), item[1].trim()]);
    } else if (typeof item === 'string' && item.includes('~')) {
      const [a, b] = item.split('~').map(x => x.trim());
      if (a && b) out.push([a, b]);
    }
  }
  return out;
}

function parseHoursSchedule(row: DbRow): FoodHourEntry[] {
  const list = Array.isArray(row.hours_json) ? row.hours_json : [];
  const entries: FoodHourEntry[] = [];
  for (const h of list) {
    const rawDay = (h.day ?? '').replace(/\(.*\)/, '').trim();
    const dow = rawDay === '매일' ? null : (KO_DAY_TO_DOW[rawDay] ?? null);
    if (rawDay !== '매일' && dow === null) continue;
    const start = typeof h.start === 'string' && /^\d{1,2}:\d{2}$/.test(h.start) ? h.start : null;
    const end = typeof h.end === 'string' && /^\d{1,2}:\d{2}$/.test(h.end) ? h.end : null;
    const note = typeof h.note === 'string' && h.note.trim() ? h.note.trim() : undefined;
    const closed = (!start && !end) || Boolean(note && /휴무/.test(note));
    entries.push({
      dow,
      start,
      end,
      breaks: parseBreaks(h.breaks),
      lastOrder: typeof h.last_order === 'string' && /^\d{1,2}:\d{2}$/.test(h.last_order) ? h.last_order : null,
      closed,
      ...(note ? { note } : {}),
    });
  }
  // Sort Mon(1)..Sat(6), Sun(0) for clean weekly display
  return entries.sort((a, b) => {
    if (a.dow === null) return -1;
    if (b.dow === null) return 1;
    const ord = (d: number) => (d === 0 ? 7 : d);
    return ord(a.dow) - ord(b.dow);
  });
}

function compactHours(schedule: FoodHourEntry[], fallbackHours: string | null | undefined, lang: PickLang): string {
  const open = schedule.find(h => !h.closed && h.start && h.end);
  if (open && open.start && open.end) {
    const span = open.start === '00:00' && open.end === '24:00' ? '24h' : `${open.start}–${open.end}`;
    const brk = open.breaks[0] ? `${open.breaks[0][0]}–${open.breaks[0][1]}` : '';
    const closedDows = schedule.filter(h => h.closed && h.dow !== null).map(h => h.dow as number);
    const closedStr = closedDows.length > 0 && closedDows.length < 7
      ? closedDows.map(d => DOW_LABEL[lang][d]).join('/')
      : '';
    if (lang === 'ko') return [span, brk ? `브레이크 ${brk}` : '', closedStr ? `${closedStr} 휴무` : ''].filter(Boolean).join(' · ');
    if (lang === 'en') return [span, brk ? `Break ${brk}` : '', closedStr ? `Closed ${closedStr}` : ''].filter(Boolean).join(' · ');
    if (lang === 'zh') return [span, brk ? `午休 ${brk}` : '', closedStr ? `${closedStr}休` : ''].filter(Boolean).join(' · ');
    return [span, brk ? `休憩 ${brk}` : '', closedStr ? `${closedStr}定休` : ''].filter(Boolean).join(' · ');
  }
  if (schedule.length > 0 && schedule.every(h => h.closed)) {
    return lang === 'ko' ? '영업시간 확인 필요' : lang === 'en' ? 'Check hours' : lang === 'zh' ? '请确认营业时间' : '営業時間要確認';
  }
  const raw = (fallbackHours ?? '').trim();
  if (!raw) return lang === 'ko' ? '영업시간 확인' : lang === 'en' ? 'Hours vary' : lang === 'zh' ? '请确认时间' : '営業時間要確認';
  return raw.split(' / ')[0].slice(0, 42);
}

function parseMenuItems(row: DbRow): FoodMenuItem[] {
  const raw = Array.isArray(row.menus) ? row.menus : [];
  const sorted = [...raw].sort((a, b) => (b.repr ? 1 : 0) - (a.repr ? 1 : 0));
  const seen = new Set<string>();
  const out: FoodMenuItem[] = [];
  for (const m of sorted) {
    const name = (m.name ?? '')
      .replace(/^\[[^\]]+\]\s*/, '')
      .replace(/^🥩\s*/, '')
      .trim();
    if (!name || name === '메뉴판' || seen.has(name)) continue;
    seen.add(name);
    const price = typeof m.price === 'number' && Number.isFinite(m.price) && m.price > 0 ? Math.round(m.price) : null;
    const rawText = (m.price_text ?? '').trim();
    const priceText = price
      ? `${price.toLocaleString('en-US')}원`
      : (rawText && !/변동/.test(rawText) ? rawText : '');
    const rawDesc = (m.desc ?? '').replace(/\s+/g, ' ').trim();
    // Skip descriptions that are just a raw number copy of price
    const desc = rawDesc && !/^\d+$/.test(rawDesc) ? rawDesc.slice(0, 110) : undefined;
    out.push({
      name,
      price,
      priceText,
      repr: Boolean(m.repr),
      ...(desc ? { desc } : {}),
    });
    if (out.length >= 24) break;
  }
  return out;
}

function cleanStory(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const lines = raw
    .split(/\r?\n/)
    .map(l => l.trim())
    .filter(Boolean);
  if (!lines.length) return undefined;
  const joined = lines.join('\n');
  return joined.length > 360 ? `${joined.slice(0, 357).trimEnd()}…` : joined;
}

function shortIntro(row: DbRow, areaCode: FoodAreaCode, cuisineCode: FoodCuisineCode, lang: PickLang): string {
  const area = AREA_LABELS[areaCode][lang];
  const cat = CUISINE_LABELS[cuisineCode][lang];
  const st = row.station_name ? (STATION_LABELS[row.station_name]?.[lang] ?? row.station_name) : '';
  const walk = typeof row.walk_min === 'number' && row.walk_min > 0 ? row.walk_min : null;
  if (lang === 'ko') return `${st && walk ? `${st} ${walk}분` : area} · ${row.naver_category || cat}`;
  if (lang === 'en') return `${st && walk ? `${st} ${walk}m` : area} · ${cat}`;
  if (lang === 'zh') return `${st && walk ? `${st} ${walk}分` : area} · ${cat}`;
  return `${st && walk ? `${st} ${walk}分` : area} · ${cat}`;
}

function toFoodPick(row: DbRow): FoodPick {
  const loc = NAME_MAP[row.name];
  const areaCode: FoodAreaCode = AREA_CODE_MAP[row.area ?? '한남동'] ?? 'hannam';
  const cuisineCode: FoodCuisineCode = CUISINE_CODE_MAP[row.cuisine ?? row.category ?? '한식'] ?? 'korean';
  const addrKo = (row.address ?? '').trim();
  const schedule = parseHoursSchedule(row);
  const menuItems = parseMenuItems(row);
  const story = cleanStory(row.story);
  const topMenusKo = menuItems.slice(0, 6).map(m => (m.priceText ? `${m.name} ${m.priceText}` : m.name));
  const topMenusIntl = menuItems.slice(0, 6).map(m => (m.priceText ? `${m.name} ${m.priceText.replace(/원/g, ' KRW')}` : m.name));

  return {
    id: `db-${row.id}`,
    lat: Number(row.lat),
    lng: Number(row.lng),
    phone: (row.phone ?? '').trim(),
    rating: Number(row.rating ?? 0),
    reviews: Number(row.reviews ?? 0),
    areaCode,
    cuisineCode,
    stationName: row.station_name ?? undefined,
    walkMin: typeof row.walk_min === 'number' ? row.walk_min : undefined,
    images: Array.isArray(row.images)
      ? row.images.filter((u): u is string => typeof u === 'string' && u.startsWith('https://')).slice(0, 5)
      : [],
    menuItems,
    hoursSchedule: schedule,
    ...(story ? { story } : {}),
    naverPlaceId: row.naver_place_id ?? undefined,
    priceLevel: typeof row.price_level === 'number' ? row.price_level : undefined,
    t: {
      ko: {
        name: row.name,
        cat: row.naver_category || CUISINE_LABELS[cuisineCode].ko,
        addr: addrKo,
        hours: compactHours(schedule, row.hours, 'ko'),
        intro: shortIntro(row, areaCode, cuisineCode, 'ko'),
        menu: topMenusKo.length ? topMenusKo : [row.name],
      },
      en: {
        name: loc?.en ?? row.name,
        cat: CUISINE_LABELS[cuisineCode].en,
        addr: `${AREA_LABELS[areaCode].en}, Seoul (${addrKo})`,
        hours: compactHours(schedule, row.hours, 'en'),
        intro: shortIntro(row, areaCode, cuisineCode, 'en'),
        menu: topMenusIntl.length ? topMenusIntl : [row.name],
      },
      zh: {
        name: loc?.zh ?? row.name,
        cat: CUISINE_LABELS[cuisineCode].zh,
        addr: `首尔 ${AREA_LABELS[areaCode].zh} (${addrKo})`,
        hours: compactHours(schedule, row.hours, 'zh'),
        intro: shortIntro(row, areaCode, cuisineCode, 'zh'),
        menu: topMenusIntl.length ? topMenusIntl : [row.name],
      },
      ja: {
        name: loc?.ja ?? row.name,
        cat: CUISINE_LABELS[cuisineCode].ja,
        addr: `ソウル ${AREA_LABELS[areaCode].ja} (${addrKo})`,
        hours: compactHours(schedule, row.hours, 'ja'),
        intro: shortIntro(row, areaCode, cuisineCode, 'ja'),
        menu: topMenusIntl.length ? topMenusIntl : [row.name],
      },
    },
  };
}

async function loadRows(): Promise<DbRow[]> {
  const fileArg = process.argv[2];
  if (fileArg) {
    return JSON.parse(readFileSync(fileArg, 'utf8')) as DbRow[];
  }
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error('Missing DATABASE_URL (pass a JSON dump path or set DATABASE_URL)');
  const sql = postgres(url, { prepare: false, max: 1, connect_timeout: 15 });
  try {
    return await sql<DbRow[]>`
      select id, slug, name, category, area, lat, lng, address, phone, hours, rating, reviews,
             story, menus, status, naver_place_id, naver_category, cuisine, price_level,
             hours_json, images, station_name, walk_min
      from food_picks
      where status = 'published'
      order by area asc, rating desc nulls last, reviews desc nulls last, id asc
    `;
  } finally {
    await sql.end();
  }
}

const rows = await loadRows();
const valid = rows
  .filter(r => r.status !== 'hidden' && r.status !== 'deleted')
  .filter(r => Number.isFinite(Number(r.lat)) && Number.isFinite(Number(r.lng)) && r.lat > 33 && r.lat < 39 && r.lng > 124 && r.lng < 132);

const picks = valid.map(toFoodPick);
const missingNames = valid.filter(r => !NAME_MAP[r.name]).map(r => r.name);
if (missingNames.length) console.warn('Unmapped restaurant names:', missingNames.join(', '));
writeFileSync(new URL('../lib/food-picks-db.json', import.meta.url), JSON.stringify(picks, null, 1) + '\n', 'utf8');
console.log(`Synced ${picks.length} full-fidelity places (avg ${(picks.reduce((s, p) => s + (p.menuItems?.length ?? 0), 0) / picks.length).toFixed(1)} menus, ${(picks.reduce((s, p) => s + (p.images?.length ?? 0), 0) / picks.length).toFixed(1)} photos) -> lib/food-picks-db.json`);
