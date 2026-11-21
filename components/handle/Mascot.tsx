// 타유 캐릭터: a round white face in a blue Tayou cap, holding a heart. Drawn in SVG from the 닉네임 sheet design (11-21).
// Colors are fixed: the character looks the same in both themes (its white face is what stands out on dark).
const INK = '#1d2a3a';

export default function Mascot({ size = 120 }: { size?: number }) {
  return (
    <svg className="mascot" width={size} height={size * 0.92} viewBox="0 0 130 120" aria-hidden="true">
      <g stroke={INK} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        {/* body */}
        <path d="M30 70 C27 44 45 31 65 31 C87 31 101 46 100 66 C99 86 89 99 70 101 C50 103 33 93 30 70 Z" fill="#fff" />
        {/* cap: crown, brim, pin logo */}
        <path d="M33 50 C35 28 52 17 69 19 C86 21 97 33 97 47 C82 42 51 42 33 50 Z" fill="#1d9cc2" />
        <path d="M90 45 C100 42 111 45 114 52 C105 53 96 51 89 49 Z" fill="#157f9f" />
        <circle cx="64" cy="31" r="6.5" fill="#fff" strokeWidth="2.4" />
        <circle cx="64" cy="31" r="2.4" fill="#1d9cc2" stroke="none" />
        {/* face: eye, wink, smile */}
        <circle cx="54" cy="66" r="3.4" fill={INK} stroke="none" />
        <path d="M76 61 L82 65.5 L76 70" fill="none" strokeWidth="2.6" />
        <path d="M62 73 q3.5 4 7 0" fill="none" strokeWidth="2.4" />
        {/* heart in its hands */}
        <path d="M38 106 C25 98 19 91 19 83 C19 76 24 73 29 73 C33 73 36 75 38 78 C40 75 43 73 47 73 C52 73 57 76 57 83 C57 91 51 98 38 106 Z" fill="#2fb2d6" />
        <circle cx="54" cy="88" r="5" fill="#fff" strokeWidth="2.4" />
        <path d="M86 92 q5 2 6 -3" fill="none" strokeWidth="2.4" />
        {/* hello lines */}
        <path d="M104 22 l4 -9 M112 31 l9 -4" fill="none" stroke="#1d9cc2" />
      </g>
      <ellipse cx="85" cy="74" rx="4.5" ry="2.6" fill="#ffb4b4" opacity=".8" />
    </svg>
  );
}
