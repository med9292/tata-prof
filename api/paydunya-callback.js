// POST /api/paydunya-callback  (notification IPN de PayDunya)
// PayDunya envoie les données en formulaire (invoice_token, hash, ...).
// Sécurité, dans l'ordre :
//   1. vérification de la signature SHA512(masterKey + invoice_token) ;
//   2. redemande du statut réel à PayDunya (source de vérité) ;
//   3. contrôle du montant et de la commande liée (custom_data.order_id,
//      sinon payment_reference = token de facture) ;
//   4. crédit via confirm_course_purchase (service_role, idempotent) :
//      un même paiement ne peut jamais ajouter les crédits deux fois.
// Aucune session élève n'est requise : c'est PayDunya qui appelle.
const { PROVIDER, paydunyaConfig, confirmCheckout, verifyIpnHash } = require('./_paydunya');

const json = (res, status, body) => res.status(status).json(body);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function serviceHeaders() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  return {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json'
  };
}

async function findOrderByReference(reference) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/course_orders?payment_reference=eq.${encodeURIComponent(reference)}&select=id,status,amount_fcfa`, {
    headers: serviceHeaders(),
    signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) throw new Error('order_lookup_failed');
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

async function findOrderById(id) {
  const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/course_orders?id=eq.${encodeURIComponent(id)}&select=id,status,amount_fcfa,payment_reference`, {
    headers: serviceHeaders(),
    signal: AbortSignal.timeout(10000)
  });
  if (!r.ok) throw new Error('order_lookup_failed');
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) ? rows[0] || null : null;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) return json(res, 503, { error: 'payment_not_configured' });
  if (!paydunyaConfig().ready) return json(res, 503, { error: 'payment_not_configured' });

  const fields = req.body && typeof req.body === 'object' ? req.body : {};
  const invoiceToken = String(fields.invoice_token || fields.token || '');
  if (!invoiceToken) return json(res, 400, { error: 'invoice_token_missing' });
  if (!verifyIpnHash(fields)) {
    console.error('paydunya_ipn_bad_signature');
    return json(res, 401, { error: 'invalid_signature' });
  }

  // Source de vérité : statut réel côté PayDunya.
  let confirmed;
  try {
    confirmed = await confirmCheckout(invoiceToken);
  } catch (error) {
    console.error('paydunya_confirm_failed', error.message);
    return json(res, 502, { error: 'paydunya_unavailable' });
  }
  if (String(confirmed?.status || '').toLowerCase() !== 'completed') {
    return json(res, 200, { ok: true, ignored: String(confirmed?.status || 'unknown') });
  }

  // Retrouver la commande : d'abord via custom_data.order_id transmis à la
  // création de la facture, sinon via la référence PayDunya mémorisée.
  let order = null;
  const customOrderId = String(confirmed?.custom_data?.order_id || '');
  try {
    if (UUID_RE.test(customOrderId)) order = await findOrderById(customOrderId);
    if (!order) order = await findOrderByReference(invoiceToken);
  } catch (error) {
    console.error('paydunya_order_lookup_failed', error.message);
    return json(res, 502, { error: 'order_lookup_failed' });
  }
  if (!order) return json(res, 404, { error: 'order_not_found' });

  // Le montant confirmé par PayDunya doit correspondre à la commande.
  const confirmedAmount = Number(confirmed?.invoice?.total_amount ?? confirmed?.total_amount ?? NaN);
  if (Number.isFinite(confirmedAmount) && confirmedAmount !== Number(order.amount_fcfa)) {
    console.error('paydunya_amount_mismatch', confirmedAmount, order.amount_fcfa);
    return json(res, 409, { error: 'amount_mismatch' });
  }

  // Crédit idempotent (service_role) : la fonction SQL refuse le double
  // crédit et lève une erreur si la référence ne correspond pas.
  let rpc;
  try {
    rpc = await fetch(`${process.env.SUPABASE_URL}/rest/v1/rpc/confirm_course_purchase`, {
      method: 'POST',
      headers: serviceHeaders(),
      body: JSON.stringify({
        p_order_id: order.id,
        p_payment_provider: PROVIDER,
        p_payment_reference: invoiceToken
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (error) {
    console.error('paydunya_credit_failed', error.name);
    return json(res, 502, { error: 'credit_failed' });
  }
  if (!rpc.ok) {
    const detail = await rpc.text().catch(() => '');
    console.error('paydunya_credit_failed', rpc.status, detail.slice(0, 200));
    return json(res, 502, { error: 'credit_failed' });
  }
  const result = await rpc.json().catch(() => ({}));
  return json(res, 200, {
    ok: true,
    paid: true,
    already_confirmed: Boolean(result?.already_confirmed),
    credits_added: result?.credits_added ?? null,
    credits_remaining: result?.credits_remaining ?? null
  });
};
