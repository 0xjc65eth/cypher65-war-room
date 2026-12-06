# Baseline de frota — diagnóstico, sem teto

Isto não declara capacidade de produto, SLO, nem produção pronta.

## Sem poll

scripts/measure_fleet_scale.py does not import app.py and does not start workers. Its p95 is not a poll-on baseline.

Evidência já registrada (`docs/evidence/fleet-scale-606/run-3.json`), não remedida neste processo:

| devices | modo | n | p95 ms |
| --- | --- | --- | --- |
| 100 | fresh | 25 | 183.591541 |
| 100 | stale | 25 | 282.093292 |
| 100 | mixed | 25 | 143.44925 |
| 500 | fresh | 25 | 1126.159459 |
| 500 | stale | 25 | 604.171542 |
| 500 | mixed | 25 | 601.406625 |

Repetição nesta máquina, só modo fresh, amostra curta. Ela não substitui a evidência registrada (n=25, três modos):

| devices | modo | n | p95 ms |
| --- | --- | --- | --- |
| 100 | fresh | 5 | 4.144542 |
| 500 | fresh | 5 | 15.503208 |

## Com poll

Poll-on timings for 100 and 500 synthetic agent-managed devices. Not comparable as a replacement for the poll-off summary p95. Not a product ceiling.

| devices | n | p50 ms | p95 ms | p99 ms | sockets |
| --- | --- | --- | --- | --- | --- |
| 100 | 5 | 1.735042 | 3.086375 | 3.086375 | 0 |
| 500 | 5 | 3.860042 | 3.96625 | 3.96625 | 0 |

## Suíte

`pytest tests/ -q --cov-fail-under=80` neste ramo, depois do rebase sobre origin/master: 5258 passed, 1 skipped, cobertura 86.57%. Não é teto de produto.
