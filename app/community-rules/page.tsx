import Link from 'next/link';
import type { Metadata } from 'next';
import { DAILY_COMMENTS, DAILY_POSTS } from '@/lib/community.ts';

export const metadata: Metadata = { title: '동네 이용규칙 · tayou' };

// 길 위 이야기 rules and the 신고 → 임시조치 steps. Spec: docs/superpowers/specs/2026-11-19-community-plan.md §5
export default function CommunityRulesPage() {
  return (
    <div className="page">
      <Link href="/town" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ 동네</Link>
      <h1>동네 이용규칙</h1>
      <p>동네는 같은 정류장·역을 지나는 사람들이 길 위 소식을 나누는 곳이에요. 모두가 편하게 쓰도록 아래를 지켜 주세요.</p>

      <h2>1. 쓰면 안 되는 것</h2>
      <ul>
        <li>욕설, 혐오·차별 표현, 다른 사람을 괴롭히거나 위협하는 글</li>
        <li>전화번호, 계좌번호, 링크, 광고·홍보, 같은 글 반복</li>
        <li>다른 사람의 얼굴·이름·차량번호 등 알아볼 수 있는 정보 (사진도 같아요. 얼굴과 번호판이 보이지 않게 찍어 주세요)</li>
        <li>몰래 찍은 사진, 불법촬영물</li>
        <li>거짓 제보 (지나가지 않은 만차, 없는 공사 등)</li>
        <li>불법 행위, 음란물, 그 밖에 법으로 금지된 내용</li>
      </ul>

      <h2>2. 쓰는 양</h2>
      <p>글은 하루 {DAILY_POSTS}개, 처음 가입한 날은 1개까지, 댓글은 하루 {DAILY_COMMENTS}개까지 쓸 수 있어요. 사진은 글마다 2장까지 올릴 수 있어요.</p>
      <p>지도 제보(불법 주차·위험한 장애물·유기동물·습득물·정류장 문제)에 고른 위치는 글과 함께 <b>누구나 볼 수 있게 공개</b>돼요. 내 현재 위치는 저장하지 않아요.
        사진이 신고되어 숨겨지면 사진도 바로 내려가요.</p>

      <h2>3. 신고와 임시조치</h2>
      <ul>
        <li>글·댓글·제보마다 <b>신고</b>를 누를 수 있어요.</li>
        <li>서로 다른 3명이 신고하면 운영자가 보기 전이라도 <b>바로 숨겨져요</b> (임시조치).</li>
        <li>운영자가 확인해 규칙에 어긋나면 지우고, 아니면 다시 보이게 해요.</li>
        <li>규칙을 여러 번 어기면 글·댓글·제보 쓰기가 정지될 수 있어요.</li>
        <li>보기 싫은 사람은 <b>차단</b>하면 그 사람의 글과 댓글이 내게 안 보여요. 내 정보에서 풀 수 있어요.</li>
      </ul>

      <h2>4. 내 글 관리</h2>
      <p>내가 쓴 글과 댓글은 언제든 지울 수 있어요 (<Link href="/town/mine">내가 쓴 글·댓글</Link>). 계정을 지우면 모두 함께 지워져요.</p>

      <h2>5. 권리 침해 신고·문의</h2>
      <p>명예훼손이나 사생활 침해 등 권리를 침해당했다면 해당 글의 <b>신고</b>를 누르거나, Play 스토어 앱 정보의 개발자 연락처로 글 주소와 함께 알려 주세요. 확인하는 동안 글을 숨겨 둡니다.</p>
      <p className="muted">시행일 2026년 11월 19일 · <Link href="/privacy">개인정보처리방침</Link></p>
    </div>
  );
}
