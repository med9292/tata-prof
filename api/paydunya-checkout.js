// POST /api/paydunya-checkout  { order_id }
// Authentifié (JWT élève). Crée la facture PayDunya liée à une commande
// déjà créée dans Supabase (course_orders, statut pending) et renvoie
// l'URL de la page de paiement hébergée PayDunya vers laquelle rediriger
// l'élève. Aucun crédit n'est ajouté ici : seul le callback IPN vérifié
// (/api/paydunya-callback) crédite le compteur.
const { paydunyaConfig, createCheckoutInvoice } = require('./_paydunya');

const json = (res, status, body) => res.status(status).json(body);
const bearer = req => (req.headers.authorization && /^Bearer\s+\S+/i.test(req.headers.authorization) ? req.headers.authorization : '');
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function requestOrigin(req) {
  const proto = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  return host ? `${proto}://${host}` : 'https://tata-prof.vercel.app';
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return json(res, 405, { error: 'method' });
  const authorization = bearer(req);
  if (!authorization || !process.env.SUPABASE_URL || !process.env.SUPABASE_PUBLISHABLE_KEY) return json(res, 401, { error: 'auth' });
  if (!paydunyaConfig().ready) return json(res, 503, { error: 'paydunya_not_configured' });

  let user;
  try {
    user = await fetch(`${process.env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization },
      signal: AbortSignal.timeout(10000)
    });
  } catch { return json(res, 401, { error: 'auth' }); }
  if (!user.ok) return json(res, 401, { error: 'auth' });
  const userData = await user.json().catch(() => ({}));
  const userId = userData?.id;
  if (!userId) return json(res, 401, { error: 'auth' });

  const orderId = String(req.body?.order_id || '');
  if (!UUID_RE.test(orderId)) return json(res, 400, { error: 'order_id_invalid' });

  // Lecture de la commande avec le JWT de l'élève : la RLS garantit qu'il
  // ne peut lire que ses propres commandes.
  let order;
  try {
    const r = await fetch(`${process.env.SUPABASE_URL}/rest/v1/course_orders?id=eq.${encodeURIComponent(orderId)}&select=id,courses_count,amount_fcfa,status,payment_reference`, {
      headers: { apikey: process.env.SUPABASE_PUBLISHABLE_KEY, Authorization: authorization },
      signal: AbortSignal.timeout(10000)
    });
    if (!r.ok) return json(res, 502, { error: 'order_lookup_failed' });
    const rows = await r.json().catch(() => []);
    order = Array.isArray(rows) ? rows[0] : null;
  } catch { return json(res, 502, { error: 'order_lookup_failed' }); }
  if (!order) return json(res, 404, { error: 'order_not_found' });
  if (order.status === 'paid') return json(res, 409, { error: 'order_already_paid' });
  if (order.status !== 'pending') return json(res, 409, { error: 'order_not_payable' });

  let invoice;
  try {
    invoice = await createCheckoutInvoice({
      orderId: order.id,
      amountFcfa: order.amount_fcfa,
      coursesCount: order.courses_count,
      baseUrl: requestOrigin(req)
    });
  } catch (error) {
    console.error('paydunya_checkout_failed', error.message, error.upstreamStatus || '', error.upstreamCode || '');
    return json(res, 502, { error: 'paydunya_unavailable' });
  }
  if (!invoice.redirectUrl) return json(res, 502, { error: 'paydunya_unavailable' });

  // Mémorise la référence PayDunya sur la commande (service_role) afin que
  // le callback puisse retrouver la commande depuis le token de facture.
  if (process.env.SUPABASE_SERVICE_ROLE_KEY) {
    try {
      await fetch(`${process.env.SUPABASE_URL}/rest/v1/course_orders?id=eq.${encodeURIComponent(order.id)}`, {
        method: 'PATCH',
        headers: {
          apikey: process.env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        },
        body: JSON.stringify({ payment_reference: invoice.token }),
        signal: AbortSignal.timeout(10000)
      });
    } catch (error) {
      console.error('paydunya_reference_save_failed', error.name);
    }
  }

  return json(res, 200, { redirect_url: invoice.redirectUrl, order_id: order.id });
};
