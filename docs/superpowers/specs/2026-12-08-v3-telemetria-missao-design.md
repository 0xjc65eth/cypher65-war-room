# v3 · Telemetria da frota ("controle de missão") — design curto

**Pedido:** "melhore o visual, e a telemetria como se fosse um painel da NASA".
O usuário escolheu a opção recomendada: um módulo novo no `/v3` (React), sem mexer no painel legado `/`.

## Intenção
O operador precisa ver a frota inteira de relance, saber qual máquina precisa de atenção e por quê, e
abrir o histórico de uma máquina. Isso vale tanto para quem tem 3 máquinas em casa quanto para quem tem 400.
O visual de "controle de missão" segue a linguagem que o spec v3 já define (instrumento de verdade:
grade densa, números monoespaçados com unidade, estado escrito em texto, idade em cada valor).
Não se trata de uma estética de filme.

## Abordagens consideradas
- **A (escolhida):** uma seção `equipamentos/telemetria` no v3, alimentada por `/api/axe-fleet/health`,
  `/api/axe-fleet/devices/<id>/chart-data` e `/api/alerts`. Usa só dados reais e não exige backend novo.
- B: reestilizar o painel legado. É descartável porque o v3 o substitui, e o legado já tem 50 fragmentos JS.
- C: um gráfico ao vivo via SSE. O SSE é desligado para contas nomeadas, e o polling de 15 s já basta.

## Desenho
1. **Cabeçalho de sinal:** relógio UTC e estado do enlace com a API. "SINAL ADQUIRIDO" significa que o
   último quadro chegou. "SINAL PERDIDO" significa que a última busca falhou; nesse caso o quadro
   anterior continua na tela, marcado como "última leitura". O cabeçalho também mostra a idade do quadro.
2. **Faixa da frota:** hashrate total, potência, eficiência (marcada CALC, porque é derivada), temperatura
   média, online/total, atenção e offline. Valor ausente aparece como "—" com o texto "sem valor", nunca 0.
3. **Matriz:** um quadrado por máquina, colorido pelo estado: OK, ATENÇÃO, OFFLINE e SEM DADOS
   (desatualizado ou nunca reportou). A legenda escreve a contagem em texto, e cada quadrado tem
   `aria-label` com nome e estado. Clicar seleciona a máquina.
4. **Tabela de canais:** as máquinas ordenadas por gravidade. Colunas: nome, estado/problemas, hashrate,
   temperatura, regulador, potência, J/TH (calc) e idade. Frotas grandes mostram 25 linhas e um botão
   "mostrar todas".
5. **Máquina selecionada:** três traços (hashrate, temperatura, potência) desenhados só com pontos reais.
   O traço quebra onde há buraco maior que 3× o intervalo mediano. Mostra mín/máx/último e o horário do
   último ponto.
6. **Registro de eventos:** alertas ativos da conta (`/api/alerts`), um por linha, no formato
   `HH:MM:SS UTC · CRIT · mensagem`.

## Antiobjetivos (do spec v3)
Ficam de fora: neon, brilho, vidro, gradientes, emoji, cartões com faixa colorida, números inventados,
interpolação que crie valores e qualquer promessa de lucro.

## Decisões que deixei ao construtor (minhas escolhas)
- A seção fica em segundo lugar em Equipamentos, logo depois de Frota, porque o teste exige `frota` primeiro.
- O polling é de 15 s, igual ao snapshot. O traço da máquina selecionada é buscado a cada 30 s.
- Os rótulos de problema reutilizam os do painel legado (`AXE_ISSUE_LABELS`).
