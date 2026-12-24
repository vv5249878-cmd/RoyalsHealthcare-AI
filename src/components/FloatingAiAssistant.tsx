import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Loader2, Mic, MicOff, Send, Sparkles, Volume2, VolumeX, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { AuthUser, Doctor } from '../lib/types';
import { useVoiceAssistant, type AssistantLanguage } from '../lib/useVoiceAssistant';

const LANGUAGE_OPTIONS: Array<{ code: AssistantLanguage; short: string; label: string }> = [
  { code: 'en', short: 'EN', label: 'English' },
  { code: 'te', short: 'TE', label: 'తెలుగు (Telugu)' },
  { code: 'hi', short: 'HI', label: 'हिन्दी (Hindi)' },
  { code: 'ta', short: 'TA', label: 'தமிழ் (Tamil)' },
  { code: 'kn', short: 'KN', label: 'ಕನ್ನಡ (Kannada)' },
  { code: 'ml', short: 'ML', label: 'മലയാളം (Malayalam)' },
  { code: 'mr', short: 'MR', label: 'मराठी (Marathi)' },
  { code: 'bn', short: 'BN', label: 'বাংলা (Bengali)' },
];

interface ChatMsg {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  table?: { columns: string[]; rows: string[][] };
  proposal?: {
    actionType: 'confirm_appointment';
    entityId: number;
    label: string;
    description: string;
  };
  showDoctorQuickBook?: boolean;
}

interface FloatingAiAssistantProps {
  user: AuthUser | null;
  doctors: Doctor[];
  onNavigatePath: (path: string) => void;
  onPortalNavigate?: (tab: string) => void;
  onActionCompleted?: () => void;
}

export function FloatingAiAssistant({
  user,
  doctors,
  onNavigatePath,
  onPortalNavigate,
  onActionCompleted,
}: FloatingAiAssistantProps) {
  const [open, setOpen] = useState(false);
  const [language, setLanguage] = useState<AssistantLanguage>('en');
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [messages, setMessages] = useState<ChatMsg[]>([]);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  const sendMessageRef = useRef<(raw: string) => Promise<void>>(async () => {});

  const {
    listening,
    transcribing,
    speaking,
    voiceStatus,
    audioLevel,
    setVoiceStatus,
    toggleListening,
    speak,
    stopSpeaking,
    unlockAudio,
  } = useVoiceAssistant({
    language,
    voiceEnabled,
    onTranscript: (text) => {
      void sendMessageRef.current(text);
    },
    onInterim: (text) => {
      setInput(text);
    },
  });

  useEffect(() => {
    const welcomeText = user
      ? user.role === 'admin'
        ? `Hello ${user.fullName}. I am your hospital Personal AI Assistant. Tap the mic to speak in any language (English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, Bengali) or type commands like "Pending approvals", "Doctors in operation", or "Pending bills".`
        : `Hello ${user.fullName}. I am your Personal AI Assistant. Tap the mic to talk in your preferred language and book appointments hands-free (e.g., "Book appointment with Dr. Name tomorrow"), check doctor operation details, or view bills.`
      : 'Welcome to ROYALS Hospital! Tap the mic to speak in English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, or Bengali. Ask about doctors, or say "Login" to book appointments hands-free.';

    setMessages([
      {
        id: 'init',
        sender: 'assistant',
        text: welcomeText,
      },
    ]);
  }, [user?.id, user?.role, user?.fullName]);

  useEffect(() => {
    if (open) {
      bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, open]);

  const handlePublicQuery = (query: string) => {
    const q = query.toLowerCase();
    if (/\blogin\b|\bsign in\b|\bregister\b|\bbook\b|అపాయింట్|अपॉइंट|அப்பாயிண்ட்|ಅಪಾಯಿಂಟ್|അപ്പോ|অ্যাপ/.test(q)) {
      onNavigatePath('/login');
      return 'Opening User Login so you can sign in and book your doctor appointment hands-free.';
    }
    if (/\badmin\b/.test(q)) {
      onNavigatePath('/admin/login');
      return 'Opening the Administrator login page.';
    }
    if (/\bdoctor|\bspecialist|\boperation|\bsurgery|డాక్టర్|डॉक्टर|மருத்துவர்|ವೈದ್ಯರು|ഡോക്ടർ|ডাক্তার/.test(q)) {
      onNavigatePath('/doctors');
      const inOp = doctors.filter((d) => d.is_in_operation === 1);
      if (inOp.length > 0) {
        return `${doctors.length} active doctors found. Currently in operation: ${inOp
          .map((d) => `${d.full_name} (${d.operation_room || 'OT'}${d.operation_expected_end ? ` till ${d.operation_expected_end}` : ''})`)
          .join(', ')}.`;
      }
      return doctors.length > 0
        ? `Opening Doctor Directory. There are ${doctors.length} active doctors available.`
        : 'Opening Doctor Directory. Doctor schedules are uploaded by the hospital administrator.';
    }
    if (/\bsupport|\bhelp|\bcontact|\breview/.test(q)) {
      onNavigatePath('/support');
      return 'Opening Helpdesk, Support, and Patient Reviews.';
    }
    if (/\banalytic|\bstat/.test(q)) {
      onNavigatePath('/analytics');
      return 'Opening live Hospital Analytics.';
    }
    return 'Please sign in as a Patient so I can book appointments hands-free, check your bills, and answer your requests by voice. You can also ask to open Doctors, Analytics, Support, or Login.';
  };

  const sendMessage = useCallback(
    async (raw: string) => {
      const text = raw.trim();
      if (!text || busy) return;

      unlockAudio();
      setVoiceStatus('');
      setMessages((prev) => [...prev, { id: `u-${Date.now()}`, sender: 'user', text }]);
      setInput('');

      if (!user) {
        const reply = handlePublicQuery(text);
        setMessages((prev) => [...prev, { id: `a-${Date.now()}`, sender: 'assistant', text: reply }]);
        void speak(reply);
        return;
      }

      setBusy(true);
      try {
        const res = await apiRequest<{
          reply: string;
          intent?: string;
          table?: { columns: string[]; rows: string[][] };
          proposal?: ChatMsg['proposal'];
          uiAction?: { type: 'navigate'; target: string };
          actionPerformed?: boolean;
        }>('/api/ai/assistant', {
          method: 'POST',
          body: JSON.stringify({ message: text, language }),
        });

        const needsDoctorPicker =
          user.role === 'patient' &&
          res.intent === 'book_appointment' &&
          !res.actionPerformed &&
          doctors.length > 0;

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            sender: 'assistant',
            text: res.reply,
            table: res.table,
            proposal: res.proposal,
            showDoctorQuickBook: needsDoctorPicker,
          },
        ]);
        void speak(res.reply);

        if (res.actionPerformed) {
          onActionCompleted?.();
        }
        if (res.uiAction?.type === 'navigate' && onPortalNavigate) {
          onPortalNavigate(res.uiAction.target);
        }
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'Unable to process that request.';
        setMessages((prev) => [...prev, { id: `e-${Date.now()}`, sender: 'assistant', text: errText }]);
        void speak(errText);
      } finally {
        setBusy(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [busy, user, language, doctors, speak, unlockAudio, setVoiceStatus, onActionCompleted, onPortalNavigate]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const confirmProposal = async (proposal: NonNullable<ChatMsg['proposal']>) => {
    unlockAudio();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/ai/confirm', {
        method: 'POST',
        body: JSON.stringify({ actionType: proposal.actionType, entityId: proposal.entityId }),
      });
      setMessages((prev) => [...prev, { id: `c-${Date.now()}`, sender: 'assistant', text: res.message }]);
      void speak(res.message);
      onActionCompleted?.();
    } catch (err) {
      const errText = err instanceof Error ? err.message : 'Confirmation failed.';
      setMessages((prev) => [...prev, { id: `ce-${Date.now()}`, sender: 'assistant', text: errText }]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const quickChips = user
    ? user.role === 'admin'
      ? ['Pending approvals', 'Doctors in operation', 'Pending bills', 'Hospital summary']
      : ['Book appointment', 'Doctors in operation', 'My pending bills', 'My approval status']
    : ['Show doctors', 'Login', 'Open support'];

  return (
    <div className="fixed bottom-5 right-5 z-40 no-print flex flex-col items-end gap-3">
      {open && (
        <div
          role="dialog"
          aria-label="Personal AI Assistant"
          className="w-[375px] max-w-[calc(100vw-2rem)] h-[540px] max-h-[calc(100vh-7rem)] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3 bg-blue-700 dark:bg-blue-950 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4 text-white" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold leading-tight truncate">Personal AI Assistant</p>
                <p className="text-[11px] text-white/80 truncate">
                  {listening
                    ? 'Listening… tap mic to stop & send'
                    : transcribing
                      ? 'Transcribing your voice…'
                      : speaking
                        ? 'Speaking reply…'
                        : 'Multilingual voice & hands-free booking'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <select
                aria-label="Assistant language"
                value={language}
                onChange={(e) => setLanguage(e.target.value as AssistantLanguage)}
                className="text-[11px] font-medium px-1.5 py-1 rounded bg-white/15 text-white border border-white/25 focus:outline-none cursor-pointer"
              >
                {LANGUAGE_OPTIONS.map((l) => (
                  <option key={l.code} value={l.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                    {l.short} · {l.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => {
                  if (voiceEnabled) stopSpeaking();
                  setVoiceEnabled((v) => !v);
                }}
                aria-label={voiceEnabled ? 'Mute voice replies' : 'Enable voice replies'}
                title={voiceEnabled ? 'Voice replies ON (click to mute)' : 'Voice replies OFF (click to enable)'}
                className="p-1.5 rounded-md hover:bg-white/15 cursor-pointer"
              >
                {voiceEnabled ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-70" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  stopSpeaking();
                  setOpen(false);
                }}
                aria-label="Close AI assistant"
                className="p-1.5 rounded-md hover:bg-white/15 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Quick Actions */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-1.5 bg-slate-50 dark:bg-slate-950/60">
            {quickChips.map((chip) => (
              <button
                key={chip}
                type="button"
                onClick={() => void sendMessage(chip)}
                className="text-[11px] px-2.5 py-1 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-blue-500 hover:text-blue-700 dark:hover:text-blue-300 transition-colors cursor-pointer"
              >
                {chip}
              </button>
            ))}
          </div>

          {/* Messages */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3">
            {messages.map((m) => (
              <div key={m.id} className={`flex ${m.sender === 'user' ? 'justify-end' : 'justify-start'}`}>
                <div
                  className={`max-w-[92%] rounded-xl px-3 py-2 text-xs leading-relaxed ${
                    m.sender === 'user'
                      ? 'bg-blue-700 text-white'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="whitespace-pre-wrap flex-1">{m.text}</p>
                    {m.sender === 'assistant' && (
                      <button
                        type="button"
                        onClick={() => {
                          unlockAudio();
                          void speak(m.text, true);
                        }}
                        aria-label="Play voice reply"
                        title="Read aloud"
                        className="p-0.5 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 shrink-0 cursor-pointer"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  {m.showDoctorQuickBook && doctors.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-slate-200 dark:border-slate-700 space-y-1.5">
                      <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                        Tap a doctor to book immediately:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {doctors.slice(0, 6).map((d) => (
                          <button
                            key={d.id}
                            type="button"
                            disabled={busy}
                            onClick={() => void sendMessage(`Book appointment with ${d.full_name} tomorrow`)}
                            className="text-[11px] px-2 py-1 rounded-md bg-blue-700 hover:bg-blue-800 text-white font-medium cursor-pointer disabled:opacity-50"
                          >
                            {d.full_name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  {m.table && (
                    <div className="mt-2 overflow-x-auto rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                          <tr>
                            {m.table.columns.map((c) => (
                              <th key={c} className="px-2 py-1 font-medium whitespace-nowrap">
                                {c}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {m.table.rows.map((row, ri) => (
                            <tr key={ri}>
                              {row.map((cell, ci) => (
                                <td key={ci} className="px-2 py-1 whitespace-nowrap tabular-nums">
                                  {cell}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {m.proposal && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void confirmProposal(m.proposal!)}
                      className="mt-2 px-3 py-1.5 text-[11px] font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 cursor-pointer"
                    >
                      {m.proposal.label}
                    </button>
                  )}
                </div>
              </div>
            ))}
            {busy && <p className="text-[11px] text-slate-500 dark:text-slate-400">Working on it…</p>}
            <div ref={bottomRef} />
          </div>

          {(voiceStatus || listening || transcribing) && (
            <div className="px-3 py-2 bg-blue-50 dark:bg-blue-950/60 border-t border-blue-200 dark:border-blue-800 text-[11px] text-blue-900 dark:text-blue-200 space-y-1.5">
              <div className="flex items-center gap-2">
                {transcribing && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                <span className="truncate">{voiceStatus || (listening ? 'Listening…' : 'Processing…')}</span>
              </div>
              {listening && (
                <div className="h-1.5 w-full rounded-full bg-blue-200/70 dark:bg-blue-900 overflow-hidden">
                  <div
                    className="h-full bg-red-500 transition-all duration-75"
                    style={{ width: `${Math.max(8, audioLevel)}%` }}
                  />
                </div>
              )}
            </div>
          )}

          {/* Input + Talk button */}
          <form onSubmit={handleSubmit} className="p-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center gap-2 bg-white dark:bg-slate-900">
            <button
              type="button"
              onClick={toggleListening}
              disabled={transcribing}
              aria-label={listening ? 'Stop voice input' : 'Talk to AI Assistant'}
              title={listening ? 'Stop listening & send' : 'Tap to speak in selected language'}
              className={`p-2 rounded-lg transition-colors shrink-0 cursor-pointer disabled:opacity-60 ${
                listening
                  ? 'bg-red-600 text-white animate-pulse'
                  : 'bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-blue-900/50'
              }`}
            >
              {transcribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : listening ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Ask or tap mic to speak…"
              className="flex-1 min-w-0 px-3 py-2 text-xs border border-slate-300 dark:border-slate-600 rounded-lg bg-white dark:bg-slate-800 text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={busy || !input.trim()}
              aria-label="Send message"
              className="p-2 rounded-lg bg-blue-700 text-white hover:bg-blue-800 disabled:opacity-40 shrink-0 cursor-pointer"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}

      {/* Floating bottom-right AI Logo trigger */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? 'Close Personal AI Assistant' : 'Open Personal AI Assistant'}
        title="Personal AI Assistant (Multilingual Voice & Booking)"
        className="w-14 h-14 rounded-full bg-blue-700 hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500 text-white shadow-lg flex items-center justify-center transition-transform hover:scale-105 cursor-pointer border-2 border-white dark:border-slate-800"
      >
        {open ? <X className="w-6 h-6" /> : <Sparkles className="w-6 h-6" />}
      </button>
    </div>
  );
}
