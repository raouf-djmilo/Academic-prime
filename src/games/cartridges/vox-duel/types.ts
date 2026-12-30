// Pure types for VoxDuel Cartridge (Revision 25A.1 — 100% Local Smart Engine)
// Zero Cloudflare AI, zero React JSX, zero emojis.

export type VoxPhase =
  | 'COIN_FLIP'
  | 'TOPIC_REVEAL'
  | 'ASKER_WRITE'
  | 'ASKER_SPEAK'
  | 'ASKER_AUDIT'
  | 'ASKER_VERDICT'
  | 'ANSWERER_WRITE'
  | 'ANSWERER_SPEAK'
  | 'ANSWERER_AUDIT'
  | 'ANSWERER_VERDICT'
  | 'ROLE_SWAP'
  | 'ROUND_CLASH'
  | 'MATCH_SUMMARY';

export type VoxTopicCategory =
  | 'Custom'
  | 'Daily Life'
  | 'Work & Career'
  | 'Education & Study'
  | 'Tech & AI'
  | 'Travel & Culture'
  | 'Health & Mind'
  | 'Society & Ethics'
  | 'Money & Choices'
  | 'Nature & Climate'
  | 'Arts & Media'
  | 'Work & Study'
  | 'Society & Debate'
  | 'Health & Habits'
  | 'Food & Dining'
  | 'Travel & Cities'
  | 'Work & Careers'
  | 'Education & Exams'
  | 'Health & Sports'
  | 'Nature & Climate'
  | 'Culture & Media'
  | 'Society & Future'
  | 'Nature'
  | 'Tech'
  | 'Travel'
  | 'Routines'
  | 'Work'
  | 'Education'
  | 'Health';

export type VoxCognitiveTask = 'preference' | 'habit' | 'compare' | 'reason' | 'tradeoff' | 'policy';

export interface TopicConceptGraph {
  core: string[];
  actions: string[];
  objects: string[];
}

export interface TopicCard {
  id: string;
  domainIdx?: number;
  domain?: VoxTopicCategory;
  title: string;
  category: VoxTopicCategory;
  ladder?: 'relaxed' | 'standard' | 'pro';
  hint: string;
  angle?: string;
  ideaPrompt?: string;
  cognitiveTask?: VoxCognitiveTask;
  powerWord?: string;
  helperWords?: [string, string];
  tabooWords?: string[];
  targetWords?: string[];
  starterCue?: string;
  exampleStarter: string;
  cefr?: 'A2' | 'B1' | 'B2' | 'C1';
  beta?: number;
  hlrFocus?: string[];
  isCustomIdea?: boolean;
  conceptGraph: TopicConceptGraph;
}

export interface ChallengeOutcome {
  id: string;
  tier: 1 | 2 | 3 | 4 | 5;
  title: string;
  cleared: boolean;
  note: string;
  bonusPts: number;
  coinMultiplier: number;
}

export type WordMatchStatus = 'exact' | 'near' | 'miss';

export interface WordAlignment {
  expected: string;
  spoken: string | null;
  status: WordMatchStatus;
  similarity: number;
}

export interface WordDiffItem {
  wrote: string;
  said: string | null;
  kind: 'swap' | 'miss' | 'extra';
}

export interface SpellingFix {
  wrote: string;
  fix: string;
  distance: number;
}

export interface CollocationIssue {
  wrong: string;
  fix: string;
  message: string;
  penalty: number;
}

export interface CrossModalRepair {
  wrote: string;
  spoke: string;
  note: string;
}

export interface GrammarIssue {
  code:
    | 'pos_verb_slot'
    | 'collocation'
    | 'aux_overlap'
    | 'missing_aux'
    | 'missing_subject'
    | 'missing_preposition'
    | 'extra_article'
    | 'tense_mismatch'
    | 'bad_verb_form'
    | 'subject_aux'
    | 'duplicate_word'
    | 'spelling'
    | 'mechanics'
    | 'syntax'
    | 'incomplete_answer';
  message: string;
  penalty: number;
  suggestion?: string;
}

export interface QuestionGateResult {
  passed: boolean;
  reason: string | null;
  wordCount: number;
  questionKind: 'wh' | 'yes_no' | 'subject' | 'invalid';
  hasQuestionSyntax: boolean;
  hasTrailingQuestionMark: boolean;
  entropy: number;
  duplicateRatio: number;
}

export interface TopicRelevanceResult {
  score: number; // 0..100
  coreHits: string[];
  contextHits: string[];
  contentWordCount: number;
  depthRatio: number; // 0..1
  onTopic: boolean;
}

export interface WritingAuditResult {
  score: number; // 0..100
  grammarScore: number; // 0..100
  spellingScore: number; // 0..100
  mechanicsScore: number; // 0..100
  typeTokenRatio: number; // 0..1
  grammarIssues: GrammarIssue[];
  issues: string[];
  misspelledWords: string[];
  spellingFixes: SpellingFix[];
  collocationFixes: CollocationIssue[];
  correctedTokens: string[];
  correctedText: string;
  suggestedFix: string | null;
  suggestedUpgrade: string | null;
}

export interface AcousticMetricsInput {
  durationSec: number;
  activeSpeechSec: number; // Trimmed speech span (first speech frame -> last speech frame)
  voicedSec: number;
  longPauseCount: number; // Internal pauses > 650ms
  pauseRatio: number; // 0..1 internal silence share
  avgRmsDbfs: number;
  peakRms: number;
  estimatedSyllables: number; // Syllable nuclei count from 300-3000Hz energy peaks
  pitchF0Samples: number[]; // Autocorrelation F0 Hz contour samples during voiced frames
}

export interface ProsodyResult {
  score: number; // 0..100
  startF0Hz: number;
  endF0Hz: number;
  pitchVarianceRatio: number;
  risingEnding: boolean;
  label: 'Natural' | 'Rising' | 'Flat' | 'No Pitch';
}

export interface AcousticAuditResult {
  score: number; // 0..100
  wpm: number;
  paceScore: number; // 0..100
  fluencyScore: number; // 0..100
  voicedRatio: number; // 0..1
  clarityScore: number; // 0..100
  pausePenalty: number; // 0..25
  longPauseCount?: number; // Real internal hesitation pauses (>=850ms)
  prosody: ProsodyResult;
  paceLabel: 'Slow' | 'Steady' | 'Natural & Confident' | 'Brisk' | 'Fast' | 'No Speech';
  paceHint: string;
}

export interface FeedbackItem {
  kind: 'grammar' | 'collocation' | 'repair' | 'pronunciation' | 'topic' | 'pace' | 'praise';
  title: string;
  detail: string;
}

export type SpeechScoringMode = 'gemini_audio' | 'text_only' | 'stt_dsp' | 'acoustic_only';

export type CappedReason =
  | 'empty_turn'
  | 'non_speech'
  | 'low_speaking'
  | 'voice_mismatch'
  | 'low_task'
  | 'error_density'
  | 'ql_broken'
  | 'ql_closed'
  | 'challenge_miss'
  | 'no_audio';

export type QuestionSourceKind = 'player' | 'backup';
export type QuestionQualityTag = 'valid' | 'weak' | 'backup';

export interface AskerAuditResult {
  overallScore: number; // 0..100
  topic: TopicRelevanceResult;
  gate: QuestionGateResult;
  writing: WritingAuditResult;
  voiceMatchPct: number; // 0..100
  alignments: WordAlignment[];
  wordDiffs: WordDiffItem[];
  extraSpokenWords?: string[];
  crossModalRepairs: CrossModalRepair[];
  acoustic: AcousticAuditResult;
  speechMode: SpeechScoringMode;
  timeBonus: number; // 0..8
  transcriptUsed: string;
  feedbackItems: FeedbackItem[];
  tip: string;
  engine?: string;
  coherenceProbability?: number;
  qualityLevel?: 1 | 2 | 3 | 4;
  cappedReason?: CappedReason | null;
  timedOut?: boolean;
  unsafe?: boolean;
  questionReplaced?: boolean;
  sharedByOwner?: boolean;
  pronunciationWords?: string[];
  challengeOutcome?: ChallengeOutcome | null;
  turnSkills?: { failedSkills: string[]; passedSkills: string[] };
}

export interface AnswerAuditResult {
  overallScore: number; // 0..100
  qaMatchScore: number; // 0..100 (Question-Answer type alignment)
  qaTypeLabel: string; // e.g. 'Reason (Why)', 'Time (When)', 'Frequency', 'Yes/No', 'Choice'
  qaNote: string;
  noveltyRatio?: number; // 0..1 fresh content word ratio (Anti-Echo Gate)
  expectedIntent?: string;
  expectedTense?: string;
  tenseMismatch?: boolean;
  isQuestionError?: boolean;
  topic: TopicRelevanceResult;
  writing: WritingAuditResult;
  voiceMatchPct: number; // 0..100
  alignments: WordAlignment[];
  wordDiffs: WordDiffItem[];
  extraSpokenWords?: string[];
  acoustic: AcousticAuditResult;
  speechMode: SpeechScoringMode;
  timeBonus: number; // 0..8
  transcriptUsed: string;
  feedbackItems: FeedbackItem[];
  tip: string;
  engine?: string;
  coherenceProbability?: number;
  qualityLevel?: 1 | 2 | 3 | 4;
  cappedReason?: CappedReason | null;
  timedOut?: boolean;
  unsafe?: boolean;
  questionReplaced?: boolean;
  sharedByOwner?: boolean;
  pronunciationWords?: string[];
  challengeOutcome?: ChallengeOutcome | null;
  turnSkills?: { failedSkills: string[]; passedSkills: string[] };
}

export interface VoxRoundScore {
  round: number;
  topicId?: string;
  topicTitle: string;
  askerUserId: string;
  answererUserId: string;
  askerScore: number;
  answererScore: number;
  askerAccuracy?: number;
  answererAccuracy?: number;
  askerWriteScore?: number;
  askerSpeakScore?: number;
  askerTaskScore?: number;
  askerFluencyScore?: number;
  answererWriteScore?: number;
  answererSpeakScore?: number;
  answererTaskScore?: number;
  answererFluencyScore?: number;
  askerWpm?: number;
  answererWpm?: number;
  askerSkills?: { failedSkills: string[]; passedSkills: string[] };
  answererSkills?: { failedSkills: string[]; passedSkills: string[] };
  challengeId?: string;
  challengeTier?: number;
  challengeClearedCount?: number;
  challengeCoinMultiplier?: number;
  askerChallengeMult?: number;
  answererChallengeMult?: number;
  askerTimedOut?: boolean;
  answererTimedOut?: boolean;
  askerSpeechMode?: SpeechScoringMode;
  answererSpeechMode?: SpeechScoringMode;
  askerNonSpeech?: boolean;
  answererNonSpeech?: boolean;
  askerUnsafe?: boolean;
  answererUnsafe?: boolean;
  questionSource?: QuestionSourceKind;
  voidForIrt?: boolean;
  questionText: string;
  answerText: string;
}

export interface VoxSyncTypingPacket {
  t: 'vox_typing';
  round: number;
  role?: 'asker' | 'answerer';
  text: string;
  wordCount: number;
  locked: boolean;
  pasteBlocked?: boolean;
  ts: number;
}

export interface VoxSyncPhasePacket {
  t: 'vox_phase';
  round: number;
  phase: VoxPhase;
  topicId: string;
  askerUserId: string;
  answererUserId?: string;
  activeUserId?: string | null;
  matchEpoch?: number;
  questionText?: string;
  answerText?: string;
  roundStartedAt?: number;
  phaseEndsAt: number;
  roundScore?: VoxRoundScore | null;
  ts: number;
}

export interface VoxSyncSpeakPacket {
  t: 'vox_speak';
  round: number;
  role?: 'asker' | 'answerer';
  recording: boolean;
  previewTranscript: string;
  liveLevel: number;
  elapsedSec: number;
  ts: number;
}

export interface VoxSyncVerdictPacket {
  t: 'vox_verdict';
  round: number;
  questionText: string;
  verdict: AskerAuditResult;
  ts: number;
}

export interface VoxSyncAnswerVerdictPacket {
  t: 'vox_answer_verdict';
  round: number;
  answerText: string;
  verdict: AnswerAuditResult;
  ts: number;
}

export interface VoxSyncPrivacyPacket {
  t: 'vox_privacy';
  round: number;
  role: 'asker' | 'answerer';
  shared: boolean;
  ts: number;
}

export type VoxSyncPacket =
  | VoxSyncTypingPacket
  | VoxSyncPhasePacket
  | VoxSyncSpeakPacket
  | VoxSyncVerdictPacket
  | VoxSyncAnswerVerdictPacket
  | VoxSyncPrivacyPacket;
