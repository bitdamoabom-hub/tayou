// The 알림 tab login card's picture: a mint bell ringing, with a bus speech bubble (11-23 design). Fixed colors except the soft circle behind it.
export default function BellArt() {
  return (
    <svg className="al-out-art" viewBox="0 0 180 130" aria-hidden="true">
      <circle cx="94" cy="66" r="58" className="al-out-glow" />
      {/* bus bubble */}
      <path d="M118 22 h40 a14 14 0 0 1 14 14 v14 a14 14 0 0 1 -14 14 h-26 l-12 10 v-10 h-2 a14 14 0 0 1 -14 -14 v-14 a14 14 0 0 1 14 -14 z" fill="#e8f6fb" />
      <rect x="128" y="30" width="22" height="25" rx="5" fill="#157f9f" />
      <rect x="132" y="34" width="14" height="9" rx="2" fill="#e8f6fb" />
      <circle cx="134" cy="49" r="2" fill="#e8f6fb" /><circle cx="144" cy="49" r="2" fill="#e8f6fb" />
      {/* ringing lines */}
      <path d="M40 46 l12 8 M34 66 h14" stroke="#2bc4d6" strokeWidth="6" strokeLinecap="round" />
      {/* bell */}
      <g className="al-out-ring">
        <circle cx="92" cy="22" r="7" fill="none" stroke="#1aa6bd" strokeWidth="5" />
        <path d="M92 26 c-20 0 -30 16 -30 36 v18 l-10 14 h80 l-10 -14 v-18 c0 -20 -10 -36 -30 -36 z" fill="#2bc4d6" />
        <path d="M74 50 c2 -8 7 -13 13 -15" stroke="#9eeaf3" strokeWidth="5" strokeLinecap="round" fill="none" />
        <circle cx="92" cy="102" r="10" fill="#157f9f" />
      </g>
    </svg>
  );
}
