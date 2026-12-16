import Link from 'next/link';
import { BIZ } from '@/lib/biz.ts';
import type { Lang } from '@/lib/i18n/index.ts';

const L = {
  ko: { h: '사업자 정보', name: '상호', owner: '대표자', regNo: '사업자등록번호', salesNo: '통신판매업 신고번호', address: '주소', email: '이메일', phone: '전화', ask: '문의·건의하기 게시판' },
  en: { h: 'Business information', name: 'Business name', owner: 'Representative', regNo: 'Business registration no.', salesNo: 'Mail-order business no.', address: 'Address', email: 'Email', phone: 'Phone', ask: 'Questions & suggestions board' },
  zh: { h: '经营者信息', name: '商号', owner: '代表人', regNo: '营业执照号', salesNo: '通信销售业申报号', address: '地址', email: '邮箱', phone: '电话', ask: '咨询·建议留言板' },
  tw: { h: '經營者資訊', name: '商號', owner: '代表人', regNo: '營業執照號', salesNo: '通信銷售業申報號', address: '地址', email: '信箱', phone: '電話', ask: '諮詢·建議留言板' },
  ja: { h: '事業者情報', name: '商号', owner: '代表者', regNo: '事業者登録番号', salesNo: '通信販売業申告番号', address: '住所', email: 'メール', phone: '電話', ask: 'お問い合わせ・ご意見掲示板' },
} as const;

/** Where to send refund and support requests: the email once set, else the public board. */
export function Contact({ lang }: { lang: Lang }) {
  return BIZ.email ? <a href={`mailto:${BIZ.email}`}>{BIZ.email}</a> : <Link href="/town/board">{L[lang].ask}</Link>;
}

export default function BizInfo({ lang }: { lang: Lang }) {
  const l = L[lang];
  const rows = (['name', 'owner', 'regNo', 'salesNo', 'address', 'email', 'phone'] as const).filter(k => BIZ[k]);
  if (!rows.length) return null;
  return (
    <>
      <h2>{l.h}</h2>
      <ul>{rows.map(k => <li key={k}>{l[k]}: {lang !== 'ko' && k === 'owner' ? BIZ.ownerEn : lang !== 'ko' && k === 'address' ? BIZ.addressEn : BIZ[k]}</li>)}</ul>
    </>
  );
}
