import { handleAuditVoxTurn } from '../lib/auditClient.js';

export default async function (input, ctx) {
  return handleAuditVoxTurn(ctx, input);
}
