import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DEFAULT_USER_STATE, DEMO_USER_STATE, UNIT_MODULES } from './data/ieltsCurriculum';
import {
  ListeningTrapType,
  ReadingTrapType,
  SkillId,
  SrsCard,
  TabId,
  UnitModule,
  UserProgressState,
} from './types/ielts';
import {
  bootstrapTelegramProfile,
  callServerlessEndpoint,
  cancelPendingProfileSync,
  clearUserStateLocal,
  flushPendingProfileSync,
  isDemoPreviewEnabled,
  loadUserStateLocal,
  resetRemoteProfile,
  roundIeltsBand,
  saveUserStateLocal,
  scheduleDebouncedProfileSync,
  scheduleSrsCard,
  setHapticsEnabled,
  syncProfileNow,
} from './services/tgServerless';
import {
  initTelegramNative,
  installVisibilityFreeze,
  useTelegramBackButton,
} from './lib/telegramNative';
import {
  applyClientStreakXp,
  computeStreakFlameState,
  getBrowserTimeZone,
  isStreakProtectedByFreeze,
} from './lib/streakClient';
import { recordTrapAttemptInMeta } from './lib/trapAnalytics';
import { recordReadingTrapInMeta } from './lib/readingAnalytics';
import { recordWritingTrapInMeta } from './lib/writingGrader';
import { recordSpeakingTrapInMeta } from './lib/speakingAcousticEngine';
import type { WritingTrapType } from './data/writingPacks';
import type { SpeakingTrapType } from './data/speakingPacks';
import {
  ListeningAbilityState,
  getCalibratedListeningBand,
  readListeningAbility,
} from './lib/proceduralListening';
import {
  UserPrefs,
  patchUserPrefsInMeta,
  readUserPrefs,
  setActiveUserPrefs,
} from './lib/userPrefs';
import { TopHud } from './components/TopHud';
import { BottomNav } from './components/BottomNav';
import { LearnHub } from './components/LearnHub';
import type { LessonCompletionResult } from './components/LessonModal';
import { LazyErrorBoundary, LazyLoadingFallback } from './components/LazyErrorBoundary';
import { AppSplash } from './components/AppSplash';
import { SectionOpener } from './components/SectionOpener';
import { ConfettiBurst } from './components/TactileIcons';

import {
  getUserCustomization,
  readGamesHubSwrCache,
  readUserCustomizationCache,
  respondToFriendRequest,
} from './games/core/roomClient';
import {
  resolveEffectiveBundleAssets,
  type UserCustomizationState,
} from './games/core/cardThemes';
import {
  resolveInitialPendingDeepLink,
  type PendingDeepLink,
} from './games/core/deepLinkRouter';
import { startPresenceLoop } from './games/core/presenceEngine';
import {
  ackIncomingInvite,
  pollIncomingNotifications,
  respondToInvite,
} from './games/core/inviteClient';
import type { FriendRequestItem, GameInvite, GameRoomRecord } from './games/core/types';
import { isTelegramServerlessLive } from './services/tgServerless';
const InviteGlassModal = lazy(() =>
  import('./games/ui/InviteGlassModal').then((m) => ({ default: m.InviteGlassModal }))
);
const StreakSheet = lazy(() =>
  import('./components/StreakSheet').then((m) => ({ default: m.StreakSheet }))
);
const EarnTicketsSheet = lazy(() =>
  import('./components/EarnTicketsSheet').then((m) => ({ default: m.EarnTicketsSheet }))
);
const TicketShopSheet = lazy(() =>
  import('./components/TicketShopSheet').then((m) => ({ default: m.TicketShopSheet }))
);
import type { ShopSection } from './components/ShopView';
import {
  fetchTicketWallet,
  readTicketWalletCache,
  type TicketWalletState,
} from './services/ticketClient';
import { prewarmAdNetworks } from './services/adWaterfall';

const LessonModal = lazy(() =>
  import('./components/LessonModal').then((m) => ({ default: m.LessonModal }))
);
const GamesHub = lazy(() =>
  import('./games/ui/GamesHub').then((m) => ({ default: m.GamesHub }))
);
const CoursesHub = lazy(() =>
  import('./components/CoursesHub').then((m) => ({ default: m.CoursesHub }))
);
const ProfileHub = lazy(() =>
  import('./components/ProfileHub').then((m) => ({ default: m.ProfileHub }))
);
const ShopView = lazy(() =>
  import('./components/ShopView').then((m) => ({ default: m.ShopView }))
);
const GlobalMiniPlayer = lazy(() =>
  import('./components/GlobalMiniPlayer').then((m) => ({ default: m.GlobalMiniPlayer }))
);

export default function App() {
  const initialSeed = isDemoPreviewEnabled() ? DEMO_USER_STATE : DEFAULT_USER_STATE;
  const [pendingDeepLink, setPendingDeepLink] = useState<PendingDeepLink | null>(() =>
    resolveInitialPendingDeepLink()
  );
  const [user, setUser] = useState<UserProgressState>(() => loadUserStateLocal(initialSeed));
  const [activeTab, setActiveTab] = useState<TabId>(() =>
    pendingDeepLink ? (pendingDeepLink.kind === 'course' ? 'vocab' : 'games') : 'learn'
  );
  const [selectedUnitId, setSelectedUnitId] = useState<string>(UNIT_MODULES[0].id);
  const [activeLesson, setActiveLesson] = useState<{
    unit: UnitModule;
    mode: SkillId | 'checkpoint';
    initialListeningMode?: 'core' | 'bonus' | 'dictation' | 'infinite';
    initialReadingMode?: 'core' | 'bonus' | 'vocab' | 'passage_review';
    initialPassageLength?: 'short' | 'long';
  } | null>(null);
  const [autoExpandRadar, setAutoExpandRadar] = useState(false);
  const [bootstrapReady, setBootstrapReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);
  const [lessonOpenSeq, setLessonOpenSeq] = useState(0);
  const [confettiBurst, setConfettiBurst] = useState(false);
  const [streakOpen, setStreakOpen] = useState(false);
  const [ticketShopOpen, setTicketShopOpen] = useState(false);
  const [earnTicketsOpen, setEarnTicketsOpen] = useState(false);
  const [miniPlayerVisible, setMiniPlayerVisible] = useState(false);
  const [openFreeMediaNonce, setOpenFreeMediaNonce] = useState(0);
  const [shopSection, setShopSection] = useState<ShopSection>('tickets');
  const openShop = (section: ShopSection) => {
    setShopSection(section);
    setActiveTab('shop');
  };
  const [ticketWalletState, setTicketWalletState] = useState<TicketWalletState>(() =>
    readTicketWalletCache()
  );
  const [justIgnited, setJustIgnited] = useState(false);
  const [pendingRoomCode, setPendingRoomCode] = useState<string | null>(null);
  const [pendingAcceptedRoom, setPendingAcceptedRoom] = useState<GameRoomRecord | null>(null);
  const [openFriendsTab, setOpenFriendsTab] = useState<boolean>(
    () => pendingDeepLink?.kind === 'friend' || pendingDeepLink?.kind === 'friends'
  );
  const [incomingInvite, setIncomingInvite] = useState<GameInvite | null>(null);
  const [incomingFriendReq, setIncomingFriendReq] = useState<FriendRequestItem | null>(null);
  const [pendingGamesCount, setPendingGamesCount] = useState(0);
  const [gameHudStats, setGameHudStats] = useState<{ coins: number; arcadeXp: number }>(() => {
    const cached = readGamesHubSwrCache();
    return {
      coins: Number(cached?.gameProfile?.tokens || 0),
      arcadeXp: Number(cached?.gameProfile?.arcadeXp || 0),
    };
  });
  const [avatarDecorationUrl, setAvatarDecorationUrl] = useState<string | undefined>(() => {
    const custom = readUserCustomizationCache();
    return resolveEffectiveBundleAssets(custom.profileCardTheme, custom.cardSlots)?.avatarDeco;
  });

  // Keep TopHud Avatar Frame live-synced with Theme Shop & cloud customization
  useEffect(() => {
    const syncCustom = (custom: UserCustomizationState | undefined) => {
      if (!custom) return;
      const deco = resolveEffectiveBundleAssets(custom.profileCardTheme, custom.cardSlots)?.avatarDeco;
      setAvatarDecorationUrl(deco);
    };
    const onCustomUpdated = (ev: Event) => {
      syncCustom((ev as CustomEvent<UserCustomizationState>).detail);
    };
    const onPodcastVisibility = (ev: Event) => {
      const detail = (ev as CustomEvent<{ visible?: boolean }>).detail;
      setMiniPlayerVisible(Boolean(detail?.visible));
    };
    window.addEventListener('pa_customization_updated', onCustomUpdated);
    window.addEventListener('pa_podcast_visibility', onPodcastVisibility);
    return () => {
      window.removeEventListener('pa_customization_updated', onCustomUpdated);
      window.removeEventListener('pa_podcast_visibility', onPodcastVisibility);
    };
  }, []);

  useEffect(() => {
    if (!bootstrapReady) return;
    getUserCustomization()
      .then((res) => {
        if (res?.customization) {
          const deco = resolveEffectiveBundleAssets(
            res.customization.profileCardTheme,
            res.customization.cardSlots
          )?.avatarDeco;
          setAvatarDecorationUrl(deco);
        }
      })
      .catch(() => {});
  }, [bootstrapReady]);
  const [gamesMounted, setGamesMounted] = useState<boolean>(() => activeTab === 'games');
  const [inActiveMatch, setInActiveMatch] = useState(false);

  // Auto-pause podcast on entering live voice matches (EchoArena/VoxDuel) or Speaking Clinic
  useEffect(() => {
    if (inActiveMatch || activeLesson?.mode === 'speaking') {
      window.dispatchEvent(new Event('pa_podcast_pause'));
    }
  }, [inActiveMatch, activeLesson?.mode]);
  const [friendsRefreshNonce, setFriendsRefreshNonce] = useState(0);
  const [inviteBusy, setInviteBusy] = useState(false);
  const skipFirstSyncRef = useRef(true);
  const activeRoomCodeRef = useRef<string | null>(null);
  const dismissedFriendReqIdsRef = useRef<Set<string>>(new Set());
  const consumedDeepLinksRef = useRef<Set<string>>(new Set());

  // Sync live learning preferences (audio speed, gloss language, exam mode, haptics)
  useEffect(() => {
    const prefs = readUserPrefs(user.meta);
    setActiveUserPrefs(prefs);
    setHapticsEnabled(prefs.hapticsEnabled);
  }, [user.meta]);

  useTelegramBackButton(Boolean(activeLesson), () => setActiveLesson(null));

  useEffect(() => {
    const captureDeepLink = () => {
      const detected = resolveInitialPendingDeepLink();
      if (detected && !consumedDeepLinksRef.current.has(detected.key)) {
        setPendingDeepLink(detected);
        setActiveTab(detected.kind === 'course' ? 'vocab' : 'games');
        if (detected.kind === 'friend' || detected.kind === 'friends') {
          setOpenFriendsTab(true);
        }
      }
    };

    initTelegramNative();
    captureDeepLink();
    const cleanupFreeze = installVisibilityFreeze(() => {
      window.speechSynthesis?.cancel();
      flushPendingProfileSync();
    });

    let cancelled = false;
    fetchTicketWallet()
      .then((tw) => {
        if (!cancelled) {
          setTicketWalletState(tw);
          if (typeof tw.coinsBalance === 'number') {
            setGameHudStats((prev) => ({ ...prev, coins: tw.coinsBalance! }));
          }
          if (typeof tw.streakFreezes === 'number') {
            setUser((prev) =>
              prev.streakFreezes === tw.streakFreezes
                ? prev
                : { ...prev, streakFreezes: tw.streakFreezes! }
            );
          }
          prewarmAdNetworks(tw.adsMode, tw.wallet.isPro);
        }
      })
      .catch(() => {});
    bootstrapTelegramProfile(loadUserStateLocal(initialSeed))
      .then((res) => {
        if (!cancelled && res.synced) {
          setUser(res.state);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) {
          captureDeepLink();
          setBootstrapReady(true);
        }
      });

    return () => {
      cancelled = true;
      cleanupFreeze();
    };
  }, []);

  // Keep GamesHub mounted after first visit (instant <16ms tab switch) + idle-prefetch its chunk
  useEffect(() => {
    if (activeTab === 'games' && !gamesMounted) setGamesMounted(true);
  }, [activeTab, gamesMounted]);

  useEffect(() => {
    if (!bootstrapReady) return;
    const t = window.setTimeout(() => {
      import('./games/ui/GamesHub').catch(() => {});
    }, 900);
    // Polite idle prefetch of the 4 lazy sheets (skipped when saveData is enabled)
    const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
    if (conn?.saveData) {
      return () => window.clearTimeout(t);
    }
    const warmSheets = () => {
      import('./components/TicketShopSheet').catch(() => {});
      import('./components/EarnTicketsSheet').catch(() => {});
      import('./components/StreakSheet').catch(() => {});
      import('./games/ui/InviteGlassModal').catch(() => {});
    };
    const ric = (
      window as Window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
        cancelIdleCallback?: (id: number) => void;
      }
    ).requestIdleCallback;
    const cic = (
      window as Window & {
        cancelIdleCallback?: (id: number) => void;
      }
    ).cancelIdleCallback;
    let idleId: number | undefined;
    let fallbackTimer: number | undefined;
    if (typeof ric === 'function') {
      idleId = ric(warmSheets, { timeout: 3000 });
    } else {
      fallbackTimer = window.setTimeout(warmSheets, 1800);
    }
    return () => {
      window.clearTimeout(t);
      if (idleId !== undefined && typeof cic === 'function') cic(idleId);
      if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
    };
  }, [bootstrapReady]);

  // Hydrate Global TopHud Coins & Arcade XP lazily once auth bootstrap finishes
  useEffect(() => {
    if (!bootstrapReady) return;
    let cancelled = false;
    import('./games/core/roomClient')
      .then((mod) => mod.getGameFriendsAndRooms())
      .then((res) => {
        if (!cancelled && res?.gameProfile) {
          setGameHudStats({
            coins: Number(res.gameProfile.tokens || 0),
            arcadeXp: Number(res.gameProfile.arcadeXp || 0),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [bootstrapReady]);

  // Revision 19B/20C: Visibility-aware Presence Heartbeat (8s visible, paused hidden)
  // + fast 3s incoming match-invite poller for global Liquid Glass InviteGlassModal.
  useEffect(() => {
    if (!bootstrapReady || !isTelegramServerlessLive()) return;
    const stopPresence = startPresenceLoop(() => activeRoomCodeRef.current || pendingRoomCode);

    let active = true;
    const poll = async () => {
      if (!active || document.visibilityState !== 'visible') return;
      const { invites, friendRequests } = await pollIncomingNotifications();
      if (!active) return;
      const activeCode = (activeRoomCodeRef.current || pendingRoomCode || '').toUpperCase();
      const filteredInvites = (invites || []).filter(
        (inv) => !activeCode || inv.roomCode.toUpperCase() !== activeCode
      );
      setPendingGamesCount(filteredInvites.length + (friendRequests?.length || 0));
      const next = filteredInvites[0] || null;
      if (next && next.inviteId !== incomingInvite?.inviteId) {
        setIncomingInvite(next);
        ackIncomingInvite(next.inviteId);
      } else if (!next && incomingInvite) {
        setIncomingInvite(null);
      }
      const nextFr =
        (friendRequests || []).find((r) => !dismissedFriendReqIdsRef.current.has(r.requestId)) ||
        null;
      if (nextFr && nextFr.requestId !== incomingFriendReq?.requestId) {
        setIncomingFriendReq(nextFr);
      } else if (!nextFr && incomingFriendReq) {
        setIncomingFriendReq(null);
      }
    };

    poll();
    const inActiveRoom = Boolean(activeRoomCodeRef.current || pendingRoomCode);
    const timer = window.setInterval(poll, inActiveRoom ? 30000 : 10000);
    return () => {
      active = false;
      window.clearInterval(timer);
      stopPresence();
    };
  }, [bootstrapReady, pendingRoomCode, incomingInvite?.inviteId, incomingFriendReq?.requestId]);

  useEffect(() => {
    saveUserStateLocal(user);
    if (skipFirstSyncRef.current) {
      skipFirstSyncRef.current = false;
      return;
    }
    scheduleDebouncedProfileSync(user, (syncedAt) => {
      setUser((prev) =>
        prev.lastSyncedAt === syncedAt
          ? prev
          : { ...prev, lastSyncedAt: syncedAt, syncSource: 'tgcloud' }
      );
    });
  }, [
    user.xp,
    user.currentBand,
    user.targetBand,
    user.streakDays,
    user.longestStreak,
    user.streakFreezes,
    user.dailyXpGoal,
    user.todayXp,
    user.lastCompletedDate,
    user.streakHistory,
    user.frozenDates,
    user.reminderEnabled,
    user.reminderHour,
    user.mutedUntilTs,
    user.nativeLang,
    user.targetTrack,
    user.skillBands,
    user.completedSkillsByUnit,
    user.completedCheckpoints,
    user.srsCards,
    user.meta,
  ]);

  const triggerCelebration = () => {
    setConfettiBurst(true);
    window.setTimeout(() => setConfettiBurst(false), 1200);
  };

  const triggerIgnition = () => {
    setJustIgnited(true);
    window.setTimeout(() => setJustIgnited(false), 680);
  };

  const computeOverallBand = (bands: UserProgressState['skillBands']): number | null => {
    const scored = [bands.listening, bands.reading, bands.writing, bands.speaking].filter((v) => v > 0);
    if (scored.length === 0) return null;
    const sum = scored.reduce((a, b) => a + b, 0);
    return roundIeltsBand(sum / scored.length);
  };

  const handleLessonComplete = (result: LessonCompletionResult, openNextSkillId?: SkillId) => {
    setUser((prev) => {
      const nextSkillsByUnit = { ...prev.completedSkillsByUnit };
      const unitMap = { ...(nextSkillsByUnit[result.unitId] || { listening: 0, reading: 0, writing: 0, speaking: 0 }) };

      const nextSkillBands = { ...prev.skillBands };
      const nextCheckpoints = { ...prev.completedCheckpoints };

      if (result.mode === 'checkpoint') {
        if (result.scorePercent >= 60) {
          nextCheckpoints[result.unitId] = true;
        }
      } else {
        const prevPct = Math.max(0, Number(unitMap[result.mode] || 0));
        const wasAlreadyPassed = prevPct >= 60;
        const requiresScoreGate =
          result.mode === 'listening' || result.mode === 'reading' || result.mode === 'writing';
        const passedGate = !requiresScoreGate || result.scorePercent >= 60;

        // 4-State Mastery Learning: preserve honest best score (1-59 In Progress, 60-79 Passed, 80-100 Mastered)
        const clampedScore = Math.min(100, Math.max(10, Math.round(result.scorePercent)));
        unitMap[result.mode] = Math.max(prevPct, clampedScore);
        nextSkillsByUnit[result.unitId] = unitMap;

        // Prevent fake +0.5 inflation from replaying the same memorized unit.
        // Listening band stays anchored to calibrated IRT-lite theta_L once unlocked.
        if (result.mode === 'listening') {
          const calibrated = getCalibratedListeningBand(readListeningAbility(prev.meta));
          if (calibrated !== null) {
            nextSkillBands.listening = calibrated;
          } else if (!wasAlreadyPassed && passedGate) {
            const earned = result.scorePercent >= 85 ? 6.5 : result.scorePercent >= 65 ? 6.0 : 5.5;
            const prevSkillBand = nextSkillBands.listening || 0;
            nextSkillBands.listening =
              prevSkillBand > 0
                ? roundIeltsBand((prevSkillBand + earned) / 2)
                : earned;
          }
        } else if (!wasAlreadyPassed && passedGate) {
          const earned = result.scorePercent >= 85 ? 6.5 : result.scorePercent >= 65 ? 6.0 : 5.5;
          const prevSkillBand = nextSkillBands[result.mode] || 0;
          nextSkillBands[result.mode] =
            prevSkillBand > 0
              ? Math.min(9.0, roundIeltsBand((prevSkillBand + earned) / 2))
              : earned;
        }
      }

      const avgBand = computeOverallBand(nextSkillBands);
      const nextBand = avgBand;

      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(
        prev,
        result.xpEarned,
        true
      );
      if (ignited) window.setTimeout(() => triggerIgnition(), 120);

      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + result.xpEarned,
        currentBand: nextBand,
        skillBands: nextSkillBands,
        completedSkillsByUnit: nextSkillsByUnit,
        completedCheckpoints: nextCheckpoints,
      };
    });

    callServerlessEndpoint('recordLessonProgress', {
      unitId: result.unitId,
      mode: result.mode,
      scorePercent: result.scorePercent,
      xpEarned: result.xpEarned,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});

    if (openNextSkillId) {
      const targetUnit = UNIT_MODULES.find((u) => u.id === result.unitId);
      if (targetUnit) {
        setLessonOpenSeq((n) => n + 1);
        setActiveLesson({ unit: targetUnit, mode: openNextSkillId });
        triggerCelebration();
        return;
      }
    }
    setActiveLesson(null);
    triggerCelebration();
  };

  const handleRateSrs = (cardId: string, rating: 'again' | 'good' | 'easy') => {
    const xpDelta = rating === 'again' ? 2 : 5;
    setUser((prev) => {
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, xpDelta);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        srsCards: prev.srsCards.map((c) => (c.id === cardId ? scheduleSrsCard(c, rating) : c)),
      };
    });
    callServerlessEndpoint('reviewSrsCard', {
      cardId,
      rating,
      timezone: user.timezone || getBrowserTimeZone(),
    }).catch(() => {});
  };

  const userTimezoneRef = useRef(user.timezone || getBrowserTimeZone());
  userTimezoneRef.current = user.timezone || getBrowserTimeZone();

  const handleSaveToSrs = useCallback((entry: UnitModule['guidebookVocab'][number]) => {
    const normalized = entry.word.trim().toLowerCase();
    const newCard: SrsCard = {
      id: `srs-${Date.now()}`,
      word: entry.word,
      ipa: entry.ipa,
      bandLevel: entry.bandLevel,
      meaningEn: entry.meaningEn,
      meaningAr: entry.meaningAr,
      example: entry.example,
      collocations: [entry.collocation],
      intervalDays: 0,
      easeFactor: 2.5,
      reps: 0,
      dueAt: Date.now() - 1000,
    };
    setUser((prev) => {
      const exists = prev.srsCards.some((c) => c.word.trim().toLowerCase() === normalized);
      if (exists) return prev;
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, 5);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + 5,
        srsCards: [newCard, ...prev.srsCards],
      };
    });
    callServerlessEndpoint('saveSrsWord', {
      word: entry.word,
      card: newCard,
      timezone: userTimezoneRef.current,
    }).catch(() => {});
  }, []);

  const srsCardsRef = useRef<SrsCard[]>(user.srsCards);
  srsCardsRef.current = user.srsCards;

  const handleSyncCourseVocab = useCallback((incomingCards: SrsCard[]): number => {
    if (!Array.isArray(incomingCards) || incomingCards.length === 0) return 0;
    const seen = new Set(srsCardsRef.current.map((c) => c.word.trim().toLowerCase()));
    const fresh: SrsCard[] = [];
    for (const c of incomingCards) {
      const key = String(c?.word || '').trim().toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      fresh.push(c);
    }
    if (fresh.length === 0) return 0;
    setUser((prev) => {
      const prevSeen = new Set(prev.srsCards.map((c) => c.word.trim().toLowerCase()));
      const addNow = fresh.filter((c) => !prevSeen.has(c.word.trim().toLowerCase()));
      if (addNow.length === 0) return prev;
      return {
        ...prev,
        srsCards: [...addNow, ...prev.srsCards],
      };
    });
    return fresh.length;
  }, []);

  const handleCourseXpEarned = useCallback((xpDelta: number) => {
    if (xpDelta <= 0) return;
    setUser((prev) => {
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, xpDelta);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
      };
    });
  }, []);

  const handleUpdatePrefs = (patch: Partial<Omit<UserPrefs, 'updatedAt'>>) => {
    setUser((prev) => ({
      ...prev,
      meta: patchUserPrefsInMeta(prev.meta, patch, Date.now()),
    }));
  };

  const handleSyncNow = async (): Promise<boolean> => {
    const res = await syncProfileNow(user);
    if (res.synced && res.syncedAt) {
      setUser((prev) => ({ ...prev, lastSyncedAt: res.syncedAt, syncSource: 'tgcloud' }));
      return true;
    }
    return false;
  };

  const handleResetProgress = async (): Promise<boolean> => {
    cancelPendingProfileSync();
    const res = await resetRemoteProfile();
    if (!res.ok) return false;
    clearUserStateLocal();
    skipFirstSyncRef.current = true;
    setActiveLesson(null);
    setUser((prev) => ({
      ...DEFAULT_USER_STATE,
      telegramUserId: prev.telegramUserId,
      displayName: prev.displayName,
      username: prev.username,
      photoUrl: prev.photoUrl,
      createdAt: prev.createdAt,
      timezone: prev.timezone || getBrowserTimeZone(),
      syncSource: res.source,
      lastSyncedAt: Date.now(),
    }));
    return true;
  };

  const handleRecordListeningTrap = (trapType: ListeningTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordTrapAttemptInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordReadingTrap = (trapType: ReadingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordReadingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordWritingTrap = (trapType: WritingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordWritingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleRecordSpeakingTrap = (trapType: SpeakingTrapType, isCorrect: boolean) => {
    setUser((prev) => ({
      ...prev,
      meta: recordSpeakingTrapInMeta(prev.meta, trapType, isCorrect),
    }));
  };

  const handleBonusXpEarned = (xpDelta: number, key: string) => {
    if (xpDelta <= 0 || !key) return;
    setUser((prev) => {
      const baseMeta = prev.meta && typeof prev.meta === 'object' ? prev.meta : {};
      const seen = Array.isArray(baseMeta.bonusHits)
        ? (baseMeta.bonusHits as string[])
        : [];
      if (seen.includes(key)) return prev;
      const nextSeen = [...seen, key].slice(-120);
      const { patch: streakPatch, justIgnited: ignited } = applyClientStreakXp(prev, xpDelta);
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);
      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        meta: {
          ...baseMeta,
          bonusHits: nextSeen,
        },
      };
    });
  };

  const handleInfiniteSprintComplete = (patch: {
    ability: ListeningAbilityState;
    metaPatch: Record<string, unknown>;
    xpEarned: number;
    calibratedBand: number | null;
  }) => {
    setUser((prev) => {
      const baseMeta = prev.meta && typeof prev.meta === 'object' ? prev.meta : {};
      const nextMeta = {
        ...baseMeta,
        ...patch.metaPatch,
        listeningAbility: patch.ability,
      };
      const nextSkillBands = { ...prev.skillBands };
      // Only let adaptive theta_L update visible Listening band after minimum fresh attempts
      if (patch.calibratedBand !== null) {
        nextSkillBands.listening = patch.calibratedBand;
      }
      const nextOverall = computeOverallBand(nextSkillBands);
      const xpDelta = Math.max(0, patch.xpEarned);
      const { patch: streakPatch, justIgnited: ignited } =
        xpDelta > 0
          ? applyClientStreakXp(prev, xpDelta)
          : { patch: {}, justIgnited: false };
      if (ignited) window.setTimeout(() => triggerIgnition(), 80);

      return {
        ...prev,
        ...streakPatch,
        xp: prev.xp + xpDelta,
        skillBands: nextSkillBands,
        currentBand: nextOverall,
        meta: nextMeta,
      };
    });
  };

  const gamesCurrentUser = useMemo(
    () => ({
      telegramId: user.telegramUserId || 'local-learner',
      displayName: user.displayName || 'Learner',
      username: user.username,
      photoUrl: user.photoUrl,
    }),
    [user.telegramUserId, user.displayName, user.username, user.photoUrl]
  );
  const handlePendingRoomHandled = useCallback(() => setPendingRoomCode(null), []);
  const handlePendingAcceptedRoomHandled = useCallback(() => setPendingAcceptedRoom(null), []);
  const handleConsumeDeepLink = useCallback((key: string) => {
    consumedDeepLinksRef.current.add(key);
    setPendingDeepLink((cur) => (cur?.key === key ? null : cur));
  }, []);
  const handlePendingRequestsCountChange = useCallback(
    (count: number) => setPendingGamesCount((prev) => (prev === count ? prev : count)),
    []
  );
  const handleGameProfileChange = useCallback(
    (gp: { tokens: number; arcadeXp: number }) =>
      setGameHudStats((prev) =>
        prev.coins === gp.tokens && prev.arcadeXp === gp.arcadeXp
          ? prev
          : { coins: gp.tokens, arcadeXp: gp.arcadeXp }
      ),
    []
  );
  const handleActiveRoomChange = useCallback((code: string | null) => {
    activeRoomCodeRef.current = code;
    if (code) {
      const upper = code.toUpperCase();
      setIncomingInvite((cur) =>
        cur && cur.roomCode.toUpperCase() === upper ? null : cur
      );
    }
  }, []);

  const dueVocabCount = user.srsCards.filter((c) => c.dueAt <= Date.now()).length;
  const flameState = computeStreakFlameState(user);

  const openLesson = (lesson: {
    unit: UnitModule;
    mode: SkillId | 'checkpoint';
    initialListeningMode?: 'core' | 'bonus' | 'dictation' | 'infinite';
    initialReadingMode?: 'core' | 'bonus' | 'vocab' | 'passage_review';
    initialPassageLength?: 'short' | 'long';
  }) => {
    setLessonOpenSeq((n) => n + 1);
    setActiveLesson(lesson);
  };

  return (
    <div className="min-h-screen canvas-dots flex flex-col">
      <AppSplash ready={bootstrapReady} onDone={() => setSplashDone(true)} />
      <ConfettiBurst active={confettiBurst} />

      {!inActiveMatch && (
        <TopHud
          user={user}
          flameState={flameState}
          justIgnited={justIgnited}
          coins={gameHudStats.coins}
          avatarDecorationUrl={avatarDecorationUrl}
          ticketWallet={ticketWalletState.wallet}
          onOpenBandRadar={() => {
            setAutoExpandRadar(true);
            setActiveTab('profile');
          }}
          onOpenProfile={() => setActiveTab('profile')}
          onOpenStreak={() => setStreakOpen(true)}
          onOpenArena={() => setActiveTab('games')}
          onOpenTicketShop={() => setTicketShopOpen(true)}
          onOpenEarnTickets={() => setEarnTicketsOpen(true)}
          onOpenShopTickets={() => openShop('tickets')}
          onOpenShopSkins={() => openShop('skins')}
        />
      )}

      <main className="flex-1">
        {activeTab === 'learn' && (
          <LearnHub
            units={UNIT_MODULES}
            selectedUnitId={selectedUnitId}
            onSelectUnit={setSelectedUnitId}
            user={user}
            onStartSkill={(unit, skill) => openLesson({ unit, mode: skill })}
            onStartCheckpoint={(unit) => openLesson({ unit, mode: 'checkpoint' })}
            onSaveToSrs={handleSaveToSrs}
          />
        )}

        {gamesMounted && (
          <div className={activeTab === 'games' ? '' : 'hidden'} aria-hidden={activeTab !== 'games'}>
            <LazyErrorBoundary>
              <Suspense fallback={<LazyLoadingFallback />}>
                <GamesHub
                  isVisible={activeTab === 'games'}
                  currentUser={gamesCurrentUser}
                  units={UNIT_MODULES}
                  ticketWalletState={ticketWalletState}
                  onTicketWalletUpdated={setTicketWalletState}
                  onOpenTicketShop={() => setTicketShopOpen(true)}
                  pendingRoomCode={pendingRoomCode}
                  pendingAcceptedRoom={pendingAcceptedRoom}
                  pendingDeepLink={pendingDeepLink?.kind === 'course' ? null : pendingDeepLink}
                  authReady={bootstrapReady}
                  splashDone={splashDone}
                  consumedDeepLinks={consumedDeepLinksRef.current}
                  openFriendsTab={openFriendsTab}
                  friendsRefreshNonce={friendsRefreshNonce}
                  onPendingRoomHandled={handlePendingRoomHandled}
                  onPendingAcceptedRoomHandled={handlePendingAcceptedRoomHandled}
                  onConsumeDeepLink={handleConsumeDeepLink}
                  onPendingRequestsCountChange={handlePendingRequestsCountChange}
                  onGameProfileChange={handleGameProfileChange}
                  onActiveRoomChange={handleActiveRoomChange}
                  onMatchActiveChange={setInActiveMatch}
                  onSaveToSrs={handleSaveToSrs}
                />
              </Suspense>
            </LazyErrorBoundary>
          </div>
        )}

        {activeTab === 'shop' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <ShopView
                user={user}
                section={shopSection}
                onSelectSection={setShopSection}
                coins={gameHudStats.coins}
                arcadeXp={gameHudStats.arcadeXp}
                streakFreezes={user.streakFreezes}
                walletState={ticketWalletState}
                onWalletUpdated={(next) => {
                  setTicketWalletState(next);
                  if (typeof next.streakFreezes === 'number') {
                    setUser((prev) =>
                      prev.streakFreezes === next.streakFreezes
                        ? prev
                        : { ...prev, streakFreezes: next.streakFreezes! }
                    );
                  }
                }}
                onCoinsChange={(nextCoins) =>
                  setGameHudStats((prev) => ({ ...prev, coins: nextCoins }))
                }
                onStreakFreezesChange={(nextFreezes) =>
                  setUser((prev) => ({ ...prev, streakFreezes: nextFreezes }))
                }
              />
            </Suspense>
          </LazyErrorBoundary>
        )}

        {activeTab === 'vocab' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <CoursesHub
                cards={user.srsCards}
                units={UNIT_MODULES}
                isPro={Boolean(ticketWalletState.wallet.isPro)}
                coins={gameHudStats.coins}
                openFreeMediaNonce={openFreeMediaNonce}
                pendingCourseDeepLink={pendingDeepLink?.kind === 'course' ? pendingDeepLink : null}
                authReady={bootstrapReady}
                splashDone={splashDone}
                consumedDeepLinks={consumedDeepLinksRef.current}
                onConsumeDeepLink={handleConsumeDeepLink}
                onRateCard={handleRateSrs}
                onSaveToSrs={handleSaveToSrs}
                onExploreLearn={() => setActiveTab('learn')}
                onCoinsChange={(nextCoins) =>
                  setGameHudStats((prev) => ({ ...prev, coins: nextCoins }))
                }
                onXpEarned={handleCourseXpEarned}
                onSyncCourseVocab={handleSyncCourseVocab}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}

        {activeTab === 'profile' && (
          <LazyErrorBoundary>
            <Suspense fallback={<LazyLoadingFallback />}>
              <ProfileHub
                user={user}
                units={UNIT_MODULES}
                selectedUnitId={selectedUnitId}
                coins={gameHudStats.coins}
                arcadeXp={gameHudStats.arcadeXp}
                onCoinsChange={(nextCoins) =>
                  setGameHudStats((prev) => ({ ...prev, coins: nextCoins }))
                }
                onOpenShopSkins={() => openShop('skins')}
                autoExpandRadar={autoExpandRadar}
                onRadarAutoExpanded={() => setAutoExpandRadar(false)}
                onUpdateSettings={(patch) => setUser((prev) => ({ ...prev, ...patch }))}
                onUpdatePrefs={handleUpdatePrefs}
                onSyncNow={handleSyncNow}
                onResetProgress={handleResetProgress}
                onPracticeListeningTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  openLesson({
                    unit: target,
                    mode: 'listening',
                    initialListeningMode: 'bonus',
                  });
                }}
                onPracticeReadingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  openLesson({
                    unit: target,
                    mode: 'reading',
                    initialReadingMode: 'bonus',
                  });
                }}
                onPracticeWritingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  openLesson({
                    unit: target,
                    mode: 'writing',
                  });
                }}
                onPracticeSpeakingTrap={(unitId) => {
                  const target = UNIT_MODULES.find((u) => u.id === unitId) || UNIT_MODULES[0];
                  setSelectedUnitId(target.id);
                  openLesson({
                    unit: target,
                    mode: 'speaking',
                  });
                }}
              />
            </Suspense>
          </LazyErrorBoundary>
        )}
      </main>

      {!inActiveMatch && miniPlayerVisible && (
        <Suspense fallback={null}>
          <GlobalMiniPlayer
            onOpenLibrary={() => {
              setOpenFreeMediaNonce((n) => n + 1);
              setActiveTab('vocab');
            }}
          />
        </Suspense>
      )}

      {!inActiveMatch && (
        <BottomNav
          activeTab={activeTab}
          onSelectTab={setActiveTab}
          dueVocabCount={dueVocabCount}
          pendingGamesCount={pendingGamesCount}
        />
      )}

      {(incomingInvite || incomingFriendReq) && (
        <Suspense fallback={null}>
          <InviteGlassModal
            invite={incomingInvite}
            friendRequest={incomingFriendReq}
            busy={inviteBusy}
            onDecline={async (inv) => {
              setIncomingInvite(null);
              await respondToInvite({ inviteId: inv.inviteId, action: 'decline' });
            }}
            onAccept={async (inv) => {
              setInviteBusy(true);
              try {
                const res = await respondToInvite({ inviteId: inv.inviteId, action: 'accept' });
                setIncomingInvite(null);
                if (res.ok) {
                  if (res.room) {
                    setPendingAcceptedRoom(res.room);
                  } else {
                    setPendingRoomCode(inv.roomCode);
                  }
                  setActiveTab('games');
                }
              } finally {
                setInviteBusy(false);
              }
            }}
            onDeclineFriend={async (req) => {
              dismissedFriendReqIdsRef.current.add(req.requestId);
              setIncomingFriendReq(null);
              await respondToFriendRequest({ requestId: req.requestId, action: 'decline' });
              setFriendsRefreshNonce((n) => n + 1);
            }}
            onAcceptFriend={async (req) => {
              setInviteBusy(true);
              try {
                dismissedFriendReqIdsRef.current.add(req.requestId);
                const res = await respondToFriendRequest({
                  requestId: req.requestId,
                  action: 'accept',
                });
                setIncomingFriendReq(null);
                if (res.ok) {
                  setFriendsRefreshNonce((n) => n + 1);
                  setOpenFriendsTab(true);
                  setActiveTab('games');
                }
              } finally {
                setInviteBusy(false);
              }
            }}
          />
        </Suspense>
      )}

      {streakOpen && (
        <Suspense fallback={null}>
          <StreakSheet
            open={streakOpen}
            user={user}
            flameState={flameState}
            justIgnited={justIgnited}
            onClose={() => setStreakOpen(false)}
            onUpdateSettings={(patch) =>
              setUser((prev) => ({
                ...prev,
                ...patch,
                timezone: patch.timezone || prev.timezone || getBrowserTimeZone(),
              }))
            }
          />
        </Suspense>
      )}

      {earnTicketsOpen && (
        <Suspense fallback={null}>
          <EarnTicketsSheet
            isOpen={earnTicketsOpen}
            userId={user.telegramUserId || 'local-learner'}
            streakDays={user.streakDays}
            streakFrozen={isStreakProtectedByFreeze(user)}
            walletState={ticketWalletState}
            onWalletUpdated={setTicketWalletState}
            onClose={() => setEarnTicketsOpen(false)}
          />
        </Suspense>
      )}

      {ticketShopOpen && (
        <Suspense fallback={null}>
          <TicketShopSheet
            isOpen={ticketShopOpen}
            userId={user.telegramUserId || 'local-learner'}
            coins={gameHudStats.coins}
            streakDays={user.streakDays}
            streakFreezes={user.streakFreezes}
            streakFrozen={isStreakProtectedByFreeze(user)}
            walletState={ticketWalletState}
            onWalletUpdated={(next) => {
              setTicketWalletState(next);
              if (typeof next.streakFreezes === 'number') {
                setUser((prev) =>
                  prev.streakFreezes === next.streakFreezes
                    ? prev
                    : { ...prev, streakFreezes: next.streakFreezes! }
                );
              }
            }}
            onCoinsChange={(nextCoins) =>
              setGameHudStats((prev) => ({ ...prev, coins: nextCoins }))
            }
            onStreakFreezesChange={(nextFreezes) =>
              setUser((prev) => ({ ...prev, streakFreezes: nextFreezes }))
            }
            onClose={() => setTicketShopOpen(false)}
          />
        </Suspense>
      )}

      {activeLesson && (() => {
        const order: SkillId[] = ['listening', 'reading', 'writing', 'speaking'];
        const labels: Record<SkillId, string> = {
          listening: 'Listening Studio',
          reading: 'Reading Lab',
          writing: 'Writing Clinic',
          speaking: 'Speaking Arena',
        };
        const uMap = user.completedSkillsByUnit[activeLesson.unit.id] || {
          listening: 0,
          reading: 0,
          writing: 0,
          speaking: 0,
        };
        const doneCount = order.filter((s) => (uMap[s] || 0) >= 60).length;
        const nextId = order.find((s) => s !== activeLesson.mode && (uMap[s] || 0) < 60);
        const openerKey = `${lessonOpenSeq}-${activeLesson.unit.id}-${activeLesson.mode}`;
        return (
          <>
            <SectionOpener mode={activeLesson.mode} triggerKey={openerKey} />
            <LazyErrorBoundary>
              <Suspense fallback={<LazyLoadingFallback variant="overlay" />}>
                <LessonModal
                  key={`${activeLesson.unit.id}-${activeLesson.mode}-${activeLesson.initialListeningMode || activeLesson.initialReadingMode || 'core'}-${activeLesson.initialPassageLength || 'short'}`}
                  unit={activeLesson.unit}
                  mode={activeLesson.mode}
                  initialListeningMode={activeLesson.initialListeningMode}
                  initialReadingMode={activeLesson.initialReadingMode}
                  initialPassageLength={activeLesson.initialPassageLength}
                  completedSkillsCount={doneCount}
                  nextSkill={nextId ? { id: nextId, label: labels[nextId] } : null}
                  srsCards={user.srsCards}
                  earnedBonusKeys={
                    Array.isArray(user.meta?.bonusHits) ? (user.meta.bonusHits as string[]) : []
                  }
                  telegramId={user.telegramUserId || 'local-learner'}
                  userMeta={user.meta}
                  alreadyMastered={Boolean(
                    activeLesson.mode !== 'checkpoint' && (uMap[activeLesson.mode] || 0) >= 80
                  )}
                  onRecordTrap={handleRecordListeningTrap}
                  onRecordReadingTrap={handleRecordReadingTrap}
                  onRecordWritingTrap={handleRecordWritingTrap}
                  onRecordSpeakingTrap={handleRecordSpeakingTrap}
                  onBonusXpEarned={handleBonusXpEarned}
                  onInfiniteSprintComplete={handleInfiniteSprintComplete}
                  onSaveToSrs={handleSaveToSrs}
                  onClose={() => setActiveLesson(null)}
                  onComplete={handleLessonComplete}
                />
              </Suspense>
            </LazyErrorBoundary>
          </>
        );
      })()}
    </div>
  );
}
