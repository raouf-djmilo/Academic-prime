export type SkillId = 'listening' | 'reading' | 'writing' | 'speaking';

export type TabId = 'learn' | 'games' | 'shop' | 'vocab' | 'profile';

export type NativeLang = 'ar' | 'en' | 'fr';
export type TargetTrack = 'en-ielts' | 'fr-tcf' | 'es-dele';

export type SkillState = 'locked' | 'active' | 'mastered';

export type ListeningTrapType =
  | 'price_number'
  | 'spelling'
  | 'self_correction'
  | 'revised_detail'
  | 'paraphrase'
  | 'exclusion'
  | 'map_direction'
  | 'speaker_attitude'
  | 'signposting'
  | 'detail_scan';

export type ListeningMode = 'core' | 'bonus' | 'dictation' | 'transcript';

export interface BlindDictationItem {
  turnIdx: number;
  maskedWords: string[];
  hint?: string;
}

export interface ListeningQuestion {
  id: string;
  type: 'mcq' | 'gap_fill' | 'speaker_match' | 'fill' | 'map_pin';
  trapType?: ListeningTrapType;
  focusCue?: string;
  isBonus?: boolean;
  turnIndex?: number;
  proofStartSec?: number;
  proofEndSec?: number;
  testedFactKey?: string;
  proofQuote?: string;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  wordLimit?: string;
  placeholder?: string;
  hint: string;
  explanation: string;
  distractorTrap?: {
    decoy: string;
    trueValue: string;
    transcriptDecoyPhrase?: string;
    transcriptAnswerPhrase?: string;
  };
}

export interface ParaphraseBridge {
  questionPhrase: string;
  audioPhrase: string;
}

export interface ListeningLesson {
  title: string;
  partLabel?: 'Part 1' | 'Part 2' | 'Part 3' | 'Part 4';
  accentCode?: 'UK' | 'AU' | 'CA' | 'US';
  accentLabel: string;
  accentLang: 'en-GB' | 'en-AU' | 'en-US';
  telegramFileKey: string;
  predictionCue?: string;
  context: string;
  transcript: { speaker: string; line: string }[];
  paraphraseBridges?: ParaphraseBridge[];
  questions: ListeningQuestion[];
  bonusQuestions?: ListeningQuestion[];
  dictationItems?: BlindDictationItem[];
}

export interface ReadingVocabSpot {
  word: string;
  ipa?: string;
  meaningEn: string;
  meaningAr: string;
  example?: string;
}

export type ReadingTrapType =
  | 'tfng_ng_confusion'
  | 'qualifier_flip'
  | 'paraphrase_miss'
  | 'heading_detail_trap'
  | 'word_limit_error'
  | 'fact_vs_opinion'
  | 'inference_overreach';

export type ReadingParagraphLabel = 'A' | 'B' | 'C' | 'D' | 'E';

export interface ReadingQuestion {
  id: string;
  type: 'tfng' | 'ynng' | 'mcq' | 'paragraph_pick' | 'gap_fill' | 'fact_opinion';
  trapType?: ReadingTrapType;
  testedFactKey?: string;
  isBonus?: boolean;
  focusLabel?: string;
  prompt: string;
  options?: string[];
  correctAnswer: string;
  acceptedAnswers?: string[];
  wordLimit?: string;
  placeholder?: string;
  hint?: string;
  evidenceQuote: string;
  evidence?: {
    paragraph: ReadingParagraphLabel;
    quote: string | null;
  };
  nearestPara?: ReadingParagraphLabel;
  missingDetailNote?: string;
  contrastPair?: {
    claim: string;
    passage: string;
  };
  paraphrasePair?: {
    question: string;
    passage: string;
  };
  spoilerWords?: string[];
  explanation: string;
}

export interface ReadingLesson {
  title: string;
  sourceLabel: string;
  wordCount: number;
  paragraphs: string[];
  labeledParagraphs?: { label: ReadingParagraphLabel; text: string }[];
  vocabSpots?: ReadingVocabSpot[];
  questions: ReadingQuestion[];
  bonusQuestions?: ReadingQuestion[];
}

export interface WritingChallenge {
  id: string;
  taskType: 'Task 1' | 'Task 2';
  prompt: string;
  weakSentence: string;
  targetConnectors: string[];
  targetAcademicWords: string[];
  band8Model: string;
  minWords: number;
  checklist: string[];
}

export interface SpeakingDrillItem {
  id: string;
  part: 'Part 1' | 'Part 2' | 'Part 3';
  question: string;
  band8Sample: string;
  keyPhrases: string[];
  targetWpm: [number, number];
}

export interface GuidebookEntry {
  word: string;
  ipa: string;
  pos: string;
  bandLevel: string;
  meaningAr: string;
  meaningEn: string;
  collocation: string;
  example: string;
}

export interface UnitModule {
  id: string;
  number: number;
  icon: string;
  categoryLabel: string;
  title: string;
  subtitle: string;
  themeColor: string;
  themeLip: string;
  examSkills: Record<SkillId, string>;
  guidebookGrammarTitle: string;
  guidebookGrammarRule: string;
  guidebookDistractors: string[];
  guidebookConnectors: string[];
  guidebookVocab: GuidebookEntry[];
  listening: ListeningLesson;
  reading: ReadingLesson;
  writing: WritingChallenge;
  speaking: SpeakingDrillItem[];
  checkpointQuestions: {
    id: string;
    skill: SkillId;
    prompt: string;
    options: string[];
    correctAnswer: string;
    explanation: string;
  }[];
}

export interface SrsCard {
  id: string;
  word: string;
  ipa: string;
  bandLevel: string;
  meaningEn: string;
  meaningAr: string;
  example: string;
  collocations: string[];
  intervalDays: number;
  easeFactor: number;
  reps: number;
  dueAt: number;
}

export interface SpeakingCueCard {
  id: string;
  part: 'Part 1' | 'Part 2' | 'Part 3';
  topic: string;
  bandTarget: string;
  prompt: string;
  bullets: string[];
  targetKeywords: string[];
  band8ModelText: string;
  powerCollocations: string[];
}

export interface ShadowingSentence {
  id: string;
  topicTag: string;
  accent: 'en-GB' | 'en-AU' | 'en-US';
  accentLabel: string;
  bandLabel: string;
  text: string;
  stressedDisplay: string;
  focusFeature: string;
  stressWords: string[];
}

export interface PeerSpeakingSubmission {
  id: string;
  alias: string;
  topic: string;
  prompt: string;
  bandTarget: string;
  durationSec: number;
  wpm: number;
  pauseRatio: number;
  transcriptSnippet: string;
  ratingsCount: number;
  avgScore: number;
  isMine?: boolean;
}

export interface SkillBands {
  listening: number;
  reading: number;
  writing: number;
  speaking: number;
}

export type StreakFlameState = 'extinguished' | 'pending' | 'at_risk' | 'lit';

export interface UserProgressState {
  telegramUserId: string;
  displayName: string;
  username?: string;
  photoUrl?: string;
  avatarEmoji: string;
  nativeLang: NativeLang;
  targetTrack: TargetTrack;
  currentBand: number | null;
  targetBand: number;
  streakDays: number;
  longestStreak?: number;
  streakFreezes?: number;
  dailyXpGoal?: number;
  todayXp?: number;
  todayXpDate?: string;
  lastCompletedDate?: string;
  streakHistory?: string[];
  frozenDates?: string[];
  timezone?: string;
  reminderEnabled?: boolean;
  reminderHour?: number;
  mutedUntilTs?: number;
  xp: number;
  skillBands: SkillBands;
  completedSkillsByUnit: Record<string, Record<SkillId, number>>; // 0..100
  unlockedCheckpoints: Record<string, boolean>;
  completedCheckpoints: Record<string, boolean>;
  mistakeTags: Record<string, number>;
  srsCards: SrsCard[];
  peerSubmissions: PeerSpeakingSubmission[];
  lastActiveDate: string;
  createdAt?: number;
  lastSyncedAt?: number;
  syncSource?: 'tgcloud' | 'local-preview';
  meta?: Record<string, unknown>;
}
