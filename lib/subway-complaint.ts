// 열차 안 민원: who takes it on this stretch, and the message their SMS app opens with (components/ComplaintSheet.tsx). The rider presses send.
// Numbers checked 2026-12-26: 서울교통공사 1577-1234 phone and SMS (서울시, data.go.kr 15041397), 코레일 1544-7769 SMS (15041397), 9호선 1544-4009 SMS (metro9.co.kr),
// 공항철도 1599-7788 (airport.kr) and 신분당선 031-8018-7777 (data.go.kr) phone only. 우이신설, 신림, 서해, GTX-A: none found, so no button.
import { stationTitle } from './subway.ts';
import { bareName } from './subway-ride-page.ts';

export type Desk = { who: string; no: string; sms: boolean };
const METRO: Desk = { who: '서울교통공사', no: '1577-1234', sms: true }, KORAIL: Desk = { who: '코레일', no: '1544-7769', sms: true };
const DESKS: Record<string, Desk> = {
  '1002': METRO, '1005': METRO, '1006': METRO, '1007': METRO, '1008': METRO, '1063': KORAIL, '1067': KORAIL, '1075': KORAIL, '1081': KORAIL,
  '1009': { who: '9호선', no: '1544-4009', sms: true }, '1065': { who: '공항철도', no: '1599-7788', sms: false }, '1077': { who: '신분당선', no: '031-8018-7777', sms: false },
};
/** Lines run by both: the stations of the shorter part, and who has them. */
export const SPLIT: Record<string, { at: string[]; in: Desk; out: Desk }> = {
  '1001': { at: '서울역 시청 종각 종로3가 종로5가 동대문 동묘앞 신설동 제기동 청량리'.split(' '), in: METRO, out: KORAIL },
  '1003': { at: '대화 주엽 정발산 마두 백석 대곡 화정 원당 원흥 삼송'.split(' '), in: KORAIL, out: METRO },
  '1004': { at: '선바위 경마공원 대공원 과천 정부과천청사 인덕원 평촌 범계 금정 산본 수리산 대야미 반월 상록수 한대앞 중앙 고잔 초지 안산 신길온천 정왕 오이도'.split(' '), in: KORAIL, out: METRO },
};
/** station: where the train is now. A split line without one: null, rather than the wrong desk. */
export function complaintDesk(lineId: string, station: string | null): Desk | null {
  const s = SPLIT[lineId];
  return s ? (station ? (s.at.includes(bareName(station)) ? s.in : s.out) : null) : DESKS[lineId] ?? null;
}

/** say: what is asked for; '' = the rider writes it in the SMS app. */
export const PHRASES: { name: string; say: string }[] = [
  { name: '더워요', say: '객실이 너무 더워요. 온도를 낮춰 주세요.' },
  { name: '추워요', say: '객실이 너무 추워요. 온도를 높여 주세요.' },
  { name: '시끄러워요', say: '큰 소리로 소란을 피우는 승객이 있어요. 확인해 주세요.' },
  { name: '판매, 전도', say: '객실에서 물건을 팔거나 전도하는 사람이 있어요. 확인해 주세요.' },
  { name: '오물, 냄새', say: '객실에 오물이 있거나 냄새가 심해요. 청소해 주세요.' },
  { name: '고장 났어요', say: '객실 시설이 고장 났어요. 확인해 주세요.' },
  { name: '직접 쓰기', say: '' },
];
/** "4호선 불암산행 4658열차 5번 칸, 지금 사당역 근처예요. 객실이 너무 더워요. …": the train and car first, as the desks ask for them. */
export const complaintText = (r: { line: string; dest?: string; trainNo: string; at?: string | null; car?: number | null }, say: string): string =>
  `${r.line}${r.dest ? ` ${bareName(r.dest)}행` : ''} ${r.trainNo}열차${r.car ? ` ${r.car}번 칸` : ''}${r.at ? `, 지금 ${stationTitle(bareName(r.at))} 근처예요` : r.car ? '이에요' : '예요'}. ${say}`.trimEnd();
/** Opens the SMS app with the number and the text filled in. "?&" is the form both iOS (&body) and Android (?body) read. */
export const smsHref = (no: string, body: string): string => `sms:${no.replace(/\D/g, '')}?&body=${encodeURIComponent(body)}`;
export const telHref = (no: string): string => `tel:${no.replace(/\D/g, '')}`;
