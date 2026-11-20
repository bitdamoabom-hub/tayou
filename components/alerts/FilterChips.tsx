// A row of single-choice chips (전체·지하철·버스·출퇴근 on the feed).
import type { LucideIcon } from 'lucide-react';

type Chip<K extends string> = { key: K; label: string; icon?: LucideIcon };

export default function FilterChips<K extends string>({ chips, value, onChange, label }: { chips: Chip<K>[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <div className="af-chips" role="group" aria-label={label}>
      {chips.map(({ key, label: l, icon: Icon }) => (
        <button key={key} className="af-chip" aria-pressed={value === key} onClick={() => onChange(key)}>
          {Icon && <Icon size={15} aria-hidden />}{l}
        </button>
      ))}
    </div>
  );
}
