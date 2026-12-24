import { useCallback, useEffect, useRef, useState } from 'react';
import { apiRequest } from './api';

export type AssistantLanguage = 'en' | 'te' | 'hi' | 'ta' | 'kn' | 'ml' | 'mr' | 'bn';

export const VOICE_LANGUAGE_MAP: Record<AssistantLanguage, { locale: string; label: string }> = {
  en: { locale: 'en-IN', label: 'English' },
  te: { locale: 'te-IN', label: 'తెలుగు (Telugu)' },
  hi: { locale: 'hi-IN', label: 'हिन्दी (Hindi)' },
  ta: { locale: 'ta-IN', label: 'தமிழ் (Tamil)' },
  kn: { locale: 'kn-IN', label: 'ಕನ್ನಡ (Kannada)' },
  ml: { locale: 'ml-IN', label: 'മലയാളം (Malayalam)' },
  mr: { locale: 'mr-IN', label: 'मराठी (Marathi)' },
  bn: { locale: 'bn-IN', label: 'বাংলা (Bengali)' },
};

interface SpeechRecognitionResultItem {
  isFinal?: boolean;
  0: { transcript: string };
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultItem>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort?: () => void;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  onerror: ((e: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
}

function detectIframe(): boolean {
  try {
    return typeof window !== 'undefined' && window.self !== window.top;
  } catch {
    return true;
  }
}

interface UseVoiceAssistantOptions {
  language: AssistantLanguage;
  voiceEnabled: boolean;
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
}

export function useVoiceAssistant({
  language,
  voiceEnabled,
  onTranscript,
  onInterim,
}: UseVoiceAssistantOptions) {
  const [listening, setListening] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [recordingMode, setRecordingMode] = useState<'none' | 'browser' | 'server'>('none');
  const [voiceStatus, setVoiceStatus] = useState('');
  const [audioLevel, setAudioLevel] = useState(0);

  const onTranscriptRef = useRef(onTranscript);
  const onInterimRef = useRef(onInterim);
  const languageRef = useRef(language);
  const voiceEnabledRef = useRef(voiceEnabled);

  useEffect(() => {
    onTranscriptRef.current = onTranscript;
  }, [onTranscript]);
  useEffect(() => {
    onInterimRef.current = onInterim;
  }, [onInterim]);
  useEffect(() => {
    languageRef.current = language;
  }, [language]);
  useEffect(() => {
    voiceEnabledRef.current = voiceEnabled;
  }, [voiceEnabled]);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const browserTranscriptRef = useRef('');
  const browserSubmittedRef = useRef(false);
  const browserErroredRef = useRef(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const autoStopTimerRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const levelRafRef = useRef<number | null>(null);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const speakSeqRef = useRef(0);

  const cleanupMeter = useCallback(() => {
    if (levelRafRef.current !== null) {
      cancelAnimationFrame(levelRafRef.current);
      levelRafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setAudioLevel(0);
  }, []);

  const cleanupMediaStream = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    cleanupMeter();
  }, [cleanupMeter]);

  const stopSpeaking = useCallback(() => {
    speakSeqRef.current += 1;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.onended = null;
      audioElRef.current.onerror = null;
      audioElRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
    setSpeaking(false);
  }, []);

  const unlockAudio = useCallback(() => {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.resume();
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }
  }, []);

  useEffect(() => {
    return () => {
      stopSpeaking();
      try {
        recognitionRef.current?.abort?.();
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        try {
          mediaRecorderRef.current.stop();
        } catch {
          // ignore
        }
      }
      cleanupMediaStream();
    };
  }, [cleanupMediaStream, stopSpeaking]);

  const playServerTts = useCallback(
    async (text: string, lang: AssistantLanguage, mySeq: number): Promise<boolean> => {
      try {
        const tts = await apiRequest<{ audioBase64: string; mimeType: string }>('/api/ai/speak', {
          method: 'POST',
          body: JSON.stringify({ text: text.slice(0, 600), language: lang }),
        });
        if (speakSeqRef.current !== mySeq) return true;
        if (!tts.audioBase64) return false;

        const binary = atob(tts.audioBase64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i += 1) {
          bytes[i] = binary.charCodeAt(i);
        }
        const blob = new Blob([bytes], { type: tts.mimeType || 'audio/wav' });
        const url = URL.createObjectURL(blob);
        audioUrlRef.current = url;

        const audio = new Audio(url);
        audioElRef.current = audio;
        setSpeaking(true);

        return await new Promise<boolean>((resolve) => {
          audio.onended = () => {
            if (speakSeqRef.current === mySeq) setSpeaking(false);
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
            resolve(true);
          };
          audio.onerror = () => {
            if (speakSeqRef.current === mySeq) setSpeaking(false);
            if (audioUrlRef.current === url) {
              URL.revokeObjectURL(url);
              audioUrlRef.current = null;
            }
            resolve(false);
          };
          void audio.play().catch(() => {
            if (speakSeqRef.current === mySeq) setSpeaking(false);
            resolve(false);
          });
        });
      } catch {
        return false;
      }
    },
    []
  );

  const playBrowserTts = useCallback((text: string, lang: AssistantLanguage, mySeq: number): boolean => {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return false;
    try {
      const targetLocale = VOICE_LANGUAGE_MAP[lang]?.locale || 'en-IN';
      window.speechSynthesis.resume();
      const voices = window.speechSynthesis.getVoices();
      const match = voices.find(
        (v) =>
          v.lang.toLowerCase() === targetLocale.toLowerCase() ||
          v.lang.toLowerCase().startsWith(lang.toLowerCase())
      );
      if (!match && lang !== 'en') return false;

      const utterance = new SpeechSynthesisUtterance(text.slice(0, 600));
      utterance.lang = match?.lang || targetLocale;
      if (match) utterance.voice = match;
      utterance.rate = 0.98;
      utterance.onstart = () => {
        if (speakSeqRef.current === mySeq) setSpeaking(true);
      };
      utterance.onend = () => {
        if (speakSeqRef.current === mySeq) setSpeaking(false);
      };
      utterance.onerror = () => {
        if (speakSeqRef.current === mySeq) setSpeaking(false);
      };
      setSpeaking(true);
      window.speechSynthesis.speak(utterance);
      return true;
    } catch {
      return false;
    }
  }, []);

  const speak = useCallback(
    async (text: string, force = false) => {
      if ((!voiceEnabledRef.current && !force) || !text.trim()) return;
      stopSpeaking();
      const mySeq = speakSeqRef.current;
      const lang = languageRef.current;

      // For non-English Indian languages, use high-quality server multilingual TTS first
      // (most browsers/OSes do not have Telugu/Tamil/Kannada/Malayalam voices installed).
      if (lang !== 'en') {
        const played = await playServerTts(text, lang, mySeq);
        if (played || speakSeqRef.current !== mySeq) return;
        playBrowserTts(text, lang, mySeq);
        return;
      }

      // For English, prefer instant server TTS when audio playback is smooth, or browser voice first
      const browserOk = playBrowserTts(text, lang, mySeq);
      if (!browserOk) {
        await playServerTts(text, lang, mySeq);
      }
    },
    [playBrowserTts, playServerTts, stopSpeaking]
  );

  const stopServerRecording = useCallback(() => {
    if (autoStopTimerRef.current !== null) {
      window.clearTimeout(autoStopTimerRef.current);
      autoStopTimerRef.current = null;
    }
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop();
      } catch {
        // ignore
      }
    }
    setListening(false);
    setRecordingMode('none');
  }, []);

  const startServerRecording = useCallback(async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices ||
      !navigator.mediaDevices.getUserMedia ||
      typeof MediaRecorder === 'undefined'
    ) {
      setVoiceStatus(
        'Voice recording is not supported in this browser. Please type your message or open in Chrome/Edge.'
      );
      return;
    }

    const activeLang = languageRef.current;
    const langLabel = VOICE_LANGUAGE_MAP[activeLang]?.label || 'English';

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const chosenMime =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
          : '';
      const recorder = chosenMime
        ? new MediaRecorder(stream, { mimeType: chosenMime })
        : new MediaRecorder(stream);

      audioChunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        cleanupMediaStream();
        const blobType = (recorder.mimeType || chosenMime || 'audio/webm').split(';')[0];
        const blob = new Blob(audioChunksRef.current, { type: blobType });
        audioChunksRef.current = [];

        if (blob.size < 300) {
          setVoiceStatus('Recording was too short. Tap the mic, speak clearly, then tap Stop.');
          return;
        }

        setTranscribing(true);
        setVoiceStatus(`Understanding your speech in ${langLabel}…`);
        try {
          const base64Audio = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onloadend = () => {
              const str = String(reader.result || '');
              const idx = str.indexOf(',');
              resolve(idx >= 0 ? str.slice(idx + 1) : str);
            };
            reader.onerror = () => reject(new Error('Could not read recorded audio.'));
            reader.readAsDataURL(blob);
          });

          const res = await apiRequest<{ transcript: string }>('/api/ai/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              audioBase64: base64Audio,
              mimeType: blobType,
              language: activeLang,
            }),
          });

          const transcript = res.transcript?.trim() || '';
          if (transcript) {
            setVoiceStatus('');
            onInterimRef.current?.('');
            onTranscriptRef.current(transcript);
          } else {
            setVoiceStatus('No clear words were heard. Tap the mic and try speaking a little closer.');
          }
        } catch (err) {
          setVoiceStatus(
            err instanceof Error
              ? err.message
              : 'Could not transcribe voice right now. Please try again or type your message.'
          );
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setListening(true);
      setRecordingMode('server');
      setVoiceStatus(`Listening in ${langLabel}… speak now, then tap Stop.`);

      // Live audio level meter + gentle silence auto-stop after speech ends
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          const startedAt = Date.now();
          let sawSpeechAt = 0;
          let lastSpeechAt = 0;

          const tick = () => {
            if (!mediaRecorderRef.current || mediaRecorderRef.current.state === 'inactive') return;
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i += 1) {
              const v = (data[i] - 128) / 128;
              sumSq += v * v;
            }
            const rms = Math.sqrt(sumSq / data.length);
            const pct = Math.min(100, Math.round(rms * 350));
            setAudioLevel(pct);

            const now = Date.now();
            if (rms > 0.035) {
              if (!sawSpeechAt) sawSpeechAt = now;
              lastSpeechAt = now;
            }

            // Auto-send after speaking >= 500ms followed by 1.8s of silence
            if (sawSpeechAt && now - startedAt > 1200 && now - lastSpeechAt > 1800) {
              stopServerRecording();
              return;
            }
            levelRafRef.current = requestAnimationFrame(tick);
          };
          levelRafRef.current = requestAnimationFrame(tick);
        }
      } catch {
        // AudioContext meter is optional — recording still works cleanly
      }

      // Hard safety cap of 12 seconds
      autoStopTimerRef.current = window.setTimeout(() => {
        stopServerRecording();
      }, 12000);
    } catch (err) {
      cleanupMediaStream();
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setVoiceStatus(
          'Microphone permission is blocked. Allow microphone access in your browser address bar, then tap the mic again.'
        );
      } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
        setVoiceStatus('No microphone was found on this device. Connect a mic or type your message.');
      } else if (name === 'NotReadableError' || name === 'TrackStartError') {
        setVoiceStatus('Microphone is busy in another app. Close other mic apps and try again.');
      } else {
        setVoiceStatus('Unable to access microphone. Please check permissions and try again.');
      }
      setListening(false);
      setRecordingMode('none');
    }
  }, [cleanupMediaStream, stopServerRecording]);

  const toggleListening = useCallback(() => {
    unlockAudio();
    if (transcribing) return;

    if (listening) {
      if (recordingMode === 'server') {
        stopServerRecording();
        return;
      }
      if (recordingMode === 'browser' && recognitionRef.current) {
        try {
          recognitionRef.current.stop();
        } catch {
          setListening(false);
          setRecordingMode('none');
        }
        return;
      }
    }

    stopSpeaking();
    setVoiceStatus('');
    onInterimRef.current?.('');

    const w = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const SpeechRec = w.SpeechRecognition || w.webkitSpeechRecognition;

    // Inside iframes (such as preview embeds), browser SpeechRecognition frequently drops audio silently.
    // Using MediaRecorder + Gemini transcription directly is significantly more reliable across all 8 languages.
    if (!SpeechRec || detectIframe()) {
      void startServerRecording();
      return;
    }

    const activeLang = languageRef.current;
    const langMeta = VOICE_LANGUAGE_MAP[activeLang] || VOICE_LANGUAGE_MAP.en;
    browserTranscriptRef.current = '';
    browserSubmittedRef.current = false;
    browserErroredRef.current = false;

    try {
      const rec = new SpeechRec();
      rec.lang = langMeta.locale;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;

      rec.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i += 1) {
          const item = event.results[i];
          const chunk = item?.[0]?.transcript || '';
          if (item?.isFinal) {
            finalText += chunk;
          } else {
            interimText += chunk;
          }
        }
        const combined = (finalText + interimText).trim();
        if (combined) {
          browserTranscriptRef.current = combined;
          onInterimRef.current?.(combined);
          setVoiceStatus(`Heard: "${combined}"`);
        }
      };

      rec.onerror = (event) => {
        const code = event?.error || '';
        browserErroredRef.current = true;
        setListening(false);
        setRecordingMode('none');

        if (code === 'not-allowed' || code === 'permission-denied') {
          setVoiceStatus(
            'Microphone permission was denied. Allow microphone access in your browser settings and try again.'
          );
          return;
        }
        if (!browserTranscriptRef.current) {
          void startServerRecording();
        }
      };

      rec.onend = () => {
        setListening(false);
        setRecordingMode('none');
        const text = browserTranscriptRef.current.trim();
        if (text && !browserSubmittedRef.current) {
          browserSubmittedRef.current = true;
          setVoiceStatus('');
          onInterimRef.current?.('');
          onTranscriptRef.current(text);
          return;
        }
        if (!browserErroredRef.current && !text) {
          // Browser ended silently with nothing — seamlessly fall back to server recording
          void startServerRecording();
        }
      };

      recognitionRef.current = rec;
      setListening(true);
      setRecordingMode('browser');
      setVoiceStatus(`Listening in ${langMeta.label}… speak now.`);
      rec.start();
    } catch {
      setListening(false);
      setRecordingMode('none');
      void startServerRecording();
    }
  }, [listening, recordingMode, startServerRecording, stopServerRecording, stopSpeaking, transcribing, unlockAudio]);

  return {
    listening,
    transcribing,
    speaking,
    recordingMode,
    voiceStatus,
    audioLevel,
    setVoiceStatus,
    toggleListening,
    speak,
    stopSpeaking,
    unlockAudio,
  };
}
