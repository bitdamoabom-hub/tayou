'use client';
// Giant high-contrast Korean ShowCard modal with Korean Web Speech TTS and 1-tap Copy.
import { useEffect, useRef, useState } from 'react';
import { Check, Copy, Square, Volume2, X } from 'lucide-react';
import { useT } from '@/lib/i18n/client.tsx';
import { copyTextToClipboard } from '@/lib/travel/v3-plan.ts';

export type ShowCardData = { ko: string; sub?: string | null; prompt?: string };

const HANGUL_RE = /[\uAC00-\uD7A3]/;

export default function ShowCard({ ko, sub, prompt, onClose }: ShowCardData & { onClose: () => void }) {
  const t = useT();
  const [closing, setClosing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [copied, setCopied] = useState(false);
  const [canSpeak, setCanSpeak] = useState(false);
  const onCloseRef = useRef(onClose);
  const closingRef = useRef(false);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const speechGenRef = useRef(0);

  useEffect(() => { onCloseRef.current = onClose; });

  const stopSpeech = () => {
    speechGenRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
    }
    setSpeaking(false);
  };

  useEffect(() => {
    setCanSpeak(
      typeof window !== 'undefined'
      && 'speechSynthesis' in window
      && typeof SpeechSynthesisUtterance !== 'undefined',
    );
    return () => {
      if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      speechGenRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        try { window.speechSynthesis.cancel(); } catch { /* ignore */ }
      }
    };
  }, []);

  // Cancel speech if the card phrase changes while open.
  useEffect(() => {
    stopSpeech();
  }, [ko, prompt]);

  // Closes faster (120 ms) than it opens (180 ms), see .showcard-bg.closing
  const close = () => {
    if (closingRef.current) return;
    closingRef.current = true;
    stopSpeech();
    setClosing(true);
    const reduced = typeof window !== 'undefined'
      && typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimerRef.current = setTimeout(() => {
      closeTimerRef.current = null;
      onCloseRef.current();
    }, reduced ? 0 : 120);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);

  const handleSpeak = () => {
    if (!canSpeak) return;
    if (speaking) {
      stopSpeech();
      return;
    }
    const gen = ++speechGenRef.current;
    try {
      window.speechSynthesis.cancel();
      const speechText = prompt && HANGUL_RE.test(prompt) ? `${prompt} ${ko}` : ko;
      const utt = new SpeechSynthesisUtterance(speechText);
      utt.lang = 'ko-KR';
      utt.rate = 0.92;
      utt.onend = () => { if (speechGenRef.current === gen) setSpeaking(false); };
      utt.onerror = () => { if (speechGenRef.current === gen) setSpeaking(false); };
      setSpeaking(true);
      window.speechSynthesis.speak(utt);
    } catch {
      if (speechGenRef.current === gen) setSpeaking(false);
    }
  };

  const handleCopy = async () => {
    const text = prompt && HANGUL_RE.test(prompt) ? `${prompt}\n${ko}` : ko;
    const ok = await copyTextToClipboard(text);
    if (ok) {
      setCopied(true);
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current);
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div
      className={`showcard-bg${closing ? ' closing' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={t('route.showCard')}
      onClick={e => { if (e.target === e.currentTarget) close(); }}
    >
      <div className="showcard">
        <button type="button" className="showcard-x" onClick={close} aria-label={t('common.close')}>
          <X size={24} aria-hidden />
        </button>
        {prompt && <p className="showcard-prompt" lang={HANGUL_RE.test(prompt) ? 'ko' : undefined}>{prompt}</p>}
        <div className="showcard-ko" lang="ko">{ko}</div>
        {sub && <p className="showcard-sub">{sub}</p>}

        <div className="showcard-tts-row">
          {canSpeak && (
            <button
              type="button"
              className={`v3-tts-btn${speaking ? ' speaking' : ''}`}
              onClick={handleSpeak}
            >
              {speaking ? <Square size={15} fill="currentColor" aria-hidden /> : <Volume2 size={16} aria-hidden />}
              <span>{speaking ? t('v3.show.speaking') : t('v3.show.speak')}</span>
            </button>
          )}
          <button type="button" className="v3-copy-btn" onClick={handleCopy}>
            {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />}
            <span>{copied ? t('v3.show.copied') : t('v3.show.copy')}</span>
          </button>
        </div>

        <button type="button" className="btn block showcard-close" onClick={close}>{t('common.close')}</button>
      </div>
    </div>
  );
}
