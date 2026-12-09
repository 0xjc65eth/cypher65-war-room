// Dados de teste apenas (Carteira, E2E v3). Formato copiado da rota Flask real:
// app.py api_license_status (/api/license-status) sobre
// services/licensing.py license_status (modo licenciado, pedido sem chave).
// payment_btc_address fica vazio de propósito: nenhum endereço real em fixture.
export default {
  '/api/license-status': {
    mode: 'licensed',
    tier: 'free',
    pro: false,
    premium: false,
    license_state: 'license_required',
    access_source: null,
    expires_at: null,
    key_valid: false,
    features: {},
    upgrade: { plan: 'PRO', price_usd_month: 9 },
    payments: null,
    ai_configured: false,
    payment_plans: { pro: false, premium: false },
    btcpay: false,
    webln: false,
    safety_policy: {},
    btcpay_credentials_configured: false,
    btcpay_reconciliation_verified: false,
    payment_btc_address: '',
    checkout_state: 'unavailable',
    payment_state: 'checkout_unavailable',
    checkout_unavailable_reason: 'deployment_policy_disabled',
  },
};
