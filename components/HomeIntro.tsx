// Logged-out home: what tayou does, in four small pictures, then sign-in. Spec: docs/superpowers/specs/2026-11-15-home-now-design.md (B).

export default function HomeIntro() {
  return (
    <section className="intro" aria-labelledby="intro-h">
      <h2 id="intro-h" className="intro-h">기다리지 말고, 맞춰 나가세요</h2>
      <div className="intro-grid">
        <div className="intro-cell">
          <div className="intro-pic now-track" aria-hidden>
            <span className="now-bus" /><span className="now-stop" /><span className="now-stop" /><span className="now-stop mine" />
          </div>
          <b>3정거장 전에 알림</b>
          <span>정류장에 오기 전에 미리 알려요</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-chip"><span className="now-dot accent" />지금 나가세요</span></div>
          <b>언제 나갈지</b>
          <span>걷는 시간에 맞춰 판단해요</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-clock">23:48</span></div>
          <b>막차 놓치지 않게</b>
          <span>버스·지하철 막차 전에 알려요</span>
        </div>
        <div className="intro-cell">
          <div className="intro-pic" aria-hidden><span className="intro-door">5-1</span></div>
          <b>빠른 하차 문</b>
          <span>엘리베이터·환승 가까운 칸</span>
        </div>
      </div>
      <a className="btn block google intro-cta" href="/login?go=1">Google로 시작하기</a>
      <p className="intro-note">알림을 받고, 즐겨찾기를 모든 기기에서 쓸 수 있어요.</p>
    </section>
  );
}
