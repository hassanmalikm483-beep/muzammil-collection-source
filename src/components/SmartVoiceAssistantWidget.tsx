import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Mic,
  MicOff,
  Send,
  Settings2,
  ShieldCheck,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { User } from '../types';
import {
  detectVoiceCapabilities,
  getAvailableVoices,
  interpretVoiceCommand,
  loadVoicePreferences,
  saveVoicePreferences,
  setVoiceEnabled,
  speakBilingualGuidance,
  speakGuidance,
  startLiveSpeechRecognition,
  stopAllVoiceActivity,
  subscribeVoicePreferences,
  testMicrophoneAccess,
  testSpeakerOutput,
  type AssistantUserRole,
  type VoiceCommandInterpretation,
  type VoiceGuidancePreferences,
  type VoiceLangMode,
} from '../lib/voiceAssistant';

export function useVoicePreferences(): VoiceGuidancePreferences {
  const [prefs, setPrefs] = useState<VoiceGuidancePreferences>(() => loadVoicePreferences());
  useEffect(() => subscribeVoicePreferences(setPrefs), []);
  return prefs;
}

/**
 * Unmistakable VOICE ON 🔊 / VOICE OFF 🔇 toggle button for header, login screen, and assistant panel.
 * Turning OFF immediately stops all active speech synthesis and microphone listening.
 */
export const VoiceToggleButton: React.FC<{
  compact?: boolean;
  darkSurface?: boolean;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}> = ({ compact = false, darkSurface = false, onNotify }) => {
  const prefs = useVoicePreferences();
  const isOn = prefs.enabled && !prefs.textGuidanceOnly;

  const handleToggle = () => {
    const next = setVoiceEnabled(!isOn);
    if (!next.enabled) {
      stopAllVoiceActivity();
      onNotify?.('VOICE OFF — Speech stopped immediately. Written guidance stays active.');
    } else {
      onNotify?.('VOICE ON — Spoken guidance enabled.');
      speakBilingualGuidance('app_open', { bypassAutoGuide: true, cooldownMs: 0, prefs: next });
    }
  };

  return (
    <button
      type="button"
      onClick={handleToggle}
      aria-pressed={isOn}
      aria-label={isOn ? 'Turn Voice Off' : 'Turn Voice On'}
      title={
        isOn
          ? 'VOICE ON — Click to stop all speech immediately'
          : 'VOICE OFF — Click to enable spoken guidance'
      }
      className={`inline-flex items-center justify-center gap-1.5 rounded-lg border font-bold transition-colors cursor-pointer shrink-0 ${
        compact ? 'h-8 px-2 text-[10px]' : 'h-9 px-3 text-xs'
      } ${
        isOn
          ? darkSurface
            ? 'bg-[#D6AF37] border-[#D6AF37] text-[#080A0F] hover:brightness-105'
            : 'bg-[#10182D] border-[#D6AF37] text-[#F6E27A] hover:bg-[#192440]'
          : darkSurface
            ? 'bg-white/5 border-white/20 text-slate-300 hover:bg-white/10'
            : 'bg-slate-100 border-slate-300 text-slate-600 hover:bg-slate-200'
      }`}
    >
      {isOn ? <Volume2 className="w-3.5 h-3.5 shrink-0" /> : <VolumeX className="w-3.5 h-3.5 shrink-0" />}
      <span className={compact ? 'hidden sm:inline' : ''}>
        {isOn ? 'VOICE ON' : 'VOICE OFF'}
      </span>
    </button>
  );
};

interface MessageEntry {
  id: string;
  sender: 'user' | 'assistant';
  en: string;
  ur?: string;
  isError?: boolean;
  pendingCommand?: VoiceCommandInterpretation;
}

function mapUserRole(user?: User | null): AssistantUserRole {
  if (!user) return 'guest';
  if (user.role === 'super_admin') return 'super_admin';
  if (user.role === 'owner') return 'owner';
  if (user.role === 'employee') return 'employee';
  if (user.role === 'customer') return 'customer';
  return 'guest';
}

export const SmartVoiceAssistantPanel: React.FC<{
  user?: User | null;
  onNavigate?: (page: string) => void;
  onNotify?: (msg: string, type?: 'success' | 'error') => void;
}> = ({ user, onNavigate, onNotify }) => {
  const prefs = useVoicePreferences();
  const role = mapUserRole(user);
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'assistant' | 'settings'>('assistant');
  const [listening, setListening] = useState(false);
  const [transcript, setTranscript] = useState('');
  const [inputText, setInputText] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>([]);
  const [speakerTestResult, setSpeakerTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [micTestResult, setMicTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [testingSpeaker, setTestingSpeaker] = useState(false);
  const [testingMic, setTestingMic] = useState(false);
  const stopListenRef = useRef<(() => void) | null>(null);

  const [messages, setMessages] = useState<MessageEntry[]>(() => [
    {
      id: 'welcome',
      sender: 'assistant',
      ur: 'السلام علیکم! اردو ڈیفالٹ وائس اسسٹنٹ تیار ہے۔ اردو یا انگلش میں بولیں یا لکھیں۔',
      en: 'Hello! Urdu is the default voice assistant language. You can switch to English anytime in Settings.',
    },
  ]);

  useEffect(() => {
    const refreshVoices = () => setVoices(getAvailableVoices());
    refreshVoices();
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.addEventListener?.('voiceschanged', refreshVoices);
      return () => {
        window.speechSynthesis.removeEventListener?.('voiceschanged', refreshVoices);
      };
    }
    return undefined;
  }, []);

  // Stop listening immediately whenever voice is turned off
  useEffect(() => {
    if (!prefs.enabled && listening) {
      stopListenRef.current?.();
      stopListenRef.current = null;
      setListening(false);
    }
  }, [prefs.enabled, listening]);

  useEffect(() => {
    return () => {
      stopListenRef.current?.();
    };
  }, []);

  const caps = useMemo(() => detectVoiceCapabilities(), [voices.length]);

  const quickPrompts = useMemo(() => {
    if (role === 'customer') {
      return [
        { label: 'My Orders', cmd: 'Show my orders' },
        { label: 'میرا اسٹاک / Browse', cmd: 'Show stock' },
        { label: 'Complaints', cmd: 'Open complaints' },
        { label: 'QR Code Help', cmd: 'QR code help' },
      ];
    }
    if (role === 'employee') {
      return [
        { label: 'میرا بل بنا دیں', cmd: 'میرا بل بنا دیں' },
        { label: 'میرا اسٹاک دکھائیں', cmd: 'میرا اسٹاک دکھائیں' },
        { label: 'میرا پرنٹر کنیکٹ کریں', cmd: 'میرا پرنٹر کنیکٹ کریں' },
        { label: 'QR Code Help', cmd: 'QR code help' },
      ];
    }
    if (role === 'super_admin') {
      return [
        { label: 'Super Admin', cmd: 'Open super admin' },
        { label: 'Storage Panel', cmd: 'Open storage' },
        { label: 'Sales Report', cmd: 'Show my sales report' },
        { label: 'QR Code Help', cmd: 'QR code help' },
      ];
    }
    return [
      { label: 'میرا بل بنا دیں', cmd: 'میرا بل بنا دیں' },
      { label: 'آج میری کتنی سیل ہوئی ہے؟', cmd: 'آج میری کتنی سیل ہوئی ہے؟' },
      { label: 'میرا پرنٹر کنیکٹ کریں', cmd: 'میرا پرنٹر کنیکٹ کریں' },
      { label: 'میرا اسٹاک دکھائیں', cmd: 'میرا اسٹاک دکھائیں' },
    ];
  }, [role]);

  const executeInterpretation = (cmd: VoiceCommandInterpretation) => {
    if (cmd.intent === 'stop_voice') {
      setVoiceEnabled(false);
      stopAllVoiceActivity();
      onNotify?.('VOICE OFF — Speech stopped immediately.');
      return;
    }
    if (!cmd.authorized) return;
    if (cmd.targetPage && onNavigate) {
      onNavigate(cmd.targetPage);
    }
  };

  const handleProcessCommand = (textToProcess: string) => {
    const clean = String(textToProcess || '').trim();
    if (!clean) return;
    setErrorMsg('');

    const interpreted = interpretVoiceCommand(clean, role);
    const userMsg: MessageEntry = {
      id: `u_${Date.now()}`,
      sender: 'user',
      en: clean,
    };
    const botMsg: MessageEntry = {
      id: `a_${Date.now() + 1}`,
      sender: 'assistant',
      en: interpreted.responseEn,
      ur: interpreted.responseUr,
      isError: !interpreted.authorized,
      pendingCommand: interpreted.requiresConfirmation ? interpreted : undefined,
    };
    setMessages((prev) => [...prev.slice(-14), userMsg, botMsg]);

    if (interpreted.intent === 'stop_voice') {
      executeInterpretation(interpreted);
      return;
    }

    if (prefs.enabled && !prefs.textGuidanceOnly) {
      speakBilingualGuidance(
        {
          en: interpreted.responseEn,
          ur: interpreted.responseUr,
          hi: interpreted.responseHi,
        },
        { bypassAutoGuide: true, cooldownMs: 0, prefs }
      );
    }

    if (interpreted.authorized && !interpreted.requiresConfirmation && interpreted.targetPage) {
      executeInterpretation(interpreted);
    }
  };

  const handleToggleMic = () => {
    if (listening) {
      stopListenRef.current?.();
      stopListenRef.current = null;
      setListening(false);
      return;
    }
    if (!caps.sttSupported) {
      setErrorMsg(
        'Live voice recognition is not supported on this browser. Please use Chrome/Edge on desktop or Android, or type your command below.'
      );
      return;
    }
    setErrorMsg('');
    setTranscript('');
    // Cancel TTS before opening mic so assistant does not listen to itself
    stopAllVoiceActivity();
    setListening(true);

    let lastTranscript = '';
    stopListenRef.current = startLiveSpeechRecognition({
      language: prefs.language,
      onResult: (text, isFinal) => {
        lastTranscript = text;
        setTranscript(text);
        if (isFinal && text.trim()) {
          stopListenRef.current = null;
          setListening(false);
          setTranscript('');
          handleProcessCommand(text);
        }
      },
      onError: (msg) => {
        setErrorMsg(msg);
        setListening(false);
      },
      onEnd: () => {
        setListening(false);
        stopListenRef.current = null;
        if (lastTranscript.trim()) {
          setTranscript('');
        }
      },
    });
  };

  const handleConfirmSensitive = (msgId: string, cmd: VoiceCommandInterpretation) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, pendingCommand: undefined } : m))
    );
    executeInterpretation(cmd);
    speakGuidance(cmd.responseEn, prefs, { forceLang: 'en' });
  };

  const handleCancelSensitive = (msgId: string) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === msgId
          ? {
              ...m,
              pendingCommand: undefined,
              en: 'Action cancelled safely. Nothing was changed.',
              ur: 'کارروائی محفوظ طریقے سے منسوخ کر دی گئی۔ کوئی تبدیلی نہیں کی گئی۔',
            }
          : m
      )
    );
  };

  const handleTestSpeaker = async () => {
    setTestingSpeaker(true);
    setSpeakerTestResult(null);
    const res = await testSpeakerOutput(prefs);
    setSpeakerTestResult(res);
    setTestingSpeaker(false);
  };

  const handleTestMic = async () => {
    setTestingMic(true);
    setMicTestResult(null);
    const res = await testMicrophoneAccess();
    setMicTestResult(res);
    setTestingMic(false);
  };

  const updatePref = (patch: Partial<VoiceGuidancePreferences>) => {
    saveVoicePreferences({ ...prefs, ...patch });
  };

  return (
    <>
      {/* Floating Assistant Launcher */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label="Open Smart AI Voice Assistant"
        className={`no-print fixed bottom-20 lg:bottom-6 start-4 z-40 h-12 px-3.5 rounded-full shadow-xl border flex items-center gap-2 text-xs font-bold transition-transform cursor-pointer ${
          listening
            ? 'bg-rose-600 border-rose-300 text-white animate-pulse'
            : 'bg-[#10182D] border-[#D6AF37] text-[#F6E27A] hover:scale-105'
        }`}
      >
        {listening ? <Mic className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
        <span className="hidden sm:inline">{listening ? 'Listening…' : 'AI Voice'}</span>
      </button>

      {/* Expandable Assistant Drawer */}
      {open && (
        <div className="no-print fixed bottom-36 lg:bottom-20 start-4 z-50 w-[calc(100vw-2rem)] max-w-sm bg-white border border-slate-200 rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[76vh]">
          {/* Header */}
          <div className="bg-[#080A0F] text-white px-4 py-3 flex items-center justify-between gap-2 border-b border-[#D6AF37]/30">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 font-bold text-sm text-[#D6AF37]">
                <Sparkles className="w-4 h-4 shrink-0" />
                <span className="truncate">Smart AI Voice Assistant</span>
              </div>
              <div className="text-[10px] text-slate-300">
                Role: {role.replace('_', ' ').toUpperCase()} · Urdu / English / Hindi
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <VoiceToggleButton compact darkSurface onNotify={onNotify} />
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close voice assistant"
                className="w-7 h-7 rounded-lg bg-white/10 hover:bg-white/20 flex items-center justify-center text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Sub-tabs */}
          <div className="flex border-b border-slate-200 bg-slate-50 text-xs font-semibold">
            <button
              type="button"
              onClick={() => setTab('assistant')}
              className={`flex-1 py-2 flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'assistant'
                  ? 'bg-white text-[#10182D] border-b-2 border-[#D6AF37]'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Mic className="w-3.5 h-3.5" />
              <span>Voice Chat</span>
            </button>
            <button
              type="button"
              onClick={() => setTab('settings')}
              className={`flex-1 py-2 flex items-center justify-center gap-1.5 cursor-pointer ${
                tab === 'settings'
                  ? 'bg-white text-[#10182D] border-b-2 border-[#D6AF37]'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Settings2 className="w-3.5 h-3.5" />
              <span>Settings & Test</span>
            </button>
          </div>

          {tab === 'assistant' ? (
            <div className="flex flex-col flex-1 min-h-0">
              {/* Conversation Messages */}
              <div className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-slate-50/70 max-h-60">
                {messages.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl px-3 py-2 text-xs space-y-1 ${
                      m.sender === 'user'
                        ? 'bg-[#10182D] text-white ms-8'
                        : m.isError
                          ? 'bg-rose-50 border border-rose-200 text-rose-900 me-4'
                          : 'bg-white border border-slate-200 text-slate-800 me-4'
                    }`}
                  >
                    <div dir="ltr" className="leading-snug font-medium">
                      {m.en}
                    </div>
                    {m.ur && (
                      <div dir="rtl" className="text-[11px] opacity-90 leading-snug">
                        {m.ur}
                      </div>
                    )}
                    {m.pendingCommand && (
                      <div className="pt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleConfirmSensitive(m.id, m.pendingCommand!)}
                          className="px-2.5 py-1 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white text-[10px] font-bold cursor-pointer"
                        >
                          Confirm & Proceed
                        </button>
                        <button
                          type="button"
                          onClick={() => handleCancelSensitive(m.id)}
                          className="px-2.5 py-1 rounded-md bg-slate-200 hover:bg-slate-300 text-slate-800 text-[10px] font-bold cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Quick Chips */}
              <div className="px-3 py-2 border-t border-slate-200 bg-white flex flex-wrap gap-1.5">
                {quickPrompts.map((q) => (
                  <button
                    key={q.label}
                    type="button"
                    onClick={() => handleProcessCommand(q.cmd)}
                    className="px-2 py-1 rounded-full bg-slate-100 hover:bg-[#D6AF37]/20 text-[10px] font-semibold text-slate-700 border border-slate-200 cursor-pointer"
                  >
                    {q.label}
                  </button>
                ))}
              </div>

              {/* Honest Error Banner */}
              {errorMsg && (
                <div className="mx-3 mb-2 px-2.5 py-1.5 rounded-lg bg-amber-50 border border-amber-300 text-[10.5px] text-amber-900 flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              {/* Live Transcript Preview */}
              {listening && (
                <div className="mx-3 mb-2 px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] text-rose-800 font-medium">
                  Listening… {transcript || 'Speak now in Urdu, English, or Hindi'}
                </div>
              )}

              {/* Mic + Text Input */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = inputText;
                  setInputText('');
                  handleProcessCommand(v);
                }}
                className="p-3 border-t border-slate-200 bg-white flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={handleToggleMic}
                  aria-label={listening ? 'Stop Listening' : 'Start Microphone'}
                  className={`h-10 w-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer border transition-colors ${
                    listening
                      ? 'bg-rose-600 border-rose-600 text-white'
                      : caps.sttSupported
                        ? 'bg-[#D6AF37] border-[#D6AF37] text-[#080A0F] hover:brightness-105'
                        : 'bg-slate-200 border-slate-300 text-slate-500'
                  }`}
                  title={
                    caps.sttSupported
                      ? listening
                        ? 'Stop listening'
                        : 'Speak command (Urdu / English / Hindi)'
                      : 'Speech recognition unavailable in this browser'
                  }
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </button>
                <input
                  type="text"
                  value={inputText}
                  onChange={(e) => setInputText(e.target.value)}
                  placeholder="Ask in Urdu, English, or Hindi…"
                  className="flex-1 h-10 px-3 rounded-lg border border-slate-300 text-xs focus:outline-none focus:ring-2 focus:ring-[#D6AF37]"
                />
                <button
                  type="submit"
                  aria-label="Send command"
                  className="h-10 w-10 rounded-lg bg-[#10182D] text-[#D6AF37] flex items-center justify-center shrink-0 cursor-pointer hover:bg-[#192440]"
                >
                  <Send className="w-4 h-4" />
                </button>
              </form>
            </div>
          ) : (
            <div className="overflow-y-auto p-3.5 space-y-3 text-xs bg-white">
              {/* Language Mode */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Voice Language / آواز کی زبان (Default: اردو)
                </label>
                <div className="grid grid-cols-4 gap-1.5">
                  {(
                    [
                      { id: 'ur', label: 'اردو (Default)' },
                      { id: 'en', label: 'English' },
                      { id: 'hi', label: 'हिन्दी' },
                      { id: 'auto', label: 'Auto' },
                    ] as Array<{ id: VoiceLangMode; label: string }>
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => updatePref({ language: opt.id })}
                      className={`py-1.5 px-1 rounded-lg border text-[10px] font-bold cursor-pointer ${
                        prefs.language === opt.id
                          ? 'bg-[#10182D] border-[#D6AF37] text-[#F6E27A]'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[10px] text-slate-500">
                  Urdu stays selected by default for new users unless you manually switch to English or another supported language.
                </p>
              </div>

              {/* Device Voice Selector */}
              <div>
                <label className="block font-bold text-slate-800 mb-1">
                  Device Voice ({voices.length} detected)
                </label>
                <select
                  value={prefs.voiceURI}
                  onChange={(e) => updatePref({ voiceURI: e.target.value })}
                  className="w-full h-9 px-2.5 rounded-lg border border-slate-300 bg-white text-[11px]"
                >
                  <option value="">Automatic best voice for selected language</option>
                  {voices.map((v) => (
                    <option key={v.voiceURI} value={v.voiceURI}>
                      {v.name} ({v.lang})
                    </option>
                  ))}
                </select>
                {!caps.hasUrduVoice && (
                  <p className="mt-1 text-[10px] text-amber-800 bg-amber-50 border border-amber-200 rounded-md px-2 py-1">
                    اس ڈیوائس پر الگ اردو آواز (TTS) موجود نہیں۔ بہتر اردو آواز کے لیے اپنے فون کی سیٹنگز میں Urdu voice ڈاؤن لوڈ کریں۔ تحریری اردو رہنمائی ہمیشہ دستیاب ہے (Urdu TTS unavailable on this device; text guidance remains active).
                  </p>
                )}
              </div>

              {/* Speed & Volume */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Speed: {prefs.speed.toFixed(1)}×
                  </label>
                  <input
                    type="range"
                    min={0.7}
                    max={1.5}
                    step={0.1}
                    value={prefs.speed}
                    onChange={(e) => updatePref({ speed: Number(e.target.value) })}
                    className="w-full accent-[#D6AF37]"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Volume: {Math.round(prefs.volume * 100)}%
                  </label>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={prefs.volume}
                    onChange={(e) => updatePref({ volume: Number(e.target.value) })}
                    className="w-full accent-[#D6AF37]"
                  />
                </div>
              </div>

              {/* Checkboxes */}
              <div className="space-y-1.5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.autoGuide}
                    onChange={(e) => updatePref({ autoGuide: e.target.checked })}
                    className="accent-[#10182D]"
                  />
                  <span>Automatic step-by-step spoken guidance</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={prefs.readNotifications}
                    onChange={(e) => updatePref({ readNotifications: e.target.checked })}
                    className="accent-[#10182D]"
                  />
                  <span>Read important notifications aloud</span>
                </label>
              </div>

              {/* Real Capability Diagnostics */}
              <div className="grid grid-cols-2 gap-2 pt-1">
                <button
                  type="button"
                  disabled={testingSpeaker}
                  onClick={() => void handleTestSpeaker()}
                  className="h-9 px-2.5 rounded-lg bg-[#10182D] text-[#F6E27A] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{testingSpeaker ? 'Testing…' : 'Test Speaker'}</span>
                </button>
                <button
                  type="button"
                  disabled={testingMic}
                  onClick={() => void handleTestMic()}
                  className="h-9 px-2.5 rounded-lg bg-[#D6AF37] text-[#080A0F] text-[11px] font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-3.5 h-3.5" />
                  <span>{testingMic ? 'Testing…' : 'Test Microphone'}</span>
                </button>
              </div>

              {speakerTestResult && (
                <div
                  className={`p-2 rounded-lg border text-[10.5px] flex items-start gap-1.5 ${
                    speakerTestResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {speakerTestResult.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{speakerTestResult.message}</span>
                </div>
              )}

              {micTestResult && (
                <div
                  className={`p-2 rounded-lg border text-[10.5px] flex items-start gap-1.5 ${
                    micTestResult.ok
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {micTestResult.ok ? (
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  )}
                  <span>{micTestResult.message}</span>
                </div>
              )}

              {/* Honest Device Status Summary */}
              <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[10.5px] text-slate-600 space-y-1">
                <div>
                  <strong>Speaker TTS:</strong> {caps.ttsSupported ? 'Supported by browser' : 'Unavailable'}
                </div>
                <div>
                  <strong>Speech Recognition:</strong>{' '}
                  {caps.sttSupported ? 'Supported (click Mic to use)' : 'Not supported in this browser'}
                </div>
                <div className="flex items-start gap-1 text-emerald-800 pt-1">
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>
                    Passwords, PINs, OTP codes, and secret tokens are never spoken, read, or recorded. Free browser speech is used — no paid AI APIs required.
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </>
  );
};
