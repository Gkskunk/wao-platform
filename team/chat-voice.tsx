import React, { useEffect, useId, useRef, useState } from 'react';
import { Mic, Square, Volume2, X } from 'lucide-react';

// Keep experimental recognition types scoped here; never use a server-backed fallback.
type RecognitionResult = { isFinal: boolean; readonly [index: number]: { transcript: string } };
type RecognitionEvent = { resultIndex: number; results: { length: number; readonly [index: number]: RecognitionResult } };
type LocalRecognition = {
  processLocally: boolean;
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onresult: ((event: RecognitionEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
};
type LocalOptions = { langs: string[]; processLocally: true };
type LocalRecognitionConstructor = {
  new (): LocalRecognition;
  available?: (options: LocalOptions) => Promise<string>;
  install?: (options: LocalOptions) => Promise<boolean>;
};
type SpeechWindow = Window & {
  SpeechRecognition?: LocalRecognitionConstructor;
  webkitSpeechRecognition?: LocalRecognitionConstructor;
};
type DraftPhase = 'idle' | 'checking' | 'needs-pack' | 'installing' | 'starting' | 'listening' | 'stopping' | 'unavailable';
const fallback = 'Use your OS keyboard dictation or type instead.';
const compact = { display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: '.4rem' } as const;
const localOptions = (): LocalOptions => ({ langs: [navigator.language || 'en-US'], processLocally: true });

function recognitionConstructor(): LocalRecognitionConstructor | undefined {
  if (typeof window === 'undefined') return undefined;
  const browser = window as SpeechWindow;
  return browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
}

function abortRecognition(recognition: LocalRecognition | null): void {
  if (!recognition) return;
  recognition.onstart = null;
  recognition.onend = null;
  recognition.onresult = null;
  recognition.onerror = null;
  try { recognition.abort(); } catch { /* Already stopped. */ }
}

export function VoiceDraft({ onTranscript, disabled = false }: {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}) {
  const statusId = useId();
  const [phase, setPhase] = useState<DraftPhase>('idle');
  const [status, setStatus] = useState('Dictate locally into your draft; review before sending.');
  const [error, setError] = useState(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const recognition = useRef<LocalRecognition | null>(null);
  const callback = useRef(onTranscript);
  const isDisabled = useRef(disabled);
  callback.current = onTranscript;
  isDisabled.current = disabled;

  useEffect(() => {
    mounted.current = true;
    // A missing capability is not consent to use the ordinary, potentially remote API.
    const Constructor = recognitionConstructor();
    let supported = false;
    try {
      supported = !!Constructor && typeof Constructor.available === 'function'
        && typeof new Constructor().processLocally === 'boolean';
    } catch { /* Unknown implementations fail closed. */ }
    if (!supported) {
      setPhase('unavailable');
      setStatus(`Verified on-device dictation is unavailable. ${fallback}`);
    }
    return () => {
      mounted.current = false;
      generation.current += 1;
      abortRecognition(recognition.current);
      recognition.current = null;
    };
  }, []);

  useEffect(() => {
    if (disabled && (phase === 'checking' || phase === 'starting' || phase === 'listening' || phase === 'stopping')) cancel();
  }, [disabled, phase]);

  function cancel() {
    generation.current += 1;
    abortRecognition(recognition.current);
    recognition.current = null;
    setPhase('idle');
    setError(false);
    setStatus('Dictation canceled; no transcript added.');
  }

  async function start() {
    if (isDisabled.current || recognition.current) return;
    const token = ++generation.current;
    const current = () => mounted.current && generation.current === token && !isDisabled.current;
    setPhase('checking');
    setError(false);
    setStatus('Checking installed on-device speech support…');
    let instance: LocalRecognition | null = null;
    try {
      const Constructor = recognitionConstructor();
      if (!Constructor || typeof Constructor.available !== 'function') throw new Error('unsupported');
      instance = new Constructor();
      // Test the actual implemented property before assignment (an arbitrary expando is not support).
      if (typeof instance.processLocally !== 'boolean') throw new Error('unsupported');
      instance.processLocally = true;
      if (instance.processLocally !== true) throw new Error('unsupported');
      const options = localOptions();
      const availability = await Constructor.available(options);
      if (!current()) { abortRecognition(instance); return; }
      if (availability === 'downloadable' && typeof Constructor.install === 'function') {
        setPhase('needs-pack');
        setStatus(`Your browser needs permission to prepare a local speech pack for ${options.langs[0]}. No microphone recording starts during setup.`);
        return;
      }
      if (availability === 'downloading') {
        setPhase('idle');
        setStatus(`Your local speech pack is downloading. Try Dictate again when it finishes. ${fallback}`);
        return;
      }
      // Never proceed with an unchecked state or fall back to remote recognition.
      if (availability !== 'available') throw new Error('unsupported');
      if (instance.processLocally !== true) throw new Error('unsupported');
      instance.lang = options.langs[0];
      instance.continuous = true;
      instance.interimResults = false;
      recognition.current = instance;
      const finalResults = new Map<number, string>();
      const owned = instance;
      let failed = false;
      const active = () => current() && recognition.current === owned;
      owned.onstart = () => {
        if (!active()) { abortRecognition(owned); return; }
        // A late start must not overwrite a user's already-requested stop.
        setPhase(previous => previous === 'stopping' ? previous : 'listening');
        setStatus(previous => previous === 'Finishing dictation…' ? previous : 'Listening on-device. Stop to add the final transcript, or cancel.');
      };
      owned.onresult = event => {
        if (!active() || failed) return;
        for (let index = event.resultIndex; index < event.results.length; index += 1) {
          const result = event.results[index];
          if (result?.isFinal && result[0]) finalResults.set(index, result[0].transcript.trim());
        }
      };
      owned.onerror = event => {
        if (!active()) return;
        failed = true;
        finalResults.clear();
        setError(true);
        setStatus(event.error === 'not-allowed' || event.error === 'service-not-allowed'
          ? `Microphone or on-device speech permission was denied. ${fallback}`
          : event.error === 'no-speech'
            ? 'No speech detected. Try again, use OS keyboard dictation, or type.'
            : `On-device dictation failed; no transcript added. ${fallback}`);
        recognition.current = null;
        generation.current += 1;
        abortRecognition(owned);
        setPhase('idle');
      };
      owned.onend = () => {
        if (!active()) return;
        recognition.current = null;
        generation.current += 1;
        owned.onstart = owned.onend = null;
        owned.onresult = owned.onerror = null;
        setPhase('idle');
        const text = [...finalResults.entries()].sort(([a], [b]) => a - b).map(([, value]) => value).filter(Boolean).join(' ');
        setStatus(text ? 'Final transcript added to draft. Review it before sending.' : 'No final transcript received. Try again or type.');
        if (text && !failed) callback.current(text);
      };
      setPhase('starting');
      setStatus('Starting on-device dictation…');
      owned.start();
    } catch {
      abortRecognition(instance);
      if (!current()) return;
      recognition.current = null;
      setPhase('unavailable');
      setError(true);
      setStatus(`Verified on-device dictation is unavailable for your language or browser. ${fallback}`);
    }
  }

  async function preparePack() {
    if (isDisabled.current || phase !== 'needs-pack') return;
    const token = ++generation.current;
    const current = () => mounted.current && generation.current === token;
    const Constructor = recognitionConstructor();
    const options = localOptions();
    setPhase('installing');
    setError(false);
    setStatus('Preparing the speech pack in your browser. No microphone is in use.');
    try {
      // This is a browser-managed language pack download, not a speech request. Only start on opt-in.
      if (!Constructor?.install || !Constructor.available || !(await Constructor.install(options))) throw new Error('unavailable');
      if (!current()) return;
      const availability = await Constructor.available(options);
      if (!current()) return;
      if (availability !== 'available') throw new Error('unavailable');
      setPhase('idle');
      setStatus('Local speech pack ready. Choose Dictate to start the microphone.');
    } catch {
      if (!current()) return;
      setPhase('needs-pack');
      setError(true);
      setStatus(`The browser could not prepare the local speech pack. Try again or use keyboard dictation or typing.`);
    }
  }

  function stop() {
    const instance = recognition.current;
    if (!instance) return;
    setPhase('stopping');
    setStatus('Finishing dictation…');
    try { instance.stop(); } catch { cancel(); }
  }

  const busy = phase === 'checking' || phase === 'starting' || phase === 'listening' || phase === 'stopping';
  const canStop = phase === 'starting' || phase === 'listening';
  return (
    <div style={compact}>
      {phase === 'needs-pack' || phase === 'installing'
        ? <button type="button" className="button small" disabled={disabled || phase === 'installing'} onClick={() => { void preparePack(); }} aria-describedby={statusId}>
          {phase === 'installing' ? 'Preparing local speech pack…' : 'Prepare local speech pack'}</button>
        : <button type="button" className="button small" disabled={disabled || phase === 'unavailable' || (busy && !canStop)}
          onClick={canStop ? stop : () => { void start(); }} aria-describedby={statusId}
          aria-label={canStop ? 'Stop dictation and add final transcript to draft' : 'Dictate into draft using verified on-device speech'}>
          {canStop ? <Square size={14} aria-hidden="true" /> : <Mic size={14} aria-hidden="true" />}
          {canStop ? 'Stop' : phase === 'unavailable' ? 'Dictation unavailable' : 'Dictate'}
        </button>}
      {busy && <button type="button" className="button small" onClick={cancel} aria-label="Cancel dictation without adding transcript">
        <X size={14} aria-hidden="true" />Cancel
      </button>}
      <small id={statusId} role="status" aria-live="polite" aria-atomic="true" className={error ? 'error' : 'muted'}>{status}</small>
    </div>
  );
}

// speechSynthesis is window-global. Switching readers cancels the prior owned playback.
let activeReader: { stop: () => void } | null = null;

export function ReadReply({ text }: { text: string }) {
  const statusId = useId();
  const [available, setAvailable] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [status, setStatus] = useState('Checking local read-aloud voices…');
  const [error, setError] = useState(false);
  const mounted = useRef(false);
  const generation = useRef(0);
  const utterance = useRef<SpeechSynthesisUtterance | null>(null);
  const owner = useRef<{ stop: () => void } | null>(null);

  function stopPlayback(announce: boolean) {
    generation.current += 1;
    const pending = utterance.current;
    utterance.current = null;
    if (pending) { pending.onstart = null; pending.onend = null; pending.onerror = null; }
    if (activeReader === owner.current && owner.current) {
      activeReader = null;
      try { window.speechSynthesis.cancel(); } catch { /* Browser teardown. */ }
    }
    owner.current = null;
    if (mounted.current) {
      setSpeaking(false);
      if (announce) { setError(false); setStatus('Read aloud stopped.'); }
    }
  }

  useEffect(() => {
    mounted.current = true;
    const synth = typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
    const refresh = () => {
      if (!mounted.current) return;
      let local = false;
      try { local = !!synth && typeof window.SpeechSynthesisUtterance === 'function' && synth.getVoices().some(voice => voice.localService === true); } catch { /* Fail closed. */ }
      setAvailable(local);
      if (!utterance.current) {
        setError(false);
        setStatus(local ? 'Read aloud uses a local device voice only.' : 'Read aloud unavailable: no verified local device voice.');
      }
    };
    refresh();
    synth?.addEventListener('voiceschanged', refresh);
    return () => {
      mounted.current = false;
      synth?.removeEventListener('voiceschanged', refresh);
      stopPlayback(false);
    };
  }, []);

  // The caller should key this component by agent/reply identity when switching agents.
  useEffect(() => {
    stopPlayback(false);
    setSpeaking(false);
    setError(false);
    setStatus(available ? 'Read aloud uses a local device voice only.' : 'Read aloud unavailable: no verified local device voice.');
    return () => { stopPlayback(false); };
  }, [text, available]);

  function read() {
    if (!text.trim()) return;
    try {
      const synth = window.speechSynthesis;
      const voices = synth.getVoices().filter(voice => voice.localService === true);
      const language = (navigator.language || 'en-US').toLowerCase();
      const voice = voices.find(item => item.lang.toLowerCase() === language)
        ?? voices.find(item => item.lang.toLowerCase().split('-')[0] === language.split('-')[0])
        ?? voices[0];
      if (!voice) {
        setAvailable(false);
        setStatus('Read aloud unavailable: no verified local device voice.');
        return;
      }
      activeReader?.stop();
      stopPlayback(false);
      // Cancel the browser's previous queue before explicit playback, never auto-speak.
      synth.cancel();
      const token = ++generation.current;
      const next = new SpeechSynthesisUtterance(text);
      next.voice = voice;
      next.lang = voice.lang;
      const playback = { stop: () => stopPlayback(true) };
      owner.current = playback;
      activeReader = playback;
      utterance.current = next;
      const current = () => mounted.current && generation.current === token && utterance.current === next;
      next.onstart = () => { if (current()) setStatus('Reading reply aloud with a local device voice.'); };
      next.onend = () => {
        if (!current()) return;
        stopPlayback(false);
        setSpeaking(false);
        setStatus('Read aloud finished.');
      };
      next.onerror = () => {
        if (!current()) return;
        stopPlayback(false);
        setSpeaking(false);
        setError(true);
        setStatus('Local read aloud failed. You can read the reply on screen.');
      };
      setError(false);
      setSpeaking(true);
      setStatus('Starting local read aloud…');
      synth.speak(next);
    } catch {
      stopPlayback(false);
      setError(true);
      setStatus('Local read aloud unavailable. You can read the reply on screen.');
    }
  }

  return (
    <div style={compact}>
      <button type="button" className="button small" disabled={!speaking && (!available || !text.trim())}
        onClick={speaking ? () => stopPlayback(true) : read} aria-describedby={statusId}
        aria-label={speaking ? 'Stop reading reply aloud' : available ? 'Read reply aloud using a local device voice' : 'Read aloud unavailable: no local device voice'}>
        {speaking ? <Square size={14} aria-hidden="true" /> : <Volume2 size={14} aria-hidden="true" />}
        {speaking ? 'Stop reading' : available ? 'Read aloud' : 'Read aloud unavailable'}
      </button>
      <small id={statusId} role="status" aria-live="polite" aria-atomic="true" className={error ? 'error' : 'muted'}>{status}</small>
    </div>
  );
}
