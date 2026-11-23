// A winking Tayou bus that peeks over the 알림 tab's login card (11-23 design). Fixed colors, same in both themes, like components/handle/Mascot.tsx.
const INK = '#1d2a3a';

export default function BusPeek() {
  return (
    <svg className="al-out-bus" viewBox="0 0 126 112" aria-hidden="true">
      <g stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {/* hello lines */}
        <path d="M108 12 l5 -9 M115 23 l9 -4" fill="none" stroke="#1d9cc2" />
        {/* mirrors */}
        <path d="M12 40 H5 V58" fill="none" /><path d="M104 40 H111 V58" fill="none" />
        {/* roof sign, body */}
        <rect x="38" y="6" width="40" height="13" rx="6" fill="#157f9f" />
        <rect x="12" y="16" width="92" height="94" rx="24" fill="#2bb3cf" />
        {/* windshield face: eye, wink, smile */}
        <rect x="22" y="28" width="72" height="46" rx="13" fill="#fff" />
        <circle cx="45" cy="49" r="4" fill={INK} stroke="none" />
        <path d="M68 44 L75 49 L68 54" fill="none" strokeWidth="2.8" />
        <path d="M51 59 q7 7 14 0" fill="none" strokeWidth="2.6" />
        {/* headlights, grille */}
        <circle cx="30" cy="90" r="6" fill="#fff3b0" strokeWidth="2.6" />
        <circle cx="86" cy="90" r="6" fill="#fff3b0" strokeWidth="2.6" />
        <path d="M48 92 H68" fill="none" />
      </g>
      <ellipse cx="80" cy="61" rx="5" ry="3" fill="#ffb4b4" opacity=".9" />
      <ellipse cx="36" cy="61" rx="5" ry="3" fill="#ffb4b4" opacity=".9" />
    </svg>
  );
}
