// Backward-compatible re-export backed by Vox Duel v2 300-Topic Schema Map
export {
  TOPIC_DOMAINS_300 as TOPIC_DOMAINS_150,
  TOPIC_INDEX_300 as TOPIC_INDEX_150,
  TOPIC_DOMAINS_300,
  TOPIC_INDEX_300,
  TOPIC_META_MAP,
  TOPIC_BETA_MAP,
  BY_DOMAIN_LADDER,
  BY_LADDER,
  LEGACY_DOMAIN_MAP,
  normalizeTopicDomain,
  resolveDomainIndex,
  getPartitionPool,
  getTopicMeta,
  getTopicBeta,
} from './topicIndex300.js';
