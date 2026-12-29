// Compatibility re-export for legacy callers (backed by Vox Duel v2 300-Topic Schema Map)
export {
  TOPIC_DOMAINS_300 as TOPIC_DOMAINS_500,
  TOPIC_INDEX_300 as TOPIC_INDEX_500,
  TOPIC_BETA_MAP,
  getTopicBeta,
  getTopicMeta,
} from './topicIndex300.js';
