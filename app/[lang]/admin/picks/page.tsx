'use client';
// Operator screen (/admin/picks, ADMIN_USER_IDS only):
// 1. Review user hidden-gem tips & 1-click adopt them into official food_picks (auto-linking submitter credit).
// 2. Add new hidden gems directly (with /api/places search auto-fill) or edit any pick's ownerBelief / story / menus / tags.
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, Check, Edit3, MapPin, Plus, Search, X } from 'lucide-react';
import { PICK_KEYWORDS, type HiddenGemPick, type PickKeywordId } from '@/lib/food-tier.ts';
import type { Place } from '@/lib/attractions.ts';

type AdminTip = {
  id: number;
  userId: number;
  handle: string | null;
  name: string;
  address: string;
  lat: number | null;
  lng: number | null;
  reason: string;
  signatureMenu: string | null;
  ownerPoint: string | null;
  status: 'pending' | 'approved' | 'rejected';
  approvedPickId: number | null;
  adminNote: string | null;
  createdAt: string;
};

type FormState = {
  editId: number | null;
  tipId: number | null;
  submitterHandle: string;
  name: string;
  category: string;
  area: string;
  address: string;
  lat: string;
  lng: string;
  phone: string;
  hours: string;
  rating: string;
  reviews: string;
  ownerBelief: string;
  story: string;
  menusText: string;
  editorTags: PickKeywordId[];
  status: 'published' | 'hidden';
};

const EMPTY_FORM: FormState = {
  editId: null,
  tipId: null,
  submitterHandle: '',
  name: '',
  category: '',
  area: 'namdaemun',
  address: '',
  lat: '',
  lng: '',
  phone: '',
  hours: '',
  rating: '0',
  reviews: '0',
  ownerBelief: '',
  story: '',
  menusText: '',
  editorTags: ['real'],
  status: 'published',
};

export default function AdminPicksPage() {
  const [picks, setPicks] = useState<HiddenGemPick[] | null | false>(null);
  const [tips, setTips] = useState<AdminTip[]>([]);
  const [tab, setTab] = useState<'tips' | 'picks'>('tips');
  const [form, setForm] = useState<FormState | null>(null);
  const [search, setSearch] = useState('');
  const [hits, setHits] = useState<Place[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => {
    fetch('/api/admin/picks')
      .then(r => (r.ok ? r.json() : null))
      .then(d => {
        if (!d) return setPicks(false);
        setPicks(d.picks ?? []);
        setTips(d.tips ?? []);
      }, () => setPicks(false));
  };

  useEffect(() => { load(); }, []);

  useEffect(() => {
    const q = search.trim();
    if (!form || q.length < 2) { setHits([]); return; }
    const c = new AbortController();
    const id = setTimeout(() => {
      fetch(`/api/places?q=${encodeURIComponent(q)}&lang=ko`, { signal: c.signal })
        .then(r => (r.ok ? r.json() : null))
        .then(d => setHits((d?.places ?? []).slice(0, 5)), () => {});
    }, 260);
    return () => { clearTimeout(id); c.abort(); };
  }, [search, form]);

  function openNew() {
    setSearch(''); setHits([]);
    setForm({ ...EMPTY_FORM });
  }

  function openAdopt(tp: AdminTip) {
    setSearch(''); setHits([]);
    setForm({
      ...EMPTY_FORM,
      tipId: tp.id,
      submitterHandle: tp.handle ?? '',
      name: tp.name,
      address: tp.address,
      lat: tp.lat != null ? String(tp.lat) : '',
      lng: tp.lng != null ? String(tp.lng) : '',
      ownerBelief: tp.ownerPoint ?? '',
      story: tp.reason,
      menusText: tp.signatureMenu ?? '',
      editorTags: ['real', 'owner'],
    });
  }

  function openEdit(p: HiddenGemPick) {
    setSearch(''); setHits([]);
    setForm({
      editId: p.id,
      tipId: null,
      submitterHandle: p.submitterHandle ?? '',
      name: p.name,
      category: p.category,
      area: p.area,
      address: p.address,
      lat: String(p.lat),
      lng: String(p.lng),
      phone: p.phone,
      hours: p.hours,
      rating: String(p.rating),
      reviews: String(p.reviews),
      ownerBelief: p.ownerBelief ?? '',
      story: p.story,
      menusText: p.menus.join('\n'),
      editorTags: [...p.editorTags],
      status: 'published',
    });
  }

  function toggleTag(id: PickKeywordId) {
    setForm(prev => {
      if (!prev) return prev;
      const has = prev.editorTags.includes(id);
      const next = has ? prev.editorTags.filter(x => x !== id) : [...prev.editorTags, id].slice(0, 4);
      return { ...prev, editorTags: next };
    });
  }

  async function saveForm(e: React.FormEvent) {
    e.preventDefault();
    if (!form || busy) return;
    setBusy(true);
    setMsg(null);
    try {
      const payload = {
        id: form.editId ?? undefined,
        tipId: form.tipId ?? undefined,
        submitterHandle: form.submitterHandle || undefined,
        name: form.name,
        category: form.category,
        area: form.area,
        address: form.address,
        lat: Number(form.lat),
        lng: Number(form.lng),
        phone: form.phone,
        hours: form.hours,
        rating: Number(form.rating) || 0,
        reviews: Number(form.reviews) || 0,
        ownerBelief: form.ownerBelief,
        story: form.story,
        menus: form.menusText,
        editorTags: form.editorTags,
        status: form.status,
      };
      const r = await fetch('/api/admin/picks', {
        method: form.editId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const d = await r.json().catch(() => null);
      if (!r.ok) {
        setMsg(d?.error ?? '저장하지 못했어요.');
        return;
      }
      setForm(null);
      setMsg(form.editId ? '맛집 정보를 수정했어요.' : form.tipId ? '제보를 공식 채택해 등재했어요!' : '새 숨은 맛집을 등록했어요!');
      load();
    } finally {
      setBusy(false);
    }
  }

  async function rejectTip(tp: AdminTip) {
    const note = prompt(`"${tp.name}" 미채택 사유(선택):`, '') ?? '';
    const r = await fetch('/api/admin/picks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'rejectTip', tipId: tp.id, adminNote: note }),
    }).catch(() => null);
    if (r?.ok) {
      setMsg('미채택 처리했어요.');
      load();
    }
  }

  const pendingCount = tips.filter(t => t.status === 'pending').length;

  return (
    <div className="page ap-page">
      <header className="tc-head">
        <Link href="/me" className="hh-ico-btn" aria-label="마이로 돌아가기"><ArrowLeft size={20} aria-hidden /></Link>
        <div className="grow">
          <h1>숨은 맛집 · 제보 관리</h1>
          <p className="muted">운영자 전용 · 배포 없이 즉시 등록/채택</p>
        </div>
        {Array.isArray(picks) && (
          <button type="button" className="btn ap-new-btn" onClick={openNew}>
            <Plus size={16} aria-hidden /> 새 맛집
          </button>
        )}
      </header>

      {msg && <div className="banner" role="status">{msg}</div>}

      {picks === null ? (
        <div className="skeleton card-skel" />
      ) : picks === false ? (
        <div className="card"><p className="muted" style={{ margin: 0 }}>운영자(ADMIN_USER_IDS) 계정만 접근할 수 있어요.</p></div>
      ) : (
        <>
          <div className="al-tabs" role="tablist">
            <button type="button" role="tab" aria-selected={tab === 'tips'} onClick={() => setTab('tips')}>
              유저 제보 {pendingCount > 0 && <span className="al-n">{pendingCount}</span>}
            </button>
            <button type="button" role="tab" aria-selected={tab === 'picks'} onClick={() => setTab('picks')}>
              등록 맛집 <span className="al-n">{picks.length}</span>
            </button>
          </div>

          {form && (
            <form className="card ap-form" onSubmit={saveForm}>
              <div className="ap-form-h">
                <b>{form.editId ? `맛집 수정 (#${form.editId})` : form.tipId ? `제보 공식 채택 (제보자: ${form.submitterHandle || '익명'})` : '새 숨은 맛집 등록'}</b>
                <button type="button" className="link-btn" onClick={() => setForm(null)} aria-label="닫기"><X size={18} /></button>
              </div>

              {!form.editId && (
                <div className="tip-field">
                  <label>장소 검색으로 좌표 자동 입력</label>
                  <div className="tip-search">
                    <Search size={15} aria-hidden />
                    <input value={search} onChange={e => setSearch(e.target.value)} placeholder="식당 이름 검색…" />
                  </div>
                  {hits.length > 0 && (
                    <ul className="tip-hits">
                      {hits.map(h => (
                        <li key={h.id}>
                          <button type="button" onClick={() => {
                            setForm(f => f ? { ...f, name: h.ko || h.name, address: h.addr || f.address, lat: String(h.lat), lng: String(h.lng), category: h.cat || f.category } : f);
                            setSearch(''); setHits([]);
                          }}>
                            <MapPin size={14} aria-hidden />
                            <span className="grow"><b>{h.name}</b><small>{h.addr}</small></span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}

              <div className="ap-grid2">
                <div className="tip-field"><label>가게 이름 *</label><input required value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></div>
                <div className="tip-field"><label>카테고리</label><input value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} placeholder="한식 (칼국수)" /></div>
                <div className="tip-field"><label>권역 코드</label><input value={form.area} onChange={e => setForm({ ...form, area: e.target.value })} placeholder="namdaemun / gyeongdong / 성수" /></div>
                <div className="tip-field"><label>전화번호</label><input value={form.phone} onChange={e => setForm({ ...form, phone: e.target.value })} /></div>
                <div className="tip-field"><label>위도 *</label><input required value={form.lat} onChange={e => setForm({ ...form, lat: e.target.value })} /></div>
                <div className="tip-field"><label>경도 *</label><input required value={form.lng} onChange={e => setForm({ ...form, lng: e.target.value })} /></div>
                <div className="tip-field"><label>참고 별점</label><input value={form.rating} onChange={e => setForm({ ...form, rating: e.target.value })} /></div>
                <div className="tip-field"><label>참고 리뷰수</label><input value={form.reviews} onChange={e => setForm({ ...form, reviews: e.target.value })} /></div>
              </div>

              <div className="tip-field"><label>주소</label><input value={form.address} onChange={e => setForm({ ...form, address: e.target.value })} /></div>
              <div className="tip-field"><label>영업시간</label><input value={form.hours} onChange={e => setForm({ ...form, hours: e.target.value })} placeholder="매일 11:00~21:00" /></div>
              <div className="tip-field">
                <label>🤝 사장님의 장사 신념 한 줄 (핵심 노출!)</label>
                <input value={form.ownerBelief} onChange={e => setForm({ ...form, ownerBelief: e.target.value })} placeholder="예: 매일 새벽 5시 사골을 직접 고아 9,000원에 푸짐하게 내어드려요" />
              </div>
              <div className="tip-field">
                <label>주인장 취재 스토리</label>
                <textarea rows={3} value={form.story} onChange={e => setForm({ ...form, story: e.target.value })} />
              </div>
              <div className="tip-field">
                <label>메뉴 목록 (한 줄에 하나, 예: 갈치조림: 14,000원 (대표메뉴))</label>
                <textarea rows={4} value={form.menusText} onChange={e => setForm({ ...form, menusText: e.target.value })} />
              </div>
              <div className="tip-field">
                <label>에디터 추천 키워드 (최대 4개)</label>
                <div className="gd-chips">
                  {PICK_KEYWORDS.map(k => (
                    <button key={k.id} type="button" aria-pressed={form.editorTags.includes(k.id)} onClick={() => toggleTag(k.id)}>
                      {k.emoji} {k.label}
                    </button>
                  ))}
                </div>
              </div>

              <button type="submit" className="btn block" disabled={busy}>
                {busy ? '저장 중…' : form.editId ? '수정 저장' : form.tipId ? '공식 채택 & 등재하기' : '새 맛집 등재하기'}
              </button>
            </form>
          )}

          {tab === 'tips' ? (
            <div className="ap-list">
              {tips.length === 0 ? (
                <div className="card"><p className="muted" style={{ margin: 0 }}>아직 접수된 유저 제보가 없어요.</p></div>
              ) : tips.map(tp => (
                <div key={tp.id} className="card ap-item">
                  <div className="ap-item-top">
                    <b>{tp.name}</b>
                    <span className={`sc-st ${tp.status === 'pending' ? 'pend' : tp.status === 'approved' ? 'ok' : 'no'}`}>
                      {tp.status === 'pending' ? '대기 중' : tp.status === 'approved' ? '채택됨' : '미채택'}
                    </span>
                  </div>
                  <div className="muted">제보자: {tp.handle ?? `#${tp.userId}`} · {tp.address || '주소 미입력'}</div>
                  {tp.ownerPoint && <p className="ap-owner">🤝 {tp.ownerPoint}</p>}
                  <p className="ap-reason">{tp.reason}</p>
                  {tp.signatureMenu && <div className="muted">대표메뉴: {tp.signatureMenu}</div>}
                  {tp.status === 'pending' && (
                    <div className="ap-acts">
                      <button type="button" className="btn" onClick={() => openAdopt(tp)}><Check size={15} aria-hidden /> 공식 채택 준비</button>
                      <button type="button" className="btn ghost" onClick={() => rejectTip(tp)}>미채택</button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          ) : (
            <div className="ap-list">
              {picks.map(p => (
                <div key={p.id} className="card ap-item">
                  <div className="ap-item-top">
                    <b>{p.tier.emoji} {p.name}</b>
                    <span className="muted">추천 +{p.votesCount.toLocaleString()}</span>
                  </div>
                  <div className="muted">
                    {p.area} · {p.category}{p.submitterHandle ? ` · ${p.submitterHandle}님 제보` : ''}
                  </div>
                  {p.ownerBelief && <p className="ap-owner">“{p.ownerBelief}”</p>}
                  <div className="ap-acts">
                    <button type="button" className="btn ghost" onClick={() => openEdit(p)}>
                      <Edit3 size={14} aria-hidden /> 수정 · 신념 편집
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}
