'use client';
// 글 보기: the post, 👍 도움됐어요, 신고, ⋯ (차단 · 지우기), comments, and a 300-char composer above the tab bar.
// No profile pages. Design: docs/design/community-on-app.html (글 보기). Spec: docs/superpowers/specs/2026-11-19-community-plan.md §3
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { agoText, BOARD, COMMENT_MAX, kindEmoji, kindLabel, photoUrl, spotPast, type PostRow } from '@/lib/community.ts';
import { loadCommunityMe, markTownSeen, setTownNotice } from '@/lib/community-client.ts';
import { requestLogin } from '@/lib/fav-store.ts';
import { buzz } from '@/lib/haptics.ts';
import { postTag } from './PostList.tsx';
import { useLang, useT } from '@/lib/i18n/client.tsx';
import { googleUrl, hasOnDevice, onDevice, within } from '@/lib/translate.ts';
import Sheet, { leaveSheet } from './Sheet.tsx';
import ConfirmSheet from './ConfirmSheet.tsx';
import DeleteSheet from './DeleteSheet.tsx';
import { Bus, Languages, MapPin, Megaphone, ThumbsUp, TrainFront, UserRoundX } from 'lucide-react';

type Post = PostRow & { hidden: boolean; mine: boolean };
type Comment = { id: number; body: string; createdAt: string; handle: string | null; hidden: boolean; author: string; mine: boolean };
type Data = { post: Post; comments: Comment[]; helped: boolean; admin: boolean };
type Target = { type: 'post' | 'comment'; id: number };
const REASONS = ['spam', 'abuse', 'privacy', 'false', 'etc'] as const; // sent to the API as is; shown as town.reason.<k>

export default function PostView({ id }: { id: string }) {
  const tr = useT();
  const lang = useLang();
  const router = useRouter();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [flagging, setFlagging] = useState<Target | null>(null);
  const [menu, setMenu] = useState<Target | null>(null); // ⋯ for a post or comment
  const [deleting, setDeleting] = useState<Target | null>(null); // the 지우기 confirm sheet
  const [blocking, setBlocking] = useState<Target | null>(null); // the 차단 confirm sheet
  const [big, setBig] = useState<string | null>(null); // a photo shown full screen
  const [trs, setTrs] = useState<Record<string, string> | null>(null); // 번역 보기: title, body, c<id> in the screen's language
  const [trOn, setTrOn] = useState(false);
  const [trBusy, setTrBusy] = useState(false);
  const [trLink, setTrLink] = useState<string | null>(null); // on-device translation failed: Google Translate to tap

  async function load() {
    const r = await fetch(`/api/community/posts/${id}`).catch(() => null);
    const d = await r?.json().catch(() => null);
    if (!r?.ok) return setError(d?.error ?? tr('town.loadPostFail'));
    setData(d);
    if (d.post.mine) markTownSeen(); // I've seen the replies to my post
  }
  useEffect(() => { load(); }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  async function call(url: string, method: string, body?: object): Promise<Record<string, unknown> | null> {
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).catch(() => null);
    if (r?.status === 401) { requestLogin('login.why.join'); return null; }
    const d = await r?.json().catch(() => ({}));
    if (!r?.ok) { setMsg(d?.error ?? tr('town.pv.fail')); return null; }
    return d ?? {};
  }

  async function helpful() {
    const d = await call(`/api/community/posts/${id}/helpful`, 'POST');
    if (d && data) { buzz(); setData({ ...data, helped: !!d.added || data.helped, post: { ...data.post, helpful: Number(d.helpful) } }); }
  }
  async function send() {
    if (!text.trim() || busy) return;
    setBusy(true);
    const d = await call(`/api/community/posts/${id}/comments`, 'POST', { body: text });
    setBusy(false);
    if (d) { buzz(); setText(''); setMsg(null); load(); }
  }
  async function flag(reason: string) {
    if (!flagging) return;
    const d = await call('/api/community/flag', 'POST', { ...flagging, reason });
    setFlagging(null);
    if (d) setMsg(tr('town.pv.flagged'));
  }
  async function block() {
    if (!blocking) return;
    const ok = await call('/api/community/blocks', 'POST', blocking);
    if (ok) await loadCommunityMe(true);
    if (ok && blocking.type === 'post') return leaveSheet(() => router.push('/town'));
    setBlocking(null);
    if (ok) load();
  }
  async function remove() {
    if (!deleting) return;
    const t = deleting;
    const url = t.type === 'post' ? `/api/community/posts/${t.id}` : `/api/community/comments/${t.id}`;
    const ok = await call(url, 'DELETE');
    if (ok && t.type === 'post') { setTownNotice('town.deleted'); return leaveSheet(() => router.replace('/town')); } // no way back to a deleted post
    setDeleting(null);
    if (ok) load();
  }

  /** On-device translation in place (title, body, comments), else Google Translate in a new tab. A second tap shows the original. */
  async function translate() {
    if (!data || trBusy) return;
    if (trs) return setTrOn(on => !on);
    const { post, comments } = data;
    const src = [post.title, post.body].filter(Boolean).join('\n\n');
    if (!hasOnDevice()) return void window.open(googleUrl(src, lang), '_blank', 'noopener'); // before any await: keeps the tap's popup permission
    setTrBusy(true);
    const t = await onDevice(lang);
    const parts: [string, string][] = [['title', post.title ?? ''], ['body', post.body ?? ''], ...comments.map(c => [`c${c.id}`, c.body] as [string, string])];
    const out = t && await within(Promise.all(parts.map(([, s]) => (s ? t.translate(s) : ''))), 15000);
    setTrBusy(false);
    // the tap's popup permission is gone after waiting: offer Google Translate as a link to tap instead
    if (!out) return setTrLink(googleUrl(src, lang));
    setTrs(Object.fromEntries(parts.map(([k], i) => [k, out[i]])));
    setTrOn(true);
  }
  const shown = (k: string, s: string) => (trOn && trs?.[k]) || s;

  const back = <div className="cm-top"><Link href="/town">‹ {tr('tab.town')}</Link></div>;
  if (error) return <div className="page">{back}<p className="muted">{error}</p></div>;
  if (!data) return <div className="page">{back}<div className="skeleton card-skel" /></div>;
  const { post, comments } = data, now = Date.now(), tag = postTag(post, tr);
  const placeName = post.place === BOARD.key ? tr('town.board.name') : post.placeName;
  const menuMine = menu && (menu.type === 'post' ? post.mine : comments.find(c => c.id === menu.id)?.mine);

  return (
    <div className="page">
      <div className="cm-top">
        <Link href="/town">‹ {tr('tab.town')}</Link>
        <button className="link-btn" aria-label={tr('town.more')} onClick={() => setMenu({ type: 'post', id: post.id })}>⋯</button>
      </div>
      <div className="card">
        <div className="cm-pm">
          <b>{post.place.startsWith('bus_stop:') ? <Bus size={14} aria-hidden /> : post.place.startsWith('dong:') ? <MapPin size={14} aria-hidden /> : post.place === BOARD.key ? <Megaphone size={14} aria-hidden /> : <TrainFront size={14} aria-hidden />} {post.place === BOARD.key ? <Link href="/town/board">{placeName}</Link> : placeName}</b> · <span className={`cm-cat ${post.category}`}>{kindEmoji(post.category)} {kindLabel(post.category, tr)}</span>
          {' · '}{post.handle ?? tr('town.anon')} · {agoText(Date.parse(post.createdAt), now, tr)}{post.hidden ? ` · ${tr('town.hidden')}` : ''}{spotPast(post, now) ? ` · ${tr('town.past')}` : ''}
        </div>
        {post.title && <h2 className="pv-title">{shown('title', post.title)}</h2>}
        {post.at && (
          <div className="pv-at">
            <MapPin size={14} aria-hidden /> <span className="grow">{post.spot ?? tr('town.pv.spot')}</span>
            <a href={`https://map.kakao.com/link/map/${encodeURIComponent(post.title ?? post.placeName)},${post.at.lat},${post.at.lng}`} target="_blank" rel="noopener noreferrer">{tr('town.pv.kakao')}</a>
          </div>
        )}
        {post.photos.length > 0 && (
          <div className="pv-photos">
            {post.photos.map((k, i) => (
              <button key={k} onClick={() => setBig(k)} aria-label={tr('town.pv.photoBig', { n: i + 1 })}>
                <img src={data.admin && post.hidden ? `/api/admin/community/photo?key=${k}` : photoUrl(k)} alt={tr('town.photo', { n: i + 1 })} />
              </button>
            ))}
          </div>
        )}
        {post.body && <div className="cm-pt cm-body">{shown('body', post.body)}</div>}
        {lang !== 'ko' && (post.title || post.body) && (trLink
          ? <a className="link-btn pv-tr" href={trLink} target="_blank" rel="noopener noreferrer"><Languages size={14} aria-hidden /> {tr('town.tr.google')}</a>
          : <button className="link-btn pv-tr" onClick={translate} disabled={trBusy}><Languages size={14} aria-hidden /> {tr(trBusy ? 'town.tr.busy' : trOn ? 'town.tr.orig' : 'town.tr.show')}</button>
        )}
        {tag && <div className="cm-pf"><span className="pill">{tag}</span></div>}
        <div className="rp-acts" style={{ marginTop: 14 }}>
          <button className="btn ghost" aria-pressed={data.helped} onClick={helpful}><ThumbsUp size={16} aria-hidden /> {tr('town.helpful', { n: post.helpful })}</button>
          {!post.mine && <button className="btn ghost" style={{ flex: 'none' }} onClick={() => setFlagging({ type: 'post', id: post.id })}>{tr('town.flag')}</button>}
        </div>
      </div>
      {msg && <p className="muted" role="status">{msg}</p>}

      <div className="section-title"><span>{tr('town.comments', { n: comments.length })}</span></div>
      <div className="card" style={{ padding: '4px 16px' }}>
        {!comments.length && <p className="muted" style={{ margin: '12px 0' }}>{tr('town.pv.noComments')}</p>}
        {comments.map(c => (
          <div className="cm-cmt" key={c.id}>
            <span className="cm-av" aria-hidden>{c.mine ? '🙂' : '💬'}</span>
            <div className="grow">
              <div className="n">{c.handle ?? tr('town.anon')}{c.author === post.author ? ` · ${tr('town.pv.author')}` : ''} <span>· {agoText(Date.parse(c.createdAt), now, tr)}{c.hidden ? ` · ${tr('town.hidden')}` : ''}</span></div>
              <div className="x">{shown(`c${c.id}`, c.body)}</div>
            </div>
            <button className="link-btn rp-flag" aria-label={tr('town.pv.commentMore')} onClick={() => setMenu({ type: 'comment', id: c.id })}>⋯</button>
          </div>
        ))}
      </div>
      <div style={{ height: 80 }} />

      <form className="cm-composer" onSubmit={e => { e.preventDefault(); send(); }}>
        <input className="in" value={text} onChange={e => setText(e.target.value)} maxLength={COMMENT_MAX} placeholder={tr('town.pv.commentPh', { n: COMMENT_MAX })} aria-label={tr('town.pv.comment')} />
        <button className="btn" disabled={busy || !text.trim()}>{busy ? '…' : tr('town.post')}</button>
      </form>

      {menu && (
        <Sheet label={tr('town.more')} fit onClose={() => setMenu(null)}>
          <div className="sheet-actions" style={{ flexDirection: 'column', position: 'static', margin: 0, padding: 0 }}>
            {(menuMine || data.admin) && <button className="btn ghost block" onClick={() => { setDeleting(menu); setMenu(null); }}>{tr(menu.type === 'post' ? 'town.pv.delPost' : 'town.pv.delComment')}</button>}
            {!menuMine && <button className="btn ghost block" onClick={() => { setFlagging(menu); setMenu(null); }}>{tr('town.pv.flagIt')}</button>}
            {!menuMine && <button className="btn ghost block" onClick={() => { setBlocking(menu); setMenu(null); }}>{tr('town.pv.block')}</button>}
            <button className="btn block" onClick={() => setMenu(null)}>{tr('common.close')}</button>
          </div>
        </Sheet>
      )}
      {deleting && (
        <DeleteSheet type={deleting.type} comments={deleting.type === 'post' ? comments.length : 0}
          onDelete={remove} onClose={() => setDeleting(null)} />
      )}
      {blocking && <ConfirmSheet title={tr('town.pv.block')} lead={tr('town.pv.blockConfirm')} icon={UserRoundX} onGo={block} onClose={() => setBlocking(null)} />}
      {big && (
        <button className="pv-big" onClick={() => setBig(null)} aria-label={tr('town.pv.photoClose')}>
          <img src={data.admin && post.hidden ? `/api/admin/community/photo?key=${big}` : photoUrl(big)} alt="" />
        </button>
      )}
      {flagging && (
        <Sheet label={tr('town.flag')} fit onClose={() => setFlagging(null)}>
          <h2>{tr('town.pv.why')}</h2>
          <p className="muted" style={{ fontSize: 13 }}>{tr('town.pv.flagNote')} <Link href="/community-rules">{tr('town.rules')}</Link></p>
          <div style={{ display: 'grid', gap: 8 }}>
            {REASONS.map(k => <button key={k} className="btn ghost block" onClick={() => flag(k)}>{tr(`town.reason.${k}`)}</button>)}
          </div>
        </Sheet>
      )}
    </div>
  );
}
