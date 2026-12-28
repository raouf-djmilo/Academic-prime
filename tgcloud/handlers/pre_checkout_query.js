// Telegram Stars (XTR) Pre-Checkout Query Handler (tgcloud/handlers/pre_checkout_query.js)
// Strictly verifies order existence, ownership, pending status, currency === 'XTR', and exact Stars price.
import { api, db } from 'sdk';
import { validatePreCheckoutOrder } from '../lib/ticketWallet.js';

export default async function (preCheckoutQuery) {
  if (!preCheckoutQuery || !preCheckoutQuery.id) return;
  try {
    const check = await validatePreCheckoutOrder(db, preCheckoutQuery);
    if (check.ok) {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: preCheckoutQuery.id,
        ok: true,
      });
    } else {
      await api.answerPreCheckoutQuery({
        pre_checkout_query_id: preCheckoutQuery.id,
        ok: false,
        error_message: check.errorMessage || 'Order could not be verified.',
      });
    }
  } catch (err) {
    console.error('pre_checkout_query_error', err);
    await api
      .answerPreCheckoutQuery({
        pre_checkout_query_id: preCheckoutQuery.id,
        ok: false,
        error_message: 'Temporary verification error — please try again.',
      })
      .catch(() => {});
  }
}
