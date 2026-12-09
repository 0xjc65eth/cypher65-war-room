// Dados de teste apenas. Formato de fleet_summary em axe_fleet/routes.py
// (GET /api/axe-fleet/summary). Padrão: frota vazia (nada inventado); os
// specs de eventos trocam por uma frota de teste via net.override.
export default {
  '/api/axe-fleet/summary': { total_devices: 0, online: 0, warning: 0, offline: 0, devices: [] },
};
