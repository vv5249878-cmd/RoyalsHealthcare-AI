import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { Languages, Loader2, Mic, MicOff, Send, Volume2, VolumeX } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useVoiceAssistant, type AssistantLanguage } from '../lib/useVoiceAssistant';

const LANGUAGES: Array<{
  code: AssistantLanguage;
  locale: string;
  label: string;
  placeholder: string;
  welcomeAdmin: string;
  welcomePatient: string;
}> = [
  {
    code: 'en',
    locale: 'en-IN',
    label: 'English',
    placeholder: 'Speak or ask about appointments, doctors, rooms, or billing…',
    welcomeAdmin: 'Ask or speak to check today’s appointments, pending requests, available doctors, room availability, pending bills, or confirm an appointment by ID.',
    welcomePatient: 'Speak or type to book an appointment with a doctor, check available doctors, pending bills, or room status.',
  },
  {
    code: 'te',
    locale: 'te-IN',
    label: 'తెలుగు (Telugu)',
    placeholder: 'డాక్టర్లు, అపాయింట్‌మెంట్లు, గదులు లేదా బిల్లుల గురించి మాట్లాడండి…',
    welcomeAdmin: 'ఈరోజు అపాయింట్‌మెంట్లు, పెండింగ్ అభ్యర్థనలు, డాక్టర్లు, ఖాళీ గదులు మరియు బిల్లుల గురించి తెలుగులో అడగండి.',
    welcomePatient: 'అందుబాటులో ఉన్న డాక్టర్లు, అపాయింట్‌మెంట్ బుకింగ్, గది స్థితి మరియు బిల్లుల గురించి తెలుగులో మాట్లాడండి లేదా టైప్ చేయండి.',
  },
  {
    code: 'hi',
    locale: 'hi-IN',
    label: 'हिन्दी (Hindi)',
    placeholder: 'डॉक्टर, अपॉइंटमेंट, कमरे या बिल के बारे में बोलें या लिखें…',
    welcomeAdmin: 'आज के अपॉइंटमेंट, लंबित अनुरोध, उपलब्ध डॉक्टर, कमरे और बिल के बारे में हिन्दी में पूछें।',
    welcomePatient: 'डॉक्टर अपॉइंटमेंट बुक करने, कमरे की स्थिति और बिल जानने के लिए हिन्दी में बोलें या लिखें।',
  },
  {
    code: 'ta',
    locale: 'ta-IN',
    label: 'தமிழ் (Tamil)',
    placeholder: 'மருத்துவர்கள், சந்திப்புகள், அறைகள் அல்லது பில் பற்றி பேசுங்கள்…',
    welcomeAdmin: 'இன்றைய சந்திப்புகள், நிலுவை கோரிக்கைகள், மருத்துவர்கள் மற்றும் அறைகள் பற்றி தமிழில் கேளுங்கள்.',
    welcomePatient: 'மருத்துவர்கள், சந்திப்பு பதிவு மற்றும் பில்கள் பற்றி தமிழில் பேசுங்கள் அல்லது கேளுங்கள்.',
  },
  {
    code: 'kn',
    locale: 'kn-IN',
    label: 'ಕನ್ನಡ (Kannada)',
    placeholder: 'ವೈದ್ಯರು, ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್, ಕೊಠಡಿ ಅಥವಾ ಬಿಲ್ ಬಗ್ಗೆ ಮಾತನಾಡಿ…',
    welcomeAdmin: 'ಇಂದಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು, ವೈದ್ಯರು, ಖಾಲಿ ಕೊಠಡಿಗಳು ಮತ್ತು ಬಿಲ್‌ಗಳ ಬಗ್ಗೆ ಕನ್ನಡದಲ್ಲಿ ಕೇಳಿ.',
    welcomePatient: 'ವೈದ್ಯರು, ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬುಕಿಂಗ್ ಮತ್ತು ಬಿಲ್‌ಗಳ ಬಗ್ಗೆ ಕನ್ನಡದಲ್ಲಿ ಮಾತನಾಡಿ.',
  },
  {
    code: 'ml',
    locale: 'ml-IN',
    label: 'മലയാളം (Malayalam)',
    placeholder: 'ഡോക്ടർമാർ, അപ്പോയിന്റ്മെന്റ്, മുറികൾ, ബിൽ എന്നിവ ചോദിക്കൂ…',
    welcomeAdmin: 'ഇന്നത്തെ അപ്പോയിന്റ്മെന്റുകൾ, ഡോക്ടർമാർ, ഒഴിവുള്ള മുറികൾ എന്നിവ മലയാളത്തിൽ ചോദിക്കൂ.',
    welcomePatient: 'ഡോക്ടർമാർ, അപ്പോയിന്റ്മെന്റ് ബുക്കിംഗ്, ബില്ലുകൾ എന്നിവ മലയാളത്തിൽ സംസാരിക്കൂ.',
  },
  {
    code: 'mr',
    locale: 'mr-IN',
    label: 'मराठी (Marathi)',
    placeholder: 'डॉक्टर, अपॉइंटमेंट, खोल्या किंवा बिलांबद्दल बोला किंवा लिहा…',
    welcomeAdmin: 'आजच्या अपॉइंटमेंट्स, प्रलंबित विनंत्या, डॉक्टर आणि खोल्यांबद्दल मराठीत विचारा.',
    welcomePatient: 'डॉक्टर, अपॉइंटमेंट बुकिंग आणि बिलांबद्दल मराठीत बोला किंवा विचारा.',
  },
  {
    code: 'bn',
    locale: 'bn-IN',
    label: 'বাংলা (Bengali)',
    placeholder: 'ডাক্তার, অ্যাপয়েন্টমেন্ট, রুম বা বিল সম্পর্কে বলুন বা লিখুন…',
    welcomeAdmin: 'আজকের অ্যাপয়েন্টমেন্ট, ডাক্তার, খালি রুম ও বিল সম্পর্কে বাংলায় জিজ্ঞাসা করুন।',
    welcomePatient: 'ডাক্তার, অ্যাপয়েন্টমেন্ট বুকিং ও বিল সম্পর্কে বাংলায় বলুন বা জিজ্ঞাসা করুন।',
  },
];

const QUICK_PROMPTS: Record<AssistantLanguage, { admin: string[]; patient: string[] }> = {
  en: {
    admin: ["Show today's appointments", 'Show pending requests', 'Show available rooms', 'Find pending bills', 'Find available doctors', 'Show hospital summary'],
    patient: ['Book appointment', 'Show available doctors', "Show today's appointments", 'Show my appointment history', 'Show my pending bills', 'Show my room status'],
  },
  te: {
    admin: ['ఈరోజు అపాయింట్‌మెంట్లు చూపించు', 'పెండింగ్ అభ్యర్థనలు చూపించు', 'ఖాళీ గదులు చూపించు', 'పెండింగ్ బిల్లులు చూపించు', 'డాక్టర్ల వివరాలు చూపించు', 'హాస్పిటల్ సారాంశం'],
    patient: ['అపాయింట్‌మెంట్ బుక్ చేయండి', 'అందుబాటులో ఉన్న డాక్టర్లు', 'ఈరోజు అపాయింట్‌మెంట్లు', 'పెండింగ్ బిల్లులు'],
  },
  hi: {
    admin: ['आज के अपॉइंटमेंट दिखाओ', 'लंबित अनुरोध दिखाओ', 'खाली कमरे दिखाओ', 'लंबित बिल दिखाओ', 'उपलब्ध डॉक्टर दिखाओ', 'अस्पताल सारांश'],
    patient: ['अपॉइंटमेंट बुक करो', 'उपलब्ध डॉक्टर दिखाओ', 'आज के अपॉइंटमेंट दिखाओ', 'लंबित बिल दिखाओ'],
  },
  ta: {
    admin: ['இன்றைய சந்திப்புகள்', 'நிலுவை கோரிக்கைகள்', 'கிடைக்கும் அறைகள்', 'நிலுவை பில்கள்', 'கிடைக்கும் மருத்துவர்கள்'],
    patient: ['அப்பாயிண்ட்மென்ட் புக் செய்', 'கிடைக்கும் மருத்துவர்கள்', 'இன்றைய சந்திப்புகள்', 'நிலுவை பில்கள்'],
  },
  kn: {
    admin: ['ಇಂದಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು', 'ಬಾಕಿ ವಿನಂತಿಗಳು', 'ಲಭ್ಯವಿರುವ ಕೊಠಡಿಗಳು', 'ಬಾಕಿ ಬಿಲ್‌ಗಳು', 'ಲಭ್ಯವಿರುವ ವೈದ್ಯರು'],
    patient: ['ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್ ಬುಕ್ ಮಾಡಿ', 'ಲಭ್ಯವಿರುವ ವೈದ್ಯರು', 'ಇಂದಿನ ಅಪಾಯಿಂಟ್‌ಮೆಂಟ್‌ಗಳು', 'ಬಾಕಿ ಬಿಲ್‌ಗಳು'],
  },
  ml: {
    admin: ['ഇന്നത്തെ അപ്പോയിന്റ്മെന്റുകൾ', 'തീരുമാനമാകാത്ത അഭ്യർത്ഥനകൾ', 'ലഭ്യമായ മുറികൾ', 'ബാക്കി ബില്ലുകൾ', 'ലഭ്യമായ ഡോക്ടർമാർ'],
    patient: ['അപ്പോയിന്റ്മെന്റ് ബുക്ക് ചെയ്യുക', 'ലഭ്യമായ ഡോക്ടർമാർ', 'ഇന്നത്തെ അപ്പോയിന്റ്മെന്റുകൾ', 'ബാക്കി ബില്ലുകൾ'],
  },
  mr: {
    admin: ['आजच्या अपॉइंटमेंट्स', 'प्रलंबित विनंत्या', 'उपलब्ध खोल्या', 'प्रलंबित बिले', 'उपलब्ध डॉक्टर'],
    patient: ['अपॉइंटमेंट बुक करा', 'उपलब्ध डॉक्टर', 'आजच्या अपॉइंटमेंट्स', 'प्रलंबित बिले'],
  },
  bn: {
    admin: ['আজকের অ্যাপয়েন্টমেন্ট', 'পেন্ডিং অনুরোধ', 'খালি রুমসমূহ', 'বকেয়া বিল', 'উপলব্ধ ডাক্তারগণ'],
    patient: ['অ্যাপয়েন্টমেন্ট বুক করুন', 'উপলব্ধ ডাক্তারগণ', 'আজকের অ্যাপয়েন্টমেন্ট', 'বকেয়া বিল'],
  },
};

interface AssistantMessage {
  id: string;
  sender: 'user' | 'assistant';
  text: string;
  engine?: string;
  table?: { columns: string[]; rows: string[][] };
  proposal?: {
    actionType: 'confirm_appointment';
    entityId: number;
    label: string;
    description: string;
  };
  disclaimer?: string;
}

interface AiAssistantPanelProps {
  role: 'admin' | 'patient';
  onActionCompleted?: () => void;
}

export function AiAssistantPanel({ role, onActionCompleted }: AiAssistantPanelProps) {
  const [language, setLanguage] = useState<AssistantLanguage>('en');
  const langMeta = LANGUAGES.find((l) => l.code === language) || LANGUAGES[0];
  const quickPrompts = QUICK_PROMPTS[language][role];

  const [messages, setMessages] = useState<AssistantMessage[]>([
    {
      id: 'welcome',
      sender: 'assistant',
      text: role === 'admin' ? langMeta.welcomeAdmin : langMeta.welcomePatient,
      disclaimer: 'Voice & text supported in English, Telugu, Hindi, Tamil, Kannada, Malayalam, Marathi, and Bengali.',
    },
  ]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [voiceOn, setVoiceOn] = useState(true);
  const sendQueryRef = useRef<(query: string) => Promise<void>>(async () => {});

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
    voiceEnabled: voiceOn,
    onTranscript: (text) => {
      void sendQueryRef.current(text);
    },
    onInterim: (text) => {
      setInput(text);
    },
  });

  const changeLanguage = (nextLang: AssistantLanguage) => {
    setLanguage(nextLang);
    const meta = LANGUAGES.find((l) => l.code === nextLang) || LANGUAGES[0];
    setMessages((prev) => [
      ...prev,
      {
        id: `lang-${Date.now()}`,
        sender: 'assistant',
        text: role === 'admin' ? meta.welcomeAdmin : meta.welcomePatient,
      },
    ]);
  };

  const sendQuery = useCallback(
    async (query: string) => {
      const trimmed = query.trim();
      if (!trimmed || busy) return;

      unlockAudio();
      setVoiceStatus('');
      const userMsg: AssistantMessage = {
        id: `u-${Date.now()}`,
        sender: 'user',
        text: trimmed,
      };
      setMessages((prev) => [...prev, userMsg]);
      setInput('');
      setBusy(true);

      try {
        const res = await apiRequest<{
          reply: string;
          engine: string;
          table?: { columns: string[]; rows: string[][] };
          proposal?: AssistantMessage['proposal'];
          actionPerformed?: boolean;
          disclaimer?: string;
        }>('/api/ai/assistant', {
          method: 'POST',
          body: JSON.stringify({ message: trimmed, language }),
        });

        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            sender: 'assistant',
            text: res.reply,
            engine: res.engine,
            table: res.table,
            proposal: res.proposal,
            disclaimer: res.disclaimer,
          },
        ]);
        if (res.actionPerformed) onActionCompleted?.();
        void speak(res.reply);
      } catch (err) {
        const errText = err instanceof Error ? err.message : 'Unable to process request right now.';
        setMessages((prev) => [
          ...prev,
          {
            id: `e-${Date.now()}`,
            sender: 'assistant',
            text: errText,
          },
        ]);
        void speak(errText);
      } finally {
        setBusy(false);
      }
    },
    [busy, language, onActionCompleted, setVoiceStatus, speak, unlockAudio]
  );

  useEffect(() => {
    sendQueryRef.current = sendQuery;
  }, [sendQuery]);

  const confirmProposal = async (proposal: NonNullable<AssistantMessage['proposal']>) => {
    unlockAudio();
    setBusy(true);
    try {
      const res = await apiRequest<{ message: string }>('/api/ai/confirm', {
        method: 'POST',
        body: JSON.stringify({
          actionType: proposal.actionType,
          entityId: proposal.entityId,
        }),
      });
      setMessages((prev) => [
        ...prev,
        { id: `c-${Date.now()}`, sender: 'assistant', text: res.message },
      ]);
      void speak(res.message);
      onActionCompleted?.();
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `ce-${Date.now()}`,
          sender: 'assistant',
          text: err instanceof Error ? err.message : 'Confirmation failed.',
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void sendQuery(input);
  };

  return (
    <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg flex flex-col h-[600px]">
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Multilingual Voice & Administrative Assistant
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {listening
              ? 'Listening… speak now, then tap Stop'
              : transcribing
                ? 'Transcribing your voice…'
                : speaking
                  ? 'Speaking reply…'
                  : role === 'admin'
                    ? 'Hospital-wide scope · Talk or type in 8 languages'
                    : 'Personal patient scope · Book appointments by voice in 8 languages'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              if (voiceOn) stopSpeaking();
              setVoiceOn((v) => !v);
            }}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-100 cursor-pointer"
          >
            {voiceOn ? <Volume2 className="w-3.5 h-3.5 text-blue-700 dark:text-blue-400" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{voiceOn ? 'Voice On' : 'Voice Off'}</span>
          </button>
          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 shrink-0">
            <Languages className="w-4 h-4 text-blue-700 dark:text-blue-400" aria-hidden="true" />
            <span className="sr-only">Assistant Language</span>
            <select
              aria-label="Assistant language"
              value={language}
              onChange={(e) => changeLanguage(e.target.value as AssistantLanguage)}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 focus:border-blue-600"
            >
              {LANGUAGES.map((l) => (
                <option key={l.code} value={l.code} className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100">
                  {l.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      <div className="px-6 py-3 border-b border-slate-100 dark:border-slate-800 flex flex-wrap gap-2 bg-slate-50/70 dark:bg-slate-950/40">
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            onClick={() => void sendQuery(prompt)}
            className="text-xs px-3 py-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-blue-50 dark:hover:bg-blue-950/60 hover:text-blue-700 dark:hover:text-blue-300 transition-colors whitespace-nowrap cursor-pointer"
          >
            {prompt}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-6 py-4 space-y-4">
        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.sender === 'user' ? 'justify-end' : 'justify-start'}`}
          >
            <div
              className={`max-w-2xl rounded-lg px-4 py-3 text-sm ${
                msg.sender === 'user'
                  ? 'bg-blue-700 text-white'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="leading-relaxed whitespace-pre-wrap flex-1">{msg.text}</p>
                {msg.sender === 'assistant' && (
                  <button
                    type="button"
                    onClick={() => {
                      unlockAudio();
                      void speak(msg.text, true);
                    }}
                    aria-label="Play voice reply"
                    title="Read aloud"
                    className="p-1 text-slate-500 dark:text-slate-400 hover:text-blue-700 dark:hover:text-blue-300 shrink-0 cursor-pointer"
                  >
                    <Volume2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {msg.table && (
                <div className="mt-3 overflow-x-auto border border-slate-200 dark:border-slate-700 rounded-md bg-white dark:bg-slate-900">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-50 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-700">
                      <tr>
                        {msg.table.columns.map((col) => (
                          <th key={col} className="px-3 py-2 font-medium whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {msg.table.rows.map((row, idx) => (
                        <tr key={idx}>
                          {row.map((cell, ci) => (
                            <td key={ci} className="px-3 py-2 text-slate-700 dark:text-slate-200 tabular-nums whitespace-nowrap">
                              {cell}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}

              {msg.proposal && (
                <div className="mt-3 pt-3 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-600 dark:text-slate-300">{msg.proposal.description}</span>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void confirmProposal(msg.proposal!)}
                    className="px-3 py-1.5 text-xs font-medium bg-blue-700 text-white rounded-md hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {msg.proposal.label}
                  </button>
                </div>
              )}

              {msg.disclaimer && (
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{msg.disclaimer}</p>
              )}
            </div>
          </div>
        ))}
        {busy && <p className="text-xs text-slate-500 dark:text-slate-400">Checking records…</p>}
      </div>

      {(voiceStatus || listening || transcribing) && (
        <div className="px-4 py-2 bg-blue-50 dark:bg-blue-950/60 border-t border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-200 space-y-1.5">
          <div className="flex items-center gap-2">
            {transcribing && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span>{voiceStatus || (listening ? 'Listening…' : 'Processing…')}</span>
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

      <form onSubmit={handleSubmit} className="p-4 border-t border-slate-200 dark:border-slate-700 flex gap-2.5 bg-white dark:bg-slate-900">
        <button
          type="button"
          onClick={toggleListening}
          disabled={transcribing}
          aria-label={listening ? 'Stop voice recording' : 'Speak to AI assistant'}
          title={listening ? 'Stop & send voice' : `Tap to speak in ${langMeta.label}`}
          className={`px-3 py-2 rounded-md text-xs font-medium inline-flex items-center gap-1.5 transition-colors shrink-0 cursor-pointer disabled:opacity-60 ${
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
          <span className="hidden sm:inline">{transcribing ? 'Sending' : listening ? 'Stop' : 'Speak'}</span>
        </button>
        <label htmlFor="ai-query-input" className="sr-only">
          Ask administrative assistant
        </label>
        <input
          id="ai-query-input"
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={langMeta.placeholder}
          className="flex-1 min-w-0 px-3 py-2 text-sm border border-slate-300 dark:border-slate-600 rounded-md bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
        />
        <button
          type="submit"
          disabled={busy || !input.trim()}
          className="px-4 py-2 text-sm font-medium text-white bg-blue-700 hover:bg-blue-800 disabled:opacity-50 rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Send className="w-4 h-4" aria-hidden="true" />
          Send
        </button>
      </form>
    </div>
  );
}
