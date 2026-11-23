// "X을 불러오지 못했어요 · 다시 시도": where a screen's own data failed to load (not "logged out", not "nothing here").
export default function LoadError({ what, onRetry }: { what: string; onRetry: () => void }) {
  return (
    <div className="card load-err" role="alert">
      <span>{what} 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</span>
      <button className="btn ghost" onClick={onRetry}>다시 시도</button>
    </div>
  );
}
