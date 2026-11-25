import Link from 'next/link';
import type { Metadata } from 'next';
import { plansOn } from '@/lib/plan.ts';
import { TAG_ID } from '@/lib/analytics.ts';

export const metadata: Metadata = { title: '개인정보처리방침 · tayou' };

// Play Console requires this URL (https://tayou.co.kr/privacy). Keep it in step with the 데이터 보안 form there.
export default function PrivacyPage() {
  const plans = plansOn(); // subscription and ad lines only once plans launch (docs/PROJECT_SUMMARY.md 8-3)
  const ga = !!TAG_ID; // Google Analytics lines only where app/layout.tsx loads it
  return (
    <div className="page">
      <Link href="/me" className="link-btn" style={{ display: 'inline-block', marginLeft: -10 }}>‹ 내 정보</Link>
      <h1>개인정보처리방침</h1>
      <p className="muted">시행일 2026년 11월 {ga ? 23 : 16}일</p>
      <p>타유(tayou, 이하 &lsquo;서비스&rsquo;)는 버스·지하철 도착 정보와 알림을 제공하기 위해 꼭 필요한 정보만 처리합니다.</p>

      <h2>1. 처리하는 정보</h2>
      <ul>
        <li><b>Google 계정 정보</b>: 이름, 이메일 주소 (로그인할 때)</li>
        <li><b>알림 설정</b>: 정류장·역, 노선, 요일, 시간대, 걸음 시간 등 직접 만든 알림과 즐겨찾기</li>
        <li><b>알림 받는 기기 정보</b>: 웹 푸시 구독 정보 또는 안드로이드 앱의 푸시 토큰</li>
        <li><b>받은 알림 기록</b>: 알림 탭에 보여 주려고 잠깐 남기는, 보낸 알림의 제목·내용·정류장·역과 보낸 시각</li>
        {plans && <li><b>구독 정보</b>: Google Play 구매 토큰과 구독 만료 시각 (구독한 경우). 결제 수단 등 결제 정보는 Google이 처리하며 서비스는 받지 않습니다.</li>}
        <li><b>동네(길 위 이야기)</b>: 닉네임, 내가 쓴 글·댓글·제보, 도움됐어요·저도요·신고·차단 기록. 글과 댓글은 닉네임으로 다른 이용자에게 보이고, 제보는 이름 없이 보입니다. Google 이름과 이메일은 다른 이용자에게 보이지 않습니다.</li>
        <li><b>사진과 사건 위치</b>: 글에 붙인 사진(최대 2장)과, 지도 제보에서 직접 고른 사건 위치·주소. 글과 함께 다른 이용자에게 보입니다. 사진의 촬영 정보(Exif: 촬영 위치·기기)는 지우고 저장합니다.</li>
        <li><b>위치</b>: 주변 정류장·역을 찾을 때만 기기에서 쓰고, 서버에는 약 100m 단위로 반올림한 위치로 요청합니다. 위치를 저장하지 않습니다.</li>
        {ga && <li><b>이용 통계</b>: 어떤 화면을 열었는지, 기기·브라우저 종류, 대략적인 지역(도시 단위) 같은 이용 기록을 Google Analytics가 쿠키로 모읍니다. 이름·이메일·알림 내용·정확한 위치는 보내지 않습니다.</li>}
        {plans && <li><b>광고 식별자</b>: 안드로이드 앱의 무료 이용자에게 광고를 보여 주기 위해 Google AdMob이 광고 ID를 사용할 수 있습니다.</li>}
      </ul>

      <h2>2. 이용 목적</h2>
      <p>로그인, 알림 만들기와 발송, 즐겨찾기 저장, 동네 글·제보 보여 주기와 신고 처리{ga && ', 서비스 개선을 위한 이용 통계'}{plans && ', 구독 확인, (무료 이용자 대상) 광고 표시'}에만 씁니다.</p>

      <h2>3. 보관과 삭제</h2>
      <p>계정을 삭제할 때까지 보관합니다. <b>내 정보 → 계정 삭제</b>를 누르면 계정, 알림, 즐겨찾기, 기기 정보{plans ? ', 구독 기록이' : '가'} 바로 지워집니다.
        보낸 알림 기록은 7일이 지나면 지워집니다. 알림 탭의 받은 알림은 확인하고 30분 뒤(확인하지 않으면 24시간 뒤) 지워집니다. 동네 글·댓글·제보도 계정을 지우면 함께 지워지고, 제보는 1~3시간이 지나면 화면에서 사라집니다.
        글을 지우거나 계정을 지우면 그 글의 사진과 사건 위치도 함께 지워집니다.</p>
      {plans && <p>Google Play 구독은 계정을 지워도 자동으로 해지되지 않으니 Play 스토어에서 해지해 주세요.</p>}

      <h2>4. 처리를 맡기는 곳</h2>
      <ul>
        <li>Google (Firebase 인증, Firebase Cloud Messaging{ga && ', Google Analytics'}{plans && ', Google Play 결제, AdMob'})</li>
        <li>Supabase (데이터베이스), Vercel (웹 서버), Cloudflare (알림 발송 서버)</li>
        <li>Kakao (지도 표시)</li>
      </ul>

      <h2>5. 제3자 제공</h2>
      <p>법령에 따른 경우를 빼고 개인정보를 다른 곳에 팔거나 제공하지 않습니다.</p>

      <h2>6. 데이터 출처</h2>
      <p>버스·지하철 정보는 공공데이터포털(data.go.kr), 서울 열린데이터광장, 경기도 버스정보의 공공데이터를 씁니다.</p>

      <h2>7. 문의</h2>
      <p>개인정보 관련 문의와 삭제 요청은 앱의 <b>내 정보</b> 화면이나 Play 스토어 앱 정보의 개발자 연락처로 보내 주세요.</p>
    </div>
  );
}
