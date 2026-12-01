'use client';
// 추천 폼: 니즈 (최대 3개) + 또 갈지 (필수) + 추천 메뉴 + 한 줄 메모. 올리기와 가게 상세가 같이 쓴다.
import { useState } from 'react';
import { useT } from '@/lib/i18n/client.tsx';
import { MAX_MENU_LEN, MAX_NOTE_LEN, MAX_REC_NEEDS, VOTED_NEEDS, type NeedId, type RecInput, type Verdict } from '@/lib/food-tier.ts';

const VERDICTS: Verdict[] = ['again', 'once', 'no'];

export default function RecForm({ initial, busy, onSubmit }: { initial: RecInput | null; busy: boolean; onSubmit: (rec: RecInput) => void }) {
  const t = useT();
  const [needs, setNeeds] = useState<NeedId[]>(initial?.needs ?? []);
  const [verdict, setVerdict] = useState<Verdict | null>(initial?.verdict ?? null);
  const [menu, setMenu] = useState(initial?.menu ?? '');
  const [note, setNote] = useState(initial?.note ?? '');
  const [warn, setWarn] = useState(false);

  const toggle = (id: NeedId) =>
    setNeeds(n => n.includes(id) ? n.filter(x => x !== id) : n.length < MAX_REC_NEEDS ? [...n, id] : n);
  const submit = () => {
    if (!verdict) return setWarn(true);
    onSubmit({ needs, verdict, menu: menu.trim() || null, note: note.trim() || null });
  };

  return (
    <section className="ws-card rec-form">
      <div className="ws-field">
        <label><span>{t('rec.needs')}</span><small>{needs.length}/{MAX_REC_NEEDS}</small></label>
        <div className="ws-chips">
          {VOTED_NEEDS.map(id => (
            <button key={id} type="button" className="ws-chip" aria-pressed={needs.includes(id)} onClick={() => toggle(id)}
              disabled={!needs.includes(id) && needs.length >= MAX_REC_NEEDS}>{t(`need.${id}`)}</button>
          ))}
        </div>
      </div>
      <div className="ws-field">
        <label><span>{t('rec.verdict')}</span></label>
        <div className="seg pick">
          {VERDICTS.map(v => (
            <button key={v} type="button" aria-pressed={verdict === v} onClick={() => { setVerdict(v); setWarn(false); }}>{t(`rec.${v}`)}</button>
          ))}
        </div>
        {warn && <p className="muted rec-warn" role="alert">{t('rec.pickVerdict')}</p>}
      </div>
      <div className="ws-field">
        <label htmlFor="rec-menu"><span>{t('rec.menu')}</span><small>{menu.length}/{MAX_MENU_LEN}</small></label>
        <input id="rec-menu" className="rp-input" value={menu} maxLength={MAX_MENU_LEN} onChange={e => setMenu(e.target.value)} placeholder={t('rec.menuPh')} />
      </div>
      <div className="ws-field">
        <label htmlFor="rec-note"><span>{t('rec.note')}</span><small>{note.length}/{MAX_NOTE_LEN}</small></label>
        <input id="rec-note" className="rp-input" value={note} maxLength={MAX_NOTE_LEN} onChange={e => setNote(e.target.value)} placeholder={t('rec.notePh')} />
      </div>
      <button type="button" className="btn block" disabled={busy} onClick={submit}>{t(initial ? 'rec.update' : 'rec.save')}</button>
    </section>
  );
}
