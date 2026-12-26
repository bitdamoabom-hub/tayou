// 타유 캐릭터 (Option 3: t· 창문 마크 패밀리, 2026-12-25): clean geometric head in a royal-blue cap bearing the authentic Tayou t· mark, paired with the sky-blue dot buddy.
// Colors are fixed so the character stays crisp and recognizable in both light and dark themes.
export default function Mascot({ size = 120 }: { size?: number }) {
  return (
    <svg className="mascot" width={size} height={size} viewBox="0 0 120 120" aria-hidden="true">
      <ellipse cx="58" cy="105" rx="28" ry="4.5" fill="#0f172a" opacity=".1" />
      <circle cx="53" cy="67" r="29" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.6" />
      <path d="M28 81 C34 90 43 95 53 95 C63 95 72 90 78 81 C71 87 62 89 53 89 C44 89 35 87 28 81 Z" fill="#dbe6f6" />
      <circle cx="92" cy="79" r="14.5" fill="#f8fafc" stroke="#cbd5e1" strokeWidth="1.5" />
      <circle cx="92" cy="79" r="11" fill="#3ddcff" />
      <path d="M22 56 C23 33 36 20 53.5 20 C71 20 84 33 85 56 C69 49 38 49 22 56 Z" fill="#1d4ed8" />
      <path d="M55 49.5 C71 48 86 50 94 55.5 C83 58 68 57 53 53 Z" fill="#1338a8" />
      <g transform="translate(53.5 34.5) scale(0.052) translate(-247 -265)">
        <path fill="#fff" d="M176 86H256V156H372V230H256V300A70 70 0 0 0 326 370H372V444H326A150 144 0 0 1 176 300V230H122V156H176Z" />
        <circle cx="326" cy="300" r="48" fill="#3ddcff" />
      </g>
      <rect x="44" y="62.5" width="5.6" height="8.6" rx="2.8" fill="#0f172a" />
      <rect x="61.5" y="62.5" width="5.6" height="8.6" rx="2.8" fill="#0f172a" />
    </svg>
  );
}
