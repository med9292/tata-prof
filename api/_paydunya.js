// Intégration PayDunya (checkout hébergé) pour Tata Prof.
//
// Flux : l'application crée une commande Supabase (course_orders), puis ce
// serveur crée une facture PayDunya et redirige l'élève vers la page de
// paiement PayDunya (Wave / Orange Money / Mobile Money / carte bancaire,
// selon les opérateurs activés sur le compte marchand). PayDunya renvoie
// ensuite une notification IPN à /api/paydunya-callback, qui revérifie le
// statut auprès de PayDunya avant de créditer les crédits via la fonction
// SQL confirm_course_purchase (service_role uniquement, idempotente).
//
// Clés attendues en variables d'environnement Vercel (jamais côté client) :
//   PAYDUNYA_MASTER_KEY, PAYDUNYA_PRIVATE_KEY, PAYDUNYA_PUBLIC_KEY, PAYDUNYA_TOKEN
//   PAYDUNYA_MODE = 'test' (défaut) ou 'live'
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (crédit serveur)
const crypto = require('node:crypto');

const API_BASE = 'https://app.paydunya.com/api/v1';
const PROVIDER = 'paydunya';

function paydunyaConfig() {
  const masterKey = process.env.PAYDUNYA_MASTER_KEY || '';
  const privateKey = process.env.PAYDUNYA_PRIVATE_KEY || '';
  const token = process.env.PAYDUNYA_TOKEN || '';
  const publicKey = process.env.PAYDUNYA_PUBLIC_KEY || '';
  const mode = String(process.env.PAYDUNYA_MODE || 'test').trim().toLowerCase() === 'live' ? 'live' : 'test';
  return { masterKey, privateKey, token, publicKey, mode, ready: Boolean(masterKey && privateKey && token) };
}

function paydunyaHeaders(config) {
  return {
    'Content-Type': 'application/json',
    'PAYDUNYA-MASTER-KEY': config.masterKey,
    'PAYDUNYA-PRIVATE-KEY': config.privateKey,
    'PAYDUNYA-TOKEN': config.token
  };
}

// Crée une facture checkout PayDunya. `baseUrl` sert à construire les URLs
// de retour (callback IPN, retour élève, annulation).
async function createCheckoutInvoice({ orderId, amountFcfa, coursesCount, baseUrl, fetchImpl = fetch }) {
  const config = paydunyaConfig();
  if (!config.ready) throw new Error('paydunya_not_configured');
  const origin = String(baseUrl || '').replace(/\/+$/, '');
  const body = {
    invoice: {
      total_amount: Number(amountFcfa),
      description: `Tata Prof — ${coursesCount} crédit(s) de révision`,
      items: {
        item_0: {
          name: 'Crédit(s) de révision Tata Prof',
          quantity: Number(coursesCount),
          unit_price: String(300),
          total_price: String(Number(amountFcfa))
        }
      }
    },
    store: { name: 'Tata Prof' },
    custom_data: { order_id: String(orderId) },
    actions: {
      callback_url: `${origin}/api/paydunya-callback`,
      return_url: `${origin}/?paiement=retour&commande=${encodeURIComponent(String(orderId))}`,
      cancel_url: `${origin}/?paiement=annule&commande=${encodeURIComponent(String(orderId))}`
    }
  };
  const res = await fetchImpl(`${API_BASE}/checkout-invoice/create`, {
    method: 'POST',
    headers: paydunyaHeaders(config),
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || String(data.response_code || '') !== '00' || !data.token) {
    const err = new Error('paydunya_invoice_failed');
    err.upstreamStatus = res.status;
    err.upstreamCode = data.response_code || '';
    throw err;
  }
  return { token: String(data.token), redirectUrl: String(data.response_text || '') };
}

// Demande à PayDunya le statut réel d'une facture (source de vérité).
async function confirmCheckout(token, fetchImpl = fetch) {
  const config = paydunyaConfig();
  if (!config.ready) throw new Error('paydunya_not_configured');
  const res = await fetchImpl(`${API_BASE}/checkout-invoice/confirm/${encodeURIComponent(token)}`, {
    headers: paydunyaHeaders(config),
    signal: AbortSignal.timeout(20000)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error('paydunya_confirm_failed');
    err.upstreamStatus = res.status;
    throw err;
  }
  return data;
}

// Vérifie la signature d'une notification IPN PayDunya :
// hash = SHA512(masterKey + invoice_token), comparé en temps constant.
function verifyIpnHash(fields, masterKey = process.env.PAYDUNYA_MASTER_KEY || '') {
  const invoiceToken = String(fields?.invoice_token || '');
  const provided = String(fields?.hash || '').toLowerCase();
  if (!invoiceToken || !provided || !masterKey) return false;
  const expected = crypto.createHash('sha512').update(masterKey + invoiceToken).digest('hex');
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { API_BASE, PROVIDER, paydunyaConfig, createCheckoutInvoice, confirmCheckout, verifyIpnHash };
