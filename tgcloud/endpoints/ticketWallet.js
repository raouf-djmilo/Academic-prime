// POST /api/ticketWallet — Unified Ticket Wallet, Daily Tasks, Free Taste Loop & S2S Ad Claim endpoint
import { handleTicketWalletRequest } from '../lib/ticketWallet.js';

export default async function (input = {}, ctx) {
  return handleTicketWalletRequest(ctx, input);
}
