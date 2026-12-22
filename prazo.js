/* ─────────────────────────────────────────────────────────────────────────
   O PRAZO — quando o atraso comeca a contar, e quando ele PARA

   A REGRA: o atraso e do DEV ate ele entregar. Depois disso a demanda esta na
   mao do PM/PO, na etapa de validacao, e o tempo que ela passa ali nao e atraso
   de desenvolvimento — e tempo de validacao.

   O DEFEITO QUE ORIGINOU ISTO, com numero: AX-165 tinha prazo em 07/08, o dev
   entregou em 03/08 — QUATRO DIAS ANTES — e a validacao saiu em 12/08. O
   relatorio mostrava 5 dias de atraso para uma demanda entregue adiantada. Ao
   todo eram 10 demandas e 20 dias de atraso cobrados de quem entregou no prazo,
   inclusive tres que entregaram exatamente no dia combinado.

   O ATRASO NAO DESAPARECE, ELE CONGELA. Quem entregou depois do prazo continua
   atrasado, e o numero para de crescer no dia da entrega: AX-069 entregou 5 dias
   depois do combinado e vai continuar mostrando 5, hoje e no mes que vem. Zerar
   o atraso de quem entregou atrasado seria trocar um erro por outro.

   ISTO EXISTE PORQUE A REGRA ESTAVA EM QUATRO LUGARES E JA DISCORDAVA DE SI:
   `STATUS_ATRASO` era declarada em admin, gantt, dev e index, e SO o admin
   incluia 'validacao'. A mesma demanda aparecia atrasada no painel do PM e no
   prazo no quadro do dev. Nao ha como manter quatro copias de uma regra de
   negocio alinhadas — a saida e nao ter quatro.
   ───────────────────────────────────────────────────────────────────────── */
(function (raiz) {
  'use strict';

  /* AS ETAPAS EM QUE O ATRASO CORRE — aquelas em que a demanda esta com o time
     de desenvolvimento e ha compromisso assumido.

     `backlog` e `levantar_req` ficam fora: nada foi prometido ainda.
     `validacao` fica fora POR ESTA REGRA: o dev ja entregou.
     `concluido` e `negada` nao atrasam — o que houve ja esta registrado. */
  /* ═══ NENHUMA DAS DUAS VALIDACOES CONTA PARA VENCER ══════════════════════
   *
   * "Validacao da area e validacao PM/PO nao pode contar pra vencer."
   *
   * Nas duas a demanda esta esperando alguem que NAO e o dev. Cobrar prazo de
   * quem nao esta com a bola e cobrar a pessoa errada:
   *
   *   validacao       o dev entregou e o PM/PO analisa (regra do AX-165).
   *   validacao_area  o dev terminou e a AREA homologa. O que falta ali e a
   *                   resposta de quem pediu, e nao trabalho do dev.
   *
   * `validacao_area` CORRIA ATE AQUI, por uma decisao anterior cujo medo era
   * concreto: "uma demanda poderia morar meses na area sem nenhum atraso
   * aparecer". O medo continua legitimo — o que mudou foi existir resposta
   * melhor para ele. A etapa agora tem CONTADOR PROPRIO (`diasNaArea`) e
   * COBRANCA aos cinco dias (`homologacao.js`): a demora na area aparece como
   * demora na area, com o nome de quem precisa responder, em vez de virar
   * atraso no nome do dev que ja fez a parte dele.
   *
   * Medido ao fazer a troca: 10 das 15 na area estavam marcadas ATRASADAS, e
   * 24 das 74 em validacao PM/PO mostravam "vencida" no card.
   */
  var ETAPAS_QUE_CORREM = ['planning', 'planejado', 'em_andamento'];

  // Etapas em que o dev JA SAIU DE CENA. O atraso delas e medido pela entrega,
  // e nao pelo dia de hoje nem pela data da validacao.
  // A esteira de QA (22/12/2026): na Analise QA o dev ja entregou; o Teste de Release vem depois do PM/PO.
  var ETAPAS_APOS_O_DEV = ['analise_qa', 'validacao', 'release', 'teste_release', 'concluido'];

  /* AS ETAPAS QUE ATRAVESSAM A VIRADA DO MES — e uma pergunta DIFERENTE da do
     atraso, e por isso uma lista propria.
       "o atraso corre?"        -> nao, em validacao o dev ja entregou
       "atravessou sem concluir?" -> sim, ela continua aberta
     E DERIVADA de `ETAPAS_QUE_CORREM`, e nao escrita a mao: a parte comum das
     duas tem de andar junta. So a validacao e acrescentada, e so aqui.

     ACRESCENTAR `validacao` A LISTA DO ATRASO SERIA O DEFEITO AX-165 DE VOLTA:
     prazo 07/08, dev entregou 03/08 — quatro dias ANTES —, validacao saiu 12/08,
     e o relatorio mostrava 5 dias de atraso para quem entregou adiantado. Eram 10
     demandas e 20 dias cobrados de quem cumpriu o combinado. `ETAPAS_QUE_CORREM`
     nao muda. */
  /* AS DUAS VALIDACOES SAO ACRESCENTADAS AQUI, e nao herdadas da lista acima.
     Quando `validacao_area` saiu do atraso, ela saiu TAMBEM desta lista sem
     ninguem pedir — e as duas perguntas sao diferentes: uma demanda parada na
     area nao atrasa (o dev ja fez a parte dele), mas ATRAVESSA a virada do mes
     exatamente como qualquer outra aberta. Sem esta linha, 15 demandas sumiriam
     da conta de herdadas na virada. */
  var ETAPAS_QUE_HERDAM = ETAPAS_QUE_CORREM.concat(['analise_qa', 'validacao_area', 'validacao', 'release', 'teste_release']);

  /** O RELOGIO PARA NESTA ETAPA? — a pergunta que as telas faziam por conta.
   *
   *  `admin.html` e `dev.html` tinham CADA UM o seu `prazoNivel`, e nenhum dos
   *  dois consultava a lista acima: eles so pulavam concluida, negada e
   *  pausada. O efeito era o card dizer "vencida" para uma demanda que a regra
   *  do atraso ja considerava fora — duas respostas para a mesma pergunta, na
   *  mesma tela, e a mais visivel era a errada.
   *
   *  Agora as duas perguntam aqui. */
  function relogioParou(etapa) {
    return !ETAPAS_QUE_CORREM.includes(String(etapa || ''));
  }

  function iso(v) {
    return String(v == null ? '' : v).slice(0, 10);
  }
  function ehData(s) {
    return /^\d{4}-\d{2}-\d{2}$/.test(s);
  }

  /** A DATA EM QUE A RESPONSABILIDADE DO DEV TERMINOU.
   *
   *  `entregue_em` e gravado no instante em que a demanda entra em validacao —
   *  e por isso ele responde "quando o dev terminou" sem depender de o PM ter
   *  validado. Quando ele nao existe, a demanda nunca passou por validacao (foi
   *  concluida direto), e ai a conclusao E o fim do trabalho do dev.
   *
   *  Nao ha adivinhacao no caminho do meio: das 80 concluidas sem `entregue_em`,
   *  NENHUMA tem transicao para validacao no historico — e 73 delas ja estao
   *  marcadas como retroativas, fora de qualquer conta de prazo. */
  function fimDoDev(m) {
    var e = iso((m || {}).entregue_em);
    if (ehData(e)) return e;
    var c = iso((m || {}).concluido_em);
    return ehData(c) ? c : '';
  }

  /** DIAS JA PARADOS NA PAUSA CORRENTE, ate `ref`.
   *
   *  `pausa_dias` NAO entra aqui, e a razao e evitar contar duas vezes: quando
   *  alguem clica "Retomar", `aplicarRetomada` empurra a `entrega` E acumula os
   *  dias em `pausa_dias`. Os dias ja retomados, portanto, JA ESTAO dentro da
   *  data — somar `pausa_dias` de novo daria o dobro de folga.
   *
   *  O que falta e a pausa que ainda esta correndo, e e ela que esta aqui.
   *
   *  Dias de CALENDARIO, e nao uteis: e a mesma unidade que `aplicarRetomada` usa
   *  para empurrar a data, e duas unidades para a mesma coisa fariam o prazo
   *  derivado divergir do prazo gravado.                                       */
  function diasPausados(m, ref) {
    var p = iso((m || {}).pausado_em);
    var r = iso(ref);
    if (!ehData(p) || !ehData(r) || r <= p) return 0;
    var d = function (t) {
      var q = t.split('-');
      return Date.UTC(+q[0], +q[1] - 1, +q[2]);
    };
    return Math.round((d(r) - d(p)) / 86400000);
  }

  /** HA QUANTOS DIAS ESTA DEMANDA ESPERA A AREA.
   *
   *  O pedido foi "um contador de tempo (dias) que a demanda esta nessa etapa",
   *  e a conta mora aqui pelo mesmo motivo que `diasPausados`: duas telas
   *  mostram o numero (o painel do dev e o Kanban do Admin), e duas contas a mao
   *  divergiriam no primeiro fuso.
   *
   *  LE `validacao_area_em`, e nao o historico. O carimbo e do SERVIDOR, posto
   *  no instante em que o card entra na etapa — igual a `pausado_em`,
   *  `entregue_em` e `validado_em`. Deduzir do historico pareceria mais limpo e
   *  nao e: historico pode ter sido truncado, e uma demanda sem linha nenhuma
   *  devolveria "0 dias" para algo parado ha um mes.
   *
   *  Devolve `null` — e nao 0 — quando nao ha carimbo. Zero se le como "entrou
   *  hoje", e essa e a leitura errada para "nao sei quando entrou". */
  function diasNaArea(m, ref) {
    var e = iso((m || {}).validacao_area_em);
    if (!ehData(e)) return null;
    var r = iso(ref || hojeISO());
    if (!ehData(r) || r < e) return 0;
    var d = function (t) {
      var q = t.split('-');
      return Date.UTC(+q[0], +q[1] - 1, +q[2]);
    };
    return Math.round((d(r) - d(e)) / 86400000);
  }

  /* ═══ A AREA TEM PRAZO — e esgotado ele a demanda SEGUE ═════════════════════
   *
   * "Quando estiver em validacao da area, apos 5 dias uteis a demanda devera ir
   *  para validacao PM/PO."
   *
   * O contador ja existia (`diasNaArea`, logo acima) e so olhava. Ele nasceu do
   * pedido "preciso de um contador de tempo (dias) que a demanda esta nessa
   * etapa" — e um contador sem consequencia e o mesmo que nao ter contador: a
   * demanda fica na area ate alguem lembrar dela.
   *
   * DIAS UTEIS, E NAO CORRIDOS, e e por isso que esta e uma funcao nova em vez
   * de uma comparacao sobre `diasNaArea`. Cinco dias corridos a partir de uma
   * quinta-feira vencem na terca seguinte, dando a area TRES dias uteis para
   * responder; a partir de uma segunda, vencem no sabado, dando CINCO. O mesmo
   * prazo escrito valeria coisas diferentes conforme o dia da semana em que o
   * dev entregasse — e quem entrega nao escolhe isso.
   *
   * CONTA A PARTIR DO DIA SEGUINTE ao carimbo. O dia em que o card chega na area
   * ja esta correndo quando ele chega; conta-lo inteiro cobraria da area um dia
   * que ela recebeu pela metade.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * OS FERIADOS SAO OPCIONAIS, E QUEM PROMOVE E O SERVIDOR.
   *
   * A lista de feriados mora no `gantt.html` e no Worker; as outras telas nao a
   * tem. Sem ela a conta e "segunda a sexta", e um feriado dentro da janela faz
   * a tela mostrar o vencimento um dia antes do que o servidor aplica.
   *
   * ISSO E TOLERAVEL PORQUE A TELA SO MOSTRA. Quem MOVE a demanda e o Worker, num
   * passo so, com a lista dele — exatamente como `carimbaAreaValidacao`, que
   * tambem nasce da transicao que so o servidor ve. Se a promocao fosse feita
   * pela tela, essa diferenca de um dia viraria duas telas discordando sobre
   * onde o card esta, que e o defeito que o `etapa-demanda.js` inteiro existe
   * para nao deixar acontecer de novo.                                        */
  var DIAS_UTEIS_NA_AREA = 5;

  /** DIAS UTEIS JA GASTOS NA AREA. `null` sem carimbo — mesma razao de
   *  `diasNaArea`: zero se le como "chegou hoje", e nao como "nao sei". */
  function diasUteisNaArea(m, ref, feriados) {
    var e = iso((m || {}).validacao_area_em);
    if (!ehData(e)) return null;
    var r = iso(ref || hojeISO());
    if (!ehData(r) || r <= e) return 0;
    var fer = {};
    (feriados || []).forEach(function (f) { fer[iso(f)] = true; });
    var p = e.split('-');
    var cur = Date.UTC(+p[0], +p[1] - 1, +p[2]);
    var q = r.split('-');
    var fim = Date.UTC(+q[0], +q[1] - 1, +q[2]);
    var n = 0;
    /* TETO DE VOLTAS, e nao `while (cur <= fim)` solto. Uma data corrompida no
       campo (ano 1970, que ja apareceu nesta base vindo de importacao) faria
       este laco rodar vinte mil vezes dentro do `render` de cada card. */
    for (var i = 0; i < 400; i++) {
      cur += 86400000;
      if (cur > fim) break;
      var dia = new Date(cur);
      var dow = dia.getUTCDay();
      if (dow === 0 || dow === 6) continue;
      if (fer[dia.toISOString().slice(0, 10)]) continue;
      n += 1;
    }
    return n;
  }

  /** A AREA ESTOUROU O PRAZO? So faz sentido para quem esta LA — perguntar de
   *  uma demanda que ja saiu devolveria `true` para sempre, porque o carimbo
   *  so e limpo pelo servidor na transicao. */
  function areaVenceu(m, ref, feriados) {
    if (String((m || {}).status_planejamento || '') !== 'validacao_area') return false;
    var n = diasUteisNaArea(m, ref, feriados);
    return n !== null && n >= DIAS_UTEIS_NA_AREA;
  }

  /** QUANTOS DIAS UTEIS AINDA RESTAM. `null` sem carimbo; nunca negativo. */
  function diasRestantesNaArea(m, ref, feriados) {
    var n = diasUteisNaArea(m, ref, feriados);
    if (n === null) return null;
    return Math.max(0, DIAS_UTEIS_NA_AREA - n);
  }

  /** O PRAZO QUE VALE — o combinado, esticado pelos dias em que a demanda esteve
   *  parada por algo fora do alcance de quem faz.
   *
   *  ISTO EXISTE PORQUE A EXTENSAO DEPENDIA DE UM CLIQUE. `aplicarRetomada`
   *  empurrava a data ao retomar, e so ali: uma demanda pausada e concluida SEM
   *  alguem clicar "Retomar" nunca tinha a data empurrada, e o relatorio cobrava
   *  os dias parados como atraso. Medido na base, nas seis pausadas com prazo:
   *  AX-084 apareceria com 20 dias de atraso, dos quais 16 foram de pausa; AX-123
   *  com 21, dos quais 9; AX-199 com 9, sendo TODOS os 9 de pausa.
   *
   *  Derivado, o desconto acontece de qualquer forma — pelo clique ou sem ele.
   *
   *  E O DEV PASSA A VER A DATA ANDAR. Antes a entrega ficava escondida durante a
   *  pausa ("Entrega oculta"), e o card mostrava a data original: quem pausou em
   *  11/08 uma demanda com prazo 30/07 olhava o proprio card e via uma data que
   *  ja passou. Dizia "pausada" e mostrava um prazo estourado — e foi assim que a
   *  queixa chegou: "o prazo continua sendo contabilizado".
   *
   *  O QUE ISTO NAO FAZ, e e importante: nao apaga o atraso que houve ANTES da
   *  pausa. Das seis pausadas com prazo, CINCO ja estavam atrasadas no dia em que
   *  foram pausadas — AX-123 estava 12 dias. Esticar a data pelos dias parados
   *  devolve os dias parados, e nao os anteriores: pausar depois do prazo estourar
   *  nao desfaz o estouro. Para isso a pausa precisaria comecar no dia em que a
   *  dependencia travou, e nao no dia do clique.                               */
  /* ═══ A REGRA DE NOVEMBRO — o atraso passa a correr contra a data do USUARIO
   *
   * "A data prevista de entrega deverá ser utilizada para identificar atrasos."
   *
   * Sao duas datas e elas continuam existindo as duas (ver `entrega-usuario.js`):
   *   `entrega`          quando o DEV termina — o compromisso interno
   *   `entrega_usuario`  quando quem PEDIU recebe, depois do PR
   *
   * O que muda e QUAL DELAS O RELOGIO PERSEGUE. Ate outubro foi a do dev.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * O CORTE E POR DATA, E ELE E O PONTO INTEIRO DESTA DECISAO.
   *
   * Outubro fechou com 678 pontos marcados como atraso, medidos contra a entrega
   * do dev, e esse numero ja foi apresentado. Trocar a regua para tras
   * reescreveria setembro e outubro sem ninguem ter mexido em demanda nenhuma —
   * o mesmo defeito que `mesDoPrazo` documenta logo abaixo, de a ferramenta
   * mudar o passado sozinha.
   *
   * Por isso o corte olha o MES DE COMPROMISSO, e nao o dia de hoje: a demanda
   * prometida para outubro continua medida pela regua de outubro, hoje e no ano
   * que vem. So o que foi prometido de 01/11 em diante corre contra a data do
   * usuario.
   *
   * ───────────────────────────────────────────────────────────────────────────
   * NINGUEM FICA SEM REGUA no caminho do meio. Quem nao tem `entrega_usuario`
   * digitada HERDA a entrega do dev (regra de `entrega-usuario.js`), entao uma
   * demanda de novembro com o campo novo ainda vazio e medida exatamente como
   * era antes. A mudanca so aparece onde alguem PROMETEU uma data diferente.   */
  var REGRA_NOVA_DESDE = '2026-11-01';

  /** O modulo da entrega ao usuario, resolvido na CHAMADA e nao na carga.
   *
   *  Na tela ele e um global que pode ainda nao existir quando este arquivo
   *  roda; no teste ele e um `require`. Copiar a regra de heranca para ca seria
   *  o caminho curto e e exatamente o erro que este arquivo existe para nao
   *  repetir — "qual e a data prometida" tem de ter uma definicao so.
   *
   *  Sem o modulo, devolve null e o prazo volta a ser o do dev: degradar para o
   *  comportamento de outubro e seguro, degradar para uma segunda copia da
   *  heranca nao e. A invariante cobra que toda tela com `prazo.js` carregue
   *  tambem `entrega-usuario.js`.                                             */
  function entregaUsu() {
    if (raiz.ENTREGAUSU) return raiz.ENTREGAUSU;
    if (typeof module !== 'undefined' && typeof require === 'function') {
      try { return require('./entrega-usuario.js'); } catch (e) { return null; }
    }
    return null;
  }

  /** A DATA CONTRA A QUAL O RELOGIO CORRE, antes de qualquer desconto de pausa.
   *
   *  O corte le a `entrega` do dev — e so cai na do usuario quando nao ha
   *  entrega nenhuma. E o mesmo campo que `mesDoPrazo` usa para dizer de que mes
   *  e o compromisso: se as duas perguntas discordassem, uma demanda poderia
   *  entrar no relatorio de outubro medida pela regua de novembro.             */
  function baseDoPrazo(m) {
    var doDev = iso((m || {}).entrega);
    var marco = doDev || iso((m || {}).entrega_usuario);
    if (!ehData(marco) || marco < REGRA_NOVA_DESDE) return doDev;
    var EU = entregaUsu();
    var prometida = EU ? iso(EU.data(m)) : '';
    return ehData(prometida) ? prometida : doDev;
  }

  function prazoEfetivo(m, ref) {
    var pz = baseDoPrazo(m);
    if (!ehData(pz)) return '';
    var extra = diasPausados(m, ref);
    if (!extra) return pz;
    var q = pz.split('-');
    var d = new Date(Date.UTC(+q[0], +q[1] - 1, +q[2]));
    d.setUTCDate(d.getUTCDate() + extra);
    return d.toISOString().slice(0, 10);
  }

  /** DIAS DE ATRASO, ou null quando nao ha o que medir.
   *
   *  `etapa` vem de quem chama: cada tela resolve a etapa do seu jeito
   *  (statusKey, getStatusKey, spEfetivo) e passar a etapa pronta evita esta
   *  regra depender de qual tela a esta usando.
   *
   *  `hoje` entra como argumento, e nao lido do relogio aqui: e o que deixa a
   *  regra testavel — teste que le o relogio do sistema falha sozinho na virada
   *  do dia. */
  function diasDeAtraso(m, etapa, hoje) {
    if (!m || m.mesclado_em || m.oculto) return null;
    /* A GUARDA PERGUNTA PELA BASE, e nao pela `entrega` crua. Em novembro o PO
       pode prometer uma data ao solicitante sem fechar a do dev — e com a guarda
       antiga essa demanda nao atrasaria nunca, calada. */
    if (!ehData(baseDoPrazo(m))) return null;
    // Pausada nao atrasa: o prazo esta suspenso, nao estourado.
    if (m.pausado_em && !ETAPAS_APOS_O_DEV.includes(etapa)) return null;

    var ref;
    if (ETAPAS_APOS_O_DEV.includes(etapa)) {
      // O dev saiu de cena: o atraso e congelado na data da entrega dele.
      ref = fimDoDev(m);
      if (!ehData(ref)) return null;
    } else if (ETAPAS_QUE_CORREM.includes(etapa)) {
      ref = iso(hoje);
      if (!ehData(ref)) return null;
    } else {
      return null;   // backlog, levantar_req, negada: nada prometido ou nada a medir
    }
    /* O PRAZO E O EFETIVO, esticado pelos dias parados ate `ref`.
       A demanda concluida sem alguem clicar "Retomar" tinha os dias de pausa
       cobrados como atraso: AX-199 apareceria com 9 dias, sendo os 9 de pausa. */
    var pz = prazoEfetivo(m, ref);
    if (!ehData(pz)) return null;
    if (ref <= pz) return 0;
    // Diferenca por UTC a partir das partes da data: `new Date('2026-08-01')` no
    // fuso local devolve o dia anterior em UTC-3, e um dia aqui e a diferenca
    // entre "no prazo" e "atrasada".
    var d = function (t) {
      var p = t.split('-');
      return Date.UTC(+p[0], +p[1] - 1, +p[2]);
    };
    return Math.round((d(ref) - d(pz)) / 86400000);
  }

  /** ESTA ATRASADA AGORA? — o que o badge, o filtro e o alerta perguntam.
   *
   *  SO ENQUANTO A DEMANDA ESTA NA ESTEIRA DO DEV. Depois que ele entrega, o
   *  atraso vira historico: aconteceu, entra no relatorio do mes, e para de ser
   *  pendencia dele.
   *
   *  Sao DUAS PERGUNTAS DIFERENTES, e eu as tinha juntado numa funcao so — o
   *  efeito foi o painel do dev anunciando "4 demandas suas estao com o prazo
   *  vencido" com as quatro JA CONCLUIDAS. Quem entregou ontem com um dia de
   *  atraso abria o painel hoje e via cobranca de coisa que ja fez.
   *
   *  Quanto a demanda atrasou, mesmo depois de entregue, e `diasDeAtraso`. */
  function estaAtrasada(m, etapa, hoje) {
    if (!ETAPAS_QUE_CORREM.includes(etapa)) return false;
    var dias = diasDeAtraso(m, etapa, hoje);
    return dias != null && dias > 0;
  }

  /** ENTREGOU COM ATRASO? — a pergunta do relatorio, e nao a do painel.
   *
   *  Vale depois da entrega: e o que permite o deck dizer "26 entregas sairam
   *  com atraso" sem que o dev veja essas mesmas 26 como pendencia aberta. */
  function atrasouNaEntrega(m) {
    var fim = fimDoDev(m);
    if (!ehData(fim)) return false;
    // O MESMO PRAZO EFETIVO da conta de dias. Comparar contra a data crua aqui
    // faria o relatorio dizer "atrasou" para uma demanda que `diasDeAtraso`
    // devolve zero — duas respostas para a mesma pergunta, no mesmo relatorio.
    var pz = prazoEfetivo(m, fim);
    if (!ehData(pz)) return false;
    return fim > pz;
  }

  /** O MES DE COMPROMISSO da demanda: 'YYYY-MM' da `entrega` GRAVADA.
   *
   *  ─────────────────────────────────────────────────────────────────────────
   *  ISTO USAVA O PRAZO EFETIVO, E ESCONDIA DEMANDA PAUSADA NA VIRADA DO MES.
   *
   *  O raciocinio antigo era: a pausa estica o prazo, e se a esticada levou a
   *  demanda para agosto, entao o compromisso dela e de agosto. Parece certo, e
   *  quebra por um detalhe: numa demanda AINDA PAUSADA, `prazoEfetivo` e
   *  `entrega + (hoje - pausado_em)`. Ela anda um dia por dia. O mes dela e,
   *  portanto, SEMPRE o mes corrente — hoje, no mes que vem e em junho do ano
   *  que vem.
   *
   *  Com isso, `herdadaDeMesAnterior` respondia `false` para ela (o mes dela
   *  "e" o mes da tela), e o Gantt caia no calculo normal de faixa — que usa a
   *  `entrega` CRUA, de agosto, fora de setembro. As duas metades discordavam, e
   *  o card nao ia para lugar nenhum: DESAPARECIA do quadro.
   *
   *  Medido no dado de producao de 01/09/2026, no quadro de setembro: das 9
   *  pausadas com prazo, 6 apareciam marcadas e TRES SUMIAM — AX-019, AX-199 e
   *  AX-210, todas prometidas para agosto. E o AX-084 aparecia com o rotulo
   *  errado: entrega 31/07, e o card dizia "⇥ ago", porque o efetivo dele ja
   *  tinha passado para agosto.
   *
   *  Pior que sumir: a marcacao PISCAVA. O AX-084 (pausado 4 dias depois do
   *  prazo) e herdado nos primeiros dias do mes e deixa de ser no meio dele —
   *  01/09 sim, 15/09 nao, 01/10 sim, 15/01 nao. Mesma demanda, ninguem mexeu
   *  em nada.
   *
   *  A CORRECAO E SEPARAR DUAS PERGUNTAS QUE NAO SAO A MESMA:
   *
   *    "quem esta devendo tempo?"      -> prazo EFETIVO. A pausa suspende o
   *                                       relogio, e `diasDeAtraso` continua
   *                                       usando o efetivo. Isto nao mudou.
   *    "de que mes e este compromisso?" -> a `entrega` GRAVADA. A pausa para o
   *                                       relogio; ela nao reescreve o mes em
   *                                       que a coisa foi prometida.
   *
   *  E NAO HA PERDA NO CASO DA RETOMADA, que era a preocupacao original:
   *  `aplicarRetomada` SOMA os dias parados na propria `entrega` e limpa o
   *  `pausado_em`. Depois de retomada, a data gravada JA inclui a extensao — ler
   *  a data crua devolve o prazo esticado, que e o que se queria. A divergencia
   *  existia so na janela em que a demanda esta pausada AGORA.
   *
   *  Para demanda sem pausa nenhuma as duas contas dao o mesmo resultado
   *  (`diasPausados` e zero), entao esta mudanca so alcanca as pausadas.
   *  ───────────────────────────────────────────────────────────────────────── */
  function mesDoPrazo(m) {
    var pz = iso((m || {}).entrega);
    return ehData(pz) ? pz.slice(0, 7) : '';
  }

  /** VEIO DE UM MES ANTERIOR? — a pergunta do Gantt na virada do mes.
   *
   *  O QUE ISTO NAO FAZ: nao move a `entrega`. A demanda continua com o prazo
   *  que foi combinado, e continua atrasada pelo tempo que esta. Migrar o DADO
   *  faria a ferramenta empurrar o compromisso sozinha — o `historico` encheria
   *  de mudancas que ninguem fez, `rolagemDeSprint` passaria a contar pulo onde
   *  houve so passagem de mes, e uma demanda parada ha 43 dias apareceria "no
   *  prazo" no mes novo. Migra a VISTA, e o prazo fica onde esta.
   *
   *  AS ETAPAS SAO AS DE `ETAPAS_QUE_HERDAM`: as tres do atraso mais `validacao`.
   *  `backlog` e `levantar_req` ficam de fora porque nada foi prometido ali.
   *
   *  `validacao` ENTRA, e a leitura dela e outra: o dev ja entregou, entao a
   *  barra dele no mes novo NAO quer dizer que ele esta trabalhando naquilo —
   *  quer dizer que a demanda de julho continua aberta, esperando o PM/PO. E a
   *  pergunta que o quadro passa a responder e "o que atravessou a virada", e nao
   *  "com o que o dev esta ocupado".
   *
   *  A PAUSADA HERDA IGUAL, e isso e proposital. O prazo dela esta suspenso — e
   *  ela nao aparece atrasada, nem conta sprint estourada —, mas suspenso nao e
   *  concluido: a demanda prometida para agosto e que segue pausada em setembro
   *  ATRAVESSOU a virada, e o quadro tem de dizer isso. Enquanto esta funcao
   *  perguntava pelo prazo efetivo, tres pausadas de producao desapareciam do
   *  quadro do mes novo em vez de aparecerem marcadas — ver `mesDoPrazo`.
   *
   *  A pausa continua visivel por conta propria: o card pausado tem hachura.
   *  Uma barra hachurada com "⇥ ago" le-se "veio de agosto e esta parada", que e
   *  a frase certa.
   *
   *  `anoMes` e o mes SENDO OLHADO ('YYYY-MM'), e nao o mes corrente: quem abre
   *  agosto em setembro tem de ver o que agosto herdou de julho. */
  function herdadaDeMesAnterior(m, etapa, anoMes, hoje) {
    if (!m || m.mesclado_em || m.oculto) return false;
    if (!ETAPAS_QUE_HERDAM.includes(etapa)) return false;
    var mes = mesDoPrazo(m);
    if (!mes || !anoMes) return false;
    /* NAO SE HERDA PARA O FUTURO. Abrir janeiro de 2027 nao pode mostrar o que
       julho de 2026 deixou pendente: aquele mes nao herdou nada ainda: seria a
       tela afirmando que a demanda continuara aberta la, e isso ninguem sabe. */
    var mesDeHoje = ehData(iso(hoje)) ? iso(hoje).slice(0, 7) : '';
    if (mesDeHoje && anoMes > mesDeHoje) return false;
    return mes < anoMes;
  }

  /** QUANTAS SPRINTS O PRAZO JA ESTOUROU — semanas inteiras passadas do combinado.
   *
   *  E `diasDeAtraso` dividido por sete, e nao uma conta nova: assim o numero do
   *  cartao e o mesmo numero do badge de atraso, e os dois de pausa ja vem
   *  descontados. Duas contas separadas para a mesma pergunta e como a regra do
   *  atraso acabou em quatro versoes que discordavam.
   *
   *  NAO CONFUNDIR COM `CAPACIDADE.rolagemDeSprint`, que mede outra coisa: la e
   *  quantas sprints o prazo foi REMARCADO (alguem mexeu na data), aqui e
   *  quantas ja passaram sem entregar (ninguem mexeu em nada). Uma demanda pode
   *  ter as duas, e sao conversas diferentes — "foi replanejada" e "esta parada".
   *
   *  Semana de sete dias corridos. Meia semana nao e sprint: 6 dias de atraso
   *  devolve 0, e o badge de dias ao lado ja diz que ha atraso. */
  function sprintsEstouradas(m, etapa, hoje) {
    var dias = diasDeAtraso(m, etapa, hoje);
    if (dias == null || dias <= 0) return 0;
    return Math.floor(dias / 7);
  }

  /** O dia de hoje em ISO, no fuso de quem esta olhando. Uma funcao so para as
   *  quatro telas nao escreverem quatro versoes de "hoje". */
  function hojeISO() {
    var d = new Date();
    return d.getFullYear() + '-' +
      String(d.getMonth() + 1).padStart(2, '0') + '-' +
      String(d.getDate()).padStart(2, '0');
  }

  raiz.PRAZO = {
    ETAPAS_QUE_CORREM: ETAPAS_QUE_CORREM,
    DIAS_UTEIS_NA_AREA: DIAS_UTEIS_NA_AREA,
    diasUteisNaArea: diasUteisNaArea,
    diasRestantesNaArea: diasRestantesNaArea,
    areaVenceu: areaVenceu,
    relogioParou: relogioParou,
    ETAPAS_APOS_O_DEV: ETAPAS_APOS_O_DEV,
    fimDoDev: fimDoDev,
    diasPausados: diasPausados,
    diasNaArea: diasNaArea,
    REGRA_NOVA_DESDE: REGRA_NOVA_DESDE,
    baseDoPrazo: baseDoPrazo,
    prazoEfetivo: prazoEfetivo,
    diasDeAtraso: diasDeAtraso,
    estaAtrasada: estaAtrasada,
    atrasouNaEntrega: atrasouNaEntrega,
    ETAPAS_QUE_HERDAM: ETAPAS_QUE_HERDAM,
    mesDoPrazo: mesDoPrazo,
    herdadaDeMesAnterior: herdadaDeMesAnterior,
    sprintsEstouradas: sprintsEstouradas,
    hojeISO: hojeISO,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = raiz.PRAZO;
})(typeof globalThis !== 'undefined' ? globalThis : this);
