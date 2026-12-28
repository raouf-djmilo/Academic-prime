// POST /api/createStarsInvoice — Creates an official Telegram Stars (XTR) invoice link
import { db } from 'sdk';
import { requireAuthUser } from '../lib/profileSync.js';
import { createStarsOrderInvoice } from '../lib/ticketWallet.js';

export default async function (input = {}, ctx) {
  const auth = requireAuthUser(ctx);
  return createStarsOrderInvoice(db, auth.telegramId, input.sku, Date.now());
}
