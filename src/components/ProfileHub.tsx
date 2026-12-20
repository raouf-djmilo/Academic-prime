import React, { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Globe, Send, Sparkles } from 'lucide-react';
import { NativeLang, TargetTrack, UserProgressState } from '../types/ielts';
import { haptics, isTelegramServerlessLive } from '../services/tgServerless';
import { TargetFlagIcon } from './TactileIcons';

interface ProfileHubProps {
  user: UserProgressState;
  onUpdateSettings: (patch: Partial<UserProgressState>) => void;
  onRunPlacementBoost: (newBand: number) => void;
}

const PLACEMENT_QUESTIONS = [
  {
    q: 'Choose the most accurate academic sentence:',
    options: [
      'Despite the high initial cost, solar grids lower municipal bills.',
      'Despite it costs much, solar grids lower municipal bills.',
    ],
    answer: 'Despite the high initial cost, solar grids lower municipal bills.',
  },
  {
    q: 'Which collocation fits IELTS Band 7.5+?',
    options: ['alleviate traffic congestion', 'make smaller traffic crowd'],
    answer: 'alleviate traffic congestion',
  },
];

export function ProfileHub({ user, onUpdateSettings, onRunPlacementBoost }: ProfileHubProps) {
  const [placementOpen, setPlacementOpen] = useState(false);
  const [qIdx, setQIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [avatarBroken, setAvatarBroken] = useState(false);

  useEffect(() => {
    setAvatarBroken(false);
  }, [user.photoUrl]);

  const [botInput, setBotInput] = useState('');
  const [botLog, setBotLog] = useState<{ from: 'bot' | 'user'; text: string }[]>([
    {
      from: 'bot',
      text: 'Welcome to BandQuest Bot! Use /drill for a 30-second Band 8.0 micro-drill, /speak for a Cue Card, /stats for your saved progress, or /help anytime.',
    },
  ]);

  const isCloudSynced = user.syncSource === 'tgcloud' || isTelegramServerlessLive();
  const showPhoto = Boolean(user.photoUrl && !avatarBroken);

  const handleBotSend = (commandText?: string) => {
    const cmd = (commandText ?? botInput).trim();
    if (!cmd) return;
    haptics.tap('light');
    let reply =
      'Try /drill, /speak, /stats, /app, or /help to keep your IELTS streak alive.';
    if (cmd.toLowerCase().startsWith('/drill') || cmd.toLowerCase().startsWith('/daily')) {
      reply =
        'Daily Micro-Drill: Replace "very big problem" with a Band 8 collocation -> "severe infrastructure bottleneck". Streak synced!';
    } else if (cmd.toLowerCase().startsWith('/speak')) {
      reply =
        'Part 2 Cue Card: Describe a reliable public transport journey. Record a voice note right here or open Speak Club for WPM & Pause analysis!';
    } else if (cmd.toLowerCase().startsWith('/vocab')) {
      reply =
        'AWL Review: "Mitigate" /ˈmɪt.ɪ.ɡeɪt/ — to make something severe less intense. Example: "Tree canopies mitigate urban heat."';
    }
    setBotLog((prev) => [...prev, { from: 'user', text: cmd }, { from: 'bot', text: reply }]);
    if (!commandText) setBotInput('');
  };

  const handlePlacementPick = (opt: string) => {
    const correct = opt === PLACEMENT_QUESTIONS[qIdx].answer;
    const nextScore = score + (correct ? 1 : 0);
    if (correct) haptics.success();
    else haptics.error();

    if (qIdx + 1 < PLACEMENT_QUESTIONS.length) {
      setScore(nextScore);
      setQIdx((i) => i + 1);
    } else {
      const calibrated = nextScore === 2 ? 6.5 : nextScore === 1 ? 6.0 : 5.5;
      onRunPlacementBoost(calibrated);
      setPlacementOpen(false);
      setQIdx(0);
      setScore(0);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-4 pb-nav-safe space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-14 h-14 rounded-full bg-[#DDF4FF] border-2 border-[#84D8FF] flex items-center justify-center text-2xl overflow-hidden shrink-0">
            {showPhoto ? (
              <img
                src={user.photoUrl}
                alt={user.displayName}
                className="w-full h-full object-cover"
                onError={() => setAvatarBroken(true)}
              />
            ) : (
              <span className="text-base font-black text-[#1899D6]">
                {(user.displayName || 'L').slice(0, 1).toUpperCase()}
              </span>
            )}
          </div>
          <div className="min-w-0">
            <p className="eyebrow-track text-[#1899D6]">IELTS LEARNER PROFILE</p>
            <h1 className="text-xl sm:text-2xl font-black text-[#3C3C3C] truncate">
              {user.displayName}
            </h1>
            <div className="flex items-center gap-2 flex-wrap mt-0.5">
              {user.username && (
                <span className="text-xs font-extrabold text-[#1899D6]">@{user.username}</span>
              )}
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-black border ${
                  isCloudSynced
                    ? 'bg-[#E6FBE0] border-[#58CC02] text-[#46A302]'
                    : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#777777]'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                {isCloudSynced ? 'Synced to Cloud' : 'Local Preview'}
              </span>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left: Placement, Target Band & Multi-Language Schema */}
        <div className="lg:col-span-6 space-y-4">
          <div className="card-3d rounded-[22px] bg-white p-5 space-y-4" style={{ ['--lip-color' as string]: '#D4D4D4' }}>
            <div className="flex items-center justify-between">
              <div>
                <p className="eyebrow-track text-[#777777]">GOAL CALIBRATION</p>
                <h2 className="text-lg font-black text-[#3C3C3C]">Target IELTS Band</h2>
              </div>
              <span className="text-2xl font-black text-[#1899D6] num-tabular">
                {user.targetBand.toFixed(1)}
              </span>
            </div>

            <div className="grid grid-cols-6 gap-2">
              {[6.0, 6.5, 7.0, 7.5, 8.0, 8.5].map((b) => {
                const active = user.targetBand === b;
                return (
                  <button
                    key={b}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      onUpdateSettings({ targetBand: b });
                    }}
                    className={`btn-3d py-2 rounded-xl text-xs font-black num-tabular ${
                      active
                        ? 'bg-[#1CB0F6] text-white'
                        : 'bg-[#F7F7F7] text-[#3C3C3C] border-2 border-[#E5E5E5]'
                    }`}
                    style={{
                      ['--lip-color' as string]: active ? '#1899D6' : '#D4D4D4',
                      ['--lip-height' as string]: '3px',
                    }}
                  >
                    {b.toFixed(1)}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                haptics.tap('medium');
                setPlacementOpen((p) => !p);
              }}
              className="btn-3d w-full py-3 rounded-2xl bg-[#FFC800] text-[#3C3C3C] text-sm font-black flex items-center justify-center gap-2"
              style={{ ['--lip-color' as string]: '#E5A400' }}
            >
              <Sparkles className="w-4 h-4" />
              <span>Run 60-Second Level Placement Check</span>
            </button>

            {placementOpen && (
              <div className="spring-pop rounded-2xl bg-[#FFF9DB] border-2 border-[#FFC800] p-4 space-y-3">
                <p className="eyebrow-track text-[#B97800]">
                  PLACEMENT CHECK ({qIdx + 1}/{PLACEMENT_QUESTIONS.length})
                </p>
                <p className="text-sm font-black text-[#3C3C3C]">{PLACEMENT_QUESTIONS[qIdx].q}</p>
                <div className="space-y-2">
                  {PLACEMENT_QUESTIONS[qIdx].options.map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => handlePlacementPick(opt)}
                      className="w-full p-3 rounded-xl bg-white border-2 border-[#E5E5E5] hover:border-[#1CB0F6] text-left text-xs font-extrabold text-[#3C3C3C]"
                    >
                      {opt}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>

          {/* Multi-Language Architecture Selector */}
          <div className="card-3d rounded-[22px] bg-white p-5 space-y-3" style={{ ['--lip-color' as string]: '#D4D4D4' }}>
            <div className="flex items-center gap-2 text-[#1899D6]">
              <Globe className="w-4 h-4" />
              <p className="eyebrow-track">MULTI-LANGUAGE TRACKS</p>
            </div>

            <div className="grid grid-cols-3 gap-2">
              {(
                [
                  { id: 'en-ielts', label: 'IELTS EN', ready: true },
                  { id: 'fr-tcf', label: 'TCF FR', ready: false },
                  { id: 'es-dele', label: 'DELE ES', ready: false },
                ] as { id: TargetTrack; label: string; ready: boolean }[]
              ).map((tr) => {
                const active = tr.ready && user.targetTrack === tr.id;
                return (
                  <button
                    key={tr.id}
                    type="button"
                    disabled={!tr.ready}
                    onClick={() => {
                      if (!tr.ready) return;
                      haptics.select();
                      onUpdateSettings({ targetTrack: tr.id });
                    }}
                    className={`p-2.5 rounded-xl border-2 flex flex-col items-center justify-center gap-1 text-xs font-black ${
                      active
                        ? 'bg-[#DDF4FF] border-[#1CB0F6] text-[#1899D6]'
                        : 'bg-[#F7F7F7] border-[#E5E5E5] text-[#94A3B8] opacity-70 cursor-not-allowed'
                    }`}
                  >
                    <span className="flex items-center gap-1.5">
                      <TargetFlagIcon track={tr.id} className="w-5 h-3.5 rounded-sm" />
                      <span>{tr.label}</span>
                    </span>
                    {!tr.ready && (
                      <span className="text-[9.5px] font-extrabold uppercase tracking-wider text-slate-500 leading-none">
                        Soon
                      </span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center justify-between pt-1">
              <span className="text-xs font-extrabold text-[#777777]">Explanation Language:</span>
              <div className="flex gap-1.5">
                {(['ar', 'en', 'fr'] as NativeLang[]).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => {
                      haptics.select();
                      onUpdateSettings({ nativeLang: lang });
                    }}
                    className={`px-3 py-1 rounded-lg text-xs font-black uppercase ${
                      user.nativeLang === lang
                        ? 'bg-[#3C3C3C] text-white'
                        : 'bg-[#F7F7F7] text-[#777777]'
                    }`}
                  >
                    {lang}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Right: Telegram Bot Chat Drill & Serverless Sync Card */}
        <div className="lg:col-span-6 space-y-4">
          <div className="card-3d rounded-[22px] bg-white p-5 space-y-3" style={{ ['--lip-color' as string]: '#D4D4D4' }}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2 text-[#1899D6]">
                <Bot className="w-5 h-5" />
                <div>
                  <p className="eyebrow-track">CHAT PRACTICE COMPANION</p>
                  <h2 className="text-base font-black text-[#3C3C3C]">Chat & Mini App Sync</h2>
                </div>
              </div>
              <span className="text-[11px] font-black text-[#46A302] flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {isCloudSynced ? 'Synced to Cloud' : 'Local Sync'}
              </span>
            </div>

            <div className="rounded-2xl bg-[#F7F7F7] border-2 border-[#E5E5E5] p-3 h-52 overflow-y-auto space-y-2">
              {botLog.map((msg, i) => (
                <div
                  key={i}
                  className={`max-w-[88%] rounded-2xl px-3.5 py-2 text-xs font-bold leading-relaxed ${
                    msg.from === 'user'
                      ? 'ml-auto bg-[#1CB0F6] text-white'
                      : 'bg-white border-2 border-[#E5E5E5] text-[#3C3C3C]'
                  }`}
                >
                  {msg.text}
                </div>
              ))}
            </div>

            <div className="flex flex-wrap gap-1.5">
              {['/daily', '/speak', '/vocab'].map((cmd) => (
                <button
                  key={cmd}
                  type="button"
                  onClick={() => handleBotSend(cmd)}
                  className="px-3 py-1 rounded-xl bg-[#DDF4FF] text-[#1899D6] text-xs font-black"
                >
                  {cmd}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleBotSend();
              }}
              className="flex gap-2"
            >
              <input
                type="text"
                value={botInput}
                onChange={(e) => setBotInput(e.target.value)}
                placeholder="Test a bot command..."
                className="flex-1 rounded-xl border-2 border-[#E5E5E5] px-3 py-2 text-xs font-bold text-[#3C3C3C]"
              />
              <button
                type="submit"
                className="btn-3d px-4 py-2 rounded-xl bg-[#1CB0F6] text-white flex items-center justify-center"
                style={{ ['--lip-color' as string]: '#1899D6', ['--lip-height' as string]: '3px' }}
                aria-label="Send bot command"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  );
}
