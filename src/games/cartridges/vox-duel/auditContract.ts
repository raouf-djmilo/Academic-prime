// Unified Turn Audit Contract (Revision 25B — Rust Axum Ready)
// Both Asker and Answerer turns pass through this single JSON-serializable contract.
// In Stage 2, swap the body of auditTurnAsync() to call services/audit-engine/ (Rust Axum)
// over HMAC without changing ANY React UI component!
import { computeAnswerAudit } from './answerAudit';
import { evaluateQuestionGate, tokenizeWords } from './grammarAudit';
import { computeAskerAudit } from './speechScoring';
import { detectQuestionIntent } from './answerAudit';
import { registerPackTopics } from './topicDeck';
import { callServerlessEndpoint, isTelegramServerlessLive } from '../../../services/tgServerless';
import type {
  AcousticMetricsInput,
  AnswerAuditResult,
  AskerAuditResult,
  TopicCard,
} from './types';

export type TurnRole = 'asker' | 'answerer';

export type TaskKind =
  | 'open'
  | 'tense_past'
  | 'tense_present'
  | 'tense_future'
  | 'present_continuous'
  | 'conditional_would'
  | 'negative_question'
  | 'must_include'
  | 'taboo_forbid';

export interface TaskSpec {
  kind: TaskKind;
  label: string;
  targetTense?: 'past_simple' | 'present_simple' | 'present_cont' | 'future';
  mustInclude?: string[];
  tabooWords?: string[];
  maxWriteSec?: number;
  maxSpeakSec?: number;
}

export interface TurnAuditAst {
  role: TurnRole;
  questionType?: 'wh_question' | 'yes_no' | 'invalid' | null;
  intentLabel?: string | null;
  auxiliary?: string | null;
  polarity: 'affirmative' | 'negative';
  detectedTense: string;
  contentLemmas: string[];
}

export interface TurnAuditFix {
  category: 'pos' | 'grammar' | 'spelling' | 'collocation' | 'mechanics' | 'alignment' | 'topic' | 'incomplete_answer' | 'syntax';
  source?: string;
  wrong: string;
  fix: string;
  message: string;
  penalty?: number;
}

export interface TurnAuditRequest {
  contractVersion: '1.0';
  lang: 'en' | 'fr' | 'es';
  role: TurnRole;
  topic: TopicCard;
  taskSpec?: TaskSpec;
  questionContext?: string;
  writtenText: string;
  spokenText: string;
  acoustics: AcousticMetricsInput;
  writeRemainingSec: number;
  writeTotalSec: number;
}

export interface TurnAuditResponse {
  contractVersion: '1.0';
  engine: 'local-v3' | 'local-v4-worker' | 'rust-axum';
  role: TurnRole;
  overallScore: number;
  ast: TurnAuditAst;
  topicScore: number;
  coherenceScore?: number;
  coherenceProbability?: number;
  taskPassed: boolean;
  taskNote: string | null;
  qaMatchScore?: number;
  writeScore: number;
  speakScore: number;
  voiceMatchPct: number;
  paceWpm: number;
  paceLabel: string;
  fixes: TurnAuditFix[];
  suggestedUpgrade: string | null;
  telemetry?: {
    engineVersion: string;
    stagesMs: {
      spell: number;
      ast: number;
      grammar: number;
      coherence: number;
      topic: number;
      task: number;
      speech: number;
      totalMs: number;
    };
    totalMs: number;
  };
  rawAskerAudit?: AskerAuditResult;
  rawAnswerAudit?: AnswerAuditResult;
}

function buildQuickAst(role: TurnRole, text: string, questionContext?: string): TurnAuditAst {
  const tokens = tokenizeWords(text);
  const lower = String(text || '').toLowerCase();
  const auxMatch = /\b(do|does|did|is|are|was|were|have|has|had|will|would|can|could|should)\b/.exec(lower);
  const isNeg = /\b(not|n't|never|dont|didnt|doesnt|wont|cant)\b/.test(lower);

  let detectedTense = 'present_simple';
  if (/\b(did|was|were|yesterday|last\s+\w+|ago)\b/.test(lower)) detectedTense = 'past_simple';
  else if (/\b(will|going\s+to|tomorrow|next\s+\w+)\b/.test(lower)) detectedTense = 'future';
  else if (/\bwould\b/.test(lower)) detectedTense = 'conditional';
  else if (/\b(am|is|are)\s+[a-z]+ing\b/.test(lower)) detectedTense = 'present_cont';

  const contentLemmas = tokens.filter((t) => t.length >= 4);
  if (role === 'asker') {
    const gate = evaluateQuestionGate(text);
    return {
      role,
      questionType:
        gate.questionKind === 'wh' ? 'wh_question' : gate.questionKind === 'yes_no' ? 'yes_no' : 'invalid',
      intentLabel: detectQuestionIntent(text).label,
      auxiliary: auxMatch?.[1] || null,
      polarity: isNeg ? 'negative' : 'affirmative',
      detectedTense,
      contentLemmas,
    };
  }

  return {
    role,
    questionType: null,
    intentLabel: questionContext ? detectQuestionIntent(questionContext).label : null,
    auxiliary: auxMatch?.[1] || null,
    polarity: isNeg ? 'negative' : 'affirmative',
    detectedTense,
    contentLemmas,
  };
}

function evaluateTaskConstraint(
  taskSpec: TaskSpec | undefined,
  ast: TurnAuditAst,
  rawText: string
): { passed: boolean; note: string | null } {
  if (!taskSpec || taskSpec.kind === 'open') return { passed: true, note: null };
  const lower = rawText.toLowerCase();

  switch (taskSpec.kind) {
    case 'tense_past':
      return ast.detectedTense === 'past_simple'
        ? { passed: true, note: 'Past tense task met.' }
        : { passed: false, note: 'Use past tense (did / was / were / yesterday).' };
    case 'tense_future':
      return ast.detectedTense === 'future'
        ? { passed: true, note: 'Future tense task met.' }
        : { passed: false, note: 'Use future tense (will / going to).' };
    case 'present_continuous':
      return ast.detectedTense === 'present_cont'
        ? { passed: true, note: 'Present continuous task met.' }
        : { passed: false, note: 'Use am/is/are + verb-ing.' };
    case 'conditional_would':
      return /\bwould\b/.test(lower)
        ? { passed: true, note: 'Conditional task met.' }
        : { passed: false, note: 'Include "would" in your question.' };
    case 'negative_question':
      return ast.polarity === 'negative'
        ? { passed: true, note: 'Negative question task met.' }
        : { passed: false, note: 'Make the question negative (don\'t / didn\'t / won\'t).' };
    case 'must_include': {
      const missing = (taskSpec.mustInclude || []).filter((w) => !lower.includes(w.toLowerCase()));
      return missing.length === 0
        ? { passed: true, note: 'Required word included.' }
        : { passed: false, note: `Include required word: "${missing[0]}".` };
    }
    case 'taboo_forbid': {
      const used = (taskSpec.tabooWords || []).find((w) =>
        new RegExp(`\\b${w.replace(/[^a-z]/gi, '')}\\b`, 'i').test(lower)
      );
      return used
        ? { passed: false, note: `Avoid taboo word: "${used}".` }
        : { passed: true, note: 'Taboo rule respected.' };
    }
    default:
      return { passed: true, note: null };
  }
}

export function auditTurn(req: TurnAuditRequest): TurnAuditResponse {
  const ast = buildQuickAst(req.role, req.writtenText, req.questionContext);
  const taskCheck = evaluateTaskConstraint(req.taskSpec, ast, req.writtenText);

  if (req.role === 'asker') {
    const res = computeAskerAudit({
      questionText: req.writtenText,
      topic: req.topic,
      spokenTranscript: req.spokenText,
      acousticMetrics: req.acoustics,
      writeRemainingSec: req.writeRemainingSec,
      writeTotalSec: req.writeTotalSec,
    });
    const fixes: TurnAuditFix[] = [
      ...res.writing.spellingFixes.map((sf) => ({
        category: 'spelling' as const,
        wrong: sf.wrote,
        fix: sf.fix,
        message: `${sf.wrote} -> ${sf.fix}`,
      })),
      ...res.writing.collocationFixes.map((cf) => ({
        category: 'collocation' as const,
        wrong: cf.wrong,
        fix: cf.fix,
        message: cf.message,
      })),
      ...res.writing.grammarIssues
        .filter((gi) => gi.code === 'pos_verb_slot' && gi.suggestion?.includes('->'))
        .map((gi) => {
          const [wrong, fix] = gi.suggestion!.split('->').map((s) => s.trim());
          return { category: 'pos' as const, wrong, fix, message: gi.message };
        }),
    ];
    return {
      contractVersion: '1.0',
      engine: 'local-v3',
      role: 'asker',
      overallScore: res.overallScore,
      ast,
      topicScore: res.topic.score,
      taskPassed: taskCheck.passed,
      taskNote: taskCheck.note,
      writeScore: res.writing.score,
      speakScore: Math.round(0.62 * res.voiceMatchPct + 0.38 * res.acoustic.score),
      voiceMatchPct: res.voiceMatchPct,
      paceWpm: res.acoustic.wpm,
      paceLabel: res.acoustic.paceLabel,
      fixes,
      suggestedUpgrade: res.writing.suggestedUpgrade,
      rawAskerAudit: res,
    };
  }

  const res = computeAnswerAudit({
    questionText: req.questionContext || '',
    answerText: req.writtenText,
    topic: req.topic,
    spokenTranscript: req.spokenText,
    acousticMetrics: req.acoustics,
    writeRemainingSec: req.writeRemainingSec,
    writeTotalSec: req.writeTotalSec,
  });
  const fixes: TurnAuditFix[] = [
    ...res.writing.spellingFixes.map((sf) => ({
      category: 'spelling' as const,
      wrong: sf.wrote,
      fix: sf.fix,
      message: `${sf.wrote} -> ${sf.fix}`,
    })),
    ...res.writing.collocationFixes.map((cf) => ({
      category: 'collocation' as const,
      wrong: cf.wrong,
      fix: cf.fix,
      message: cf.message,
    })),
    ...res.writing.grammarIssues
      .filter((gi) => gi.code === 'pos_verb_slot' && gi.suggestion?.includes('->'))
      .map((gi) => {
        const [wrong, fix] = gi.suggestion!.split('->').map((s) => s.trim());
        return { category: 'pos' as const, wrong, fix, message: gi.message };
      }),
  ];

  return {
    contractVersion: '1.0',
    engine: 'local-v3',
    role: 'answerer',
    overallScore: res.overallScore,
    ast,
    topicScore: res.topic.score,
    taskPassed: taskCheck.passed,
    taskNote: taskCheck.note,
    qaMatchScore: res.qaMatchScore,
    writeScore: res.writing.score,
    speakScore: Math.round(0.62 * res.voiceMatchPct + 0.38 * res.acoustic.score),
    voiceMatchPct: res.voiceMatchPct,
    paceWpm: res.acoustic.wpm,
    paceLabel: res.acoustic.paceLabel,
    fixes,
    suggestedUpgrade: res.writing.suggestedUpgrade,
    rawAnswerAudit: res,
  };
}

// Lazy singleton Web Worker client (Path 2: zero server hosting, 120 FPS off-main-thread)
let _auditWorker: Worker | null = null;
let _workerDisabled = false;
let _workerReqSeq = 1;
const _workerPending = new Map<
  number,
  { resolve: (res: TurnAuditResponse | null) => void; timer: number }
>();

function getOrCreateAuditWorker(): Worker | null {
  if (_workerDisabled || typeof Worker === 'undefined') return null;
  if (_auditWorker) return _auditWorker;
  try {
    const w = new Worker(new URL('./worker/auditWorker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (
      ev: MessageEvent<{
        id: number;
        type?: string;
        ok: boolean;
        result?: TurnAuditResponse;
        topicMeta?: Array<{
          id: string;
          title: string;
          category: string;
          beta: number;
          cefr: 'A2' | 'B1' | 'B2' | 'C1';
          hlrFocus: string[];
          hint: string;
        }>;
      }>
    ) => {
      if (ev.data.type === 'warm' && ev.data.ok && Array.isArray(ev.data.topicMeta)) {
        registerPackTopics(ev.data.topicMeta);
        return;
      }
      const entry = _workerPending.get(ev.data.id);
      if (!entry) return;
      _workerPending.delete(ev.data.id);
      window.clearTimeout(entry.timer);
      entry.resolve(ev.data.ok && ev.data.result ? ev.data.result : null);
    };
    w.onerror = () => {
      _workerDisabled = true;
      for (const [, entry] of _workerPending) {
        window.clearTimeout(entry.timer);
        entry.resolve(null);
      }
      _workerPending.clear();
    };
    _auditWorker = w;
    return w;
  } catch {
    _workerDisabled = true;
    return null;
  }
}

let _workerWarmed = false;

export function warmVoxAuditWorker(): void {
  if (_workerWarmed || typeof window === 'undefined') return;
  const worker = getOrCreateAuditWorker();
  if (!worker) return;
  _workerWarmed = true;
  const id = _workerReqSeq++;
  worker.postMessage({ id, type: 'warm' });
}

// Single async entry point:
//   1) On-Device Web Worker v4 (VOX1 binary pack + POS-Trigram + 256-bit SimHash + F_fluency)
//   2) Optional tgcloud Rust Axum proxy (when explicitly enabled in live server)
//   3) Instant synchronous local JS v3 fallback
export async function auditTurnAsync(req: TurnAuditRequest): Promise<TurnAuditResponse> {
  const localBaseline = () => auditTurn(req);

  const worker = getOrCreateAuditWorker();
  if (worker) {
    const id = _workerReqSeq++;
    const workerResult = await new Promise<TurnAuditResponse | null>((resolve) => {
      const timer = window.setTimeout(() => {
        _workerPending.delete(id);
        resolve(null);
      }, 1500);
      _workerPending.set(id, { resolve, timer });
      worker.postMessage({ id, type: 'audit', req });
    });
    if (workerResult) {
      const base = localBaseline();
      return {
        ...base,
        ...workerResult,
        rawAskerAudit: base.rawAskerAudit,
        rawAnswerAudit: base.rawAnswerAudit,
      };
    }
  }

  if (isTelegramServerlessLive()) {
    try {
      const res = await Promise.race([
        callServerlessEndpoint<{ ok: boolean; fallback?: boolean; result?: TurnAuditResponse }>(
          'auditVoxTurn',
          req as unknown as Record<string, unknown>
        ),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1200)),
      ]);
      if (res && res.source === 'tgcloud' && res.data?.ok && res.data.result?.engine === 'rust-axum') {
        const base = localBaseline();
        return {
          ...base,
          ...res.data.result,
          rawAskerAudit: base.rawAskerAudit,
          rawAnswerAudit: base.rawAnswerAudit,
        };
      }
    } catch {
      // Fall through cleanly to local JS v3
    }
  }

  return localBaseline();
}
